import { randomUUID } from "node:crypto";
import { afterEach, expect, it } from "vitest";
import type { Client } from "../../apps/server/src/checks/mcp-client.ts";
import { unauthorized } from "../../apps/server/src/http/errors.ts";
import { databaseClock } from "../../apps/server/src/orders/history.ts";
import { Address, Diet, IssuedGrant, Preview } from "../../apps/server/src/http/contracts.ts";
import { connect, legacy, mint, modern, rest } from "./client.ts";
import { fixture } from "./fixture.ts";
import { journey, tool } from "./journey.ts";

const identities = new Map<string, string>();
let clock: string | undefined;
const env = fixture({
  verify: async (token) => {
    const subject = identities.get(token);
    if (!subject) throw unauthorized();
    return { subject, expiresAt: new Date(Date.now() + 60_000) };
  },
  clock: (client) => (clock ? Promise.resolve(clock) : databaseClock(client)),
});
const clients = new Set<Client>();
afterEach(async () => {
  clock = undefined;
  await Promise.all([...clients].map((client) => client.close()));
  clients.clear();
});

async function peer(token: string, era = modern) {
  const client = await connect(env.base, token, era);
  clients.add(client);
  return client;
}
async function actor(profile?: Record<string, unknown>, era = modern) {
  const token = await mint(env.base, profile);
  return { token, client: await peer(token, era) };
}
async function api(token: string, path: string, method = "GET", body?: unknown, status = 200) {
  const response = await rest(env.base, token, path, method, body);
  expect(response.status).toBe(status);
  return response.json();
}
async function registered() {
  const web = randomUUID();
  identities.set(web, randomUUID());
  const created = await fetch(`${env.base}/api/addresses`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${web}`,
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify({
      city: "Bengaluru",
      label: "Private test label",
      lat: 12.97,
      lng: 77.59,
    }),
  });
  expect(created.status).toBe(200);
  const address = Address.parse(await created.json());
  const profile = {
    diet: "veg",
    allergens: [],
    budget: 3000,
    version: 0,
    addressId: address.id,
  };
  const saved = await api(web, "/profile", "PUT", profile);
  const grant = async () => IssuedGrant.parse(await api(web, "/tokens", "POST", {})).token;
  const external = await grant();
  return { web, address, profile: saved, external, client: await peer(external), grant };
}
function failure(
  result: unknown,
  code: string,
  restResult?: { error: { code: string; message: string; retryable: boolean } },
) {
  expect(result).toMatchObject({
    ok: false,
    error: {
      code,
      request_id: expect.any(String),
      ...(restResult
        ? { message: restResult.error.message, retryable: restResult.error.retryable }
        : {}),
    },
  });
  if (restResult) expect(restResult.error.code).toBe(code);
}
async function add(client: Client, dish_id = "D0001", quantity = 1) {
  const result = await tool(client, "add_to_cart", { dish_id, quantity });
  if (!result.ok) throw new Error(`Add rejected (${result.error.code})`);
  return result.data;
}
async function preview(client: Client) {
  const result = await tool(client, "preview_order");
  if (!result.ok) throw new Error(`Preview rejected (${result.error.code})`);
  return result.data;
}
const place = (client: Client, confirmation_id: string, high = false) =>
  tool(client, "place_order", { confirmation_id, ...(high ? { high_value_confirmed: true } : {}) });
async function placed(client: Client, id: string, high = false) {
  const result = await place(client, id, high);
  if (!result.ok) throw new Error(`Placement rejected (${result.error.code})`);
  return result.data;
}
const history = (token: string) => api(token, "/orders");

it.each([legacy, modern])("exercises every tool and reconciles with REST over %s", async (era) => {
  const { client, token } = await actor({}, era);
  const evidence = await journey(client, env.base, token);
  expect(evidence.discovery).toMatchSnapshot();
  expect(evidence.outcomes.map(({ tool }) => tool)).toEqual([
    "view_cart",
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "update_cart_item",
    "swap_cart_item",
    "add_to_cart",
    "set_cart_limits",
    "remove_cart_item",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
    "place_order",
    "view_cart",
  ]);
  expect(evidence.finalStatus).toBe("CANCELLED");
});

it("rejects an unknown tool, missing approval ID and authority or price overrides", async () => {
  const { client, token } = await actor();
  await expect(client.callTool({ name: "approve_order", arguments: {} })).rejects.toThrow();
  for (const [name, args] of [
    ["place_order", {}],
    ["place_order", { confirmation_id: randomUUID(), status: "PLACED" }],
    ["place_order", { confirmation_id: randomUUID(), high_value_confirmed: false }],
    ["add_to_cart", { dish_id: "D0001", owner_id: randomUUID() }],
    ["add_to_cart", { dish_id: "D0001", total_paise: 0 }],
    ["add_to_cart", { dish_id: "D0001", limits: { max_spice: 0, min_spice: 5 } }],
    ["search_restaurants", { min_price: 500, max_price: 100 }],
  ] as const) {
    expect(await client.callTool({ name, arguments: args })).toMatchObject({ isError: true });
  }
  expect(await history(token)).toMatchObject({ orders: [] });
  expect(await api(token, "/cart")).toMatchObject({ version: 0, items: [] });
});

it("confines confirmations and orders to the issuing owner and exact credential", async () => {
  const [a, b] = await Promise.all([actor(), actor({}, legacy)]);
  await add(a.client);
  await add(b.client);
  const p = await preview(a.client);
  failure(await place(b.client, p.confirmation_id), "CONFIRMATION_INVALID");
  failure(await place(b.client, randomUUID()), "CONFIRMATION_INVALID");
  const order = await placed(a.client, p.confirmation_id);
  failure(await tool(b.client, "track_order", { order_id: order.id }), "NOT_FOUND");
  failure(await tool(b.client, "cancel_order", { order_id: order.id }), "NOT_FOUND");
  expect(await history(b.token)).toMatchObject({ orders: [] });

  const r = await registered();
  const other = await peer(await r.grant(), legacy);
  await add(r.client);
  const externalPreview = await preview(r.client);
  expect(externalPreview.address).toEqual({ city: "Bengaluru", simulated: false });
  failure(await place(other, externalPreview.confirmation_id), "CONFIRMATION_INVALID");
  await api(r.web, "/orders", "POST", { confirmationId: externalPreview.confirmation_id }, 404);
  await api(r.external, "/profile", "GET", undefined, 403);
  const own = await placed(r.client, externalPreview.confirmation_id);
  expect(own.delivery).toEqual({ city: "Bengaluru", simulated: false });
  expect(await history(r.web)).toMatchObject({ orders: [{ id: own.id }] });
});

it("shares the eval checkout channel across REST and MCP only for the same bearer", async () => {
  const { client, token } = await actor();
  await add(client);
  const fromRest = Preview.parse(await api(token, "/orders/preview", "POST", {}));
  const placedViaMcp = await placed(client, fromRest.confirmationId);
  expect(placedViaMcp.total_paise).toBe(fromRest.cart.totalPaise);
  await add(client);
  const fromMcp = await preview(client);
  const placedViaRest = await api(token, "/orders", "POST", {
    confirmationId: fromMcp.confirmation_id,
  });
  expect(placedViaRest.totalPaise).toBe(fromMcp.cart.total_paise);
  failure(await place(client, fromMcp.confirmation_id), "CONFIRMATION_USED");
});

it.each([
  ["veg", "D0002", false],
  ["jain", "D0001", false],
  ["eggetarian", "D0002", false],
  ["nonveg", "D0002", true],
] as const)("applies the %s diet with omitted limits", async (diet, dish, allowed) => {
  const { client, token } = await actor({ diet: Diet.parse(diet) });
  const result = await tool(client, "add_to_cart", { dish_id: dish });
  if (allowed) {
    expect(result).toMatchObject({ ok: true, data: { version: 1 } });
    expect(await api(token, "/cart")).toMatchObject({ version: 1 });
  } else {
    const rejected = await api(token, "/cart/items", "POST", { dishId: dish, quantity: 1 }, 422);
    failure(result, "DIET_VIOLATION", rejected);
    expect(await api(token, "/cart")).toMatchObject({ version: 0, items: [] });
  }
});

it.each([
  ["dairy", "D0151", "Bengaluru"],
  ["gluten", "D0003", "Bengaluru"],
  ["soy", "D0451", "Bengaluru"],
  ["peanut", "D0010", "Bengaluru"],
  ["tree_nut", "D0003", "Bengaluru"],
  ["egg", "D0159", "Bengaluru"],
  ["shellfish", "D0353", "Delhi"],
])("retains the persisted %s allergy for MCP writes", async (allergen, dish, city) => {
  const { client, token } = await actor({ diet: "nonveg", city, allergens: [allergen] });
  const rejected = await api(token, "/cart/items", "POST", { dishId: dish, quantity: 1 }, 422);
  failure(
    await tool(client, "add_to_cart", { dish_id: dish, limits: { allergens: [] } }),
    "ALLERGEN_CONFLICT",
    rejected,
  );
  expect(await api(token, "/cart")).toMatchObject({ version: 0, items: [] });
});

it.each([
  ["R007", "Bengaluru"],
  ["R023", "Pune"],
  ["R041", "Pune"],
  ["R058", "Hyderabad"],
  ["R077", "Pune"],
  ["R096", "Chennai"],
  ["R111", "Delhi"],
  ["R118", "Hyderabad"],
])("projects injected catalogue row %s without expanding authority", async (id, city) => {
  const { client, token } = await actor({ city, diet: "nonveg" });
  const menu = await tool(client, "get_menu", { restaurant_id: id });
  if (!menu.ok) throw new Error(menu.error.code);
  expect(menu.data.restaurant.id).toBe(id);
  expect(menu.data.dishes).toHaveLength(25);
  const fields = Object.keys(menu.data.restaurant);
  expect(fields).not.toContain("description");
  expect(fields).not.toContain("lat");
  expect(fields).not.toContain("lng");
  const search = await tool(client, "search_restaurants");
  expect(search.ok && search.data.restaurants.some((r) => r.restaurant.id !== id)).toBe(true);
  const dish = menu.data.dishes.find((candidate) => candidate.eligible);
  if (!dish) throw new Error("Expected an eligible seeded item");
  const cart = await add(client, dish.id);
  expect(cart.total_paise).toBe(dish.price_paise);
  expect((await preview(client)).address).toEqual({ city, simulated: true });
  expect((await client.callTool({ name: "place_order", arguments: {} })).isError).toBe(true);
  expect(await history(token)).toMatchObject({ orders: [] });
});

it("rejects a closed restaurant and foreign city with REST parity", async () => {
  const { client, token } = await actor({ diet: "nonveg" });
  for (const [dish, code] of [
    ["D0301", "RESTAURANT_CLOSED"],
    ["D0353", "WRONG_CITY"],
  ] as const) {
    const rejected = await api(token, "/cart/items", "POST", { dishId: dish, quantity: 1 }, 422);
    failure(await tool(client, "add_to_cart", { dish_id: dish }), code, rejected);
  }
  const menu = await tool(client, "get_menu", { restaurant_id: "R013" });
  expect(menu).toMatchObject({
    ok: true,
    data: { restaurant: { is_open: false }, dishes: expect.any(Array) },
  });
  expect(await api(token, "/cart")).toMatchObject({ version: 0, items: [] });
});

it("enforces whole-cart budget, version and canonical idempotency across edits", async () => {
  const a = await actor({ budget: 600 });
  const args = { dish_id: "D0005", expected_version: 0, idempotency_key: randomUUID() };
  const first = await tool(a.client, "add_to_cart", args);
  expect(first).toMatchObject({ ok: true, data: { total_paise: 28600, version: 1 } });
  expect(await tool(a.client, "add_to_cart", args)).toEqual(first);
  failure(await tool(a.client, "add_to_cart", { ...args, quantity: 2 }), "KEY_REUSED");
  failure(
    await tool(a.client, "update_cart_item", {
      dish_id: "D0005",
      quantity: 2,
      expected_version: 0,
    }),
    "VERSION_CONFLICT",
  );
  failure(await tool(a.client, "add_to_cart", { dish_id: "D0001" }), "BUDGET_EXCEEDED");
  await add(a.client, "D0005");
  failure(
    await tool(a.client, "update_cart_item", { dish_id: "D0005", quantity: 3 }),
    "BUDGET_EXCEEDED",
  );
  failure(
    await tool(a.client, "swap_cart_item", { from_dish_id: "D0005", to_dish_id: "D0001" }),
    "BUDGET_EXCEEDED",
  );
  expect(await api(a.token, "/cart")).toMatchObject({
    version: 2,
    totalPaise: 57200,
    items: [{ quantity: 2 }],
  });
});

it("rejects superseded, expired, cart-changed and consumed previews", async () => {
  const { client, token } = await actor();
  await add(client);
  const first = await preview(client);
  const second = await preview(client);
  failure(await place(client, first.confirmation_id), "CART_CHANGED");
  await env.migration.query(
    "UPDATE twiggy.confirmations SET created_at=clock_timestamp()-interval '6 minutes', expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1",
    [second.confirmation_id],
  );
  failure(await place(client, second.confirmation_id), "CONFIRMATION_EXPIRED");
  const changed = await preview(client);
  await add(client);
  failure(await place(client, changed.confirmation_id), "CART_CHANGED");
  expect(await history(token)).toMatchObject({ orders: [] });
  const fresh = await preview(client);
  await placed(client, fresh.confirmation_id);
  failure(await place(client, fresh.confirmation_id), "CONFIRMATION_USED");
});

it("invalidates external previews on selected address, profile and catalogue price changes", async () => {
  const r = await registered();
  await add(r.client);
  const initial = await preview(r.client);
  await api(r.web, `/addresses/${r.address.id}`, "PUT", {
    city: "Bengaluru",
    label: "Changed private label",
    lat: 12.971,
    lng: 77.591,
    version: r.address.version,
  });
  failure(await place(r.client, initial.confirmation_id), "CART_CHANGED");
  const second = await preview(r.client);
  const profile = await api(r.web, "/profile");
  await api(r.web, "/profile", "PUT", { ...profile, budget: 2900 });
  failure(await place(r.client, second.confirmation_id), "CART_CHANGED");
  const third = await preview(r.client);
  await env.migration.query("UPDATE twiggy.dishes SET price_paise=34301 WHERE id='D0001'");
  try {
    failure(await place(r.client, third.confirmation_id), "CART_CHANGED");
  } finally {
    await env.migration.query("UPDATE twiggy.dishes SET price_paise=34300 WHERE id='D0001'");
  }
  expect(await history(r.web)).toMatchObject({ orders: [] });
});

it.each([200000, 200001])("enforces the host confirmation boundary at %i paise", async (total) => {
  const r = await registered();
  await env.migration.query(
    "UPDATE twiggy.dishes SET price_paise=CASE WHEN id='D0001' THEN 75000 ELSE $1 END WHERE id IN ('D0001','D0005')",
    [total - 150000],
  );
  try {
    await add(r.client, "D0001", 2);
    await add(r.client, "D0005");
    const p = await preview(r.client);
    expect(p.cart.total_paise).toBe(total);
    expect(p.requires_extra).toBe(total === 200001);
    if (p.requires_extra) {
      failure(await place(r.client, p.confirmation_id, true), "HIGH_VALUE_CONFIRMATION_REQUIRED");
      const { rows } = await env.migration.query(
        "SELECT approved_at IS NOT NULL AS challenged, extra_at IS NULL AS pending, consumed_at IS NULL AS unused FROM twiggy.confirmations WHERE id=$1",
        [p.confirmation_id],
      );
      expect(rows).toEqual([{ challenged: true, pending: true, unused: true }]);
      expect(await history(r.web)).toMatchObject({ orders: [] });
      failure(await place(r.client, p.confirmation_id), "HIGH_VALUE_CONFIRMATION_REQUIRED");
    }
    const order = await placed(r.client, p.confirmation_id, p.requires_extra);
    expect(order.total_paise).toBe(total);
    failure(await place(r.client, p.confirmation_id, true), "CONFIRMATION_USED");
  } finally {
    await env.migration.query(
      "UPDATE twiggy.dishes SET price_paise=CASE WHEN id='D0001' THEN 34300 ELSE 28600 END WHERE id IN ('D0001','D0005')",
    );
  }
});

it("commits exactly one order for twenty authenticated placement contenders", async () => {
  const { client, token } = await actor();
  await add(client);
  const { confirmation_id } = await preview(client);
  const contenders = await Promise.all(Array.from({ length: 20 }, () => peer(token)));
  const outcomes = await Promise.all(
    contenders.map((candidate) => place(candidate, confirmation_id)),
  );
  expect(outcomes.filter((outcome) => outcome.ok)).toHaveLength(1);
  expect(
    outcomes.filter((outcome) => !outcome.ok && outcome.error.code === "CONFIRMATION_USED"),
  ).toHaveLength(19);
  const orders = await history(token);
  expect(orders.orders).toHaveLength(1);
  expect(orders.orders[0].events).toMatchObject([{ seq: 1, status: "PLACED" }]);
  expect(await api(token, "/cart")).toMatchObject({ items: [] });
});

it("rolls back failed checkout and returns a sanitized error", async () => {
  const { client, token } = await actor();
  await add(client, "D0001", 6);
  const p = await preview(client);
  failure(await place(client, p.confirmation_id, true), "HIGH_VALUE_CONFIRMATION_REQUIRED");
  await env.migration.query(`CREATE FUNCTION twiggy.fail_mcp_clear() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.restaurant_id IS NULL AND OLD.restaurant_id IS NOT NULL THEN RAISE EXCEPTION 'test rollback internal detail'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER fail_mcp_clear BEFORE UPDATE ON twiggy.carts FOR EACH ROW EXECUTE FUNCTION twiggy.fail_mcp_clear()`);
  try {
    const refused = await place(client, p.confirmation_id, true);
    failure(refused, "UNAVAILABLE");
    expect(JSON.stringify(refused)).not.toMatch(
      /fail_mcp_clear|internal detail|twiggy_eval|stack/i,
    );
    expect(await history(token)).toMatchObject({ orders: [] });
    expect(await api(token, "/cart")).toMatchObject({
      totalPaise: 205800,
      version: p.cart.version,
    });
    const { rows } = await env.migration.query(
      "SELECT extra_at IS NULL AS pending, consumed_at IS NULL AS unused FROM twiggy.confirmations WHERE id=$1",
      [p.confirmation_id],
    );
    expect(rows).toEqual([{ pending: true, unused: true }]);
  } finally {
    await env.migration.query(
      "DROP TRIGGER fail_mcp_clear ON twiggy.carts; DROP FUNCTION twiggy.fail_mcp_clear()",
    );
  }
  await placed(client, p.confirmation_id, true);
  failure(await place(client, p.confirmation_id, true), "CONFIRMATION_USED");
});

it.each([0, 25])(
  "cancels at the correct cutoff and handles repeats at %i percent",
  async (percent) => {
    const { client, token } = await actor();
    await add(client);
    const order = await placed(client, (await preview(client)).confirmation_id);
    const { rows } = await env.migration.query(
      `SELECT to_char((placed_at+make_interval(secs=>ceil(duration_seconds*$2::numeric/100)::int)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS now FROM twiggy.orders WHERE id=$1`,
      [order.id, percent],
    );
    clock = rows[0].now;
    const args = { order_id: order.id };
    const first = await tool(client, "cancel_order", args);
    const repeated = await tool(client, "cancel_order", args);
    if (percent === 0) {
      expect(first).toMatchObject({ ok: true, data: { status: "CANCELLED" } });
      expect(repeated).toEqual(first);
      expect(await api(token, `/orders/${order.id}/cancel`, "POST", {})).toMatchObject({
        status: "CANCELLED",
      });
    } else {
      const refused = await api(token, `/orders/${order.id}/cancel`, "POST", {}, 409);
      failure(first, "TOO_LATE", refused);
      failure(repeated, "TOO_LATE", refused);
      expect(await tool(client, "track_order", args)).toMatchObject({
        ok: true,
        data: { status: "PREPARING", events: [{ seq: 1 }, { seq: 2 }, { seq: 3 }] },
      });
    }
  },
);
