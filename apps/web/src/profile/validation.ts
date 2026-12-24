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

export const DIET_OPTIONS: readonly {
  value: DietValue;
  label: string;
  description: string;
}[] = [
  {
    value: "veg",
    label: "Vegetarian",
    description: "Plant-based and dairy dishes; excludes meat, poultry, fish, and eggs.",
  },
  {
    value: "jain",
    label: "Jain",
    description: "Strict vegetarian dishes explicitly marked Jain-friendly.",
  },
  {
    value: "eggetarian",
    label: "Eggetarian",
    description: "Vegetarian dishes plus egg-based options.",
  },
  {
    value: "nonveg",
    label: "Non-vegetarian",
    description: "All dishes including meat, poultry, fish, and eggs.",
  },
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

export type AddressDraft = {
  label: string;
  city: string;
  lat: string;
  lng: string;
};

export type AddressValidationResult =
  | { ok: true; value: { label: string; city: CityValue; lat: number; lng: number } }
  | { ok: false; errors: Partial<Record<keyof AddressDraft, string>> };

export function validateAddressDraft(draft: AddressDraft): AddressValidationResult {
  const errors: Partial<Record<keyof AddressDraft, string>> = {};
  const label = draft.label.trim();
  if (!label) {
    errors.label = "Enter a delivery label (for example, Home or Office).";
  } else if (label.length > 160) {
    errors.label = "Delivery label must be 160 characters or fewer.";
  }

  const cityCheck = City.safeParse(draft.city);
  if (!cityCheck.success) {
    errors.city = "Choose one of the six supported cities.";
  }

  const latText = draft.lat.trim();
  const lngText = draft.lng.trim();
  const lat = Number(latText);
  const lng = Number(lngText);

  if (!latText || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.lat = "Enter a valid latitude between -90 and 90.";
  }
  if (!lngText || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    errors.lng = "Enter a valid longitude between -180 and 180.";
  }

  if (Object.keys(errors).length > 0 || !cityCheck.success) {
    return { ok: false, errors };
  }

  const parsed = AddressInput.safeParse({
    label,
    city: cityCheck.data,
    lat,
    lng,
  });

  if (!parsed.success) {
    return { ok: false, errors: { label: "Check the address fields and try again." } };
  }

  return { ok: true, value: parsed.data };
}

export function validateAddressUpdatePayload(
  draft: AddressDraft,
  version: number,
):
  | { ok: true; value: { label: string; city: CityValue; lat: number; lng: number; version: number } }
  | { ok: false; errors: Partial<Record<keyof AddressDraft, string>> } {
  const base = validateAddressDraft(draft);
  if (!base.ok) return base;
  const parsed = AddressUpdate.safeParse({ ...base.value, version });
  if (!parsed.success) {
    return { ok: false, errors: { label: "Address version is invalid. Refresh and try again." } };
  }
  return { ok: true, value: parsed.data };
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
