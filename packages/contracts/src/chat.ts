import { z } from "zod";
import { ApiError, Code, Id, Text, Version } from "./common";
import { Cart, Dish, DishId, Order, Preview, Quantity, Restaurant } from "./http";
const line = { dishId: DishId, cartVersion: Version };
export const Action = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("select"), ...line, quantity: Quantity }),
  z.strictObject({ kind: z.literal("setQuantity"), ...line, quantity: Quantity }),
  z.strictObject({ kind: z.literal("remove"), ...line }),
  z.strictObject({
    kind: z.literal("swap"),
    fromDishId: DishId,
    toDishId: DishId,
    cartVersion: Version,
  }),
  z.strictObject({ kind: z.literal("review"), cartVersion: Version }),
  z.strictObject({ kind: z.literal("decline") }),
  z.strictObject({ kind: z.literal("first") }),
  z.strictObject({ kind: z.literal("extra") }),
  z.strictObject({ kind: z.literal("requestCancel"), orderId: Id }),
  z.strictObject({ kind: z.literal("confirmCancel") }),
]);
export const TurnInput = z
  .strictObject({
    requestId: Id,
    text: z.string().max(2000),
    conversationId: Id.optional(),
    expectedVersion: Version.optional(),
    replyTo: Id.optional(),
    action: Action.optional(),
  })
  .refine((t) => {
    if (t.action ? t.text !== "" : !t.text.trim() || t.text !== t.text.trim()) return false;
    if (!t.conversationId)
      return (
        t.expectedVersion === undefined &&
        !t.replyTo &&
        (!t.action || t.action.kind === "requestCancel")
      );
    return (
      t.expectedVersion !== undefined &&
      (!t.action ||
        !["select", "swap", "decline", "first", "extra", "confirmCancel"].includes(t.action.kind) ||
        !!t.replyTo)
    );
  });
export const State = z.enum([
  "Ready",
  "Clarify",
  "Browse",
  "Editing",
  "Review",
  "Extra",
  "Placing",
  "Tracking",
  "CancelReview",
]);
export const Tool = z.enum([
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
  "update_cart_item",
  "remove_cart_item",
  "swap_cart_item",
  "set_cart_limits",
]);
export const Candidate = z
  .strictObject({ restaurant: Restaurant, dish: Dish })
  .refine((c) => c.restaurant.isOpen && c.dish.eligible && c.restaurant.id === c.dish.restaurantId);
const review = { ref: Id, preview: Preview, restaurant: Restaurant };
function validReview({
  ref,
  preview,
  restaurant,
}: {
  ref: string;
  preview: Preview;
  restaurant: Restaurant;
}) {
  return (
    ref !== preview.confirmationId &&
    restaurant.isOpen &&
    restaurant.id === preview.cart.restaurantId &&
    restaurant.city === preview.address.city
  );
}
export const FirstPrompt = z
  .strictObject({ kind: z.literal("first"), ...review })
  .refine(validReview);
export const ExtraPrompt = z
  .strictObject({ kind: z.literal("extra"), ...review })
  .refine(validReview)
  .refine((p) => p.preview.requiresExtra);
const clarify = z.strictObject({ kind: z.literal("clarify"), ref: Id, text: Text });
const cancel = z.strictObject({ kind: z.literal("cancel"), ref: Id, text: Text, orderId: Id });
export const Prompt = z.discriminatedUnion("kind", [
  clarify,
  cancel,
  FirstPrompt,
  ExtraPrompt,
  z.strictObject({
    kind: z.literal("recommend"),
    ref: Id,
    candidates: z.array(Candidate).min(1),
    cartVersion: Version,
  }),
]);
const call = z.strictObject({ callId: Id, tool: Tool });
export const ToolFinishedPayload = call
  .extend({ elapsedMs: Version, ok: z.boolean(), code: Code.nullable(), summary: Text })
  .refine((p) => p.ok === (p.code === null));
const snapshot = { conversationId: Id, version: Version, state: State, prompt: Prompt.nullable() };
function matchesState({ state, prompt }: { state: State; prompt: Prompt | null }) {
  if (state === "Browse") return !prompt || prompt.kind === "recommend";
  const required: Partial<Record<State, Prompt["kind"]>> = {
    Review: "first",
    Extra: "extra",
    Clarify: "clarify",
    CancelReview: "cancel",
  };
  return required[state] === prompt?.kind;
}
const outcome = z.enum(["done", "failed", "unknown"]);
const done = z
  .strictObject({ ...snapshot, outcome })
  .refine(matchesState)
  .refine(
    (p) =>
      p.state !== "Placing" &&
      (p.outcome === "done" || ["Editing", "Ready", "Tracking"].includes(p.state)),
  );
function frame<K extends string, P extends z.ZodType>(type: K, payload: P) {
  return z.strictObject({ type: z.literal(type), turnId: Id, seq: z.int().positive(), payload });
}
export const Frame = z.discriminatedUnion("type", [
  frame("started", z.strictObject({ conversationId: Id, requestId: Id, version: Version })),
  frame("tool_started", call),
  frame("tool_finished", ToolFinishedPayload),
  frame("delta", z.strictObject({ text: z.string().min(1) })),
  frame("cart", z.strictObject({ cart: Cart })),
  frame("preview", z.strictObject({ prompt: z.union([FirstPrompt, ExtraPrompt]) })),
  frame("question", z.strictObject({ prompt: z.union([clarify, cancel]) })),
  frame("order", z.strictObject({ order: Order })),
  frame("error", ApiError),
  frame("done", done),
]);
export const TurnView = z.strictObject({
  turnId: Id,
  requestId: Id,
  text: z.string().max(2000),
  action: Action.nullable(),
  status: z.enum(["pending", ...outcome.options]),
  assistantText: z.string(),
  traces: z.array(ToolFinishedPayload),
  error: ApiError.nullable(),
  orderId: Id.nullable(),
});
export const Conversation = z
  .strictObject({ ...snapshot, turns: z.array(TurnView) })
  .refine((c) =>
    c.turns.some((t) => t.status === "pending")
      ? c.prompt === null
      : matchesState(c) && c.state !== "Placing",
  );
export const Lookup = z.strictObject({ conversationId: Id, turnId: Id });
export type Action = z.infer<typeof Action>;
export type TurnInput = z.infer<typeof TurnInput>;
export type Prompt = z.infer<typeof Prompt>;
export type FirstPrompt = z.infer<typeof FirstPrompt>;
export type ExtraPrompt = z.infer<typeof ExtraPrompt>;
export type State = z.infer<typeof State>;
export type Tool = z.infer<typeof Tool>;
export type Candidate = z.infer<typeof Candidate>;
export type Frame = z.infer<typeof Frame>;
export type Conversation = z.infer<typeof Conversation>;
export type TurnView = z.infer<typeof TurnView>;
export type ToolFinishedPayload = z.infer<typeof ToolFinishedPayload>;
