import type {
  Allergen,
  Diet,
  Dish,
  Filter,
  Limits,
  Profile,
  Restaurant,
} from "../http/contracts.ts";
import { distanceKm } from "../profiles/geo.ts";

export type Location = { city: Restaurant["city"]; lat: number; lng: number };
export type RestaurantFacts = Restaurant & Location;
export type DishFacts = Omit<Dish, "eligible" | "reasons" | "etaMinutes">;

const diets: readonly Diet[] = ["jain", "veg", "eggetarian", "nonveg"];
export const toPaise = (rupees: number) => Math.round(rupees * 100);

export function effectiveLimits(
  profile: Pick<Profile, "diet" | "allergens" | "budget">,
  persisted: Limits,
  request: Filter = {},
) {
  const requestedDiets = [
    profile.diet,
    persisted.diet,
    request.diet,
    request.veg ? "veg" : undefined,
  ];
  const diet = diets.find((candidate) => requestedDiets.includes(candidate)) ?? profile.diet;
  const allergens = new Set<Allergen>([
    ...profile.allergens,
    ...(persisted.allergens ?? []),
    ...(request.allergens ?? []),
  ]);
  const caps = [profile.budget ?? undefined, persisted.maxTotal, request.maxTotal]
    .filter((value): value is number => value !== undefined)
    .map(toPaise);
  return {
    diet,
    allergens,
    budgetPaise: caps.length ? Math.min(...caps) : null,
    maxEtaMinutes: Math.min(persisted.maxEtaMinutes ?? Infinity, request.maxEtaMinutes ?? Infinity),
    minSpice: Math.max(persisted.minSpice ?? 0, request.minSpice ?? 0),
    maxSpice: Math.min(persisted.maxSpice ?? 5, request.maxSpice ?? 5),
  };
}

type EffectiveLimits = ReturnType<typeof effectiveLimits>;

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

export function evaluateDish(
  dish: DishFacts,
  restaurant: RestaurantFacts,
  address: Location,
  limits: EffectiveLimits,
  quantity: number,
): Dish {
  const reasons: string[] = [];
  const etaMinutes = dish.prepMinutes + travelMinutes(address, restaurant);
  if (restaurant.city !== address.city) reasons.push("WRONG_CITY");
  if (!restaurant.isOpen) reasons.push("RESTAURANT_CLOSED");
  if (!dietAllows(limits.diet, dish)) reasons.push("DIET_VIOLATION");
  if (dish.allergens.some((allergen) => limits.allergens.has(allergen)))
    reasons.push("ALLERGEN_CONFLICT");
  if (dish.spiceLevel < limits.minSpice || dish.spiceLevel > limits.maxSpice)
    reasons.push("SPICE_CONFLICT");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50)
    reasons.push("INVALID_QUANTITY");
  if (etaMinutes > limits.maxEtaMinutes) reasons.push("ETA_EXCEEDED");
  if (limits.budgetPaise !== null && dish.pricePaise * quantity > limits.budgetPaise)
    reasons.push("BUDGET_EXCEEDED");
  return { ...dish, etaMinutes, eligible: reasons.length === 0, reasons };
}
