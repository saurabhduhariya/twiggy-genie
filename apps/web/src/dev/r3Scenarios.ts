import type { Frame, Prompt } from "@twiggy/contracts";
import {
  conversationId,
  dosa,
  empty,
  id,
  now,
  one,
  profile,
  restaurant,
  scenarios,
  step,
  validateScript,
  type Step,
} from "@twiggy/contracts/fixtures";
import type { ChatExamplePrompt } from "../chat/ChatWorkspace";
import { INERT_DEMO_USER } from "./r2Scenarios";

export type R3ScenarioId =
  | "r3-m02"
  | "r3-m02-empty"
  | "r3-m02-clarify"
  | "r3-m03-allergen"
  | "r3-m03-budget"
  | "r3-m07-provider"
  | "r3-m07-lost"
  | "r3-m07-partial"
  | "r3-restore";

const authPrefix: readonly Step[] = [
  step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
  step("profile", [], profile),
  step("cart", [], empty),
];

const clarifyRef = id(8);
const clarifyReplyRecommend: Prompt = {
  kind: "recommend",
  ref: id(41),
  candidates: [{ restaurant, dish: dosa }],
  cartVersion: 0,
};

const clarifyFollowUpFrames: Frame[] = [
  {
    type: "started",
    turnId: id(301),
    seq: 1,
    payload: { conversationId, requestId: id(201), version: 1 },
  },
  {
    type: "tool_started",
    turnId: id(301),
    seq: 2,
    payload: { callId: id(401), tool: "search_restaurants" },
  },
  {
    type: "tool_finished",
    turnId: id(301),
    seq: 3,
    payload: {
      callId: id(401),
      tool: "search_restaurants",
      elapsedMs: 14,
      ok: true,
      code: null,
      summary: "Found 1 South Indian vegetarian dish",
    },
  },
  {
    type: "cart",
    turnId: id(301),
    seq: 4,
    payload: { cart: empty },
  },
  {
    type: "delta",
    turnId: id(301),
    seq: 5,
    payload: { text: "Here is a South Indian option: Mysore Masala Dosa." },
  },
  {
    type: "done",
    turnId: id(301),
    seq: 6,
    payload: {
      conversationId,
      version: 2,
      state: "Browse",
      outcome: "done",
      prompt: clarifyReplyRecommend,
    },
  },
];

const budgetConflictFrames: Frame[] = [
  {
    type: "started",
    turnId: id(302),
    seq: 1,
    payload: { conversationId, requestId: id(202), version: 0 },
  },
  {
    type: "tool_started",
    turnId: id(302),
    seq: 2,
    payload: { callId: id(402), tool: "add_to_cart" },
  },
  {
    type: "tool_finished",
    turnId: id(302),
    seq: 3,
    payload: {
      callId: id(402),
      tool: "add_to_cart",
      elapsedMs: 11,
      ok: false,
      code: "BUDGET_EXCEEDED",
      summary: "Order total exceeds your ₹500 budget cap",
    },
  },
  {
    type: "error",
    turnId: id(302),
    seq: 4,
    payload: {
      error: {
        code: "BUDGET_EXCEEDED",
        message: "Adding two dishes would exceed your ₹500 budget cap.",
        retryable: false,
        requestId: id(202),
      },
    },
  },
  {
    type: "done",
    turnId: id(302),
    seq: 5,
    payload: {
      conversationId,
      version: 1,
      state: "Editing",
      outcome: "failed",
      prompt: null,
    },
  },
];

export const r3Scenarios: Record<R3ScenarioId, readonly Step[]> = {
  "r3-m02": [...authPrefix, ...scenarios.M02],
  "r3-m02-empty": [...authPrefix, ...scenarios.M02empty],
  "r3-m02-clarify": [
    ...authPrefix,
    ...scenarios.M02clarify,
    step(
      "turn",
      [
        {
          requestId: id(201),
          text: "South Indian",
          conversationId,
          expectedVersion: 1,
          replyTo: clarifyRef,
        },
      ],
      clarifyFollowUpFrames,
    ),
  ],
  "r3-m03-allergen": [...authPrefix, ...scenarios.M03],
  "r3-m03-budget": [
    ...authPrefix,
    step(
      "turn",
      [{ requestId: id(202), text: "Add two Mysore Masala Dosas" }],
      budgetConflictFrames,
    ),
    step("cart", [], one),
  ],
  "r3-m07-provider": [...authPrefix, ...scenarios.M07],
  "r3-m07-lost": [...authPrefix, ...scenarios.M07lost],
  "r3-m07-partial": [...authPrefix, ...scenarios.M07partial],
  "r3-restore": [
    ...authPrefix,
    step("conversation", [conversationId], {
      conversationId,
      version: 1,
      state: "Browse",
      prompt: clarifyReplyRecommend,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Suggest a vegetarian dish",
          action: null,
          status: "done",
          assistantText: "Try Mysore Masala Dosa.",
          traces: [
            {
              callId: id(101),
              tool: "search_restaurants",
              elapsedMs: 12,
              ok: true,
              code: null,
              summary: "search_restaurants ok",
            },
          ],
          error: null,
          orderId: null,
        },
      ],
    }),
    step("cart", [], empty),
  ],
};

// Validate every R3 dev scenario against the frozen shared schemas on load.
for (const script of Object.values(r3Scenarios)) {
  validateScript(script, now);
}

export const R3_RESTORE_CONVERSATION_ID = conversationId;

export const R3_SCENARIO_OPTIONS: readonly {
  id: R3ScenarioId;
  label: string;
  examples: readonly ChatExamplePrompt[];
}[] = [
  {
    id: "r3-m02",
    label: "R3 · M02 Recommendation",
    examples: [{ label: "Suggest a vegetarian dish", text: "Suggest a vegetarian dish" }],
  },
  {
    id: "r3-m02-empty",
    label: "R3 · M02 Empty results",
    examples: [{ label: "Dinner under ₹50", text: "Dinner under ₹50" }],
  },
  {
    id: "r3-m02-clarify",
    label: "R3 · M02 Clarification",
    examples: [
      { label: "Something nice", text: "Something nice" },
      { label: "South Indian (follow-up)", text: "South Indian" },
    ],
  },
  {
    id: "r3-m03-allergen",
    label: "R3 · M03 Allergen conflict",
    examples: [{ label: "Add Lemon Rice (Regular)", text: "Add Lemon Rice (Regular)" }],
  },
  {
    id: "r3-m03-budget",
    label: "R3 · M03 Budget conflict",
    examples: [{ label: "Add two Mysore Masala Dosas", text: "Add two Mysore Masala Dosas" }],
  },
  {
    id: "r3-m07-provider",
    label: "R3 · M07 Provider error",
    examples: [{ label: "Show dinner", text: "Show dinner" }],
  },
  {
    id: "r3-m07-lost",
    label: "R3 · M07 Lost started recovery",
    examples: [{ label: "Show dinner", text: "Show dinner" }],
  },
  {
    id: "r3-m07-partial",
    label: "R3 · M07 Partial stream recovery",
    examples: [{ label: "Show dinner", text: "Show dinner" }],
  },
  {
    id: "r3-restore",
    label: "R3 · Restore /chat/:id",
    examples: [{ label: "Suggest a vegetarian dish", text: "Suggest a vegetarian dish" }],
  },
];

export const R3_EMPTY_CART = empty;
