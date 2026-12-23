import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import { previewOrder, snapshotHash } from "../../apps/server/src/orders/preview.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { Cart, Preview } from "../../packages/contracts/src/http.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);
const users = new Map<string, string>();
const verify = async (token: string) => {
  const subject = users.get(token);
  if (!subject) throw new Error("Unknown fixture credential");
  return { subject, expiresAt: new Date(Date.now() + 600000) };
};
let server: Server;
let base: string;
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
  server = createApp(runtime, { verify, enableEval: true }).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(async () => {
  if (server)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  await Promise.all([admin.end(), migration.end(), runtime.end()]);
});
async function call(
  token: string,
  path: string,
  method = "GET",
  body?: unknown,
  headers?: Record<string, string>,
) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body: await response.json() };
}
async function mint(overrides: Record<string, unknown> = {}) {
  const response = await call("", "/eval/token", "POST", {
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    budget: 3000,
    ...overrides,
  });
  expect(response.status).toBe(200);
  return response.body.token as string;
}
async function registered(budget = 3000) {
  const token = randomUUID();
  users.set(token, randomUUID());
  const address = await call(
    token,
    "/addresses",
    "POST",
    { label: "Home", city: "Bengaluru", lat: 12.97, lng: 77.59 },
    { "Idempotency-Key": randomUUID() },
  );
  expect(address.status).toBe(200);
  const profile = await call(token, "/profile", "PUT", {
    diet: "veg",
    allergens: [],
    budget,
    addressId: address.body.id,
    version: 0,
  });
  expect(profile.status).toBe(200);
  return token;
}
async function add(token: string, quantity = 1, dishId = "D0001", limits?: object) {
  const result = await call(token, "/cart/items", "POST", {
    dishId,
    quantity,
    ...(limits ? { limits } : {}),
  });
  expect(result.status).toBe(200);
  return Cart.parse(result.body);
}
async function preview(token: string, expectedVersion?: number) {
  const result = await call(
    token,
    "/orders/preview",
    "POST",
    expectedVersion === undefined ? {} : { expectedVersion },
  );
  expect(result.status).toBe(200);
  return Preview.parse(result.body);
}
async function confirmation(id: string) {
  const { rows } = await migration.query(
    "SELECT *,extract(epoch FROM expires_at-created_at)::int AS lifetime FROM twiggy.confirmations WHERE id=$1",
    [id],
  );
  expect(rows).toHaveLength(1);
  return rows[0];
}
function error(result: Awaited<ReturnType<typeof call>>, status: number, code: string) {
  expect(result.status).toBe(status);
  expect(result.body.error.code).toBe(code);
}

describe("C10 preview", () => {
  it("rejects empty, stale and blocked carts and price injection", async () => {
    const token = await mint();
    error(await call(token, "/orders/preview", "POST", {}), 409, "EMPTY_CART");
    const cart = await add(token);
    error(
      await call(token, "/orders/preview", "POST", { expectedVersion: cart.version - 1 }),
      409,
      "CART_CHANGED",
    );
    error(await call(token, "/orders/preview", "POST", { totalPaise: 1 }), 400, "INVALID_REQUEST");
    expect(
      (
        await call(token, "/cart/limits", "PUT", {
          expectedVersion: cart.version,
          limits: { maxTotal: 1 },
        })
      ).status,
    ).toBe(200);
    error(await call(token, "/orders/preview", "POST", {}), 422, "BUDGET_EXCEEDED");
  });
  it("binds priced lines, effective policy, selected address and exact DB lifetime; supersedes without approval", async () => {
    const token = await mint();
    await add(token, 2, "D0005", { allergens: ["shellfish", "egg"] });
    const cart = await add(token, 1);
    const first = await preview(token, cart.version);
    expect(first.cart).toEqual(cart);
    expect(first.cart.totalPaise).toBe(91500);
    expect(first.cart.etaMinutes).toBe(Math.max(...cart.items.map((item) => item.dish.etaMinutes)));
    const row = await confirmation(first.confirmationId);
    const actor = await resolvePrincipal(runtime, undefined, token, "rest");
    expect(row).toMatchObject({
      user_id: actor.userId,
      credential_id: actor.credentialId,
      channel: "eval",
      lifetime: 300,
      approved_at: null,
      extra_at: null,
      consumed_at: null,
    });
    expect(row.snapshot.constraints.allergens).toEqual(["egg", "shellfish"]);
    expect(row.snapshot.lines.map((line: { dish: { id: string } }) => line.dish.id)).toEqual([
      "D0001",
      "D0005",
    ]);
    expect(row.hash).toEqual(snapshotHash(row.snapshot));
    expect(row.expires_at.toISOString()).toBe(first.expiresAt);
    const next = await preview(token, cart.version);
    const second = await confirmation(next.confirmationId);
    expect(next.confirmationId).not.toBe(first.confirmationId);
    expect(second.hash).toEqual(row.hash);
    expect(second.snapshot).toEqual(row.snapshot);
    expect((await confirmation(first.confirmationId)).invalidated_at).not.toBeNull();
    expect(
      (await migration.query("SELECT id FROM twiggy.orders WHERE user_id=$1", [actor.userId]))
        .rowCount,
    ).toBe(0);
  });
  it("binds web and external previews to their actual channel and owner", async () => {
    const token = await registered();
    await add(token);
    const web = await preview(token);
    expect(await confirmation(web.confirmationId)).toMatchObject({
      channel: "web",
      credential_id: null,
    });
    const grant = await call(token, "/tokens", "POST", {});
    expect(grant.status).toBe(200);
    const principal = await resolvePrincipal(runtime, undefined, grant.body.token, "mcp");
    const external = await previewOrder(runtime, principal);
    expect(await confirmation(external.confirmationId)).toMatchObject({
      channel: "external",
      credential_id: principal.credentialId,
      user_id: principal.userId,
    });
    expect((await confirmation(web.confirmationId)).invalidated_at).not.toBeNull();
    const other = await mint();
    error(
      await call(other, "/orders/preview", "POST", { ownerId: principal.userId }),
      400,
      "INVALID_REQUEST",
    );
    expect((await call(other, "/cart")).body.items).toEqual([]);
  });
});
