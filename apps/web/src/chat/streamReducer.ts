import {
  Conversation,
  Frame,
  type Action,
  type ApiError,
  type Cart,
  type FirstPrompt,
  type Order,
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
  turnId: string | null;
  conversationId: string | null;
  startedVersion: number | null;
  startedReceived: boolean;
  doneReceived: boolean;
  lastSeq: number;
  acceptedBySeq: Record<number, Frame>;
  assistantText: string;
  traces: ToolTraceItem[];
  presentedPrompt: Prompt | null;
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
  turns: ChatTurnRecord[];
  activeTurn: ActiveStreamTurn | null;
  status: ChatLifecycleStatus;
  statusMessage: string | null;
  lastError: { code: string; message: string; retryable: boolean } | null;
  latestCart: Cart | null;
  latestOrder: Order | null;
  latestPreview: FirstPrompt | Extract<Prompt, { kind: "extra" }> | null;
  lastUncertainRequestId: string | null;
  restoring: boolean;
};

export type StreamFailureReason =
  | "invalid_frame"
  | "missing_started"
  | "unexpected_started"
  | "request_mismatch"
  | "conversation_mismatch"
  | "turn_mismatch"
  | "sequence_gap"
  | "conflicting_duplicate"
  | "duplicate_tool_call"
  | "unmatched_tool_finished"
  | "contradictory_terminal_prompt"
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
    turns: [],
    activeTurn: null,
    status: "idle",
    statusMessage: null,
    lastError: null,
    latestCart: null,
    latestOrder: null,
    latestPreview: null,
    lastUncertainRequestId: null,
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

export function beginActiveTurn(
  state: ChatStoreState,
  requestId: string,
  userText: string,
): ChatStoreState {
  return {
    ...state,
    status: "streaming",
    statusMessage: "Waiting for response…",
    lastError: null,
    lastUncertainRequestId: null,
    activeTurn: {
      localId: requestId,
      requestId,
      userText,
      turnId: null,
      conversationId: state.conversationId,
      startedVersion: state.version,
      startedReceived: false,
      doneReceived: false,
      lastSeq: 0,
      acceptedBySeq: {},
      assistantText: "",
      traces: [],
      presentedPrompt: null,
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

  // First frame must be started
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
      return {
        kind: "applied",
        state: {
          ...state,
          latestPreview: frame.payload.prompt,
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
      return {
        kind: "applied",
        state: {
          ...state,
          latestOrder: frame.payload.order,
          activeTurn: {
            ...active,
            lastSeq: frame.seq,
            acceptedBySeq: nextAccepted,
            orderId: frame.payload.order.id,
          },
        },
      };
    }

    case "error": {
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
      if (
        active.startedVersion !== null &&
        frame.payload.version < active.startedVersion
      ) {
        return {
          kind: "protocol_error",
          reason: "version_regression",
          message: "Done frame version regressed below started version.",
        };
      }
      if (
        frame.payload.outcome === "done" &&
        active.presentedPrompt !== null &&
        !deepEqual(active.presentedPrompt, frame.payload.prompt)
      ) {
        return {
          kind: "protocol_error",
          reason: "contradictory_terminal_prompt",
          message: "Presented prompt did not match the authoritative done prompt.",
        };
      }

      const committedTurn: ChatTurnRecord = {
        localId: active.localId,
        requestId: active.requestId,
        turnId: active.turnId,
        userText: active.userText,
        action: null,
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

      return {
        kind: "applied",
        ...(terminalError ? { terminalErrorCode: terminalError.code } : {}),
        state: {
          ...state,
          conversationId: frame.payload.conversationId,
          version: frame.payload.version,
          chatState: frame.payload.state,
          prompt: frame.payload.prompt,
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
  options?: { markRecovered?: boolean },
): ChatStoreState {
  const parsed = Conversation.safeParse(rawConversation);
  if (!parsed.success) {
    return {
      ...state,
      activeTurn: null,
      status: "unknown",
      statusMessage: "Could not verify recovered conversation structure.",
      restoring: false,
    };
  }
  const conv = parsed.data;

  // Never allow an older conversation snapshot to replace a newer one.
  if (
    state.conversationId === conv.conversationId &&
    state.version !== null &&
    conv.version < state.version
  ) {
    return {
      ...state,
      activeTurn: null,
      restoring: false,
    };
  }

  const hasPending = conv.turns.some((t) => t.status === "pending");
  const lastTurn = conv.turns.at(-1) ?? null;
  const hasUnknown = lastTurn?.status === "unknown";
  const mappedTurns = conv.turns.map((turn, idx) =>
    mapTurnView(turn, idx === conv.turns.length - 1, conv.prompt),
  );

  const nextStatus: ChatLifecycleStatus = hasPending || hasUnknown
    ? "unknown"
    : options?.markRecovered
      ? "recovered"
      : lastTurn?.status === "failed"
        ? "failed"
        : "idle";

  const lastError = lastTurn?.error
    ? {
        code: lastTurn.error.error.code,
        message: lastTurn.error.error.message,
        retryable: lastTurn.error.error.retryable,
      }
    : null;

  return {
    ...state,
    conversationId: conv.conversationId,
    version: conv.version,
    chatState: conv.state,
    prompt: hasPending ? null : conv.prompt,
    turns: mappedTurns,
    activeTurn: null,
    status: nextStatus,
    statusMessage:
      nextStatus === "unknown"
        ? "The server has not finalized this turn yet. Reconcile before sending another message."
        : nextStatus === "recovered"
          ? "Recovered authoritative conversation state."
          : null,
    lastError,
    lastUncertainRequestId:
      nextStatus === "unknown" ? (lastTurn?.requestId ?? state.lastUncertainRequestId) : null,
    restoring: false,
  };
}
