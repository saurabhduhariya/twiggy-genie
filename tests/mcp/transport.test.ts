import { createHash, randomUUID } from "node:crypto";
import { request } from "node:http";
import { afterEach, expect, it } from "vitest";
import { unauthorized } from "../../apps/server/src/http/errors.ts";
import type { Client } from "../../apps/server/src/checks/mcp-client.ts";
import { connect, legacy, logical, mint, modern, rest } from "./client.ts";
import { fixture } from "./fixture.ts";

const verified = randomUUID();
const env = fixture({
  allowedOrigins: ["http://localhost:6274"],
  verify: async (token) => {
    if (token !== verified) throw unauthorized();
    return { subject: randomUUID(), expiresAt: new Date(Date.now() + 60_000) };
  },
});
const clients: Client[] = [];
afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.close()));
});

async function client(token: string, era = legacy, fetcher?: Parameters<typeof connect>[3]) {
  const connected = await connect(env.base, token, era, fetcher);
  clients.push(connected);
  return connected;
}

const rpc = (method: string, params?: unknown) => ({
  jsonrpc: "2.0",
  id: 1,
  method,
  ...(params === undefined ? {} : { params }),
});
const list = JSON.stringify(rpc("tools/list"));
function wire(body: BodyInit, token?: string, extra?: HeadersInit, method = "POST") {
  return fetch(`${env.base}/mcp`, {
    method,
    ...(method === "POST" ? { body } : {}),
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra,
    },
    signal: AbortSignal.timeout(5000),
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  });
}

it.each([legacy, modern])("discovers the strict twelve-tool surface using %s", async (era) => {
  const seen: string[] = [];
  const connected = await client(await mint(env.base), era, async (url, init) => {
    if (typeof init?.body === "string") seen.push(JSON.parse(init.body).method);
    const response = await fetch(url, init);
    expect(response.headers.has("mcp-session-id")).toBe(false);
    expect(response.headers.has("set-cookie")).toBe(false);
    return response;
  });
  const { tools } = await connected.listTools();
  const modes = {
    search_restaurants: "read",
    get_menu: "read",
    add_to_cart: "add",
    view_cart: "read",
    preview_order: "write",
    place_order: "write",
    track_order: "read",
    cancel_order: "cancel",
    update_cart_item: "write",
    remove_cart_item: "write",
    swap_cart_item: "write",
    set_cart_limits: "write",
  };
  expect(tools.map(({ name }) => name).sort()).toEqual(Object.keys(modes).sort());
  for (const tool of tools) {
    const mode = modes[tool.name as keyof typeof modes];
    expect(tool.annotations).toEqual({
      readOnlyHint: mode === "read",
      destructiveHint: mode === "write" || mode === "cancel",
      idempotentHint: mode === "read" || mode === "cancel",
      openWorldHint: false,
    });
    expect(tool.inputSchema.additionalProperties).toBe(false);
    expect(tool.outputSchema).toBeDefined();
  }
  const add = tools.find(({ name }) => name === "add_to_cart");
  expect(add?.inputSchema.required).toEqual(["dish_id"]);
  expect(add?.inputSchema.properties?.quantity).toMatchObject({ default: 1 });
  expect(tools.find(({ name }) => name === "place_order")?.inputSchema.required).toEqual([
    "confirmation_id",
  ]);
  expect(seen).toEqual(
    era === modern
      ? ["server/discover", "tools/list"]
      : ["initialize", "notifications/initialized", "tools/list"],
  );
});

it("returns logically identical successes and errors in both eras", async () => {
  const token = await mint(env.base);
  const [older, newer] = await Promise.all([client(token), client(token, modern)]);
  const call = async (peer: Client) => ({
    cart: logical("view_cart", await peer.callTool({ name: "view_cart" })),
    error: logical("preview_order", await peer.callTool({ name: "preview_order" })),
  });
  const [a, b] = await Promise.all([call(older), call(newer)]);
  expect(a.cart).toEqual(b.cart);
  expect(a.cart).toMatchObject({ ok: true, data: { total_paise: 0, items: [] } });
  for (const { error } of [a, b])
    expect(error).toMatchObject({
      ok: false,
      error: { code: "EMPTY_CART", request_id: expect.any(String) },
    });
});

