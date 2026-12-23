import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import { createOrderStreams } from "../../apps/server/src/orders/events.ts";
import { sweepDueOrders } from "../../apps/server/src/worker/simulator.ts";
import { unauthorized } from "../../apps/server/src/http/errors.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { Order, Preview } from "../../packages/contracts/src/http.ts";
import { OrderEvent } from "../../packages/contracts/src/events.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);
const worker = createPool(targets.runtime);
const identities = new Map<string, { subject: string; expiresAt: Date }>();
const verify = async (token: string) => {
  const identity = identities.get(token);
  if (!identity) throw unauthorized();
  return identity;
};
let server: Server;
let streams: ReturnType<typeof createOrderStreams>;
let origin: string;
const controllers = new Set<AbortController>();

async function start(cork?: number) {
  streams = createOrderStreams();
  const app = createApp(runtime, { verify, enableEval: true, demoClock: true }, streams);
  server = cork === undefined ? createServer(app) : createServer({ highWaterMark: 1 }, app);
  if (cork !== undefined)
    server.prependListener("request", (req, res) => {
      if (req.url?.endsWith("/events")) {
        const socket = res.socket;
        socket?.cork();
        if (cork >= 0) setTimeout(() => socket?.uncork(), cork).unref();
      }
    });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}
async function shutdown() {
  if (!server?.listening) return;
  const closed = new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await streams.stop();
  await closed;
}
beforeAll(async () => {
  await transaction(admin, async (client) => {
    await assertDisposable(client, targets.tokenHash);
    await client.query(
      "DROP SCHEMA IF EXISTS twiggy CASCADE; DROP SCHEMA IF EXISTS twiggy_meta CASCADE",
    );
    await createPrivateSchemas(client);
  });
  await migrate(migration);
  const client = await migration.connect();
  try {
    await seed(client);
  } finally {
    client.release();
  }
});
beforeEach(async () => {
  await transaction(admin, async (client) => {
    await assertDisposable(client, targets.tokenHash);
    await client.query("TRUNCATE twiggy.users CASCADE");
  });
  identities.clear();
  await start();
});
afterEach(async () => {
  for (const controller of controllers) controller.abort();
  controllers.clear();
  await shutdown();
});
afterAll(async () => {
  await Promise.all([admin.end(), migration.end(), runtime.end(), worker.end()]);
});
async function json(
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
  extra?: Record<string, string>,
) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.status).toBe(200);
  return response.json();
}
async function mint() {
  return (
    await json("", "/eval/token", "POST", {
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 500,
    })
  ).token as string;
}
async function registered() {
  const token = randomUUID(),
    identity = { subject: randomUUID(), expiresAt: new Date(Date.now() + 600000) };
  identities.set(token, identity);
  const address = await json(
    token,
    "/addresses",
    "POST",
    { label: "Home", city: "Bengaluru", lat: 12.97, lng: 77.59 },
    { "Idempotency-Key": randomUUID() },
  );
  await json(token, "/profile", "PUT", {
    diet: "veg",
    allergens: [],
    budget: 500,
    addressId: address.id,
    version: 0,
  });
  return token;
}
async function place(token: string, web = false) {
  await json(token, "/cart/items", "POST", { dishId: "D0001", quantity: 1 });
  const p = Preview.parse(await json(token, "/orders/preview", "POST", {}));
  if (web)
    await json(token, `/confirmations/${p.confirmationId}/approve`, "POST", { stage: "first" });
  return Order.parse(await json(token, "/orders", "POST", { confirmationId: p.confirmationId }));
}
async function advance(id: string, seconds: number) {
  const { rows } = await migration.query<{ now: string }>(
    `SELECT to_char((placed_at+make_interval(secs=>$2::int)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now FROM twiggy.orders WHERE id=$1`,
    [id, seconds],
  );
  const now = rows[0]?.now;
  if (!now) throw new Error("Missing order");
  await sweepDueOrders(worker, async () => now);
}
const url = (id: string) => `${origin}/orders/${id}/events`;
async function rejected(
  token: string,
  id: string,
  status: number,
  code: string,
  headers: Record<string, string> = {},
  query = "",
) {
  const response = await fetch(url(id) + query, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  });
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toContain("application/json");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect((await response.json()).error.code).toBe(code);
}
type Frame = ReturnType<typeof OrderEvent.parse> | "heartbeat" | null;
async function open(token: string, id: string, cursor?: number) {
  const controller = new AbortController();
  controllers.add(controller);
  const response = await fetch(url(id), {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(cursor === undefined ? {} : { "Last-Event-ID": String(cursor) }),
      "Accept-Encoding": "gzip",
    },
    signal: controller.signal,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  expect(response.headers.get("cache-control")).toBe("no-cache, no-transform");
  expect(response.headers.get("x-accel-buffering")).toBe("no");
  expect(response.headers.get("content-encoding")).toBeNull();
  if (!response.body) throw new Error("Missing SSE body");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  async function next(timeout = 4000): Promise<Frame> {
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      while (!buffer.includes("\n\n")) {
        const chunk = await reader.read();
        if (chunk.done) {
          expect(buffer).toBe("");
          return null;
        }
        buffer += decoder.decode(chunk.value, { stream: true });
      }
      const end = buffer.indexOf("\n\n");
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (frame.startsWith(":")) {
        expect(frame).toBe(": heartbeat");
        return "heartbeat";
      }
      const lines = frame.split("\n");
      expect(lines).toHaveLength(3);
      expect(lines[0]).toMatch(/^id: [1-9][0-9]*$/);
      expect(lines[1]).toBe("event: status");
      expect(lines[2]).toMatch(/^data: /);
      return OrderEvent.parse({
        id: lines[0]?.slice(4),
        event: lines[1]?.slice(7),
        data: JSON.parse(lines[2]?.slice(6) ?? ""),
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    next,
    close: () => {
      controller.abort();
      controllers.delete(controller);
    },
  };
}
async function sequence(stream: Awaited<ReturnType<typeof open>>, count: number) {
  const result = [];
  for (let i = 0; i < count; i++) {
    const frame = await stream.next();
    if (!frame || frame === "heartbeat") throw new Error("Expected event");
    result.push(frame.data);
  }
  return result;
}

it.each([false, true])(
  "authenticated evaluation/registered streams replay exact persisted frames (web=%s)",
  async (web) => {
    const token = web ? await registered() : await mint();
    const order = await place(token, web);
    const stream = await open(token, order.id);
    expect(await sequence(stream, 1)).toEqual(order.events);
    await advance(order.id, 60);
    const detail = Order.parse(await json(token, `/orders/${order.id}`));
    expect(await sequence(stream, 4)).toEqual(detail.events.slice(1));
    expect(await stream.next()).toBeNull();
    expect(detail.status).toBe("DELIVERED");
    const replay = await open(token, order.id, 0);
    expect(await sequence(replay, 5)).toEqual(detail.events);
    expect(await replay.next()).toBeNull();
    const final = await open(token, order.id, 5);
    expect(await final.next()).toBeNull();
  },
);

it("rejects missing, invalid, expired, revoked, foreign and nonexistent credentials/resources before headers", async () => {
  const token = await mint(),
    order = await place(token);
  await rejected("", order.id, 401, "UNAUTHENTICATED");
  await rejected("invalid", order.id, 401, "UNAUTHENTICATED");
  await rejected(await mint(), order.id, 404, "NOT_FOUND");
  await rejected(token, randomUUID(), 404, "NOT_FOUND");
  await rejected(token, order.id, 400, "INVALID_REQUEST", {}, "?token=anything");
  const grantOwner = await registered();
  const grant = await json(grantOwner, "/tokens", "POST", {});
  await rejected(grant.token, order.id, 403, "FORBIDDEN");
  const expired = await registered();
  const entry = identities.get(expired);
  if (!entry) throw new Error("Missing identity");
  entry.expiresAt = new Date(Date.now() - 1000);
  await rejected(expired, order.id, 401, "UNAUTHENTICATED");
  const actor = await resolvePrincipal(runtime, undefined, token, "rest");
  await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
    actor.credentialId,
  ]);
  await rejected(token, order.id, 401, "UNAUTHENTICATED");
});

it("rejects malformed, duplicate and out-of-range cursor headers and allows CORS Last-Event-ID", async () => {
  const token = await mint(),
    order = await place(token);
  for (const value of ["", "-1", "1.0", "01", "1e0", "2", "9007199254740992", "1, 1"])
    await rejected(token, order.id, 400, "INVALID_REQUEST", { "Last-Event-ID": value });
  const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = httpRequest(
      url(order.id),
      {
        headers: [
          "Host",
          new URL(origin).host,
          "Authorization",
          `Bearer ${token}`,
          "Last-Event-ID",
          "0",
          "Last-Event-ID",
          "0",
        ],
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
  expect(result.status).toBe(400);
  expect(JSON.parse(result.body).error.code).toBe("INVALID_REQUEST");
  const preflight = await fetch(url(order.id), {
    method: "OPTIONS",
    headers: {
      Origin: new URL(origin).origin,
      "Access-Control-Request-Method": "GET",
      "Access-Control-Request-Headers": "Authorization, Last-Event-ID",
    },
  });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("access-control-allow-headers")).toContain("Last-Event-ID");
});

it("reconnects losslessly after disconnect and a fresh server, using exactly the last received sequence", async () => {
  const token = await mint(),
    order = await place(token);
  const s = await open(token, order.id);
  expect((await sequence(s, 1))[0]?.seq).toBe(1);
  await advance(order.id, 6);
  expect((await sequence(s, 1))[0]?.seq).toBe(2);
  s.close();
  await shutdown();
  await advance(order.id, 42);
  await start();
  const replay = await open(token, order.id, 2);
  expect((await sequence(replay, 2)).map((e) => e.seq)).toEqual([3, 4]);
  await advance(order.id, 60);
  expect((await sequence(replay, 1))[0]?.seq).toBe(5);
  expect(await replay.next()).toBeNull();
});

it("emits heartbeat comments at the real production interval", async () => {
  const token = await mint(),
    order = await place(token);
  const stream = await open(token, order.id);
  await sequence(stream, 1);
  const started = performance.now();
  expect(await stream.next(19000)).toBe("heartbeat");
  expect(performance.now() - started).toBeGreaterThanOrEqual(14000);
  stream.close();
}, 22000);

it("replays successful cancellation once and closes both current and terminal reconnect streams", async () => {
  const token = await mint(),
    order = await place(token);
  const stream = await open(token, order.id);
  await sequence(stream, 1);
  const cancelled = Order.parse(await json(token, `/orders/${order.id}/cancel`, "POST", {}));
  expect(await sequence(stream, 1)).toEqual(cancelled.events.slice(1));
  expect(await stream.next()).toBeNull();
  expect(Order.parse(await json(token, `/orders/${order.id}/cancel`, "POST", {}))).toEqual(
    cancelled,
  );
  const replay = await open(token, order.id, 1);
  expect(await sequence(replay, 1)).toEqual(cancelled.events.slice(1));
  expect(await replay.next()).toBeNull();
  expect(await (await open(token, order.id, 2)).next()).toBeNull();
});

it.each(["revoked", "expired", "disabled"] as const)(
  "closes an active connection on %s credentials before more events",
  async (kind) => {
    const token = await mint(),
      order = await place(token);
    const principal = await resolvePrincipal(runtime, undefined, token, "rest");
    const stream = await open(token, order.id);
    await sequence(stream, 1);
    if (kind === "revoked")
      await migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
        principal.credentialId,
      ]);
    if (kind === "expired")
      await migration.query(
        "UPDATE twiggy.users SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [principal.userId],
      );
    if (kind === "disabled")
      await migration.query("UPDATE twiggy.users SET disabled_at=clock_timestamp() WHERE id=$1", [
        principal.userId,
      ]);
    await advance(order.id, 60);
    expect(await stream.next()).toBeNull();
    await rejected(token, order.id, 401, "UNAUTHENTICATED");
  },
);

