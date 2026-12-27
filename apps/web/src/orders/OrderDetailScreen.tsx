import { Button } from "../components/Button";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { formatPaiseInr } from "../cart/formatters";
import type { ChatController } from "../chat/chatController";
import { CancelReviewCard } from "../checkout/CancelReviewCard";
import type { AppPath } from "../navigation/routes";
import { isCancellableStatus, type OrderTrackerRegistry } from "./orderTracker";
import { formatStatusLabel, formatTimestamp, OrderTrackingTimeline } from "./OrderTrackingTimeline";

export type OrderDetailScreenProps = {
  orderId: string;
  tracker: OrderTrackerRegistry;
  chatController: ChatController;
  onNavigate: (path: AppPath) => void;
};

export function OrderDetailScreen({
  orderId,
  tracker,
  chatController,
  onNavigate,
}: OrderDetailScreenProps) {
  const [actionError, setActionError] = useState<string | null>(null);
  const subscribeOrder = useCallback(
    (listener: () => void) => tracker.subscribe(orderId, listener),
    [orderId, tracker],
  );
  const getOrderSnapshot = useCallback(() => tracker.getSnapshot(orderId), [orderId, tracker]);
  const subscribeChat = useCallback(
    (listener: () => void) => chatController.subscribe(listener),
    [chatController],
  );

  const tracking = useSyncExternalStore(subscribeOrder, getOrderSnapshot, getOrderSnapshot);

  const chat = useSyncExternalStore(
    subscribeChat,
    chatController.getSnapshot,
    chatController.getSnapshot,
  );

  // Sync authoritative order updates from chat cancellation turns directly into the shared tracker.
  useEffect(() => {
    if (chat.latestOrder && chat.latestOrder.id === orderId) {
      tracker.applyAuthoritativeOrder(chat.latestOrder);
    }
  }, [chat.latestOrder, orderId, tracker]);

  const order = tracking.order;
  const chatBusy =
    chat.status === "streaming" || chat.status === "recovering" || chat.status === "unknown";

  const activeCancelPromptForThisOrder =
    chat.chatState === "CancelReview" &&
    chat.prompt?.kind === "cancel" &&
    chat.prompt.orderId === orderId
      ? chat.prompt
      : null;

  const canOfferCancel =
    order !== null &&
    isCancellableStatus(order.status) &&
    activeCancelPromptForThisOrder === null &&
    !(chat.chatState === "CancelReview" && chat.prompt?.kind === "cancel");

  async function handleRequestCancel() {
    setActionError(null);
    const res = await chatController.sendAction(
      { kind: "requestCancel", orderId },
      { label: `Request cancellation for order ${orderId.slice(0, 8)}` },
    );
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  }

  async function handleConfirmCancel() {
    setActionError(null);
    const res = await chatController.sendAction(
      { kind: "confirmCancel" },
      { label: `Confirm cancellation for order ${orderId.slice(0, 8)}` },
    );
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  }

  async function handleDeclineCancel() {
    setActionError(null);
    const res = await chatController.sendAction({ kind: "decline" }, { label: "Keep order" });
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="secondary" onClick={() => onNavigate("/orders")}>
          ← Back to orders
        </Button>
        <span
          role="note"
          aria-label={`Full order reference ${orderId}`}
          className="max-w-full break-all text-right font-mono text-xs text-[var(--color-ink-muted)]"
        >
          Order {orderId}
        </span>
      </div>

      {tracking.connection === "loading" && !order ? (
        <section
          aria-label="Loading order details"
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-6 text-center text-sm text-[var(--color-ink-muted)]"
        >
          Loading authoritative order details…
        </section>
      ) : null}

      {order ? (
        <>
          <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wider text-[var(--color-ink-muted)]">
                  {order.restaurant.cuisine}
                </p>
                <h1 className="mt-0.5 break-words font-serif text-2xl font-bold text-[var(--color-ink)]">
                  {order.restaurant.name}
                </h1>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  Placed {formatTimestamp(order.placedAt)} · Status:{" "}
                  <strong className="text-[var(--color-ink)]">
                    {formatStatusLabel(order.status)}
                  </strong>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold text-[var(--color-ink)]">
                  {formatPaiseInr(order.totalPaise)}
                </p>
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Original ETA {order.etaMinutes} min
                </p>
              </div>
            </div>

            <div className="mt-4 border-t border-[var(--color-border)] pt-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-ink-muted)]">
                Items ordered
              </h2>
              <ul className="mt-2 space-y-1.5 text-sm text-[var(--color-ink)]">
                {order.items.map((item) => (
                  <li key={item.dishId} className="flex items-start justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {item.quantity} × {item.name}
                    </span>
                    <span className="shrink-0 font-medium">
                      {formatPaiseInr(item.unitPaise * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-ink-muted)]">
              <h2 className="font-semibold uppercase tracking-wider">Delivery address</h2>
              <p className="mt-1 break-words text-sm text-[var(--color-ink)]">
                <strong>{order.delivery.label}</strong> — {order.delivery.city}
              </p>
            </div>

            {canOfferCancel ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3">
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Orders can be cancelled before preparation begins, subject to server validation.
                </p>
                <Button
                  variant="secondary"
                  disabled={chatBusy}
                  onClick={() => void handleRequestCancel()}
                >
                  {chatBusy ? "Working…" : "Cancel order"}
                </Button>
              </div>
            ) : null}
          </section>

          {activeCancelPromptForThisOrder ? (
            <CancelReviewCard
              prompt={activeCancelPromptForThisOrder}
              order={order}
              busy={chatBusy}
              onConfirm={() => void handleConfirmCancel()}
              onDecline={() => void handleDeclineCancel()}
            />
          ) : null}

          {chat.lastError &&
          (chat.lastError.code === "TOO_LATE" ||
            chat.lastError.code === "ALREADY_CANCELLED" ||
            chat.lastError.code === "ORDER_NOT_CANCELLABLE") ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] p-3 text-xs text-[var(--color-warning)]"
            >
              <strong className="font-semibold">Cancellation could not be completed:</strong>{" "}
              {chat.lastError.message}
            </div>
          ) : null}

          {actionError ? (
            <div
              role="alert"
              className="rounded-xl border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-3 text-xs text-[var(--color-error)]"
            >
              {actionError}
            </div>
          ) : null}

          {chat.status === "unknown" ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] p-3 text-xs text-[var(--color-warning)]"
            >
              <span>
                {chat.statusMessage ??
                  "The last request outcome is uncertain. Reconcile before retrying."}
              </span>
              <Button variant="secondary" onClick={() => void chatController.reconcile()}>
                Reconcile state
              </Button>
            </div>
          ) : null}

          <OrderTrackingTimeline
            snapshot={tracking}
            onRefresh={() => void tracker.refreshNow(orderId)}
          />
        </>
      ) : tracking.errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-4 text-sm text-[var(--color-error)]"
        >
          <span>{tracking.errorMessage}</span>
          <Button variant="secondary" onClick={() => void tracker.refreshNow(orderId)}>
            Retry
          </Button>
        </div>
      ) : null}
    </div>
  );
}
