import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mintEvaluationToken } from "../../apps/server/src/auth/eval.ts";
import type { EvalProfile } from "../../apps/server/src/auth/eval.ts";
import { issueGrant } from "../../apps/server/src/auth/grants.ts";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import type { Principal } from "../../apps/server/src/auth/principal.ts";
import { applyCartCommand, getCart, readCartPolicy } from "../../apps/server/src/commerce/cart.ts";
import type { CartCommand } from "../../apps/server/src/commerce/cart.ts";
import { createPool, transaction } from "../../apps/server/src/db/pool.ts";
import { migrate } from "../../apps/server/src/db/migrate.ts";
import { addAddress, replaceAddress, saveProfile } from "../../apps/server/src/profiles/service.ts";
import { seed } from "../../packages/catalogue/src/index.ts";
import { createPrivateSchemas } from "../../ops/db/bootstrap.ts";
import { assertDisposable, testTargets } from "../../ops/db/targets.ts";

const targets = testTargets();
const admin = createPool(targets.admin, "migration");
const migration = createPool(targets.migration, "migration");
const runtime = createPool(targets.runtime);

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
afterAll(async () => {
  await Promise.all([admin.end(), migration.end(), runtime.end()]);
});

async function owner(overrides: Partial<ReturnType<typeof EvalProfile.parse>> = {}) {
  const { token } = await mintEvaluationToken(runtime, {
    city: "Bengaluru",
    diet: "nonveg",
    allergens: [],
    ...overrides,
  });
  return resolvePrincipal(runtime, undefined, token, "rest");
}

async function registered() {
  const principal = await resolvePrincipal(
    runtime,
    async () => ({
      subject: randomUUID(),
      expiresAt: new Date(Date.now() + 600000),
    }),
    "fixture-verified",
    "rest",
  );
  const address = await addAddress(
    runtime,
    principal,
    {
      label: "Home",
      city: "Bengaluru",
      lat: 13.04221,
      lng: 77.61355,
    },
    randomUUID(),
  );
  const profile = await saveProfile(runtime, principal, {
    diet: "nonveg",
    allergens: [],
    budget: null,
    addressId: address.id,
    version: 0,
  });
  return { principal, address, profile };
}

const add = (
  principal: Principal,
  dishId: string,
  quantity = 1,
  metadata: { expectedVersion?: number; idempotencyKey?: string } = {},
) => applyCartCommand(runtime, principal, { type: "add", dishId, quantity, ...metadata });

async function state(principal: Principal) {
  return readCartPolicy(runtime, principal);
}
async function items(principal: Principal) {
  return (await state(principal)).evaluation.lines.map(({ dishId, quantity }) => ({
    dishId,
    quantity,
  }));
}

// Capture exact persisted state including row versions for rollback assertions.
async function snapshot(principal: Principal) {
  const result = await migration.query(
    `SELECT to_jsonb(c) AS cart,c.xmin::text AS cart_xid,
      (SELECT coalesce(jsonb_agg(jsonb_build_array(to_jsonb(i),i.xmin::text) ORDER BY i.dish_id),'[]') FROM twiggy.cart_items i WHERE i.cart_id=c.id) AS items,
      (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.operation,r.key),'[]') FROM twiggy.receipts r WHERE r.user_id=c.user_id) AS receipts,
      (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.id),'[]') FROM twiggy.confirmations f WHERE f.user_id=c.user_id) AS confirmations
     FROM twiggy.carts c WHERE c.user_id=$1`,
    [principal.userId],
  );
  return result.rows[0];
}

// Confirmation rows are SQL fixtures only. C08 does not implement their issuance or approval.
async function confirmation(principal: Principal, consumed = false) {
  const { rows } = await migration.query<{ id: string }>(
    `INSERT INTO twiggy.confirmations(user_id,cart_id,cart_version,profile_version,address_id,address_version,
       snapshot,hash,total_paise,channel,credential_id,expires_at,consumed_at)
     SELECT c.user_id,c.id,c.version,p.version,a.id,a.version,'{}',$2,10000,$3,$4,
       clock_timestamp()+interval '5 minutes',CASE WHEN $5 THEN clock_timestamp() ELSE NULL END
     FROM twiggy.carts c JOIN twiggy.profiles p ON p.user_id=c.user_id
     JOIN twiggy.addresses a ON a.user_id=p.user_id AND a.id=p.address_id
     WHERE c.user_id=$1 RETURNING id`,
    [principal.userId, Buffer.alloc(32, 1), principal.channel, principal.credentialId, consumed],
  );
  const row = rows[0];
  if (!row) throw new Error("Missing confirmation fixture");
  return row.id;
}

async function invalidated(id: string) {
  return (
    await migration.query<{ invalidated_at: Date | null }>(
      "SELECT invalidated_at FROM twiggy.confirmations WHERE id=$1",
      [id],
    )
  ).rows[0]?.invalidated_at;
}

