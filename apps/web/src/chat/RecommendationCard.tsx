import { useId, useState } from "react";
import type { Action, Candidate, Cart, Prompt } from "@twiggy/contracts";
import { formatPaiseInr, formatVegType } from "../cart/formatters";
import { Button } from "../components";
import { getAllergenLabel } from "../profile/validation";

type MenuProps = {
  prompt: Extract<Prompt, { kind: "recommend" }>;
  cart: Cart | null;
  disabled: boolean;
  pending: Action | null;
  onAction: (action: Action, label: string) => void;
};

export function Recommendations({ prompt, cart, disabled, pending, onAction }: MenuProps) {
  const [limit, setLimit] = useState(3);
  const base = useId();
  const { candidates, cartVersion } = prompt;
  const current = candidates.findIndex((c) => c.restaurant.id === cart?.restaurantId);
  const groups: { start: number; rows: Candidate[] }[] = [];
  candidates.forEach((candidate, index) => {
    const last = groups.at(-1);
    if (last?.rows[0]?.restaurant.id === candidate.restaurant.id) last.rows.push(candidate);
    else groups.push({ start: index, rows: [candidate] });
  });
  function reveal(next: number, target: number) {
    setLimit(Math.max(next, limit));
    requestAnimationFrame(() => document.getElementById(`${base}-${target}`)?.focus());
  }
  if (cart?.version !== cartVersion)
    return (
      <p>
        {cart
          ? "Your cart changed. Ask Genie for fresh recommendations."
          : "Refresh your cart to check which dishes you can add."}
      </p>
    );
  return (
    <section className="menu-results" aria-label="Food recommendations">
      {current > 0 && (
        <button type="button" className="action-link" onClick={() => reveal(current + 3, current)}>
          Jump to your cart’s restaurant ↓
        </button>
      )}
      {groups.map(({ start, rows }) => {
        const restaurant = rows[0]?.restaurant;
        if (!restaurant || start >= limit) return null;
        const separate = Boolean(cart.restaurantId && cart.restaurantId !== restaurant.id);
        const heading = `${base}-group-${start}`;
        return (
          <section key={start} aria-labelledby={heading} className="mt-4">
            <div className="pair border-b border-[var(--color-border-strong)] pb-3">
              <div>
                <h2 className="dish-name inline" id={heading}>
                  {restaurant.name}
                </h2>{" "}
                <span className="helper">
                  {restaurant.cuisine} · {rows.length} {rows.length === 1 ? "dish" : "dishes"}
                </span>
              </div>
              <span className="helper">
                Restaurant {restaurant.rating.toFixed(1)} <span className="star">★</span>
              </span>
            </div>
            {separate && (
              <p className="helper mt-2">
                Separate order · Clearing your cart removes current items and saved order limits.
              </p>
            )}
            {rows.slice(0, limit - start).map((candidate, offset) => {
              const { dish } = candidate;
              const matches = candidates.filter(
                (c) => c.restaurant.id === restaurant.id && c.dish.name === dish.name,
              );
              const option =
                matches.length > 1
                  ? `Option ${matches.indexOf(candidate) + 1} of ${matches.length}`
                  : "";
              const source = cart.items.length === 1 ? cart.items[0]?.dish : null;
              const adding = pending?.kind === "select" && pending.dishId === dish.id;
              const swapping = pending?.kind === "swap" && pending.toDishId === dish.id;
              return (
                <RecommendationCard
                  key={dish.id}
                  id={`${base}-${start + offset}`}
                  candidate={candidate}
                  option={option}
                  disabled={disabled}
                  separateOrder={separate}
                  busy={adding}
                  swapping={swapping}
                  onSelect={(quantity) =>
                    onAction(
                      { kind: "select", dishId: dish.id, cartVersion, quantity },
                      `Add ${quantity}× ${dish.name} ${option}`.trim(),
                    )
                  }
                  {...(source && source.id !== dish.id && !separate
                    ? {
                        swap: {
                          name: source.name,
                          run: () =>
                            onAction(
                              {
                                kind: "swap",
                                fromDishId: source.id,
                                toDishId: dish.id,
                                cartVersion,
                              },
                              `Swap ${source.name} for ${dish.name}`,
                            ),
                        },
                      }
                    : {})}
                />
              );
            })}
          </section>
        );
      })}
      <p className="helper mt-4">
        Cross-contact is possible.
        {cart.items.length > 1 && " Choose which dish to swap in your cart."}
      </p>
      {limit < candidates.length && (
        <Button className="mt-3" variant="secondary" onClick={() => reveal(limit + 3, limit)}>
          Show {Math.min(3, candidates.length - limit)} more
        </Button>
      )}
    </section>
  );
}

export function RecommendationCard({
  candidate,
  id,
  option = "",
  disabled = false,
  busy = false,
  swapping = false,
  separateOrder = false,
  onSelect,
  swap,
}: {
  candidate: Candidate;
  id?: string;
  option?: string;
  disabled?: boolean;
  busy?: boolean;
  swapping?: boolean;
  separateOrder?: boolean;
  onSelect?: (quantity: number) => void;
  swap?: { name: string; run: () => void };
}) {
  const { dish, restaurant } = candidate;
  const [quantity, setQuantity] = useState(1);
  const name = `${dish.name} ${option} at ${restaurant.name}`;
  return (
    <article className="menu-row">
      <div className="space-y-1">
        <h3 id={id} tabIndex={-1}>
          {dish.name}
        </h3>
        {option && (
          <p className="helper">
            {option} · {dish.prepMinutes} min prep
          </p>
        )}
        <p className="helper">
          <strong className="text-[var(--color-success)]">{formatVegType(dish.vegType)}</strong>
          {dish.jainFriendly && " · Jain-friendly"} · Spice {dish.spiceLevel}/5
        </p>
        <p className="helper">
          {dish.etaMinutes} min delivery · Dish {dish.rating.toFixed(1)}{" "}
          <span className="star">★</span>
        </p>
        <p className="helper">
          {dish.allergens.length
            ? `Declared allergens: ${dish.allergens.map(getAllergenLabel).join(", ")}`
            : "No allergens listed"}
        </p>
      </div>
      <div className="grid justify-items-end gap-2">
        <strong className="dish-name">{formatPaiseInr(dish.pricePaise)}</strong>
        {separateOrder ? (
          <span className="helper max-w-20 text-right">For a separate order</span>
        ) : (
          onSelect && (
            <div className="flex flex-col items-end gap-2 sm:flex-row">
              <select
                className="min-h-11 rounded-lg border border-[var(--color-border-strong)] px-2"
                aria-label={`Qty for ${name}`}
                value={quantity}
                disabled={disabled}
                onChange={(e) => setQuantity(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
              <Button
                size="sm"
                aria-label={`${busy ? "Adding" : "Add to cart"} · ${name}`}
                loadingLabel="Adding…"
                disabled={disabled}
                loading={busy}
                onClick={() => onSelect(quantity)}
              >
                + Add
              </Button>
            </div>
          )
        )}
      </div>
      {swap && (
        <button
          type="button"
          disabled={disabled}
          className="action-link col-span-full justify-self-end"
          aria-busy={swapping || undefined}
          aria-label={`${swapping ? "Swapping" : "Replace"} ${swap.name} with ${name}`}
          onClick={swap.run}
        >
          {swapping ? "Swapping…" : `Replace ${swap.name}`}
        </button>
      )}
    </article>
  );
}
