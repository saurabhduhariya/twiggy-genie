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
import { useSession } from "../auth/SessionContext";
import { CheckoutReviewCard } from "../checkout/CheckoutReviewCard";
import { OrderConfirmedCard } from "../checkout/OrderConfirmedCard";
import type { Order } from "@twiggy/contracts";
import type { OrderTrackerRegistry } from "../orders/orderTracker";
import { OrderTrackingTimeline } from "../orders/OrderTrackingTimeline";
import type { AppPath } from "../navigation/routes";
import {
  Alert,
  Badge,
  Button,
  Card,
  Divider,
  IconButton,
  LoadingState,
  Textarea,
} from "../components";
import { createChatController, type ChatController } from "./chatController";
import { RecommendationCard } from "./RecommendationCard";
import type { ChatLifecycleStatus, ChatTurnRecord } from "./streamReducer";
import { ToolTraceList } from "./ToolTraceList";
import { useVoiceInput } from "./useVoiceInput";
import { ReadAloudButton, useVoicePlayback, VoiceIcon } from "./voicePlayback";
import { voiceFormat } from "@twiggy/contracts/voice";

export type ChatExamplePrompt = {
  label: string;
  text: string;
};

const DEFAULT_EXAMPLES: readonly ChatExamplePrompt[] = [
  { label: "Vegetarian dishes", text: "Find vegetarian food" },
  { label: "South Indian dishes", text: "Find South Indian food" },
  { label: "Chinese under ₹350", text: "Find Chinese food under ₹350" },
  { label: "Idli Sambar", text: "Find Idli Sambar" },
];

type ChatWorkspaceProps = {
  controller?: ChatController;
  initialConversationId?: string | null;
  onConversationIdChange?: (conversationId: string) => void;
  examples?: readonly ChatExamplePrompt[];
  now?: () => number;
  orderTracker?: OrderTrackerRegistry;
  cartChanging?: boolean;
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
  const snapshot = useSyncExternalStore(
    subscribeToOrder,
    getOrderSnapshot,
    getOrderSnapshot,
  );

  useEffect(() => {
    orderTracker.applyAuthoritativeOrder(order);
  }, [order, orderTracker]);

  return (
    <div className="space-y-3">
      {order.status === "PLACED" ? (
        <OrderConfirmedCard order={order} {...(onNavigate ? { onNavigate } : {})} />
      ) : null}
      <OrderTrackingTimeline
        snapshot={snapshot}
        compact
        onRefresh={() => void orderTracker.refreshNow(order.id)}
      />
    </div>
  );
}

function statusBadgeFor(status: ChatLifecycleStatus): {
  label: string;
  tone: "teal" | "saffron" | "success" | "error" | "neutral";
} | null {
  switch (status) {
    case "streaming":
      return { label: "Waiting for response", tone: "saffron" };
    case "recovering":
      return { label: "Recovering conversation", tone: "saffron" };
    case "recovered":
      return { label: "Recovered authoritative state", tone: "success" };
    case "failed":
      return { label: "Request failed", tone: "error" };
    case "unknown":
      return { label: "Request outcome unknown", tone: "error" };
    case "idle":
      return null;
  }
}

