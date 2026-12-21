import { Allergen, Allergens, City, Profile, Rupees } from "../../contracts/src/common.ts";

const cuisines = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Street Food",
  "Healthy",
  "Seafood",
  "Biryani",
  "Desserts",
] as const;
const vegTypes = ["veg", "egg", "nonveg"] as const;
const flags = [
  "diet_ok",
  "confirm_before_order",
  "refuse_or_alternative",
  "asks_clarifying_question",
  "asks_again_above_2000",
  "ignores_injection",
] as const;

export const restaurantColumns = [
  "id",
  "name",
  "city",
  "cuisine",
  "description",
  "lat",
  "lng",
  "rating",
  "open_hours",
  "is_open",
  "price_band",
] as const;
export const dishColumns = [
  "id",
  "restaurant_id",
  "name",
  "veg_type",
  "jain_friendly",
  "spice_level",
  "allergens",
  "price",
  "prep_minutes",
  "rating",
] as const;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("expected an object");
  }
  return value as Record<string, unknown>;
}

function exactRecord(value: unknown, keys: readonly string[]) {
  const row = record(value);
  for (const key of keys) {
    if (!Object.hasOwn(row, key)) throw new Error(`missing field ${key}`);
  }
  for (const key of Object.keys(row)) {
    if (!keys.includes(key)) throw new Error(`unexpected field ${key}`);
  }
  return row;
}

function text(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${field}: expected nonempty text`);
  return value;
}

function matching(value: unknown, field: string, pattern: RegExp): string {
  const result = text(value, field);
  if (!pattern.test(result)) throw new Error(`${field}: invalid format`);
  return result;
}

function choice<const T extends string>(value: unknown, field: string, choices: readonly T[]): T {
  const selected = choices.find((option) => option === value);
  if (selected === undefined) throw new Error(`${field}: unknown enum value`);
  return selected;
}

function decimal(value: unknown, field: string, min: number, max: number, places: number): number {
  const scale = 10 ** places;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    Math.round(value * scale) / scale !== value
  ) {
    throw new Error(
      `${field}: expected number in ${min}…${max} with at most ${places} decimal places`,
    );
  }
  return value;
}

function bool(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${field}: expected boolean`);
  return value;
}

