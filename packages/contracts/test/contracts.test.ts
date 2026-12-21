import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import {
  Cart,
  ChatEvent,
  OrderEvent,
  Frame,
  TurnInput,
  Preview,
  Profile,
  StatusEvent,
  Action,
  Filter,
  http,
  Order,
  Conversation,
  ApiError,
} from "../src";
import {
  one,
  six,
  dosa,
  idli,
  rice,
  scenarios,
  validateScript,
  now,
  id,
  restaurant,
  address,
  placed,
  timeline,
  validateFrames,
} from "../src/fixtures";
for (const [name, script] of Object.entries(scenarios)) {
  it(`validates ${name}`, () => validateScript(script, now));
}
it("compares actual JSON records to reference scripts", () => {
  const load = (name: string): Record<string, unknown>[] =>
    JSON.parse(
      readFileSync(
        new URL(`../../../dataset/twiggy_genie_v1/${name}.json`, import.meta.url),
        "utf8",
      ),
    );
  const dishes = load("dishes");
  const r = load("restaurants").find((x) => x.id === restaurant.id);
  expect(r).toMatchObject({
    id: restaurant.id,
    city: restaurant.city,
    name: restaurant.name,
    rating: restaurant.rating,
    cuisine: restaurant.cuisine,
    is_open: restaurant.isOpen,
    open_hours: restaurant.openHours,
    price_band: restaurant.priceBand,
  });
  const radians = Math.PI / 180;
  const lat = Number(r?.lat) * radians;
  const user = address.lat * radians;
  const a =
    Math.sin((lat - user) / 2) ** 2 +
    Math.cos(lat) * Math.cos(user) * Math.sin(((Number(r?.lng) - address.lng) * radians) / 2) ** 2;
  const travel = Math.ceil(3 * 12742 * Math.asin(Math.sqrt(a)));
  for (const d of [dosa, idli, rice]) {
    expect(dishes.find((x) => x.id === d.id)).toMatchObject({
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.pricePaise / 100,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
    });
    expect(d.etaMinutes).toBe(d.prepMinutes + travel);
  }
});
it("rejects invalid sums and threshold bypass", () => {
  expect(Cart.safeParse({ ...one, totalPaise: 1 }).success).toBe(false);
  const p = {
    cart: six,
    address,
    confirmationId: id(21),
    expiresAt: new Date(now + 300000).toISOString(),
    requiresExtra: false,
  };
  expect(Preview.safeParse(p).success).toBe(false);
  expect(Preview.safeParse({ ...p, requiresExtra: true }).success).toBe(true);
  expect(Preview.safeParse({ ...p, cart: { ...one, budgetPaise: 30000 } }).success).toBe(false);
});
it("rejects privileged or stale input shapes", () => {
  const base = { requestId: id(1), text: "" };
  for (const t of [
    { ...base, text: "yes", userId: id(2) },
    { ...base, action: { kind: "first" } },
    { ...base, text: "hi", conversationId: id(1) },
    { ...base, conversationId: id(1), expectedVersion: 2, action: { kind: "extra" } },
  ])
    expect(TurnInput.safeParse(t).success).toBe(false);
  expect(Action.safeParse({ kind: "first", confirmationId: id(2) }).success).toBe(false);
  expect(
    Action.safeParse({ kind: "remove", dishId: "D0001", cartVersion: 0, price: 1 }).success,
  ).toBe(false);
  expect(
    Profile.safeParse({
      diet: "veg",
      allergens: ["peanut", "peanut"],
      budget: 100,
      addressId: null,
      version: 0,
    }).success,
  ).toBe(false);
  expect(Filter.safeParse({ maxPrice: 1.001 }).success).toBe(false);
  expect(Filter.safeParse({ minSpice: 0, quantity: 50 }).success).toBe(true);
  expect(http.resetCart[1].safeParse({ expectedVersion: -1 }).success).toBe(false);
  expect(ApiError.safeParse({ error: { code: "bad" } }).success).toBe(false);
});
it("rejects malformed SSE, skipped lifecycle steps and stale transcripts", () => {
  expect(StatusEvent.safeParse({ seq: 0, status: "DONE" }).success).toBe(false);
  expect(
    Order.safeParse({
      ...placed,
      status: "DELIVERED",
      events: [placed.events[0], { ...timeline.at(-1), seq: 2 }],
    }).success,
  ).toBe(false);
  expect(
    Frame.safeParse({
      type: "delta",
      seq: 1,
      turnId: id(1),
      payload: { text: "hello", reasoning: "private" },
    }).success,
  ).toBe(false);
  expect(
    Conversation.safeParse({
      conversationId: id(3),
      version: 1,
      state: "Review",
      prompt: null,
      turns: [],
    }).success,
  ).toBe(false);
});
it("fails closed on missing frames, mismatched references and skipped extra stage", () => {
  const [add, first, extra] = structuredClone(scenarios.M06);
  if (!add?.reply || !first || !extra) throw Error("incomplete");
  expect(() => validateFrames(add.args[0], add.reply?.slice(1) ?? [])).toThrow();
  expect(() => validateScript([add, extra], now)).toThrow();
  expect(() => validateScript([add, first, extra], now + 300000)).toThrow();
  first.args[0].replyTo = id(999);
  expect(() => validateScript([add, first], now)).toThrow();
});
it("checks decoded event names and order sequence IDs", () => {
  const data = { type: "delta", turnId: id(1), seq: 2, payload: { text: "Hi" } };
  expect(ChatEvent.safeParse({ event: "delta", data }).success).toBe(true);
  expect(ChatEvent.safeParse({ event: "order", data }).success).toBe(false);
  expect(OrderEvent.safeParse({ event: "status", id: "1", data: timeline[0] }).success).toBe(true);
  expect(OrderEvent.safeParse({ event: "status", id: "2", data: timeline[0] }).success).toBe(false);
});
it("requires the extra stage only above ₹2000", () => {
  const exact = {
    ...one,
    items: [{ dish: { ...dosa, pricePaise: 40000 }, quantity: 5, linePaise: 200000 }],
    totalPaise: 200000,
    budgetPaise: 200000,
  };
  const p = {
    cart: exact,
    address,
    confirmationId: id(21),
    expiresAt: new Date(now + 300000).toISOString(),
    requiresExtra: false,
  };
  expect(Preview.safeParse(p).success).toBe(true);
  expect(Preview.safeParse({ ...p, requiresExtra: true }).success).toBe(false);
});
it("rejects stage substitution even with a fresh version and matching reference", () => {
  const [add, , extra] = structuredClone(scenarios.M06);
  if (!add || !extra?.reply) throw Error("incomplete");
  extra.args[0].expectedVersion = 1;
  extra.args[0].replyTo = id(31);
  for (const f of extra.reply) {
    if (f.type === "started") f.payload.version = 1;
    if (f.type === "done") f.payload.version = 2;
  }
  expect(() => validateScript([add, extra], now)).toThrow("incorrect approval stage");
});
