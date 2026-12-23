import type { PoolClient } from "../db/pool.ts";
import type { DishFacts, RestaurantFacts } from "./eligibility.ts";

// Fixed serving-view projections shared by discovery and cart policy.
export const restaurantColumns = `id,name,city,cuisine,rating::float8,lat::float8,lng::float8,
  is_open AS "isOpen",price_band AS "priceBand",open_hours AS "openHours"`;
export const dishColumns = `id,restaurant_id AS "restaurantId",name,veg_type AS "vegType",
  jain_friendly AS "jainFriendly",spice_level AS "spiceLevel",allergens,
  price_paise AS "pricePaise",prep_minutes AS "prepMinutes",rating::float8`;

export async function loadCartFacts(client: PoolClient, dishIds: readonly string[]) {
  const ids = [...new Set(dishIds)].sort();
  // Locks are held by the caller's transaction; price/eligibility reads still
  // come exclusively from the serving views with the restricted runtime role.
  if (ids.length) await client.query("SELECT twiggy.lock_cart_catalogue($1::text[])", [ids]);
  const { rows: dishes } = await client.query<DishFacts>(
    `SELECT ${dishColumns} FROM twiggy.serving_dishes WHERE id=ANY($1::text[]) ORDER BY id`,
    [ids],
  );
  const { rows: restaurants } = await client.query<RestaurantFacts>(
    `SELECT ${restaurantColumns} FROM twiggy.serving_restaurants WHERE id=ANY($1::text[]) ORDER BY id`,
    [[...new Set(dishes.map((dish) => dish.restaurantId))].sort()],
  );
  return {
    dishes: new Map(dishes.map((dish) => [dish.id, dish])),
    restaurants: new Map(restaurants.map((restaurant) => [restaurant.id, restaurant])),
  };
}
