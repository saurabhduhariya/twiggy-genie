import { createHash } from "node:crypto";
import { z } from "zod";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { readReceipt, storeReceipt } from "../db/receipts.ts";
import { Cart, DishId, Id, Limits, Quantity, Version } from "../http/contracts.ts";
import { conflict, forbidden, HttpError, notFound, unavailable } from "../http/errors.ts";
import { invalidateConfirmations, lockCart, lockConfirmations } from "./cart-state.ts";
import { strictestDiet } from "./eligibility.ts";
import { evaluateCartUnderOwnerLock } from "./policy.ts";

const metadata = {
  expectedVersion: Version.optional(),
  limits: Limits.optional(),
  idempotencyKey: Id.optional(),
};
const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("add"), dishId: DishId, quantity: Quantity, ...metadata }),
  z.strictObject({ type: z.literal("set"), dishId: DishId, quantity: Quantity, ...metadata }),
  z.strictObject({ type: z.literal("remove"), dishId: DishId, ...metadata }),
  z.strictObject({ type: z.literal("swap"), fromDishId: DishId, toDishId: DishId, ...metadata }),
  z.strictObject({
    type: z.literal("tighten"),
    expectedVersion: Version,
    limits: Limits,
    idempotencyKey: Id.optional(),
  }),
  z.strictObject({
    type: z.literal("reset"),
    expectedVersion: Version,
    idempotencyKey: Id.optional(),
  }),
]);
export type CartCommand = z.infer<typeof commandSchema>;

function limitsConflict() {
  return new HttpError(
    409,
    "LIMITS_CONFLICT",
    "Cart constraints require explicit reset or compatible tightening",
  );
}

// Persist request constraints only. The current profile is independently applied
// by C07, so changing registered settings never silently erases request limits.
function tightenLimits(persisted: Limits, request: Limits): Limits {
  if (
    persisted.diet &&
    request.diet &&
    strictestDiet(persisted.diet, request.diet) !== request.diet
  )
    throw limitsConflict();
  for (const key of ["maxTotal", "maxEtaMinutes", "maxSpice"] as const) {
    const before = persisted[key];
    const after = request[key];
    if (before !== undefined && after !== undefined && after > before) throw limitsConflict();
  }
  if (
    persisted.minSpice !== undefined &&
    request.minSpice !== undefined &&
    request.minSpice < persisted.minSpice
  )
    throw limitsConflict();
  const result: Limits = {
    ...persisted,
    ...Object.fromEntries(Object.entries(request).filter(([, value]) => value !== undefined)),
  };
  if (persisted.allergens || request.allergens)
    result.allergens = [
      ...new Set([...(persisted.allergens ?? []), ...(request.allergens ?? [])]),
    ].sort();
  const parsed = Limits.safeParse(result);
  if (!parsed.success) throw limitsConflict();
  return parsed.data;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item))
      return Object.fromEntries(
        Object.entries(item).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      );
    return item;
  });
}

function requestHash(command: CartCommand) {
  const { idempotencyKey: _key, ...request } = command;
  if ("limits" in request && request.limits?.allergens)
    request.limits = { ...request.limits, allergens: [...request.limits.allergens].sort() };
  return createHash("sha256").update(canonicalJson(request)).digest();
}

type CartLine = { dishId: string; quantity: number };
export async function loadLines(
  client: PoolClient,
  userId: string,
  cartId: string,
): Promise<CartLine[]> {
  return (
    await client.query<CartLine>(
      `SELECT i.dish_id AS "dishId",i.qty AS quantity FROM twiggy.cart_items i
     JOIN twiggy.carts c ON c.id=i.cart_id WHERE c.user_id=$1 AND c.id=$2 ORDER BY i.dish_id`,
      [userId, cartId],
    )
  ).rows;
}

function proposedLines(current: CartLine[], command: CartCommand) {
  const next = new Map(current.map((line) => [line.dishId, line.quantity]));
  switch (command.type) {
    case "add":
      next.set(command.dishId, (next.get(command.dishId) ?? 0) + command.quantity);
      break;
    case "set":
      if (!next.has(command.dishId)) throw notFound();
      next.set(command.dishId, command.quantity);
      break;
    case "remove":
      if (!next.delete(command.dishId)) throw notFound();
      break;
    case "swap": {
      const quantity = next.get(command.fromDishId);
      if (quantity === undefined) throw notFound();
      next.delete(command.fromDishId);
      next.set(command.toDishId, (next.get(command.toDishId) ?? 0) + quantity);
      break;
    }
    case "reset":
      next.clear();
      break;
    case "tighten":
      break;
  }
  return [...next]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([dishId, quantity]) => ({ dishId, quantity }));
}

export function assertPolicy(violations: string[], recovery: boolean) {
  const structural = [
    "INVALID_REQUEST",
    "NOT_FOUND",
    "UNAVAILABLE",
    "MIXED_RESTAURANT",
    "INVALID_QUANTITY",
  ];
  const reason = violations.find((code) => !recovery || structural.includes(code));
  if (!reason) return;
  if (reason === "UNAVAILABLE") throw unavailable();
  if (reason === "NOT_FOUND") throw notFound();
  if (reason === "PROFILE_REQUIRED")
    throw new HttpError(404, reason, "Profile and delivery address required");
  throw new HttpError(422, reason, "Candidate cart violates commerce policy");
}

