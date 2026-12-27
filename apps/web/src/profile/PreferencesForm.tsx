import { useId, useRef, useState, type FormEvent } from "react";
import type { Allergen, Diet } from "@twiggy/contracts";
import { Alert, Button, Input } from "../components";
import { ALLERGEN_OPTIONS, DIET_OPTIONS, parseBudgetInput } from "./validation";

export type PreferencesDraft = {
  diet: Diet;
  allergens: Allergen[];
  budget: number | null;
};

type PreferencesFormProps = {
  id?: string;
  initialDiet?: Diet;
  initialAllergens?: readonly Allergen[];
  initialBudget?: number | null;
  submitLabel: string;
  submitDisabled?: boolean;
  busy?: boolean;
  serverError?: string | null;
  onSubmit: (draft: PreferencesDraft, addressId?: string) => Promise<void> | void;
};

export function PreferencesForm({
  id,
  initialDiet = "veg",
  initialAllergens = [],
  initialBudget = null,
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
  const allergenHintId = useId();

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
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const addressId =
      submitter instanceof HTMLButtonElement && submitter.name === "addressId"
        ? submitter.value
        : undefined;
    await onSubmit(
      {
        diet,
        allergens,
        budget: budgetParsed.value,
      },
      addressId,
    );
  }

  return (
    <form id={id} onSubmit={handleSubmit} noValidate className="flex flex-col gap-3.5">
      {serverError && (
        <Alert tone="error" title="Could not save profile">
          {serverError}
        </Alert>
      )}

      <fieldset disabled={busy}>
        <legend className="mb-1.5 text-sm font-bold text-[var(--color-ink)]">
          Dietary preference
        </legend>
        <div className="grid grid-cols-1 min-[370px]:grid-cols-2 gap-2">
          {DIET_OPTIONS.map((option) => {
            const selected = diet === option.value;
            return (
              <label
                key={option.value}
                className={[
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-[var(--radius-md)] border px-2.5 py-2 transition-colors",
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
                  className="h-4 w-4 shrink-0 accent-[var(--color-teal)]"
                />
                <span className="min-w-0 text-sm font-semibold text-[var(--color-ink)]">
                  {option.label}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset disabled={busy} aria-describedby={allergenHintId}>
        <legend className="text-sm font-bold text-[var(--color-ink)]">Allergen exclusions</legend>
        <p id={allergenHintId} className="mb-2 text-sm text-[var(--color-ink-muted)]">
          Allergen cross-contact is still possible.
        </p>
        <div className="grid grid-cols-1 min-[370px]:grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
          {ALLERGEN_OPTIONS.map((option) => {
            const checked = allergens.includes(option.value);
            return (
              <label
                key={option.value}
                className={[
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-sm font-medium transition-colors",
                  checked
                    ? "border-[var(--color-teal)] bg-[var(--color-teal-soft)] text-[var(--color-teal)]"
                    : "border-[var(--color-border)] bg-[var(--color-surface-elevated)] text-[var(--color-ink)] hover:border-[var(--color-border-strong)]",
                ].join(" ")}
              >
                <input
                  type="checkbox"
                  name="allergens"
                  value={option.value}
                  checked={checked}
                  onChange={() => toggleAllergen(option.value)}
                  className="h-4 w-4 shrink-0 accent-[var(--color-teal)]"
                />
                <span className="min-w-0">{option.label}</span>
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
              placeholder="No budget cap"
              value={budgetText}
              onChange={(e) => {
                setBudgetText(e.target.value);
                if (budgetError) setBudgetError(null);
              }}
              disabled={busy}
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
              className="mb-1"
            >
              Remove budget cap
            </Button>
          )}
        </div>
      </div>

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