it("closes registered streams on expiry without exposing another event", async () => {
  const token = await registered(),
    order = await place(token, true);
  const entry = identities.get(token);
  if (!entry) throw new Error("Missing fixture");
  entry.expiresAt = new Date(Date.now() + 1400);
  const stream = await open(token, order.id);
  await sequence(stream, 1);
  expect(await stream.next()).toBeNull();
  await rejected(token, order.id, 401, "UNAUTHENTICATED");
});

it("rejects a registered credential that expires during the pre-header database wait", async () => {
  const token = await registered(),
    order = await place(token, true);
  const entry = identities.get(token);
  if (!entry) throw new Error("Missing fixture");
  const blocker = await migration.connect();
  let response: Promise<Response> | undefined;
  try {
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE twiggy.events IN ACCESS EXCLUSIVE MODE");
    entry.expiresAt = new Date(Date.now() + 650);
    response = fetch(url(order.id), { headers: { Authorization: `Bearer ${token}` } });
    await vi.waitFor(
      async () => {
        const { rows } = await admin.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE usename='twiggy_runtime' AND wait_event_type='Lock' AND query LIKE 'SELECT o.status,%'",
        );
        expect(rows[0].count).toBe(1);
      },
      { timeout: 400, interval: 10 },
    );
    await sleep(Math.max(0, entry.expiresAt.getTime() - Date.now() + 20));
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  if (!response) throw new Error("Missing request");
  const rejected = await response;
  expect(rejected.status).toBe(401);
  expect(rejected.headers.get("content-type")).toContain("application/json");
  expect((await rejected.json()).error.code).toBe("UNAUTHENTICATED");
});