// Current owner-scoped evaluation, with authoritative catalogue prices.
export function readCartPolicy(pool: Pool, principal: Principal) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const cart = await lockCart(client, principal.userId);
    const lines = await loadLines(client, principal.userId, cart.id);
    const evaluation = await evaluateCartUnderOwnerLock(client, principal, lines);
    return { ...cart, evaluation };
  });
}

export async function getCart(pool: Pool, principal: Principal) {
  return projectCart(await readCartPolicy(pool, principal));
}

export function projectCart({
  id,
  version,
  restaurantId,
  limits,
  evaluation,
}: Awaited<ReturnType<typeof readCartPolicy>>) {
  if (evaluation.totalPaise === null || evaluation.restaurantId !== restaurantId)
    throw unavailable();
  if (evaluation.lines.length && evaluation.etaMinutes === null)
    throw new HttpError(404, "PROFILE_REQUIRED", "Profile and delivery address required");
  const items = evaluation.lines.map((line) => {
    if (!line.dish || line.quantity === null || line.linePaise === null || line.etaMinutes === null)
      throw unavailable();
    return {
      dish: {
        ...line.dish,
        etaMinutes: line.etaMinutes,
        eligible: line.violations.length === 0,
        reasons: line.violations,
      },
      quantity: line.quantity,
      linePaise: line.linePaise,
    };
  });
  return Cart.parse({
    id,
    version,
    restaurantId,
    limits,
    items,
    totalPaise: evaluation.totalPaise,
    etaMinutes: evaluation.etaMinutes,
    budgetPaise: evaluation.budgetPaise,
    violations: evaluation.violations,
  });
}

export async function applyCartCommand(pool: Pool, principal: Principal, input: CartCommand) {
  requireScope(principal, "commerce");
  const parsed = commandSchema.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some((issue) => issue.path[0] === "quantity"))
      throw new HttpError(422, "INVALID_QUANTITY", "Quantity must be an integer from 1 to 50");
    throw new HttpError(400, "INVALID_REQUEST", "Invalid cart command");
  }
  const command = parsed.data;
  if (command.type === "reset") {
    if (principal.channel !== "web") throw forbidden();
    requireScope(principal, "profile:write");
  }
  const operation = `cart.${command.type}`;
  return withOwner(pool, principal, async (client) => {
    const cart = await lockCart(client, principal.userId);
    const key = command.idempotencyKey;
    const hash = key ? requestHash(command) : null;
    if (key && hash) {
      const receipt = await readReceipt(client, principal.userId, operation, key, hash);
      if (receipt) return receipt;
    }
    if (command.expectedVersion !== undefined && cart.version !== command.expectedVersion)
      throw conflict();
    const current = await loadLines(client, principal.userId, cart.id);
    const next = proposedLines(current, command);
    const limits = command.type === "reset" ? {} : tightenLimits(cart.limits, command.limits ?? {});
    await lockConfirmations(client, principal.userId, cart.id);
    // Evaluate and price the complete candidate under owner/cart/confirmation locks.
    const evaluated = await evaluateCartUnderOwnerLock(client, principal, next, limits);
    const recovery =
      command.type === "remove" || command.type === "tighten" || command.type === "reset";
    assertPolicy(evaluated.violations, recovery);
    let version = cart.version;
    const changed =
      command.type !== "tighten" || canonicalJson(limits) !== canonicalJson(cart.limits);
    if (changed) {
      const newRestaurant = evaluated.restaurantId;
      if (next.length > 0 && !newRestaurant) throw unavailable();
      // These confirmation rows are already locked. A rejected candidate never invalidates them.
      await invalidateConfirmations(client, principal.userId, cart.id);
      const removed = current.filter((line) => !next.some((item) => item.dishId === line.dishId));
      if (removed.length) {
        const deleted = await client.query(
          `DELETE FROM twiggy.cart_items i USING twiggy.carts c
         WHERE c.user_id=$1 AND c.id=$2 AND i.cart_id=c.id AND i.dish_id=ANY($3::text[])`,
          [principal.userId, cart.id, removed.map((line) => line.dishId)],
        );
        if (deleted.rowCount !== removed.length) throw conflict();
      }
      const { rows } = await client.query<{ version: string }>(
        `UPDATE twiggy.carts SET restaurant_id=$3,constraints=$4,version=version+1
         WHERE user_id=$1 AND id=$2 AND version=$5 RETURNING version`,
        [principal.userId, cart.id, newRestaurant, JSON.stringify(limits), cart.version],
      );
      const updated = rows[0];
      if (!updated) throw conflict();
      version = Version.parse(Number(updated.version));
      const writes = next.filter(
        (item) =>
          !current.some((line) => line.dishId === item.dishId && line.quantity === item.quantity),
      );
      if (writes.length) {
        const written = await client.query(
          `INSERT INTO twiggy.cart_items(cart_id,restaurant_id,dish_id,qty)
         SELECT c.id,c.restaurant_id,item.dish_id,item.qty FROM twiggy.carts c
         CROSS JOIN unnest($3::text[],$4::integer[]) AS item(dish_id,qty)
         WHERE c.user_id=$1 AND c.id=$2 ORDER BY item.dish_id
         ON CONFLICT (cart_id,dish_id) DO UPDATE SET qty=excluded.qty`,
          [
            principal.userId,
            cart.id,
            writes.map((line) => line.dishId),
            writes.map((line) => line.quantity),
          ],
        );
        if (written.rowCount !== writes.length) throw conflict();
      }
    }
    const result = { id: cart.id, version };
    if (key && hash) await storeReceipt(client, principal.userId, operation, key, hash, result);
    return result;
  });
}
