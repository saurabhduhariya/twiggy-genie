import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { ChatActor } from "./actor.ts";
import type { Pool } from "../db/pool.ts";
import { chat, Id } from "../http/contracts.ts";
import type { Cart, Limits, Order, Restaurant } from "../http/contracts.ts";
import { HttpError } from "../http/errors.ts";
import { approvalController, isAffirmative } from "./approval.ts";
import { createMcpClient, ToolRejected, ToolThrottled } from "./client.ts";
import type { ToolData, ToolName } from "./client.ts";
import { createCredentialVault } from "./credentials.ts";
import { normalize, validateIntent } from "./intent.ts";
import { cartView, dishView, presentation, restaurantView } from "./presentation.ts";
import { parsePlan, providerUnavailable } from "./provider.ts";
import type { Provider } from "./provider.ts";
import { createTurnStore, publicTurnError, sanitized } from "./store.ts";
import type { Context, Prompt, State, Turn } from "./store.ts";

type Frame = ReturnType<typeof chat.Frame.parse>;
type Event = Frame extends infer F
  ? F extends Frame
    ? Pick<F, "type" | "payload">
    : never
  : never;
type Candidate = ReturnType<typeof chat.Candidate.parse>;
type Decision = {
  state: State;
  prompt?: Prompt;
  orderId?: string | undefined;
  recommendationLimits?: Limits;
  pendingQuantity?: number | undefined;
};
const readTools = new Set<ToolName>(["view_cart", "search_restaurants", "get_menu", "track_order"]);
const changed = () => new HttpError(409, "CART_CHANGED", "Cart or checkout facts changed");
const invalidApproval = () =>
  new HttpError(409, "APPROVAL_STAGE_INVALID", "No matching approval is active");

function mentions(name: string, fragment: string) {
  return ` ${normalize(name)} `.includes(` ${normalize(fragment)} `);
}

