import { useState } from "react";
import type { Candidate } from "@twiggy/contracts";
import { formatPaiseInr } from "../cart/formatters";
import { Badge, Button } from "../components";
import { getAllergenLabel } from "../profile/validation";

function formatVegType(vegType: Candidate["dish"]["vegType"]): string {
  switch (vegType) {
    case "veg":
      return "Vegetarian";
    case "egg":
      return "Eggetarian";
    case "nonveg":
      return "Non-vegetarian";
  }
}

type RecommendationCardProps = {
  candidate: Candidate;
  cartVersion?: number;
  disabled?: boolean;
  onSelect?: (dishId: string, quantity: number, dishName: string) => void;
  swapFromDish?: { id: string; name: string } | null;
  onSwap?: (fromDishId: string, toDishId: string, fromName: string, toName: string) => void;
};

export function RecommendationCard({
  candidate,
  disabled = false,
  onSelect,
  swapFromDish = null,
  onSwap,
}: RecommendationCardProps) {
  const { dish, restaurant } = candidate;
  const [quantity, setQuantity] = useState(1);

  return (
    <article className="flex flex-col justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--color-teal-border)] bg-[var(--color-surface-elevated)] p-4 shadow-[var(--shadow-card)]">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="break-words text-xs font-semibold tracking-wide text-[var(--color-teal)] uppercase">
              {restaurant.name} · {restaurant.cuisine}
            </p>
            <h3 className="mt-1 break-words text-lg font-bold leading-snug text-[var(--color-ink)]">
              {dish.name}
            </h3>
          </div>
          <span className="tabular-price shrink-0 rounded-[var(--radius-sm)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-base font-bold text-[var(--color-ink)]">
            {formatPaiseInr(dish.pricePaise)}
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <Badge tone={dish.vegType === "veg" ? "teal" : "neutral"}>
            {formatVegType(dish.vegType)}
          </Badge>
          {dish.jainFriendly && <Badge tone="success">Jain-friendly</Badge>}
          <Badge tone="neutral">Spice {dish.spiceLevel}/5</Badge>
          <Badge tone="neutral">{dish.etaMinutes} min ETA</Badge>
          <Badge tone="neutral">{restaurant.rating.toFixed(1)}★</Badge>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[var(--color-ink-secondary)]">
          {dish.allergens.length > 0
            ? `Declared allergens: ${dish.allergens.map(getAllergenLabel).join(", ")}`
            : "No listed allergens in catalog (not a medical or cross-contact guarantee)."}
        </p>
      </div>

      <div className="flex flex-col gap-2.5 border-t border-[var(--color-border)] pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--color-ink-muted)]">
          <span>{restaurant.city} · Eligible for your profile</span>
        </div>

        {onSelect && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5">
              <label
                htmlFor={`qty-${dish.id}`}
                className="text-xs font-medium text-[var(--color-ink-secondary)]"
              >
                Qty
              </label>
              <select
                id={`qty-${dish.id}`}
                value={quantity}
                disabled={disabled}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="rounded-[var(--radius-sm)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] px-2 py-1 text-xs font-semibold text-[var(--color-ink)]"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {swapFromDish && onSwap && swapFromDish.id !== dish.id && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onSwap(swapFromDish.id, dish.id, swapFromDish.name, dish.name)}
                >
                  Swap into cart
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={disabled}
                onClick={() => onSelect(dish.id, quantity, dish.name)}
              >
                Add to cart
              </Button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
