import type {
  Address,
  Cart,
  Dish,
  Frame,
  Order,
  Profile,
  Prompt,
  Restaurant,
  StatusEvent,
  Tool,
  TurnInput,
  Action,
  State,
  ApiError,
} from "../index";
import { step, reject, type Step } from "./script";
export * from "./script";

export const now = Date.parse("2026-12-21T10:00:00Z");
const time = (seconds: number) => new Date(now + seconds * 1000).toISOString();
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const address: Address = {
  id: id(1),
  label: "Home",
  city: "Bengaluru",
  lat: 12.9680135,
  lng: 77.587095,
  simulated: false,
  version: 1,
};
export const profile: Profile = {
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  addressId: address.id,
  version: 1,
};
export const restaurant: Restaurant = {
  id: "R001",
  name: "Chaat Hub 1",
  city: "Bengaluru",
  cuisine: "South Indian",
  rating: 4.7,
  isOpen: true,
  priceBand: 2,
  openHours: "10:00-23:00",
};
export const dosa: Dish = {
  id: "D0001",
  restaurantId: "R001",
  name: "Mysore Masala Dosa",
  vegType: "veg",
  jainFriendly: false,
  spiceLevel: 4,
  allergens: [],
  pricePaise: 34300,
  prepMinutes: 10,
  rating: 4.1,
  etaMinutes: 37,
  eligible: true,
  reasons: [],
};
export const idli: Dish = {
  ...dosa,
  id: "D0005",
  name: "Idli Sambar",
  jainFriendly: true,
  spiceLevel: 2,
  pricePaise: 28600,
  prepMinutes: 30,
  rating: 3.2,
  etaMinutes: 57,
};
export const rice: Dish = {
  ...idli,
  id: "D0010",
  name: "Lemon Rice (Regular)",
  allergens: ["peanut"],
  pricePaise: 22800,
  prepMinutes: 25,
  rating: 3.9,
  etaMinutes: 52,
  eligible: false,
  reasons: ["ALLERGEN_CONFLICT"],
};
export const empty: Cart = {
  id: id(2),
  version: 0,
  restaurantId: null,
  items: [],
  totalPaise: 0,
  etaMinutes: null,
  limits: {},
  budgetPaise: 50000,
  violations: [],
};
export const one: Cart = {
  ...empty,
  version: 1,
  restaurantId: "R001",
  items: [{ dish: dosa, quantity: 1, linePaise: 34300 }],
  totalPaise: 34300,
  etaMinutes: 37,
};
const swapped: Cart = {
  ...one,
  version: 2,
  items: [{ dish: idli, quantity: 1, linePaise: 28600 }],
  totalPaise: 28600,
  etaMinutes: 57,
};
const two: Cart = {
  ...one,
  budgetPaise: 300000,
  version: 2,
  items: [{ dish: dosa, quantity: 2, linePaise: 68600 }],
  totalPaise: 68600,
};
export const six: Cart = {
  ...one,
  budgetPaise: 300000,
  items: [{ dish: dosa, quantity: 6, linePaise: 205800 }],
  totalPaise: 205800,
};
const review = (
  cart: Cart,
  n: number,
  requiresExtra = false,
): Extract<Prompt, { kind: "first" }> => ({
  kind: "first",
  ref: id(n),
  restaurant,
  preview: { cart, address, confirmationId: id(n + 100), expiresAt: time(300), requiresExtra },
});
const normal = review(one, 30);
const high = review(six, 31, true);
export const timeline: StatusEvent[] = [
  { seq: 1, status: "PLACED", occurredAt: time(0) },
  { seq: 2, status: "ACCEPTED", occurredAt: time(222) },
  { seq: 3, status: "PREPARING", occurredAt: time(555) },
  { seq: 4, status: "OUT_FOR_DELIVERY", occurredAt: time(1554) },
  { seq: 5, status: "DELIVERED", occurredAt: time(2220) },
];
export const placed: Order = {
  id: id(3),
  status: "PLACED",
  items: [{ dishId: "D0001", name: dosa.name, quantity: 1, unitPaise: 34300 }],
  totalPaise: 34300,
  restaurant,
  delivery: address,
  etaMinutes: 37,
  placedAt: time(0),
  events: timeline.slice(0, 1),
};
const office: Order = {
  ...placed,
  items: [{ dishId: "D0001", name: dosa.name, quantity: 6, unitPaise: 34300 }],
  totalPaise: 205800,
};
const err = (code: string, n: number): ApiError => ({
  error: { code, message: code.replaceAll("_", " "), retryable: false, requestId: id(n) },
});
const user = { email: "demo@example.invalid", password: "inert-test-input" };
const grant = { id: id(4), expiresAt: time(604800) };
export const conversationId = id(5);
const prompt: Prompt = {
  kind: "recommend",
  ref: id(6),
  candidates: [{ restaurant, dish: dosa }],
  cartVersion: 0,
};
const cancel: Prompt = {
  kind: "cancel",
  ref: id(7),
  text: "Cancel this order?",
  orderId: placed.id,
};
const question: Prompt = { kind: "clarify", ref: id(8), text: "Which cuisine sounds good?" };
type Part<F = Frame> = F extends Frame ? Omit<F, "turnId" | "seq"> : never;
const delta = (text: string): Part => ({ type: "delta", payload: { text } });
const cart = (cart: Cart): Part => ({ type: "cart", payload: { cart } });
const order = (order: Order): Part => ({ type: "order", payload: { order } });
function trace(tool: Tool, n: number, code: string | null = null): Part[] {
  const call = { tool, callId: id(500 + n) };
  return [
    { type: "tool_started", payload: call },
    {
      type: "tool_finished",
      payload: { ...call, elapsedMs: 18, summary: code ?? "Completed", ok: !code, code },
    },
  ];
}
function turn(
  v: number,
  message: string | Action,
  parts: Part[],
  state: State,
  next: Prompt | null = null,
  replyTo?: string,
) {
  const requestId = id(200 + v);
  const input: TurnInput = {
    requestId,
    ...(typeof message === "string" ? { text: message } : { action: message, text: "" }),
    ...(v ? { conversationId, expectedVersion: v } : {}),
    ...(replyTo ? { replyTo } : {}),
  };
  const frames: Part[] = [
    { type: "started", payload: { requestId, conversationId, version: v } },
    ...parts,
  ];
  if (next?.kind === "first" || next?.kind === "extra")
    frames.push({ type: "preview", payload: { prompt: next } });
  if (next?.kind === "clarify" || next?.kind === "cancel")
    frames.push({ type: "question", payload: { prompt: next } });
  frames.push({
    type: "done",
    payload: {
      conversationId,
      version: v + 1,
      state,
      prompt: next,
      outcome: parts.some((p) => p.type === "error") ? "failed" : "done",
    },
  });
  return step(
    "turn",
    [input],
    frames.map((f, i) => ({ ...f, turnId: id(300 + v), seq: i + 1 })),
  );
}
const add = (cartValue: Cart, preview: Prompt) =>
  turn(
    0,
    `Order ${cartValue.items[0]?.quantity} Mysore Masala Dosa from Chaat Hub 1`,
    [
      ...trace("view_cart", 1),
      ...trace("add_to_cart", 2),
      cart(cartValue),
      ...trace("preview_order", 3),
    ],
    "Review",
    preview,
  );
