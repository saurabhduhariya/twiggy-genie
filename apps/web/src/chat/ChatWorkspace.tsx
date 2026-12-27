import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import type { Action, Cart, Prompt } from "@twiggy/contracts";
import { PendingMenuRows } from "../components/States";
import { formatPaiseInr } from "../cart/formatters";
import { useSession } from "../auth/SessionContext";
import { CheckoutReviewCard } from "../checkout/CheckoutReviewCard";
import { OrderConfirmedCard } from "../checkout/OrderConfirmedCard";
import type { Order } from "@twiggy/contracts";
import type { OrderTrackerRegistry } from "../orders/orderTracker";
import { OrderTrackingTimeline } from "../orders/OrderTrackingTimeline";
import type { AppPath } from "../navigation/routes";
import {
  Alert,
  MapPinIcon,
  ArrowIcon,
  BrandMark,
  Button,
  IconButton,
  LoadingState,
} from "../components";
import { createChatController, type ChatController } from "./chatController";
import { Recommendations } from "./RecommendationCard";
import type { ChatTurnRecord } from "./streamReducer";
import { ToolTraceList } from "./ToolTraceList";
import { useVoiceInput } from "./useVoiceInput";
import { ReadAloudButton, useVoicePlayback, VoiceIcon } from "./voicePlayback";
import { voiceFormat } from "@twiggy/contracts/voice";

export type ChatExamplePrompt = {
  label: string;
  text: string;
  editable?: boolean;
};

const DEFAULT_EXAMPLES: readonly ChatExamplePrompt[] = [
  { editable: true, label: "Find vegetarian food", text: "Find vegetarian food" },
  { editable: true, label: "Find masala dosa", text: "Find masala dosa" },
  {
    editable: true,
    label: "Show me mild South Indian dishes",
    text: "Show me mild South Indian dishes",
  },
];

type ChatWorkspaceProps = {
  controller?: ChatController;
  initialConversationId?: string | null;
  onConversationIdChange?: (conversationId: string) => void;
  examples?: readonly ChatExamplePrompt[];
  now?: () => number;
  orderTracker?: OrderTrackerRegistry;
  cartChanging?: boolean;
  initialCartError?: string | null;
  onEditCart?: () => void;
  city?: string | null;
  onNavigate?: (path: AppPath) => void;
};

function ChatOrderTracking({
  order,
  orderTracker,
  onNavigate,
}: {
  order: Order;
  orderTracker: OrderTrackerRegistry;
  onNavigate?: (path: AppPath) => void;
}) {
  const orderRef = useRef(order);
  orderRef.current = order;
  const orderId = order.id;
  const subscribeToOrder = useCallback(
    (listener: () => void) => orderTracker.subscribe(orderId, listener, orderRef.current),
    [orderId, orderTracker],
  );
  const getOrderSnapshot = useCallback(
    () => orderTracker.getSnapshot(orderId),
    [orderId, orderTracker],
  );
  const snapshot = useSyncExternalStore(subscribeToOrder, getOrderSnapshot, getOrderSnapshot);

  useEffect(() => {
    orderTracker.applyAuthoritativeOrder(order);
  }, [order, orderTracker]);

  return (
    <div className="space-y-3">
      <OrderConfirmedCard order={snapshot.order ?? order} {...(onNavigate ? { onNavigate } : {})} />
      <OrderTrackingTimeline
        snapshot={snapshot}
        compact
        onRefresh={() => void orderTracker.refreshNow(order.id)}
      />
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <p className="user-message">
      <span className="sr-only">You · </span>
      <span>{text}</span>
    </p>
  );
}

