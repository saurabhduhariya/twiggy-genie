import {
  Conversation,
  Frame,
  Order,
  type Action,
  type ApiError,
  type Cart,
  type ExtraPrompt,
  type FirstPrompt,
  type Order as OrderType,
  type Prompt,
  type State as ChatState,
  type Tool,
  type ToolFinishedPayload,
  type TurnView,
} from "@twiggy/contracts";

export type ToolTraceItem = {
  callId: string;
  tool: Tool;
  status: "running" | "succeeded" | "failed";
  elapsedMs?: number;
  ok?: boolean;
  code?: string | null;
  summary?: string;
};

export type ChatTurnRecord = {
  localId: string;
  requestId: string;
  turnId: string | null;
  userText: string;
  action: Action | null;
  actionLabel?: string;
  status: "pending" | "done" | "failed" | "unknown";
  assistantText: string;
  traces: ToolTraceItem[];
  error: ApiError | null;
  orderId: string | null;
  promptSnapshot: Prompt | null;
};

export type ActiveStreamTurn = {
  localId: string;
  requestId: string;
  userText: string;
  action: Action | null;
  actionLabel?: string;
  targetOrderId: string | null;
  turnId: string | null;
  conversationId: string | null;
  submittedExpectedVersion: number;
  startedVersion: number | null;
  startedReceived: boolean;
  doneReceived: boolean;
  lastSeq: number;
  acceptedBySeq: Record<number, Frame>;
  assistantText: string;
  traces: ToolTraceItem[];
  presentedPrompt: Prompt | null;
  priorFirstPrompt: FirstPrompt | null;
  error: ApiError | null;
  orderId: string | null;
};

export type ChatLifecycleStatus =
  | "idle"
  | "streaming"
  | "recovering"
  | "recovered"
  | "failed"
  | "unknown";

export type ChatStoreState = {
  conversationId: string | null;
  version: number | null;
  chatState: ChatState;
  prompt: Prompt | null;
  promptInvalidatedReason: string | null;
  turns: ChatTurnRecord[];
  activeTurn: ActiveStreamTurn | null;
  status: ChatLifecycleStatus;
  statusMessage: string | null;
  lastError: { code: string; message: string; retryable: boolean } | null;
  lastActionKind: Action["kind"] | null;
  latestCart: Cart | null;
  latestOrder: OrderType | null;
  lastUncertainRequestId: string | null;
  lastUncertainTurnId: string | null;
  lastUncertainOrderId: string | null;
  lastSubmittedBeforeStarted: boolean;
  lastUncertainActionKind: Action["kind"] | null;
  restoring: boolean;
};

export type StreamFailureReason =
  | "invalid_frame"
  | "missing_started"
  | "unexpected_started"
  | "request_mismatch"
  | "conversation_mismatch"
  | "version_mismatch"
  | "turn_mismatch"
  | "sequence_gap"
  | "conflicting_duplicate"
  | "duplicate_tool_call"
  | "unmatched_tool_finished"
  | "unfinished_tools_at_done"
  | "invalid_prompt_frame"
  | "invalid_extra_stage"
  | "contradictory_terminal_prompt"
  | "error_request_mismatch"
  | "failed_turn_marked_done"
  | "version_regression"
  | "frame_after_done";

export type ReduceFrameResult =
  | { kind: "applied"; state: ChatStoreState; cart?: Cart; terminalErrorCode?: string }
  | { kind: "ignored_duplicate"; state: ChatStoreState }
  | { kind: "protocol_error"; reason: StreamFailureReason; message: string };

export function createInitialChatState(): ChatStoreState {
  return {
    conversationId: null,
    version: null,
    chatState: "Ready",
    prompt: null,
    promptInvalidatedReason: null,
    turns: [],
    activeTurn: null,
    status: "idle",
    statusMessage: null,
    lastError: null,
    lastActionKind: null,
    latestCart: null,
    latestOrder: null,
    lastUncertainRequestId: null,
    lastUncertainTurnId: null,
    lastUncertainOrderId: null,
    lastSubmittedBeforeStarted: false,
    lastUncertainActionKind: null,
    restoring: false,
  };
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => deepEqual(item, b[idx]));
  }
  if (typeof a === "object" && typeof b === "object") {
    const keysA = Object.keys(a as Record<string, unknown>);
    const keysB = Object.keys(b as Record<string, unknown>);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(
      (key) =>
        Object.hasOwn(b as Record<string, unknown>, key) &&
        deepEqual((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]),
    );
  }
  return false;
}

