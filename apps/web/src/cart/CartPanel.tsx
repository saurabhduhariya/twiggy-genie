import type { Action, Cart, Dish, Profile } from "@twiggy/contracts";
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
import { formatBudgetInr, getAllergenLabel, getDietLabel } from "../profile/validation";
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
  swapCandidates?: readonly Dish[];
  onRefreshCart: () => void;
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
  swapCandidates = [],
  onRefreshCart,
  onAction,
}: CartPanelProps) {
  const itemCount = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const totalPaise = cart?.totalPaise ?? 0;
  const totalLabel = formatPaiseInr(totalPaise);

  const budgetPaise =
    cart?.budgetPaise ?? (profile && profile.budget !== null ? profile.budget * 100 : null);
  const remainingPaise = budgetPaise !== null ? budgetPaise - totalPaise : null;
  const overBudget = remainingPaise !== null && remainingPaise < 0;

  const actionsDisabled = !hasActiveConversation || chatBusy || chatUncertain;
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
            : profile
              ? `Cap ${formatBudgetInr(profile.budget)}`
              : "No budget cap"
        }
        action={
          <div className="flex items-center gap-1.5">
            {cart && <Badge tone="neutral">v{cart.version}</Badge>}
            <Badge tone="teal">
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </Badge>
          </div>
        }
      />

      {profile && (
        <p className="mt-2 text-xs text-[var(--color-ink-secondary)]">
          {getDietLabel(profile.diet)}
          {profile.allergens.length > 0
            ? ` · Excludes ${profile.allergens.map(getAllergenLabel).join(", ")}`
            : " · No allergen exclusions"}
        </p>
      )}

      <Divider />

      {cartError && (
        <div className="mb-3">
          <Alert tone="error">{cartError}</Alert>
        </div>
      )}

      {cart && cart.violations.length > 0 && (
        <div className="mb-3">
          <Alert tone="warning" title="Cart restrictions need attention">
            Server reported: {cart.violations.join(", ")}. Adjust items before checkout review.
          </Alert>
        </div>
      )}

      {chatUncertain && (
        <div className="mb-3">
          <Alert tone="warning">
            Cart controls are locked until the uncertain turn is reconciled.
          </Alert>
        </div>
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
              : "Ask Genie for dishes or check your saved cart snapshot."
          }
        />
      )}

      {cart && cart.items.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={!canReview}
            loading={chatBusy}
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
          loadingLabel="Loading cart…"
          disabled={chatBusy}
          onClick={onRefreshCart}
          className="w-full"
        >
          Check cart snapshot
        </Button>
      </div>

      <Divider />

      <div className="flex flex-col gap-1.5 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-[var(--color-ink-muted)]">Server total</span>
          <span className="tabular-price font-bold text-[var(--color-ink)]">{totalLabel}</span>
        </div>
        {cart && remainingPaise !== null && (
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
        {cart?.etaMinutes !== null && cart?.etaMinutes !== undefined && (
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--color-ink-muted)]">Estimated delivery</span>
            <span className="tabular-price font-medium text-[var(--color-ink-secondary)]">
              {cart.etaMinutes} min
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}
