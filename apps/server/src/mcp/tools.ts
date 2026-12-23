import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { Principal } from "../auth/principal.ts";
import { applyCartCommand, getCart } from "../commerce/cart.ts";
import type { CartCommand } from "../commerce/cart.ts";
import { getMenu, search } from "../commerce/search.ts";
import type { Pool } from "../db/pool.ts";
import { mcp } from "../http/contracts.ts";
import { HttpError, unavailable } from "../http/errors.ts";
import type { SettingsConfig } from "../http/settings.ts";
import { placeOrder } from "../orders/checkout.ts";
import { cancelOrder, getOrder } from "../orders/history.ts";
import { previewOrder } from "../orders/preview.ts";
import { admitGenieCall, finishGenieCall } from "./genie-ingress.ts";
import type { GenieIngress } from "./genie-ingress.ts";
import { deliverySummary, snakeCase } from "./projection.ts";

const { mcpInputs: input, mcpOutputs: output } = mcp;
type ToolName = keyof typeof input;
type FilterInput = z.output<typeof input.search_restaurants>;
type LimitsInput = NonNullable<z.output<typeof input.add_to_cart>["limits"]>;

function limits(args: LimitsInput) {
  return {
    diet: args.diet,
    allergens: args.allergens,
    maxTotal: args.max_total,
    maxEtaMinutes: args.max_eta_minutes,
    minSpice: args.min_spice,
    maxSpice: args.max_spice,
  };
}

function filter(args: FilterInput) {
  // An absent filter must stay absent for the unfiltered menu path.
  if (!Object.keys(args).length) return {};
  return {
    ...limits(args),
    city: args.city,
    restaurantName: args.restaurant_name,
    cuisine: args.cuisine,
    dishName: args.dish_name,
    veg: args.veg,
    minRating: args.min_rating,
    minDishRating: args.min_dish_rating,
    minPrice: args.min_price,
    maxPrice: args.max_price,
    quantity: args.quantity,
    openOnly: args.open_only,
  };
}

function metadata(args: {
  expected_version?: number | undefined;
  idempotency_key?: string | undefined;
  limits?: LimitsInput | undefined;
}) {
  return {
    expectedVersion: args.expected_version,
    idempotencyKey: args.idempotency_key,
    limits: args.limits && limits(args.limits),
  };
}

const approval =
  "Display the preview and obtain explicit user confirmation before placing. " +
  "Above ₹2,000, the first placement returns HIGH_VALUE_CONFIRMATION_REQUIRED. " +
  "Display the amount again, obtain separate explicit confirmation, then call with the same " +
  "confirmation ID and high_value_confirmed=true. Host assertions cannot establish human presence.";

