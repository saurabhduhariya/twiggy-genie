import type { Cart, Dish, Frame, Order, Prompt } from "@twiggy/contracts";
import {
  address,
  conversationId,
  dosa,
  empty,
  id,
  idli,
  now,
  one,
  placed,
  profile,
  restaurant,
  scenarios,
  step,
  validateScript,
  type Step,
} from "@twiggy/contracts/fixtures";
import type { ChatExamplePrompt } from "../chat/ChatWorkspace";
import { INERT_DEMO_USER } from "./r2Scenarios";

export type R4ScenarioId =
  | "r4-cart-select"
  | "r4-m03-budget"
  | "r4-m04-swap-remove"
  | "r4-m04-quantity"
  | "r4-m05-checkout"
  | "r4-m05-decline"
  | "r4-m05-expired"
  | "r4-m05-stale"
  | "r4-m06-high-value"
  | "r4-exact-2000"
  | "r4-checkout-interrupted"
  | "r4-profile-invalidation";

const authPrefix: readonly Step[] = [
  step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
  step("profile", [], profile),
  step("cart", [], empty),
];

const highCapProfile = { ...profile, budget: 3000 };
const authHighCapPrefix: readonly Step[] = [
  step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
  step("profile", [], highCapProfile),
  step("cart", [], { ...empty, budgetPaise: 300000 }),
];

const time = (seconds: number) => new Date(now + seconds * 1000).toISOString();

const recommendTwo: Prompt = {
  kind: "recommend",
  ref: id(60),
  candidates: [
    { restaurant, dish: dosa },
    { restaurant, dish: idli },
  ],
  cartVersion: 0,
};

const selectReview: Prompt = {
  kind: "first",
  ref: id(61),
  restaurant,
  preview: {
    cart: one,
    address,
    confirmationId: id(161),
    expiresAt: time(300),
    requiresExtra: false,
  },
};

const freshReviewAfterExpiry: Prompt = {
  kind: "first",
  ref: id(62),
  restaurant,
  preview: {
    cart: one,
    address,
    confirmationId: id(162),
    expiresAt: time(600),
    requiresExtra: false,
  },
};

// Exact ₹2,000 threshold (200,000 paise): 4 × ₹500 = ₹2,000 => requiresExtra MUST be false!
const platterDish: Dish = {
  ...dosa,
  id: "D0020",
  name: "South Indian Family Platter",
  pricePaise: 50000,
};
const exact2000Cart: Cart = {
  ...empty,
  version: 1,
  restaurantId: "R001",
  budgetPaise: 300000,
  items: [{ dish: platterDish, quantity: 4, linePaise: 200000 }],
  totalPaise: 200000,
  etaMinutes: 37,
};
const exact2000Prompt: Prompt = {
  kind: "first",
  ref: id(63),
  restaurant,
  preview: {
    cart: exact2000Cart,
    address,
    confirmationId: id(163),
    expiresAt: time(300),
    requiresExtra: false,
  },
};
const exact2000Order: Order = {
  ...placed,
  id: id(64),
  items: [{ dishId: platterDish.id, name: platterDish.name, quantity: 4, unitPaise: 50000 }],
  totalPaise: 200000,
};

const exact2000Turn0: Frame[] = [
  {
    type: "started",
    turnId: id(360),
    seq: 1,
    payload: { conversationId, requestId: id(260), version: 0 },
  },
  { type: "cart", turnId: id(360), seq: 2, payload: { cart: exact2000Cart } },
  { type: "preview", turnId: id(360), seq: 3, payload: { prompt: exact2000Prompt } },
  {
    type: "done",
    turnId: id(360),
    seq: 4,
    payload: {
      conversationId,
      version: 1,
      state: "Review",
      prompt: exact2000Prompt,
      outcome: "done",
    },
  },
];

