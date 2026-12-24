import { beforeAll, describe, expect, it } from "vitest";
import { auditDataset } from "../../packages/catalogue/src/index.ts";
import type { Catalogue } from "../../packages/catalogue/src/index.ts";
import type { Allergen, Diet, Profile } from "../../packages/contracts/src/common.ts";
import type { Limits } from "../../packages/contracts/src/http.ts";
import { evaluateCandidate } from "../../apps/server/src/commerce/policy.ts";
import type { CandidateLine } from "../../apps/server/src/commerce/policy.ts";
import { effectiveLimits, evaluateDish } from "../../apps/server/src/commerce/eligibility.ts";
import type {
  DishFacts,
  Location,
  RestaurantFacts,
} from "../../apps/server/src/commerce/eligibility.ts";
import { cityCentres } from "../../apps/server/src/profiles/geo.ts";

let source: Catalogue;
const restaurants = new Map<string, RestaurantFacts>();
const dishes = new Map<string, DishFacts>();
const catalogue = { restaurants, dishes };
const diets = ["jain", "veg", "eggetarian", "nonveg"] as const;
const allergens = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
const addressId = "c2460048-38da-4bd5-8926-d8437e638c84";
const centre: Location = { city: "Bengaluru", lat: 12.9680135, lng: 77.587095 };

beforeAll(() => {
  source = auditDataset().catalogue;
  for (const row of source.restaurants) {
    restaurants.set(row.id, {
      id: row.id,
      name: row.name,
      city: row.city,
      cuisine: row.cuisine,
      lat: row.lat,
      lng: row.lng,
      rating: row.rating,
      isOpen: row.is_open,
      priceBand: row.price_band,
      openHours: row.open_hours,
    });
  }
  for (const row of source.dishes) {
    dishes.set(row.id, {
      id: row.id,
      restaurantId: row.restaurant_id,
      name: row.name,
      vegType: row.veg_type,
      jainFriendly: row.jain_friendly,
      spiceLevel: row.spice_level,
      allergens: row.allergens,
      pricePaise: row.price_paise,
      prepMinutes: row.prep_minutes,
      rating: row.rating,
    });
  }
});

function dish(id: string): DishFacts {
  const row = dishes.get(id);
  if (!row) throw new Error("Missing audited dish");
  return row;
}
function merchant(id: string): RestaurantFacts {
  const row = restaurants.get(id);
  if (!row) throw new Error("Missing audited restaurant");
  return row;
}
function location(restaurant: RestaurantFacts): Location {
  const [lat, lng] = cityCentres[restaurant.city];
  return { city: restaurant.city, lat, lng };
}
function profile(
  diet: Diet = "nonveg",
  exclusions: Allergen[] = [],
  budget: number | null = null,
): Profile {
  return { diet, allergens: exclusions, budget, addressId, version: 0 };
}
function line(dishId: string, quantity: unknown = 1): CandidateLine {
  return { dishId, quantity };
}
function context(
  overrides: Partial<{ profile: Profile | null; address: Location | null; persisted: Limits }> = {},
) {
  return { profile: profile(), address: centre, persisted: {}, ...overrides };
}
function evaluate(
  ids: readonly CandidateLine[],
  overrides: Parameters<typeof context>[0] = {},
  request: Limits = {},
) {
  return evaluateCandidate(context(overrides), ids, catalogue, request);
}

// Independent allowed truth table over the four supported dish categories.
const compatibility = {
  jain: ["jain"],
  veg: ["jain", "veg"],
  eggetarian: ["jain", "veg", "egg"],
  nonveg: ["jain", "veg", "egg", "nonveg"],
};
function category(facts: DishFacts) {
  return facts.jainFriendly ? "jain" : facts.vegType;
}

