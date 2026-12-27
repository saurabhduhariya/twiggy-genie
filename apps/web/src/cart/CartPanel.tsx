import type { Action, Cart, Dish, Profile } from "@twiggy/contracts";
import { useState } from "react";
import {
  Alert,
  BagIcon,
  Badge,
  Button,
  Card,
  Divider,
  EmptyState,
  SectionHeading,
} from "../components";
import { getAllergenLabel, getDietLabel } from "../profile/validation";
import { formatPaiseInr } from "./formatters";

type CartPanelProps = {
  cart: Cart | null;
  profile: Profile | null;
  hasActiveConversation: boolean;
  chatBusy: boolean;
  chatUncertain: boolean;
  hasActiveReview: boolean;
  cartRefreshing: boolean;
  cartError: string | null;
  clearCartDisabled: boolean;
  clearCartBusy: boolean;
  clearCartFeedback: { tone: "success" | "error"; message: string } | null;
  quantityStatus: "updating" | "uncertain" | null;
  swapCandidates?: readonly Dish[];
  onRefreshCart: () => void;
  onClearCart: (version: number) => void;
  onReconcileQuantity: () => void;
  onContinue?: () => void;
  onAction: (action: Action, label: string) => void;
};

export function CartPanel({
  cart,
  profile,
  hasActiveConversation,
  chatBusy,
  chatUncertain,
  hasActiveReview,
  cartRefreshing,
  cartError,
  clearCartDisabled,
  clearCartBusy,
  clearCartFeedback,
  quantityStatus,
  swapCandidates = [],
  onRefreshCart,
  onClearCart,
  onReconcileQuantity,
  onContinue,
  onAction,
}: CartPanelProps) {
  const [cartToClear, setCartToClear] = useState<Cart | null>(null);
  const confirmingClear =
    cartToClear !== null &&
    cartToClear.id === cart?.id &&
    cartToClear.version === cart.version;
  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const totalPaise = cart?.totalPaise ?? 0;
  const totalLabel = formatPaiseInr(totalPaise);

  const budgetPaise = cart
    ? cart.budgetPaise
    : profile && profile.budget !== null
      ? Math.round(profile.budget * 100)
      : null;
  const orderBudget = cart?.limits.maxTotal;
  const remainingPaise = budgetPaise !== null ? budgetPaise - totalPaise : null;
  const overBudget = remainingPaise !== null && remainingPaise < 0;

  const actionsDisabled = !hasActiveConversation || chatBusy || chatUncertain || cartRefreshing;
  const canReview =
    Boolean(cart && cart.items.length > 0 && cart.violations.length === 0) &&
    !actionsDisabled &&
    !hasActiveReview;

  return (
    <Card as="section" tone="elevated" aria-label="Cart summary panel">
      <SectionHeading
        title="Your cart"
        subtitle={
          budgetPaise !== null
            ? `Cap ${formatPaiseInr(budgetPaise)}`
            : "No budget cap"
        }
        action={cart && (
          <div className="flex items-center gap-1.5">
            <Badge tone="neutral">v{cart.version}</Badge>
            <Badge tone="teal">
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </Badge>
          </div>
        )}
      />

      {profile && (
        <p className="mt-2 text-xs text-[var(--color-ink-secondary)]">
          {getDietLabel(profile.diet)}
          {profile.allergens.length > 0
            ? ` · Excludes ${profile.allergens.map(getAllergenLabel).join(", ")}`
            : " · No allergen exclusions"}
        </p>
      )}

      {orderBudget !== undefined && (
        <p className="mt-2 text-xs text-[var(--color-ink-secondary)]">
          This order has a saved limit of {formatPaiseInr(Math.round(orderBudget * 100))}.
        </p>
      )}

      <Divider />

      {cartError && (
        <div className="mb-3">
          <Alert tone="error">{cartError}</Alert>
        </div>
      )}

      {clearCartFeedback && (clearCartFeedback.tone === "error" || itemCount === 0) && (
        <div className="mb-3">
          <Alert tone={clearCartFeedback.tone}>{clearCartFeedback.message}</Alert>
        </div>
      )}

      {cart && (cart.items.length > 0 || Object.keys(cart.limits).length > 0) && (
        <fieldset className="mb-3 flex flex-col items-start gap-2" aria-label="Cart reset">
          {confirmingClear && (
            <p className="text-sm text-[var(--color-ink-secondary)]">
              Clear all items and saved limits for this order? Your profile preferences still apply.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={clearCartDisabled && !confirmingClear}
              loading={clearCartBusy}
              loadingLabel="Clearing cart…"
              aria-expanded={confirmingClear}
              onClick={() => setCartToClear(confirmingClear ? null : cart)}
            >
              {confirmingClear ? "Keep cart" : "Clear cart"}
            </Button>
            {confirmingClear && (
              <Button
                variant="destructive"
                size="sm"
                disabled={clearCartDisabled}
                onClick={() => {
                  setCartToClear(null);
                  onClearCart(cart.version);
                }}
              >
                Clear cart and start over
              </Button>
            )}
          </div>
        </fieldset>
      )}

      {cart && cart.violations.length > 0 && (
        <div className="mb-3">
          <Alert tone="warning" title="Cart restrictions need attention">
            Server reported: {cart.violations.join(", ")}. Adjust items before checkout review.
          </Alert>
        </div>
      )}

      {quantityStatus === "updating" && (
        <p role="status" className="mb-3 text-sm text-[var(--color-ink-secondary)]">
          Updating quantity…
        </p>
      )}

      {quantityStatus === "uncertain" ? (
        <div className="mb-3">
          <Alert tone="warning" title="Quantity update unconfirmed">
            Check whether the update went through before trying again.
            <Button className="mt-2" variant="secondary" size="sm" onClick={onReconcileQuantity}>
              Check quantity update
            </Button>
          </Alert>
        </div>
      ) : chatUncertain ? (
        <div className="mb-3">
          <Alert tone="warning">
            Cart controls are locked until the uncertain turn is reconciled.
          </Alert>
        </div>
      ) : null}

      {itemCount > 0 && (
        <p className="mb-2 text-xs text-[var(--color-ink-secondary)]">
          You can add more dishes from this restaurant before checkout.
        </p>
      )}

      {cart && cart.items.length > 0 ? (
        <ul className="flex flex-col gap-3 text-sm" aria-label="Cart items">
          {cart.items.map((line) => {
            const eligibleSwaps = swapCandidates.filter(
              (cand) =>
                cand.eligible &&
                cand.restaurantId === line.dish.restaurantId &&
                cand.id !== line.dish.id,
            );

            return (
              <li
                key={line.dish.id}
                className="rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--color-ink)]">
                      {line.quantity}× {line.dish.name}
                    </p>
                    <p className="tabular-price text-xs text-[var(--color-ink-secondary)]">
                      {formatPaiseInr(line.dish.pricePaise)} each
                    </p>
                  </div>
                  <span className="tabular-price shrink-0 font-bold text-[var(--color-ink)]">
                    {formatPaiseInr(line.linePaise)}
                  </span>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={actionsDisabled || line.quantity <= 1}
                      aria-label={`Decrease quantity of ${line.dish.name}`}
                      onClick={() =>
                        onAction(
                          {
                            kind: "setQuantity",
                            dishId: line.dish.id,
                            cartVersion: cart.version,
                            quantity: line.quantity - 1,
                          },
                          `Decrease ${line.dish.name} to ${line.quantity - 1}`,
                        )
                      }
                    >
                      −
                    </Button>
                    <output
                      className="tabular-price min-w-[2ch] text-center text-xs font-semibold text-[var(--color-ink)]"
                      aria-label={`Quantity of ${line.dish.name}: ${line.quantity}`}
                    >
                      {line.quantity}
                    </output>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={actionsDisabled || itemCount >= 50 || line.quantity >= 50}
                      aria-label={`Increase quantity of ${line.dish.name}`}
                      onClick={() =>
                        onAction(
                          {
                            kind: "setQuantity",
                            dishId: line.dish.id,
                            cartVersion: cart.version,
                            quantity: line.quantity + 1,
                          },
                          `Increase ${line.dish.name} to ${line.quantity + 1}`,
                        )
                      }
                    >
                      +
                    </Button>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={actionsDisabled}
                    aria-label={`Remove ${line.dish.name} from cart`}
                    onClick={() =>
                      onAction(
                        {
                          kind: "remove",
                          dishId: line.dish.id,
                          cartVersion: cart.version,
                        },
                        `Remove ${line.dish.name}`,
                      )
                    }
                  >
                    Remove
                  </Button>
                </div>

                {eligibleSwaps.length > 0 && (
                  <div className="mt-2 border-t border-[var(--color-border)] pt-2">
                    <p className="text-[0.6875rem] font-semibold tracking-wide text-[var(--color-ink-muted)] uppercase">
                      Eligible swap
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {eligibleSwaps.map((alt) => (
                        <Button
                          key={alt.id}
                          variant="secondary"
                          size="sm"
                          disabled={actionsDisabled}
                          onClick={() =>
                            onAction(
                              {
                                kind: "swap",
                                fromDishId: line.dish.id,
                                toDishId: alt.id,
                                cartVersion: cart.version,
                              },
                              `Swap ${line.dish.name} for ${alt.name}`,
                            )
                          }
                        >
                          Swap for {alt.name} ({formatPaiseInr(alt.pricePaise)})
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon={<BagIcon size={22} />}
          title={cart ? "Your cart is empty" : "Cart not loaded yet"}
          description={
            cart
              ? "Select an eligible recommendation in chat or ask Genie to add dishes."
              : "Refresh to see what’s in your saved cart."
          }
        />
      )}

      {cart && cart.items.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {!hasActiveConversation && !chatUncertain && !chatBusy && onContinue && (
            <>
              <p className="text-sm">Send Genie a message to edit or review this saved cart.</p>
              <Button onClick={onContinue}>Continue in Genie</Button>
            </>
          )}
          <Button
            variant="primary"
            size="sm"
            disabled={!canReview}
            loading={chatBusy && quantityStatus === null}
            loadingLabel="Updating cart…"
            onClick={() =>
              onAction(
                { kind: "review", cartVersion: cart.version },
                "Review order for checkout",
              )
            }
            className="w-full"
          >
            {hasActiveReview ? "Checkout review open" : "Review order"}
          </Button>
        </div>
      )}

      <div className="mt-2.5">
        <Button
          variant="secondary"
          size="sm"
          loading={cartRefreshing}
          loadingLabel="Refreshing cart…"
          disabled={chatBusy}
          onClick={onRefreshCart}
          className="w-full"
        >
          Refresh cart
        </Button>
      </div>

      {cart && (
        <>
          <Divider />
          <div className="flex flex-col gap-1.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[var(--color-ink-muted)]">Server total</span>
              <span className="tabular-price font-bold text-[var(--color-ink)]">{totalLabel}</span>
            </div>
            {remainingPaise !== null && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--color-ink-muted)]">
                  {overBudget ? "Over budget by" : "Remaining budget"}
                </span>
                <span
                  className={`tabular-price font-semibold ${
                    overBudget ? "text-[var(--color-error)]" : "text-[var(--color-teal)]"
                  }`}
                >
                  {formatPaiseInr(Math.abs(remainingPaise))}
                </span>
              </div>
            )}
            {cart.etaMinutes !== null && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--color-ink-muted)]">Estimated delivery</span>
                <span className="tabular-price font-medium text-[var(--color-ink-secondary)]">
                  {cart.etaMinutes} min
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
