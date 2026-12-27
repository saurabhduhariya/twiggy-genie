import type { Conversation, FirstPrompt, Order } from "@twiggy/contracts";
import {
  address,
  conversationId,
  id,
  now,
  one,
  placed,
  profile,
  restaurant,
  step,
  validateScript,
  type Step,
} from "@twiggy/contracts/fixtures";
import { INERT_DEMO_USER } from "./r2Scenarios";

export type R6ScenarioId = "r6-long-content" | "r6-checkout-restore";

export const R6_RESTORE_CONVERSATION_ID = conversationId;

const repeatedLabel = (prefix: string, word: string, count: number) =>
  `${prefix}${Array.from({ length: count }, () => word).join("")}`;

const longContentOrder: Order = {
  ...placed,
  restaurant: {
    ...placed.restaurant,
    name: repeatedLabel("The ", "TranscontinentalKitchen", 5),
  },
  items: placed.items.map((item) => ({
    ...item,
    name: repeatedLabel("", "HyderabadiFamilyMeal", 5),
  })),
  delivery: {
    ...placed.delivery,
    label: repeatedLabel("Delivery entrance ", "SouthWingLevel", 7),
  },
};

const restorableCheckoutPrompt: FirstPrompt = {
  kind: "first",
  ref: id(130),
  restaurant,
  preview: {
    cart: one,
    address,
    confirmationId: id(230),
    expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
    requiresExtra: false,
  },
};

const checkoutConversation: Conversation = {
  conversationId,
  version: 1,
  state: "Review",
  prompt: restorableCheckoutPrompt,
  turns: [
    {
      turnId: id(300),
      requestId: id(200),
      text: "Order one Mysore Masala Dosa",
      action: null,
      status: "done",
      assistantText: "Your server-verified checkout review is ready.",
      traces: [],
      error: null,
      orderId: null,
    },
  ],
};

export const r6Scenarios: Record<R6ScenarioId, Step[]> = {
  "r6-long-content": [
    step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
    step("profile", [], profile),
    step("cart", [], one),
    step("orders", [{ limit: 20 }], {
      orders: [longContentOrder],
      nextCursor: null,
    }),
    step("order", [longContentOrder.id], longContentOrder),
    step("events", [longContentOrder.id, 1], [], { kind: "interrupted" }),
    step("order", [longContentOrder.id], longContentOrder),
  ],
  "r6-checkout-restore": [
    step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
    step("profile", [], profile),
    step("cart", [], one),
    step("conversation", [conversationId], checkoutConversation),
  ],
};

for (const script of Object.values(r6Scenarios)) validateScript(script, now);

export const R6_SCENARIO_OPTIONS: { id: R6ScenarioId; label: string }[] = [
  { id: "r6-long-content", label: "R6 · Long order text and identifiers" },
  { id: "r6-checkout-restore", label: "R6 · Checkout review after refresh" },
];
