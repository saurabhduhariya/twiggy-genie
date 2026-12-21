import { z } from "zod";
import { Address, Allergens, City, Code, Diet, Id, Rupees, Text, Time, Version } from "./common";
export const DishId = z.string().regex(/^D\d{4}$/),
  RestaurantId = z.string().regex(/^R\d{3}$/);
export const Quantity = z.int().min(1).max(50);
const Spice = z.int().min(0).max(5),
  Rating = z.number().min(0).max(5),
  Minutes = z.int().positive();
const limits = {
  diet: Diet,
  allergens: Allergens,
  maxTotal: Rupees,
  maxEtaMinutes: Minutes.max(720),
  minSpice: Spice,
  maxSpice: Spice,
};
export const Limits = z
  .strictObject(limits)
  .partial()
  .refine((v) => (v.minSpice ?? 0) <= (v.maxSpice ?? 5));
export const Filter = z
  .strictObject({
    ...limits,
    city: City,
    restaurantName: Text.max(100),
    cuisine: Text.max(100),
    dishName: Text.max(100),
    veg: z.boolean(),
    minRating: Rating,
    minDishRating: Rating,
    minPrice: Rupees,
    maxPrice: Rupees,
    quantity: Quantity,
    openOnly: z.boolean(),
  })
  .partial()
  .refine(
    (v) => (v.minPrice ?? 0) <= (v.maxPrice ?? 1e6) && (v.minSpice ?? 0) <= (v.maxSpice ?? 5),
  );
export const Restaurant = z.strictObject({
  id: RestaurantId,
  name: Text,
  city: City,
  cuisine: Text,
  rating: Rating,
  isOpen: z.boolean(),
  priceBand: z.int().min(1).max(4),
  openHours: Text,
});
const Price = z.int().positive().max(100000);
export const Dish = z
  .strictObject({
    id: DishId,
    restaurantId: RestaurantId,
    name: Text,
    vegType: z.enum(["veg", "egg", "nonveg"]),
    jainFriendly: z.boolean(),
    spiceLevel: Spice,
    allergens: Allergens,
    pricePaise: Price,
    prepMinutes: Minutes.max(240),
    rating: Rating,
    etaMinutes: Minutes,
    eligible: z.boolean(),
    reasons: z.array(Code),
  })
  .refine(
    (d) => (!d.jainFriendly || d.vegType === "veg") && d.eligible === (d.reasons.length === 0),
  );
export const Menu = z
  .strictObject({ restaurant: Restaurant, dishes: z.array(Dish) })
  .refine((m) => m.dishes.every((d) => d.restaurantId === m.restaurant.id));
export const Search = z.strictObject({
  restaurants: z.array(
    z
      .strictObject({
        restaurant: Restaurant,
        matches: z.array(Dish).min(1).max(3),
        etaMinutes: Minutes,
      })
      .refine((m) => m.matches.every((d) => d.restaurantId === m.restaurant.id)),
  ),
});
const Line = z
  .strictObject({ dish: Dish, quantity: Quantity, linePaise: z.int().positive() })
  .refine((l) => l.quantity * l.dish.pricePaise === l.linePaise);
export const Cart = z
  .strictObject({
    id: Id,
    version: Version,
    restaurantId: RestaurantId.nullable(),
    items: z.array(Line),
    totalPaise: z.int().nonnegative(),
    etaMinutes: Minutes.nullable(),
    limits: Limits,
    budgetPaise: z.int().min(0).max(100000000).nullable(),
    violations: z.array(Code),
  })
  .refine(
    (c) =>
      (c.items.length === 0) === (c.restaurantId === null) &&
      (c.items.length === 0) === (c.etaMinutes === null) &&
      c.items.every((i) => i.dish.restaurantId === c.restaurantId) &&
      new Set(c.items.map((i) => i.dish.id)).size === c.items.length &&
      c.items.reduce((s, i) => s + i.quantity, 0) <= 50 &&
      c.items.reduce((s, i) => s + i.linePaise, 0) === c.totalPaise,
  );
export const Preview = z
  .strictObject({
    cart: Cart,
    address: Address,
    confirmationId: Id,
    expiresAt: Time,
    requiresExtra: z.boolean(),
  })
  .refine(
    ({ cart: c, requiresExtra }) =>
      c.items.length > 0 &&
      !c.violations.length &&
      c.items.every((i) => i.dish.eligible) &&
      requiresExtra === c.totalPaise > 200000 &&
      (c.budgetPaise === null || c.totalPaise <= c.budgetPaise),
  );
export const Status = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export const StatusEvent = z.strictObject({
  seq: z.int().positive(),
  status: Status,
  occurredAt: Time,
});
export const Order = z
  .strictObject({
    id: Id,
    status: Status,
    items: z
      .array(z.strictObject({ dishId: DishId, name: Text, quantity: Quantity, unitPaise: Price }))
      .min(1),
    totalPaise: z.int().positive(),
    restaurant: Restaurant,
    delivery: Address,
    etaMinutes: Minutes,
    placedAt: Time,
    events: z.array(StatusEvent).min(1),
  })
  .refine(
    (o) =>
      o.items.reduce((s, i) => s + i.quantity * i.unitPaise, 0) === o.totalPaise &&
      o.events.at(-1)?.status === o.status &&
      o.events.every(
        (e, i) =>
          e.seq === i + 1 &&
          (e.status === "CANCELLED"
            ? i > 0 && i < 3 && i === o.events.length - 1
            : e.status === Status.options[i]) &&
          Date.parse(e.occurredAt) >= Date.parse(o.events[i - 1]?.occurredAt ?? o.placedAt),
      ),
  );
export const OrderQuery = z.strictObject({
  limit: z.int().min(1).max(50).optional(),
  cursor: Text.optional(),
});
export const OrderPage = z.strictObject({ orders: z.array(Order), nextCursor: Text.nullable() });
export type Cart = z.infer<typeof Cart>;
export type Dish = z.infer<typeof Dish>;
export type Filter = z.infer<typeof Filter>;
export type Limits = z.infer<typeof Limits>;
export type Menu = z.infer<typeof Menu>;
export type Order = z.infer<typeof Order>;
export type OrderPage = z.infer<typeof OrderPage>;
export type Preview = z.infer<typeof Preview>;
export type Restaurant = z.infer<typeof Restaurant>;
export type Search = z.infer<typeof Search>;
export type Status = z.infer<typeof Status>;
export type StatusEvent = z.infer<typeof StatusEvent>;
