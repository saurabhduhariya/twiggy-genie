import {
  Order,
  TurnInput,
  type Action,
  type Cart,
  type Order as OrderType,
  type TwiggyTransport,
} from "@twiggy/contracts";
import { isAbortedError, normalizeError } from "../auth/errors";
import {
  applyRecoveredConversation,
  beginActiveTurn,
  createInitialChatState,
  formatActionSummary,
  isPreviewPrompt,
  reduceStreamFrame,
  type ChatStoreState,
} from "./streamReducer";

const CART_RECONCILE_ERROR_CODES = new Set([
  "ALLERGEN_CONFLICT",
  "BUDGET_EXCEEDED",
  "CART_CHANGED",
  "CONFIRMATION_EXPIRED",
]);

const ORDER_RECONCILE_ERROR_CODES = new Set([
  "TOO_LATE",
  "ALREADY_CANCELLED",
  "ORDER_NOT_CANCELLABLE",
  "VERSION_CONFLICT",
]);

const CART_MUTATING_ACTIONS = new Set<Action["kind"]>([
  "select",
  "setQuantity",
  "remove",
  "swap",
  "first",
  "extra",
]);

const ORDER_MUTATING_ACTIONS = new Set<Action["kind"]>([
  "first",
  "extra",
  "requestCancel",
  "confirmCancel",
]);

// Pre-stream API errors that definitively mean the turn was NOT accepted by the server.
const DEFINITE_PRE_STREAM_REJECTION_CODES = new Set([
  "VALIDATION_ERROR",
  "PROFILE_REQUIRED",
  "UNVERIFIED",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "RATE_LIMITED",
  "BAD_REQUEST",
]);

export type ChatControllerOptions = {
  transport: TwiggyTransport;
  createId: () => string;
  sessionGeneration: number;
  onCartSnapshot?: (cart: Cart, generation: number) => void;
  onOrderSnapshot?: (order: OrderType, generation: number) => void;
  onConversationId?: (conversationId: string) => void;
  now?: () => number;
  pollDelayMs?: number;
  maxLookupAttempts?: number;
  maxPendingPolls?: number;
};

export type SendTurnResult =
  | { ok: true }
  | { ok: false; preserveDraft: boolean; error: string };

export type SendTextResult = SendTurnResult;

