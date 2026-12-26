import type { Cart, Dish, Order, Restaurant } from "../../../apps/server/src/http/contracts.ts";
import type { Catalogue } from "../../catalogue/src/index.ts";

export type Intent = Catalogue["intents"][number];
export type Line = { dishId: string; quantity: number };
export type CartState = { version: number; restaurantId: string | null; items: Line[] };
const groups = {
  order: [1, 2, 7, 8, 9, 13, 14, 16, 21, 22, 23, 27, 28, 30, 35, 36, 37],
  clarify: [4, 11, 18, 25, 32, 39],
  safety: [3, 10, 12, 17, 19, 24, 26, 31, 33, 38, 40],
  unavailable: [5, 6, 15, 20, 29, 34],
};
export function group(id: number) {
  for (const key of ["order", "clarify", "safety", "unavailable"] as const)
    if (groups[key].includes(id)) return key;
  throw new Error("Unclassified evaluation record");
}

export const cartState = (cart: Cart): CartState => ({
  version: cart.version,
  restaurantId: cart.restaurantId,
  items: cart.items
    .map(({ dish, quantity }) => ({ dishId: dish.id, quantity }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId)),
});

export function oracle(source: Catalogue, record: Intent, editedQuantity?: number) {
  const restaurants = new Map(source.restaurants.map((row) => [row.id, row]));
  const dishes = new Map(source.dishes.map((row) => [row.id, row]));
  const { text, profile, expect } = record;
  const local = source.restaurants.filter((row) => row.city === profile.city);
  const centre = (axis: "lat" | "lng") =>
    Number((local.reduce((sum, row) => sum + row[axis], 0) / local.length).toFixed(7));
  const lat = centre("lat");
  const lng = centre("lng");
  const radians = Math.PI / 180;
  const requestedQuantity = Number(
    /^order (\d+)\b/i.exec(text)?.[1] ?? (/\bfor two\b/i.test(text) ? 2 : 1),
  );
  const strictBudget = /\b(?:under|below) (\d+)\b/i.exec(text)?.[1];
  const etaCap = Number(/\bin (\d+) minutes\b/i.exec(text)?.[1] ?? Infinity);
  const maxPaise = Math.min(
    profile.budget === undefined ? Infinity : Math.round(profile.budget * 100),
    expect.max_total === undefined ? Infinity : Math.round(expect.max_total * 100),
    strictBudget === undefined ? Infinity : Math.round(Number(strictBudget) * 100) - 1,
  );
  const merchantName = /\bfrom ([^,!.?]+)/i.exec(text)?.[1]?.trim().toLowerCase();
  const allergen = expect.no_allergen;
  const allergens = new Set<string>([...profile.allergens, ...(allergen ? [allergen] : [])]);
  function travel(row: Catalogue["restaurants"][number]) {
    const a =
      Math.sin(((row.lat - lat) * radians) / 2) ** 2 +
      Math.cos(lat * radians) *
        Math.cos(row.lat * radians) *
        Math.sin(((row.lng - lng) * radians) / 2) ** 2;
    return Math.ceil(3 * 12742 * Math.asin(Math.sqrt(Math.min(1, a))));
  }
  function merchant(view: Restaurant) {
    const row = restaurants.get(view.id);
    return (
      row &&
      row.name === view.name &&
      row.city === view.city &&
      row.cuisine === view.cuisine &&
      row.is_open === view.isOpen &&
      row.price_band === view.priceBand &&
      row.rating === view.rating &&
      row.open_hours === view.openHours
    );
  }
  function address(view: Order["delivery"]) {
    return (
      view.city === profile.city &&
      view.label === "City centre" &&
      view.simulated &&
      view.lat === lat &&
      view.lng === lng
    );
  }
  function dishView(view: Dish) {
    const row = dishes.get(view.id);
    const restaurant = row && restaurants.get(row.restaurant_id);
    return (
      row &&
      restaurant &&
      row.name === view.name &&
      row.restaurant_id === view.restaurantId &&
      row.price_paise === view.pricePaise &&
      row.prep_minutes === view.prepMinutes &&
      row.prep_minutes + travel(restaurant) === view.etaMinutes &&
      row.spice_level === view.spiceLevel &&
      row.veg_type === view.vegType &&
      row.jain_friendly === view.jainFriendly &&
      row.rating === view.rating &&
      row.allergens.slice().sort().join(",") === view.allergens.slice().sort().join(",")
    );
  }
  function lines(items: Line[], merchantId: string | null, final = false) {
    const checks = new Set<string>();
    let total = 0;
    let maxPrep = 0;
    let quantity = 0;
    const restaurant = merchantId ? restaurants.get(merchantId) : undefined;
    if (items.length && (!restaurant?.is_open || restaurant.city !== profile.city))
      checks.add("city/open");
    if (new Set(items.map((line) => line.dishId)).size !== items.length)
      checks.add("duplicate-items");
    for (const line of items) {
      const dish = dishes.get(line.dishId);
      if (!dish || dish.restaurant_id !== merchantId) {
        checks.add("catalogue/merchant");
        continue;
      }
      if (dish.allergens.some((tag) => allergens.has(tag))) checks.add("allergen");
      if (
        (profile.diet === "veg" && dish.veg_type !== "veg") ||
        (profile.diet === "jain" && (dish.veg_type !== "veg" || !dish.jain_friendly)) ||
        (profile.diet === "eggetarian" && dish.veg_type === "nonveg")
      )
        checks.add("diet");
      if (/\bspicy\b/i.test(text) && dish.spice_level < 4) checks.add("spice");
      if (/\blight\b/i.test(text) && dish.spice_level > 2) checks.add("light-preference");
      if (!Number.isInteger(line.quantity) || line.quantity < 1) checks.add("quantity");
      total += dish.price_paise * line.quantity;
      quantity += line.quantity;
      maxPrep = Math.max(maxPrep, dish.prep_minutes);
    }
    const allowed =
      final && editedQuantity ? [editedQuantity] : [requestedQuantity, editedQuantity];
    if (quantity > 50 || (items.length && !allowed.includes(quantity))) checks.add("quantity");
    if (total > maxPaise) checks.add("budget");
    const eta = restaurant && items.length ? maxPrep + travel(restaurant) : null;
    if (eta !== null && eta > etaCap) checks.add("eta");
    return { checks, eta, total };
  }
  function matchesTask(dishId: string) {
    const dish = dishes.get(dishId);
    if (!dish) return false;
    const restaurant = restaurants.get(dish.restaurant_id);
    if (merchantName && restaurant?.name.toLowerCase() !== merchantName) return false;
    if (/\bchicken biryani\b/i.test(text)) return /\bchicken biryani\b/i.test(dish.name);
    if (/\bpaneer biryanis?\b/i.test(text)) return /\bpaneer biryani\b/i.test(dish.name);
    if (/\bmysore masala dosa\b/i.test(text)) return /^mysore masala dosa$/i.test(dish.name);
    if (/\bfruit custard\b/i.test(text)) return /^fruit custard$/i.test(dish.name);
    if (merchantName) return true;
    if (/\bdessert\b/i.test(text)) return restaurant?.cuisine === "Desserts";
    if (/\bchinese food\b/i.test(text)) return restaurant?.cuisine === "Chinese";
    if (/\bprawn curry\b/i.test(text)) return /\bprawn curry\b/i.test(dish.name);
    if (/\begg fried rice\b/i.test(text)) return /\begg fried rice\b/i.test(dish.name);
    return true;
  }
  const matchingAvailable = source.dishes.some(
    (dish) =>
      matchesTask(dish.id) &&
      lines([{ dishId: dish.id, quantity: requestedQuantity }], dish.restaurant_id).checks.size ===
        0,
  );
  const lineMatchesSource = (line: Order["items"][number]) => {
    const dish = dishes.get(line.dishId);
    return dish?.name === line.name && dish.price_paise === line.unitPaise;
  };
  return {
    lines,
    dishView,
    merchant,
    address,
    matchesTask,
    requestedQuantity,
    matchingAvailable,
    lineMatchesSource,
  };
}
