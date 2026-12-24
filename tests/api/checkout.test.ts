import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { resolvePrincipal, withOwner } from "../../apps/server/src/auth/principal.ts";
import { placementApproval, validateConfirmation } from "../../apps/server/src/orders/approval.ts";
import { placeOrder } from "../../apps/server/src/orders/checkout.ts";
import { databaseClock } from "../../apps/server/src/orders/history.ts";
import { previewOrder, snapshotHash } from "../../apps/server/src/orders/preview.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { Cart, Preview, Order, OrderPage } from "../../packages/contracts/src/http.ts";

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
let testNow: string | undefined;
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
  server = createApp(runtime, {
    verify,
    enableEval: true,
    clock: async (client) => testNow ?? databaseClock(client),
  }).listen(0, "127.0.0.1");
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
    expect(snapshotHash({ z: 2, a: { z: 3, a: 1 } })).toEqual(
      createHash("sha256").update('{"a":{"a":1,"z":3},"z":2}').digest(),
    );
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

const approve = (token: string, id: string, stage: string = "first") =>
  call(token, `/confirmations/${id}/approve`, "POST", { stage });
async function withPrice(pricePaise: number, fn: () => Promise<void>) {
  const { rows } = await migration.query("SELECT price_paise FROM twiggy.dishes WHERE id='D0001'");
  await migration.query("UPDATE twiggy.dishes SET price_paise=$1 WHERE id='D0001'", [pricePaise]);
  try {
    await fn();
  } finally {
    await migration.query("UPDATE twiggy.dishes SET price_paise=$1 WHERE id='D0001'", [
      rows[0].price_paise,
    ]);
  }
}
describe("C11 approval", () => {
  it("records one first stage and rejects duplicate or unnecessary extra", async () => {
    const token = await registered();
    await add(token);
    const p = await preview(token);
    error(await approve(token, p.confirmationId, "extra"), 409, "APPROVAL_STAGE_INVALID");
    expect((await approve(token, p.confirmationId)).body).toEqual({
      stage: "first",
      requiresExtra: false,
    });
    expect((await confirmation(p.confirmationId)).approved_at).not.toBeNull();
    error(await approve(token, p.confirmationId), 409, "APPROVAL_STAGE_INVALID");
    error(await approve(token, p.confirmationId, "extra"), 409, "APPROVAL_STAGE_INVALID");
  });
  it.each([200000, 200001])(
    "requires the correct distinct approval stages at %i paise",
    async (total) => {
      // Two lines make 200001 possible while preserving the per-unit schema bounds.
      const original = (
        await migration.query("SELECT price_paise FROM twiggy.dishes WHERE id='D0005'")
      ).rows[0].price_paise;
      await migration.query("UPDATE twiggy.dishes SET price_paise=$1 WHERE id='D0005'", [
        total - 150000,
      ]);
      try {
        await withPrice(75000, async () => {
          const token = await registered();
          await add(token, 2);
          await add(token, 1, "D0005");
          const p = await preview(token);
          expect(p.cart.totalPaise).toBe(total);
          expect(p.requiresExtra).toBe(total > 200000);
          error(await approve(token, p.confirmationId, "extra"), 409, "APPROVAL_STAGE_INVALID");
          expect((await approve(token, p.confirmationId)).status).toBe(200);
          const extra = await approve(token, p.confirmationId, "extra");
          if (total > 200000) {
            expect(extra.body).toEqual({ stage: "extra", requiresExtra: true });
            error(await approve(token, p.confirmationId, "extra"), 409, "APPROVAL_STAGE_INVALID");
          } else error(extra, 409, "APPROVAL_STAGE_INVALID");
        });
      } finally {
        await migration.query("UPDATE twiggy.dishes SET price_paise=$1 WHERE id='D0005'", [
          original,
        ]);
      }
    },
  );
  it("rejects changed cart, address, profile, expired and superseded previews", async () => {
    const token = await registered();
    await add(token);
    let p = await preview(token);
    await add(token);
    error(await approve(token, p.confirmationId), 409, "CART_CHANGED");
    p = await preview(token);
    const profile = (await call(token, "/profile")).body;
    expect((await call(token, "/profile", "PUT", { ...profile, budget: 2900 })).status).toBe(200);
    error(await approve(token, p.confirmationId), 409, "CART_CHANGED");
    p = await preview(token);
    const { id, simulated: _simulated, ...address } = p.address;
    expect(
      (await call(token, `/addresses/${id}`, "PUT", { ...address, label: "Updated" })).status,
    ).toBe(200);
    error(await approve(token, p.confirmationId), 409, "CART_CHANGED");
    p = await preview(token);
    await migration.query(
      "UPDATE twiggy.confirmations SET created_at=clock_timestamp()-interval '6 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
      [p.confirmationId],
    );
    error(await approve(token, p.confirmationId), 409, "CONFIRMATION_EXPIRED");
    p = await preview(token);
    await preview(token);
    error(await approve(token, p.confirmationId), 409, "CART_CHANGED");
  });
  it("denies foreign, wrong-channel, eval and fabricated controller approvals", async () => {
    const token = await registered();
    await add(token);
    const p = await preview(token);
    error(await approve(await registered(), p.confirmationId), 404, "CONFIRMATION_INVALID");
    const e = await mint();
    error(await approve(e, p.confirmationId), 403, "FORBIDDEN");
    error(
      await call(token, `/confirmations/${p.confirmationId}/approve`, "POST", {
        stage: "first",
        controller: true,
      }),
      400,
      "INVALID_REQUEST",
    );
    const grant = await call(token, "/tokens", "POST", {});
    const actor = await resolvePrincipal(runtime, undefined, grant.body.token, "mcp");
    const external = await previewOrder(runtime, actor);
    error(await approve(token, external.confirmationId), 404, "CONFIRMATION_INVALID");
    expect((await confirmation(external.confirmationId)).approved_at).toBeNull();
    error(
      await call(token, `/confirmations/${external.confirmationId}/delegated-approve`, "POST", {
        stage: "first",
      }),
      404,
      "NOT_FOUND",
    );
  });
});

