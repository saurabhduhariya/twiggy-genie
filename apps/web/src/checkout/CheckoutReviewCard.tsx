import { useEffect, useRef, useState } from "react";
import type { Action, Cart, ExtraPrompt, FirstPrompt, Profile } from "@twiggy/contracts";
import { Alert, ArrowIcon, Button } from "../components";
import { getAllergenLabel } from "../profile/validation";
import { formatVegType, formatExpiryStatus, formatPaiseInr } from "../cart/formatters";
import { CartTint } from "../cart/CartFeedback";
import { Restrictions } from "../cart/Restrictions";

type CheckoutReviewCardProps = {
  prompt: FirstPrompt | ExtraPrompt;
  profile: Profile | null;
  latestCart: Cart | null;
  nowMs: number;
  busy: boolean;
  uncertain: boolean;
  onAction: (action: Action, label: string, edit?: boolean) => void;
};

export function CheckoutReviewCard({
  prompt,
  profile,
  latestCart,
  nowMs,
  busy,
  uncertain,
  onAction,
}: CheckoutReviewCardProps) {
  const { preview, restaurant } = prompt;
  const { cart, address, requiresExtra } = preview;
  const final = prompt.kind === "extra";
  const total = formatPaiseInr(cart.totalPaise);
  const [time, setTime] = useState(nowMs);
  const clock = useRef({ initial: nowMs, start: Date.now() });
  const expiry = formatExpiryStatus(preview.expiresAt, Math.max(time, nowMs));
  useEffect(() => {
    if (expiry.expired) return;
    const timer = setInterval(
      () => setTime(clock.current.initial + Date.now() - clock.current.start),
      1000,
    );
    return () => clearInterval(timer);
  }, [expiry.expired]);
  const changed = latestCart?.id !== cart.id || latestCart.version !== cart.version;
  const invalid =
    changed ||
    expiry.expired ||
    profile?.addressId !== address.id ||
    !cart.etaMinutes ||
    restaurant.id !== cart.restaurantId;
  const label = final
    ? `Confirm high-value order · ${total}`
    : requiresExtra
      ? "Continue to final confirmation"
      : `Confirm & place order · ${total}`;
  return (
    <section
      className={invalid ? "checkout" : "checkout checkout-current"}
      aria-label={final ? "High-value order second confirmation" : "Checkout order review"}
    >
      <button
        type="button"
        className="action-link"
        onClick={() => {
          const thread = document.getElementById("conversation");
          thread?.focus({ preventScroll: true });
          thread?.scrollIntoView();
        }}
      >
        <ArrowIcon className="rotate-180" /> Back to conversation
      </button>
      <h2 id={invalid ? undefined : "checkout-heading"} tabIndex={-1} className="review-heading">
        {final ? "Final confirmation" : "Review your order"}
      </h2>
      {requiresExtra && (
        <p className="mb-2 font-semibold text-[var(--color-warning)]">
          Step {final ? 2 : 1} of 2 · <span>Above ₹2,000</span> ·{" "}
          {final
            ? "Your first approval did not place this order."
            : "You’ll confirm again before placing this order."}
        </p>
      )}
      <p>This is a simulated order. You won’t be charged.</p>
      {invalid && (
        <Alert
          tone="error"
          title="This checkout review is no longer valid"
          className="mt-4"
          action={
            latestCart && (
              <Button
                size="sm"
                disabled={busy || uncertain}
                onClick={() =>
                  onAction(
                    { kind: "review", cartVersion: latestCart.version },
                    "Request fresh checkout review",
                  )
                }
              >
                Request fresh review
              </Button>
            )
          }
        >
          {expiry.expired
            ? "Your review expired."
            : changed
              ? "Your cart changed. Check the latest items."
              : "Check your delivery and order details."}
        </Alert>
      )}
      <div className="review-columns">
        <div className="review-facts">
          <section>
            <h3 className="display">{restaurant.name}</h3>
            <p className="helper">
              {restaurant.cuisine} · {restaurant.city}
            </p>
            <ul aria-label="Checkout items">
              {cart.items.map(({ dish, quantity, linePaise }) => (
                <li key={dish.id} className="cart-line mt-4">
                  <CartTint dishId={dish.id} />
                  <div className="pair font-semibold">
                    <span>
                      {quantity}× {dish.name}
                    </span>
                    <span>{formatPaiseInr(linePaise)}</span>
                  </div>
                  <p className="helper">
                    {formatPaiseInr(dish.pricePaise)} each · {formatVegType(dish.vegType)}
                    {dish.jainFriendly ? " · Jain-friendly" : ""} · Spice {dish.spiceLevel}/5
                  </p>
                  <p className="helper">
                    {dish.allergens.length
                      ? `Declared allergens: ${dish.allergens.map(getAllergenLabel).join(", ")}`
                      : "No allergens listed."}
                  </p>
                </li>
              ))}
            </ul>
            <p className="helper">Cross-contact is possible.</p>
          </section>
          <section>
            <h3>Deliver to</h3>
            <p>
              {address.label} · {address.city}
            </p>
            {cart.etaMinutes && (
              <p className="helper">Estimated delivery · {cart.etaMinutes} min (simulated)</p>
            )}
          </section>
          <section>
            <h3>Diet and allergies</h3>
            {profile && <Restrictions profile={profile} limits={cart.limits} />}
          </section>
        </div>
        <div className="summary-paper space-y-4">
          <div className="pair amount">
            <span>Total payable</span>
            {total}
          </div>
          <div className="helper space-y-2 border-t border-dashed border-[var(--color-border-strong)] pt-4">
            <p className="pair">
              Budget{" "}
              <strong>
                {cart.budgetPaise === null ? "No cap" : formatPaiseInr(cart.budgetPaise)}
              </strong>
            </p>
            {cart.limits.maxTotal !== undefined && (
              <p className="pair">
                Saved order limit{" "}
                <strong>{formatPaiseInr(Math.round(cart.limits.maxTotal * 100))}</strong>
              </p>
            )}
            {cart.budgetPaise !== null && (
              <p className="text-[var(--color-success)]">
                ✓ {formatPaiseInr(cart.budgetPaise - cart.totalPaise)} left in your budget
              </p>
            )}
          </div>
          <p className="rounded-lg bg-[var(--color-warning-soft)] p-3 text-sm text-[var(--color-warning)]">
            {expiry.label}
          </p>
          {!invalid && (
            <Button
              className="decision"
              disabled={busy || uncertain}
              onKeyDown={(e) => {
                if (e.repeat) e.preventDefault();
              }}
              onClick={() => onAction({ kind: final ? "extra" : "first" }, label)}
            >
              {label}
            </Button>
          )}
          <div className="pair">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || uncertain}
              onClick={() => onAction({ kind: "decline" }, "Return to cart editing", true)}
            >
              Edit cart
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || uncertain}
              onClick={() => onAction({ kind: "decline" }, "Decline checkout review")}
            >
              Decline
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