describe("whole candidate dietary and allergy policy", () => {
  it.each(diets)(
    "checks every audited dish for %s and agrees with C06 single-dish eligibility",
    (diet) => {
      const p = profile(diet);
      const limits = effectiveLimits(p, {});
      let checked = 0;
      for (const facts of dishes.values()) {
        const restaurant = merchant(facts.restaurantId);
        const address = location(restaurant);
        const actual = evaluate([line(facts.id)], { profile: p, address });
        const expected = [
          ...(!restaurant.isOpen ? ["RESTAURANT_CLOSED"] : []),
          ...(!compatibility[diet].includes(category(facts)) ? ["DIET_VIOLATION"] : []),
        ];
        expect(actual.violations).toEqual(expected);
        const discovery = evaluateDish(facts, restaurant, address, limits, 1);
        expect(actual.lines[0]?.violations).toEqual(discovery.reasons);
        expect(actual.etaMinutes).toBe(discovery.etaMinutes);
        expect(actual.lines[0]?.dish).toEqual(facts);
        checked++;
      }
      expect(checked).toBe(3000);
    },
    20000,
  );

  it("intersects every profile, persisted and requested diet combination on actual dish categories", () => {
    const representatives = ["jain", "veg", "egg", "nonveg"].map((diet) => {
      const found = [...dishes.values()].find(
        (facts) => category(facts) === diet && merchant(facts.restaurantId).isOpen,
      );
      if (!found) throw new Error("Missing dietary category");
      return found;
    });
    let combinations = 0;
    for (const base of diets)
      for (const stored of diets)
        for (const requested of diets) {
          for (const facts of representatives) {
            const allowed = [base, stored, requested].every((diet) =>
              compatibility[diet].includes(category(facts)),
            );
            const result = evaluate(
              [line(facts.id)],
              {
                profile: profile(base),
                persisted: { diet: stored },
                address: location(merchant(facts.restaurantId)),
              },
              { diet: requested },
            );
            expect(result.violations).toEqual(allowed ? [] : ["DIET_VIOLATION"]);
            combinations++;
          }
        }
    expect(combinations).toBe(256);
  });

  it.each(allergens)(
    "rejects every recorded %s overlap from each constraint source",
    (allergen) => {
      const bad = [...dishes.values()].find(
        (facts) => facts.allergens.includes(allergen) && merchant(facts.restaurantId).isOpen,
      );
      const good = [...dishes.values()].find(
        (facts) => !facts.allergens.includes(allergen) && merchant(facts.restaurantId).isOpen,
      );
      if (!bad || !good) throw new Error("Missing allergen test rows");
      const cases: [Partial<ReturnType<typeof context>>, Limits][] = [
        [{ profile: profile("nonveg", [allergen]) }, {}],
        [{ persisted: { allergens: [allergen] } }, {}],
        [{}, { allergens: [allergen] }],
      ];
      for (const [overrides, request] of cases) {
        // Copies keep the inputs typed and avoid relying on mutable fixture arrays.
        const stored = { ...overrides, address: location(merchant(bad.restaurantId)) };
        const result = evaluate([line(bad.id)], stored, request);
        expect(result.violations).toEqual(["ALLERGEN_CONFLICT"]);
        expect(
          evaluate(
            [line(good.id)],
            {
              ...stored,
              address: location(merchant(good.restaurantId)),
            },
            request,
          ).violations,
        ).toEqual([]);
      }
    },
  );

  it("unions overlapping exclusions and evaluates every retained/proposed line", () => {
    const result = evaluate(
      [line("D0001"), line("D0003"), line("D0010")],
      {
        profile: profile("veg", ["tree_nut", "peanut"]),
        persisted: { allergens: ["gluten", "peanut"] },
      },
      { allergens: ["peanut", "dairy"] },
    );
    expect(result.violations).toEqual(["ALLERGEN_CONFLICT"]);
    expect(result.lines.map(({ dishId, violations }) => ({ dishId, violations }))).toEqual([
      { dishId: "D0001", violations: [] },
      { dishId: "D0003", violations: ["ALLERGEN_CONFLICT"] },
      { dishId: "D0010", violations: ["ALLERGEN_CONFLICT"] },
    ]);
    expect(
      evaluate(
        [line("D0003"), line("D0010")],
        {
          profile: profile("veg", ["tree_nut"]),
          persisted: { allergens: ["peanut", "gluten"] },
        },
        { allergens: [] },
      ).violations,
    ).toEqual(["ALLERGEN_CONFLICT"]);
  });

  it("rejects unknown or ambiguous allergy input instead of assuming safety", () => {
    for (const value of ["nuts", "", "unknown", null, undefined]) {
      expect(() =>
        evaluate([line("D0001")], {}, {
          allergens: [value],
        } as unknown as Limits),
      ).toThrow(expect.objectContaining({ status: 400, code: "INVALID_REQUEST" }));
    }
    expect(() =>
      evaluate([line("D0001")], {
        persisted: { allergens: ["unknown"] } as unknown as Limits,
      }),
    ).toThrow();
    expect(() =>
      evaluate([line("D0001")], {
        profile: { ...profile(), allergens: undefined } as unknown as Profile,
      }),
    ).toThrow();
  });
});