const exact2000Turn1: Frame[] = [
  {
    type: "started",
    turnId: id(361),
    seq: 1,
    payload: { conversationId, requestId: id(261), version: 1 },
  },
  { type: "order", turnId: id(361), seq: 2, payload: { order: exact2000Order } },
  {
    type: "cart",
    turnId: id(361),
    seq: 3,
    payload: { cart: { ...empty, budgetPaise: 300000, version: 2 } },
  },
  {
    type: "done",
    turnId: id(361),
    seq: 4,
    payload: {
      conversationId,
      version: 2,
      state: "Tracking",
      prompt: null,
      outcome: "done",
    },
  },
];

const selectTurn0: Frame[] = [
  {
    type: "started",
    turnId: id(370),
    seq: 1,
    payload: { conversationId, requestId: id(270), version: 0 },
  },
  {
    type: "cart",
    turnId: id(370),
    seq: 2,
    payload: { cart: empty },
  },
  {
    type: "delta",
    turnId: id(370),
    seq: 3,
    payload: { text: "Here are two eligible dishes from Chaat Hub 1." },
  },
  {
    type: "done",
    turnId: id(370),
    seq: 4,
    payload: {
      conversationId,
      version: 1,
      state: "Browse",
      prompt: recommendTwo,
      outcome: "done",
    },
  },
];

const selectTurn1: Frame[] = [
  {
    type: "started",
    turnId: id(371),
    seq: 1,
    payload: { conversationId, requestId: id(271), version: 1 },
  },
  { type: "cart", turnId: id(371), seq: 2, payload: { cart: one } },
  { type: "preview", turnId: id(371), seq: 3, payload: { prompt: selectReview } },
  {
    type: "done",
    turnId: id(371),
    seq: 4,
    payload: {
      conversationId,
      version: 2,
      state: "Review",
      prompt: selectReview,
      outcome: "done",
    },
  },
];

const freshReviewTurn2: Frame[] = [
  {
    type: "started",
    turnId: id(372),
    seq: 1,
    payload: { conversationId, requestId: id(272), version: 2 },
  },
  { type: "preview", turnId: id(372), seq: 2, payload: { prompt: freshReviewAfterExpiry } },
  {
    type: "done",
    turnId: id(372),
    seq: 3,
    payload: {
      conversationId,
      version: 3,
      state: "Review",
      prompt: freshReviewAfterExpiry,
      outcome: "done",
    },
  },
];

const updatedProfile = { ...profile, budget: 600, version: 2 };

