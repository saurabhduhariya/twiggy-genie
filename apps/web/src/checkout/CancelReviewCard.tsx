import { useEffect, useRef } from "react";
import { Button } from "../components/Button";
import type { Prompt, Order } from "@twiggy/contracts";
import { formatPaiseInr } from "../cart/formatters";

export type CancelReviewCardProps = {
  prompt: Extract<Prompt, { kind: "cancel" }>;
  order?: Order | null;
  busy: boolean;
  onConfirm: () => void;
  onDecline: () => void;
};

export function CancelReviewCard({
  prompt,
  order,
  busy,
  onConfirm,
  onDecline,
}: CancelReviewCardProps) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus();
  }, []);
  const matchedOrder = order && order.id === prompt.orderId ? order : null;

  return (
    <section
      aria-label="Order cancellation review"
      className="rounded-xl border-2 border-[var(--color-error)]/40 bg-[var(--color-surface-elevated)] p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="mt-0.5 font-serif text-lg font-semibold text-[var(--color-ink)]">
            Cancel order at {matchedOrder?.restaurant.name ?? "this restaurant"}
          </h3>
          <p className="mt-0.5 font-mono text-sm text-[var(--color-ink-muted)]">
            Order reference · {prompt.orderId}
          </p>
        </div>
        {matchedOrder ? (
          <span className="rounded-lg bg-[var(--color-surface-subtle)] px-2.5 py-1 text-sm font-semibold text-[var(--color-ink)]">
            {formatPaiseInr(matchedOrder.totalPaise)}
          </span>
        ) : null}
      </div>

      {matchedOrder ? (
        <ul className="mt-3 space-y-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-sm text-[var(--color-ink)]">
          {matchedOrder.items.map((item) => (
            <li key={item.dishId} className="flex items-center justify-between gap-2">
              <span>
                {item.quantity} × {item.name}
              </span>
              <span className="font-medium">{formatPaiseInr(item.unitPaise * item.quantity)}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <p className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-subtle)] px-3 py-2 text-sm text-[var(--color-ink)]">
        {prompt.text}
      </p>

      <p className="mt-3 text-sm text-[var(--color-ink-muted)]">
        Cancellation is permanent. Previous cart items will not be restored automatically.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button ref={keep} variant="secondary" disabled={busy} onClick={onDecline}>
          Keep order
        </Button>
        <Button variant="destructive" disabled={busy || !matchedOrder} onClick={onConfirm}>
          {busy ? "Submitting…" : "Confirm cancellation"}
        </Button>
      </div>
    </section>
  );
}