function TurnBubble({
  turn,
  isLatest,
  activePrompt,
  latestCart,
  actionsDisabled,
  onAction,
  voiceControl,
  pending,
  browse,
  onRetry,
}: {
  turn: ChatTurnRecord;
  isLatest: boolean;
  activePrompt: Prompt | null;
  latestCart: Cart | null;
  actionsDisabled: boolean;
  onAction: (action: Action, label: string) => void;
  voiceControl: React.ReactNode;
  pending: Action | null;
  browse: boolean;
  onRetry: () => void;
}) {
  const snapshot = turn.promptSnapshot;
  const current =
    isLatest && turn.status === "done" && !turn.error && activePrompt?.ref === snapshot?.ref
      ? activePrompt
      : null;
  const question = snapshot?.kind === "clarify" ? snapshot.text : null;
  const text = turn.assistantText.trim();
  const user = turn.userText || turn.actionLabel;
  const empty =
    isLatest &&
    browse &&
    !current &&
    turn.status === "done" &&
    !turn.error &&
    turn.traces.some(
      (t) => t.status === "succeeded" && (t.tool === "search_restaurants" || t.tool === "get_menu"),
    );
  const historical =
    !current && !text && !question && !turn.error && snapshot
      ? snapshot.kind === "recommend"
        ? snapshot.candidates.map((c) => c.dish.name).join(" · ")
        : snapshot.kind === "first" || snapshot.kind === "extra"
          ? `Order review · ${snapshot.restaurant.name}`
          : snapshot.text
      : "";
  return (
    <article>
      {user && <UserMessage text={user} />}
      {(text ||
        question ||
        historical ||
        turn.error ||
        current?.kind === "recommend" ||
        turn.traces.length > 0 ||
        empty) && (
        <div data-genie-reply="" tabIndex={-1}>
          <div className="pair">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-teal)]">
              <BrandMark size={23} /> Genie {voiceControl}
            </div>
            <ToolTraceList traces={turn.traces} />
          </div>
          {text && (
            <p
              className={
                text.length < 130
                  ? "display my-2 whitespace-pre-wrap"
                  : "my-3 max-w-prose whitespace-pre-wrap"
              }
            >
              {text}
            </p>
          )}
          {question && !text.includes(question) && <p className="display mt-2">{question}</p>}
          {historical && <p>{historical}</p>}
          {turn.error && (
            <Alert tone="error" title="Request unsuccessful">
              {turn.error.error.message}{" "}
              <details>
                <summary className="action-link">Error details</summary>
                {turn.error.error.code}
              </details>
            </Alert>
          )}
          {empty && (
            <div className="mt-3">
              <p>No matching eligible dishes were returned. Try another cuisine or dish.</p>
              <button type="button" onClick={onRetry} className="action-link">
                Ask about another dish
              </button>
            </div>
          )}
          {current?.kind === "recommend" && (
            <Recommendations
              key={current.ref}
              prompt={current}
              cart={latestCart}
              disabled={actionsDisabled}
              pending={pending}
              onAction={onAction}
            />
          )}
        </div>
      )}
    </article>
  );
}