it("authenticates discovery, subsequent calls and unsupported methods", async () => {
  for (const body of [
    list,
    JSON.stringify(rpc("server/discover")),
    JSON.stringify(rpc("tools/call", { name: "view_cart" })),
  ]) {
    const response = await wire(body);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    await response.body?.cancel();
  }
  const token = await mint(env.base);
  await (await client(token)).listTools();
  expect((await wire(list, verified)).status).toBe(403);
  for (const method of ["GET", "DELETE"]) {
    const denied = await wire("", undefined, {}, method);
    expect(denied.status).toBe(401);
    await denied.body?.cancel();
    const response = await wire("", token, {}, method);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    await response.body?.cancel();
  }
});

it("rejects invalid, expired, revoked and delegated credentials", async () => {
  const expired = await mint(env.base);
  const revoked = await mint(env.base);
  const digest = (token: string) => createHash("sha256").update(token).digest();
  await env.admin.query(
    "UPDATE twiggy.tokens SET issued_at=clock_timestamp()-interval '2 hours', expires_at=clock_timestamp()-interval '1 hour' WHERE digest=$1",
    [digest(expired)],
  );
  await env.admin.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE digest=$1", [
    digest(revoked),
  ]);
  for (const token of ["invalid", expired, revoked, `twig_del_${"x".repeat(43)}`]) {
    const response = await wire(list, token);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    await response.body?.cancel();
  }
});

it("checks exact authorities and allows only configured origins", async () => {
  const token = await mint(env.base);
  for (const origin of ["http://localhost:6275", "http://localhost:6274/", "null", ""]) {
    const response = await wire(list, token, { Origin: origin });
    expect(response.status).toBe(403);
    await response.body?.cancel();
  }
  const accepted = await wire(list, token, { Origin: "http://localhost:6274" });
  expect(accepted.status).toBe(200);
  expect(accepted.headers.get("access-control-allow-origin")).toBe("http://localhost:6274");
  await accepted.body?.cancel();
  for (const authority of ["unknown.local", "localhost:1", `user@${new URL(env.base).host}`]) {
    // Node's HTTP client permits a custom Host header for this local request.
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(
        `${env.base}/mcp`,
        {
          method: "POST",
          headers: { Host: authority, Authorization: `Bearer ${token}` },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(status).toBe(403);
  }
});

it("preserves SDK parsing, negotiation and protocol errors", async () => {
  const token = await mint(env.base);
  const malformed = await wire("{", token);
  expect(malformed.status).toBe(400);
  expect(await malformed.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32700 } });
  const wrongVersion = await wire(list, token, { "MCP-Protocol-Version": "1970-01-01" });
  expect(wrongVersion.status).toBe(400);
  await wrongVersion.body?.cancel();
  const unacceptable = await wire(list, token, { Accept: "application/json" });
  expect(unacceptable.status).toBe(406);
  await unacceptable.body?.cancel();
  const sse = await wire(list, token, { Accept: "text/event-stream;q=1, application/json;q=0.5" });
  expect(sse.headers.get("content-type")).toMatch(/^text\/event-stream/);
  expect(await sse.text()).toContain('"tools"');
  const unsupported = await wire(list, token, { "Content-Type": "text/plain" });
  expect(unsupported.status).toBe(415);
  await unsupported.body?.cancel();
});

