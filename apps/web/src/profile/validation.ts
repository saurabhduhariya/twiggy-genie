import {
  AddressInput,
  AddressUpdate,
  Allergen,
  City,
  Diet,
  Profile,
  Rupees,
  type Allergen as AllergenValue,
  type Diet as DietValue,
} from "@twiggy/contracts";

export type CityValue = (typeof City.options)[number];

export const SUPPORTED_CITIES: readonly CityValue[] = City.options;
export const DELIVERY_ADDRESS_MAX_LENGTH = 160;

export const DIET_OPTIONS: readonly {
  value: DietValue;
  label: string;
}[] = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-vegetarian" },
] as const;

export const ALLERGEN_OPTIONS: readonly {
  value: AllergenValue;
  label: string;
}[] = [
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "peanut", label: "Peanut" },
  { value: "tree_nut", label: "Tree nut" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
] as const;

export function getDietLabel(diet: DietValue): string {
  return DIET_OPTIONS.find((item) => item.value === diet)?.label ?? diet;
}

export function getAllergenLabel(allergen: AllergenValue): string {
  return ALLERGEN_OPTIONS.find((item) => item.value === allergen)?.label ?? allergen;
}

export function formatBudgetInr(budget: number | null): string {
  if (budget === null) return "No budget cap";
  return `₹${budget.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export type BudgetParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

const DECIMAL_PATTERN = /^\d+(?:\.\d{1,2})?$/;

export function parseBudgetInput(raw: string): BudgetParseResult {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }
  if (!DECIMAL_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error: "Enter a non-negative rupee amount with at most two decimal places (or leave blank).",
    };
  }
  const numeric = Number(trimmed);
  const parsed = Rupees.safeParse(numeric);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Budget must be between ₹0 and ₹10,00,000 with at most two decimal places.",
    };
  }
  return { ok: true, value: parsed.data };
}

export type ValidatedAddressInput = ReturnType<typeof AddressInput.parse>;
export type AddressPosition = Pick<ValidatedAddressInput, "lat" | "lng">;

export type AddressDraft = {
  label: string;
  city: string;
  position: AddressPosition | null;
};

export type AddressValidationResult =
  | { ok: true; value: ValidatedAddressInput }
  | { ok: false; errors: Partial<Record<keyof AddressDraft, string>> };

export function validateAddressDraft(draft: AddressDraft): AddressValidationResult {
  const errors: Partial<Record<keyof AddressDraft, string>> = {};
  const label = draft.label.trim();
  if (!label) {
    errors.label = "Enter your delivery address.";
  } else if (label.length > DELIVERY_ADDRESS_MAX_LENGTH) {
    errors.label = "Delivery address must be 160 characters or fewer.";
  }

  const cityCheck = City.safeParse(draft.city);
  if (!cityCheck.success) {
    errors.city = "Choose one of the six supported cities.";
  }

  if (!draft.position) {
    errors.position = "Use your current location or choose a pin on the map.";
  }

  if (Object.keys(errors).length > 0 || !cityCheck.success) {
    return { ok: false, errors };
  }

  const parsed = AddressInput.safeParse({
    label,
    city: cityCheck.data,
    ...draft.position,
  });

  if (!parsed.success) {
    return { ok: false, errors: { position: "Choose a valid delivery location." } };
  }

  return { ok: true, value: parsed.data };
}

export function validateAddressUpdatePayload(input: ValidatedAddressInput, version: number) {
  return AddressUpdate.safeParse({ ...input, version });
}

export function formatAddressError(error: { code?: string; message: string }): string {
  return error.code === "INVALID_LOCATION"
    ? "Choose a delivery location closer to the selected city."
    : error.message;
}

export function validateProfilePayload(input: {
  diet: DietValue;
  allergens: AllergenValue[];
  budget: number | null;
  addressId: string | null;
  version: number;
}): { ok: true; value: Profile } | { ok: false; error: string } {
  const dedupedAllergens = Array.from(new Set(input.allergens));
  const parsed = Profile.safeParse({
    diet: input.diet,
    allergens: dedupedAllergens,
    budget: input.budget,
    addressId: input.addressId,
    version: input.version,
  });
  if (!parsed.success) {
    return { ok: false, error: "Profile details did not match the required format." };
  }
  return { ok: true, value: parsed.data };
}

export { Allergen, City, Diet };
