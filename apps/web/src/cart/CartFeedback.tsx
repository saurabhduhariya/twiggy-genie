import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Action, Cart } from "@twiggy/contracts";
import { formatPaiseInr } from "./formatters";

type Change = {
  version: number;
  dishId: string;
  quantity: number;
  name: string;
  previousAmount: number | null;
  previousTotal: number;
  total: number;
};

// The server may emit more than one snapshot per turn. Only a newer cart with
// a changed line can supply feedback. Never calculate a future price locally.
export function cartChange(
  before: Cart | null,
  after: Cart | null,
  action: Action["kind"] | null,
): Change | null {
  if (!before || !after || before.id !== after.id || before.version >= after.version) return null;
  if (action !== "select" && action !== "swap" && action !== "setQuantity") return null;
  for (const item of after.items) {
    const previous = before.items.find((line) => line.dish.id === item.dish.id);
    if (item.quantity === (previous?.quantity ?? 0)) continue;
    if (action !== "setQuantity" && item.quantity < (previous?.quantity ?? 0)) continue;
    return {
      version: after.version,
      dishId: item.dish.id,
      name: item.dish.name,
      quantity: item.quantity,
      previousAmount: action === "setQuantity" && previous ? previous.linePaise : null,
      previousTotal: before.totalPaise,
      total: after.totalPaise,
    };
  }
  return null;
}

const ChangeContext = createContext<Change | null>(null);

export function CartFeedback({
  cart,
  action,
  children,
}: {
  cart: Cart | null;
  action: Action["kind"] | null;
  children: ReactNode;
}) {
  const previous = useRef(cart);
  const [change, setChange] = useState<Change | null>(null);
  useLayoutEffect(() => {
    if (previous.current === cart) return;
    const next = cartChange(previous.current, cart, action);
    previous.current = cart;
    if (next || !cart || cart.version !== change?.version || !action) setChange(next);
  }, [cart, action, change]);
  // Prevent reopening a drawer from replaying an old change. This timer
  // only retires the visual cue and never locks or unlocks a control.
  const [cue, setCue] = useState<Change | null>(null);
  useLayoutEffect(() => {
    setCue(change);
    if (!change) return;
    const timer = setTimeout(() => setCue(null), 200);
    return () => clearTimeout(timer);
  }, [change]);
  return (
    <ChangeContext.Provider value={cue}>
      <div aria-live="polite" className="sr-only" aria-atomic="true">
        {change &&
          `Cart updated. ${change.name}, quantity ${change.quantity}. Total ${formatPaiseInr(change.total)}.`}
      </div>
      {children}
    </ChangeContext.Provider>
  );
}

export function CartTint({ dishId }: { dishId: string }) {
  const cue = useContext(ChangeContext);
  return cue?.dishId === dishId && cue.previousAmount === null ? (
    <span aria-hidden="true" className="cart-tint" key={cue.version} />
  ) : null;
}

export function CartPrice({ dishId, paise }: { dishId?: string; paise: number }) {
  const cue = useContext(ChangeContext);
  const amount = formatPaiseInr(paise);
  if (!cue || cue.previousAmount === null || (dishId && dishId !== cue.dishId)) return amount;
  const old = dishId ? cue.previousAmount : cue.previousTotal;
  if (old === paise) return amount;
  return (
    <span className="changed-amount" key={cue.version}>
      <span aria-hidden="true" className="previous-amount" data-amount={formatPaiseInr(old)} />
      <span>{amount}</span>
    </span>
  );
}