export function formatActionSummary(action: Action): string {
  switch (action.kind) {
    case "select":
      return `Add ${action.quantity}× ${action.dishId} to cart`;
    case "setQuantity":
      return `Set quantity of ${action.dishId} to ${action.quantity}`;
    case "remove":
      return `Remove ${action.dishId} from cart`;
    case "swap":
      return `Swap ${action.fromDishId} for ${action.toDishId}`;
    case "review":
      return "Review order for checkout";
    case "decline":
      return "Declined checkout review";
    case "first":
      return "Approved checkout review";
    case "extra":
      return "Confirmed high-value order";
    case "requestCancel":
      return "Requested order cancellation";
    case "confirmCancel":
      return "Confirmed order cancellation";
  }
}

export function beginActiveTurn(
  state: ChatStoreState,
  requestId: string,
  userText: string,
  options?: {
    action?: Action | null;
    actionLabel?: string;
    targetOrderId?: string | null;
    submittedExpectedVersion?: number;
  },
): ChatStoreState {
  const action = options?.action ?? null;
  const submittedExpectedVersion = options?.submittedExpectedVersion ?? state.version ?? 0;
  const priorFirstPrompt =
    action?.kind === "first" && state.prompt?.kind === "first" ? state.prompt : null;

  return {
    ...state,
    status: "streaming",
    statusMessage: "Waiting for response…",
    lastError: null,
    lastActionKind: action?.kind ?? null,
    lastUncertainRequestId: null,
    lastUncertainTurnId: null,
    lastUncertainOrderId: null,
    lastSubmittedBeforeStarted: true,
    lastUncertainActionKind: action?.kind ?? null,
    promptInvalidatedReason: null,
    activeTurn: {
      localId: requestId,
      requestId,
      userText,
      action,
      ...(options?.actionLabel ? { actionLabel: options.actionLabel } : {}),
      targetOrderId:
        options?.targetOrderId ??
        (action?.kind === "requestCancel" ? action.orderId : null),
      turnId: null,
      conversationId: state.conversationId,
      submittedExpectedVersion,
      startedVersion: null,
      startedReceived: false,
      doneReceived: false,
      lastSeq: 0,
      acceptedBySeq: {},
      assistantText: "",
      traces: [],
      presentedPrompt: null,
      priorFirstPrompt,
      error: null,
      orderId: null,
    },
  };
}

function mergeMonotonicCart(current: Cart | null, incoming: Cart): Cart {
  if (!current || incoming.id !== current.id || incoming.version >= current.version) {
    return incoming;
  }
  return current;
}

export function isPreviewPrompt(prompt: Prompt | null): prompt is FirstPrompt | ExtraPrompt {
  return prompt !== null && (prompt.kind === "first" || prompt.kind === "extra");
}