export function createGenie(pool: Pool, endpoint: string, provider: Provider) {
  const vault = createCredentialVault(pool);
  const store = createTurnStore(pool, vault, provider.turnLeaseMs);
  const mcp = createMcpClient(endpoint);
  const approve = approvalController(pool);
  const present = presentation(pool);

  async function run(
    actor: ChatActor,
    turn: Turn,
    disconnected: AbortSignal,
    emit: (event: Event) => Promise<void>,
  ) {
    let calls = 0;
    let models = 0;
    let usedRetry = false;
    let assistantText = "";
    let orderId = turn.context.orderId;
    let unknown = false;
    let decision: Decision = { state: orderId ? "Tracking" : "Ready", orderId };
    const wall = AbortSignal.timeout(Math.max(0, turn.deadline - Date.now() - 1200));
    const readSignal = AbortSignal.any([wall, disconnected]);
    let error: ReturnType<typeof publicTurnError> | null = null;
    let credentialId: string | undefined;

    const say = async (text: string) => {
      assistantText += text;
      await emit({ type: "delta", payload: { text } });
    };
    const question = (text: string): Decision => ({
      state: "Clarify",
      prompt: { kind: "clarify", ref: randomUUID(), text },
    });

    try {
      readSignal.throwIfAborted();
      const credential = await vault.bind(actor, turn.conversationId, turn.id);
      credentialId = credential.id;
      async function attemptTool<K extends ToolName>(name: K, args: unknown) {
        readSignal.throwIfAborted();
        if (++calls > 8)
          throw new HttpError(409, "TOOL_BUDGET_EXCEEDED", "The turn reached its tool limit");
        await store.assertActive(actor, turn, credential.id);
        readSignal.throwIfAborted();
        const callId = randomUUID();
        let failure: unknown;
        let data: ToolData<K> | undefined;
        const read = readTools.has(name);
        try {
          data = await mcp(
            name,
            args,
            {
              credential,
              callId,
              turnId: turn.id,
              seq: calls,
            },
            read ? readSignal : wall,
          );
        } catch (cause) {
          failure = cause;
          if (
            !read &&
            !(cause instanceof ToolThrottled) &&
            (!(cause instanceof ToolRejected) || cause.code === "UNAVAILABLE")
          )
            unknown = true;
        }
        const trace = await store.trace(actor, turn, callId);
        if (trace) {
          await emit({ type: "tool_started", payload: { callId, tool: name } });
          const code = trace.elapsed_ms === null ? "TOOL_UNAVAILABLE" : trace.code;
          await emit({
            type: "tool_finished",
            payload: {
              callId,
              tool: name,
              elapsedMs: trace.elapsed_ms ?? 0,
              ok: code === null,
              code,
              summary: code ? "Tool did not complete successfully" : "Tool completed",
            },
          });
        }
        if (failure) throw failure;
        if (!trace || trace.elapsed_ms === null || trace.code || data === undefined)
          throw new HttpError(
            503,
            "TOOL_UNAVAILABLE",
            "The tool invocation could not be verified",
            true,
          );
        await store.assertActive(actor, turn, credential.id);
        return data;
      }
      async function tool<K extends ToolName>(name: K, args: unknown) {
        try {
          return await attemptTool(name, args);
        } catch (error) {
          const wait =
            error instanceof ToolThrottled
              ? error.delayMs
              : error instanceof HttpError && error.code === "TOOL_TIMEOUT"
                ? 0
                : Infinity;
          if (
            !readTools.has(name) ||
            usedRetry ||
            calls >= 8 ||
            readSignal.aborted ||
            wait + 5200 >= turn.deadline - Date.now()
          )
            throw error;
          usedRetry = true;
          if (wait > 0) await delay(wait, undefined, { signal: readSignal });
          return attemptTool(name, args);
        }
      }
      async function model(operation: (signal: AbortSignal) => Promise<unknown>) {
        if (++models > 2) throw providerUnavailable();
        await store.assertActive(actor, turn, credential.id);
        const signal = AbortSignal.any([
          readSignal,
          AbortSignal.timeout(provider.proposalTimeoutMs ?? 10000),
        ]);
        signal.throwIfAborted();
        let rejectOnAbort: (() => void) | undefined;
        try {
          const aborted = new Promise<never>((_resolve, reject) => {
            rejectOnAbort = () => reject(providerUnavailable());
            signal.addEventListener("abort", rejectOnAbort, { once: true });
          });
          const result = await Promise.race([operation(signal), aborted]);
          signal.throwIfAborted();
          await store.assertActive(actor, turn, credential.id);
          return result;
        } catch (cause) {
          if (cause instanceof HttpError) throw cause;
          throw providerUnavailable();
        } finally {
          if (rejectOnAbort) signal.removeEventListener("abort", rejectOnAbort);
        }
      }
      async function publishCart(cart: Cart) {
        await emit({ type: "cart", payload: { cart } });
      }
      const viewCart = async () => cartView(await tool("view_cart", {}));
      const menu = async (restaurantId: string) =>
        tool("get_menu", { restaurant_id: restaurantId });
      async function showOrder(wire: Parameters<typeof present.order>[2]): Promise<Order> {
        orderId = wire.id;
        const order = await present.order(credential, turn.id, wire);
        await emit({ type: "order", payload: { order } });
        return order;
      }
      async function review(cart: Cart, verified?: Restaurant): Promise<Decision> {
        if (!cart.restaurantId) {
          await say("Your cart is empty.");
          return { state: "Editing" };
        }
        if (cart.violations.length) {
          await say(
            "The cart does not meet your current limits. Review its items before checkout.",
          );
          return { state: "Editing" };
        }
        const restaurant = verified ?? restaurantView((await menu(cart.restaurantId)).restaurant);
        const wire = await tool("preview_order", { expected_version: cart.version });
        const preview = await present.preview(credential, turn.id, wire, restaurant);
        return {
          state: "Review",
          prompt: chat.FirstPrompt.parse({
            kind: "first",
            ref: randomUUID(),
            preview,
            restaurant,
          }),
        };
      }
      async function requestCancel(id: string): Promise<Decision> {
        const wire = await tool("track_order", { order_id: id });
        if (wire.status !== "PLACED" && wire.status !== "ACCEPTED")
          throw new HttpError(409, "TOO_LATE", "The order can no longer be cancelled");
        return {
          state: "CancelReview",
          orderId: id,
          prompt: {
            kind: "cancel",
            ref: randomUUID(),
            orderId: id,
            text: "Do you want to cancel this order?",
          },
        };
      }
      async function execute(): Promise<Decision> {
        const { action, text } = turn.input;
        const active = turn.context.prompt;
        const kind = action?.kind;
        if (kind === "decline" || (!kind && /^(?:no|decline|no thanks)[.!]?$/i.test(text))) {
          await say("I’ve dismissed that request.");
          return { state: orderId ? "Tracking" : "Editing", orderId };
        }
        if (
          kind === "first" ||
          kind === "extra" ||
          kind === "confirmCancel" ||
          (!kind && isAffirmative(text))
        ) {
          const stage = kind === "confirmCancel" ? "cancel" : (kind ?? active?.kind);
          if (stage !== "first" && stage !== "extra" && stage !== "cancel") throw invalidApproval();
          const approved = await approve(actor, turn, credential, stage);
          if (approved.kind === "cancel") {
            try {
              await showOrder(await tool("cancel_order", { order_id: approved.orderId }));
            } catch (error) {
              if (error instanceof ToolRejected && error.code === "TOO_LATE")
                await showOrder(await tool("track_order", { order_id: approved.orderId }));
              throw error;
            }
            return { state: "Tracking", orderId };
          }
          if (approved.kind === "first" && approved.preview.requiresExtra) {
            return {
              state: "Extra",
              prompt: chat.ExtraPrompt.parse({
                ...approved,
                kind: "extra",
                ref: randomUUID(),
              }),
            };
          }
          await showOrder(
            await tool("place_order", {
              confirmation_id: approved.preview.confirmationId,
              ...(approved.kind === "extra" ? { high_value_confirmed: true } : {}),
            }),
          );
          await publishCart(await viewCart());
          return { state: "Tracking", orderId };
        }
        if (action?.kind === "requestCancel") return requestCancel(action.orderId);
        if (!action && /^track (?:my|this|the) order[.!]?$/i.test(text)) {
          if (!orderId) return question("Which order would you like to track?");
          await showOrder(await tool("track_order", { order_id: orderId }));
          return { state: "Tracking", orderId };
        }
        if (action) {
          const cart = await viewCart();
          if (!("cartVersion" in action) || cart.version !== action.cartVersion) throw changed();
          if (action.kind === "review") {
            await publishCart(cart);
            return review(cart);
          }
          let updated: Cart;
          let merchant: Restaurant | undefined;
          if (action.kind === "select" || action.kind === "swap") {
            const dishId = action.kind === "select" ? action.dishId : action.toDishId;
            const selected =
              active?.kind === "recommend" &&
              active.cartVersion === cart.version &&
              active.candidates.find((candidate) => candidate.dish.id === dishId);
            if (!selected) throw changed();
            if (cart.restaurantId && selected.restaurant.id !== cart.restaurantId) {
              await publishCart(cart);
              throw new HttpError(
                422,
                "MIXED_RESTAURANT",
                "Your cart can hold dishes from one restaurant. Remove the current items to order from another restaurant.",
              );
            }
            if (
              action.kind === "select" &&
              turn.context.pendingQuantity !== undefined &&
              action.quantity !== turn.context.pendingQuantity
            ) {
              throw new HttpError(
                409,
                "INVALID_QUANTITY",
                "Choose the quantity requested or send a new request",
              );
            }
            merchant = selected.restaurant;
            const limits = turn.context.recommendationLimits;
            const metadata = {
              expected_version: cart.version,
              idempotency_key: randomUUID(),
              ...(limits && Object.values(limits).some((value) => value !== undefined)
                ? {
                    limits: {
                      diet: limits.diet,
                      allergens: limits.allergens,
                      max_total: limits.maxTotal,
                      max_eta_minutes: limits.maxEtaMinutes,
                      min_spice: limits.minSpice,
                      max_spice: limits.maxSpice,
                    },
                  }
                : {}),
            };
            updated = cartView(
              action.kind === "select"
                ? await tool("add_to_cart", {
                    ...metadata,
                    dish_id: dishId,
                    quantity: action.quantity,
                  })
                : await tool("swap_cart_item", {
                    ...metadata,
                    from_dish_id: action.fromDishId,
                    to_dish_id: dishId,
                  }),
            );
          } else if (action.kind === "remove") {
            updated = cartView(
              await tool("remove_cart_item", {
                expected_version: cart.version,
                idempotency_key: randomUUID(),
                dish_id: action.dishId,
              }),
            );
          } else if (action.kind === "setQuantity") {
            updated = cartView(
              await tool("update_cart_item", {
                expected_version: cart.version,
                idempotency_key: randomUUID(),
                dish_id: action.dishId,
                quantity: action.quantity,
              }),
            );
          } else {
            throw invalidApproval();
          }
          await publishCart(updated);
          if (action.kind === "setQuantity") return { state: "Editing" };
          return review(updated, merchant);
        }
        if (/["“”'‘’].*(?:yes|confirm)|\b(?:yes|confirm)\b.*\b(?:and|then)\b/i.test(text))
          return question("What would you like to change or review?");
        if (
          active?.kind === "clarify" &&
          turn.context.pendingQuantity &&
          !/\b(?:add|buy|swap|order|remove|replace|cancel|find|track|confirm|yes|no)\b/i.test(text)
        ) {
          const cart = await viewCart();
          const target = normalize(text).replace(/^the /, "");
          const choices = cart.items.filter((line) => mentions(line.dish.name, target));
          const selected = choices.length === 1 ? choices[0] : undefined;
          if (!selected)
            return {
              ...question("Which cart item would you like to change?"),
              pendingQuantity: turn.context.pendingQuantity,
            };
          const updated = cartView(
            await tool("update_cart_item", {
              expected_version: cart.version,
              idempotency_key: randomUUID(),
              dish_id: selected.dish.id,
              quantity: turn.context.pendingQuantity,
            }),
          );
          await publishCart(updated);
          return review(updated);
        }
        const offered = active?.kind === "recommend" ? active.candidates : [];
        const parsed = validateIntent(
          await model((signal) =>
            provider.interpret(
              sanitized(text),
              {
                state: turn.state,
                dishes: offered
                  .map((candidate) => sanitized(candidate.dish.name).slice(0, 80))
                  .slice(0, 6),
                question: active?.kind === "clarify" ? active.text : null,
              },
              signal,
            ),
          ),
          text,
        );
        if ("question" in parsed) return question(parsed.question);
        if (parsed.intent === "track" || parsed.intent === "cancel") {
          const cited = text.match(/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/i)?.[0];
          const id = Id.safeParse(cited ?? orderId);
          if (!id.success) return question("Which order do you mean?");
          if (parsed.intent === "cancel") return requestCancel(id.data);
          await showOrder(await tool("track_order", { order_id: id.data }));
          return { state: "Tracking", orderId };
        }
        let cart = await viewCart();
        if (parsed.intent === "swap" && !parsed.lowerSpice)
          return question(
            "What replacement would you like? Choose an eligible dish from the same restaurant.",
          );
        const lineEdit =
          parsed.intent === "quantity" || parsed.intent === "remove" || parsed.intent === "swap";
        const lines = parsed.dish
          ? cart.items.filter(({ dish }) => mentions(dish.name, parsed.dish ?? ""))
          : cart.items;
        const line = lines.length === 1 ? lines[0] : undefined;
        if (lineEdit && !line) {
          return {
            ...question("Which cart item would you like to change?"),
            pendingQuantity: parsed.intent === "quantity" ? parsed.qty : undefined,
          };
        }
        if (parsed.intent === "tighten" && !Object.keys(parsed.limits).length)
          return question("What limit would you like to make stricter?");
        if (
          parsed.intent === "order" &&
          ((!parsed.dish && !parsed.allowsChoice) ||
            (!parsed.allowsAlternative && /\b(?:or|instead of|but not)\b/i.test(text)))
        )
          return question("Which single dish would you like me to add?");
        if (parsed.city && parsed.intent !== "browse") {
          try {
            await tool("search_restaurants", { city: parsed.city });
          } catch (error) {
            if (error instanceof ToolRejected && error.code === "WRONG_CITY")
              return question(
                "Which delivery city should I use? The cart uses your saved address.",
              );
            throw error;
          }
        }
        if (lineEdit && line && parsed.restaurant) {
          const merchant = restaurantView((await menu(line.dish.restaurantId)).restaurant);
          if (!mentions(merchant.name, parsed.restaurant))
            return question("Should I edit the dish at the restaurant already in your cart?");
        }
        if (parsed.intent !== "browse" && Object.keys(parsed.limits).length) {
          if (
            parsed.limits.max_total !== undefined &&
            cart.budgetPaise !== null &&
            Math.round(parsed.limits.max_total * 100) > cart.budgetPaise
          )
            return question(
              "Would you like to keep the current budget or use Clear cart to start a new order?",
            );
          if (
            parsed.intent === "tighten" ||
            (parsed.intent === "order" && cart.items.length > 0 && !parsed.allowsAlternative)
          ) {
            cart = cartView(
              await tool("set_cart_limits", {
                expected_version: cart.version,
                limits: parsed.limits,
              }),
            );
            await publishCart(cart);
          }
        }
        const metadata = { expected_version: cart.version, idempotency_key: randomUUID() };
        if (parsed.intent === "tighten") return review(cart);
        if (lineEdit && line) {
          let merchant: Restaurant | undefined;
          if (parsed.intent === "quantity") {
            cart = cartView(
              await tool("update_cart_item", {
                ...metadata,
                dish_id: line.dish.id,
                quantity: parsed.qty,
                limits: parsed.limits,
              }),
            );
          } else if (parsed.intent === "remove") {
            cart = cartView(await tool("remove_cart_item", { ...metadata, dish_id: line.dish.id }));
          } else {
            const result = await tool("get_menu", {
              restaurant_id: line.dish.restaurantId,
              quantity: line.quantity,
              ...parsed.limits,
              max_spice: Math.min(
                parsed.limits.max_spice ?? 5,
                Math.max(0, line.dish.spiceLevel - 1),
              ),
              city: parsed.city,
            });
            merchant = restaurantView(result.restaurant);
            const replacement = result.dishes.find(
              (dish) =>
                dish.eligible &&
                dish.id !== line.dish.id &&
                dish.spice_level < line.dish.spiceLevel,
            );
            if (!replacement) {
              await say("I found no eligible milder dish at the same restaurant.");
              return { state: "Editing" };
            }
            cart = cartView(
              await tool("swap_cart_item", {
                ...metadata,
                from_dish_id: line.dish.id,
                to_dish_id: replacement.id,
                limits: parsed.limits,
              }),
            );
          }
          await publishCart(cart);
          return review(cart, merchant);
        }
        const cap = Math.min(
          cart.budgetPaise === null ? Infinity : cart.budgetPaise,
          parsed.limits.max_total === undefined
            ? Infinity
            : Math.round(parsed.limits.max_total * 100),
        );
        const remaining =
          parsed.intent === "order" && Number.isFinite(cap)
            ? Math.max(0, cap - cart.totalPaise) / 100
            : undefined;
        const discovery = {
          ...parsed.limits,
          ...(remaining === undefined
            ? {}
            : { max_total: Math.min(remaining, parsed.limits.max_total ?? remaining) }),
          city: parsed.city,
          restaurant_name: parsed.restaurant,
          quantity: parsed.qty ?? 1,
        };
        const matches = async (
          dishName: string | undefined,
          cuisine: string | undefined,
          forSubstitution = false,
        ) => {
          const result = await tool("search_restaurants", {
            ...discovery,
            ...(forSubstitution && Number.isFinite(cap)
              ? { max_total: Math.max(0, cap - cart.totalPaise) / 100 }
              : {}),
            dish_name: dishName,
            cuisine,
          });
          return result.restaurants
            .flatMap((group) =>
              group.matches
                .filter(
                  (dish) =>
                    group.restaurant.is_open &&
                    dish.eligible &&
                    (!dishName || mentions(dish.name, dishName)) &&
                    (!cuisine || normalize(group.restaurant.cuisine) === normalize(cuisine)) &&
                    (!parsed.restaurant ||
                      (parsed.intent === "order"
                        ? normalize(group.restaurant.name) === normalize(parsed.restaurant)
                        : mentions(group.restaurant.name, parsed.restaurant))) &&
                    (!cart.restaurantId ||
                      (parsed.intent === "browse" && !forSubstitution) ||
                      group.restaurant.id === cart.restaurantId),
                )
                .map((dish) =>
                  chat.Candidate.parse({
                    restaurant: restaurantView(group.restaurant),
                    dish: dishView(dish),
                  }),
                ),
            )
            .slice(0, 6);
        };
        let candidates: Candidate[] = await matches(parsed.dish, parsed.cuisine);
        if (parsed.intent === "order" && parsed.dish) {
          const name = normalize(parsed.dish);
          const exact = candidates.filter((candidate) => normalize(candidate.dish.name) === name);
          if (exact.length) candidates = exact;
        }
        let substitution = false;
        if (!candidates.length) {
          const target = [
            parsed.dish ? ` matching ${sanitized(parsed.dish)}` : "",
            parsed.cuisine ? ` in ${sanitized(parsed.cuisine)} cuisine` : "",
            parsed.restaurant ? ` at ${sanitized(parsed.restaurant)}` : "",
          ].join("");
          const budget = Number.isFinite(cap)
            ? ` within your ₹${(cap / 100).toFixed(2)} budget`
            : "";
          await say(`No eligible dish${target} was available in your delivery area${budget}.`);
          if (parsed.allowsAlternative) {
            candidates = await matches(undefined, undefined, true);
            substitution = candidates.length > 0;
          }
          if (!substitution) {
            await publishCart(cart);
            return { state: cart.items.length ? "Editing" : "Browse" };
          }
        }
        const first = candidates[0];
        if (!first) throw new Error("Missing verified candidate");
        if (
          !substitution &&
          parsed.intent === "order" &&
          (candidates.length === 1 || parsed.allowsChoice)
        ) {
          cart = cartView(
            await tool("add_to_cart", {
              ...metadata,
              dish_id: first.dish.id,
              quantity: parsed.qty ?? 1,
              limits: parsed.limits,
            }),
          );
          await publishCart(cart);
          return review(cart, first.restaurant);
        }
        let ranked = candidates;
        try {
          const composition = parsePlan(
            await model((signal) =>
              provider.compose(
                candidates.map(({ dish, restaurant }) => ({
                  name: sanitized(dish.name).slice(0, 80),
                  merchant: sanitized(restaurant.name).slice(0, 80),
                  totalPaise: dish.pricePaise * (parsed.qty ?? 1),
                  etaMinutes: dish.etaMinutes,
                })),
                signal,
              ),
            ),
          );
          const index = composition.success ? composition.data.preferredIndex : null;
          if (index !== null && candidates[index])
            ranked = [candidates[index], ...candidates.filter((_, i) => i !== index)];
        } catch {
          readSignal.throwIfAborted();
          await store.assertActive(actor, turn, credential.id);
        }
        const onlySeparateOrders =
          cart.restaurantId !== null &&
          ranked.every(({ restaurant }) => restaurant.id !== cart.restaurantId);
        await publishCart(cart);
        await say(
          substitution
            ? " These are substitutions within your current limits. Which option, if any, would you like to add?"
            : parsed.intent === "order"
              ? "Which of these matching options would you like to add?"
              : onlySeparateOrders
                ? "These dishes match your filters and are available for a separate order."
                : "Here are eligible options for the filters I could verify.",
        );
        return {
          state: "Browse",
          prompt: {
            kind: "recommend",
            ref: randomUUID(),
            candidates: ranked,
            cartVersion: cart.version,
          },
          pendingQuantity: parsed.qty,
          recommendationLimits: {
            diet: parsed.limits.diet,
            allergens: parsed.limits.allergens,
            maxTotal: parsed.limits.max_total,
            maxEtaMinutes: parsed.limits.max_eta_minutes,
            minSpice: parsed.limits.min_spice,
            maxSpice: parsed.limits.max_spice,
          },
        };
      }
      decision = await execute();
      readSignal.throwIfAborted();
      await store.assertActive(actor, turn, credential.id);
    } catch (cause) {
      error = publicTurnError(cause, turn.input.requestId);
      decision = {
        orderId,
        state: orderId ? "Tracking" : turn.state === "Ready" ? "Ready" : "Editing",
      };
    }

    const context: Context = {
      orderId: decision.orderId ?? orderId,
      prompt: decision.prompt,
      credentialId: decision.prompt ? credentialId : undefined,
      recommendationLimits: decision.recommendationLimits,
      pendingQuantity: decision.pendingQuantity,
    };
    const outcome = unknown ? "unknown" : error ? "failed" : "done";
    const final = await store.finish(actor, turn, {
      assistantText,
      error,
      status: outcome,
      state: decision.state,
      context,
    });
    const prompt = final.context.prompt;
    if (final.error) await emit({ type: "error", payload: final.error });
    const checkout = prompt?.kind === "first" || prompt?.kind === "extra";
    if (checkout) await emit({ type: "preview", payload: { prompt } });
    if (prompt?.kind === "clarify" || prompt?.kind === "cancel")
      await emit({ type: "question", payload: { prompt } });
    await emit({
      type: "done",
      payload: {
        conversationId: turn.conversationId,
        version: turn.version + 1,
        state: final.state,
        outcome: final.status,
        prompt: prompt ?? null,
      },
    });
    if (checkout && disconnected.aborted) await store.discardUnsentReview(actor, turn, prompt.ref);
  }
  return { store, run, vault };
}
export type Genie = ReturnType<typeof createGenie>;
