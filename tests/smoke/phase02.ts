import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { Order, Preview, Search, StatusEvent } from "../../apps/server/src/http/contracts.ts";
import { assertResettable, testTargets } from "../../ops/db/targets.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
let child: ChildProcess | undefined;
let base = "";
const active = new Set<AbortController>();

async function stop() {
  const process = child;
  child = undefined;
  if (!process || process.exitCode !== null || process.signalCode !== null) return;
  const ended = once(process, "exit");
  process.kill("SIGTERM");
  const timer = setTimeout(() => process.kill("SIGKILL"), 12000);
  try {
    const [code, signal] = await ended;
    assert.equal(code, 0, "Compiled server did not shut down gracefully");
    assert.equal(signal, null);
  } finally {
    clearTimeout(timer);
  }
}
async function start() {
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = (reservation.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  child = spawn(process.execPath, ["apps/server/dist/main.js"], {
    env: {
      PATH: process.env.PATH,
      DATABASE_URL: targets.runtime,
      PORT: String(port),
      ENABLE_EVAL: "true",
      DEMO_CLOCK: "true",
    },
    stdio: "ignore",
  });
  base = `http://127.0.0.1:${port}/api`;
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error("Compiled server exited during startup");
    try {
      const response = await fetch(`${base.replace(/\/api$/, "")}/readyz`, {
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) {
        await response.json();
        return;
      }
    } catch {
      /* startup may still be in progress */
    }
    await sleep(100);
  }
  throw new Error("Compiled server did not become ready");
}
async function call(token: string, path: string, method = "GET", body?: unknown, expected = 200) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(5000),
  });
  const value = await response.json();
  assert.equal(response.status, expected, value.error?.code);
  return value;
}
async function mint() {
  return (
    await call("", "/eval/token", "POST", {
      city: "Bengaluru",
      diet: "veg",
      allergens: [],
      budget: 500,
    })
  ).token as string;
}
async function checkout(token: string) {
  const search = Search.parse(await call(token, "/restaurants?veg=true&maxPrice=350"));
  const dish = search.restaurants.flatMap((r) => r.matches).find((d) => d.eligible);
  assert(dish);
  await call(token, "/cart/items", "POST", { dishId: dish.id, quantity: 1 });
  const p = Preview.parse(await call(token, "/orders/preview", "POST", {}));
  assert.equal(p.cart.totalPaise, dish.pricePaise);
  assert.equal(p.requiresExtra, false);
  const order = Order.parse(
    await call(token, "/orders", "POST", { confirmationId: p.confirmationId }),
  );
  assert.equal(order.totalPaise, dish.pricePaise);
  assert.equal(order.status, "PLACED");
  assert.equal(
    (await call(token, "/orders", "POST", { confirmationId: p.confirmationId }, 409)).error.code,
    "CONFIRMATION_USED",
  );
  assert.equal((await call(token, "/cart")).items.length, 0);
  console.log(
    "Placed one simulated order",
    JSON.stringify({ dishId: dish.id, totalPaise: order.totalPaise, etaMinutes: order.etaMinutes }),
  );
  return order;
}
async function open(token: string, id: string, cursor?: number) {
  const controller = new AbortController();
  active.add(controller);
  const response = await fetch(`${base}/orders/${id}/events`, {
    headers: {
      Authorization: `Bearer ${token}`,
      ...(cursor === undefined ? {} : { "Last-Event-ID": String(cursor) }),
    },
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
  });
  assert.equal(response.status, 200);
  assert(response.headers.get("content-type")?.startsWith("text/event-stream"));
  assert.equal(response.headers.get("cache-control"), "no-cache, no-transform");
  if (!response.body) throw new Error("SSE body unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    async next() {
      for (;;) {
        while (!buffer.includes("\n\n")) {
          const chunk = await reader.read();
          if (chunk.done) {
            assert.equal(buffer, "");
            return null;
          }
          buffer += decoder.decode(chunk.value, { stream: true });
        }
        const split = buffer.indexOf("\n\n");
        const frame = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        if (frame.startsWith(":")) continue;
        const lines = frame.split("\n");
        assert.equal(lines[1], "event: status");
        const data = StatusEvent.parse(JSON.parse(lines[2]?.slice(6) ?? ""));
        assert.equal(lines[0], `id: ${data.seq}`);
        console.log(
          "SSE",
          JSON.stringify({ seq: data.seq, status: data.status, occurredAt: data.occurredAt }),
        );
        return data;
      }
    },
    close() {
      controller.abort();
      active.delete(controller);
    },
  };
}