it("bounds both fixed and chunked bodies independently of REST", async () => {
  const token = await mint(env.base);
  const prefix = new TextEncoder().encode(list + " ".repeat(256 * 1024 - list.length));
  const valid = await wire(prefix, token);
  expect(valid.status).toBe(200);
  await valid.body?.cancel();
  const tooLarge = await wire(list + " ".repeat(256 * 1024), token);
  expect(tooLarge.status).toBe(413);
  await tooLarge.body?.cancel();
  const chunked = new ReadableStream({
    start(controller) {
      controller.enqueue(prefix);
      controller.enqueue(new Uint8Array([32]));
      controller.close();
    },
  });
  const chunkedRejected = await wire(chunked, token);
  expect(chunkedRejected.status).toBe(413);
  await chunkedRejected.body?.cancel();
  expect(
    (await rest(env.base, token, "/cart/items", "POST", { ignored: "a".repeat(17 * 1024) })).status,
  ).toBe(413);
});

it("throttles a sustained credential burst without throttling a separate credential", async () => {
  const token = await mint(env.base);
  const responses = await Promise.all(Array.from({ length: 75 }, () => wire(list, token)));
  expect(responses.filter(({ status }) => status === 429).length).toBeGreaterThan(0);
  expect(responses.filter(({ status }) => status === 200).length).toBeGreaterThanOrEqual(60);
  expect(responses.find(({ status }) => status === 429)?.headers.get("retry-after")).toBe("60");
  await Promise.all(responses.map((response) => response.body?.cancel()));
  expect((await wire(list, await mint(env.base))).status).toBe(200);
});

it("rejects malformed mutations and isolates overlapping actors", async () => {
  const [a, b] = await Promise.all([mint(env.base), mint(env.base)]);
  const [one, two] = await Promise.all([client(a), client(b, modern)]);
  for (const args of [
    {},
    { dish_id: "x" },
    { dish_id: "D0001", quantity: 0 },
    { dish_id: "D0001", price_paise: 1 },
    { dish_id: "D0001", owner_id: randomUUID() },
  ]) {
    const result = await one.callTool({ name: "add_to_cart", arguments: args });
    expect(result.isError).toBe(true);
  }
  const [add, isolated] = await Promise.all([
    one.callTool({ name: "add_to_cart", arguments: { dish_id: "D0001" } }),
    two.callTool({ name: "view_cart" }),
  ]);
  expect(logical("add_to_cart", add)).toMatchObject({
    ok: true,
    data: { version: 1, total_paise: 34300 },
  });
  expect(logical("view_cart", isolated)).toMatchObject({
    ok: true,
    data: { version: 0, total_paise: 0 },
  });
});

it.each([legacy, modern])(
  "drains a disconnected %s socket while an owner read waits",
  async (era) => {
    const token = await mint(env.base);
    const owner = await env.admin.connect();
    let requestStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    const abort = new AbortController();
    const connected = await client(token, era, async (url, init) => {
      if (typeof init?.body === "string" && JSON.parse(init.body).method === "tools/call") {
        requestStarted?.();
        const signal = init.signal ? AbortSignal.any([init.signal, abort.signal]) : abort.signal;
        return fetch(url, { ...init, signal });
      }
      return fetch(url, init);
    });
    try {
      await owner.query("BEGIN");
      await owner.query(
        "SELECT u.id FROM twiggy.users u JOIN twiggy.tokens t ON t.user_id=u.id WHERE t.digest=$1 FOR UPDATE OF u",
        [createHash("sha256").update(token).digest()],
      );
      const pending = connected.callTool({ name: "view_cart" });
      const rejected = expect(pending).rejects.toThrow();
      await started;
      // Wait for the actual owner-lock query before closing the network exchange.
      await expect
        .poll(
          async () => {
            const { rows } = await owner.query(
              "SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))",
            );
            return rows.length;
          },
          { interval: 20, timeout: 700 },
        )
        .toBe(1);
      abort.abort();
      await rejected;
    } finally {
      abort.abort();
      await owner.query("ROLLBACK");
      owner.release();
    }
    const next = await client(token, era);
    expect(logical("view_cart", await next.callTool({ name: "view_cart" }))).toMatchObject({
      ok: true,
      data: { items: [], version: 0 },
    });
  },
);
