import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { formatPaiseInr } from "../cart/formatters";
import type { ChatController } from "../chat/chatController";
import { CancelReviewCard } from "../checkout/CancelReviewCard";
import type { AppPath } from "../navigation/routes";
import {
  isCancellableStatus,
  type OrderTrackerRegistry,
} from "./orderTracker";
import {
  formatStatusLabel,
  formatTimestamp,
  OrderTrackingTimeline,
} from "./OrderTrackingTimeline";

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

  const tracking = useSyncExternalStore(
    subscribeOrder,
    getOrderSnapshot,
    getOrderSnapshot,
  );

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
    const res = await chatController.sendAction(
      { kind: "decline" },
      { label: "Keep order" },
    );
    if (!res.ok && res.error) {
      setActionError(res.error);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate("/orders")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink transition hover:bg-paper-alt"
        >
          ← Back to orders
        </button>
        <span
          role="note"
          aria-label={`Full order reference ${orderId}`}
          className="max-w-full break-all text-right font-mono text-xs text-ink-soft"
        >
          Order {orderId}
        </span>
      </div>

      {tracking.connection === "loading" && !order ? (
        <section
          aria-label="Loading order details"
          className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-ink-soft"
        >
          Loading authoritative order details…
        </section>
      ) : null}

      {order ? (
        <>
          <section className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wider text-ink-soft">
                  {order.restaurant.cuisine}
                </p>
                <h1 className="mt-0.5 break-words font-serif text-2xl font-bold text-ink">
                  {order.restaurant.name}
                </h1>
                <p className="mt-1 text-xs text-ink-soft">
                  Placed {formatTimestamp(order.placedAt)} · Status:{" "}
                  <strong className="text-ink">{formatStatusLabel(order.status)}</strong>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold text-ink">{formatPaiseInr(order.totalPaise)}</p>
                <p className="text-xs text-ink-soft">Original ETA {order.etaMinutes} min</p>
              </div>
            </div>

            <div className="mt-4 border-t border-line pt-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                Items ordered
              </h2>
              <ul className="mt-2 space-y-1.5 text-sm text-ink">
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

            <div className="mt-4 border-t border-line pt-3 text-xs text-ink-soft">
              <h2 className="font-semibold uppercase tracking-wider">Delivery address</h2>
              <p className="mt-1 break-words text-sm text-ink">
                <strong>{order.delivery.label}</strong> — {order.delivery.city}
              </p>
            </div>

            {canOfferCancel ? (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
                <p className="text-xs text-ink-soft">
                  Orders can be cancelled before preparation begins, subject to server validation.
                </p>
                <button
                  type="button"
                  disabled={chatBusy}
                  onClick={() => void handleRequestCancel()}
                  className="rounded-lg border border-danger/40 bg-danger-soft px-3.5 py-1.5 text-xs font-semibold text-danger transition hover:bg-danger hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {chatBusy ? "Working…" : "Cancel order"}
                </button>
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
              className="rounded-xl border border-warn/40 bg-warn-soft p-3 text-xs text-warn"
            >
              <strong className="font-semibold">Cancellation could not be completed:</strong>{" "}
              {chat.lastError.message}
            </div>
          ) : null}

          {actionError ? (
            <div
              role="alert"
              className="rounded-xl border border-danger/30 bg-danger-soft p-3 text-xs text-danger"
            >
              {actionError}
            </div>
          ) : null}

          {chat.status === "unknown" ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warn/40 bg-warn-soft p-3 text-xs text-warn"
            >
              <span>
                {chat.statusMessage ??
                  "The last request outcome is uncertain. Reconcile before retrying."}
              </span>
              <button
                type="button"
                onClick={() => void chatController.reconcile()}
                className="rounded border border-warn/40 bg-surface px-2.5 py-1 font-semibold text-warn hover:bg-warn-soft"
              >
                Reconcile state
              </button>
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
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft p-4 text-sm text-danger"
        >
          <span>{tracking.errorMessage}</span>
          <button
            type="button"
            onClick={() => void tracker.refreshNow(orderId)}
            className="rounded-lg border border-danger/40 bg-surface px-3 py-1 text-xs font-semibold text-danger hover:bg-danger-soft"
          >
            Retry
          </button>
        </div>
      ) : null}
    </div>
  );
}