it("supports concurrent subscribers, enforces owner limit, and releases slots immediately on disconnect", async () => {
  const token = await mint(),
    order = await place(token);
  const subscribers = await Promise.all(Array.from({ length: 4 }, () => open(token, order.id)));
  for (const stream of subscribers) expect((await sequence(stream, 1))[0]?.seq).toBe(1);
  await rejected(token, order.id, 429, "RATE_LIMITED");
  subscribers[0]?.close();
  // Wait for the actual socket close handler before reconnecting.
  await sleep(100);
  const replacement = await open(token, order.id, 1);
  await advance(order.id, 60);
  expect((await sequence(replacement, 4)).map((e) => e.seq)).toEqual([2, 3, 4, 5]);
  for (const stream of subscribers.slice(1)) {
    expect((await sequence(stream, 4)).map((e) => e.seq)).toEqual([2, 3, 4, 5]);
    expect(await stream.next()).toBeNull();
  }
  expect(await replacement.next()).toBeNull();
  expect(runtime.waitingCount).toBe(0);
  expect(runtime.totalCount - runtime.idleCount).toBe(0);
});

it("recovers from a real PostgreSQL polling timeout without emitting a gap or duplicate", async () => {
  const token = await mint(),
    order = await place(token);
  const stream = await open(token, order.id);
  await sequence(stream, 1);
  const blocker = await migration.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE twiggy.events IN ACCESS EXCLUSIVE MODE");
    await vi.waitFor(
      async () => {
        const { rows } = await admin.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE usename='twiggy_runtime' AND wait_event_type='Lock' AND query LIKE 'SELECT o.status,%'",
        );
        expect(rows[0].count).toBe(1);
      },
      { timeout: 2000, interval: 20 },
    );
    await sleep(1100); // existing one-second PostgreSQL statement timeout
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  await advance(order.id, 60);
  expect((await sequence(stream, 4)).map((e) => e.seq)).toEqual([2, 3, 4, 5]);
  expect(await stream.next()).toBeNull();
}, 8000);

