import type { Principal } from "../auth/principal.ts";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Pool, PoolClient } from "../db/pool.ts";
import { Cart, Limits, Menu, Profile, Search } from "../http/contracts.ts";
import type { Dish, Filter, Restaurant } from "../http/contracts.ts";
import { HttpError, notFound } from "../http/errors.ts";
import { effectiveLimits, evaluateDish, toPaise } from "./eligibility.ts";
import type { DishFacts, Location, RestaurantFacts } from "./eligibility.ts";

type OwnerRow = {
  cart_id: string;
  cart_version: string;
  restaurant_id: string | null;
  constraints: unknown;
  diet: string | null;
  allergens: string[] | null;
  budget_paise: number | null;
  address_id: string | null;
  profile_version: string | null;
  city: Location["city"] | null;
  lat: number | null;
  lng: number | null;
};

async function ownerState(client: PoolClient, userId: string) {
  const { rows } = await client.query<OwnerRow>(
    `SELECT c.id AS cart_id,c.version AS cart_version,c.restaurant_id,c.constraints,
       p.diet,p.allergens,p.budget_paise,p.address_id,p.version AS profile_version,
       a.city,a.lat::float8,a.lng::float8
     FROM twiggy.carts c LEFT JOIN twiggy.profiles p ON p.user_id=c.user_id
     LEFT JOIN twiggy.addresses a ON a.user_id=p.user_id AND a.id=p.address_id
       AND a.archived_at IS NULL WHERE c.user_id=$1`,
    [userId],
  );
  const row = rows[0];
  if (!row) throw new Error("Owner cart missing");
  return {
    row,
    limits: Limits.parse(row.constraints),
    profile:
      row.diet === null
        ? null
        : Profile.parse({
            diet: row.diet,
            allergens: row.allergens,
            budget: row.budget_paise === null ? null : row.budget_paise / 100,
            addressId: row.address_id,
            version: Number(row.profile_version),
          }),
  };
}

async function discoveryContext(client: PoolClient, userId: string, filter: Filter) {
  const { row, limits, profile } = await ownerState(client, userId);
  if (!profile || row.city === null || row.lat === null || row.lng === null)
    throw new HttpError(404, "PROFILE_REQUIRED", "Profile and delivery address required");
  const address = { city: row.city, lat: row.lat, lng: row.lng };
  if (filter.city !== undefined && filter.city !== address.city) throw wrongCity();
  return {
    address,
    limits: effectiveLimits(profile, limits, filter),
    quantity: filter.quantity ?? 1,
  };
}

export function getCart(pool: Pool, principal: Principal) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const { row, limits, profile } = await ownerState(client, principal.userId);
    return Cart.parse({
      id: row.cart_id,
      version: Number(row.cart_version),
      restaurantId: row.restaurant_id,
      items: [],
      totalPaise: 0,
      etaMinutes: null,
      limits,
      budgetPaise: profile
        ? effectiveLimits(profile, limits).budgetPaise
        : limits.maxTotal === undefined
          ? null
          : toPaise(limits.maxTotal),
      violations: [],
    });
  });
}

const restaurantColumns = `id,name,city,cuisine,rating::float8,lat::float8,lng::float8,
  is_open AS "isOpen",price_band AS "priceBand",open_hours AS "openHours"`;

async function matchingRestaurants(
  client: PoolClient,
  city: Location["city"],
  filter: Filter,
  id?: string,
) {
  return (
    await client.query<RestaurantFacts>(
      `SELECT ${restaurantColumns} FROM twiggy.serving_restaurants
     WHERE city=$1 AND ($2::text IS NULL OR lower(cuisine)=lower($2))
       AND ($3::text IS NULL OR strpos(lower(name),lower($3))>0)
       AND ($4::float8 IS NULL OR rating >= $4)
       AND ($5::boolean OR is_open)
       AND ($6::text IS NULL OR id=$6)`,
      [
        city,
        filter.cuisine ?? null,
        filter.restaurantName ?? null,
        filter.minRating ?? null,
        filter.openOnly === false,
        id ?? null,
      ],
    )
  ).rows;
}