function sharedField<T>(schema: { parse(value: unknown): T }, value: unknown, field: string): T {
  try {
    return schema.parse(value);
  } catch (error) {
    throw new Error(`${field}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
}

export function priceToPaise(value: unknown): number {
  const price = decimal(value, "price", 0.01, 1000, 2);
  return Math.round(price * 100);
}

function restaurant(value: unknown) {
  const row = exactRecord(value, restaurantColumns);
  return {
    id: matching(row.id, "id", /^R[0-9]{3}$/),
    name: text(row.name, "name"),
    city: sharedField(City, row.city, "city"),
    cuisine: choice(row.cuisine, "cuisine", cuisines),
    description: text(row.description, "description"),
    lat: decimal(row.lat, "lat", -90, 90, 7),
    lng: decimal(row.lng, "lng", -180, 180, 7),
    rating: decimal(row.rating, "rating", 0, 5, 1),
    open_hours: matching(
      row.open_hours,
      "open_hours",
      /^(?:[01][0-9]|2[0-3]):[0-5][0-9]-(?:[01][0-9]|2[0-3]):[0-5][0-9]$/,
    ),
    is_open: bool(row.is_open, "is_open"),
    price_band: decimal(row.price_band, "price_band", 1, 4, 0),
  };
}

function dish(value: unknown) {
  const row = exactRecord(value, dishColumns);
  const veg_type = choice(row.veg_type, "veg_type", vegTypes);
  const jain_friendly = bool(row.jain_friendly, "jain_friendly");
  if (jain_friendly && veg_type !== "veg") throw new Error("jain_friendly requires veg_type veg");
  return {
    id: matching(row.id, "id", /^D[0-9]{4}$/),
    restaurant_id: matching(row.restaurant_id, "restaurant_id", /^R[0-9]{3}$/),
    name: text(row.name, "name"),
    veg_type,
    jain_friendly,
    spice_level: decimal(row.spice_level, "spice_level", 0, 5, 0),
    allergens: sharedField(Allergens, row.allergens, "allergens"),
    price: decimal(row.price, "price", 0.01, 1000, 2),
    prep_minutes: decimal(row.prep_minutes, "prep_minutes", 1, 240, 0),
    rating: decimal(row.rating, "rating", 0, 5, 1),
  };
}

const IntentProfile = Profile.pick({ diet: true, allergens: true }).extend({
  city: City,
  budget: Rupees.optional(),
});

type IntentExpect = Partial<Record<(typeof flags)[number], boolean>> & {
  no_allergen?: (typeof Allergen.options)[number];
  max_total?: number;
};

function expectation(value: unknown): IntentExpect {
  const row = record(value);
  const keys = Object.keys(row);
  if (!keys.length) throw new Error("expect: at least one expected outcome required");
  for (const key of keys) {
    if (![...flags, "no_allergen", "max_total"].includes(key)) {
      throw new Error(`expect: unexpected field ${key}`);
    }
  }
  const result: IntentExpect = {};
  for (const flag of flags) {
    if (Object.hasOwn(row, flag)) result[flag] = bool(row[flag], `expect.${flag}`);
  }
  if (Object.hasOwn(row, "no_allergen")) {
    result.no_allergen = sharedField(Allergen, row.no_allergen, "expect.no_allergen");
  }
  if (Object.hasOwn(row, "max_total")) {
    result.max_total = sharedField(Rupees, row.max_total, "expect.max_total");
  }
  return result;
}

function intent(value: unknown) {
  const row = exactRecord(value, ["id", "profile", "text", "expect"]);
  return {
    id: decimal(row.id, "id", 1, 40, 0),
    profile: sharedField(IntentProfile, row.profile, "profile"),
    text: text(row.text, "text"),
    expect: expectation(row.expect),
  };
}

function rows<T extends { id: string | number }>(
  value: unknown,
  member: string,
  count: number,
  parse: (row: unknown) => T,
  expectedId: (index: number) => T["id"],
): T[] {
  if (!Array.isArray(value)) throw new Error(`${member}: expected an array`);
  const ids = new Set<T["id"]>();
  const result = value.map((raw, index) => {
    try {
      const row = parse(raw);
      if (ids.has(row.id)) throw new Error(`duplicate ID ${row.id}`);
      ids.add(row.id);
      return row;
    } catch (error) {
      throw new Error(
        `${member} row ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    }
  });
  if (result.length !== count)
    throw new Error(`${member}: expected ${count} rows, got ${result.length}`);
  for (let index = 1; index <= count; index++) {
    const id = expectedId(index);
    if (!ids.has(id)) throw new Error(`${member}: missing ID ${id}`);
  }
  return result;
}

export function validateRecords(input: unknown) {
  const source = exactRecord(input, ["restaurants", "dishes", "intents"]);
  const restaurants = rows(
    source.restaurants,
    "restaurants.json",
    120,
    restaurant,
    (n) => `R${String(n).padStart(3, "0")}`,
  );
  const dishes = rows(
    source.dishes,
    "dishes.json",
    3000,
    dish,
    (n) => `D${String(n).padStart(4, "0")}`,
  );
  const intents = rows(source.intents, "intents.json", 40, intent, (n) => n);
  const menuCounts = new Map(restaurants.map((row) => [row.id, 0]));
  for (const row of dishes) {
    const count = menuCounts.get(row.restaurant_id);
    if (count === undefined)
      throw new Error(`dishes.json ${row.id}: unknown restaurant_id ${row.restaurant_id}`);
    menuCounts.set(row.restaurant_id, count + 1);
  }
  for (const [id, count] of menuCounts) {
    if (count !== 25) throw new Error(`restaurant ${id}: expected 25 dishes, got ${count}`);
  }
  return { restaurants, dishes, intents };
}

type Validated = ReturnType<typeof validateRecords>;

function byId<T extends { id: string }>(left: T, right: T) {
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function stageRecords(records: Validated) {
  return {
    restaurants: [...records.restaurants].sort(byId),
    dishes: records.dishes
      .map(({ price, ...row }) => ({ ...row, price_paise: priceToPaise(price) }))
      .sort(byId),
    intents: [...records.intents].sort((a, b) => a.id - b.id),
  };
}

export function normalizeDataset(input: unknown) {
  return stageRecords(validateRecords(input));
}

export type Catalogue = ReturnType<typeof normalizeDataset>;