it("fails closed on a missing persisted sequence before opening the stream", async () => {
  const token = await mint(),
    order = await place(token);
  await advance(order.id, 60);
  await migration.query("DELETE FROM twiggy.events WHERE order_id=$1 AND seq=2", [order.id]);
  await rejected(token, order.id, 503, "UNAVAILABLE");
});

it("handles actual response backpressure and aborts a socket that cannot drain", async () => {
  const token = await mint(),
    order = await place(token);
  await advance(order.id, 60);
  await shutdown();
  await start(100);
  const s = await open(token, order.id);
  expect((await sequence(s, 5)).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5]);
  expect(await s.next()).toBeNull();
  await shutdown();
  await start(-1);
  const started = performance.now();
  const deadline = AbortSignal.timeout(7000);
  const request = fetch(url(order.id), {
    headers: { Authorization: `Bearer ${token}` },
    signal: deadline,
  }).then((response) => response.text());
  await expect(request).rejects.toThrow();
  expect(performance.now() - started).toBeGreaterThan(4500);
  expect(performance.now() - started).toBeLessThan(6900);
}, 12000);

it("graceful stream shutdown finishes active HTTP sockets and releases the pool", async () => {
  const token = await mint(),
    order = await place(token);
  const stream = await open(token, order.id);
  await sequence(stream, 1);
  await shutdown();
  await expect(stream.next()).rejects.toThrow();
  expect(runtime.totalCount - runtime.idleCount).toBe(0);
});