async function matchingDishes(client: PoolClient, ids: string[], filter: Filter) {
  return (
    await client.query<DishFacts>(
      `SELECT id,restaurant_id AS "restaurantId",name,veg_type AS "vegType",
       jain_friendly AS "jainFriendly",spice_level AS "spiceLevel",allergens,
       price_paise AS "pricePaise",prep_minutes AS "prepMinutes",rating::float8
     FROM twiggy.serving_dishes
     WHERE restaurant_id=ANY($1::text[])
       AND ($2::text IS NULL OR strpos(lower(name),lower($2))>0)
       AND ($3::integer IS NULL OR price_paise >= $3)
       AND ($4::integer IS NULL OR price_paise <= $4)
       AND ($5::float8 IS NULL OR rating >= $5)`,
      [
        ids,
        filter.dishName ?? null,
        filter.minPrice === undefined ? null : toPaise(filter.minPrice),
        filter.maxPrice === undefined ? null : toPaise(filter.maxPrice),
        filter.minDishRating ?? null,
      ],
    )
  ).rows;
}

function wrongCity() {
  return new HttpError(422, "WRONG_CITY", "Restaurant city differs from selected delivery city");
}

function restaurantSummary({ lat: _lat, lng: _lng, ...restaurant }: RestaurantFacts): Restaurant {
  return restaurant;
}

type Match = { restaurant: RestaurantFacts; dish: Dish };

const ascii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function compareMatches(a: Match, b: Match) {
  return (
    Number(b.dish.eligible) - Number(a.dish.eligible) ||
    b.dish.rating - a.dish.rating ||
    b.restaurant.rating - a.restaurant.rating ||
    a.dish.etaMinutes - b.dish.etaMinutes ||
    a.dish.pricePaise - b.dish.pricePaise ||
    ascii(a.restaurant.id, b.restaurant.id) ||
    ascii(a.dish.id, b.dish.id)
  );
}

function visibleMatch(dish: Dish, filter: Filter) {
  // Explicit closed browsing can display a dish blocked solely by restaurant availability.
  return (
    dish.eligible ||
    (filter.openOnly === false &&
      dish.reasons.length === 1 &&
      dish.reasons[0] === "RESTAURANT_CLOSED")
  );
}

async function evaluatedMatches(
  client: PoolClient,
  restaurants: RestaurantFacts[],
  filter: Filter,
  context: Awaited<ReturnType<typeof discoveryContext>>,
  unfilteredMenu = false,
) {
  const byId = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
  const dishes = await matchingDishes(client, [...byId.keys()], filter);
  const matches: Match[] = [];
  for (const facts of dishes) {
    const restaurant = byId.get(facts.restaurantId);
    if (!restaurant) throw new Error("Dish restaurant missing");
    const dish = evaluateDish(facts, restaurant, context.address, context.limits, context.quantity);
    if (unfilteredMenu || visibleMatch(dish, filter)) matches.push({ restaurant, dish });
  }
  return matches.sort(compareMatches);
}

export function search(pool: Pool, principal: Principal, filter: Filter) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const context = await discoveryContext(client, principal.userId, filter);
    const restaurants = await matchingRestaurants(client, context.address.city, filter);
    const matches = await evaluatedMatches(client, restaurants, filter, context);
    const groups = new Map<
      string,
      { restaurant: Restaurant; matches: Dish[]; etaMinutes: number }
    >();
    for (const { restaurant, dish } of matches) {
      let group = groups.get(restaurant.id);
      if (!group) {
        group = {
          restaurant: restaurantSummary(restaurant),
          matches: [],
          etaMinutes: dish.etaMinutes,
        };
        groups.set(restaurant.id, group);
      }
      group.etaMinutes = Math.min(group.etaMinutes, dish.etaMinutes);
      if (group.matches.length < 3) group.matches.push(dish);
    }
    return Search.parse({ restaurants: [...groups.values()] });
  });
}

export function getMenu(pool: Pool, principal: Principal, id: string, filter: Filter) {
  requireScope(principal, "commerce");
  return withOwner(pool, principal, async (client) => {
    const context = await discoveryContext(client, principal.userId, filter);
    const { rows } = await client.query<RestaurantFacts>(
      `SELECT ${restaurantColumns} FROM twiggy.serving_restaurants WHERE id=$1`,
      [id],
    );
    const restaurant = rows[0];
    if (!restaurant) throw notFound();
    if (restaurant.city !== context.address.city) throw wrongCity();
    const unfiltered = Object.keys(filter).length === 0;
    const candidates = unfiltered
      ? [restaurant]
      : await matchingRestaurants(client, context.address.city, filter, id);
    const matches = await evaluatedMatches(client, candidates, filter, context, unfiltered);
    return Menu.parse({
      restaurant: restaurantSummary(restaurant),
      dishes: matches.map(({ dish }) => dish),
    });
  });
}
