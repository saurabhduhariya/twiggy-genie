import {
  TurnInput,
  type Cart,
  type TwiggyTransport,
} from "@twiggy/contracts";
import { isAbortedError, normalizeError } from "../auth/errors";
import {
  applyRecoveredConversation,
  beginActiveTurn,
  createInitialChatState,
  reduceStreamFrame,
  type ChatStoreState,
} from "./streamReducer";

const CART_RECONCILE_ERROR_CODES = new Set([
  "ALLERGEN_CONFLICT",
  "BUDGET_EXCEEDED",
  "CART_CHANGED",
  "CONFIRMATION_EXPIRED",
]);

export type ChatControllerOptions = {
  transport: TwiggyTransport;
  createId: () => string;
  sessionGeneration: number;
  onCartSnapshot?: (cart: Cart, generation: number) => void;
  onConversationId?: (conversationId: string) => void;
  pollDelayMs?: number;
  maxLookupAttempts?: number;
  maxPendingPolls?: number;
};

export type SendTextResult =
  | { ok: true }
  | { ok: false; preserveDraft: boolean; error: string };

export type ChatController = {
  getSnapshot: () => ChatStoreState;
  subscribe: (listener: () => void) => () => void;
  sendText: (rawText: string) => Promise<SendTextResult>;
  stopWaiting: () => void;
  reconcile: () => Promise<void>;
  restoreConversation: (conversationId: string) => Promise<void>;
  invalidatePendingPrompt: () => void;
  dispose: () => void;
};

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject({ kind: "aborted" });
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject({ kind: "aborted" });
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export function createChatController(options: ChatControllerOptions): ChatController {
  const {
    transport,
    createId,
    sessionGeneration,
    onCartSnapshot,
    onConversationId,
    pollDelayMs = 150,
    maxLookupAttempts = 3,
    maxPendingPolls = 3,
  } = options;

  let state: ChatStoreState = createInitialChatState();
  let disposed = false;
  let activeOpId = 0;
  let activeAbort: AbortController | null = null;
  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function getState(): ChatStoreState {
    return state;
  }

  function setState(next: ChatStoreState) {
    if (disposed) return;
    state = next;
    emit();
  }

  function isCurrent(opId: number): boolean {
    return !disposed && opId === activeOpId;
  }

  function abortCurrent() {
    activeAbort?.abort();
    activeAbort = null;
  }

  async function reconcileConversation(
    opId: number,
    knownConversationId: string | null,
    requestId: string | null,
  ): Promise<void> {
    if (!isCurrent(opId)) return;

    setState({
      ...state,
      activeTurn: null,
      prompt: null,
      status: "recovering",
      statusMessage: "Recovering authoritative conversation state…",
      lastUncertainRequestId: requestId ?? state.lastUncertainRequestId,
    });

    const controller = new AbortController();
    activeAbort = controller;

    try {
      let targetConversationId = knownConversationId ?? state.conversationId;

      // If started was not received, resolve conversationId via lookupTurn(requestId)
      // with bounded polling on transient NOT_FOUND.
      if (!targetConversationId && requestId) {
        for (let attempt = 0; attempt < maxLookupAttempts; attempt++) {
          if (!isCurrent(opId)) return;
          try {
            const receipt = await transport.lookupTurn(requestId, controller.signal);
            if (!isCurrent(opId)) return;
            targetConversationId = receipt.conversationId;
            break;
          } catch (err) {
            if (!isCurrent(opId) || isAbortedError(err)) return;
            const norm = normalizeError(err);
            const isTransientNotFound =
              norm.kind === "api" && norm.code === "NOT_FOUND" && attempt + 1 < maxLookupAttempts;
            if (isTransientNotFound) {
              await sleep(pollDelayMs, controller.signal);
              continue;
            }
            setState({
              ...state,
              activeTurn: null,
              status: "unknown",
              statusMessage:
                "Request outcome is unknown. We could not confirm whether the server accepted it. Use Reconcile to check again.",
              lastError: {
                code: norm.kind === "api" ? norm.code : "RECOVERY_UNRESOLVED",
                message: norm.message,
                retryable: true,
              },
              lastUncertainRequestId: requestId,
            });
            return;
          }
        }
      }

      if (!targetConversationId) {
        setState({
          ...state,
          activeTurn: null,
          status: "unknown",
          statusMessage:
            "Request outcome is unknown. Reconcile before sending another message.",
          lastUncertainRequestId: requestId ?? state.lastUncertainRequestId,
        });
        return;
      }

      // Fetch authoritative conversation with bounded polling while any turn is pending.
      for (let poll = 0; poll < maxPendingPolls; poll++) {
        if (!isCurrent(opId)) return;
        const conv = await transport.conversation(targetConversationId, controller.signal);
        if (!isCurrent(opId)) return;

        const hasPending = conv.turns.some((t) => t.status === "pending");
        const nextState = applyRecoveredConversation(state, conv, {
          markRecovered: !hasPending,
        });
        setState(nextState);
        onConversationId?.(conv.conversationId);

        if (!hasPending) {
          return;
        }
        if (poll + 1 < maxPendingPolls) {
          await sleep(pollDelayMs, controller.signal);
        }
      }
    } catch (err) {
      if (!isCurrent(opId) || isAbortedError(err)) return;
      const norm = normalizeError(err);
      setState({
        ...state,
        activeTurn: null,
        status: "unknown",
        statusMessage:
          "Could not finish recovering conversation state. Use Reconcile before sending another message.",
        lastError: {
          code: norm.kind === "api" ? norm.code : "RECOVERY_FAILED",
          message: norm.message,
          retryable: true,
        },
        lastUncertainRequestId: requestId ?? state.lastUncertainRequestId,
      });
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  async function reconcileCartAfterConflict(opId: number) {
    if (!isCurrent(opId)) return;
    const controller = new AbortController();
    activeAbort = controller;
    try {
      const cart = await transport.cart(controller.signal);
      if (!isCurrent(opId)) return;
      setState({
        ...state,
        latestCart:
          !state.latestCart ||
          cart.id !== state.latestCart.id ||
          cart.version >= state.latestCart.version
            ? cart
            : state.latestCart,
      });
      onCartSnapshot?.(cart, sessionGeneration);
    } catch {
      // Cart refresh failure must not hide the authoritative turn error.
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  return {
    getSnapshot() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async sendText(rawText: string): Promise<SendTextResult> {
      if (disposed) {
        return { ok: false, preserveDraft: true, error: "Session is no longer active." };
      }

      if (
        state.status === "streaming" ||
        state.status === "recovering" ||
        state.status === "unknown" ||
        state.activeTurn !== null
      ) {
        return {
          ok: false,
          preserveDraft: true,
          error:
            state.status === "unknown"
              ? "Reconcile the uncertain turn before sending another message."
              : "Wait for the current response to finish before sending another message.",
        };
      }

      const trimmed = rawText.trim();
      if (trimmed.length === 0) {
        return {
          ok: false,
          preserveDraft: true,
          error: "Enter a message between 1 and 2,000 characters.",
        };
      }
      if (trimmed.length > 2000) {
        return {
          ok: false,
          preserveDraft: true,
          error: "Messages must be 2,000 characters or fewer.",
        };
      }

      const requestId = createId();
      const payload: Record<string, unknown> = {
        requestId,
        text: trimmed,
      };
      if (state.conversationId !== null && state.version !== null) {
        payload.conversationId = state.conversationId;
        payload.expectedVersion = state.version;
        if (state.prompt !== null) {
          payload.replyTo = state.prompt.ref;
        }
      }

      const validated = TurnInput.safeParse(payload);
      if (!validated.success) {
        return {
          ok: false,
          preserveDraft: true,
          error:
            trimmed.length === 0
              ? "Enter a message between 1 and 2,000 characters."
              : "Messages must be 2,000 characters or fewer.",
        };
      }

      const opId = ++activeOpId;
      const controller = new AbortController();
      activeAbort = controller;

      setState(beginActiveTurn(state, requestId, trimmed));

      let sawDone = false;
      let terminalErrorCode: string | undefined;

      try {
        const stream = transport.turn(validated.data, controller.signal);
        for await (const rawFrame of stream) {
          if (!isCurrent(opId)) return { ok: false, preserveDraft: false, error: "" };

          const result = reduceStreamFrame(getState(), rawFrame);
          if (result.kind === "ignored_duplicate") {
            continue;
          }
          if (result.kind === "protocol_error") {
            abortCurrent();
            const cur = getState();
            const knownConvId = cur.activeTurn?.conversationId ?? cur.conversationId;
            await reconcileConversation(opId, knownConvId, requestId);
            return { ok: true };
          }

          setState(result.state);
          if (result.cart) {
            onCartSnapshot?.(result.cart, sessionGeneration);
          }
          if (result.state.conversationId && !sawDone) {
            onConversationId?.(result.state.conversationId);
          }
          if (result.state.activeTurn === null) {
            sawDone = true;
            terminalErrorCode = result.terminalErrorCode;
          }
        }

        if (!isCurrent(opId)) return { ok: false, preserveDraft: false, error: "" };

        if (!sawDone) {
          // EOF without done frame -> reconcile using documented read path (never replay POST).
          const cur = getState();
          const knownConvId = cur.activeTurn?.conversationId ?? cur.conversationId;
          await reconcileConversation(opId, knownConvId, requestId);
          return { ok: true };
        }

        if (terminalErrorCode && CART_RECONCILE_ERROR_CODES.has(terminalErrorCode)) {
          await reconcileCartAfterConflict(opId);
        }

        return { ok: true };
      } catch (err) {
        if (!isCurrent(opId) || isAbortedError(err)) {
          return { ok: false, preserveDraft: false, error: "" };
        }

        const norm = normalizeError(err);
        const cur = getState();
        const startedReceived = Boolean(cur.activeTurn?.startedReceived);
        const knownConvId = cur.activeTurn?.conversationId ?? cur.conversationId;

        // Pre-stream HTTP conflict codes that require read reconciliation, never POST replay.
        if (norm.kind === "api" && norm.code === "TURN_ALREADY_ACCEPTED") {
          await reconcileConversation(opId, knownConvId, requestId);
          return { ok: true };
        }
        if (
          norm.kind === "api" &&
          (norm.code === "TURN_BUSY" || norm.code === "VERSION_CONFLICT") &&
          knownConvId
        ) {
          await reconcileConversation(opId, knownConvId, requestId);
          return { ok: true };
        }

        // Stream interrupted (EOF / network drop / invalid_response) -> recover via read path.
        if (
          startedReceived ||
          (norm.kind === "transport" &&
            (norm.code === "interrupted" || norm.code === "invalid_response"))
        ) {
          await reconcileConversation(opId, knownConvId, requestId);
          return { ok: true };
        }

        // Pre-stream error before any server stream started -> preserve draft cleanly.
        const errCode = norm.kind === "unknown" ? "UNKNOWN_ERROR" : norm.code;
        setState({
          ...cur,
          activeTurn: null,
          status: "failed",
          statusMessage: norm.message,
          lastError: {
            code: errCode,
            message: norm.message,
            retryable: norm.kind === "api" ? norm.retryable : true,
          },
        });
        return { ok: false, preserveDraft: true, error: norm.message };
      } finally {
        if (activeAbort === controller) {
          activeAbort = null;
        }
      }
    },

    stopWaiting() {
      if (disposed || state.status !== "streaming") return;
      const pendingRequestId = state.activeTurn?.requestId ?? state.lastUncertainRequestId;
      const knownConvId = state.activeTurn?.conversationId ?? state.conversationId;
      activeOpId += 1;
      abortCurrent();
      setState({
        ...state,
        conversationId: knownConvId,
        activeTurn: null,
        prompt: null,
        status: "unknown",
        statusMessage:
          "Stopped waiting locally. This does not cancel or roll back server-side work — reconcile before sending another message.",
        lastUncertainRequestId: pendingRequestId,
      });
    },

    async reconcile() {
      if (disposed) return;
      const opId = ++activeOpId;
      abortCurrent();
      await reconcileConversation(opId, state.conversationId, state.lastUncertainRequestId);
    },

    async restoreConversation(conversationId: string) {
      if (disposed) return;
      const opId = ++activeOpId;
      abortCurrent();
      const controller = new AbortController();
      activeAbort = controller;

      setState({
        ...state,
        restoring: true,
        status: "recovering",
        statusMessage: "Restoring conversation…",
        lastError: null,
      });

      try {
        const conv = await transport.conversation(conversationId, controller.signal);
        if (!isCurrent(opId)) return;
        setState(applyRecoveredConversation(state, conv, { markRecovered: false }));
      } catch (err) {
        if (!isCurrent(opId) || isAbortedError(err)) return;
        const norm = normalizeError(err);
        const errCode = norm.kind === "unknown" ? "UNKNOWN_ERROR" : norm.code;
        setState({
          ...getState(),
          restoring: false,
          status: "failed",
          statusMessage: norm.message,
          lastError: {
            code: errCode,
            message: norm.message,
            retryable: norm.kind === "api" ? norm.retryable : true,
          },
        });
      } finally {
        if (activeAbort === controller) {
          activeAbort = null;
        }
      }
    },

    invalidatePendingPrompt() {
      if (disposed || state.prompt === null) return;
      setState({
        ...state,
        prompt: null,
      });
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      activeOpId += 1;
      abortCurrent();
      listeners.clear();
    },
  };
}