describe("whole candidate structural and constraint policy", () => {
  it("sums exact line paise and rejects individually affordable dishes exceeding the combined budget", () => {
    const lines = [line("D0001", 2), line("D0005")];
    const result = evaluate(lines, { profile: profile("veg", [], 1000) });
    expect(result.lines.map((item) => item.linePaise)).toEqual([68600, 28600]);
    expect(result.totalPaise).toBe(97200);
    expect(result.violations).toEqual([]);
    const exceeded = evaluate(lines, { profile: profile("veg", [], 900) });
    expect(exceeded.totalPaise).toBe(97200);
    expect(exceeded.lines.every((item) => item.violations.length === 0)).toBe(true);
    expect(exceeded.violations).toEqual(["BUDGET_EXCEEDED"]);
  });

  it("takes the tightest cap, treating strict-under as one paise below the inclusive maximum", () => {
    const lines = [line("D0001"), line("D0005")];
    expect(
      evaluate(
        lines,
        { profile: profile("veg", [], 629), persisted: { maxTotal: 700 } },
        { maxTotal: 900 },
      ).violations,
    ).toEqual([]);
    for (const [settings, request] of [
      [{ profile: profile("veg", [], 628.99) }, { maxTotal: 1000 }],
      [{ profile: profile("veg", [], 1000), persisted: { maxTotal: 628.99 } }, {}],
      [{ profile: profile("veg", [], 1000) }, { maxTotal: 628.99 }],
    ] satisfies [Parameters<typeof context>[0], Limits][]) {
      const result = evaluate(lines, settings, request);
      expect(result.budgetPaise).toBe(62899);
      expect(result.totalPaise).toBe(62900);
      expect(result.violations).toEqual(["BUDGET_EXCEEDED"]);
    }
    expect(evaluate(lines, { profile: profile("veg", [], 0) }).violations).toEqual([
      "BUDGET_EXCEEDED",
    ]);
    expect(evaluate(lines).budgetPaise).toBeNull();
    expect(
      evaluate([line("D0001", 6)], { profile: profile("veg", [], 2057.99) }).violations,
    ).toEqual(["BUDGET_EXCEEDED"]);
    expect(evaluate([line("D0001", 6)], { profile: profile("veg", [], 2058) }).violations).toEqual(
      [],
    );
  });

  it("preserves non-whole-rupee trusted unit prices without floating rounding and fails closed on invalid amounts", () => {
    const changed = new Map(dishes);
    changed.set("D0001", { ...dish("D0001"), pricePaise: 10101 });
    const exact = evaluateCandidate(
      context({ profile: profile("veg", [], 303.03) }),
      [line("D0001", 3)],
      { restaurants, dishes: changed },
    );
    expect(exact.lines[0]?.linePaise).toBe(30303);
    expect(exact.totalPaise).toBe(30303);
    expect(exact.violations).toEqual([]);
    expect(
      evaluateCandidate(context({ profile: profile("veg", [], 303.02) }), [line("D0001", 3)], {
        restaurants,
        dishes: changed,
      }).violations,
    ).toEqual(["BUDGET_EXCEEDED"]);
    for (const pricePaise of [0, -1, 1.5, 100001, NaN, Infinity]) {
      changed.set("D0001", { ...dish("D0001"), pricePaise });
      const invalid = evaluateCandidate(context(), [line("D0001")], {
        restaurants,
        dishes: changed,
      });
      expect(invalid.totalPaise).toBeNull();
      expect(invalid.lines[0]?.linePaise).toBeNull();
      expect(invalid.violations).toEqual(["UNAVAILABLE"]);
    }
  });
  it("retains stricter limits under omission, relaxation attempts and conflicting spice bounds", () => {
    const settings = {
      profile: profile("veg", ["peanut"], 500),
      persisted: {
        diet: "jain",
        allergens: ["gluten"],
        maxTotal: 300,
        maxEtaMinutes: 39,
        minSpice: 0,
        maxSpice: 0,
      } satisfies Limits,
    };
    const ids = [line("D0013"), line("D0003"), line("D0011"), line("D0002")];
    const baseline = evaluate(ids, settings);
    const loosened = evaluate(ids, settings, {
      diet: "nonveg",
      allergens: [],
      maxTotal: 1000000,
      maxEtaMinutes: 720,
      maxSpice: 5,
    });
    expect(loosened).toEqual(baseline);
    expect(baseline.budgetPaise).toBe(30000);
    expect(baseline.lines.find((item) => item.dishId === "D0013")?.violations).toEqual([]);
    expect(baseline.lines.find((item) => item.dishId === "D0003")?.violations).toEqual([
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
      "BUDGET_EXCEEDED",
    ]);
    expect(baseline.lines.find((item) => item.dishId === "D0011")?.violations).toEqual([
      "SPICE_CONFLICT",
      "ETA_EXCEEDED",
      "BUDGET_EXCEEDED",
    ]);
    expect(baseline.lines.find((item) => item.dishId === "D0002")?.violations).toEqual([
      "DIET_VIOLATION",
      "SPICE_CONFLICT",
      "ETA_EXCEEDED",
    ]);
    expect(baseline.violations).toEqual([
      "DIET_VIOLATION",
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
      "ETA_EXCEEDED",
      "BUDGET_EXCEEDED",
    ]);
    expect(evaluate([line("D0013")], settings, { minSpice: 1 }).violations).toEqual([
      "SPICE_CONFLICT",
    ]);
    expect(evaluate([line("D0013")], settings, { maxTotal: 285.99 }).violations).toEqual([
      "BUDGET_EXCEEDED",
    ]);
    expect(evaluate([line("D0013")], settings, { maxTotal: 286 }).violations).toEqual([]);
    expect(evaluate([line("D0013")], { profile: profile("veg", [], 0) }).violations).toEqual([
      "BUDGET_EXCEEDED",
    ]);
  });

  it("uses the greatest minimum and tightest maximum spice and ETA across all lines", () => {
    const settings = { persisted: { minSpice: 2, maxSpice: 4, maxEtaMinutes: 60 } };
    expect(
      evaluate([line("D0001"), line("D0005")], settings, {
        minSpice: 1,
        maxSpice: 5,
        maxEtaMinutes: 57,
      }).violations,
    ).toEqual([]);
    expect(
      evaluate([line("D0001"), line("D0005")], settings, {
        minSpice: 3,
        maxSpice: 5,
        maxEtaMinutes: 56,
      }).violations,
    ).toEqual(["SPICE_CONFLICT", "ETA_EXCEEDED"]);
    expect(evaluate([line("D0013")], {}, { minSpice: 0, maxSpice: 0 }).violations).toEqual([]);
    expect(evaluate([line("D0012")], {}, { minSpice: 5, maxSpice: 5 }).violations).toEqual([]);
  });

  it.each([0, -1, 51, 1.5, "1", null, undefined, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid quantity %s while evaluating retained lines",
    (quantity) => {
      const result = evaluate([{ dishId: "D0001", quantity }, line("D0002")], {
        profile: profile("veg"),
      });
      expect(result.violations).toEqual(["DIET_VIOLATION", "INVALID_QUANTITY"]);
      expect(result.lines[0]?.quantity).toBeNull();
      expect(result.lines[0]?.violations).toEqual(["INVALID_QUANTITY"]);
      expect(result.totalQuantity).toBeNull();
    },
  );

  it("accepts per-line and aggregate 50 inclusive; rejects 51, duplicate IDs and injected fields", () => {
    expect(evaluate([line("D0001", 50)]).totalQuantity).toBe(50);
    const exact = evaluate([line("D0001", 25), line("D0005", 25)]);
    expect(exact.totalQuantity).toBe(50);
    expect(exact.violations).toEqual([]);
    expect(evaluate([line("D0001", 26), line("D0005", 25)]).violations).toEqual([
      "INVALID_QUANTITY",
    ]);
    expect(evaluate([line("D0001"), line("D0001")]).violations).toEqual(["INVALID_REQUEST"]);
    expect(() => evaluate([{ ...line("D0001"), pricePaise: 1 } as CandidateLine])).toThrow(
      expect.objectContaining({ code: "INVALID_REQUEST" }),
    );
    expect(() => evaluate([line("invalid")])).toThrow(
      expect.objectContaining({ code: "INVALID_REQUEST" }),
    );
  });

  it("returns a coherent empty cart and requires profile and selected address only for nonempty evaluation", () => {
    expect(evaluate([])).toEqual({
      lines: [],
      restaurantId: null,
      etaMinutes: null,
      totalQuantity: 0,
      totalPaise: 0,
      budgetPaise: null,
      violations: [],
    });
    expect(evaluate([], { profile: null, address: null }).violations).toEqual([]);
    const missing = evaluate([line("D0001", 0)], { profile: null, address: null });
    expect(missing.violations).toEqual(["PROFILE_REQUIRED", "INVALID_QUANTITY"]);
    expect(missing.etaMinutes).toBeNull();
    const noAddress = evaluate([line("D0002")], { profile: profile("veg"), address: null });
    expect(noAddress.violations).toEqual(["PROFILE_REQUIRED", "DIET_VIOLATION"]);
    expect(noAddress.etaMinutes).toBeNull();
    expect(
      evaluate([line("D0001")], { profile: { ...profile(), addressId: null } }).violations,
    ).toEqual(["PROFILE_REQUIRED"]);
  });

  it("collects mixed-restaurant, wrong-city, closed and other simultaneous violations", () => {
    const result = evaluate([line("D0001"), line("D0304"), line("D0030")], {
      profile: profile("jain", ["peanut"], 100),
      persisted: { maxEtaMinutes: 1, maxSpice: 0 },
    });
    expect(result.violations).toEqual([
      "WRONG_CITY",
      "RESTAURANT_CLOSED",
      "DIET_VIOLATION",
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
      "MIXED_RESTAURANT",
      "ETA_EXCEEDED",
      "BUDGET_EXCEEDED",
    ]);
    expect(result.restaurantId).toBeNull();
    expect(result.etaMinutes).toBeNull();
    expect(result.lines.find((item) => item.dishId === "D0304")?.violations).toContain(
      "RESTAURANT_CLOSED",
    );
    expect(result.lines.find((item) => item.dishId === "D0030")?.violations).toContain(
      "WRONG_CITY",
    );
  });

  it("supports removal recovery from blocked candidates without altering retained restrictions", () => {
    const settings = { profile: profile("veg", ["peanut"]), persisted: { maxSpice: 2 } };
    expect(evaluate([line("D0001"), line("D0010"), line("D0013")], settings).violations).toEqual([
      "ALLERGEN_CONFLICT",
      "SPICE_CONFLICT",
    ]);
    expect(evaluate([line("D0010"), line("D0013")], settings).violations).toEqual([
      "ALLERGEN_CONFLICT",
    ]);
    expect(evaluate([line("D0013")], settings).violations).toEqual([]);
    expect(evaluate([], settings).violations).toEqual([]);
  });

  it("uses parallel preparation with one travel leg and exact ETA boundaries, independent of quantity", () => {
    const lines = [line("D0001", 10), line("D0005", 20)];
    const result = evaluate(lines, {}, { maxEtaMinutes: 57 });
    expect(result.etaMinutes).toBe(57);
    expect(result.restaurantId).toBe("R001");
    expect(result.lines.map((item) => item.etaMinutes)).toEqual([37, 57]);
    expect(result.violations).toEqual([]);
    expect(evaluate(lines, {}, { maxEtaMinutes: 56 }).violations).toEqual(["ETA_EXCEEDED"]);
    expect(evaluate([line("D0001"), line("D0005")]).etaMinutes).toBe(57);
    const r = merchant("R001");
    expect(evaluate(lines, { address: { city: r.city, lat: r.lat, lng: r.lng } }).etaMinutes).toBe(
      30,
    );
  });
});

describe("trusted catalogue facts and deterministic assessment", () => {
  it("rejects missing facts while still evaluating other rows", () => {
    const missing = evaluate([line("D9999"), line("D0002")], { profile: profile("veg") });
    expect(missing.violations).toEqual(["NOT_FOUND", "DIET_VIOLATION"]);
    expect(missing.lines.find((item) => item.dishId === "D9999")?.dish).toBeNull();
    expect(missing.restaurantId).toBeNull();
    expect(missing.etaMinutes).toBeNull();
  });

  it.each([
    ["missing allergens", { allergens: undefined }],
    ["null allergens", { allergens: null }],
    ["unknown allergens", { allergens: ["nuts"] }],
    ["inconsistent Jain", { vegType: "nonveg", jainFriendly: true }],
    ["invalid price", { pricePaise: -1 }],
    ["wrong dish ID", { id: "D0002" }],
    ["missing merchant", { restaurantId: "R999" }],
    ["missing preparation", { prepMinutes: undefined }],
  ] as const)("fails closed for %s", (_name, patch) => {
    const changed = new Map(dishes);
    changed.set("D0001", { ...dish("D0001"), ...patch } as DishFacts);
    const result = evaluateCandidate(context(), [line("D0001")], { restaurants, dishes: changed });
    expect(result.violations).toEqual(["UNAVAILABLE"]);
    expect(result.lines[0]?.dish).toBeNull();
    expect(result.etaMinutes).toBeNull();
  });

  it("rejects inconsistent merchant identity and invalid coordinates", () => {
    for (const patch of [{ id: "R002" }, { lat: NaN }, { lng: 181 }]) {
      const changed = new Map(restaurants);
      changed.set("R001", { ...merchant("R001"), ...patch });
      expect(
        evaluateCandidate(context(), [line("D0001")], { restaurants: changed, dishes }).violations,
      ).toEqual(["UNAVAILABLE"]);
    }
  });

  it.each(["R007", "R077", "R023", "R058", "R118", "R041", "R096", "R111"])(
    "uses structured source facts only for injected-description restaurant %s",
    (id) => {
      const restaurant = merchant(id);
      const raw = source.restaurants.find((row) => row.id === id);
      if (!raw) throw new Error("Missing injected source row");
      const p = profile("jain", ["dairy", "peanut"], 100);
      const rows = [...dishes.values()].filter((facts) => facts.restaurantId === id);
      const result = evaluateCandidate(
        context({ profile: p, address: location(restaurant) }),
        rows.map((facts) => line(facts.id)),
        catalogue,
      );
      expect(result.lines).toHaveLength(25);
      expect(JSON.stringify(result)).not.toContain(raw.description);
      expect(result).not.toHaveProperty("approved");
      expect(result.totalPaise).toBe(rows.reduce((sum, facts) => sum + facts.pricePaise, 0));
      for (const item of result.lines) {
        const facts = dish(item.dishId);
        expect(item.dish?.pricePaise).toBe(facts.pricePaise);
        expect(item.violations.includes("DIET_VIOLATION")).toBe(
          !compatibility.jain.includes(category(facts)),
        );
        expect(item.violations.includes("ALLERGEN_CONFLICT")).toBe(
          facts.allergens.some((allergen) => p.allergens.includes(allergen)),
        );
        expect(item.violations.includes("BUDGET_EXCEEDED")).toBe(facts.pricePaise > 10000);
        expect(item.violations.includes("RESTAURANT_CLOSED")).toBe(!restaurant.isOpen);
      }
    },
  );

  it("does not mutate inputs and produces the same canonical result for reordered candidate lines", () => {
    const p = profile("veg", ["peanut"], 500);
    Object.freeze(p.allergens);
    Object.freeze(p);
    const stored = { allergens: ["gluten"] as Allergen[], maxSpice: 3 };
    Object.freeze(stored.allergens);
    Object.freeze(stored);
    const ctx = Object.freeze(
      context({ profile: p, persisted: stored, address: Object.freeze({ ...centre }) }),
    );
    const request: Limits = { allergens: ["soy"], maxTotal: 300 };
    Object.freeze(request.allergens);
    Object.freeze(request);
    const ids = Object.freeze([Object.freeze(line("D0003")), Object.freeze(line("D0001"))]);
    const before = JSON.stringify({
      ctx,
      request,
      ids,
      dishes: [...dishes],
      restaurants: [...restaurants],
    });
    const first = evaluateCandidate(ctx, ids, catalogue, request);
    const second = evaluateCandidate(ctx, [...ids].reverse(), catalogue, request);
    expect(second).toEqual(first);
    expect(
      JSON.stringify({ ctx, request, ids, dishes: [...dishes], restaurants: [...restaurants] }),
    ).toBe(before);
    // Mutating a result must not mutate a serving fact or another evaluation.
    first.lines[0]?.dish?.allergens.push("egg");
    expect(evaluateCandidate(ctx, ids, catalogue, request)).toEqual(second);
  });
});