try {
  // Refuse to touch development or managed databases. Scope cleanup only to
  // the explicitly authorized disposable database and its verified marker.
  await transaction(admin, async (client) => {
    await assertResettable(client, targets.tokenHash);
    await client.query("TRUNCATE twiggy.users CASCADE");
  });
  await start();
  const token = await mint();
  const order = await checkout(token);
  const first = await open(token, order.id);
  const events = [];
  for (const [index, status] of ["PLACED", "ACCEPTED", "PREPARING"].entries()) {
    const event = await first.next();
    assert.equal(event?.status, status);
    assert.equal(event.seq, index + 1);
    events.push(event);
  }
  first.close();
  await stop();
  // Wait across the documented 42s demo milestone while no server is running.
  const downtime = Math.max(0, Date.parse(order.placedAt) + 45000 - Date.now());
  console.log("Process stopped before OUT_FOR_DELIVERY; waiting across scheduled milestone");
  await sleep(downtime);
  await start();
  const replay = await open(token, order.id, 3);
  for (const [index, status] of ["OUT_FOR_DELIVERY", "DELIVERED"].entries()) {
    const event = await replay.next();
    assert.equal(event?.status, status);
    assert.equal(event.seq, index + 4);
    events.push(event);
  }
  assert.equal(await replay.next(), null);
  replay.close();
  const detail = Order.parse(await call(token, `/orders/${order.id}`));
  assert.equal(detail.status, "DELIVERED");
  assert.deepEqual(detail.events, events);
  const history = await call(token, "/orders");
  assert.deepEqual(history.orders, [detail]);
  const times = await migration.query(
    "SELECT e.status,extract(epoch FROM occurred_at-o.placed_at)::int AS seconds,extract(epoch FROM recorded_at-occurred_at)::float8 AS delay FROM twiggy.events e JOIN twiggy.orders o ON o.id=e.order_id WHERE o.id=$1 ORDER BY seq",
    [order.id],
  );
  assert.deepEqual(
    times.rows.map((row) => row.seconds),
    [0, 6, 15, 42, 60],
  );
  assert(times.rows[3].delay >= 2, "Restart did not persist a delayed scheduled occurrence");
  console.log(
    "Restart catch-up and history verified",
    JSON.stringify({
      scheduledOffsets: times.rows.map((row) => row.seconds),
      recoveredMilestoneDelaySeconds: times.rows[3].delay,
    }),
  );
  const other = await mint();
  assert.equal(
    (await call(other, `/orders/${order.id}/events`, "GET", undefined, 404)).error.code,
    "NOT_FOUND",
  );
  const cancelOrder = await checkout(other);
  const cancelling = await open(other, cancelOrder.id);
  assert.equal((await cancelling.next())?.status, "PLACED");
  const cancelled = Order.parse(await call(other, `/orders/${cancelOrder.id}/cancel`, "POST", {}));
  assert.equal(cancelled.status, "CANCELLED");
  assert.equal((await cancelling.next())?.status, "CANCELLED");
  assert.equal(await cancelling.next(), null);
  cancelling.close();
  assert.equal(cancelled.events.filter((event) => event.status === "CANCELLED").length, 1);
  assert.deepEqual(await call(other, `/orders/${cancelOrder.id}/cancel`, "POST", {}), cancelled);
  // Exercise real executable shutdown while an authenticated stream is active.
  const pending = await checkout(other);
  const pendingStream = await open(other, pending.id);
  assert.equal((await pendingStream.next())?.status, "PLACED");
  await stop();
  await assert.rejects(pendingStream.next());
  pendingStream.close();
  console.log(
    "Compiled process restart, contiguous replay, terminal closure, foreign denial, cancellation and active-stream shutdown passed",
  );
} finally {
  for (const controller of active) controller.abort();
  try {
    await stop();
  } finally {
    await Promise.all([admin.end(), migration.end()]);
  }
}
