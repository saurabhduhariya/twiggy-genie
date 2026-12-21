import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { archiveDigest, archivePath, auditDataset } from "../src/audit.ts";
import { assertCsvParity } from "../src/csv.ts";
import {
  dishColumns,
  normalizeDataset,
  priceToPaise,
  restaurantColumns,
  validateRecords,
} from "../src/normalize.ts";
import { seed } from "../src/seed.ts";
import type { SeedClient } from "../src/seed.ts";
import originalRestaurants from "../../../dataset/twiggy_genie_v1/restaurants.json";
import originalDishes from "../../../dataset/twiggy_genie_v1/dishes.json";
import originalIntents from "../../../dataset/twiggy_genie_v1/intents.json";

function source() {
  return structuredClone({
    restaurants: originalRestaurants,
    dishes: originalDishes,
    intents: originalIntents,
  });
}

function first<T>(rows: T[]): T {
  const row = rows[0];
  assert(row !== undefined, "expected a source row");
  return row;
}

function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

describe("official catalogue audit", () => {
  it("verifies the pinned archive and stages the complete source without losing fields", () => {
    const { counts, digest, catalogue } = auditDataset();
    expect(digest).toBe(archiveDigest);
    expect(counts).toEqual({ restaurants: 120, dishes: 3000, intents: 40, spiceZero: 430 });
    expect(catalogue.restaurants).toEqual(originalRestaurants);
    expect(catalogue.dishes).toEqual(
      originalDishes.map(({ price, ...row }) => ({
        ...row,
        price_paise: price * 100,
      })),
    );
    expect(catalogue.intents).toEqual(originalIntents);
    expect(catalogue.restaurants.filter((row) => !row.is_open)).toHaveLength(9);
    expect(catalogue.dishes.filter((row) => row.allergens.length === 0)).toHaveLength(875);
    expect(catalogue.dishes.filter((row) => row.jain_friendly)).toHaveLength(768);
    expect(
      catalogue.intents.filter((row) => Object.hasOwn(row.profile, "budget")).map((row) => row.id),
    ).toEqual([5]);
    expect(catalogue.intents[4]?.profile.budget).toBe(400);
    expect(catalogue.intents[0]?.profile).not.toHaveProperty("budget");
    expect(catalogue.dishes.find((row) => row.id === "D0001")?.price_paise).toBe(34300);
    expect(
      catalogue.dishes.filter((row) => row.restaurant_id === "R001" && row.name === "Rava Upma")
        .length,
    ).toBeGreaterThan(1);
  });

  it("repeats byte-identically and sorts IDs independently of input order", () => {
    const first = auditDataset();
    const second = auditDataset();
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    const reversed = source();
    reversed.restaurants.reverse();
    reversed.dishes.reverse();
    reversed.intents.reverse();
    const before = hash(reversed);
    expect(hash(normalizeDataset(reversed))).toBe(hash(first.catalogue));
    expect(hash(reversed)).toBe(before);
  });

  it("rejects a corrupt ZIP digest before attempting extraction or querying a seed client", async () => {
    const dir = mkdtempSync(join(tmpdir(), "twiggy-invalid-"));
    try {
      const path = join(dir, "corrupt.zip");
      const bytes = readFileSync(archivePath);
      bytes[0] = 0;
      writeFileSync(path, bytes);
      expect(() => auditDataset(path)).toThrow(/ZIP digest mismatch/);
      const client: SeedClient = {
        query: async () => {
          throw new Error("unexpected query");
        },
      };
      await expect(seed(client, path)).rejects.toThrow(/ZIP digest mismatch/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("dataset record validation", () => {
  it.each([null, "[]", {}, { restaurants: [], dishes: [], intents: [] }])(
    "rejects incomplete or malformed input %j",
    (input) => {
      expect(() => normalizeDataset(input)).toThrow();
    },
  );

  function editDish(fields: Record<string, unknown>) {
    const input = source();
    Object.assign(first(input.dishes), fields);
    return input;
  }

  it.each([
    [{ price: 0 }, /price/],
    [{ price: -1 }, /price/],
    [{ price: 1.005 }, /price/],
    [{ price: "343" }, /price/],
    [{ price: Number.POSITIVE_INFINITY }, /price/],
    [{ price: 1000.01 }, /price/],
    [{ veg_type: "jain" }, /veg_type/],
    [{ veg_type: "egg", jain_friendly: true }, /jain_friendly/],
    [{ spice_level: -1 }, /spice_level/],
    [{ spice_level: 6 }, /spice_level/],
    [{ prep_minutes: 0 }, /prep_minutes/],
    [{ prep_minutes: 1.5 }, /prep_minutes/],
    [{ allergens: ["unknown"] }, /allergens|invalid_value/],
    [{ allergens: ["egg", "egg"] }, /allergens|custom/],
    [{ allergens: null }, /allergens|invalid_type/],
    [{ allergens: "peanut" }, /allergens|invalid_type/],
    [{ invented: "value" }, /unexpected field invented/],
  ] as const)("rejects invalid dish fields %j", (fields, message) => {
    expect(() => normalizeDataset(editDish(fields))).toThrow(message);
  });

  it.each(["allergens", "veg_type", "name", "price", "restaurant_id"])(
    "rejects missing dish field %s",
    (field) => {
      const input = source();
      Reflect.deleteProperty(first(input.dishes), field);
      expect(() => normalizeDataset(input)).toThrow(`missing field ${field}`);
    },
  );

  it("rejects duplicate IDs, missing IDs, unknown parents and incomplete menus", () => {
    expect(() => normalizeDataset(editDish({ id: "D0002" }))).toThrow(/duplicate ID D0002/);
    expect(() => normalizeDataset(editDish({ id: "D3001" }))).toThrow(/missing ID D0001/);
    expect(() => normalizeDataset(editDish({ restaurant_id: "R999" }))).toThrow(
      /unknown restaurant_id R999/,
    );
    expect(() => normalizeDataset(editDish({ restaurant_id: "R002" }))).toThrow(
      /expected 25 dishes/,
    );
    const input = source();
    first(input.restaurants).id = "R002";
    expect(() => normalizeDataset(input)).toThrow(/duplicate ID R002/);
  });

  it.each([
    [{ city: "Bombay" }, /restaurants.json row 1/],
    [{ cuisine: "invented" }, /cuisine/],
    [{ lat: 90.01 }, /lat/],
    [{ lng: 77.12345678 }, /lng/],
    [{ rating: 3.25 }, /rating/],
    [{ open_hours: "25:00-02:00" }, /open_hours/],
    [{ is_open: "False" }, /is_open/],
    [{ price_band: 5 }, /price_band/],
    [{ description: "" }, /description/],
  ] as const)("rejects invalid restaurant fields %j", (fields, message) => {
    const input = source();
    Object.assign(first(input.restaurants), fields);
    expect(() => normalizeDataset(input)).toThrow(message);
  });

  it("preserves source rating and paise precision, including valid zero spice", () => {
    const input = editDish({ price: 12.34, spice_level: 0 });
    const result = normalizeDataset(input);
    expect(result.dishes[0]).toMatchObject({ price_paise: 1234, spice_level: 0 });
    expect(result.dishes[0]).not.toHaveProperty("price");
  });

  it.each([
    [0.01, 1],
    [0.29, 29],
    [1.01, 101],
    [999.99, 99999],
    [1000, 100000],
  ])("converts %s rupees into exact %s paise", (price, paise) => {
    expect(priceToPaise(price)).toBe(paise);
  });

  it("rejects invalid intent profiles, expectations and ID sets", () => {
    const invalid = [
      { profile: { diet: "unknown", allergens: [], city: "Pune" } },
      { profile: { diet: "veg", city: "Pune" } },
      { profile: { diet: "veg", city: "Pune", allergens: [], budget: -1 } },
      { profile: { diet: "veg", city: "Pune", allergens: [], budget: null } },
      { profile: { diet: "veg", city: "Pune", allergens: [], address: "invented" } },
      { expect: { diet_ok: "true" } },
      { expect: { no_allergen: "fish" } },
      { expect: { max_total: 1.001 } },
      { expect: { new_rule: true } },
      { expect: {} },
    ];
    for (const fields of invalid) {
      const input = source();
      Object.assign(first(input.intents), fields);
      expect(() => normalizeDataset(input)).toThrow(/intents.json row 1/);
    }
    const duplicate = source();
    first(duplicate.intents).id = 2;
    expect(() => normalizeDataset(duplicate)).toThrow(/intents.json row 2: duplicate ID 2/);
  });
});

describe("CSV parity", () => {
  const records = validateRecords(source());
  const dishesCsv = readFileSync(
    new URL("../../../dataset/twiggy_genie_v1/dishes.csv", import.meta.url),
    "utf8",
  );
  const restaurantsCsv = readFileSync(
    new URL("../../../dataset/twiggy_genie_v1/restaurants.csv", import.meta.url),
    "utf8",
  );

  it("compares the supplied CSVs including quoted descriptions, false booleans and empty allergens", () => {
    expect(() =>
      assertCsvParity("dishes.csv", dishesCsv, dishColumns, records.dishes),
    ).not.toThrow();
    expect(() =>
      assertCsvParity("restaurants.csv", restaurantsCsv, restaurantColumns, records.restaurants),
    ).not.toThrow();
  });

  it("rejects allergen drift even when the JSON remains valid", () => {
    const changed = dishesCsv.replace(
      "D0003,R001,Rava Upma,veg,True,1,gluten;tree_nut",
      "D0003,R001,Rava Upma,veg,True,1,gluten",
    );
    expect(changed).not.toBe(dishesCsv);
    expect(() => assertCsvParity("dishes.csv", changed, dishColumns, records.dishes)).toThrow(
      /allergens differs from JSON \(ID D0003\)/,
    );
  });

  it.each([
    ["D0001,R001", "D0001,R002", /restaurant_id differs/],
    ["False,4,,343", "True,4,,343", /jain_friendly differs/],
    ["False,4,,343", "False,4,,344", /price differs/],
    ["False,4,,343", "False,4,,343.000000000000000001", /price differs/],
    ["id,restaurant_id", "id,wrong_id", /unexpected CSV header/],
    ["D0001,R001", '"D0001,R001', /malformed CSV/],
  ] as const)("rejects CSV mismatch %s", (from, to, message) => {
    expect(() =>
      assertCsvParity("dishes.csv", dishesCsv.replace(from, to), dishColumns, records.dishes),
    ).toThrow(message);
  });

  it("rejects missing and extra CSV records and invalid column counts", () => {
    expect(() =>
      assertCsvParity(
        "dishes.csv",
        dishesCsv.split("\r\n").slice(0, -2).join("\r\n"),
        dishColumns,
        records.dishes,
      ),
    ).toThrow(/row count/);
    const firstDataRow = dishesCsv.split("\r\n")[1];
    expect(firstDataRow).toBeDefined();
    expect(() =>
      assertCsvParity("dishes.csv", `${dishesCsv}${firstDataRow}\r\n`, dishColumns, records.dishes),
    ).toThrow(/row count/);
    expect(() =>
      assertCsvParity(
        "dishes.csv",
        dishesCsv.replace("False,4,,343", "False,4,343"),
        dishColumns,
        records.dishes,
      ),
    ).toThrow(/column count/);
  });

  it("preserves escaped quotes and newlines inside quoted fields", () => {
    expect(() =>
      assertCsvParity(
        "sample.csv",
        'id,name\r\nD1,"A ""quote"",\nsecond line"\r\n',
        ["id", "name"],
        [{ id: "D1", name: 'A "quote",\nsecond line' }],
      ),
    ).not.toThrow();
  });
});

// These are command-boundary unit checks only. C03 exercises the actual SQL and
// transaction semantics on disposable PostgreSQL, including two identical seeds.
describe("seed transaction preparation", () => {
  it("parameterizes staged rows, checks conflicts before parent/child inserts and commits after checks", async () => {
    const calls: { sql: string; parameters: unknown[] }[] = [];
    const client: SeedClient = {
      async query(sql, parameters = []) {
        calls.push({ sql, parameters });
        if (sql.includes("count(*)"))
          return { rows: [{ count: sql.includes("restaurants") ? 120 : 3000 }] };
        return { rows: [] };
      },
    };
    await expect(seed(client)).resolves.toMatchObject({
      counts: { restaurants: 120, dishes: 3000, intents: 40 },
    });
    expect(calls[0]?.sql).toBe("BEGIN");
    expect(calls[1]?.sql).toContain("pg_advisory_xact_lock");
    const inserts = calls.filter(({ sql }) => sql.startsWith("INSERT"));
    expect(inserts).toHaveLength(2);
    expect(inserts[0]?.sql).toContain("INSERT INTO restaurants");
    expect(inserts[1]?.sql).toContain("INSERT INTO dishes");
    expect(calls.slice(2, 4).every(({ sql }) => sql.includes("IS DISTINCT FROM"))).toBe(true);
    expect(
      inserts.every(
        ({ sql }) =>
          sql.includes("$1::jsonb") &&
          sql.includes("WHERE NOT EXISTS") &&
          sql.includes("ORDER BY staged.id"),
      ),
    ).toBe(true);
    const { catalogue } = auditDataset();
    expect(JSON.parse(String(inserts[0]?.parameters[0]))).toEqual(catalogue.restaurants);
    expect(JSON.parse(String(inserts[1]?.parameters[0]))).toEqual(catalogue.dishes);
    expect(calls.at(-1)?.sql).toBe("COMMIT");
  });

  it("rolls back on drift before insert and never overwrites a conflict", async () => {
    const calls: string[] = [];
    const client: SeedClient = {
      async query(sql) {
        calls.push(sql);
        return { rows: sql.includes("IS DISTINCT FROM") ? [{ id: "R001" }] : [] };
      },
    };
    await expect(seed(client)).rejects.toThrow(/seed conflict in restaurants: R001/);
    expect(calls.some((sql) => sql.startsWith("INSERT"))).toBe(false);
    expect(calls.at(-1)).toBe("ROLLBACK");
  });

  it("rolls back on a failed child insert", async () => {
    const calls: string[] = [];
    const client: SeedClient = {
      async query(sql) {
        calls.push(sql);
        if (sql.startsWith("INSERT INTO dishes")) throw new Error("child insert failed");
        return { rows: [] };
      },
    };
    await expect(seed(client)).rejects.toThrow("child insert failed");
    expect(calls.some((sql) => sql.startsWith("INSERT INTO restaurants"))).toBe(true);
    expect(calls.at(-1)).toBe("ROLLBACK");
    expect(calls).not.toContain("COMMIT");
  });

  it.each(["count", "foreign key"] as const)(
    "rolls back when the final %s check fails",
    async (failure) => {
      const calls: string[] = [];
      const client: SeedClient = {
        async query(sql) {
          calls.push(sql);
          if (sql.includes("count(*)")) {
            return {
              rows: [
                { count: sql.includes("restaurants") ? 120 : failure === "count" ? 2999 : 3000 },
              ],
            };
          }
          if (failure === "foreign key" && sql.includes("WHERE restaurants.id IS NULL")) {
            return { rows: [{ id: "D0001" }] };
          }
          return { rows: [] };
        },
      };
      await expect(seed(client)).rejects.toThrow(
        failure === "count" ? /seed count mismatch/ : /seed foreign key coverage mismatch/,
      );
      expect(calls.at(-1)).toBe("ROLLBACK");
      expect(calls).not.toContain("COMMIT");
    },
  );
});
