import type { Order } from "@twiggy/contracts";
import { Alert, Badge, Card, Divider } from "../components";
import { formatPaiseInr } from "../cart/formatters";
import type { AppPath } from "../navigation/routes";

type OrderConfirmedCardProps = {
  order: Order;
  onNavigate?: (path: AppPath) => void;
};

export function OrderConfirmedCard({ order, onNavigate }: OrderConfirmedCardProps) {
  return (
    <Card
      as="section"
      tone="elevated"
      aria-label="Order placement confirmation"
      className="border-2 border-[var(--color-success-border)] bg-[var(--color-surface-elevated)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold tracking-wide text-[var(--color-success)] uppercase">
            Order placed
          </p>
          <h2 className="mt-1 text-lg font-bold text-[var(--color-ink)]">
            {order.restaurant.name}
          </h2>
          <p className="text-xs text-[var(--color-ink-secondary)]">
            Delivering to {order.delivery.label} · {order.delivery.city} · ETA {order.etaMinutes} min
          </p>
        </div>
        <Badge tone="success">{order.status}</Badge>
      </div>

      <Divider />

      <ul className="flex flex-col gap-1.5 text-sm">
        {order.items.map((item) => (
          <li key={item.dishId} className="flex items-center justify-between gap-2">
            <span className="font-medium text-[var(--color-ink)]">
              {item.quantity}× {item.name}
            </span>
            <span className="tabular-price text-[var(--color-ink-secondary)]">
              {formatPaiseInr(item.quantity * item.unitPaise)}
            </span>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2.5 text-sm">
        <span className="font-semibold text-[var(--color-ink)]">Total paid</span>
        <span className="tabular-price font-bold text-[var(--color-ink)]">
          {formatPaiseInr(order.totalPaise)}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Alert tone="info">Track delivery updates or open your order history.</Alert>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate(`/orders/${order.id}`)}
            className="rounded-lg border border-[var(--color-teal-border)] bg-[var(--color-teal-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--color-teal)] transition hover:bg-[var(--color-teal)] hover:text-white"
          >
            Track this order
          </button>
        )}
      </div>
    </Card>
  );
}
