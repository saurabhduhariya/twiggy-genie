import { Button } from "../components/Button";
import type { Order } from "@twiggy/contracts";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "../auth/SessionContext";
import { formatPaiseInr } from "../cart/formatters";
import type { AppPath } from "../navigation/routes";
import { isAbortedError, normalizeError } from "../auth/errors";
import { formatStatusLabel, formatTimestamp } from "./OrderTrackingTimeline";

export type OrdersScreenProps = {
  onNavigate: (path: AppPath) => void;
};

function mergeDeduplicatedOrders(existing: readonly Order[], incoming: readonly Order[]): Order[] {
  const byId = new Map<string, Order>();
  for (const order of existing) {
    byId.set(order.id, order);
  }
  for (const order of incoming) {
    const prev = byId.get(order.id);
    const prevSeq = prev?.events.at(-1)?.seq ?? 0;
    const nextSeq = order.events.at(-1)?.seq ?? 0;
    if (!prev || nextSeq >= prevSeq) {
      byId.set(order.id, order);
    }
  }
  return [...byId.values()].sort((a, b) => Date.parse(b.placedAt) - Date.parse(a.placedAt));
}

export function OrdersScreen({ onNavigate }: OrdersScreenProps) {
  const { transport, sessionGeneration } = useSession();
  const [orders, setOrders] = useState<Order[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const opSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const generationRef = useRef(sessionGeneration);
  generationRef.current = sessionGeneration;

  const loadPage = useCallback(
    async (cursor: string | null, append: boolean) => {
      const opId = ++opSeqRef.current;
      const startGen = generationRef.current;
      const controller = new AbortController();

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMessage(null);

      try {
        const query = cursor ? { cursor, limit: 20 } : { limit: 20 };
        const page = await transport.orders(query, controller.signal);
        if (
          !mountedRef.current ||
          opSeqRef.current !== opId ||
          generationRef.current !== startGen
        ) {
          return;
        }
        setOrders((prev) =>
          append
            ? mergeDeduplicatedOrders(prev, page.orders)
            : mergeDeduplicatedOrders([], page.orders),
        );
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (
          !mountedRef.current ||
          opSeqRef.current !== opId ||
          generationRef.current !== startGen ||
          isAbortedError(err)
        ) {
          return;
        }
        setErrorMessage(normalizeError(err).message);
      } finally {
        if (mountedRef.current && opSeqRef.current === opId && generationRef.current === startGen) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [transport],
  );

  useEffect(() => {
    mountedRef.current = true;
    setOrders([]);
    setNextCursor(null);
    void loadPage(null, false);
    return () => {
      mountedRef.current = false;
      opSeqRef.current += 1;
    };
  }, [loadPage]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[var(--color-ink)]">Your orders</h1>
          <p className="mt-0.5 text-sm text-[var(--color-ink-muted)]">
            Server-verified order history, live tracking, and cancellation eligibility.
          </p>
        </div>
        <Button variant="secondary" onClick={() => void loadPage(null, false)} disabled={loading}>
          {loading ? "Refreshing…" : "Refresh orders"}
        </Button>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-error)]/30 bg-[var(--color-error-soft)] p-4 text-sm text-[var(--color-error)]"
        >
          <span>{errorMessage}</span>
          <Button variant="secondary" onClick={() => void loadPage(null, false)}>
            Retry
          </Button>
        </div>
      ) : null}

      {loading && orders.length === 0 ? (
        <section
          aria-label="Loading orders"
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-6 text-center text-sm text-[var(--color-ink-muted)]"
        >
          Loading your authoritative order history…
        </section>
      ) : orders.length === 0 && !errorMessage ? (
        <section
          aria-label="No orders yet"
          className="rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-6 text-center"
        >
          <h2 className="font-serif text-lg font-semibold text-[var(--color-ink)]">
            No orders placed yet
          </h2>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            Ask Twiggy Genie for meal recommendations and confirm a checkout review to place your
            first order.
          </p>
          <Button className="mt-4" onClick={() => onNavigate("/chat")}>
            Ask Genie
          </Button>
        </section>
      ) : (
        <ul className="space-y-3" aria-label="Order history">
          {orders.map((order) => (
            <li
              key={order.id}
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] p-4 shadow-sm transition hover:border-[var(--color-teal)]/40"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 break-words font-serif text-lg font-semibold text-[var(--color-ink)]">
                      {order.restaurant.name}
                    </h2>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        order.status === "CANCELLED"
                          ? "border-[var(--color-error)]/30 bg-[var(--color-error-soft)] text-[var(--color-error)]"
                          : order.status === "DELIVERED"
                            ? "border-[var(--color-teal)]/30 bg-[var(--color-teal-soft)] text-[var(--color-teal)]"
                            : "border-[var(--color-warning)]/30 bg-[var(--color-warning-soft)] text-[var(--color-warning)]"
                      }`}
                    >
                      {formatStatusLabel(order.status)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
                    Ref <span className="break-all font-mono">{order.id}</span> ·{" "}
                    {order.restaurant.cuisine} · Placed {formatTimestamp(order.placedAt)}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-base font-bold text-[var(--color-ink)]">
                    {formatPaiseInr(order.totalPaise)}
                  </p>
                  <p className="text-xs text-[var(--color-ink-muted)]">
                    Est. {order.etaMinutes} min
                  </p>
                </div>
              </div>

              <ul className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-2 text-xs text-[var(--color-ink)]">
                {order.items.map((item) => (
                  <li key={item.dishId} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-words">
                      {item.quantity} × {item.name}
                    </span>
                    <span className="shrink-0 font-medium">
                      {formatPaiseInr(item.unitPaise * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3 text-xs text-[var(--color-ink-muted)]">
                <span className="min-w-0 break-words">
                  Delivering to{" "}
                  <strong className="text-[var(--color-ink)]">{order.delivery.label}</strong> (
                  {order.delivery.city})
                </span>
                <Button variant="secondary" onClick={() => onNavigate(`/orders/${order.id}`)}>
                  View order &amp; tracking
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {nextCursor ? (
        <div className="flex justify-center pt-1">
          <Button
            variant="secondary"
            disabled={loadingMore}
            onClick={() => void loadPage(nextCursor, true)}
          >
            {loadingMore ? "Loading older orders…" : "Load older orders"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