function TurnBubble({
  turn,
  isLatest,
  activePrompt,
  latestCart,
  actionsDisabled,
  onAction,
  voiceControl,
}: {
  turn: ChatTurnRecord;
  isLatest: boolean;
  activePrompt: Prompt | null;
  latestCart: Cart | null;
  actionsDisabled: boolean;
  onAction: (action: Action, label: string) => void;
  voiceControl: React.ReactNode;
}) {
  const showRecommendations =
    isLatest &&
    activePrompt?.kind === "recommend" &&
    turn.promptSnapshot?.kind === "recommend" &&
    activePrompt.ref === turn.promptSnapshot.ref &&
    activePrompt.candidates.length > 0;
  const showClarify =
    isLatest &&
    activePrompt?.kind === "clarify" &&
    turn.promptSnapshot?.kind === "clarify" &&
    activePrompt.ref === turn.promptSnapshot.ref;
  const showEmptyBrowse =
    isLatest &&
    turn.status === "done" &&
    turn.promptSnapshot === null &&
    turn.error === null &&
    turn.assistantText.length > 0;

  const userDisplayText = turn.userText || turn.actionLabel || "";
  const primaryCartItem = latestCart?.items[0] ?? null;
  const recommendationCartMatches =
    activePrompt?.kind === "recommend" && latestCart?.version === activePrompt.cartVersion;

  return (
    <article className="flex flex-col gap-3">
      {userDisplayText && (
        <div className="flex justify-end">
          <div className="max-w-[85%] rounded-[var(--radius-lg)] border border-[var(--color-teal-border)] bg-[var(--color-teal-soft)] px-4 py-2.5 text-sm leading-relaxed text-[var(--color-ink)]">
            <p className="mb-0.5 text-[0.6875rem] font-semibold tracking-wide text-[var(--color-teal)] uppercase">
              You
            </p>
            <p className="whitespace-pre-wrap break-words">{userDisplayText}</p>
          </div>
        </div>
      )}

      <div data-genie-reply="" className="flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-[var(--color-border)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold tracking-wide text-[var(--color-ink-secondary)] uppercase">
            Twiggy Genie
          </span>
          <div className="flex items-center gap-2">
            {turn.status === "failed" && <Badge tone="error">Failed</Badge>}
            {turn.status === "unknown" && <Badge tone="saffron">Outcome unknown</Badge>}
            {voiceControl}
          </div>
        </div>

        <ToolTraceList traces={turn.traces} />

        {turn.assistantText && (
          <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed text-[var(--color-ink)]">
            {turn.assistantText}
          </p>
        )}

        {turn.error && (
          <Alert tone="error" title={`Could not complete request (${turn.error.error.code})`}>
            {turn.error.error.message}
          </Alert>
        )}

        {showClarify && activePrompt?.kind === "clarify" && (
          <Alert tone="info" title="Clarification needed">
            <p className="whitespace-pre-wrap break-words font-medium text-[var(--color-ink)]">
              {activePrompt.text}
            </p>
            <p className="mt-1 text-xs text-[var(--color-ink-secondary)]">
              Reply in the message box below — your response will be bound to this question.
            </p>
          </Alert>
        )}

        {showEmptyBrowse && (
          <div className="rounded-[var(--radius-md)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-surface)] px-3.5 py-2.5 text-xs text-[var(--color-ink-secondary)]">
            No matching eligible dishes were returned for this request. Try adjusting your query or
            updating your profile restrictions.
          </div>
        )}

        {showRecommendations && activePrompt?.kind === "recommend" && (
          <section
            aria-label="Food recommendations"
            className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {!recommendationCartMatches && (
              <p className="text-sm text-[var(--color-ink-secondary)] sm:col-span-2">
                {latestCart
                  ? "Your cart changed. Ask Genie for fresh recommendations."
                  : "Refresh your cart to check which dishes you can add."}
              </p>
            )}
            {activePrompt.candidates.map((candidate) => (
              <RecommendationCard
                key={`${candidate.restaurant.id}-${candidate.dish.id}`}
                candidate={candidate}
                cartVersion={activePrompt.cartVersion}
                disabled={actionsDisabled || !recommendationCartMatches}
                separateOrder={Boolean(
                  recommendationCartMatches &&
                    latestCart?.restaurantId &&
                    latestCart.restaurantId !== candidate.restaurant.id,
                )}
                onSelect={(dishId, quantity, dishName) =>
                  onAction(
                    {
                      kind: "select",
                      dishId,
                      cartVersion: activePrompt.cartVersion,
                      quantity,
                    },
                    `Add ${quantity}× ${dishName} to cart`,
                  )
                }
                swapFromDish={
                  primaryCartItem && primaryCartItem.dish.restaurantId === candidate.restaurant.id
                    ? { id: primaryCartItem.dish.id, name: primaryCartItem.dish.name }
                    : null
                }
                onSwap={(fromDishId, toDishId, fromName, toName) =>
                  onAction(
                    {
                      kind: "swap",
                      fromDishId,
                      toDishId,
                      cartVersion: activePrompt.cartVersion,
                    },
                    `Swap ${fromName} for ${toName}`,
                  )
                }
              />
            ))}
          </section>
        )}
      </div>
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
  const [announcement, setAnnouncement] = useState("");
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
  }, [initialConversationId, chat.conversationId, controller]);

  useEffect(() => {
    if (previewInvalidationCount !== prevInvalidationRef.current) {
      prevInvalidationRef.current = previewInvalidationCount;
      controller.invalidatePendingPrompt(
        "Your profile or delivery address changed. Request a fresh review before approving.",
      );
    }
  }, [previewInvalidationCount, controller]);

  useEffect(() => {
    if (cartQuantityTurn) {
      setAnnouncement("");
      return;
    }
    if (chat.status === "recovering") {
      setAnnouncement("Recovering authoritative conversation state.");
    } else if (chat.status === "recovered") {
      setAnnouncement("Conversation state recovered.");
    } else if (chat.status === "unknown") {
      setAnnouncement("Request outcome is unknown. Reconcile before sending another message.");
    } else if (chat.status === "failed" && chat.lastError) {
      setAnnouncement(`Request failed: ${chat.lastError.message}`);
    } else if (chat.status === "idle" && chat.prompt?.kind === "extra") {
      setAnnouncement("High-value order requires a separate second confirmation.");
    } else if (chat.status === "idle" && chat.prompt?.kind === "first") {
      setAnnouncement("Checkout review is ready for your approval.");
    } else if (chat.status === "idle" && chat.latestOrder && chat.chatState === "Tracking") {
      setAnnouncement("Order placed successfully.");
    } else if (chat.status === "idle" && chat.turns.length > 0) {
      const latest = chat.turns.at(-1);
      if (latest?.status === "done") {
        setAnnouncement("Genie finished responding.");
      }
    }
  }, [
    cartQuantityTurn,
    chat.status,
    chat.lastError,
    chat.turns,
    chat.prompt,
    chat.latestOrder,
    chat.chatState,
  ]);

  const turnCount = visibleTurns.length;
  const activeStreaming = visibleActiveTurn !== null;
  const lastTurn = visibleTurns.at(-1)?.localId;
  const previousTurn = useRef(lastTurn);
  useEffect(() => {
    if (activeStreaming) {
      userScrolledUpRef.current = false;
      let furthest = window.scrollY;
      const onScroll = () => {
        furthest = Math.max(furthest, window.scrollY);
        if (window.scrollY < furthest - 24) userScrolledUpRef.current = true;
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => window.removeEventListener("scroll", onScroll);
    }
    if (lastTurn && lastTurn !== previousTurn.current && !userScrolledUpRef.current &&
      !document.querySelector('[role="dialog"]')) {
      const heading = document.getElementById("checkout-heading");
      const reply = transcriptRef.current?.querySelector(":scope > article:last-of-type > [data-genie-reply]");
      (heading ?? reply)?.scrollIntoView({ block: "start" });
    }
    previousTurn.current = lastTurn;
  }, [activeStreaming, lastTurn]);

  const isBusy =
    cartChanging ||
    chat.status === "streaming" ||
    chat.status === "recovering" ||
    chat.activeTurn !== null;
  const isUncertain = chat.status === "unknown";
  const composerLocked = isBusy || isUncertain;
  const playback = useVoicePlayback(initialConversationId);
  const voice = useVoiceInput(transport.transcribeVoice, initialConversationId, composerLocked, (text) => {
    setDraft((current) => current.trimEnd() ? `${current.trimEnd()} ${text}` : text);
    setComposerError(null);
    composerRef.current?.focus();
  });
  const voiceBusy = voice.state !== "idle";
  const badge = cartQuantityTurn ? null : statusBadgeFor(chat.status);
  const effectiveCart = chat.latestCart ?? sessionCart;

  // Authoritative checkout review prompt ONLY — never intermediate SSE preview frames or historical prompts.
  const activeCheckoutPrompt =
    !isBusy &&
    !isUncertain &&
    ((chat.chatState === "Review" && chat.prompt?.kind === "first") ||
      (chat.chatState === "Extra" && chat.prompt?.kind === "extra"))
      ? chat.prompt
      : null;

  // Authoritative placed order ONLY after receiving an authoritative order frame in Tracking state.
  const confirmedOrder =
    !isBusy && chat.chatState === "Tracking" && chat.latestOrder ? chat.latestOrder : null;

  function startNewChat() {
    if (composerLocked || !controller.startNewConversation()) return;
    if (voiceBusy) voice.cancel();
    playback.stop();
    setDraft("");
    setComposerError(null);
    setAnnouncement("New chat ready.");
    userScrolledUpRef.current = false;
    onNavigate?.("/chat");
    composerRef.current?.focus();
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

  async function submitAction(action: Action, label: string) {
    if (composerLocked) return;
    setComposerError(null);
    const result = await controller.sendAction(action, { label });
    if (!result.ok && result.error) {
      setComposerError(result.error);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitText(draft);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void submitText(draft);
    }
  }

  const trimmedLength = draft.trim().length;

  return (
    <div className="flex flex-col gap-5">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      <header className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-bold text-[var(--color-ink)]">Genie chat</h1>
        {badge && <Badge tone={badge.tone}>{badge.label}</Badge>}
      </header>

      {!cartQuantityTurn && chat.status === "recovering" && (
        <LoadingState
          label={chat.statusMessage ?? "Recovering authoritative conversation state…"}
          lines={2}
        />
      )}

      {!cartQuantityTurn && chat.status === "recovered" && chat.statusMessage && (
        <Alert tone="success" title="Conversation recovered">
          {chat.statusMessage}
        </Alert>
      )}

      {!cartQuantityTurn && chat.status === "unknown" && (
        <Alert
          tone="warning"
          title="Request outcome unknown"
          action={
            <Button variant="primary" size="sm" onClick={() => void controller.reconcile()}>
              Reconcile conversation
            </Button>
          }
        >
          {chat.statusMessage ??
            "The last turn did not complete cleanly. Reconcile authoritative state before sending another message."}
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

      {!cartQuantityTurn && chat.status === "failed" && chat.turns.length === 0 && chat.lastError && (
        <Alert tone="error" title={`Request failed (${chat.lastError.code})`}>
          {chat.lastError.message}
        </Alert>
      )}

      {turnCount === 0 && !visibleActiveTurn && !chat.restoring ? (
        <Card as="section" tone="canvas" aria-label="Start a conversation with Genie">
          <h2 className="text-lg font-bold text-[var(--color-ink)]">
            What would you like to eat today?
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--color-ink-secondary)]">
            Ask Genie for dishes matched to your saved diet, allergen exclusions, and budget.
            Recommendations are verified server-side and nothing is ordered without your approval.
          </p>
          <Divider />
          <p className="text-xs font-semibold tracking-wide text-[var(--color-ink-muted)] uppercase">
            Try asking
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {examples.map((example) => (
              <Button
                key={example.text}
                variant="secondary"
                size="sm"
                disabled={composerLocked || voiceBusy}
                onClick={() => void submitText(example.text)}
              >
                {example.label}
              </Button>
            ))}
          </div>
        </Card>
      ) : (
        <section ref={transcriptRef} aria-label="Conversation transcript" className="flex flex-col gap-4">
          {visibleTurns.map((turn) => (
            <TurnBubble
              key={turn.localId}
              turn={turn}
              isLatest={turn === chat.turns.at(-1) && !chat.activeTurn}
              activePrompt={chat.prompt}
              latestCart={effectiveCart}
              actionsDisabled={composerLocked}
              onAction={(action, label) => void submitAction(action, label)}
              voiceControl={turn.assistantText && (
                <ReadAloudButton
                  speaking={playback.speakingId === turn.localId}
                  disabled={voiceBusy}
                  onToggle={() => playback.toggle(turn.localId, turn.assistantText)}
                />
              )}
            />
          ))}

          {visibleActiveTurn && (
            <article className="flex flex-col gap-3" aria-label="Active response">
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-[var(--radius-lg)] border border-[var(--color-teal-border)] bg-[var(--color-teal-soft)] px-4 py-2.5 text-sm leading-relaxed text-[var(--color-ink)]">
                  <p className="mb-0.5 text-[0.6875rem] font-semibold tracking-wide text-[var(--color-teal)] uppercase">
                    You
                  </p>
                  <p className="whitespace-pre-wrap break-words">
                    {visibleActiveTurn.userText || visibleActiveTurn.actionLabel || "Submitting action…"}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 rounded-[var(--radius-lg)] border border-[var(--color-teal-border)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold tracking-wide text-[var(--color-teal)] uppercase">
                    Twiggy Genie · Streaming
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => controller.stopWaiting()}
                  >
                    Stop waiting
                  </Button>
                </div>

                <ToolTraceList traces={visibleActiveTurn.traces} defaultOpen={true} />

                {visibleActiveTurn.assistantText ? (
                  <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed text-[var(--color-ink)]">
                    {visibleActiveTurn.assistantText}
                  </p>
                ) : (
                  <LoadingState
                    label={chat.statusMessage ?? "Waiting for response…"}
                    lines={2}
                  />
                )}
              </div>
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
          prompt={activeCheckoutPrompt}
          profile={profile}
          latestCart={effectiveCart}
          nowMs={now()}
          busy={isBusy}
          uncertain={isUncertain}
          onAction={(action, label) => void submitAction(action, label)}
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
          <OrderConfirmedCard
            order={confirmedOrder}
            {...(onNavigate ? { onNavigate } : {})}
          />
        ) : null)}

      <Card as="section" tone="canvas" aria-label="Message composer">
        <form onSubmit={handleFormSubmit} noValidate className="flex flex-col gap-3">
          {chat.prompt?.kind === "clarify" && (
            <p className="text-xs font-semibold text-[var(--color-teal)]">
              Replying to Genie&apos;s clarification question
            </p>
          )}

          <Textarea
            ref={composerRef}
            id="chat-composer"
            label="Ask Twiggy Genie"
            placeholder={
              isUncertain
                ? cartQuantityTurn
                  ? "Check the quantity update in your cart…"
                  : "Reconcile the previous turn before sending a new message…"
                : "Ask for a dish, cuisine, spice level, or meal under your budget…"
            }
            rows={2}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (composerError) setComposerError(null);
            }}
            onKeyDown={handleComposerKeyDown}
            disabled={composerLocked}
            hint="Press Enter to send, Shift+Enter for a new line. Max 2,000 characters."
            {...(composerError ? { error: composerError } : {})}
            trailingControl={
              transport.transcribeVoice && (
                <IconButton
                  variant="secondary"
                  className="shrink-0"
                  aria-describedby="chat-voice-status"
                  label={voice.state === "recording" ? "Stop recording" : "Record voice message"}
                  disabled={composerLocked || !voice.supported ||
                    voice.state === "requesting" || voice.state === "transcribing"}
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
              )
            }
          />

          {transport.transcribeVoice && (
            <div className="flex items-center justify-between gap-2">
              <p id="chat-voice-status" role="status" className="min-w-0 text-xs text-[var(--color-ink-secondary)]">
                {!voice.supported ? "Voice recording is unavailable in this browser."
                  : voice.state === "requesting" ? "Waiting for microphone permission…"
                  : voice.state === "recording" ? `Recording… up to ${voiceFormat.maxSeconds} seconds.`
                  : voice.state === "transcribing" ? "Transcribing…"
                  : voice.message || "Voice clips are sent to Groq for transcription."}
              </p>
              {voiceBusy && (
                <Button variant="ghost" size="sm" className="min-h-11 shrink-0" onClick={voice.cancel}>
                  Cancel voice
                </Button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="tabular-price text-xs text-[var(--color-ink-muted)]">
              {trimmedLength} / 2,000 characters
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="secondary" disabled={composerLocked} onClick={startNewChat}>
                New chat
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={composerLocked || voiceBusy || trimmedLength === 0}
                loading={isBusy}
                loadingLabel={
                  chat.status === "recovering" ? "Recovering…" : "Waiting for Genie…"
                }
              >
                Send message
              </Button>
            </div>
          </div>
        </form>
      </Card>
    </div>
  );
}