export const r4Scenarios: Record<R4ScenarioId, readonly Step[]> = {
  "r4-cart-select": [
    ...authPrefix,
    step("turn", [{ requestId: id(270), text: "Suggest vegetarian dishes" }], selectTurn0),
    step(
      "turn",
      [
        {
          requestId: id(271),
          text: "",
          conversationId,
          expectedVersion: 1,
          replyTo: recommendTwo.ref,
          action: { kind: "select", dishId: dosa.id, cartVersion: 0, quantity: 1 },
        },
      ],
      selectTurn1,
    ),
  ],
  "r4-m03-budget": [...authPrefix, ...scenarios.M03budget],
  "r4-m04-swap-remove": [...authPrefix, ...scenarios.M04],
  "r4-m04-quantity": [...authHighCapPrefix, ...scenarios.M04quantity],
  "r4-m05-checkout": [...authPrefix, ...scenarios.M05],
  "r4-m05-decline": [...authPrefix, ...scenarios.M05decline],
  "r4-m05-expired": [
    ...authPrefix,
    ...scenarios.M05expired,
    step(
      "turn",
      [
        {
          requestId: id(272),
          text: "",
          conversationId,
          expectedVersion: 2,
          action: { kind: "review", cartVersion: 1 },
        },
      ],
      freshReviewTurn2,
    ),
  ],
  "r4-m05-stale": [...authPrefix, ...scenarios.M05stale],
  "r4-m06-high-value": [...authHighCapPrefix, ...scenarios.M06],
  "r4-exact-2000": [
    ...authHighCapPrefix,
    step(
      "turn",
      [{ requestId: id(260), text: "Order 4 South Indian Family Platters" }],
      exact2000Turn0,
    ),
    step(
      "turn",
      [
        {
          requestId: id(261),
          text: "",
          conversationId,
          expectedVersion: 1,
          replyTo: exact2000Prompt.ref,
          action: { kind: "first" },
        },
      ],
      exact2000Turn1,
    ),
  ],
  "r4-checkout-interrupted": [
    ...authPrefix,
    ...scenarios.M05.slice(0, 1),
    step(
      "turn",
      [
        {
          requestId: id(201),
          text: "",
          conversationId,
          expectedVersion: 1,
          replyTo: id(30),
          action: { kind: "first" },
        },
      ],
      [],
      { kind: "interrupted" },
    ),
    step("lookupTurn", [id(201)], { conversationId, turnId: id(301) }),
    step("conversation", [conversationId], {
      conversationId,
      version: 2,
      state: "Tracking",
      prompt: null,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
          action: null,
          status: "done",
          assistantText: "",
          traces: [],
          error: null,
          orderId: null,
        },
        {
          turnId: id(301),
          requestId: id(201),
          text: "",
          action: { kind: "first" },
          status: "done",
          assistantText: "Your order has been placed.",
          traces: [],
          error: null,
          orderId: placed.id,
        },
      ],
    }),
    step("cart", [], { ...empty, budgetPaise: 50000, version: 2 }),
    step("order", [placed.id], placed),
  ],
  "r4-profile-invalidation": [
    ...authPrefix,
    ...scenarios.M05.slice(0, 1),
    step("saveProfile", [{ ...profile, budget: 600 }], updatedProfile),
    step("cart", [], { ...one, budgetPaise: 60000, version: 2 }),
    step("conversation", [conversationId], {
      conversationId,
      version: 2,
      state: "Editing",
      prompt: null,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
          action: null,
          status: "done",
          assistantText: "",
          traces: [],
          error: null,
          orderId: null,
        },
      ],
    }),
  ],
};

// Validate every R4 dev scenario against the frozen shared schemas on load.
for (const script of Object.values(r4Scenarios)) {
  validateScript(script, now);
}

export const R4_SCENARIO_OPTIONS: readonly {
  id: R4ScenarioId;
  label: string;
  examples: readonly ChatExamplePrompt[];
}[] = [
  {
    id: "r4-cart-select",
    label: "R4 · Select recommendation to cart",
    examples: [{ label: "Suggest vegetarian dishes", text: "Suggest vegetarian dishes" }],
  },
  {
    id: "r4-m03-budget",
    label: "R4 · M03 Budget conflict (setQuantity)",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m04-swap-remove",
    label: "R4 · M04 Swap & remove item",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
      { label: "Swap for Idli Sambar", text: "Swap for Idli Sambar" },
    ],
  },
  {
    id: "r4-m04-quantity",
    label: "R4 · M04 Increase quantity",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m05-checkout",
    label: "R4 · M05 Normal checkout",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m05-decline",
    label: "R4 · M05 Decline checkout",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m05-expired",
    label: "R4 · M05 Expired preview + fresh review",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m05-stale",
    label: "R4 · M05 Stale cart conflict",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-m06-high-value",
    label: "R4 · M06 High-value 2-stage (₹2,058)",
    examples: [
      {
        label: "Order 6 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 6 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-exact-2000",
    label: "R4 · Exact ₹2,000 single-stage checkout",
    examples: [
      {
        label: "Order 4 South Indian Family Platters",
        text: "Order 4 South Indian Family Platters",
      },
    ],
  },
  {
    id: "r4-checkout-interrupted",
    label: "R4 · Interrupted approval recovery",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
  {
    id: "r4-profile-invalidation",
    label: "R4 · Profile edit invalidates review",
    examples: [
      {
        label: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
        text: "Order 1 Mysore Masala Dosa from Chaat Hub 1",
      },
    ],
  },
];