it("commits only first-stage host challenge even for a premature flag and denies another issuing credential", async () => {
  const token = await registered();
  await add(token, 6);
  const first = await call(token, "/tokens", "POST", {});
  const second = await call(token, "/tokens", "POST", {});
  const actor = await resolvePrincipal(runtime, undefined, first.body.token, "mcp");
  const wrong = await resolvePrincipal(runtime, undefined, second.body.token, "mcp");
  const p = await previewOrder(runtime, actor);
  await expect(
    withOwner(runtime, wrong, (client) => validateConfirmation(client, wrong, p.confirmationId)),
  ).rejects.toMatchObject({ code: "CONFIRMATION_INVALID" });
  const attempt = (flag: boolean) =>
    withOwner(runtime, actor, async (client) => {
      const { confirmation: row } = await validateConfirmation(client, actor, p.confirmationId);
      return placementApproval(client, actor, row, flag);
    });
  expect(await attempt(true)).toBe("challenge");
  expect(await confirmation(p.confirmationId)).toMatchObject({ extra_at: null, consumed_at: null });
  expect((await confirmation(p.confirmationId)).approved_at).not.toBeNull();
  expect(await attempt(false)).toBe("challenge");
  expect(await attempt(true)).toBe("place");
  expect((await confirmation(p.confirmationId)).extra_at).toBeNull();
  expect(
    (await migration.query("SELECT id FROM twiggy.orders WHERE user_id=$1", [actor.userId]))
      .rowCount,
  ).toBe(0);
});

const place = (token: string, id: string, flag?: true) =>
  call(token, "/orders", "POST", {
    confirmationId: id,
    ...(flag ? { highValueConfirmed: flag } : {}),
  });
