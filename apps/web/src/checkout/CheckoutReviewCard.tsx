import type { Action, Cart, ExtraPrompt, FirstPrompt, Profile } from "@twiggy/contracts";
import { Alert, Badge, Button, Card, Divider } from "../components";
import { formatBudgetInr, getAllergenLabel, getDietLabel } from "../profile/validation";
import { formatExpiryStatus, formatPaiseInr } from "../cart/formatters";

type CheckoutReviewCardProps = {
  prompt: FirstPrompt | ExtraPrompt;
  profile: Profile | null;
  latestCart: Cart | null;
  nowMs: number;
  busy: boolean;
  uncertain: boolean;
  onAction: (action: Action, label: string) => void;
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
  const isExtraStage = prompt.kind === "extra";
  const requiresExtra = preview.requiresExtra;
  const totalLabel = formatPaiseInr(preview.cart.totalPaise);
  const expiry = formatExpiryStatus(preview.expiresAt, nowMs);

  const staleCart =
    latestCart !== null &&
    latestCart.id === preview.cart.id &&
    latestCart.version > preview.cart.version;

  const profileAddressChanged =
    profile !== null && profile.addressId !== null && profile.addressId !== preview.address.id;

  const invalidPreview = expiry.expired || staleCart || profileAddressChanged;
  const approveDisabled = busy || uncertain || invalidPreview;

  const currentCartVersion = latestCart?.version ?? preview.cart.version;

  return (
    <Card
      as="section"
      tone="elevated"
      aria-label={isExtraStage ? "High-value order second confirmation" : "Checkout order review"}
      className={
        isExtraStage
          ? "border-2 border-[var(--color-saffron)] bg-[var(--color-surface-elevated)]"
          : "border-2 border-[var(--color-teal)] bg-[var(--color-surface-elevated)]"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p
            className={`text-xs font-bold tracking-wide uppercase ${
              isExtraStage ? "text-[var(--color-saffron)]" : "text-[var(--color-teal)]"
            }`}
          >
            {isExtraStage
              ? "High-value order · Final confirmation (Step 2 of 2)"
              : requiresExtra
                ? "Checkout review · High-value order (Step 1 of 2)"
                : "Checkout review · Ready for approval"}
          </p>
          <h2 id={invalidPreview ? undefined : "checkout-heading"} tabIndex={-1} className="mt-1 text-lg font-bold text-[var(--color-ink)]">
            {restaurant.name}
          </h2>
          <p className="text-xs text-[var(--color-ink-secondary)]">
            {restaurant.cuisine} · {restaurant.city} · Cart v{preview.cart.version}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {requiresExtra && <Badge tone="saffron">Above ₹2,000</Badge>}
          <Badge tone={expiry.expired ? "error" : "neutral"}>{expiry.label}</Badge>
        </div>
      </div>

      {isExtraStage && (
        <div className="mt-3">
          <Alert tone="warning" title="Second explicit confirmation required">
            Orders above ₹2,000 require a separate final confirmation before placement. Your first
            approval did not place this order. Confirm below to place the order for{" "}
            <strong>{totalLabel}</strong>.
          </Alert>
        </div>
      )}

      {!isExtraStage && requiresExtra && (
        <div className="mt-3">
          <Alert tone="info" title="Two-step high-value checkout">
            This order totals <strong>{totalLabel}</strong> (above ₹2,000). Continuing will open a
            separate second confirmation step before any order is placed.
          </Alert>
        </div>
      )}

      {invalidPreview && (
        <div className="mt-3">
          <Alert
            tone="error"
            title="This checkout review is no longer valid"
            action={
              <Button
                variant="primary"
                size="sm"
                disabled={busy || uncertain}
                onClick={() =>
                  onAction(
                    { kind: "review", cartVersion: currentCartVersion },
                    "Request fresh checkout review",
                  )
                }
              >
                Request fresh review
              </Button>
            }
          >
            {expiry.expired
              ? "This preview has expired. Request a fresh review before approving."
              : staleCart
                ? `Your cart updated to v${latestCart?.version} after this review (v${preview.cart.version}) was created.`
                : "Your active delivery address changed after this review was created."}
          </Alert>
        </div>
      )}

      <Divider />

      <ul className="flex flex-col gap-2 text-sm" aria-label="Checkout items">
        {preview.cart.items.map((line) => (
          <li key={line.dish.id} className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-semibold text-[var(--color-ink)]">
                {line.quantity}× {line.dish.name}
              </p>
              <p className="tabular-price text-xs text-[var(--color-ink-secondary)]">
                {formatPaiseInr(line.dish.pricePaise)} each
              </p>
            </div>
            <span className="tabular-price shrink-0 font-semibold text-[var(--color-ink)]">
              {formatPaiseInr(line.linePaise)}
            </span>
          </li>
        ))}
      </ul>

      <Divider />

      <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-semibold text-[var(--color-ink-muted)] uppercase">
            Delivery address
          </dt>
          <dd className="mt-0.5 font-medium text-[var(--color-ink)]">
            {preview.address.label} · {preview.address.city}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[var(--color-ink-muted)] uppercase">
            Estimated delivery
          </dt>
          <dd className="tabular-price mt-0.5 font-medium text-[var(--color-ink)]">
            {preview.cart.etaMinutes ?? restaurant.priceBand * 15} min
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[var(--color-ink-muted)] uppercase">
            Dietary &amp; allergen rules
          </dt>
          <dd className="mt-0.5 flex flex-wrap gap-1.5">
            {profile ? (
              <>
                <Badge tone="teal">{getDietLabel(profile.diet)}</Badge>
                {profile.allergens.length > 0 ? (
                  profile.allergens.map((a) => (
                    <Badge key={a} tone="saffron">
                      No {getAllergenLabel(a)}
                    </Badge>
                  ))
                ) : (
                  <Badge tone="neutral">No allergen exclusions</Badge>
                )}
              </>
            ) : (
              <span className="text-xs text-[var(--color-ink-secondary)]">Server verified</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-[var(--color-ink-muted)] uppercase">
            Budget cap
          </dt>
          <dd className="tabular-price mt-0.5 font-medium text-[var(--color-ink)]">
            {preview.cart.budgetPaise !== null
              ? formatPaiseInr(preview.cart.budgetPaise)
              : profile
                ? formatBudgetInr(profile.budget)
                : "No cap"}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-4 py-3">
        <span className="text-sm font-semibold text-[var(--color-ink)]">
          Exact payable total
        </span>
        <span className="tabular-price text-xl font-bold text-[var(--color-ink)]">
          {totalLabel}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {isExtraStage ? (
          <Button
            variant="primary"
            disabled={approveDisabled}
            loading={busy}
            loadingLabel="Placing order…"
            onClick={() =>
              onAction({ kind: "extra" }, `Confirm high-value order (${totalLabel})`)
            }
          >
            Confirm high-value order ({totalLabel})
          </Button>
        ) : requiresExtra ? (
          <Button
            variant="primary"
            disabled={approveDisabled}
            loading={busy}
            loadingLabel="Preparing final confirmation…"
            onClick={() =>
              onAction({ kind: "first" }, `Continue to final confirmation (${totalLabel})`)
            }
          >
            Continue to final confirmation
          </Button>
        ) : (
          <Button
            variant="primary"
            disabled={approveDisabled}
            loading={busy}
            loadingLabel="Placing order…"
            onClick={() =>
              onAction({ kind: "first" }, `Confirm & place order (${totalLabel})`)
            }
          >
            Confirm &amp; place order ({totalLabel})
          </Button>
        )}

        <Button
          variant="secondary"
          disabled={busy || uncertain}
          onClick={() => onAction({ kind: "decline" }, "Decline checkout review")}
        >
          Decline
        </Button>

        <Button
          variant="ghost"
          size="sm"
          disabled={busy || uncertain}
          onClick={() => onAction({ kind: "decline" }, "Return to cart editing")}
        >
          Edit cart
        </Button>
      </div>
    </Card>
  );
}
