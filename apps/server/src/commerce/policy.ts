import { z } from "zod";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import {
  AddressInput,
  City,
  Dish,
  DishId,
  Limits,
  Profile,
  Restaurant,
} from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";
import { loadCartFacts } from "./catalogue.ts";
import { assessDish, budgetCapPaise, effectiveLimits, validQuantity } from "./eligibility.ts";
import type { DishFacts, Location, RestaurantFacts } from "./eligibility.ts";
import { ownerState } from "./owner-state.ts";
import { lockCart } from "./cart-state.ts";

const candidateSchema = z.array(z.strictObject({ dishId: DishId, quantity: z.unknown() }));
const locationSchema = z.strictObject({
  city: City,
  lat: AddressInput.shape.lat,
  lng: AddressInput.shape.lng,
});
const restaurantFactsSchema = Restaurant.extend({
  lat: AddressInput.shape.lat,
  lng: AddressInput.shape.lng,
});

export type CandidateLine = Readonly<{ dishId: string; quantity: unknown }>;
type PolicyContext = {
  profile: Profile | null;
  address: Location | null;
  persisted: Limits;
};
type CatalogueFacts = {
  dishes: ReadonlyMap<string, DishFacts>;
  restaurants: ReadonlyMap<string, RestaurantFacts>;
};
type EvaluatedLine = {
  dishId: string;
  quantity: number | null;
  dish: DishFacts | null;
  linePaise: number | null;
  etaMinutes: number | null;
  violations: string[];
};

const violationOrder = [
  "INVALID_REQUEST",
  "PROFILE_REQUIRED",
  "NOT_FOUND",
  "UNAVAILABLE",
  "WRONG_CITY",
  "RESTAURANT_CLOSED",
  "DIET_VIOLATION",
  "ALLERGEN_CONFLICT",
  "SPICE_CONFLICT",
  "MIXED_RESTAURANT",
  "INVALID_QUANTITY",
  "ETA_EXCEEDED",
  "BUDGET_EXCEEDED",
];

function parseCandidate(candidate: readonly CandidateLine[]) {
  const parsed = candidateSchema.safeParse(candidate);
  if (!parsed.success) throw new HttpError(400, "INVALID_REQUEST", "Invalid candidate lines");
  return parsed.data;
}

function parseRequest(request: unknown) {
  const parsed = Limits.safeParse(request);
  if (!parsed.success) throw new HttpError(400, "INVALID_REQUEST", "Invalid request constraints");
  return parsed.data;
}

// Validate facts with the same strict schemas as discovery. Computed fields
// supplied by a caller never provide authority for the assessment.
function validateDish(facts: DishFacts) {
  const parsed = Dish.safeParse({
    ...facts,
    etaMinutes: facts.prepMinutes,
    eligible: true,
    reasons: [],
  });
  if (!parsed.success) return null;
  const { etaMinutes: _eta, eligible: _eligible, reasons: _reasons, ...dish } = parsed.data;
  return dish;
}

