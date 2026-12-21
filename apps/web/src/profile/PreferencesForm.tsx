import { useRef, useState, type FormEvent } from "react";
import type { Allergen, Diet } from "@twiggy/contracts";
import { Alert, Badge, Button, Divider, Input } from "../components";
import {
  ALLERGEN_OPTIONS,
  DIET_OPTIONS,
  formatBudgetInr,
  getAllergenLabel,
  getDietLabel,
  parseBudgetInput,
} from "./validation";

export type PreferencesDraft = {
  diet: Diet;
  allergens: Allergen[];
  budget: number | null;
};

type PreferencesFormProps = {
  initialDiet?: Diet;
  initialAllergens?: readonly Allergen[];
  initialBudget?: number | null;
  activeAddressSummary?: string | null;
  submitLabel: string;
  submitDisabled?: boolean;
  busy?: boolean;
  serverError?: string | null;
  onSubmit: (draft: PreferencesDraft) => Promise<void> | void;
};

export function PreferencesForm({
  initialDiet = "veg",
  initialAllergens = [],
  initialBudget = null,
  activeAddressSummary = null,
  submitLabel,
  submitDisabled = false,
  busy = false,
  serverError = null,
  onSubmit,
}: PreferencesFormProps) {
  const [diet, setDiet] = useState<Diet>(initialDiet);
  const [allergens, setAllergens] = useState<Allergen[]>([...initialAllergens]);
  const [budgetText, setBudgetText] = useState<string>(
    initialBudget === null ? "" : String(initialBudget),
  );
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const budgetRef = useRef<HTMLInputElement>(null);

  function toggleAllergen(value: Allergen) {
    setAllergens((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value],
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || submitDisabled) return;

    const budgetParsed = parseBudgetInput(budgetText);
    if (!budgetParsed.ok) {
      setBudgetError(budgetParsed.error);
      budgetRef.current?.focus();
      return;
    }

    setBudgetError(null);
    await onSubmit({
      diet,
      allergens,
      budget: budgetParsed.value,
    });
  }

  const previewBudget = parseBudgetInput(budgetText);

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {serverError && (
        <Alert tone="error" title="Could not save profile">
          {serverError}
        </Alert>
      )}

      <fieldset disabled={busy} className="flex flex-col gap-2.5">
        <legend className="text-sm font-bold text-[var(--color-ink)]">Dietary preference</legend>
        <p className="text-xs text-[var(--color-ink-muted)]">
          Server-side eligibility filters dishes strictly against your chosen diet.
        </p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {DIET_OPTIONS.map((option) => {
            const selected = diet === option.value;
            return (
              <label
                key={option.value}
                className={[
                  "flex cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border p-3 transition-colors",
                  selected
                    ? "border-[var(--color-teal)] bg-[var(--color-teal-soft)]"
                    : "border-[var(--color-border)] bg-[var(--color-surface-elevated)] hover:border-[var(--color-border-strong)]",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="diet"
                  value={option.value}
                  checked={selected}
                  onChange={() => setDiet(option.value)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-teal)]"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-[var(--color-ink)]">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-[var(--color-ink-secondary)]">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset disabled={busy} className="flex flex-col gap-2.5">
        <legend className="text-sm font-bold text-[var(--color-ink)]">Allergen exclusions</legend>
        <p className="text-xs leading-relaxed text-[var(--color-ink-muted)]">
          Selected allergens exclude matching dishes from recommendations and cart additions. Leaving
          this empty means no allergen exclusions are recorded; it is not a medical or
          cross-contact guarantee.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          {ALLERGEN_OPTIONS.map((option) => {
            const checked = allergens.includes(option.value);
            return (
              <label
                key={option.value}
                className={[
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-sm font-medium transition-colors",
                  checked
                    ? "border-[var(--color-saffron-border)] bg-[var(--color-saffron-soft)] text-[var(--color-saffron-ink)]"
                    : "border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-ink)] hover:border-[var(--color-border-strong)]",
                ].join(" ")}
              >
                <input
                  type="checkbox"
                  name="allergens"
                  value={option.value}
                  checked={checked}
                  onChange={() => toggleAllergen(option.value)}
                  className="h-4 w-4 shrink-0 accent-[var(--color-saffron)]"
                />
                <span className="truncate">{option.label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              ref={budgetRef}
              name="budget"
              label="Optional per-order budget cap (₹ INR)"
              inputMode="decimal"
              placeholder="Leave blank for no cap (e.g. 500)"
              value={budgetText}
              onChange={(e) => {
                setBudgetText(e.target.value);
                if (budgetError) setBudgetError(null);
              }}
              disabled={busy}
              hint="Leave blank for no budget limit (null). Entering 0 sets a ₹0 cap. Up to 2 decimal places."
              {...(budgetError ? { error: budgetError } : {})}
            />
          </div>
          {budgetText.trim() !== "" && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                setBudgetText("");
                setBudgetError(null);
              }}
              className="mb-6"
            >
              Remove budget cap
            </Button>
          )}
        </div>
      </div>

      <Divider className="my-1" />

      <section
        aria-label="Restrictions review before saving"
        className="rounded-[var(--radius-md)] border border-[var(--color-border-strong)] bg-[var(--color-surface)] p-4"
      >
        <p className="text-xs font-bold tracking-wide text-[var(--color-ink-muted)] uppercase">
          Review restrictions before saving
        </p>
        <dl className="mt-2.5 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--color-ink-muted)]">Diet</dt>
            <dd className="font-semibold text-[var(--color-ink)]">{getDietLabel(diet)}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--color-ink-muted)]">Budget cap</dt>
            <dd className="tabular-price font-semibold text-[var(--color-ink)]">
              {previewBudget.ok ? formatBudgetInr(previewBudget.value) : "Invalid amount"}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--color-ink-muted)]">Excluded allergens</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              {allergens.length > 0 ? (
                allergens.map((item) => (
                  <Badge key={item} tone="saffron">
                    No {getAllergenLabel(item)}
                  </Badge>
                ))
              ) : (
                <span className="text-xs text-[var(--color-ink-secondary)]">
                  None recorded
                </span>
              )}
            </dd>
          </div>
          {activeAddressSummary && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-[var(--color-ink-muted)]">Delivery address</dt>
              <dd className="font-medium text-[var(--color-ink)]">{activeAddressSummary}</dd>
            </div>
          )}
        </dl>
        <p className="mt-3 text-xs text-[var(--color-ink-muted)]">
          Saving profile or active address changes may invalidate any active checkout preview.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="primary"
          disabled={submitDisabled}
          loading={busy}
          loadingLabel="Saving profile…"
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
