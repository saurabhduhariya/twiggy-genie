import type { Order } from "@twiggy/contracts";
import {
  conversationId,
  empty,
  id,
  now,
  placed,
  profile,
  reject,
  scenarios,
  step,
  timeline,
  validateScript,
  type Step,
} from "@twiggy/contracts/fixtures";
import { INERT_DEMO_USER } from "./r2Scenarios";

export type R5ScenarioId =
  | "r5-orders"
  | "r5-gap-recovery"
  | "r5-cancel"
  | "r5-cancel-decline"
  | "r5-cancel-other-order"
  | "r5-too-late"
  | "r5-mcp"
  | "r5-mcp-expired-error";

const authPrefix: readonly Step[] = [
  step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
  step("profile", [], profile),
  step("cart", [], empty),
];

function orderAtSeq(seq: number): Order {
  const lastEvent = timeline.find((event) => event.seq === seq);
  if (!lastEvent) throw new Error(`Missing M08 status event ${seq}.`);
  return { ...placed, status: lastEvent.status, events: timeline.slice(0, seq) };
}

function ordersHistoryScenario(): Step[] {
  return [
    ...authPrefix,
    step("orders", [{ limit: 20 }], {
      orders: [placed],
      nextCursor: "m08-older-page",
    }),
    // Deliberate overlap verifies UI deduplication across cursor pages.
    step("orders", [{ cursor: "m08-older-page", limit: 20 }], {
      orders: [placed],
      nextCursor: null,
    }),
    step("order", [placed.id], placed),
    step("events", [placed.id, 1], timeline.slice(1, 2), { kind: "interrupted" }),
    step("order", [placed.id], orderAtSeq(2)),
    step("events", [placed.id, 2], timeline.slice(2)),
  ];
}

function gapRecoveryScenario(): Step[] {
  const firstRecoveredEvent = timeline.find((event) => event.seq === 3);
  if (!firstRecoveredEvent) throw new Error("M08 sequence-gap fixture is incomplete.");
  return [
    ...authPrefix,
    step("order", [placed.id], placed),
    // First delivery skips seq 2. M08 recovery reads the authoritative snapshot at seq 3.
    step("events", [placed.id, 1], [firstRecoveredEvent]),
    step("order", [placed.id], orderAtSeq(3)),
    step("events", [placed.id, 3], timeline.slice(3)),
  ];
}

function cancellationScenario(base: readonly Step[]): Step[] {
  const cancelFlow = base === scenarios.M08cancel ? scenarios.M08cancel : scenarios.M08late;
  const steps = cancelFlow.slice();
  const [requestCancel, confirmCancel] = steps;
  if (!requestCancel || !confirmCancel) throw new Error("M08 cancellation fixture is incomplete.");

  const scenario: Step[] = [
    ...authPrefix,
    step("order", [placed.id], placed),
    // A short disconnected stream leaves the detail view available for the explicit user action.
    step("events", [placed.id, 1], [], { kind: "interrupted" }),
    requestCancel,
    confirmCancel,
  ];
  if (base === scenarios.M08late) {
    scenario.push(step("order", [placed.id], orderAtSeq(3)));
  }
  return scenario;
}

function cancellationDeclineScenario(): Step[] {
  const requestCancel = scenarios.M08cancel[0];
  if (requestCancel?.op !== "turn") {
    throw new Error("M08 cancellation prompt fixture is incomplete.");
  }
  const declineRequestId = id(202);
  const declineTurnId = id(302);
  return [
    ...authPrefix,
    step("order", [placed.id], placed),
    step("events", [placed.id, 1], [], { kind: "interrupted" }),
    requestCancel,
    step(
      "turn",
      [
        {
          requestId: declineRequestId,
          conversationId,
          expectedVersion: 1,
          action: { kind: "decline" },
          text: "",
          replyTo: id(7),
        },
      ],
      [
        {
          type: "started",
          payload: { requestId: declineRequestId, conversationId, version: 1 },
          turnId: declineTurnId,
          seq: 1,
        },
        {
          type: "done",
          payload: { conversationId, version: 2, state: "Tracking", prompt: null, outcome: "done" },
          turnId: declineTurnId,
          seq: 2,
        },
      ],
    ),
  ];
}

function crossOrderCancellationScenario(): Step[] {
  const requestCancel = scenarios.M08cancel[0];
  if (requestCancel?.op !== "turn") {
    throw new Error("M08 cancellation prompt fixture is incomplete.");
  }
  const otherOrder: Order = {
    ...placed,
    id: id(9),
    restaurant: { ...placed.restaurant, name: "Chaat Hub 2" },
    placedAt: placed.placedAt,
  };
  return [
    ...authPrefix,
    step("order", [placed.id], placed),
    step("events", [placed.id, 1], [], { kind: "interrupted" }),
    requestCancel,
    step("orders", [{ limit: 20 }], {
      orders: [otherOrder, placed],
      nextCursor: null,
    }),
    step("order", [otherOrder.id], otherOrder),
    step("events", [otherOrder.id, 1], [], { kind: "interrupted" }),
  ];
}

export const r5Scenarios: Record<R5ScenarioId, Step[]> = {
  "r5-orders": ordersHistoryScenario(),
  "r5-gap-recovery": gapRecoveryScenario(),
  "r5-cancel": cancellationScenario(scenarios.M08cancel),
  "r5-cancel-decline": cancellationDeclineScenario(),
  "r5-cancel-other-order": crossOrderCancellationScenario(),
  "r5-too-late": cancellationScenario(scenarios.M08late),
  "r5-mcp": [...authPrefix, ...scenarios.M09],
  "r5-mcp-expired-error": [
    ...authPrefix,
    step("grants", [], {
      tokens: [
        {
          id: id(4),
          expiresAt: new Date(now - 86_400_000).toISOString(),
        },
      ],
    }),
    reject("issueGrant", [], { kind: "offline" }),
    step("grants", [], { tokens: [] }),
  ],
};

for (const script of Object.values(r5Scenarios)) validateScript(script, now);

export const R5_SCENARIO_OPTIONS: {
  id: R5ScenarioId;
  label: string;
}[] = [
  { id: "r5-orders", label: "R5 · M08 history, pagination & live delivery" },
  { id: "r5-gap-recovery", label: "R5 · M08 missing event & cursor recovery" },
  { id: "r5-cancel", label: "R5 · M08 explicit order cancellation" },
  { id: "r5-cancel-decline", label: "R5 · M08 keep order after review" },
  { id: "r5-cancel-other-order", label: "R5 · M08 cancellation stays order-bound" },
  { id: "r5-too-late", label: "R5 · M08 late cancellation rejected" },
  { id: "r5-mcp", label: "R5 · M09 grants, token & revocation" },
  { id: "r5-mcp-expired-error", label: "R5 · M09 expired grant & request failure" },
];
