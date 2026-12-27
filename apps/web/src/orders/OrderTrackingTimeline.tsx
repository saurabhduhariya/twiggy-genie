import { Button } from "../components/Button";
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

const CONNECTION_BADGES: Record<TrackingConnectionState, { label: string; className: string }> = {
  idle: {
    label: "Idle",
    className:
      "bg-[var(--color-surface-subtle)] text-[var(--color-ink-muted)] border-[var(--color-border)]",
  },
  loading: {
    label: "Loading…",
    className:
      "bg-[var(--color-surface-subtle)] text-[var(--color-ink-muted)] border-[var(--color-border)]",
  },
  connected: {
    label: "Live connected",
    className: "bg-[var(--color-teal-soft)] text-[var(--color-teal)] border-[var(--color-teal)]/30",
  },
  reconnecting: {
    label: "Reconnecting…",
    className:
      "bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning)]/30",
  },
  disconnected: {
    label: "Disconnected (polling)",
    className:
      "bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-[var(--color-warning)]/30",
  },
  terminal: {
    label: "Ended",
    className: "bg-[var(--color-teal-soft)] text-[var(--color-teal)] border-[var(--color-teal)]/30",
  },
  error: {
    label: "Connection error",
    className:
      "bg-[var(--color-error-soft)] text-[var(--color-error)] border-[var(--color-error)]/30",
  },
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
  compact,
  onRefresh,
}: OrderTrackingTimelineProps) {
  const { order, connection, notice, errorMessage } = snapshot;
  const badge = CONNECTION_BADGES[connection];
  const currentStatus = order?.status ?? null;
  const isCancelled = currentStatus === "CANCELLED";
  const isDelivered = currentStatus === "DELIVERED";
  const currentStepIndex = currentStatus ? ORDER_PROGRESSION.indexOf(currentStatus) : -1;

  const units = order?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  return (
    <section
      aria-label="Live order tracking"
      className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2>
            {isCancelled
              ? "Order cancelled"
              : !compact && currentStatus
                ? formatStatusLabel(currentStatus)
                : "Order tracking"}
          </h2>
          {order && !compact ? (
            <p className="text-sm text-[var(--color-ink-muted)]">
              Original estimate · {order.etaMinutes} min (simulated)
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {["reconnecting", "disconnected", "error"].includes(connection) && (
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-sm font-medium ${badge.className}`}
            >
              {badge.label}
            </span>
          )}
          {onRefresh && !errorMessage && connection !== "terminal" ? (
            <Button variant="secondary" onClick={onRefresh}>
              {connection === "disconnected" ? "Reconnect updates" : "Refresh status"}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Live region for polite status announcements */}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {currentStatus ? `Order status: ${formatStatusLabel(currentStatus)}.` : ""}
      </div>

      {notice ? (
        <p className="mt-3 rounded-lg border border-[var(--color-warning)]/30 bg-[var(--color-warning-soft)] px-3 py-2 text-sm text-[var(--color-warning)]">
          {notice}
        </p>
      ) : null}

      {errorMessage ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] px-3 py-2 text-sm text-[var(--color-error)]">
          <span>{errorMessage}</span>
          {onRefresh ? (
            <Button variant="secondary" onClick={onRefresh}>
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      {isCancelled ? (
        <div className="mt-3 rounded-lg border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-3 text-sm text-[var(--color-error)]">
          <p className="mt-1 text-sm text-[var(--color-ink)]">
            Your previous cart items won’t be restored automatically.
          </p>
        </div>
      ) : (
        <ol className="mt-4 grid gap-2 sm:grid-cols-5">
          {ORDER_PROGRESSION.map((stepStatus, idx) => (
            <li
              key={stepStatus}
              aria-current={idx === currentStepIndex ? "step" : undefined}
              className={`milestone flex gap-2 border-l-2 px-3 py-2 text-sm sm:flex-col sm:border-t-2 sm:border-l-0 ${idx <= currentStepIndex ? "text-[var(--color-teal)] border-current" : "border-[var(--color-border)] text-[var(--color-ink-muted)]"} ${idx === currentStepIndex ? "font-bold bg-[var(--color-teal-soft)]" : ""}`}
            >
              <span className="shrink-0">Step {idx + 1}</span>
              <span>
                {idx < currentStepIndex && "✓ "}
                {formatStatusLabel(stepStatus)}
              </span>
            </li>
          ))}
        </ol>
      )}

      <details>
        <summary className="action-link">Tracking details</summary>Server sequence #
        {snapshot.lastSeq}
      </details>
      {!compact && (isDelivered || isCancelled) && order ? (
        <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 text-sm text-[var(--color-ink)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {isDelivered ? "Delivery receipt" : "Cancellation receipt"}
            </span>
          </div>
          <p className="mt-1 text-[var(--color-ink-muted)]">
            {order.restaurant.name} · {units} {units === 1 ? "item" : "items"} · Total{" "}
            <strong className="text-[var(--color-ink)]">{formatPaiseInr(order.totalPaise)}</strong>{" "}
            · Placed {formatTimestamp(order.placedAt)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
