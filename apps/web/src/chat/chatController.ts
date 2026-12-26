import {
  Cart as CartSchema,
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
  "MIXED_RESTAURANT",
]);

const REJECTED_STALE_TURN_CODES = new Set([
  "VERSION_CONFLICT",
  "PROMPT_CHANGED",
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

export type SendTurnResult = { ok: true } | { ok: false; preserveDraft: boolean; error: string };

export type SendTextResult = SendTurnResult;

export type ChatController = {
  getSnapshot: () => ChatStoreState;
  subscribe: (listener: () => void) => () => void;
  startNewConversation: () => boolean;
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

  async function reconcileOrderById(
    opId: number,
    orderId: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (!isCurrent(opId)) return false;
    try {
      const rawOrder = await transport.order(orderId, signal);
      if (!isCurrent(opId)) return false;
      const parsed = Order.safeParse(rawOrder);
      // Never accept malformed or mismatched order snapshots!
      if (!parsed.success || parsed.data.id !== orderId) return false;
      const currentOrder = getState().latestOrder;
      const currentSeq = currentOrder?.id === orderId ? (currentOrder.events.at(-1)?.seq ?? 0) : 0;
      const incomingSeq = parsed.data.events.at(-1)?.seq ?? 0;
      if (incomingSeq < currentSeq) return false;
      if (
        currentOrder?.id === orderId &&
        incomingSeq === currentSeq &&
        (currentOrder.status !== parsed.data.status ||
          currentOrder.events.some(
            (event, index) =>
              parsed.data.events[index]?.seq !== event.seq ||
              parsed.data.events[index]?.status !== event.status ||
              parsed.data.events[index]?.occurredAt !== event.occurredAt,
          ))
      ) {
        return false;
      }
      setState({
        ...getState(),
        latestOrder: parsed.data,
      });
      onOrderSnapshot?.(parsed.data, sessionGeneration);
      return true;
    } catch {
      return false;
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
      refreshCart?: boolean;
    },
  ): Promise<void> {
    if (!isCurrent(opId)) return;

    const startingState = getState();
    const expectedRequestId =
      requestId ?? startingState.activeTurn?.requestId ?? startingState.lastUncertainRequestId;
    let expectedTurnId =
      startingState.activeTurn?.turnId ?? startingState.lastUncertainTurnId;
    const expectedOrderId =
      reconcileOptions.targetOrderId ??
      startingState.activeTurn?.targetOrderId ??
      startingState.lastUncertainOrderId;
    const actionKind =
      reconcileOptions.actionKind ??
      startingState.activeTurn?.action?.kind ??
      startingState.lastUncertainActionKind;

    function keepRecoveryUnresolved(message: string) {
      const current = getState();
      setState({
        ...current,
        activeTurn: null,
        prompt: null,
        status: "unknown",
        statusMessage: message,
        lastUncertainRequestId: expectedRequestId ?? current.lastUncertainRequestId,
        lastUncertainTurnId: expectedTurnId ?? current.lastUncertainTurnId,
        lastUncertainOrderId: expectedOrderId ?? current.lastUncertainOrderId,
        lastUncertainActionKind: actionKind ?? current.lastUncertainActionKind,
      });
    }

    setState({
      ...startingState,
      activeTurn: null,
      prompt: null,
      status: "recovering",
      statusMessage: "Recovering authoritative conversation state…",
      lastUncertainRequestId: expectedRequestId ?? startingState.lastUncertainRequestId,
      lastUncertainTurnId: expectedTurnId ?? startingState.lastUncertainTurnId,
      lastUncertainOrderId: expectedOrderId ?? startingState.lastUncertainOrderId,
      lastUncertainActionKind: actionKind ?? startingState.lastUncertainActionKind,
      lastSubmittedBeforeStarted:
        reconcileOptions.lostBeforeStarted || startingState.lastSubmittedBeforeStarted,
    });

    const controller = new AbortController();
    activeAbort = controller;

    try {
      let targetConversationId = knownConversationId ?? getState().conversationId;

      // Whenever connection was lost before `started`, NEVER assume an existing conversation
      // snapshot alone proves the submitted request completed. Always resolve via lookupTurn first.
      if (reconcileOptions.lostBeforeStarted && expectedRequestId) {
        let lookupResolved = false;

        for (let attempt = 0; attempt < maxLookupAttempts; attempt++) {
          if (!isCurrent(opId)) return;
          try {
            const receipt = await transport.lookupTurn(expectedRequestId, controller.signal);
            if (!isCurrent(opId)) return;
            if (
              knownConversationId !== null &&
              receipt.conversationId !== knownConversationId
            ) {
              keepRecoveryUnresolved(
                "The request receipt belongs to a different conversation. Reconcile before continuing.",
              );
              return;
            }
            targetConversationId = receipt.conversationId;
            expectedTurnId = receipt.turnId;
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
              lastUncertainRequestId: expectedRequestId,
              lastUncertainTurnId: expectedTurnId,
              lastUncertainOrderId: expectedOrderId,
              lastUncertainActionKind: actionKind,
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
            lastUncertainRequestId: expectedRequestId,
            lastUncertainTurnId: expectedTurnId,
            lastUncertainOrderId: expectedOrderId,
            lastUncertainActionKind: actionKind,
            lastSubmittedBeforeStarted: true,
          });
          return;
        }
      }

      if (!targetConversationId) {
        keepRecoveryUnresolved(
          "Request outcome is unknown. Reconcile before sending another request.",
        );
        return;
      }

      // Fetch authoritative conversation with bounded polling while any turn is pending.
      for (let poll = 0; poll < maxPendingPolls; poll++) {
        if (!isCurrent(opId)) return;
        const conv = await transport.conversation(targetConversationId, controller.signal);
        if (!isCurrent(opId)) return;
        if (conv.conversationId !== targetConversationId) {
          keepRecoveryUnresolved(
            "The recovered conversation ID did not match the original request. Reconcile before continuing.",
          );
          return;
        }

        const matchedTurn = expectedRequestId
          ? (conv.turns.find((turn) => turn.requestId === expectedRequestId) ?? null)
          : (conv.turns.at(-1) ?? null);
        if (expectedRequestId && matchedTurn === null) {
          if (poll + 1 < maxPendingPolls) {
            await sleep(pollDelayMs, controller.signal);
            continue;
          }
          keepRecoveryUnresolved(
            "The server snapshot does not include the original request. Reconcile before continuing.",
          );
          return;
        }
        if (
          matchedTurn &&
          expectedTurnId &&
          matchedTurn.turnId !== expectedTurnId
        ) {
          keepRecoveryUnresolved(
            "The recovered request has a different turn ID. Reconcile before continuing.",
          );
          return;
        }

        const hasPending = conv.turns.some((turn) => turn.status === "pending");
        const recovered = applyRecoveredConversation(getState(), conv, {
          markRecovered: !hasPending,
          expectedConversationId: targetConversationId,
          expectedRequestId,
          expectedTurnId,
          nowMs: now(),
        });
        const guarded = applyInvalidationGuard(recovered, reconcileOptions.startEpoch);
        onConversationId?.(conv.conversationId);

        const targetTurnResolved =
          !matchedTurn || matchedTurn.status === "done" || matchedTurn.status === "failed";
        if (hasPending || !targetTurnResolved) {
          setState({
            ...guarded,
            activeTurn: null,
            prompt: null,
            status: "unknown",
            statusMessage:
              "The original request is still pending or unresolved. Reconcile before continuing.",
            lastUncertainRequestId: expectedRequestId ?? guarded.lastUncertainRequestId,
            lastUncertainTurnId: expectedTurnId ?? matchedTurn?.turnId ?? guarded.lastUncertainTurnId,
            lastUncertainOrderId: expectedOrderId ?? matchedTurn?.orderId ?? guarded.lastUncertainOrderId,
            lastUncertainActionKind: actionKind ?? guarded.lastUncertainActionKind,
          });
          if (poll + 1 < maxPendingPolls) {
            await sleep(pollDelayMs, controller.signal);
            continue;
          }
          keepRecoveryUnresolved(
            "The original request is still unresolved. Reconcile before sending another request.",
          );
          return;
        }

        const resolvedOrderId = matchedTurn?.orderId ?? expectedOrderId ?? null;
        const isPlacement = actionKind === "first" || actionKind === "extra";
        const placementMissingOrder =
          isPlacement && matchedTurn?.status === "done" && resolvedOrderId === null;
        const requiresCartRead =
          reconcileOptions.refreshCart ||
          (actionKind !== null && CART_MUTATING_ACTIONS.has(actionKind));
        const requiresOrderRead = actionKind !== null && ORDER_MUTATING_ACTIONS.has(actionKind);
        const requiresOrderId = requiresOrderRead && matchedTurn?.status === "done";

        setState({
          ...guarded,
          activeTurn: null,
          prompt: null,
          status: "recovering",
          statusMessage: "Verifying authoritative cart and order state…",
          lastUncertainRequestId: expectedRequestId ?? guarded.lastUncertainRequestId,
          lastUncertainTurnId: expectedTurnId ?? matchedTurn?.turnId ?? guarded.lastUncertainTurnId,
          lastUncertainOrderId: resolvedOrderId ?? expectedOrderId,
          lastUncertainActionKind: actionKind ?? guarded.lastUncertainActionKind,
        });

        if (placementMissingOrder || (requiresOrderId && !resolvedOrderId)) {
          keepRecoveryUnresolved(
            "The server confirmed this turn but did not identify its order. Reconcile before continuing.",
          );
          return;
        }

        let reconciledCart: Cart | null = null;
        if (requiresCartRead) {
          const rawCart = await transport.cart(controller.signal);
          if (!isCurrent(opId)) return;
          const parsedCart = CartSchema.safeParse(rawCart);
          if (!parsedCart.success) {
            keepRecoveryUnresolved(
              "The authoritative cart could not be verified. Reconcile before continuing.",
            );
            return;
          }
          const currentCart = getState().latestCart;
          if (
            currentCart?.id === parsedCart.data.id &&
            parsedCart.data.version < currentCart.version
          ) {
            keepRecoveryUnresolved(
              "The cart read is older than the last accepted cart snapshot. Reconcile before continuing.",
            );
            return;
          }
          if (
            isPlacement &&
            matchedTurn?.status === "done" &&
            parsedCart.data.items.length > 0
          ) {
            keepRecoveryUnresolved(
              "The placed order is not yet reflected by the authoritative cart. Reconcile before continuing.",
            );
            return;
          }
          reconciledCart = parsedCart.data;
        }

        if (requiresOrderRead && resolvedOrderId) {
          const orderResolved = await reconcileOrderById(opId, resolvedOrderId, controller.signal);
          if (!isCurrent(opId)) return;
          if (!orderResolved) {
            keepRecoveryUnresolved(
              "The relevant order could not be verified. Reconcile before continuing.",
            );
            return;
          }
        }

        if (!isCurrent(opId)) return;
        const currentState = getState();
        const finalCart = reconciledCart ?? currentState.latestCart ?? guarded.latestCart;
        const resolvedState = applyInvalidationGuard(
          {
            ...guarded,
            latestCart: finalCart,
            latestOrder: currentState.latestOrder ?? guarded.latestOrder,
          },
          reconcileOptions.startEpoch,
        );
        setState({
          ...resolvedState,
          status: resolvedState.status === "failed" ? "failed" : "recovered",
          statusMessage:
            resolvedState.status === "failed"
              ? resolvedState.statusMessage
              : "Recovered authoritative conversation and account state.",
          lastUncertainRequestId: null,
          lastUncertainTurnId: null,
          lastUncertainOrderId: null,
          lastUncertainActionKind: null,
          lastSubmittedBeforeStarted: false,
        });
        if (finalCart) {
          onCartSnapshot?.(finalCart, sessionGeneration);
        }
        return;
      }
      keepRecoveryUnresolved(
        "Could not verify the original request and account state. Reconcile before continuing.",
      );
    } catch (err) {
      if (!isCurrent(opId) || isAbortedError(err)) return;
      const norm = normalizeError(err);
      keepRecoveryUnresolved(
        `Could not finish recovery (${norm.kind === "api" ? norm.code : "RECOVERY_FAILED"}). Reconcile before sending another request.`,
      );
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
      }
    }
  }

  async function refreshCartSnapshot(opId: number) {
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
    display: {
      userText: string;
      action: Action | null;
      actionLabel?: string;
      targetOrderId?: string | null;
    },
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
        await refreshCartSnapshot(opId);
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

      // The server rejected a stale version or prompt before reserving a turn.
      // Refresh authoritative state without polling for a receipt that cannot exist.
      if (
        !startedReceived &&
        knownConvId &&
        norm.kind === "api" &&
        !norm.retryable &&
        REJECTED_STALE_TURN_CODES.has(norm.code)
      ) {
        setState({
          ...cur,
          activeTurn: null,
          prompt: null,
          lastUncertainRequestId: null,
          lastUncertainTurnId: null,
          lastUncertainOrderId: null,
          lastUncertainActionKind: null,
          lastSubmittedBeforeStarted: false,
        });
        await reconcileConversation(opId, knownConvId, null, {
          lostBeforeStarted: false,
          startEpoch,
          refreshCart: true,
        });
        return { ok: false, preserveDraft: true, error: norm.message };
      }

      // Definitive pre-stream rejection (before started): non-retryable client/auth API errors.
      const isDefinitePreStreamRejection =
        !startedReceived &&
        (norm.kind === "auth" ||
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
          lastUncertainRequestId: null,
          lastUncertainTurnId: null,
          lastUncertainOrderId: null,
          lastUncertainActionKind: null,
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

    startNewConversation() {
      if (checkSubmissionLock()) return false;
      setState({ ...createInitialChatState(), latestCart: state.latestCart });
      return true;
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

    async sendAction(action: Action, actionOptions?: { label?: string }): Promise<SendTurnResult> {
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
        lastUncertainTurnId:
          state.activeTurn?.turnId ?? state.lastUncertainTurnId,
        lastUncertainOrderId:
          state.activeTurn?.targetOrderId ?? state.lastUncertainOrderId,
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
        lastActionKind: null,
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
        if (guarded.latestCart) onCartSnapshot?.(guarded.latestCart, sessionGeneration);
        const needsRecommendationCart =
          guarded.prompt?.kind === "recommend" &&
          (!guarded.latestCart || guarded.latestCart.version < guarded.prompt.cartVersion);
        const needsEditCart =
          !guarded.latestCart &&
          !guarded.lastUncertainRequestId &&
          (guarded.lastActionKind === "setQuantity" || guarded.lastError?.code === "MIXED_RESTAURANT");
        if (needsRecommendationCart || needsEditCart) await refreshCartSnapshot(opId);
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
