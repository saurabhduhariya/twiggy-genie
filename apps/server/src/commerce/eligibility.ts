import type {
  Allergen,
  Diet,
  Dish,
  Filter,
  Limits,
  Profile,
  Restaurant,
} from "../http/contracts.ts";
import { Quantity } from "../http/contracts.ts";
import { distanceKm } from "../profiles/geo.ts";

export type Location = { city: Restaurant["city"]; lat: number; lng: number };
export type RestaurantFacts = Restaurant & Location;
export type DishFacts = Omit<Dish, "eligible" | "reasons" | "etaMinutes">;

const diets: readonly Diet[] = ["jain", "veg", "eggetarian", "nonveg"];
export const toPaise = (rupees: number) => Math.round(rupees * 100);
export function budgetCapPaise(...caps: (number | null | undefined)[]) {
  const bounded = caps
    .filter((value): value is number => value !== undefined && value !== null)
    .map(toPaise);
  return bounded.length ? Math.min(...bounded) : null;
}
export function strictestDiet(...requested: (Diet | undefined)[]) {
  return diets.find((candidate) => requested.includes(candidate));
}

export function effectiveLimits(
  profile: Pick<Profile, "diet" | "allergens" | "budget">,
  persisted: Limits,
  request: Filter = {},
) {
  const requestedDiets: (Diet | undefined)[] = [
    profile.diet,
    persisted.diet,
    request.diet,
    request.veg ? "veg" : undefined,
  ];
  const diet = strictestDiet(...requestedDiets) ?? profile.diet;
  const allergens = new Set<Allergen>([
    ...profile.allergens,
    ...(persisted.allergens ?? []),
    ...(request.allergens ?? []),
  ]);
  return {
    diet,
    allergens,
    budgetPaise: budgetCapPaise(profile.budget, persisted.maxTotal, request.maxTotal),
    maxEtaMinutes: Math.min(persisted.maxEtaMinutes ?? Infinity, request.maxEtaMinutes ?? Infinity),
    minSpice: Math.max(persisted.minSpice ?? 0, request.minSpice ?? 0),
    maxSpice: Math.min(persisted.maxSpice ?? 5, request.maxSpice ?? 5),
  };
}

export type EffectiveLimits = ReturnType<typeof effectiveLimits>;

export function validQuantity(value: unknown): value is number {
  return Quantity.safeParse(value).success;
}

export function travelMinutes(address: Location, restaurant: RestaurantFacts) {
  return Math.ceil(3 * distanceKm(address.lat, address.lng, restaurant.lat, restaurant.lng));
}

export function dietAllows(diet: Diet, dish: Pick<DishFacts, "vegType" | "jainFriendly">) {
  switch (diet) {
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
    case "veg":
      return dish.vegType === "veg";
    case "eggetarian":
      return dish.vegType !== "nonveg";
    case "nonveg":
      return true;
  }
}

// Missing setup is represented by the cart evaluator without inventing a location
// or default diet. Rules with sufficient facts still report their violations.
export function assessDish(
  dish: DishFacts,
  restaurant: RestaurantFacts,
  address: Location | null,
  limits: EffectiveLimits | null,
  quantity: unknown,
) {
  const reasons: string[] = [];
  const etaMinutes = address ? dish.prepMinutes + travelMinutes(address, restaurant) : null;
  if (address && restaurant.city !== address.city) reasons.push("WRONG_CITY");
  if (!restaurant.isOpen) reasons.push("RESTAURANT_CLOSED");
  if (limits && !dietAllows(limits.diet, dish)) reasons.push("DIET_VIOLATION");
  if (limits && dish.allergens.some((allergen) => limits.allergens.has(allergen)))
    reasons.push("ALLERGEN_CONFLICT");
  if (limits && (dish.spiceLevel < limits.minSpice || dish.spiceLevel > limits.maxSpice))
    reasons.push("SPICE_CONFLICT");
  const quantityValid = validQuantity(quantity);
  if (!quantityValid) reasons.push("INVALID_QUANTITY");
  if (limits && etaMinutes !== null && etaMinutes > limits.maxEtaMinutes)
    reasons.push("ETA_EXCEEDED");
  if (
    limits &&
    limits.budgetPaise !== null &&
    quantityValid &&
    dish.pricePaise * quantity > limits.budgetPaise
  )
    reasons.push("BUDGET_EXCEEDED");
  return { etaMinutes, reasons };
}

export function evaluateDish(
  dish: DishFacts,
  restaurant: RestaurantFacts,
  address: Location,
  limits: EffectiveLimits,
  quantity: number,
): Dish {
  const { etaMinutes, reasons } = assessDish(dish, restaurant, address, limits, quantity);
  if (etaMinutes === null) throw new Error("Discovery address missing");
  return { ...dish, etaMinutes, eligible: reasons.length === 0, reasons };
}
