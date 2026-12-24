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
  const matchedOrder = order && order.id === prompt.orderId ? order : null;

  return (
    <section
      aria-label="Order cancellation review"
      className="rounded-xl border-2 border-danger/40 bg-surface p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-danger">
            Explicit cancellation confirmation required
          </p>
          <h3 className="mt-0.5 font-serif text-lg font-semibold text-ink">
            Cancel order at {matchedOrder?.restaurant.name ?? "this restaurant"}
          </h3>
          <p className="mt-0.5 font-mono text-xs text-ink-soft">
            Order reference: {prompt.orderId.slice(0, 8)}
          </p>
        </div>
        {matchedOrder ? (
          <span className="rounded-lg bg-paper-alt px-2.5 py-1 text-sm font-semibold text-ink">
            {formatPaiseInr(matchedOrder.totalPaise)}
          </span>
        ) : null}
      </div>

      {matchedOrder ? (
        <ul className="mt-3 space-y-1 rounded-lg border border-line bg-paper-alt px-3 py-2 text-xs text-ink">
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

      <p className="mt-3 rounded-lg border border-line bg-paper-alt px-3 py-2 text-sm text-ink">
        {prompt.text}
      </p>

      <p className="mt-3 text-xs text-ink-soft">
        Cancelling this order is permanent once confirmed by the server. Previous cart items will
        not be restored automatically.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Submitting…" : "Confirm cancellation"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onDecline}
          className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium text-ink transition hover:bg-paper-alt disabled:cursor-not-allowed disabled:opacity-50"
        >
          Keep order
        </button>
      </div>
    </section>
  );
}