// Deterministic evaluation of the complete candidate supplied by the cart domain.
// All catalogue facts must be taken from the restricted serving projections.
export function evaluateCandidate(
  context: PolicyContext,
  candidate: readonly CandidateLine[],
  catalogue: CatalogueFacts,
  request: Limits = {},
) {
  const lines = parseCandidate(candidate).sort((a, b) =>
    a.dishId < b.dishId ? -1 : a.dishId > b.dishId ? 1 : 0,
  );
  const requested = parseRequest(request);
  const persisted = Limits.parse(context.persisted);
  const profile = context.profile === null ? null : Profile.parse(context.profile);
  const address =
    context.address && profile?.addressId ? locationSchema.parse(context.address) : null;
  const limits = profile ? effectiveLimits(profile, persisted, requested) : null;
  const budgetPaise = budgetCapPaise(profile?.budget, persisted.maxTotal, requested.maxTotal);
  const violations = new Set<string>();
  if (lines.length && (!profile || !address)) violations.add("PROFILE_REQUIRED");
  if (new Set(lines.map((line) => line.dishId)).size !== lines.length)
    violations.add("INVALID_REQUEST");

  const evaluated: EvaluatedLine[] = [];
  const merchantIds = new Set<string>();
  let totalQuantity = 0;
  let maxEta = 0;
  for (const line of lines) {
    const quantity = validQuantity(line.quantity) ? line.quantity : null;
    const item: EvaluatedLine = {
      dishId: line.dishId,
      quantity,
      dish: null,
      linePaise: null,
      etaMinutes: null,
      violations: [],
    };
    if (quantity === null) item.violations.push("INVALID_QUANTITY");
    else totalQuantity += quantity;

    const facts = catalogue.dishes.get(line.dishId);
    if (!facts) item.violations.push("NOT_FOUND");
    else {
      const dish = validateDish(facts);
      const restaurant = restaurantFactsSchema.safeParse(
        dish ? catalogue.restaurants.get(dish.restaurantId) : undefined,
      );
      if (
        !dish ||
        dish.id !== line.dishId ||
        !restaurant.success ||
        restaurant.data.id !== dish.restaurantId
      )
        item.violations.push("UNAVAILABLE");
      else {
        merchantIds.add(restaurant.data.id);
        const assessed = assessDish(dish, restaurant.data, address, limits, line.quantity);
        item.dish = dish;
        if (quantity !== null) item.linePaise = dish.pricePaise * quantity;
        item.etaMinutes = assessed.etaMinutes;
        // The shared rule also reports invalid quantity in its established reason order.
        item.violations = assessed.reasons;
        if (assessed.etaMinutes !== null) maxEta = Math.max(maxEta, assessed.etaMinutes);
      }
    }
    evaluated.push(item);
    for (const reason of item.violations) violations.add(reason);
  }
  if (merchantIds.size > 1) violations.add("MIXED_RESTAURANT");
  if (totalQuantity > 50) violations.add("INVALID_QUANTITY");
  const amounts = evaluated.map((item) => item.linePaise);
  const sumPaise = amounts.every((amount): amount is number => amount !== null)
    ? amounts.reduce((sum, amount) => sum + amount, 0)
    : null;
  const totalPaise = sumPaise !== null && Number.isSafeInteger(sumPaise) ? sumPaise : null;
  if (sumPaise !== null && totalPaise === null) violations.add("UNAVAILABLE");
  if (totalPaise !== null && budgetPaise !== null && totalPaise > budgetPaise)
    violations.add("BUDGET_EXCEEDED");

  // A combined ETA is meaningful only for a complete, single-restaurant candidate.
  // Maximum line ETA is maximum preparation time plus the shared travel time.
  const singleMerchant = merchantIds.size === 1 && evaluated.every((item) => item.dish !== null);
  return {
    lines: evaluated,
    restaurantId: singleMerchant ? ([...merchantIds][0] ?? null) : null,
    etaMinutes: singleMerchant && address ? maxEta : null,
    totalQuantity: evaluated.every((item) => item.quantity !== null) ? totalQuantity : null,
    totalPaise,
    budgetPaise,
    violations: [
      ...violationOrder.filter((reason) => violations.has(reason)),
      ...[...violations].filter((reason) => !violationOrder.includes(reason)).sort(),
    ],
  };
}

// Transaction-compatible entry for future cart/checkout services. The caller
// must already hold the authenticated owner's lock and supply every retained
// and proposed line. Mutation callers also lock the applicable confirmations first.
export async function evaluateCartUnderOwnerLock(
  client: PoolClient,
  principal: Principal,
  candidate: readonly CandidateLine[],
  request: Limits = {},
) {
  requireScope(principal, "commerce");
  const lines = parseCandidate(candidate);
  const requested = parseRequest(request);
  await lockCart(client, principal.userId);
  const { profile, address, limits } = await ownerState(client, principal.userId);
  const facts = await loadCartFacts(
    client,
    lines.map((line) => line.dishId),
  );
  return evaluateCandidate({ profile, address, persisted: limits }, lines, facts, requested);
}

export function evaluateCart(
  pool: Pool,
  principal: Principal,
  candidate: readonly CandidateLine[],
  request: Limits = {},
) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, (client) =>
    evaluateCartUnderOwnerLock(client, principal, candidate, request),
  );
}
