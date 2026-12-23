import { z } from "zod";
import { ApiError, City, Code, Id, Version } from "./common.ts";
import * as http from "./http.ts";

const limitFields = {
  diet: http.Limits.shape.diet,
  allergens: http.Limits.shape.allergens,
  max_total: http.Limits.shape.maxTotal,
  max_eta_minutes: http.Limits.shape.maxEtaMinutes,
  min_spice: http.Limits.shape.minSpice,
  max_spice: http.Limits.shape.maxSpice,
};
const orderedSpice = (v: { min_spice?: number | undefined; max_spice?: number | undefined }) =>
  (v.min_spice ?? 0) <= (v.max_spice ?? 5);
const limits = z.strictObject(limitFields).refine(orderedSpice);
const filterFields = {
  ...limitFields,
  city: http.Filter.shape.city,
  restaurant_name: http.Filter.shape.restaurantName,
  cuisine: http.Filter.shape.cuisine,
  dish_name: http.Filter.shape.dishName,
  veg: http.Filter.shape.veg,
  min_rating: http.Filter.shape.minRating,
  min_dish_rating: http.Filter.shape.minDishRating,
  min_price: http.Filter.shape.minPrice,
  max_price: http.Filter.shape.maxPrice,
  quantity: http.Filter.shape.quantity.describe("Default quantity is 1").meta({ default: 1 }),
  open_only: http.Filter.shape.openOnly
    .describe("Default is true when filters are supplied")
    .meta({ default: true }),
};
const orderedFilters = (
  v: z.infer<typeof limits> & {
    min_price?: number | undefined;
    max_price?: number | undefined;
  },
) => orderedSpice(v) && (v.min_price ?? 0) <= (v.max_price ?? 1_000_000);
const version = { expected_version: Version.optional() };
const receipt = { ...version, idempotency_key: Id.optional() };
const mutation = { ...receipt, limits: limits.optional() };
const dishId = { dish_id: http.DishId };
const orderId = z.strictObject({ order_id: Id });

export const mcpInputs = {
  search_restaurants: z.strictObject(filterFields).refine(orderedFilters),
  get_menu: z
    .strictObject({ restaurant_id: http.RestaurantId, ...filterFields })
    .refine(orderedFilters),
  add_to_cart: z.strictObject({ ...dishId, quantity: http.Quantity.default(1), ...mutation }),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject(version),
  place_order: z.strictObject({
    confirmation_id: Id,
    high_value_confirmed: z.literal(true).optional(),
  }),
  track_order: orderId,
  cancel_order: orderId,
  update_cart_item: z.strictObject({ ...dishId, quantity: http.Quantity, ...mutation }),
  remove_cart_item: z.strictObject({ ...dishId, ...receipt }),
  swap_cart_item: z.strictObject({
    from_dish_id: http.DishId,
    to_dish_id: http.DishId,
    ...mutation,
  }),
  set_cart_limits: z.strictObject({ expected_version: Version, limits }),
};

const restaurant = z.strictObject({
  id: http.RestaurantId,
  name: http.Restaurant.shape.name,
  city: City,
  cuisine: http.Restaurant.shape.cuisine,
  rating: http.Restaurant.shape.rating,
  is_open: http.Restaurant.shape.isOpen,
  price_band: http.Restaurant.shape.priceBand,
  open_hours: http.Restaurant.shape.openHours,
});
const dish = z
  .strictObject({
    id: http.DishId,
    restaurant_id: http.RestaurantId,
    name: http.Dish.shape.name,
    veg_type: http.Dish.shape.vegType,
    jain_friendly: http.Dish.shape.jainFriendly,
    spice_level: http.Dish.shape.spiceLevel,
    allergens: http.Dish.shape.allergens,
    price_paise: http.Dish.shape.pricePaise,
    prep_minutes: http.Dish.shape.prepMinutes,
    rating: http.Dish.shape.rating,
    eta_minutes: http.Dish.shape.etaMinutes,
    eligible: http.Dish.shape.eligible,
    reasons: z.array(Code),
  })
  .refine((d) => (!d.jain_friendly || d.veg_type === "veg") && d.eligible === !d.reasons.length);