const standard = add(one, normal);
const success = (value: Order, cap: number) => [
  ...trace("place_order", 4),
  order(value),
  ...trace("view_cart", 5),
  cart({ ...empty, budgetPaise: cap, version: 2 }),
];
const fail = (code: string, v: number): Part => ({ type: "error", payload: err(code, 200 + v) });
const cancelStart = turn(
  0,
  { kind: "requestCancel", orderId: placed.id },
  [],
  "CancelReview",
  cancel,
);
const interrupted = { kind: "interrupted" } as const;
const recover = step("conversation", [conversationId], {
  conversationId,
  version: 1,
  state: "Ready",
  prompt: null,
  turns: [
    {
      turnId: id(300),
      requestId: id(200),
      text: "Show dinner",
      action: null,
      status: "unknown",
      assistantText: "",
      traces: [],
      error: null,
      orderId: null,
    },
  ],
});
const dropped: TurnInput = { requestId: id(200), text: "Show dinner" };
const credentials = { email: user.email, password: user.password };
export const scenarios = {
  M01: [
    step("session", [], { state: "anonymous" }),
    reject("signIn", [credentials], {
      kind: "auth",
      code: "invalid",
      message: "Check credentials",
    }),
    step("signUp", [credentials], { state: "verificationPending", email: user.email }),
    step("signIn", [credentials], { state: "authenticated", email: user.email }),
    reject("profile", [], err("PROFILE_REQUIRED", 90)),
    step(
      "addAddress",
      [{ label: "Home", city: "Bengaluru", lat: address.lat, lng: address.lng }, id(91)],
      address,
    ),
    step("saveProfile", [{ ...profile, version: 0 }], profile),
    step("profile", [], profile),
    step("signOut", [], undefined),
    step("signIn", [{ ...user, email: "second@example.invalid" }], {
      state: "authenticated",
      email: "second@example.invalid",
    }),
    step("cart", [], { ...empty, id: id(92), budgetPaise: null }),
  ],
  M02: [
    turn(
      0,
      "Suggest a vegetarian dish",
      [
        ...trace("view_cart", 1),
        ...trace("search_restaurants", 2),
        cart(empty),
        delta("Try "),
        delta("Mysore Masala Dosa."),
      ],
      "Browse",
      prompt,
    ),
  ],
  M02empty: [
    turn(
      0,
      "Dinner under ₹50",
      [...trace("search_restaurants", 2), cart(empty), delta("No matching dishes.")],
      "Browse",
    ),
  ],
  M02clarify: [turn(0, "Something nice", [], "Clarify", question)],
  M03: [
    turn(
      0,
      "Add Lemon Rice (Regular)",
      [...trace("add_to_cart", 1, "ALLERGEN_CONFLICT"), fail("ALLERGEN_CONFLICT", 0)],
      "Ready",
    ),
    step("cart", [], empty),
  ],
  M03budget: [
    standard,
    turn(
      1,
      { kind: "setQuantity", dishId: dosa.id, cartVersion: 1, quantity: 2 },
      [...trace("update_cart_item", 6, "BUDGET_EXCEEDED"), fail("BUDGET_EXCEEDED", 1)],
      "Editing",
      null,
      normal.ref,
    ),
    step("cart", [], one),
  ],
  M04: [
    standard,
    turn(
      1,
      "Swap for Idli Sambar",
      [...trace("swap_cart_item", 6), cart(swapped), ...trace("preview_order", 7)],
      "Review",
      review(swapped, 32),
      normal.ref,
    ),
    turn(
      2,
      { kind: "remove", dishId: idli.id, cartVersion: 2 },
      [...trace("remove_cart_item", 8), cart({ ...empty, version: 3 })],
      "Editing",
      null,
      id(32),
    ),
  ],
  M04quantity: [
    add({ ...one, budgetPaise: 300000 }, review({ ...one, budgetPaise: 300000 }, 30)),
    turn(
      1,
      { kind: "setQuantity", dishId: dosa.id, quantity: 2, cartVersion: 1 },
      [...trace("update_cart_item", 6), cart(two)],
      "Editing",
      null,
      normal.ref,
    ),
    turn(
      2,
      { kind: "review", cartVersion: 2 },
      [...trace("preview_order", 7)],
      "Review",
      review(two, 32),
    ),
  ],
  M05: [standard, turn(1, { kind: "first" }, success(placed, 50000), "Tracking", null, normal.ref)],
  M05decline: [standard, turn(1, { kind: "decline" }, [], "Editing", null, normal.ref)],
  M05expired: [
    standard,
    turn(1, { kind: "first" }, [fail("CONFIRMATION_EXPIRED", 1)], "Editing", null, normal.ref),
  ],
  M05stale: [
    standard,
    turn(1, { kind: "first" }, [fail("CART_CHANGED", 1)], "Editing", null, normal.ref),
    step("cart", [], swapped),
  ],
  M06: [
    add(six, high),
    turn(1, { kind: "first" }, [], "Extra", { ...high, kind: "extra", ref: id(33) }, high.ref),
    turn(2, { kind: "extra" }, success(office, 300000), "Tracking", null, id(33)),
  ],
  M07: [turn(0, "Show dinner", [fail("PROVIDER_UNAVAILABLE", 0)], "Ready")],
  M07lost: [
    step("turn", [dropped], [], interrupted),
    step("lookupTurn", [id(200)], { conversationId, turnId: id(300) }),
    recover,
  ],
  M07partial: [
    step(
      "turn",
      [dropped],
      [
        {
          type: "started",
          turnId: id(300),
          seq: 1,
          payload: { requestId: id(200), conversationId, version: 0 },
        },
      ],
      interrupted,
    ),
    recover,
  ],
  M08: [
    step("orders", [{}], { orders: [placed], nextCursor: null }),
    step("order", [placed.id], placed),
    step("events", [placed.id, 0], timeline.slice(0, 2), interrupted),
    step("events", [placed.id, 2], timeline.slice(2)),
  ],
  M08gap: [
    step(
      "events",
      [placed.id, 0],
      [...timeline.slice(0, 2), ...timeline.slice(1, 2), ...timeline.slice(3)],
    ),
  ],
  M08cancel: [
    cancelStart,
    turn(
      1,
      { kind: "confirmCancel" },
      [
        ...trace("cancel_order", 1),
        order({
          ...placed,
          status: "CANCELLED",
          events: [...timeline.slice(0, 2), { seq: 3, status: "CANCELLED", occurredAt: time(300) }],
        }),
      ],
      "Tracking",
      null,
      cancel.ref,
    ),
  ],
  M08late: [
    cancelStart,
    turn(
      1,
      { kind: "confirmCancel" },
      [...trace("cancel_order", 1, "TOO_LATE"), fail("TOO_LATE", 1)],
      "Tracking",
      null,
      cancel.ref,
    ),
  ],
  M09: [
    step("grants", [], { tokens: [] }),
    step("issueGrant", [], { ...grant, token: "INERT-FIXTURE-NOT-A-GRANT" }),
    step("grants", [], { tokens: [grant] }),
    step("revokeGrant", [grant.id], undefined),
    step("grants", [], { tokens: [] }),
    step("signOut", [], undefined),
  ],
} satisfies Record<string, Step[]>;