async function placed(token: string, id: string, flag?: true) {
  const response = await place(token, id, flag);
  expect(response.status).toBe(200);
  return Order.parse(response.body);
}
async function orderState(userId: string) {
  const { rows } = await migration.query(
    `SELECT to_jsonb(c) AS cart,
     (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.dish_id),'[]') FROM twiggy.cart_items i WHERE i.cart_id=c.id) AS items,
     (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.id),'[]') FROM twiggy.confirmations f WHERE f.user_id=c.user_id) AS confirmations,
     (SELECT coalesce(jsonb_agg(to_jsonb(o) ORDER BY o.id),'[]') FROM twiggy.orders o WHERE o.user_id=c.user_id) AS orders,
     (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.order_id,i.dish_id),'[]') FROM twiggy.order_items i JOIN twiggy.orders o ON o.id=i.order_id WHERE o.user_id=c.user_id) AS order_items,
     (SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.order_id,e.seq),'[]') FROM twiggy.events e JOIN twiggy.orders o ON o.id=e.order_id WHERE o.user_id=c.user_id) AS events
     FROM twiggy.carts c WHERE c.user_id=$1`,
    [userId],
  );
  return rows[0];
}
describe("C12 atomic checkout", () => {
  it("rejects missing, malformed, forged, foreign, expired and unapproved confirmations", async () => {
    const token = await registered();
    await add(token);
    const p = await preview(token);
    error(await call(token, "/orders", "POST", {}), 400, "INVALID_REQUEST");
    error(
      await call(token, "/orders", "POST", { confirmationId: "random" }),
      400,
      "INVALID_REQUEST",
    );
    error(await place(token, randomUUID()), 404, "CONFIRMATION_INVALID");
    error(await place(await mint(), p.confirmationId), 404, "CONFIRMATION_INVALID");
    error(await place(token, p.confirmationId, true), 409, "APPROVAL_REQUIRED");
    await migration.query(
      "UPDATE twiggy.confirmations SET created_at=clock_timestamp()-interval '6 minutes',expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
      [p.confirmationId],
    );
    error(await place(token, p.confirmationId), 409, "CONFIRMATION_EXPIRED");
  });
  it("places one registered order with immutable snapshots, correct initial event and cleared cart", async () => {
    const token = await registered();
    await add(token, 2, "D0005", { maxTotal: 1000 });
    const cart = await add(token);
    const p = await preview(token);
    expect((await approve(token, p.confirmationId)).status).toBe(200);
    const o = await placed(token, p.confirmationId);
    expect(o).toMatchObject({
      status: "PLACED",
      totalPaise: cart.totalPaise,
      etaMinutes: cart.etaMinutes,
      delivery: p.address,
      items: cart.items.map((i) => ({
        dishId: i.dish.id,
        name: i.dish.name,
        quantity: i.quantity,
        unitPaise: i.dish.pricePaise,
      })),
      events: [{ seq: 1, status: "PLACED", occurredAt: o.placedAt }],
    });
    const { rows } = await migration.query(
      "SELECT *,extract(epoch FROM next_due-placed_at)::int AS first_due FROM twiggy.orders WHERE id=$1",
      [o.id],
    );
    expect(rows[0]).toMatchObject({
      duration_seconds: o.etaMinutes * 60,
      first_due: o.etaMinutes * 6,
      delivery: p.address,
      restaurant: o.restaurant,
    });
    const storedLines = (
      await migration.query(
        "SELECT dish_id,qty,unit_paise,facts FROM twiggy.order_items WHERE order_id=$1 ORDER BY dish_id",
        [o.id],
      )
    ).rows;
    expect(storedLines).toEqual(
      cart.items.map(({ dish, quantity }) => {
        const { eligible: _eligible, reasons: _reasons, etaMinutes: _eta, ...facts } = dish;
        return {
          dish_id: dish.id,
          qty: quantity,
          unit_paise: dish.pricePaise,
          facts: { ...facts, allergens: [...facts.allergens].sort() },
        };
      }),
    );
    expect(Cart.parse((await call(token, "/cart")).body)).toMatchObject({
      version: cart.version + 1,
      items: [],
      restaurantId: null,
      totalPaise: 0,
      limits: {},
    });
    error(await place(token, p.confirmationId), 409, "CONFIRMATION_USED");
    error(await approve(token, p.confirmationId), 409, "CONFIRMATION_USED");
    await withPrice(1, async () =>
      expect(Order.parse((await call(token, `/orders/${o.id}`)).body)).toEqual(o),
    );
    expect(OrderPage.parse((await call(token, "/orders")).body).orders).toEqual([o]);
    const other = await mint();
    error(await call(other, `/orders/${o.id}`), 404, "NOT_FOUND");
    error(await call(other, `/orders/${o.id}/cancel`, "POST", {}), 404, "NOT_FOUND");
    expect(OrderPage.parse((await call(other, "/orders")).body).orders).toEqual([]);
  });
  it("places registered high-value only after two stages and commits direct-host challenge separately", async () => {
    const web = await registered();
    await add(web, 6);
    const w = await preview(web);
    expect(w.requiresExtra).toBe(true);
    expect((await approve(web, w.confirmationId)).status).toBe(200);
    error(await place(web, w.confirmationId, true), 409, "HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect((await approve(web, w.confirmationId, "extra")).status).toBe(200);
    expect((await placed(web, w.confirmationId)).totalPaise).toBe(205800);
    const token = await mint();
    await add(token, 6);
    const p = await preview(token);
    const actor = await resolvePrincipal(runtime, undefined, token, "rest");
    error(await place(token, p.confirmationId, true), 409, "HIGH_VALUE_CONFIRMATION_REQUIRED");
    const challenged = await orderState(actor.userId);
    expect(challenged.orders).toEqual([]);
    expect(challenged.confirmations[0]).toMatchObject({ extra_at: null, consumed_at: null });
    expect(challenged.confirmations[0].approved_at).not.toBeNull();
    error(await place(token, p.confirmationId), 409, "HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect(await orderState(actor.userId)).toEqual(challenged);
    const order = await placed(token, p.confirmationId, true);
    expect(order.totalPaise).toBe(205800);
    const consumed = await confirmation(p.confirmationId);
    expect(consumed.extra_at).toEqual(consumed.consumed_at);
    error(await place(token, p.confirmationId, true), 409, "CONFIRMATION_USED");
  });
  it("rejects cart undo, changed price, closed restaurant, changed profile and selected address", async () => {
    const token = await registered();
    await add(token);
    let p = await preview(token);
    await approve(token, p.confirmationId);
    await add(token);
    await call(token, "/cart/items/D0001", "PATCH", { quantity: 1 });
    error(await place(token, p.confirmationId), 409, "CART_CHANGED");
    p = await preview(token);
    await approve(token, p.confirmationId);
    await withPrice(34301, async () =>
      error(await place(token, p.confirmationId), 409, "CART_CHANGED"),
    );
    await migration.query("UPDATE twiggy.restaurants SET is_open=false WHERE id='R001'");
    try {
      error(await place(token, p.confirmationId), 422, "RESTAURANT_CLOSED");
    } finally {
      await migration.query("UPDATE twiggy.restaurants SET is_open=true WHERE id='R001'");
    }
    const profile = (await call(token, "/profile")).body;
    await call(token, "/profile", "PUT", { ...profile, budget: 2500 });
    error(await place(token, p.confirmationId), 409, "CART_CHANGED");
    p = await preview(token);
    await approve(token, p.confirmationId);
    const { id, simulated: _simulated, ...address } = p.address;
    await call(token, `/addresses/${id}`, "PUT", { ...address, label: "New address" });
    error(await place(token, p.confirmationId), 409, "CART_CHANGED");
  });
  it("rechecks accumulated budget and trusted allergens/diet after preview", async () => {
    const token = await mint({ budget: 650, allergens: ["peanut"] });
    await add(token, 1, "D0005");
    await add(token);
    const p = await preview(token);
    await withPrice(40000, async () =>
      error(await place(token, p.confirmationId), 422, "BUDGET_EXCEEDED"),
    );
    const original = (await migration.query("SELECT allergens FROM twiggy.dishes WHERE id='D0001'"))
      .rows[0].allergens;
    await migration.query("UPDATE twiggy.dishes SET allergens=ARRAY['peanut'] WHERE id='D0001'");
    try {
      error(await place(token, p.confirmationId), 422, "ALLERGEN_CONFLICT");
    } finally {
      await migration.query("UPDATE twiggy.dishes SET allergens=$1 WHERE id='D0001'", [original]);
    }
    expect((await confirmation(p.confirmationId)).consumed_at).toBeNull();
  });
  it("rolls back consumption, order, items, events and cart after a late injected failure", async () => {
    const token = await mint();
    await add(token, 6);
    const p = await preview(token);
    const actor = await resolvePrincipal(runtime, undefined, token, "rest");
    error(await place(token, p.confirmationId, true), 409, "HIGH_VALUE_CONFIRMATION_REQUIRED");
    const before = await orderState(actor.userId);
    await migration.query(`CREATE FUNCTION twiggy.fail_clear() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.restaurant_id IS NULL AND OLD.restaurant_id IS NOT NULL THEN RAISE EXCEPTION 'injected checkout failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_clear BEFORE UPDATE ON twiggy.carts FOR EACH ROW EXECUTE FUNCTION twiggy.fail_clear()`);
    try {
      error(await place(token, p.confirmationId, true), 503, "UNAVAILABLE");
      expect(await orderState(actor.userId)).toEqual(before);
    } finally {
      await migration.query(
        "DROP TRIGGER fail_clear ON twiggy.carts; DROP FUNCTION twiggy.fail_clear()",
      );
    }
    await placed(token, p.confirmationId, true);
    error(await place(token, p.confirmationId), 409, "CONFIRMATION_USED");
  });
  it("serializes twenty independent connection placement contenders", async () => {
    const token = await mint();
    await add(token);
    const p = await preview(token);
    const actor = await resolvePrincipal(runtime, undefined, token, "rest");
    const pools = Array.from({ length: 20 }, () => createPool(targets.runtime));
    try {
      // Warm independent connections first, then hold the owner lock until
      // all twenty have actually reached PostgreSQL's lock wait queue.
      const pids = await Promise.all(
        pools.map(async (pool) => {
          const result = await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
          return result.rows[0]?.pid;
        }),
      );
      const blocker = await migration.connect();
      let contenders: Promise<PromiseSettledResult<Order>[]> | undefined;
      try {
        await blocker.query("BEGIN");
        await blocker.query("SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE", [actor.userId]);
        contenders = Promise.allSettled(
          pools.map((pool) => placeOrder(pool, actor, p.confirmationId)),
        );
        const deadline = Date.now() + 600;
        let waiting = 0;
        while (Date.now() < deadline) {
          const result = await admin.query<{ count: number }>(
            "SELECT count(*)::int AS count FROM pg_stat_activity WHERE pid=ANY($1::int[]) AND wait_event_type='Lock'",
            [pids],
          );
          waiting = result.rows[0]?.count ?? 0;
          if (waiting === 20) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(20);
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
      }
      const results = await contenders;
      expect(results).toBeDefined();
      if (!results) throw new Error("Contenders did not start");
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      for (const result of results)
        if (result.status === "rejected")
          expect(result.reason).toMatchObject({ code: "CONFIRMATION_USED" });
      const state = await orderState(actor.userId);
      expect(state.orders).toHaveLength(1);
      expect(state.events).toHaveLength(1);
      expect(state.order_items).toHaveLength(1);
      expect(state.items).toEqual([]);
    } finally {
      await Promise.all(pools.map((pool) => pool.end()));
    }
  });
});

describe("C12 history and cancellation", () => {
  async function fresh(token: string) {
    await add(token);
    return placed(token, (await preview(token)).confirmationId);
  }
  it("paginates by placed time and UUID and rejects malformed cursors", async () => {
    const token = await mint();
    const first = await fresh(token);
    const second = await fresh(token);
    const third = await fresh(token);
    const all = OrderPage.parse((await call(token, "/orders")).body);
    expect(all.orders.map((o) => o.id)).toEqual([third.id, second.id, first.id]);
    const one = OrderPage.parse((await call(token, "/orders?limit=1")).body);
    expect(one.orders).toEqual([third]);
    const two = OrderPage.parse(
      (await call(token, `/orders?limit=2&cursor=${one.nextCursor}`)).body,
    );
    expect(two.orders).toEqual([second, first]);
    expect(two.nextCursor).toBeNull();
    // Two equal microsecond timestamps use the UUID tie-breaker.
    await migration.query("UPDATE twiggy.orders SET placed_at=$2 WHERE id=$1", [
      first.id,
      second.placedAt,
    ]);
    await migration.query(
      "UPDATE twiggy.events SET occurred_at=$2,recorded_at=$2 WHERE order_id=$1",
      [first.id, second.placedAt],
    );
    const tied = OrderPage.parse((await call(token, "/orders?limit=2")).body);
    const rest = OrderPage.parse(
      (await call(token, `/orders?limit=1&cursor=${tied.nextCursor}`)).body,
    );
    expect([...tied.orders, ...rest.orders].map((o) => o.id)).toEqual([
      third.id,
      ...[first.id, second.id].sort().reverse(),
    ]);
    for (const query of [
      "limit=0",
      "limit=51",
      "limit=1&limit=2",
      "cursor=%%%",
      "cursor=e30",
      "cursor=YWJj",
      "limit=1.5",
      "cursor=%20e30",
    ])
      error(await call(token, `/orders?${query}`), 400, "INVALID_REQUEST");
  });
  it("freezes the explicitly selected demo duration while preserving ETA", async () => {
    const token = await mint();
    await add(token);
    const p = await preview(token);
    const actor = await resolvePrincipal(runtime, undefined, token, "rest");
    const order = await placeOrder(runtime, actor, p.confirmationId, false, true);
    expect(order.etaMinutes).toBe(p.cart.etaMinutes);
    const row = (
      await migration.query(
        "SELECT duration_seconds,extract(epoch FROM next_due-placed_at)::int AS due FROM twiggy.orders WHERE id=$1",
        [order.id],
      )
    ).rows[0];
    expect(row).toEqual({ duration_seconds: 60, due: 6 });
  });
  it.each([0, 10, 25, 70, 100])(
    "advances elapsed lifecycle at %i percent before cancellation",
    async (percent) => {
      const token = await mint();
      const order = await fresh(token);
      const { rows } = await migration.query(
        `SELECT to_char((placed_at+make_interval(secs=>ceil(duration_seconds*$2::numeric/100)::int)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now FROM twiggy.orders WHERE id=$1`,
        [order.id, percent],
      );
      testNow = rows[0].now;
      try {
        const result = await call(token, `/orders/${order.id}/cancel`, "POST", {});
        const expected =
          percent === 0
            ? ["PLACED", "CANCELLED"]
            : percent === 10
              ? ["PLACED", "ACCEPTED", "CANCELLED"]
              : [
                  "PLACED",
                  "ACCEPTED",
                  "PREPARING",
                  ...(percent >= 70 ? ["OUT_FOR_DELIVERY"] : []),
                  ...(percent === 100 ? ["DELIVERED"] : []),
                ];
        if (percent < 25) expect(result.status).toBe(200);
        else error(result, 409, "TOO_LATE");
        const detail = Order.parse((await call(token, `/orders/${order.id}`)).body);
        expect(detail.events.map((e) => e.status)).toEqual(expected);
        expect(detail.events.at(-1)?.occurredAt).toBe(testNow);
        const repeat = await call(token, `/orders/${order.id}/cancel`, "POST", {});
        if (percent < 25) expect(repeat.body).toEqual(detail);
        else error(repeat, 409, "TOO_LATE");
        expect(Order.parse((await call(token, `/orders/${order.id}`)).body)).toEqual(detail);
        const row = (
          await migration.query("SELECT next_due FROM twiggy.orders WHERE id=$1", [order.id])
        ).rows[0];
        if (percent < 25 || percent === 100) expect(row.next_due).toBeNull();
        expect(Cart.parse((await call(token, "/cart")).body).items).toEqual([]);
      } finally {
        testNow = undefined;
      }
    },
  );
});
