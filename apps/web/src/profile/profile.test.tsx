import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AddressForm } from "./AddressForm";
import { PreferencesForm } from "./PreferencesForm";
import {
  ALLERGEN_OPTIONS,
  DIET_OPTIONS,
  formatBudgetInr,
  parseBudgetInput,
  SUPPORTED_CITIES,
  validateAddressDraft,
  validateProfilePayload,
} from "./validation";

describe("R2 budget, address, and profile validation", () => {
  it("distinguishes null budget from zero budget and rejects invalid monetary inputs", () => {
    expect(parseBudgetInput("")).toEqual({ ok: true, value: null });
    expect(parseBudgetInput("   ")).toEqual({ ok: true, value: null });
    expect(parseBudgetInput("0")).toEqual({ ok: true, value: 0 });
    expect(parseBudgetInput("0.00")).toEqual({ ok: true, value: 0 });
    expect(parseBudgetInput("500.5")).toEqual({ ok: true, value: 500.5 });
    expect(parseBudgetInput("1000000")).toEqual({ ok: true, value: 1000000 });

    expect(parseBudgetInput("-1").ok).toBe(false);
    expect(parseBudgetInput("12.345").ok).toBe(false);
    expect(parseBudgetInput("1000000.01").ok).toBe(false);
    expect(parseBudgetInput("abc").ok).toBe(false);
    expect(parseBudgetInput("1e3").ok).toBe(false);

    expect(formatBudgetInr(null)).toBe("No budget cap");
    expect(formatBudgetInr(0)).toBe("₹0");
    expect(formatBudgetInr(500)).toBe("₹500");
  });

  it("validates supported cities and coordinate bounds using shared schemas", () => {
    expect(SUPPORTED_CITIES).toEqual([
      "Bengaluru",
      "Chennai",
      "Pune",
      "Mumbai",
      "Hyderabad",
      "Delhi",
    ]);

    const ok = validateAddressDraft({
      label: "Home",
      city: "Bengaluru",
      position: { lat: 12.9680135, lng: 77.587095 },
    });
    expect(ok).toEqual({
      ok: true,
      value: { label: "Home", city: "Bengaluru", lat: 12.9680135, lng: 77.587095 },
    });

    const bad = validateAddressDraft({
      label: "",
      city: "Atlantis",
      position: null,
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.label).toBeTruthy();
      expect(bad.errors.city).toBeTruthy();
      expect(bad.errors.position).toBeTruthy();
    }
    expect(validateAddressDraft({
      label: "Home",
      city: "Bengaluru",
      position: { lat: 95, lng: -190 },
    }).ok).toBe(false);
  });

  it("validates all 4 diets, all 7 allergens, and initial version 0 profile payloads", () => {
    expect(DIET_OPTIONS.map((d) => d.value)).toEqual(["veg", "jain", "eggetarian", "nonveg"]);
    expect(ALLERGEN_OPTIONS.map((a) => a.value)).toEqual([
      "dairy",
      "gluten",
      "soy",
      "peanut",
      "tree_nut",
      "egg",
      "shellfish",
    ]);

    const res = validateProfilePayload({
      diet: "jain",
      allergens: ["peanut", "dairy", "peanut"],
      budget: null,
      addressId: "00000000-0000-4000-8000-000000000001",
      version: 0,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.allergens).toEqual(["peanut", "dairy"]);
      expect(res.value.budget).toBeNull();
      expect(res.value.version).toBe(0);
    }
  });

  it("renders AddressForm and PreferencesForm with accessible fieldsets and controls", () => {
    const addrHtml = renderToStaticMarkup(
      <AddressForm submitLabel="Save address" onSubmit={() => {}} />,
    );
    expect(addrHtml).toContain("Delivery address");
    expect(addrHtml).toContain("Supported city");
    expect(addrHtml).toContain("Bengaluru");
    expect(addrHtml).toContain("Use current location");
    expect(addrHtml).toContain("Choose pin on map");
    expect(addrHtml).not.toContain("Latitude");
    expect(addrHtml).not.toContain("Longitude");

    const prefHtml = renderToStaticMarkup(
      <PreferencesForm
        initialDiet="veg"
        initialAllergens={["peanut"]}
        initialBudget={500}
        submitLabel="Save profile"
        onSubmit={() => {}}
      />,
    );
    expect(prefHtml).toContain("Dietary preference");
    expect(prefHtml).toContain("Allergen exclusions");
    expect(prefHtml).toContain("Allergen cross-contact is still possible.");
    expect(prefHtml).toContain("Remove budget cap");
  });
});