async function waitForOwnerWaiters(count: number) {
  for (let i = 0; i < 50; i++) {
    const result = await admin.query(
      "SELECT count(*)::int AS count FROM pg_stat_activity WHERE usename='twiggy_runtime' AND wait_event_type='Lock' AND query LIKE $1",
      ["SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE%"],
    );
    if (result.rows[0]?.count >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Expected real concurrent owner-lock waiters");
}

// Independent pools and a held real PostgreSQL owner lock prove both commands
// are queued simultaneously before releasing the lock.
async function race(principal: Principal, first: CartCommand, second: CartCommand) {
  const blocker = await migration.connect();
  const other = createPool(targets.runtime);
  let outcomes:
    | Promise<PromiseSettledResult<Awaited<ReturnType<typeof applyCartCommand>>>[]>
    | undefined;
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE", [principal.userId]);
    outcomes = Promise.allSettled([
      applyCartCommand(runtime, principal, first),
      applyCartCommand(other, principal, second),
    ]);
    await waitForOwnerWaiters(2);
    await blocker.query("COMMIT");
    return await outcomes;
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
    await outcomes;
    await other.end();
  }
}

describe("transactional internal cart commands", () => {
  it("adds, increments, sets, removes and preserves the same base cart and exact versions", async () => {
    const p = await owner();
    const before = await state(p);
    expect(before).toMatchObject({ version: 0, restaurantId: null, limits: {} });
    expect(await add(p, "D0001")).toEqual({ id: before.id, version: 1 });
    expect(await add(p, "D0001", 2, { expectedVersion: 1 })).toEqual({ id: before.id, version: 2 });
    expect(await items(p)).toEqual([{ dishId: "D0001", quantity: 3 }]);
    expect(
      await applyCartCommand(runtime, p, {
        type: "set",
        dishId: "D0001",
        quantity: 1,
        expectedVersion: 2,
      }),
    ).toEqual({ id: before.id, version: 3 });
    expect(await add(p, "D0005")).toEqual({ id: before.id, version: 4 });
    expect(await applyCartCommand(runtime, p, { type: "remove", dishId: "D0001" })).toEqual({
      id: before.id,
      version: 5,
    });
    expect(await items(p)).toEqual([{ dishId: "D0005", quantity: 1 }]);
    expect(await applyCartCommand(runtime, p, { type: "remove", dishId: "D0005" })).toEqual({
      id: before.id,
      version: 6,
    });
    expect(await state(p)).toMatchObject({
      id: before.id,
      version: 6,
      restaurantId: null,
      evaluation: { lines: [], etaMinutes: null },
    });
    await expect(
      applyCartCommand(runtime, p, { type: "remove", dishId: "D0005" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      applyCartCommand(runtime, p, { type: "set", dishId: "D0005", quantity: 1 }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("atomically swaps existing targets with merged quantities and can change merchant when the sole line is replaced", async () => {
    const p = await owner();
    await add(p, "D0001", 2);
    await add(p, "D0005", 3);
    await applyCartCommand(runtime, p, {
      type: "swap",
      fromDishId: "D0001",
      toDishId: "D0005",
      expectedVersion: 2,
    });
    expect(await items(p)).toEqual([{ dishId: "D0005", quantity: 5 }]);
    expect((await state(p)).version).toBe(3);
    await applyCartCommand(runtime, p, {
      type: "swap",
      fromDishId: "D0005",
      toDishId: "D0618",
      expectedVersion: 3,
    });
    expect(await state(p)).toMatchObject({ version: 4, restaurantId: "R025" });
    expect(await items(p)).toEqual([{ dishId: "D0618", quantity: 5 }]);
    await expect(
      applyCartCommand(runtime, p, { type: "swap", fromDishId: "D0001", toDishId: "D0618" }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rolls back invalid swaps and mixed-restaurant additions including requested limits and receipt", async () => {
    const p = await owner({ diet: "veg", allergens: ["peanut"] });
    await add(p, "D0001", 2);
    await add(p, "D0005");
    const review = await confirmation(p);
    const before = await snapshot(p);
    for (const [toDishId, code] of [
      ["D9999", "NOT_FOUND"],
      ["D0002", "DIET_VIOLATION"],
      ["D0010", "ALLERGEN_CONFLICT"],
      ["D0618", "MIXED_RESTAURANT"],
      ["D0030", "WRONG_CITY"],
      ["D0304", "RESTAURANT_CLOSED"],
    ] as const) {
      await expect(
        applyCartCommand(runtime, p, {
          type: "swap",
          fromDishId: "D0001",
          toDishId,
          limits: { maxTotal: 1000 },
          idempotencyKey: randomUUID(),
        }),
      ).rejects.toMatchObject({ code });
      expect(await snapshot(p)).toEqual(before);
    }
    await expect(add(p, "D0618")).rejects.toMatchObject({ code: "MIXED_RESTAURANT" });
    expect(await invalidated(review)).toBeNull();
    expect(await snapshot(p)).toEqual(before);
  });

  it("enforces positive integer per-line and aggregate quantities inclusive of 50", async () => {
    const p = await owner();
    for (const quantity of [0, 51, -1, 1.1, "1"]) {
      await expect(
        applyCartCommand(runtime, p, { type: "add", dishId: "D0001", quantity } as CartCommand),
      ).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    }
    await add(p, "D0001", 1);
    await applyCartCommand(runtime, p, { type: "set", dishId: "D0001", quantity: 50 });
    const before = await snapshot(p);
    await expect(add(p, "D0001")).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    await expect(add(p, "D0005")).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    await expect(
      applyCartCommand(runtime, p, { type: "set", dishId: "D0001", quantity: 0 }),
    ).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    await expect(
      applyCartCommand(runtime, p, { type: "set", dishId: "D0001", quantity: 51 }),
    ).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
    expect(await snapshot(p)).toEqual(before);
    await applyCartCommand(runtime, p, { type: "set", dishId: "D0001", quantity: 25 });
    await add(p, "D0005", 25);
    expect((await state(p)).evaluation.totalQuantity).toBe(50);
    await expect(add(p, "D0005")).rejects.toMatchObject({ code: "INVALID_QUANTITY" });
  });

  it("enforces complete candidate diet, allergies, spice, ETA and tightest persisted constraints", async () => {
    const p = await owner({ diet: "jain", allergens: ["peanut"] });
    for (const [id, code] of [
      ["D0001", "DIET_VIOLATION"],
      ["D0010", "ALLERGEN_CONFLICT"],
    ] as const)
      await expect(add(p, id)).rejects.toMatchObject({ code });
    await expect(
      applyCartCommand(runtime, p, {
        type: "add",
        dishId: "D0013",
        quantity: 1,
        limits: { maxEtaMinutes: 38 },
      }),
    ).rejects.toMatchObject({ code: "ETA_EXCEEDED" });
    await expect(
      applyCartCommand(runtime, p, {
        type: "add",
        dishId: "D0005",
        quantity: 1,
        limits: { maxSpice: 1 },
      }),
    ).rejects.toMatchObject({ code: "SPICE_CONFLICT" });
    await applyCartCommand(runtime, p, {
      type: "add",
      dishId: "D0013",
      quantity: 1,
      limits: { diet: "jain", maxTotal: 300, maxSpice: 0, maxEtaMinutes: 39, allergens: ["soy"] },
    });
    const before = await snapshot(p);
    for (const limits of [
      { diet: "nonveg" as const },
      { maxTotal: 301 },
      { maxEtaMinutes: 40 },
      { maxSpice: 1 },
      { minSpice: 1 },
    ]) {
      await expect(
        applyCartCommand(runtime, p, { type: "tighten", expectedVersion: 1, limits }),
      ).rejects.toMatchObject({ status: 409, code: "LIMITS_CONFLICT" });
      expect(await snapshot(p)).toEqual(before);
    }
    await applyCartCommand(runtime, p, {
      type: "tighten",
      expectedVersion: 1,
      limits: { maxTotal: undefined, allergens: ["gluten"] },
    });
    expect((await state(p)).limits).toEqual({
      diet: "jain",
      maxTotal: 300,
      maxSpice: 0,
      maxEtaMinutes: 39,
      allergens: ["gluten", "soy"],
    });
    await expect(add(p, "D0003")).rejects.toMatchObject({ code: "ALLERGEN_CONFLICT" });
    expect((await state(p)).evaluation.budgetPaise).toBe(30000);
  });

  it("allows tightening and removal to recover a blocked cart without loosening stored restrictions", async () => {
    const p = await owner();
    await add(p, "D0001");
    await add(p, "D0002");
    await add(p, "D0010");
    const review = await confirmation(p);
    const limits = { diet: "jain", allergens: ["peanut"], maxSpice: 0 } as const;
    await applyCartCommand(runtime, p, {
      type: "tighten",
      expectedVersion: 3,
      limits: { ...limits, allergens: [...limits.allergens] },
    });
    const invalidation = await invalidated(review);
    expect(invalidation).toBeInstanceOf(Date);
    expect((await state(p)).evaluation.violations).toEqual([
      "DIET_VIOLATION",
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
    ]);
    await expect(add(p, "D0013")).rejects.toMatchObject({ code: "DIET_VIOLATION" });
    await applyCartCommand(runtime, p, { type: "remove", dishId: "D0001" });
    expect((await state(p)).evaluation.violations).toContain("DIET_VIOLATION");
    await applyCartCommand(runtime, p, { type: "remove", dishId: "D0002" });
    expect((await state(p)).evaluation.violations).toEqual(["ALLERGEN_CONFLICT", "SPICE_CONFLICT"]);
    await applyCartCommand(runtime, p, { type: "remove", dishId: "D0010" });
    expect(await state(p)).toMatchObject({
      version: 7,
      restaurantId: null,
      limits,
      evaluation: { violations: [], lines: [] },
    });
    await add(p, "D0013");
    expect((await state(p)).limits).toEqual(limits);
  });

  it("allows an explicit registered reset only, clearing constraints and lines and invalidating review", async () => {
    const { principal: p } = await registered();
    await applyCartCommand(runtime, p, {
      type: "add",
      dishId: "D0001",
      quantity: 1,
      limits: { maxTotal: 400 },
    });
    const review = await confirmation(p);
    const before = await snapshot(p);
    const external = await issueGrant(runtime, p);
    const externalPrincipal = await resolvePrincipal(runtime, undefined, external.token, "mcp");
    await expect(
      applyCartCommand(runtime, externalPrincipal, { type: "reset", expectedVersion: 2 }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      applyCartCommand(runtime, p, { type: "reset", expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await snapshot(p)).toEqual(before);
    await applyCartCommand(runtime, p, { type: "reset", expectedVersion: 2 });
    expect(await state(p)).toMatchObject({
      version: 3,
      limits: {},
      restaurantId: null,
      evaluation: { lines: [] },
    });
    expect(await invalidated(review)).toBeInstanceOf(Date);
    const e = await owner();
    await add(e, "D0001");
    await expect(
      applyCartCommand(runtime, e, { type: "reset", expectedVersion: 1 }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await items(e)).toEqual([{ dishId: "D0001", quantity: 1 }]);
  });

  it("rejects stale versions before changing lines, constraints or receipts", async () => {
    const p = await owner();
    await add(p, "D0001", 1, { expectedVersion: 0 });
    const before = await snapshot(p);
    await expect(
      applyCartCommand(runtime, p, {
        type: "set",
        dishId: "D0001",
        quantity: 2,
        expectedVersion: 0,
        limits: { maxTotal: 1000 },
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409, code: "VERSION_CONFLICT" });
    expect(await snapshot(p)).toEqual(before);
  });

  it("serializes independent additions on distinct connections without losing increments", async () => {
    const p = await owner();
    const outcomes = await race(
      p,
      { type: "add", dishId: "D0001", quantity: 1 },
      { type: "add", dishId: "D0001", quantity: 2 },
    );
    expect(outcomes.every((outcome) => outcome.status === "fulfilled")).toBe(true);
    expect(
      outcomes
        .flatMap((outcome) => (outcome.status === "fulfilled" ? [outcome.value.version] : []))
        .sort(),
    ).toEqual([1, 2]);
    expect(await items(p)).toEqual([{ dishId: "D0001", quantity: 3 }]);
    const distinct = await race(
      p,
      { type: "add", dishId: "D0003", quantity: 1 },
      { type: "add", dishId: "D0005", quantity: 1 },
    );
    expect(distinct.every((outcome) => outcome.status === "fulfilled")).toBe(true);
    expect((await state(p)).version).toBe(4);
    expect(await items(p)).toEqual([
      { dishId: "D0001", quantity: 3 },
      { dishId: "D0003", quantity: 1 },
      { dishId: "D0005", quantity: 1 },
    ]);
  });

  it("serializes competing expected versions so only one proposal commits", async () => {
    const p = await owner();
    const outcomes = await race(
      p,
      { type: "add", dishId: "D0001", quantity: 1, expectedVersion: 0 },
      { type: "add", dishId: "D0005", quantity: 1, expectedVersion: 0 },
    );
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === "rejected")).toEqual([
      expect.objectContaining({ reason: expect.objectContaining({ code: "VERSION_CONFLICT" }) }),
    ]);
    expect((await state(p)).version).toBe(1);
    expect(await items(p)).toHaveLength(1);
  });

  it("deduplicates concurrent identical keys before comparing stale versions and returns the original receipt", async () => {
    const p = await owner();
    const key = randomUUID();
    const command: CartCommand = {
      type: "add",
      dishId: "D0001",
      quantity: 2,
      expectedVersion: 0,
      idempotencyKey: key,
      limits: { allergens: ["soy", "peanut"] },
    };
    const outcomes = await race(p, command, {
      ...command,
      limits: { allergens: ["peanut", "soy"] },
    });
    const cart = await state(p);
    expect(outcomes).toEqual(
      Array(2).fill({ status: "fulfilled", value: { id: cart.id, version: 1 } }),
    );
    expect(await items(p)).toEqual([{ dishId: "D0001", quantity: 2 }]);
    await add(p, "D0005");
    const review = await confirmation(p);
    expect(await applyCartCommand(runtime, p, command)).toEqual({ id: cart.id, version: 1 });
    expect(await invalidated(review)).toBeNull();
    expect((await state(p)).version).toBe(2);
    const { rows } = await migration.query(
      "SELECT result,octet_length(request_hash)::int AS bytes,expires_at>clock_timestamp()+interval '23 hours 59 minutes' AS valid FROM twiggy.receipts WHERE user_id=$1 AND operation='cart.add' AND key=$2",
      [p.userId, key],
    );
    expect(rows).toEqual([{ result: { id: cart.id, version: 1 }, bytes: 32, valid: true }]);
  });

  it("rejects different request content under the same owner/operation/key, isolates operation and owner", async () => {
    const a = await owner();
    const b = await owner();
    const key = randomUUID();
    await add(a, "D0001", 1, { idempotencyKey: key });
    const before = await snapshot(a);
    await expect(add(a, "D0005", 1, { idempotencyKey: key })).rejects.toMatchObject({
      status: 409,
      code: "KEY_REUSED",
    });
    expect(await snapshot(a)).toEqual(before);
    await applyCartCommand(runtime, a, {
      type: "set",
      dishId: "D0001",
      quantity: 3,
      idempotencyKey: key,
    });
    await add(b, "D0005", 1, { idempotencyKey: key });
    expect(await items(a)).toEqual([{ dishId: "D0001", quantity: 3 }]);
    expect(await items(b)).toEqual([{ dishId: "D0005", quantity: 1 }]);
    await expect(
      applyCartCommand(runtime, b, { type: "remove", dishId: "D0001" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      applyCartCommand(runtime, b, {
        type: "add",
        dishId: "D0001",
        quantity: 1,
        userId: a.userId,
      } as CartCommand),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  });

  it("treats expired receipts as fresh commands using database time and retains a single new receipt", async () => {
    const p = await owner();
    const key = randomUUID();
    await add(p, "D0001", 1, { idempotencyKey: key });
    await migration.query(
      "UPDATE twiggy.receipts SET expires_at=clock_timestamp()-interval '1 second' WHERE user_id=$1 AND operation='cart.add' AND key=$2",
      [p.userId, key],
    );
    const second = await add(p, "D0001", 2, { idempotencyKey: key });
    expect(second.version).toBe(2);
    expect(await items(p)).toEqual([{ dishId: "D0001", quantity: 3 }]);
    const { rows } = await migration.query(
      "SELECT result,expires_at BETWEEN clock_timestamp()+interval '23 hours 59 minutes' AND clock_timestamp()+interval '24 hours' AS retained FROM twiggy.receipts WHERE user_id=$1 AND operation='cart.add' AND key=$2",
      [p.userId, key],
    );
    expect(rows).toEqual([{ result: second, retained: true }]);
  });

  it("rolls back line changes, version, constraints, confirmation invalidation and receipt on late database failure", async () => {
    const p = await owner();
    await add(p, "D0001", 2);
    const review = await confirmation(p);
    const before = await snapshot(p);
    const key = randomUUID();
    await migration.query(`CREATE FUNCTION twiggy.fail_cart_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.operation='cart.swap' THEN RAISE EXCEPTION 'injected late failure'; END IF; RETURN NEW; END; $$;
      CREATE TRIGGER fail_cart_receipt BEFORE INSERT ON twiggy.receipts FOR EACH ROW EXECUTE FUNCTION twiggy.fail_cart_receipt()`);
    const command = {
      type: "swap",
      fromDishId: "D0001",
      toDishId: "D0005",
      expectedVersion: 1,
      limits: { maxTotal: 1000 },
      idempotencyKey: key,
    } as const;
    try {
      await expect(applyCartCommand(runtime, p, command)).rejects.toMatchObject({ code: "P0001" });
      expect(await snapshot(p)).toEqual(before);
      expect(await invalidated(review)).toBeNull();
    } finally {
      await migration.query(
        "DROP TRIGGER fail_cart_receipt ON twiggy.receipts; DROP FUNCTION twiggy.fail_cart_receipt()",
      );
    }
    expect((await applyCartCommand(runtime, p, command)).version).toBe(2);
    expect(await items(p)).toEqual([{ dishId: "D0005", quantity: 2 }]);
    expect(await invalidated(review)).toBeInstanceOf(Date);
  });

  it("rechecks a revoked credential after waiting for its real owner lock", async () => {
    const p = await owner();
    const blocker = await migration.connect();
    let outcome: Promise<unknown> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM twiggy.users WHERE id=$1 FOR UPDATE", [p.userId]);
      const pending = applyCartCommand(runtime, p, { type: "add", dishId: "D0001", quantity: 1 });
      outcome = expect(pending).rejects.toMatchObject({ status: 401 });
      await waitForOwnerWaiters(1);
      await blocker.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
        p.credentialId,
      ]);
      await blocker.query("COMMIT");
      await outcome;
      expect((await snapshot(p)).items).toEqual([]);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await outcome;
    }
  });

  it("invalidates every outstanding confirmation on edits and undo, preserving consumed history", async () => {
    const p = await owner();
    await add(p, "D0001");
    const first = await confirmation(p);
    const second = await confirmation(p);
    const consumed = await confirmation(p, true);
    await add(p, "D0005");
    const timestamp = await invalidated(first);
    expect(timestamp).toBeInstanceOf(Date);
    expect(await invalidated(second)).toBeInstanceOf(Date);
    expect(await invalidated(consumed)).toBeNull();
    const third = await confirmation(p);
    await applyCartCommand(runtime, p, { type: "remove", dishId: "D0005" });
    expect(await invalidated(first)).toEqual(timestamp);
    expect(await invalidated(third)).toBeInstanceOf(Date);
    expect(await items(p)).toEqual([{ dishId: "D0001", quantity: 1 }]);
    expect((await state(p)).version).toBe(3);
  });

  it("keeps a no-op tightening version stable but invalidates on each accepted line edit", async () => {
    const p = await owner();
    const initial = await applyCartCommand(runtime, p, {
      type: "add",
      dishId: "D0001",
      quantity: 1,
      limits: { allergens: ["peanut"], maxTotal: 500 },
    });
    const review = await confirmation(p);
    const key = randomUUID();
    const before = await snapshot(p);
    const noop = await applyCartCommand(runtime, p, {
      type: "tighten",
      expectedVersion: initial.version,
      limits: { allergens: [], maxTotal: 500 },
      idempotencyKey: key,
    });
    expect(noop).toEqual(initial);
    expect(await invalidated(review)).toBeNull();
    expect((await snapshot(p)).cart_xid).toEqual(before.cart_xid);
    await applyCartCommand(runtime, p, {
      type: "set",
      dishId: "D0001",
      quantity: 1,
      expectedVersion: initial.version,
    });
    expect((await state(p)).version).toBe(initial.version + 1);
    expect(await invalidated(review)).toBeInstanceOf(Date);
    expect(
      await applyCartCommand(runtime, p, {
        type: "tighten",
        expectedVersion: initial.version,
        limits: { allergens: [], maxTotal: 500 },
        idempotencyKey: key,
      }),
    ).toEqual(initial);
  });

  it("invalidates on profile and selected address changes, but not on unrelated address edits", async () => {
    const { principal: p, address, profile } = await registered();
    const review = await confirmation(p);
    const changed = await saveProfile(runtime, p, { ...profile, diet: "veg" });
    expect(await invalidated(review)).toBeInstanceOf(Date);
    expect((await state(p)).version).toBe(2);
    const second = await confirmation(p);
    await expect(saveProfile(runtime, p, profile)).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect(await invalidated(second)).toBeNull();
    const other = await addAddress(
      runtime,
      p,
      { label: "Other", city: "Pune", lat: 18.51159, lng: 73.874473 },
      randomUUID(),
    );
    await replaceAddress(runtime, p, other.id, {
      label: "Other edit",
      city: other.city,
      lat: other.lat,
      lng: other.lng,
      version: other.version,
    });
    expect(await invalidated(second)).toBeNull();
    expect((await state(p)).version).toBe(2);
    const updated = await replaceAddress(runtime, p, address.id, {
      label: "Home edit",
      city: address.city,
      lat: address.lat,
      lng: address.lng,
      version: address.version,
    });
    expect(await invalidated(second)).toBeInstanceOf(Date);
    const third = await confirmation(p);
    await replaceAddress(runtime, p, address.id, {
      label: address.label,
      city: address.city,
      lat: address.lat,
      lng: address.lng,
      version: updated.version,
    });
    expect(await invalidated(third)).toBeInstanceOf(Date);
    const fourth = await confirmation(p);
    await saveProfile(runtime, p, { ...changed, addressId: other.id });
    expect(await invalidated(fourth)).toBeInstanceOf(Date);
    expect((await state(p)).version).toBe(5);
  });

  it("rejects accumulated overspend for add, increment, absolute set and merged swap without state changes", async () => {
    const p = await owner({ budget: 650 });
    await add(p, "D0001");
    await add(p, "D0005");
    const cart = await getCart(runtime, p);
    expect(cart).toMatchObject({ totalPaise: 62900, budgetPaise: 65000, version: 2 });
    const review = await confirmation(p);
    const before = await snapshot(p);
    for (const command of [
      { type: "add", dishId: "D0013", quantity: 1 },
      { type: "add", dishId: "D0001", quantity: 1 },
      { type: "set", dishId: "D0005", quantity: 2 },
      { type: "swap", fromDishId: "D0005", toDishId: "D0001" },
    ] satisfies CartCommand[]) {
      await expect(
        applyCartCommand(runtime, p, {
          ...command,
          expectedVersion: 2,
          idempotencyKey: randomUUID(),
        }),
      ).rejects.toMatchObject({ status: 422, code: "BUDGET_EXCEEDED" });
      expect(await snapshot(p)).toEqual(before);
      expect(await invalidated(review)).toBeNull();
    }
    await applyCartCommand(runtime, p, {
      type: "swap",
      fromDishId: "D0001",
      toDishId: "D0005",
      expectedVersion: 2,
    });
    expect(await getCart(runtime, p)).toMatchObject({
      items: [{ quantity: 2, linePaise: 57200, dish: { id: "D0005", pricePaise: 28600 } }],
      totalPaise: 57200,
      version: 3,
    });
    expect(await invalidated(review)).toBeInstanceOf(Date);
  });

  it("serializes individually affordable concurrent additions against the combined budget", async () => {
    const p = await owner({ budget: 500 });
    const outcomes = await race(
      p,
      { type: "add", dishId: "D0001", quantity: 1, idempotencyKey: randomUUID() },
      { type: "add", dishId: "D0005", quantity: 1, idempotencyKey: randomUUID() },
    );
    expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === "rejected")).toEqual([
      expect.objectContaining({ reason: expect.objectContaining({ code: "BUDGET_EXCEEDED" }) }),
    ]);
    const cart = await getCart(runtime, p);
    expect(cart.version).toBe(1);
    expect(cart.items).toHaveLength(1);
    expect([34300, 28600]).toContain(cart.totalPaise);
    expect((await snapshot(p)).receipts).toHaveLength(1);
  });

  it("waits on current catalogue prices and rejects a formerly affordable candidate after a committed price change", async () => {
    const p = await owner({ budget: 343 });
    const before = await snapshot(p);
    const blocker = await migration.connect();
    let outcome: Promise<unknown> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'");
      outcome = expect(add(p, "D0001", 1, { idempotencyKey: randomUUID() })).rejects.toMatchObject({
        code: "BUDGET_EXCEEDED",
      });
      let waiting = false;
      for (let i = 0; i < 50; i++) {
        const { rows } = await admin.query(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE usename='twiggy_runtime' AND wait_event_type='Lock' AND query LIKE 'SELECT twiggy.lock_cart_catalogue%'",
        );
        if (rows[0]?.count >= 1) {
          waiting = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      expect(waiting).toBe(true);
      await blocker.query("COMMIT");
      await outcome;
      expect(await snapshot(p)).toEqual(before);
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await outcome;
      await migration.query("UPDATE twiggy.dishes SET price_paise=34300 WHERE id='D0001'");
    }
    await add(p, "D0001");
    expect((await getCart(runtime, p)).totalPaise).toBe(34300);
  });

  it("holds actual shared catalogue row locks on dishes and restaurants without granting catalogue writes", async () => {
    const grant = (
      await migration.query(
        `SELECT p.prosecdef AS definer,p.proconfig AS settings,
        has_function_privilege('twiggy_runtime',p.oid,'EXECUTE') AS runtime_execute,
        EXISTS (SELECT 1 FROM aclexplode(p.proacl) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE') AS public_execute
       FROM pg_proc p WHERE p.oid='twiggy.lock_cart_catalogue(text[])'::regprocedure`,
      )
    ).rows[0];
    expect(grant).toEqual({
      definer: true,
      settings: ["search_path=pg_catalog"],
      runtime_execute: true,
      public_execute: false,
    });
    const reader = await runtime.connect();
    const writer = await migration.connect();
    try {
      await reader.query("BEGIN");
      await reader.query("SELECT twiggy.lock_cart_catalogue($1::text[])", [["D0001"]]);
      await writer.query("BEGIN");
      await writer.query("SET LOCAL lock_timeout='100ms'");
      await expect(
        writer.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'"),
      ).rejects.toMatchObject({ code: "55P03" });
      await writer.query("ROLLBACK");
      await writer.query("BEGIN");
      await writer.query("SET LOCAL lock_timeout='100ms'");
      await expect(
        writer.query("UPDATE twiggy.restaurants SET is_open=false WHERE id='R001'"),
      ).rejects.toMatchObject({ code: "55P03" });
      await writer.query("ROLLBACK");
      await reader.query("COMMIT");
      await writer.query("BEGIN");
      await writer.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'");
      await writer.query("ROLLBACK");
    } finally {
      await reader.query("ROLLBACK");
      await writer.query("ROLLBACK");
      reader.release();
      writer.release();
    }
    await expect(
      runtime.query("SELECT id FROM twiggy.serving_dishes WHERE id='D0001' FOR SHARE"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runtime.query("UPDATE twiggy.dishes SET price_paise=1 WHERE id='D0001'"),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runtime.query("SELECT twiggy.lock_cart_catalogue($1::text[])", [["not-an-id"]]),
    ).rejects.toMatchObject({ code: "22023" });
  });
});

describe("Phase 02 PostgreSQL schema constraints and scoped grants", () => {
  it("enforces merchant relationships and cart item bounds while cascading only cart lines", async () => {
    const p = await owner();
    const cartId = (await add(p, "D0001")).id;
    for (const [id, restaurant, qty, code] of [
      ["D0005", "R001", 0, "23514"],
      ["D0005", "R001", 51, "23514"],
      ["D0030", "R001", 1, "23503"],
      ["D0618", "R025", 1, "23503"],
      ["D0001", "R001", 1, "23505"],
    ] as const)
      await expect(
        runtime.query(
          "INSERT INTO twiggy.cart_items(cart_id,restaurant_id,dish_id,qty) VALUES ($1,$2,$3,$4)",
          [cartId, restaurant, id, qty],
        ),
      ).rejects.toMatchObject({ code });
    await expect(
      runtime.query("UPDATE twiggy.carts SET restaurant_id='R025' WHERE id=$1", [cartId]),
    ).rejects.toMatchObject({ code: "23503" });
    await expect(
      runtime.query("DELETE FROM twiggy.carts WHERE id=$1", [cartId]),
    ).rejects.toMatchObject({ code: "42501" });
    await migration.query("DELETE FROM twiggy.carts WHERE id=$1", [cartId]);
    expect(
      (
        await migration.query(
          "SELECT count(*)::int AS count FROM twiggy.cart_items WHERE cart_id=$1",
          [cartId],
        )
      ).rows[0]?.count,
    ).toBe(0);
  });

  it("guards confirmation cross-owner keys, versions, hash, expiry, channel and monetary checks", async () => {
    const p = await owner();
    const q = await owner();
    const id = await confirmation(p);
    const other = await confirmation(q);
    const row = (
      await migration.query(
        "SELECT cart_id,address_id,credential_id FROM twiggy.confirmations WHERE id=$1",
        [other],
      )
    ).rows[0];
    for (const [sql, value, code] of [
      ["cart_id=$2", row.cart_id, "23503"],
      ["address_id=$2", row.address_id, "23503"],
      ["credential_id=$2", row.credential_id, "23503"],
      ["cart_version=$2", -1, "23514"],
      ["profile_version=$2", "9007199254740992", "23514"],
      ["address_version=$2", -1, "23514"],
      ["hash=$2", Buffer.alloc(31), "23514"],
      ["total_paise=$2", 0, "23514"],
      ["total_paise=$2", 5000001, "23514"],
      ["channel=$2", "web", "23514"],
      ["expires_at=$2", new Date(0), "23514"],
      ["snapshot=$2", JSON.stringify([]), "23514"],
    ] as const)
      await expect(
        migration.query(`UPDATE twiggy.confirmations SET ${sql} WHERE id=$1`, [id, value]),
      ).rejects.toMatchObject({ code });
    await expect(
      migration.query("UPDATE twiggy.confirmations SET extra_at=clock_timestamp() WHERE id=$1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      runtime.query("UPDATE twiggy.confirmations SET snapshot='{}' WHERE id=$1", [id]),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      runtime.query("DELETE FROM twiggy.confirmations WHERE id=$1", [id]),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("enforces order ownership, unique confirmation, status/bounds and immutable history", async () => {
    const p = await owner();
    const q = await owner();
    const id = await confirmation(p);
    async function insert(userId: string, confirmationId: string) {
      return runtime.query<{ id: string }>(
        `INSERT INTO twiggy.orders(user_id,confirmation_id,placed_at,total_paise,delivery,restaurant,eta_minutes,status,next_due,duration_seconds)
         VALUES ($1,$2,clock_timestamp(),10000,'{}','{}',20,'PLACED',clock_timestamp()+interval '1 minute',1200) RETURNING id`,
        [userId, confirmationId],
      );
    }
    await expect(insert(q.userId, id)).rejects.toMatchObject({ code: "23503" });
    const order = (await insert(p.userId, id)).rows[0]?.id;
    if (!order) throw new Error("Missing order fixture");
    await expect(insert(p.userId, id)).rejects.toMatchObject({ code: "23505" });
    for (const [sql, value] of [
      ["status=$2", "UNKNOWN"],
      ["total_paise=$2", 0],
      ["eta_minutes=$2", 0],
      ["duration_seconds=$2", -1],
      ["delivery=$2", JSON.stringify([])],
      ["next_due=$2", null],
    ] as const)
      await expect(
        migration.query(`UPDATE twiggy.orders SET ${sql} WHERE id=$1`, [order, value]),
      ).rejects.toMatchObject({ code: "23514" });
    // Historical dish ID is deliberately independent of the live catalogue.
    await runtime.query(
      "INSERT INTO twiggy.order_items(order_id,dish_id,name,qty,unit_paise,facts) VALUES ($1,'D9999','Historical dish',1,10000,'{}')",
      [order],
    );
    await expect(
      runtime.query(
        "INSERT INTO twiggy.order_items(order_id,dish_id,name,qty,unit_paise,facts) VALUES ($1,'D9998','Invalid',51,10000,'{}')",
        [order],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      runtime.query(
        "INSERT INTO twiggy.order_items(order_id,dish_id,name,qty,unit_paise,facts) VALUES ($1,'D9998','Invalid',1,0,'{}')",
        [order],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await runtime.query(
      "INSERT INTO twiggy.events(order_id,seq,status,occurred_at,recorded_at) VALUES ($1,1,'PLACED',clock_timestamp(),clock_timestamp())",
      [order],
    );
    for (const [seq, status, code] of [
      [1, "ACCEPTED", "23505"],
      [2, "PLACED", "23505"],
      [0, "ACCEPTED", "23514"],
      [2, "UNKNOWN", "23514"],
    ] as const)
      await expect(
        runtime.query(
          "INSERT INTO twiggy.events(order_id,seq,status,occurred_at,recorded_at) VALUES ($1,$2,$3,clock_timestamp(),clock_timestamp())",
          [order, seq, status],
        ),
      ).rejects.toMatchObject({ code });
    for (const sql of [
      "UPDATE twiggy.order_items SET qty=2 WHERE order_id=$1",
      "DELETE FROM twiggy.order_items WHERE order_id=$1",
      "UPDATE twiggy.events SET status='ACCEPTED' WHERE order_id=$1",
      "DELETE FROM twiggy.events WHERE order_id=$1",
      "UPDATE twiggy.orders SET total_paise=1 WHERE id=$1",
      "DELETE FROM twiggy.orders WHERE id=$1",
    ])
      await expect(runtime.query(sql, [order])).rejects.toMatchObject({ code: "42501" });
    await runtime.query(
      "UPDATE twiggy.orders SET status='ACCEPTED',next_due=clock_timestamp()+interval '1 minute' WHERE id=$1",
      [order],
    );
    await expect(
      migration.query("DELETE FROM twiggy.orders WHERE id=$1", [order]),
    ).rejects.toMatchObject({ code: "23503" });
  });
});