export function reduceStreamFrame(state: ChatStoreState, raw: unknown): ReduceFrameResult {
  const active = state.activeTurn;
  if (!active) {
    return {
      kind: "protocol_error",
      reason: "frame_after_done",
      message: "Received a stream frame with no active turn.",
    };
  }
  if (active.doneReceived) {
    return {
      kind: "protocol_error",
      reason: "frame_after_done",
      message: "Received a stream frame after turn completion.",
    };
  }

  const parsed = Frame.safeParse(raw);
  if (!parsed.success) {
    return {
      kind: "protocol_error",
      reason: "invalid_frame",
      message: "Received a malformed stream frame from the server.",
    };
  }
  const frame = parsed.data;

  // Duplicate check for seq <= lastSeq
  if (frame.seq <= active.lastSeq) {
    const previous = active.acceptedBySeq[frame.seq];
    if (previous && deepEqual(previous, frame)) {
      return { kind: "ignored_duplicate", state };
    }
    return {
      kind: "protocol_error",
      reason: "conflicting_duplicate",
      message: `Received a conflicting duplicate frame for sequence #${frame.seq}.`,
    };
  }

  // Contiguous sequence check
  if (frame.seq !== active.lastSeq + 1) {
    return {
      kind: "protocol_error",
      reason: "sequence_gap",
      message: `Expected stream sequence #${active.lastSeq + 1} but received #${frame.seq}.`,
    };
  }

  // First frame must be started and bound to submitted requestId, conversationId, and expectedVersion
  if (!active.startedReceived) {
    if (frame.type !== "started") {
      return {
        kind: "protocol_error",
        reason: "missing_started",
        message: "Stream sent an event before the required started frame.",
      };
    }
    if (frame.payload.requestId !== active.requestId) {
      return {
        kind: "protocol_error",
        reason: "request_mismatch",
        message: "Started frame requestId does not match the active request.",
      };
    }
    if (state.conversationId && frame.payload.conversationId !== state.conversationId) {
      return {
        kind: "protocol_error",
        reason: "conversation_mismatch",
        message: "Started frame conversationId does not match the active conversation.",
      };
    }
    if (frame.payload.version !== active.submittedExpectedVersion) {
      return {
        kind: "protocol_error",
        reason: "version_mismatch",
        message: `Started frame version ${frame.payload.version} did not match submitted version ${active.submittedExpectedVersion}.`,
      };
    }

    const nextActive: ActiveStreamTurn = {
      ...active,
      turnId: frame.turnId,
      conversationId: frame.payload.conversationId,
      startedVersion: frame.payload.version,
      startedReceived: true,
      lastSeq: frame.seq,
      acceptedBySeq: { ...active.acceptedBySeq, [frame.seq]: frame },
    };

    return {
      kind: "applied",
      state: {
        ...state,
        conversationId: frame.payload.conversationId,
        // Disable obsolete prompt actions once the server starts processing the new turn.
        prompt: null,
        lastSubmittedBeforeStarted: false,
        activeTurn: nextActive,
        statusMessage: "Genie is working on your request…",
      },
    };
  }

  // Subsequent frames must match turnId and cannot repeat started
  if (frame.turnId !== active.turnId) {
    return {
      kind: "protocol_error",
      reason: "turn_mismatch",
      message: "Received a frame for a different turnId than the active turn.",
    };
  }
  if (frame.type === "started") {
    return {
      kind: "protocol_error",
      reason: "unexpected_started",
      message: "Received a duplicate started frame.",
    };
  }

  const nextAccepted = { ...active.acceptedBySeq, [frame.seq]: frame };

  switch (frame.type) {
    case "tool_started": {
      if (active.traces.some((t) => t.callId === frame.payload.callId)) {
        return {
          kind: "protocol_error",
          reason: "duplicate_tool_call",
          message: `Duplicate tool_started for callId ${frame.payload.callId}.`,
        };
      }
      const nextTraces: ToolTraceItem[] = [
        ...active.traces,
        {
          callId: frame.payload.callId,
          tool: frame.payload.tool,
          status: "running",
        },
      ];
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            traces: nextTraces,
          },
          statusMessage: `Running ${frame.payload.tool.replaceAll("_", " ")}…`,
        },
      };
    }

    case "tool_finished": {
      const idx = active.traces.findIndex(
        (t) =>
          t.callId === frame.payload.callId &&
          t.tool === frame.payload.tool &&
          t.status === "running",
      );
      if (idx === -1) {
        return {
          kind: "protocol_error",
          reason: "unmatched_tool_finished",
          message: `tool_finished for ${frame.payload.tool} did not match a running tool_started call.`,
        };
      }
      const nextTraces = active.traces.map((t, i) =>
        i === idx
          ? {
              ...t,
              status: frame.payload.ok ? ("succeeded" as const) : ("failed" as const),
              elapsedMs: frame.payload.elapsedMs,
              ok: frame.payload.ok,
              code: frame.payload.code,
              summary: frame.payload.summary,
            }
          : t,
      );
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            traces: nextTraces,
          },
        },
      };
    }

    case "delta": {
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            assistantText: active.assistantText + frame.payload.text,
          },
        },
      };
    }

    case "cart": {
      const mergedCart = mergeMonotonicCart(state.latestCart, frame.payload.cart);
      return {
        kind: "applied",
        cart: mergedCart,
        state: {
          ...state,
          latestCart: mergedCart,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
          },
        },
      };
    }

    case "preview": {
      // Intermediate preview frames are recorded ONLY for terminal consistency checks.
      // They NEVER enable actionable checkout approval until finalized by an authoritative done frame.
      if (active.presentedPrompt !== null || frame.payload.prompt.ref === frame.turnId) {
        return {
          kind: "protocol_error",
          reason: "invalid_prompt_frame",
          message: "Received duplicate or invalid preview prompt frame in the same turn.",
        };
      }
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            presentedPrompt: frame.payload.prompt,
          },
        },
      };
    }

    case "question": {
      if (active.presentedPrompt !== null || frame.payload.prompt.ref === frame.turnId) {
        return {
          kind: "protocol_error",
          reason: "invalid_prompt_frame",
          message: "Received duplicate or invalid question prompt frame in the same turn.",
        };
      }
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            presentedPrompt: frame.payload.prompt,
          },
        },
      };
    }

    case "order": {
      const parsedOrder = Order.safeParse(frame.payload.order);
      if (!parsedOrder.success) {
        return {
          kind: "protocol_error",
          reason: "invalid_frame",
          message: "Received malformed order payload in stream.",
        };
      }
      const expectedOrderId =
        active.action?.kind === "requestCancel"
          ? active.action.orderId
          : active.targetOrderId;
      if (expectedOrderId && parsedOrder.data.id !== expectedOrderId) {
        return {
          kind: "protocol_error",
          reason: "conversation_mismatch",
          message: "Order result did not match the active order-management request.",
        };
      }
      return {
        kind: "applied",
        state: {
          ...state,
          latestOrder: parsedOrder.data,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            orderId: parsedOrder.data.id,
          },
        },
      };
    }

    case "error": {
      if (frame.payload.error.requestId !== active.requestId) {
        return {
          kind: "protocol_error",
          reason: "error_request_mismatch",
          message: "Error frame requestId does not match the active request.",
        };
      }
      return {
        kind: "applied",
        state: {
          ...state,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            error: frame.payload,
          },
        },
      };
    }

    case "done": {
      if (frame.payload.conversationId !== active.conversationId) {
        return {
          kind: "protocol_error",
          reason: "conversation_mismatch",
          message: "Done frame conversationId does not match started conversationId.",
        };
      }
      if (active.startedVersion === null || frame.payload.version !== active.startedVersion + 1) {
        return {
          kind: "protocol_error",
          reason: "version_mismatch",
          message: `Done frame version ${frame.payload.version} must equal started version + 1 (${(active.startedVersion ?? 0) + 1}).`,
        };
      }
      if (active.traces.some((t) => t.status === "running")) {
        return {
          kind: "protocol_error",
          reason: "unfinished_tools_at_done",
          message: "Done frame arrived while one or more tool calls were still running.",
        };
      }
      if (frame.payload.outcome === "done" && active.error !== null) {
        return {
          kind: "protocol_error",
          reason: "failed_turn_marked_done",
          message: "Done frame reported outcome 'done' after an error frame.",
        };
      }
      if (frame.payload.outcome === "done") {
        const expectedPresented =
          frame.payload.prompt?.kind === "recommend" ? null : frame.payload.prompt;
        if (!deepEqual(active.presentedPrompt, expectedPresented)) {
          return {
            kind: "protocol_error",
            reason: "contradictory_terminal_prompt",
            message: "Presented prompt did not match the authoritative done prompt.",
          };
        }
      }

      // High-value stage 2 safety check: when transitioning from first -> extra,
      // the second stage must correspond to the exact same preview and a distinct prompt ref.
      if (frame.payload.prompt?.kind === "extra" && active.priorFirstPrompt !== null) {
        const extra = frame.payload.prompt;
        if (
          extra.ref === active.priorFirstPrompt.ref ||
          !deepEqual(extra.preview, active.priorFirstPrompt.preview) ||
          !extra.preview.requiresExtra
        ) {
          return {
            kind: "protocol_error",
            reason: "invalid_extra_stage",
            message:
              "High-value second confirmation did not match the authoritative first-stage preview or reused its prompt reference.",
          };
        }
      }

      const committedTurn: ChatTurnRecord = {
        localId: active.localId,
        requestId: active.requestId,
        turnId: active.turnId,
        userText: active.userText,
        action: active.action,
        ...(active.actionLabel ? { actionLabel: active.actionLabel } : {}),
        status: frame.payload.outcome,
        assistantText: active.assistantText,
        traces: active.traces,
        error: active.error,
        orderId: active.orderId,
        promptSnapshot: frame.payload.prompt,
      };

      const nextStatus: ChatLifecycleStatus =
        frame.payload.outcome === "done"
          ? "idle"
          : frame.payload.outcome === "failed"
            ? "failed"
            : "unknown";

      const terminalError = active.error
        ? {
            code: active.error.error.code,
            message: active.error.error.message,
            retryable: active.error.error.retryable,
          }
        : null;

      // Sync latestCart if the authoritative done prompt carries a monotonic preview cart.
      const promptCart = isPreviewPrompt(frame.payload.prompt)
        ? mergeMonotonicCart(state.latestCart, frame.payload.prompt.preview.cart)
        : state.latestCart;

      return {
        kind: "applied",
        ...(promptCart && promptCart !== state.latestCart ? { cart: promptCart } : {}),
        ...(terminalError ? { terminalErrorCode: terminalError.code } : {}),
        state: {
          ...state,
          conversationId: frame.payload.conversationId,
          version: frame.payload.version,
          chatState: frame.payload.state,
          prompt: frame.payload.prompt,
          latestCart: promptCart,
          turns: [...state.turns, committedTurn],
          activeTurn: null,
          status: nextStatus,
          statusMessage:
            nextStatus === "idle"
              ? null
              : nextStatus === "failed"
                ? (terminalError?.message ?? "Request failed.")
                : "Request outcome is unknown. Reconcile before continuing.",
          lastError: terminalError,
          lastUncertainRequestId: nextStatus === "unknown" ? active.requestId : null,
          lastUncertainTurnId: nextStatus === "unknown" ? active.turnId : null,
          lastUncertainOrderId:
            nextStatus === "unknown" ? (active.orderId ?? active.targetOrderId) : null,
          lastSubmittedBeforeStarted: false,
          lastUncertainActionKind:
            nextStatus === "unknown" ? (active.action?.kind ?? state.lastUncertainActionKind) : null,
        },
      };
    }
  }
}