export type ChatController = {
  getSnapshot: () => ChatStoreState;
  subscribe: (listener: () => void) => () => void;
  sendText: (rawText: string) => Promise<SendTurnResult>;
  sendAction: (action: Action, options?: { label?: string }) => Promise<SendTurnResult>;
  stopWaiting: () => void;
  reconcile: () => Promise<void>;
  restoreConversation: (conversationId: string) => Promise<void>;
  invalidatePendingPrompt: (reason?: string) => void;
  syncExternalCart: (cart: Cart | null) => void;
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
    onOrderSnapshot,
    onConversationId,
    now = Date.now,
    pollDelayMs = 150,
    maxLookupAttempts = 3,
    maxPendingPolls = 3,
  } = options;

  let state: ChatStoreState = createInitialChatState();
  let disposed = false;
  let activeOpId = 0;
  let activeAbort: AbortController | null = null;
  let inFlight = false;
  let invalidationEpoch = 0;
  let lastInvalidationReason: string | null = null;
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

  function applyInvalidationGuard(next: ChatStoreState, startEpoch: number): ChatStoreState {
    if (invalidationEpoch === startEpoch) return next;
    if (!isPreviewPrompt(next.prompt)) return next;
    return {
      ...next,
      prompt: null,
      promptInvalidatedReason:
        lastInvalidationReason ??
        "Your profile, delivery address, or cart changed while this review was in progress. Request a fresh review before approving.",
    };
  }

  async function reconcileOrderById(opId: number, orderId: string, signal?: AbortSignal) {
    if (!isCurrent(opId)) return;
    try {
      const rawOrder = await transport.order(orderId, signal);
      if (!isCurrent(opId)) return;
      const parsed = Order.safeParse(rawOrder);
      // Never accept malformed or mismatched order snapshots!
      if (!parsed.success || parsed.data.id !== orderId) return;
      setState({
        ...getState(),
        latestOrder: parsed.data,
      });
      onOrderSnapshot?.(parsed.data, sessionGeneration);
    } catch {
      // Best-effort order reconciliation must not mask the authoritative conversation state.
    }
  }

  async function reconcileConversation(
    opId: number,
    knownConversationId: string | null,
    requestId: string | null,
    reconcileOptions: {
      lostBeforeStarted: boolean;
      startEpoch: number;
      actionKind?: Action["kind"] | null;
      targetOrderId?: string | null;
    },
  ): Promise<void> {
    if (!isCurrent(opId)) return;

    setState({
      ...getState(),
      activeTurn: null,
      prompt: null,
      status: "recovering",
      statusMessage: "Recovering authoritative conversation state…",
      lastUncertainRequestId: requestId ?? getState().lastUncertainRequestId,
      lastSubmittedBeforeStarted:
        reconcileOptions.lostBeforeStarted || getState().lastSubmittedBeforeStarted,
    });

    const controller = new AbortController();
    activeAbort = controller;

    try {
      let targetConversationId = knownConversationId ?? getState().conversationId;
      let expectedRequestIdForVerification: string | null = null;
      let expectedTurnIdForVerification: string | null = null;

      // Whenever connection was lost before `started`, NEVER assume an existing conversation
      // snapshot alone proves the submitted request completed. Always resolve via lookupTurn first.
      if (reconcileOptions.lostBeforeStarted && requestId) {
        expectedRequestIdForVerification = requestId;
        let lookupResolved = false;

        for (let attempt = 0; attempt < maxLookupAttempts; attempt++) {
          if (!isCurrent(opId)) return;
          try {
            const receipt = await transport.lookupTurn(requestId, controller.signal);
            if (!isCurrent(opId)) return;
            targetConversationId = receipt.conversationId;
            expectedTurnIdForVerification = receipt.turnId;
            lookupResolved = true;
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
              ...getState(),
              activeTurn: null,
              prompt: null,
              status: "unknown",
              statusMessage:
                "Request outcome is unknown. The server could not confirm whether your last submission was accepted. Use Reconcile to check again — do not resubmit blindly.",
              lastError: {
                code: norm.kind === "api" ? norm.code : "RECOVERY_UNRESOLVED",
                message: norm.message,
                retryable: true,
              },
              lastUncertainRequestId: requestId,
              lastSubmittedBeforeStarted: true,
            });
            return;
          }
        }

        if (!lookupResolved) {
          setState({
            ...getState(),
            activeTurn: null,
            prompt: null,
            status: "unknown",
            statusMessage:
              "Request outcome is unknown. Reconcile before sending another request.",
            lastUncertainRequestId: requestId,
            lastSubmittedBeforeStarted: true,
          });
          return;
        }
      }

      if (!targetConversationId) {
        setState({
          ...getState(),
          activeTurn: null,
          prompt: null,
          status: "unknown",
          statusMessage:
            "Request outcome is unknown. Reconcile before sending another request.",
          lastUncertainRequestId: requestId ?? getState().lastUncertainRequestId,
        });
        return;
      }

      // Fetch authoritative conversation with bounded polling while any turn is pending.
      for (let poll = 0; poll < maxPendingPolls; poll++) {
        if (!isCurrent(opId)) return;
        const conv = await transport.conversation(targetConversationId, controller.signal);
        if (!isCurrent(opId)) return;

        const hasPending = conv.turns.some((t) => t.status === "pending");
        const recovered = applyRecoveredConversation(getState(), conv, {
          markRecovered: !hasPending,
          expectedConversationId: targetConversationId,
          expectedRequestId: expectedRequestIdForVerification,
          expectedTurnId: expectedTurnIdForVerification,
          nowMs: now(),
        });
        const guarded = applyInvalidationGuard(recovered, reconcileOptions.startEpoch);
        setState(guarded);
        if (guarded.latestCart) {
          onCartSnapshot?.(guarded.latestCart, sessionGeneration);
        }
        onConversationId?.(conv.conversationId);

        if (!hasPending) {
          // After interrupted cart/order mutations, reconcile authoritative cart and order reads.
          const actionKind = reconcileOptions.actionKind ?? getState().lastUncertainActionKind;
          if (actionKind && CART_MUTATING_ACTIONS.has(actionKind)) {
            try {
              const refreshedCart = await transport.cart(controller.signal);
              if (isCurrent(opId)) {
                const cur = getState();
                const mergedCart =
                  !cur.latestCart ||
                  refreshedCart.id !== cur.latestCart.id ||
                  refreshedCart.version >= cur.latestCart.version
                    ? refreshedCart
                    : cur.latestCart;
                setState({ ...cur, latestCart: mergedCart });
                onCartSnapshot?.(mergedCart, sessionGeneration);
              }
            } catch {
              // Best-effort cart refresh must not hide recovered conversation state.
            }
          }
          const matchedTurn =
            (expectedRequestIdForVerification
              ? conv.turns.find((t) => t.requestId === expectedRequestIdForVerification)
              : conv.turns.at(-1)) ?? null;
          const resolvedOrderId = matchedTurn?.orderId ?? reconcileOptions.targetOrderId ?? null;
          if (
            resolvedOrderId &&
            (matchedTurn?.orderId || (actionKind && ORDER_MUTATING_ACTIONS.has(actionKind)))
          ) {
            await reconcileOrderById(opId, resolvedOrderId, controller.signal);
          }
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
        ...getState(),
        activeTurn: null,
        prompt: null,
        status: "unknown",
        statusMessage:
          "Could not finish recovering conversation state. Use Reconcile before sending another request.",
        lastError: {
          code: norm.kind === "api" ? norm.code : "RECOVERY_FAILED",
          message: norm.message,
          retryable: true,
        },
        lastUncertainRequestId: requestId ?? getState().lastUncertainRequestId,
      });
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  async function reconcileCartAfterConflict(opId: number) {
    if (!isCurrent(opId)) return;
    const prevStatus = getState().status;
    const prevStatusMessage = getState().statusMessage;
    setState({
      ...getState(),
      status: "recovering",
      statusMessage: "Refreshing authoritative cart snapshot…",
    });

    const controller = new AbortController();
    activeAbort = controller;
    try {
      const cart = await transport.cart(controller.signal);
      if (!isCurrent(opId)) return;
      const cur = getState();
      const nextCart =
        !cur.latestCart || cart.id !== cur.latestCart.id || cart.version >= cur.latestCart.version
          ? cart
          : cur.latestCart;
      setState({
        ...cur,
        status: prevStatus,
        statusMessage: prevStatusMessage,
        latestCart: nextCart,
      });
      onCartSnapshot?.(nextCart, sessionGeneration);
    } catch {
      if (!isCurrent(opId)) return;
      // Cart refresh failure must not hide the authoritative turn error.
      setState({
        ...getState(),
        status: prevStatus,
        statusMessage: prevStatusMessage,
      });
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  async function submitValidatedTurn(
    validatedInput: TurnInput,
    display: { userText: string; action: Action | null; actionLabel?: string; targetOrderId?: string | null },
  ): Promise<SendTurnResult> {
    const opId = ++activeOpId;
    const startEpoch = invalidationEpoch;
    const controller = new AbortController();
    activeAbort = controller;
    inFlight = true;

    const submittedExpectedVersion = validatedInput.expectedVersion ?? 0;
    const targetOrderId =
      display.targetOrderId ??
      (display.action?.kind === "requestCancel" ? display.action.orderId : null);
    setState(
      beginActiveTurn(getState(), validatedInput.requestId, display.userText, {
        action: display.action,
        ...(display.actionLabel ? { actionLabel: display.actionLabel } : {}),
        targetOrderId: targetOrderId ?? null,
        submittedExpectedVersion,
      }),
    );

    let sawDone = false;
    let terminalErrorCode: string | undefined;

    try {
      const stream = transport.turn(validatedInput, controller.signal);
      for await (const rawFrame of stream) {
        if (!isCurrent(opId)) return { ok: false, preserveDraft: false, error: "" };

        const prevOrder = getState().latestOrder;
        const result = reduceStreamFrame(getState(), rawFrame);
        if (result.kind === "ignored_duplicate") {
          continue;
        }
        if (result.kind === "protocol_error") {
          abortCurrent();
          const cur = getState();
          const lostBeforeStarted = !cur.activeTurn?.startedReceived;
          const knownConvId = cur.activeTurn?.conversationId ?? cur.conversationId;
          await reconcileConversation(opId, knownConvId, validatedInput.requestId, {
            lostBeforeStarted,
            startEpoch,
            actionKind: display.action?.kind ?? null,
            targetOrderId,
          });
          return { ok: true };
        }

        const guardedState =
          result.state.activeTurn === null
            ? applyInvalidationGuard(result.state, startEpoch)
            : result.state;

        setState(guardedState);
        if (result.cart) {
          onCartSnapshot?.(result.cart, sessionGeneration);
        }
        if (guardedState.latestOrder && guardedState.latestOrder !== prevOrder) {
          onOrderSnapshot?.(guardedState.latestOrder, sessionGeneration);
        }
        if (guardedState.conversationId && !sawDone) {
          onConversationId?.(guardedState.conversationId);
        }
        if (guardedState.activeTurn === null) {
          sawDone = true;
          terminalErrorCode = result.terminalErrorCode;
        }
      }

      if (!isCurrent(opId)) return { ok: false, preserveDraft: false, error: "" };

      if (!sawDone) {
        // EOF without done frame -> reconcile via documented read path (NEVER replay POST).
        const cur = getState();
        const lostBeforeStarted = !cur.activeTurn?.startedReceived;
        const knownConvId = cur.activeTurn?.conversationId ?? cur.conversationId;
        await reconcileConversation(opId, knownConvId, validatedInput.requestId, {
          lostBeforeStarted,
          startEpoch,
          actionKind: display.action?.kind ?? null,
          targetOrderId,
        });
        return { ok: true };
      }

      if (terminalErrorCode && CART_RECONCILE_ERROR_CODES.has(terminalErrorCode)) {
        await reconcileCartAfterConflict(opId);
      }
      if (terminalErrorCode && ORDER_RECONCILE_ERROR_CODES.has(terminalErrorCode) && targetOrderId) {
        await reconcileOrderById(opId, targetOrderId, controller.signal);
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

      // Definitive pre-stream rejection (before started): non-retryable client/auth API errors.
      const isDefinitePreStreamRejection =
        !startedReceived &&
        ((norm.kind === "auth") ||
          (norm.kind === "api" &&
            !norm.retryable &&
            DEFINITE_PRE_STREAM_REJECTION_CODES.has(norm.code)));

      if (isDefinitePreStreamRejection) {
        const errCode = norm.code;
        setState({
          ...cur,
          activeTurn: null,
          status: "failed",
          statusMessage: norm.message,
          lastError: {
            code: errCode,
            message: norm.message,
            retryable: false,
          },
          lastSubmittedBeforeStarted: false,
        });
        return { ok: false, preserveDraft: true, error: norm.message };
      }

      // All other failures (TURN_ALREADY_ACCEPTED, TURN_BUSY, VERSION_CONFLICT, retryable API errors,
      // offline/interrupted/invalid_response/unknown transport errors, or anything after started)
      // are treated as uncertain outcomes -> reconcile via read path, NEVER auto-replay POST.
      await reconcileConversation(opId, knownConvId, validatedInput.requestId, {
        lostBeforeStarted: !startedReceived,
        startEpoch,
        actionKind: display.action?.kind ?? null,
        targetOrderId,
      });
      return { ok: true };
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
      if (opId === activeOpId) {
        inFlight = false;
      }
    }
  }

  function checkSubmissionLock(): SendTurnResult | null {
    if (disposed) {
      return { ok: false, preserveDraft: true, error: "Session is no longer active." };
    }
    if (
      inFlight ||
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
            ? "Reconcile the uncertain turn before submitting another request."
            : "Wait for the current response to finish before submitting another request.",
      };
    }
    return null;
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

    async sendText(rawText: string): Promise<SendTurnResult> {
      const lockError = checkSubmissionLock();
      if (lockError) return lockError;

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
          error: "Could not validate message payload against the chat protocol.",
        };
      }

      return submitValidatedTurn(validated.data, { userText: trimmed, action: null });
    },

    async sendAction(
      action: Action,
      actionOptions?: { label?: string },
    ): Promise<SendTurnResult> {
      const lockError = checkSubmissionLock();
      if (lockError) return lockError;

      // Per frozen TurnInput contract, `requestCancel` is explicitly allowed even when
      // no conversation exists yet; all other typed actions require an active conversation.
      const hasConversation = state.conversationId !== null && state.version !== null;
      if (!hasConversation && action.kind !== "requestCancel") {
        return {
          ok: false,
          preserveDraft: false,
          error: "Start a conversation with Genie before performing cart or checkout actions.",
        };
      }

      // Enforce authoritative prompt stage for prompt-bound actions.
      if (action.kind === "select" && state.prompt?.kind !== "recommend") {
        return {
          ok: false,
          preserveDraft: false,
          error: "This recommendation is no longer active. Ask Genie for fresh options.",
        };
      }
      if (action.kind === "first") {
        if (state.chatState !== "Review" || state.prompt?.kind !== "first") {
          return {
            ok: false,
            preserveDraft: false,
            error: "No active checkout review is available to approve.",
          };
        }
      }
      if (action.kind === "extra") {
        if (
          state.chatState !== "Extra" ||
          state.prompt?.kind !== "extra" ||
          !state.prompt.preview.requiresExtra
        ) {
          return {
            ok: false,
            preserveDraft: false,
            error: "No active high-value second confirmation is available.",
          };
        }
      }
      if (action.kind === "confirmCancel") {
        if (state.chatState !== "CancelReview" || state.prompt?.kind !== "cancel") {
          return {
            ok: false,
            preserveDraft: false,
            error: "No active cancellation review is available to confirm.",
          };
        }
      }
      if (action.kind === "requestCancel" && state.chatState === "CancelReview") {
        return {
          ok: false,
          preserveDraft: false,
          error: "Resolve the active cancellation review before requesting another cancellation.",
        };
      }
      if (
        action.kind === "decline" &&
        state.prompt?.kind !== "first" &&
        state.prompt?.kind !== "extra" &&
        state.prompt?.kind !== "cancel"
      ) {
        return {
          ok: false,
          preserveDraft: false,
          error: "No active review to decline.",
        };
      }

      const requestId = createId();
      const payload: Record<string, unknown> = {
        requestId,
        text: "",
        action,
        ...(hasConversation
          ? {
              conversationId: state.conversationId,
              expectedVersion: state.version,
              ...(state.prompt !== null ? { replyTo: state.prompt.ref } : {}),
            }
          : {}),
      };

      const validated = TurnInput.safeParse(payload);
      if (!validated.success) {
        return {
          ok: false,
          preserveDraft: false,
          error:
            "This action requires an active prompt or valid cart version. Refresh or ask Genie first.",
        };
      }

      const targetOrderId =
        action.kind === "requestCancel"
          ? action.orderId
          : action.kind === "confirmCancel" && state.prompt?.kind === "cancel"
            ? state.prompt.orderId
            : null;
      const label = actionOptions?.label ?? formatActionSummary(action);
      return submitValidatedTurn(validated.data, {
        userText: "",
        action,
        actionLabel: label,
        targetOrderId,
      });
    },

    stopWaiting() {
      if (disposed || state.status !== "streaming") return;
      const pendingRequestId = state.activeTurn?.requestId ?? state.lastUncertainRequestId;
      const knownConvId = state.activeTurn?.conversationId ?? state.conversationId;
      const lostBeforeStarted = !state.activeTurn?.startedReceived;
      activeOpId += 1;
      inFlight = false;
      abortCurrent();
      setState({
        ...state,
        conversationId: knownConvId,
        activeTurn: null,
        prompt: null,
        status: "unknown",
        statusMessage:
          "Stopped waiting locally. This does not cancel or roll back server-side work — reconcile before submitting another request.",
        lastUncertainRequestId: pendingRequestId,
        lastSubmittedBeforeStarted: lostBeforeStarted,
      });
    },

    async reconcile() {
      if (disposed || inFlight) return;
      const opId = ++activeOpId;
      const startEpoch = invalidationEpoch;
      inFlight = true;
      abortCurrent();
      try {
        await reconcileConversation(opId, state.conversationId, state.lastUncertainRequestId, {
          lostBeforeStarted: state.lastSubmittedBeforeStarted,
          startEpoch,
        });
      } finally {
        if (opId === activeOpId) {
          inFlight = false;
        }
      }
    },

    async restoreConversation(conversationId: string) {
      if (disposed) return;
      const opId = ++activeOpId;
      const startEpoch = invalidationEpoch;
      inFlight = true;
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
        const recovered = applyRecoveredConversation(getState(), conv, {
          markRecovered: false,
          expectedConversationId: conversationId,
          nowMs: now(),
        });
        const guarded = applyInvalidationGuard(recovered, startEpoch);
        setState(guarded);
        if (guarded.latestCart) {
          onCartSnapshot?.(guarded.latestCart, sessionGeneration);
        }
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
        if (opId === activeOpId) {
          inFlight = false;
        }
      }
    },

    invalidatePendingPrompt(reason?: string) {
      if (disposed) return;
      invalidationEpoch += 1;
      lastInvalidationReason =
        reason ??
        "Your profile, delivery address, or cart changed. Request a fresh review before approving.";
      if (state.prompt !== null || isPreviewPrompt(state.prompt)) {
        setState({
          ...state,
          prompt: null,
          promptInvalidatedReason: isPreviewPrompt(state.prompt) ? lastInvalidationReason : null,
        });
      }
    },

    syncExternalCart(cart: Cart | null) {
      if (disposed || !cart) return;
      const cur = getState();
      const isNewer =
        !cur.latestCart || cart.id !== cur.latestCart.id || cart.version > cur.latestCart.version;
      if (!isNewer) return;

      const invalidatesPreview =
        isPreviewPrompt(cur.prompt) && cur.prompt.preview.cart.version !== cart.version;
      // If an external cart update arrives while a stream is active, advance invalidationEpoch
      // so a late stream completion cannot resurrect an outdated checkout preview.
      if (invalidatesPreview || cur.activeTurn !== null) {
        invalidationEpoch += 1;
        lastInvalidationReason =
          "Your cart changed after this checkout review was generated. Request a fresh review.";
      }

      setState({
        ...cur,
        latestCart: cart,
        ...(invalidatesPreview
          ? { prompt: null, promptInvalidatedReason: lastInvalidationReason }
          : {}),
      });
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      inFlight = false;
      activeOpId += 1;
      abortCurrent();
      listeners.clear();
    },
  };
}