export function ChatWorkspace({
  controller: externalController,
  initialConversationId = null,
  onConversationIdChange,
  examples = DEFAULT_EXAMPLES,
  now = Date.now,
  orderTracker,
  cartChanging = false,
  city,
  initialCartError,
  onEditCart,
  onNavigate,
}: ChatWorkspaceProps) {
  const {
    sessionGeneration,
    profile,
    cart: sessionCart,
    transport,
    createId,
    previewInvalidationCount,
    applyCartSnapshot,
  } = useSession();

  const onConvChangeRef = useRef(onConversationIdChange);
  onConvChangeRef.current = onConversationIdChange;

  const controller = useMemo(
    () =>
      externalController ??
      createChatController({
        transport,
        createId,
        sessionGeneration,
        onCartSnapshot: applyCartSnapshot,
        onConversationId: (convId) => onConvChangeRef.current?.(convId),
      }),
    [externalController, transport, createId, sessionGeneration, applyCartSnapshot],
  );

  const ownsController = !externalController;

  const chat = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );

  const [draft, setDraft] = useState("");
  const [composerError, setComposerError] = useState<string | null>(null);
  const [newReply, setNewReply] = useState(false);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const cartQuantityTurn = chat.lastActionKind === "setQuantity";
  const visibleTurns = chat.turns.filter((turn) => turn.action?.kind !== "setQuantity");
  const visibleActiveTurn = cartQuantityTurn ? null : chat.activeTurn;
  const restoredRef = useRef<string | null>(null);
  const prevInvalidationRef = useRef(previewInvalidationCount);
  const transcriptRef = useRef<HTMLElement>(null);
  const userScrolledUpRef = useRef(false);

  useEffect(() => {
    if (!ownsController) return;
    return () => {
      controller.dispose();
    };
  }, [ownsController, controller]);

  useEffect(() => {
    if (cartChanging) return;
    if (!initialConversationId) {
      restoredRef.current = null;
      return;
    }
    if (
      restoredRef.current !== initialConversationId &&
      chat.conversationId !== initialConversationId
    ) {
      restoredRef.current = initialConversationId;
      void controller.restoreConversation(initialConversationId);
    }
  }, [initialConversationId, chat.conversationId, controller, cartChanging]);

  useEffect(() => {
    if (previewInvalidationCount !== prevInvalidationRef.current) {
      prevInvalidationRef.current = previewInvalidationCount;
      controller.invalidatePendingPrompt(
        "Your profile or delivery address changed. Request a fresh review before approving.",
      );
    }
  }, [previewInvalidationCount, controller]);

  const turnCount = visibleTurns.length;
  const activeStreaming = visibleActiveTurn !== null;
  const lastTurn = visibleTurns.at(-1)?.localId;
  const previousTurn = useRef(lastTurn);
  const jumpToLatest = useCallback(() => {
    const target =
      document.getElementById("checkout-heading") ??
      document.getElementById("current-order") ??
      transcriptRef.current?.querySelector<HTMLElement>(
        ":scope > article:last-of-type > [data-genie-reply]",
      );
    target?.scrollIntoView({ block: "start" });
    setNewReply(false);
  }, []);
  useEffect(() => {
    if (activeStreaming) {
      setNewReply(false);
      userScrolledUpRef.current = false;
      // Retiring a long menu or review shortens the document. Only treat upward
      // scrolling after reader input as a request to keep the reading position.
      let start: number | null = null;
      const observeInput = (event: Event) => {
        if (
          event instanceof globalThis.KeyboardEvent &&
          !["PageUp", "ArrowUp", "Home"].includes(event.key)
        )
          return;
        if (event instanceof WheelEvent && event.deltaY >= 0) return;
        if (event instanceof PointerEvent && event.clientX < document.documentElement.clientWidth)
          return;
        start ??= window.scrollY;
      };
      const onScroll = () => {
        if (start === null) return;
        start = Math.max(start, window.scrollY);
        if (window.scrollY < start - 24) userScrolledUpRef.current = true;
      };
      const events = ["wheel", "touchmove", "keydown", "pointerdown"];
      for (const name of events) window.addEventListener(name, observeInput, { passive: true });
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => {
        for (const name of events) window.removeEventListener(name, observeInput);
        window.removeEventListener("scroll", onScroll);
      };
    }
    if (
      lastTurn &&
      lastTurn !== previousTurn.current &&
      !document.querySelector('[role="dialog"]')
    ) {
      if (userScrolledUpRef.current) setNewReply(true);
      else jumpToLatest();
    }
    previousTurn.current = lastTurn;
  }, [activeStreaming, lastTurn, jumpToLatest]);

  const isBusy =
    cartChanging ||
    chat.status === "streaming" ||
    chat.status === "recovering" ||
    chat.activeTurn !== null;
  const isUncertain = chat.status === "unknown";
  const composerLocked = isBusy || isUncertain;
  const playback = useVoicePlayback(initialConversationId);
  const voice = useVoiceInput(
    transport.transcribeVoice,
    initialConversationId,
    composerLocked,
    (text) => {
      setDraft((current) => (current.trimEnd() ? `${current.trimEnd()} ${text}` : text));
      setComposerError(null);
      composerRef.current?.focus();
    },
  );
  const voiceBusy = voice.state !== "idle";

  const effectiveCart = chat.latestCart ?? sessionCart;

  // Authoritative checkout review prompt ONLY — never intermediate SSE preview frames or historical prompts.
  const activeCheckoutPrompt =
    !isBusy &&
    !isUncertain &&
    ((chat.chatState === "Review" && chat.prompt?.kind === "first") ||
      (chat.chatState === "Extra" && chat.prompt?.kind === "extra"))
      ? chat.prompt
      : null;

  useEffect(() => {
    if (activeCheckoutPrompt?.kind === "extra" && !userScrolledUpRef.current) {
      document.getElementById("checkout-heading")?.focus({ preventScroll: true });
    }
  }, [activeCheckoutPrompt?.kind]);

  // Authoritative placed order ONLY after receiving an authoritative order frame in Tracking state.
  const confirmedOrder =
    !isBusy && chat.chatState === "Tracking" && chat.latestOrder ? chat.latestOrder : null;

  function startNewChat() {
    if (composerLocked || !controller.startNewConversation()) return;
    if (voiceBusy) voice.cancel();
    playback.stop();
    setDraft("");
    setComposerError(null);
    setNewReply(false);
    userScrolledUpRef.current = false;
    onNavigate?.("/chat");
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  async function submitText(textToSend: string) {
    if (composerLocked || voiceBusy) return;
    setComposerError(null);
    const result = await controller.sendText(textToSend);
    if (result.ok) {
      setDraft("");
    } else if (result.error) {
      setComposerError(result.error);
      if (result.preserveDraft) {
        setDraft(textToSend);
      }
    }
  }

  async function submitAction(action: Action, label: string, edit = false) {
    if (composerLocked) return;
    setComposerError(null);
    const result = await controller.sendAction(action, { label });
    if (!result.ok && result.error) setComposerError(result.error);
    const latest = controller.getSnapshot();
    if (
      action.kind === "decline" &&
      result.ok &&
      latest.status === "idle" &&
      !latest.prompt &&
      !latest.lastError
    ) {
      if (edit) onEditCart?.();
      else requestAnimationFrame(() => composerRef.current?.focus());
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitText(draft);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      if (event.repeat) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      void submitText(draft);
    }
  }

  const trimmedLength = draft.trim().length;

  const welcome =
    turnCount === 0 &&
    !visibleActiveTurn &&
    !chat.restoring &&
    !initialConversationId &&
    !isUncertain;
  const placing = chat.lastActionKind === "first" || chat.lastActionKind === "extra";
  const pendingMenu =
    chat.activeTurn?.action?.kind === "select" || chat.activeTurn?.action?.kind === "swap"
      ? chat.activeTurn.action
      : null;
  const latest = visibleTurns.at(-1);
  const previousPrompt = latest?.promptSnapshot;
  const refreshingMenu =
    chat.status === "streaming" &&
    previousPrompt?.kind === "recommend" &&
    previousPrompt.cartVersion === effectiveCart?.version;
  // A placement can clear the cart before its order receipt arrives. Keep
  // displaying the reviewed amount, never a recalculated or zero cart total.
  const submittedReview =
    placing && (previousPrompt?.kind === "first" || previousPrompt?.kind === "extra")
      ? previousPrompt
      : null;
  const submittingOrder =
    submittedReview && (submittedReview.kind === "extra" || !submittedReview.preview.requiresExtra);
  const announcement =
    !cartQuantityTurn &&
    chat.status === "idle" &&
    latest?.status === "done" &&
    !activeCheckoutPrompt &&
    !confirmedOrder
      ? latest.assistantText || (chat.prompt?.kind === "clarify" ? chat.prompt.text : "")
      : "";
  const photo = welcome && !effectiveCart?.items.length && !cartChanging && !initialCartError;
  return (
    <div className={welcome && photo ? "welcome-grid" : "conversation"}>
      <div className="min-w-0 space-y-5">
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {announcement}
        </div>
        {welcome ? (
          <header>
            {city && (
              <p className="flex items-center gap-2 text-sm font-semibold text-[var(--color-teal)]">
                <MapPinIcon />
                {city}
              </p>
            )}
            <h1 className="welcome-title">
              What sounds <i>good?</i>
            </h1>
            <p className="max-w-prose text-[var(--color-ink-secondary)]">
              Tell me what you’re craving. I’ll check your preferences and show you the total before
              you order.
            </p>
          </header>
        ) : (
          <h1 className="sr-only">Genie chat</h1>
        )}
        {initialCartError && <Alert tone="warning">{initialCartError}</Alert>}
        {submittedReview && (chat.status === "recovering" || isUncertain) && (
          <p className="amount">
            Reviewed total · {formatPaiseInr(submittedReview.preview.cart.totalPaise)}
          </p>
        )}
        {!cartQuantityTurn && chat.status === "recovering" && (
          <LoadingState
            label={
              submittingOrder
                ? "Checking whether your order went through…"
                : "Checking your last request…"
            }
            lines={2}
          />
        )}

        {!cartQuantityTurn && chat.status === "recovered" && chat.statusMessage && (
          <Alert tone="success" title="Conversation recovered">
            Your latest conversation is ready.
          </Alert>
        )}

        {!cartQuantityTurn && chat.status === "unknown" && (
          <Alert
            tone="warning"
            title="Request outcome unknown"
            action={
              <Button variant="primary" size="sm" onClick={() => void controller.reconcile()}>
                Check last request
              </Button>
            }
          >
            {submittingOrder
              ? "Your order may have gone through. Check before ordering again."
              : "We couldn’t verify the last change. Check its status before continuing."}
            <button
              type="button"
              className="action-link block"
              onClick={() => onNavigate?.("/orders")}
            >
              View orders
            </button>
          </Alert>
        )}

        {chat.promptInvalidatedReason && !activeCheckoutPrompt && (
          <Alert
            tone="warning"
            title="Previous checkout review invalidated"
            action={
              effectiveCart && effectiveCart.items.length > 0 && chat.conversationId ? (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={composerLocked}
                  onClick={() =>
                    void submitAction(
                      { kind: "review", cartVersion: effectiveCart.version },
                      "Request fresh checkout review",
                    )
                  }
                >
                  Request fresh review
                </Button>
              ) : undefined
            }
          >
            {chat.promptInvalidatedReason}
          </Alert>
        )}

        {!cartQuantityTurn &&
          chat.status === "failed" &&
          chat.turns.length === 0 &&
          chat.lastError && (
            <Alert tone="error" title={`Request failed (${chat.lastError.code})`}>
              {chat.lastError.message}
            </Alert>
          )}

        {!welcome && (
          <section
            id="conversation"
            tabIndex={-1}
            ref={transcriptRef}
            aria-label="Conversation transcript"
            className="flex flex-col gap-8"
          >
            {visibleTurns.map((turn) => (
              <TurnBubble
                key={turn.localId}
                turn={turn}
                isLatest={turn === chat.turns.at(-1) && (!chat.activeTurn || refreshingMenu)}
                pending={pendingMenu}
                browse={chat.chatState === "Browse" || chat.chatState === "Ready"}
                onRetry={() => composerRef.current?.focus()}
                activePrompt={refreshingMenu ? turn.promptSnapshot : chat.prompt}
                latestCart={effectiveCart}
                actionsDisabled={composerLocked}
                onAction={(action, label) => void submitAction(action, label)}
                voiceControl={
                  turn.assistantText && (
                    <ReadAloudButton
                      speaking={playback.speakingId === turn.localId}
                      disabled={voiceBusy}
                      onToggle={() => playback.toggle(turn.localId, turn.assistantText)}
                    />
                  )
                }
              />
            ))}

            {visibleActiveTurn && chat.status === "streaming" && (
              <article aria-label="Active response">
                <UserMessage
                  text={
                    visibleActiveTurn.userText ||
                    visibleActiveTurn.actionLabel ||
                    "Submitting request…"
                  }
                />
                {submittedReview && (
                  <p className="amount">
                    Reviewed total · {formatPaiseInr(submittedReview.preview.cart.totalPaise)}
                  </p>
                )}
                <div className="pair">
                  {visibleActiveTurn.traces.length ? (
                    <ToolTraceList traces={visibleActiveTurn.traces} />
                  ) : (
                    <LoadingState
                      label={
                        submittingOrder
                          ? "Placing your order…"
                          : submittedReview
                            ? "Checking first approval…"
                            : "Waiting for Genie…"
                      }
                      lines={0}
                    />
                  )}
                  <Button variant="ghost" size="sm" onClick={() => controller.stopWaiting()}>
                    Stop waiting
                  </Button>
                </div>
                <p className="whitespace-pre-wrap">{visibleActiveTurn.assistantText}</p>
                {!visibleActiveTurn.action && !refreshingMenu && (
                  <PendingMenuRows key={visibleActiveTurn.localId} />
                )}
              </article>
            )}
            {playback.message && (
              <p role="status" className="text-xs text-[var(--color-ink-secondary)]">
                {playback.message}
              </p>
            )}
          </section>
        )}

        {activeCheckoutPrompt && (
          <CheckoutReviewCard
            key={activeCheckoutPrompt.ref}
            prompt={activeCheckoutPrompt}
            profile={profile}
            latestCart={effectiveCart}
            nowMs={now()}
            busy={isBusy}
            uncertain={isUncertain}
            onAction={(action, label, edit) => void submitAction(action, label, edit)}
          />
        )}

        {confirmedOrder &&
          (orderTracker ? (
            <ChatOrderTracking
              order={confirmedOrder}
              orderTracker={orderTracker}
              {...(onNavigate ? { onNavigate } : {})}
            />
          ) : confirmedOrder.status === "PLACED" ? (
            <OrderConfirmedCard order={confirmedOrder} {...(onNavigate ? { onNavigate } : {})} />
          ) : null)}

        <section
          aria-label="Message composer"
          className={welcome || activeCheckoutPrompt ? "composer" : "composer docked"}
        >
          {newReply && (
            <Button
              type="button"
              className="fixed top-24 left-1/2 -translate-x-1/2 z-10 shadow-md"
              onClick={jumpToLatest}
            >
              New reply ↓
            </Button>
          )}
          {chat.prompt?.kind === "clarify" && <p className="helper">Reply to Genie’s question</p>}
          <form noValidate onSubmit={handleFormSubmit}>
            <div className="compose-box">
              <label className="sr-only" htmlFor="chat-composer">
                Ask Twiggy Genie
              </label>
              <textarea
                ref={composerRef}
                id="chat-composer"
                rows={1}
                value={draft}
                placeholder={
                  isUncertain
                    ? "Check your last request…"
                    : welcome
                      ? "Ask for a dish…"
                      : "Ask Genie…"
                }
                disabled={composerLocked}
                aria-describedby="compose-hint compose-error"
                aria-invalid={!!composerError}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setComposerError(null);
                }}
                onKeyDown={handleComposerKeyDown}
              />
              <div className="flex items-center gap-1">
                {transport.transcribeVoice && (
                  <IconButton
                    variant="ghost"
                    className="shrink-0"
                    aria-describedby="voice-notice chat-voice-status"
                    label={voice.state === "recording" ? "Stop recording" : "Record voice message"}
                    disabled={
                      composerLocked ||
                      !voice.supported ||
                      voice.state === "requesting" ||
                      voice.state === "transcribing"
                    }
                    onClick={() => {
                      if (voice.state === "recording") voice.stop();
                      else {
                        playback.stop();
                        void voice.start();
                      }
                    }}
                  >
                    <VoiceIcon kind={voice.state === "recording" ? "stop" : "microphone"} />
                  </IconButton>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto"
                  disabled={composerLocked}
                  onClick={startNewChat}
                >
                  New chat
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  aria-label="Send message"
                  disabled={composerLocked || voiceBusy || !trimmedLength}
                >
                  <ArrowIcon className="-rotate-90" />
                </Button>
              </div>
            </div>
            <p className="sr-only" id="compose-hint">
              Enter to send. Shift+Enter for a new line. Up to 2,000 characters.
            </p>
            <div className="pair mt-1 helper">
              {transport.transcribeVoice && (
                <span id="voice-notice">Groq transcribes voice clips.</span>
              )}
              {trimmedLength >= 1800 && <span>{trimmedLength} / 2,000 characters</span>}
            </div>
            <div id="compose-error">
              {composerError && <Alert tone="error">{composerError}</Alert>}
            </div>
            {transport.transcribeVoice && (
              <div className="flex items-center justify-between gap-2">
                <p
                  id="chat-voice-status"
                  role="status"
                  className="min-w-0 text-sm text-[var(--color-ink-secondary)]"
                >
                  {!voice.supported
                    ? "Voice recording is unavailable in this browser."
                    : voice.state === "requesting"
                      ? "Waiting for microphone permission…"
                      : voice.state === "recording"
                        ? `Recording… up to ${voiceFormat.maxSeconds} seconds.`
                        : voice.state === "transcribing"
                          ? "Transcribing…"
                          : voice.message || ""}
                </p>
                {voiceBusy && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11 shrink-0"
                    onClick={voice.cancel}
                  >
                    Cancel voice
                  </Button>
                )}
              </div>
            )}
          </form>
        </section>
        {welcome && (
          <div>
            {examples.slice(0, 3).map((example) => (
              <button
                className="starter"
                key={example.text}
                type="button"
                disabled={composerLocked || voiceBusy}
                onClick={() => {
                  if (example.editable) {
                    setDraft((current) =>
                      current.trimEnd() ? `${current.trimEnd()} ${example.text}` : example.text,
                    );
                    setComposerError(null);
                    composerRef.current?.focus();
                  } else void submitText(example.text);
                }}
              >
                {example.label}
                <ArrowIcon />
              </button>
            ))}
            <a
              href="/settings/mcp"
              className="action-link mt-2"
              onClick={(e) => {
                if (onNavigate) {
                  e.preventDefault();
                  onNavigate("/settings/mcp");
                }
              }}
            >
              Use the same cart in another assistant <ArrowIcon />
            </a>
          </div>
        )}
      </div>
      {photo && (
        <picture>
          <source media="(max-width:700px)" srcSet="/landing/masala-dosa-small.webp" />
          <img
            alt=""
            src="/landing/masala-dosa.webp"
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        </picture>
      )}
      <p className="helper pair col-span-full mt-4">
        <span>Orders and delivery are simulated.</span>
        <span className="hidden lg:inline">Enter to send</span>
      </p>
    </div>
  );
}