function mapTrace(trace: ToolFinishedPayload): ToolTraceItem {
  return {
    callId: trace.callId,
    tool: trace.tool,
    status: trace.ok ? "succeeded" : "failed",
    elapsedMs: trace.elapsedMs,
    ok: trace.ok,
    code: trace.code,
    summary: trace.summary,
  };
}

function mapTurnView(view: TurnView, isLatest: boolean, currentPrompt: Prompt | null): ChatTurnRecord {
  return {
    localId: view.turnId,
    requestId: view.requestId,
    turnId: view.turnId,
    userText: view.text,
    action: view.action,
    ...(view.action ? { actionLabel: formatActionSummary(view.action) } : {}),
    status: view.status,
    assistantText: view.assistantText,
    traces: view.traces.map(mapTrace),
    error: view.error,
    orderId: view.orderId,
    promptSnapshot: isLatest ? currentPrompt : null,
  };
}

export function applyRecoveredConversation(
  state: ChatStoreState,
  rawConversation: unknown,
  options?: {
    markRecovered?: boolean;
    expectedConversationId?: string | null;
    expectedRequestId?: string | null;
    expectedTurnId?: string | null;
    nowMs?: number;
  },
): ChatStoreState {
  const parsed = Conversation.safeParse(rawConversation);
  if (!parsed.success) {
    return {
      ...state,
      activeTurn: null,
      prompt: null,
      status: "unknown",
      statusMessage: "Could not verify recovered conversation structure.",
      restoring: false,
    };
  }
  const conv = parsed.data;

  // Verify recovered conversation identity when an expected conversationId is known.
  if (options?.expectedConversationId && conv.conversationId !== options.expectedConversationId) {
    return {
      ...state,
      activeTurn: null,
      prompt: null,
      status: "unknown",
      statusMessage:
        "Recovered conversation ID did not match the expected conversation. Reconcile before continuing.",
      restoring: false,
    };
  }

  const expectedTurn =
    options?.expectedRequestId === null || options?.expectedRequestId === undefined
      ? null
      : (conv.turns.find((turn) => turn.requestId === options.expectedRequestId) ?? null);
  const expectedTurnMatches =
    expectedTurn !== null &&
    (!options?.expectedTurnId || expectedTurn.turnId === options.expectedTurnId);
  if (options?.expectedRequestId && !expectedTurnMatches) {
    return {
      ...state,
      activeTurn: null,
      prompt: null,
      status: "unknown",
      statusMessage:
        "The server snapshot does not contain the original request and turn. Reconcile before continuing.",
      lastUncertainRequestId: options.expectedRequestId,
      lastUncertainTurnId: options.expectedTurnId ?? state.lastUncertainTurnId,
      restoring: false,
    };
  }

  // Never allow an older conversation snapshot to replace a newer one.
  if (
    state.conversationId === conv.conversationId &&
    state.version !== null &&
    conv.version < state.version
  ) {
    const uncertainRequestId =
      options?.expectedRequestId ?? state.lastUncertainRequestId ?? null;
    if (!uncertainRequestId) return state;
    return {
      ...state,
      activeTurn: null,
      prompt: null,
      status: "unknown",
      statusMessage: "The server returned an older conversation snapshot. Reconcile before continuing.",
      lastUncertainRequestId: uncertainRequestId,
      lastUncertainTurnId: options?.expectedTurnId ?? state.lastUncertainTurnId,
      restoring: false,
    };
  }

  const hasPending = conv.turns.some((t) => t.status === "pending");
  const lastTurn = conv.turns.at(-1) ?? null;
  const targetTurn = expectedTurn ?? lastTurn;
  const hasUnknown = targetTurn?.status === "unknown";
  const missingExpectedRequest = Boolean(options?.expectedRequestId && !expectedTurnMatches);
  const unresolvedTargetTurn =
    Boolean(options?.expectedRequestId) &&
    (targetTurn?.status === "pending" || targetTurn?.status === "unknown");

  const mappedTurns = conv.turns.map((turn, idx) =>
    mapTurnView(turn, idx === conv.turns.length - 1, conv.prompt),
  );

  // Restored conversations must NEVER re-enable an expired or cart-stale checkout preview prompt.
  let effectivePrompt = hasPending || unresolvedTargetTurn || missingExpectedRequest ? null : conv.prompt;
  let promptInvalidatedReason = state.promptInvalidatedReason;
  if (isPreviewPrompt(effectivePrompt)) {
    const nowMs = options?.nowMs;
    const isExpired =
      nowMs !== undefined && Date.parse(effectivePrompt.preview.expiresAt) <= nowMs;
    const isCartStale =
      state.latestCart !== null &&
      state.latestCart.id === effectivePrompt.preview.cart.id &&
      state.latestCart.version > effectivePrompt.preview.cart.version;
    if (isExpired || isCartStale) {
      effectivePrompt = null;
      promptInvalidatedReason = isExpired
        ? "This restored checkout review has expired. Request a fresh review before approving."
        : "Your cart changed after this checkout review was generated. Request a fresh review.";
    }
  }

  const nextStatus: ChatLifecycleStatus =
    hasPending || hasUnknown || unresolvedTargetTurn || missingExpectedRequest
      ? "unknown"
      : options?.markRecovered
        ? "recovered"
        : targetTurn?.status === "failed"
          ? "failed"
          : "idle";

  const lastError = targetTurn?.error
    ? {
        code: targetTurn.error.error.code,
        message: targetTurn.error.error.message,
        retryable: targetTurn.error.error.retryable,
      }
    : null;

  const syncedCart =
    !hasPending && !unresolvedTargetTurn && !missingExpectedRequest && isPreviewPrompt(effectivePrompt)
      ? mergeMonotonicCart(state.latestCart, effectivePrompt.preview.cart)
      : state.latestCart;

  return {
    ...state,
    conversationId: conv.conversationId,
    version: conv.version,
    chatState: conv.state,
    prompt: effectivePrompt,
    promptInvalidatedReason,
    latestCart: syncedCart,
    turns: mappedTurns,
    activeTurn: null,
    status: nextStatus,
    statusMessage:
      missingExpectedRequest
        ? "The server snapshot does not include your last request yet. Reconcile before submitting another request."
        : nextStatus === "unknown"
          ? "The server has not finalized this turn yet. Reconcile before sending another message."
          : nextStatus === "recovered"
            ? "Recovered authoritative conversation state."
            : null,
    lastError,
    lastActionKind: targetTurn?.action?.kind ?? null,
    lastUncertainRequestId:
      nextStatus === "unknown"
        ? (options?.expectedRequestId ?? targetTurn?.requestId ?? state.lastUncertainRequestId)
        : null,
    lastUncertainTurnId:
      nextStatus === "unknown"
        ? (options?.expectedTurnId ?? targetTurn?.turnId ?? state.lastUncertainTurnId)
        : null,
    lastUncertainOrderId:
      nextStatus === "unknown"
        ? (targetTurn?.orderId ?? state.lastUncertainOrderId)
        : null,
    lastSubmittedBeforeStarted: missingExpectedRequest ? state.lastSubmittedBeforeStarted : false,
    lastUncertainActionKind: nextStatus === "unknown" ? state.lastUncertainActionKind : null,
    restoring: false,
  };
}
