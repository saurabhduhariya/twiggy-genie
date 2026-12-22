import type { Status } from "@twiggy/contracts";
import { formatPaiseInr } from "../cart/formatters";
import {
  ORDER_PROGRESSION,
  type OrderTrackingSnapshot,
  type TrackingConnectionState,
} from "./orderTracker";

const STATUS_LABELS: Record<Status, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Accepted by kitchen",
  PREPARING: "Preparing your food",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

const CONNECTION_BADGES: Record<
  TrackingConnectionState,
  { label: string; className: string }
> = {
  idle: { label: "Idle", className: "bg-paper-alt text-ink-soft border-line" },
  loading: { label: "Loading…", className: "bg-paper-alt text-ink-soft border-line" },
  connected: { label: "Live connected", className: "bg-accent-soft text-accent border-accent/30" },
  reconnecting: {
    label: "Reconnecting…",
    className: "bg-warn-soft text-warn border-warn/30",
  },
  disconnected: {
    label: "Disconnected (polling)",
    className: "bg-warn-soft text-warn border-warn/30",
  },
  terminal: { label: "Completed", className: "bg-accent-soft text-accent border-accent/30" },
  error: { label: "Connection error", className: "bg-danger-soft text-danger border-danger/30" },
};

export function formatStatusLabel(status: Status): string {
  return STATUS_LABELS[status];
}

export function formatTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}

export type OrderTrackingTimelineProps = {
  snapshot: OrderTrackingSnapshot;
  compact?: boolean;
  onRefresh?: () => void;
};

export function OrderTrackingTimeline({
  snapshot,
  compact = false,
  onRefresh,
}: OrderTrackingTimelineProps) {
  const { order, connection, notice, errorMessage } = snapshot;
  const badge = CONNECTION_BADGES[connection];
  const currentStatus = order?.status ?? null;
  const isCancelled = currentStatus === "CANCELLED";
  const isDelivered = currentStatus === "DELIVERED";
  const currentStepIndex = currentStatus ? ORDER_PROGRESSION.indexOf(currentStatus) : -1;

  return (
    <section
      aria-label="Live order tracking"
      className="rounded-xl border border-line bg-surface p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-serif text-base font-semibold text-ink">
            {currentStatus ? formatStatusLabel(currentStatus) : "Order tracking"}
          </h3>
          {order ? (
            <p className="text-xs text-ink-soft">
              Server sequence #{snapshot.lastSeq} · Est. {order.etaMinutes} min delivery
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.className}`}
          >
            {badge.label}
          </span>
          {onRefresh && connection !== "terminal" ? (
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink transition hover:bg-paper-alt"
            >
              {connection === "disconnected" ? "Reconnect updates" : "Refresh status"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Live region for polite status announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {currentStatus ? `Order status: ${formatStatusLabel(currentStatus)}.` : ""}
        {notice ? ` ${notice}` : ""}
      </div>

      {notice ? (
        <p className="mt-3 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-xs text-warn">
          {notice}
        </p>
      ) : null}

      {errorMessage ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger">
          <span>{errorMessage}</span>
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              className="rounded border border-danger/40 bg-surface px-2 py-0.5 font-medium text-danger hover:bg-danger-soft"
            >
              Retry
            </button>
          ) : null}
        </div>
      ) : null}

      {isCancelled ? (
        <div
          role="status"
          className="mt-3 rounded-lg border border-danger/30 bg-danger-soft p-3 text-sm text-danger"
        >
          <p className="font-semibold">Order cancelled</p>
          <p className="mt-1 text-xs text-ink">
            This order has been cancelled by the server. Your previous cart items are not restored
            automatically.
          </p>
        </div>
      ) : (
        <ol
          className={`mt-4 grid gap-2 ${
            compact ? "grid-cols-1 sm:grid-cols-5" : "grid-cols-1 sm:grid-cols-5"
          }`}
        >
          {ORDER_PROGRESSION.map((stepStatus, idx) => {
            const reached = currentStepIndex >= idx;
            const isCurrent = currentStepIndex === idx;
            return (
              <li
                key={stepStatus}
                aria-current={isCurrent ? "step" : undefined}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  isCurrent
                    ? "border-accent bg-accent-soft font-semibold text-accent"
                    : reached
                      ? "border-accent/30 bg-paper-alt text-ink"
                      : "border-line bg-surface text-ink-soft"
                }`}
              >
                <span className="block text-[10px] uppercase tracking-wider opacity-75">
                  Step {idx + 1}
                </span>
                <span className="mt-0.5 block">{formatStatusLabel(stepStatus)}</span>
              </li>
            );
          })}
        </ol>
      )}

      {(isDelivered || isCancelled) && order ? (
        <div className="mt-4 rounded-lg border border-line bg-paper-alt p-3 text-xs text-ink">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {isDelivered ? "Delivery receipt" : "Cancellation receipt"}
            </span>
            <span className="font-mono text-ink-soft">Ref {order.id.slice(0, 8)}</span>
          </div>
          <p className="mt-1 text-ink-soft">
            {order.restaurant.name} · {order.items.length}{" "}
            {order.items.length === 1 ? "item" : "items"} · Total{" "}
            <strong className="text-ink">{formatPaiseInr(order.totalPaise)}</strong> · Placed{" "}
            {formatTimestamp(order.placedAt)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
