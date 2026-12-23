import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Client } from "../../apps/server/src/checks/mcp-client.ts";
import { Cart, Menu, Order, OrderPage, Search, mcp } from "../../apps/server/src/http/contracts.ts";
import { deliverySummary, snakeCase } from "../../apps/server/src/mcp/projection.ts";
import { logical, rest } from "./client.ts";
import type { ToolName } from "./client.ts";

export async function tool<Name extends ToolName>(
  client: Client,
  name: Name,
  args: Record<string, unknown> = {},
) {
  return logical(name, await client.callTool({ name, arguments: args }, { timeout: 5000 }));
}

export async function discover(client: Client) {
  const { tools, nextCursor } = await client.listTools({}, { timeout: 5000 });
  assert(!nextCursor);
  const definitions = tools.sort((a, b) => a.name.localeCompare(b.name));
  assert.deepEqual(
    definitions.map((t) => t.name),
    Object.keys(mcp.mcpInputs).sort(),
  );
  for (const definition of definitions) assert(definition.inputSchema && definition.outputSchema);
  return definitions;
}

export async function journey(client: Client, apiBase: string, token: string) {
  const definitions = await discover(client);
  const outcomes: { tool: ToolName; outcome: string }[] = [];

  async function call<Name extends ToolName>(name: Name, args?: Record<string, unknown>) {
    const result = await tool(client, name, args);
    outcomes.push({ tool: name, outcome: result.ok ? "ok" : result.error.code });
    return result;
  }

  async function get(path: string) {
    const response = await rest(apiBase, token, path);
    assert.equal(response.status, 200, "REST reconciliation failed");
    return response.json();
  }

  const before = await call("view_cart");
  assert(before.ok && before.data.items.length === 0, "Smoke requires a clean evaluation cart");
  const oldOrders = OrderPage.parse(await get("/orders"));
  const found = await call("search_restaurants", { veg: true });
  assert(found.ok && found.data.restaurants.length > 0, "No eligible restaurant found");
  assert.deepEqual(found.data, snakeCase(Search.parse(await get("/restaurants?veg=true"))));
  const budget = before.data.budget_paise ?? Infinity;
  const merchant = found.data.restaurants.find(
    ({ matches: [first, second, spare] }) =>
      first &&
      second &&
      spare &&
      Math.max(2 * first.price_paise, 2 * second.price_paise + spare.price_paise) <= budget,
  );
  assert(merchant, "No restaurant with three eligible matches");
  const menu = await call("get_menu", { restaurant_id: merchant.restaurant.id });
  assert(menu.ok, "Menu failed");
  assert.deepEqual(
    menu.data,
    snakeCase(Menu.parse(await get(`/restaurants/${merchant.restaurant.id}/menu`))),
  );
  const [first, second, spare] = merchant.matches;
  assert(first?.eligible && second?.eligible && spare?.eligible, "Expected eligible menu choices");
  const added = await call("add_to_cart", {
    dish_id: first.id,
    expected_version: before.data.version,
  });
  assert(added.ok && added.data.total_paise === first.price_paise, "Add failed");
  const current = await call("view_cart");
  assert(current.ok && current.data.version === added.data.version, "Unexpected cart version");
  assert.deepEqual(current.data, snakeCase(Cart.parse(await get("/cart"))));
  const updated = await call("update_cart_item", {
    dish_id: first.id,
    quantity: 2,
    expected_version: current.data.version,
  });
  assert(updated.ok && updated.data.total_paise === first.price_paise * 2, "Update failed");
  const swapped = await call("swap_cart_item", {
    from_dish_id: first.id,
    to_dish_id: second.id,
    expected_version: updated.data.version,
  });
  assert(swapped.ok && swapped.data.total_paise === second.price_paise * 2, "Swap failed");
  const withSpare = await call("add_to_cart", {
    dish_id: spare.id,
    expected_version: swapped.data.version,
  });
  assert(withSpare.ok, "Second line failed");
  const tightened = await call("set_cart_limits", {
    expected_version: withSpare.data.version,
    limits: { max_total: withSpare.data.total_paise / 100 },
  });
  assert(
    tightened.ok && tightened.data.budget_paise === withSpare.data.total_paise,
    "Limit update failed",
  );
  const removed = await call("remove_cart_item", {
    dish_id: spare.id,
    expected_version: tightened.data.version,
  });
  assert(removed.ok && removed.data.items.length === 1, "Remove failed");
  assert.deepEqual(removed.data, snakeCase(Cart.parse(await get("/cart"))));
  const preview = await call("preview_order", { expected_version: removed.data.version });
  assert(
    preview.ok && preview.data.cart.total_paise === removed.data.total_paise,
    "Preview failed",
  );
  assert.deepEqual(preview.data.address, { city: merchant.restaurant.city, simulated: true });
  const placement = { confirmation_id: preview.data.confirmation_id };
  // This automated smoke asserts consent only for its simulated evaluation actor.
  let placed = await call("place_order", placement);
  if (preview.data.requires_extra) {
    assert(!placed.ok && placed.error.code === "HIGH_VALUE_CONFIRMATION_REQUIRED");
    placed = await call("place_order", { ...placement, high_value_confirmed: true });
  }
  assert(placed.ok && placed.data.status === "PLACED", "Placement failed");
  const orderId = placed.data.id;
  const tracked = await call("track_order", { order_id: orderId });
  assert(
    tracked.ok &&
      tracked.data.id === orderId &&
      tracked.data.total_paise === preview.data.cart.total_paise,
  );
  const cancelled = await call("cancel_order", { order_id: orderId });
  assert(cancelled.ok && cancelled.data.status === "CANCELLED", "Cancellation failed");
  const replay = await call("place_order", placement);
  assert(!replay.ok && replay.error.code === "CONFIRMATION_USED", "Placement replay was accepted");
  const after = await call("view_cart");
  assert(after.ok && after.data.items.length === 0, "Cart was not cleared");
  assert.deepEqual(after.data, snakeCase(Cart.parse(await get("/cart"))));
  const order = Order.parse(await get(`/orders/${orderId}`));
  assert.deepEqual(
    cancelled.data,
    snakeCase({ ...order, delivery: deliverySummary(order.delivery) }),
  );
  const oldIds = new Set(oldOrders.orders.map(({ id }) => id));
  const newOrders = OrderPage.parse(await get("/orders")).orders.filter(
    ({ id }) => !oldIds.has(id),
  );
  assert.equal(newOrders.length, 1, "Unexpected number of new orders");
  assert.equal(newOrders[0]?.id, orderId);
  return {
    protocol: client.getNegotiatedProtocolVersion(),
    definitions,
    discovery: definitions.map(({ name, description, inputSchema, outputSchema, annotations }) => ({
      name,
      required: inputSchema.required ?? [],
      annotations,
      schemaSha256: createHash("sha256")
        .update(JSON.stringify({ description, inputSchema, outputSchema }))
        .digest("hex"),
    })),
    outcomes,
    finalStatus: order.status,
    newOrders: newOrders.length,
  };
}