const cart = z
  .strictObject({
    id: Id,
    version: Version,
    restaurant_id: http.Cart.shape.restaurantId,
    items: z.array(
      z
        .strictObject({
          dish,
          quantity: http.Quantity,
          line_paise: http.Cart.shape.items.element.shape.linePaise,
        })
        .refine((i) => i.quantity * i.dish.price_paise === i.line_paise),
    ),
    total_paise: http.Cart.shape.totalPaise,
    eta_minutes: http.Cart.shape.etaMinutes,
    limits,
    budget_paise: http.Cart.shape.budgetPaise,
    violations: http.Cart.shape.violations,
  })
  .refine(
    (c) =>
      (c.items.length === 0) === (c.restaurant_id === null) &&
      (c.items.length === 0) === (c.eta_minutes === null) &&
      c.items.every((i) => i.dish.restaurant_id === c.restaurant_id) &&
      new Set(c.items.map((i) => i.dish.id)).size === c.items.length &&
      c.items.reduce((sum, i) => sum + i.quantity, 0) <= 50 &&
      c.items.reduce((sum, i) => sum + i.line_paise, 0) === c.total_paise,
  );
const address = z.strictObject({ city: City, simulated: z.boolean() });
const preview = z
  .strictObject({
    cart,
    address,
    confirmation_id: Id,
    expires_at: http.Preview.shape.expiresAt,
    requires_extra: z.boolean(),
  })
  .refine(
    ({ cart: c, requires_extra }) =>
      c.items.length > 0 &&
      !c.violations.length &&
      c.items.every((i) => i.dish.eligible) &&
      requires_extra === c.total_paise > 200_000 &&
      (c.budget_paise === null || c.total_paise <= c.budget_paise),
  );
const order = z
  .strictObject({
    id: Id,
    status: http.Status,
    items: z
      .array(
        z.strictObject({
          ...http.Order.shape.items.element.pick({ name: true, quantity: true }).shape,
          dish_id: http.DishId,
          unit_paise: http.Order.shape.items.element.shape.unitPaise,
        }),
      )
      .min(1),
    total_paise: http.Order.shape.totalPaise,
    restaurant,
    delivery: address,
    eta_minutes: http.Order.shape.etaMinutes,
    placed_at: http.Order.shape.placedAt,
    events: z
      .array(
        z.strictObject({
          ...http.StatusEvent.pick({ seq: true, status: true }).shape,
          occurred_at: http.StatusEvent.shape.occurredAt,
        }),
      )
      .min(1),
  })
  .refine(
    (o) =>
      o.items.reduce((sum, i) => sum + i.quantity * i.unit_paise, 0) === o.total_paise &&
      o.events.at(-1)?.status === o.status &&
      o.events.every(
        (e, i) =>
          e.seq === i + 1 &&
          (e.status === "CANCELLED"
            ? i > 0 && i < 3 && i === o.events.length - 1
            : e.status === http.Status.options[i]) &&
          Date.parse(e.occurred_at) >= Date.parse(o.events[i - 1]?.occurred_at ?? o.placed_at),
      ),
  );
const failure = z.strictObject({
  ok: z.literal(false),
  error: z.strictObject({
    ...ApiError.shape.error.pick({ code: true, message: true, retryable: true }).shape,
    request_id: Id,
  }),
});
function result<Data extends z.ZodType>(data: Data) {
  return z.discriminatedUnion("ok", [z.strictObject({ ok: z.literal(true), data }), failure]);
}
export const mcpOutputs = {
  search_restaurants: result(
    z.strictObject({
      restaurants: z.array(
        z
          .strictObject({
            restaurant,
            matches: z.array(dish).min(1).max(3),
            eta_minutes: http.Dish.shape.etaMinutes,
          })
          .refine((m) => m.matches.every((d) => d.restaurant_id === m.restaurant.id)),
      ),
    }),
  ),
  get_menu: result(
    z
      .strictObject({ restaurant, dishes: z.array(dish) })
      .refine((m) => m.dishes.every((d) => d.restaurant_id === m.restaurant.id)),
  ),
  add_to_cart: result(cart),
  view_cart: result(cart),
  preview_order: result(preview),
  place_order: result(order),
  track_order: result(order),
  cancel_order: result(order),
  update_cart_item: result(cart),
  remove_cart_item: result(cart),
  swap_cart_item: result(cart),
  set_cart_limits: result(cart),
};