export function registerTools(
  server: McpServer,
  db: Pool,
  principal: Principal,
  requestId: string,
  config: SettingsConfig,
  ingress?: GenieIngress,
) {
  async function mutate(command: CartCommand) {
    await applyCartCommand(db, principal, command);
    return getCart(db, principal);
  }

  function register<Args, Result>(
    name: ToolName,
    description: string,
    mode: "read" | "add" | "write" | "cancel",
    inputSchema: z.ZodType<Args>,
    outputSchema: z.ZodType<Result>,
    run: (args: Args) => Promise<unknown>,
  ) {
    server.registerTool<z.ZodType, z.ZodType<Args>>(
      name,
      {
        description,
        inputSchema,
        outputSchema,
        annotations: {
          readOnlyHint: mode === "read",
          destructiveHint: mode === "write" || mode === "cancel",
          idempotentHint: mode === "read" || mode === "cancel",
          openWorldHint: false,
        },
      },
      async (args: Args) => {
        let logical: Result;
        let admitted = false;
        let code: string | null = null;
        const started = performance.now();
        let isError = false;
        try {
          if (ingress) {
            await admitGenieCall(db, principal, ingress, name, args);
            admitted = true;
          }
          logical = outputSchema.parse({ ok: true, data: snakeCase(await run(args)) });
        } catch (error) {
          const failure = error instanceof HttpError ? error : unavailable();
          code = failure.code;
          isError = true;
          logical = outputSchema.parse({
            ok: false,
            error: {
              code: failure.code,
              message: failure.message,
              retryable: failure.retryable,
              request_id: requestId,
            },
          });
        }
        if (ingress && admitted)
          await finishGenieCall(
            db,
            principal,
            ingress,
            Math.min(35000, Math.floor(performance.now() - started)),
            code,
          );
        return {
          ...(isError ? { isError: true } : {}),
          structuredContent: logical,
          content: [{ type: "text" as const, text: JSON.stringify(logical) }],
        };
      },
    );
  }

  register(
    "search_restaurants",
    "Search restaurants and eligible dishes for the delivery city.",
    "read",
    input.search_restaurants,
    output.search_restaurants,
    (args) => search(db, principal, filter(args)),
  );
  register(
    "get_menu",
    "Inspect a restaurant menu. Without filters, blocked dishes are marked.",
    "read",
    input.get_menu,
    output.get_menu,
    ({ restaurant_id, ...args }) => getMenu(db, principal, restaurant_id, filter(args)),
  );
  register(
    "add_to_cart",
    "Add a dish to the cart. Quantity defaults to one.",
    "add",
    input.add_to_cart,
    output.add_to_cart,
    (args) =>
      mutate({ type: "add", dishId: args.dish_id, quantity: args.quantity, ...metadata(args) }),
  );
  register(
    "view_cart",
    "Read the current priced cart.",
    "read",
    input.view_cart,
    output.view_cart,
    () => getCart(db, principal),
  );
  register(
    "preview_order",
    `Create a new five-minute price and delivery preview. ${approval}`,
    "write",
    input.preview_order,
    output.preview_order,
    async ({ expected_version }) => {
      const preview = await previewOrder(db, principal, expected_version);
      return { ...preview, address: deliverySummary(preview.address) };
    },
  );
  register(
    "place_order",
    approval,
    "write",
    input.place_order,
    output.place_order,
    async ({ confirmation_id, high_value_confirmed }) => {
      const order = await placeOrder(
        db,
        principal,
        confirmation_id,
        high_value_confirmed,
        config.demoClock,
      );
      return { ...order, delivery: deliverySummary(order.delivery) };
    },
  );
  register(
    "track_order",
    "Read an order and its status timeline.",
    "read",
    input.track_order,
    output.track_order,
    async ({ order_id }) => {
      const order = await getOrder(db, principal, order_id);
      return { ...order, delivery: deliverySummary(order.delivery) };
    },
  );
  register(
    "cancel_order",
    "Cancel an eligible order before it reaches PREPARING.",
    "cancel",
    input.cancel_order,
    output.cancel_order,
    async ({ order_id }) => {
      const order = await cancelOrder(db, principal, order_id, config.clock);
      return { ...order, delivery: deliverySummary(order.delivery) };
    },
  );
  register(
    "update_cart_item",
    "Set a cart line to the supplied quantity.",
    "write",
    input.update_cart_item,
    output.update_cart_item,
    (args) =>
      mutate({ type: "set", dishId: args.dish_id, quantity: args.quantity, ...metadata(args) }),
  );
  register(
    "remove_cart_item",
    "Remove a cart line.",
    "write",
    input.remove_cart_item,
    output.remove_cart_item,
    (args) => mutate({ type: "remove", dishId: args.dish_id, ...metadata(args) }),
  );
  register(
    "swap_cart_item",
    "Replace a cart line, preserving quantity.",
    "write",
    input.swap_cart_item,
    output.swap_cart_item,
    (args) =>
      mutate({
        type: "swap",
        fromDishId: args.from_dish_id,
        toDishId: args.to_dish_id,
        ...metadata(args),
      }),
  );
  register(
    "set_cart_limits",
    "Tighten the current cart limits at the supplied version.",
    "write",
    input.set_cart_limits,
    output.set_cart_limits,
    (args) =>
      mutate({
        type: "tighten",
        expectedVersion: args.expected_version,
        limits: limits(args.limits),
      }),
  );
}
