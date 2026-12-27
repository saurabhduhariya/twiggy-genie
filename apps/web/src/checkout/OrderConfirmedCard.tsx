import type { Order } from "@twiggy/contracts";
import { Button, Card, CheckCircleIcon, Divider } from "../components";
import { formatPaiseInr } from "../cart/formatters";
import type { AppPath } from "../navigation/routes";

type OrderConfirmedCardProps = {
  order: Order;
  onNavigate?: (path: AppPath) => void;
};

export function OrderConfirmedCard({ order, onNavigate }: OrderConfirmedCardProps) {
  return (
    <Card
      id="current-order"
      tabIndex={-1}
      as="section"
      tone="elevated"
      aria-label="Order placement confirmation"
      className="verified-receipt border-2 border-[var(--color-success-border)] bg-[var(--color-surface-elevated)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[var(--color-success)]">
            {order.status !== "CANCELLED" && <CheckCircleIcon className="inline-block mr-1" />}
            {order.status === "CANCELLED"
              ? "Cancellation receipt"
              : order.status === "DELIVERED"
                ? "Delivery receipt"
                : "Order placed"}{" "}
            · simulated
          </p>
          <h2 className="mt-1 text-lg font-bold text-[var(--color-ink)]">
            {order.restaurant.name}
          </h2>
          <p className="text-sm text-[var(--color-ink-secondary)]">
            Delivery address · {order.delivery.label} · {order.delivery.city}
          </p>
        </div>
        <details>
          <summary className="action-link">Order reference</summary>
          <code>{order.id}</code>
        </details>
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
        <span className="font-semibold text-[var(--color-ink)]">Order total</span>
        <span className="tabular-price font-bold text-[var(--color-ink)]">
          {formatPaiseInr(order.totalPaise)}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <span className="helper">Original estimate · {order.etaMinutes} min</span>
        {onNavigate && (
          <Button onClick={() => onNavigate(`/orders/${order.id}`)}>
            {order.status === "CANCELLED" || order.status === "DELIVERED"
              ? "View receipt"
              : "Track this order"}
          </Button>
        )}
      </div>
    </Card>
  );
}
