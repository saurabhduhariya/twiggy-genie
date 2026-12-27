import type { Address, ApiError, Profile } from "@twiggy/contracts";
import {
  address,
  empty,
  id,
  now,
  one,
  profile,
  reject,
  scenarios,
  step,
  validateScript,
  type Step,
} from "@twiggy/contracts/fixtures";

const err = (code: string, message: string, n: number): ApiError => ({
  error: { code, message, retryable: false, requestId: id(n) },
});

export const INERT_DEMO_USER = {
  email: "demo@example.invalid",
  password: "inert-test-input",
} as const;

export const INERT_SECOND_USER = {
  email: "second@example.invalid",
  password: "inert-test-input",
} as const;

export const secondaryAddress: Address = {
  id: id(11),
  label: "Office",
  city: "Bengaluru",
  lat: 12.9716,
  lng: 77.5946,
  simulated: false,
  version: 1,
};

export const updatedAddress: Address = {
  ...address,
  label: "Home (Main Gate)",
  version: 2,
};

export const updatedProfile: Profile = {
  diet: "jain",
  allergens: [],
  budget: null,
  addressId: address.id,
  version: 2,
};

export const serverConflictProfile: Profile = {
  diet: "eggetarian",
  allergens: ["soy"],
  budget: 600,
  addressId: address.id,
  version: 2,
};

export const resolvedConflictProfile: Profile = {
  diet: "veg",
  allergens: ["peanut"],
  budget: 750,
  addressId: address.id,
  version: 3,
};

export type DevScenarioId =
  "smoke-m02" | "m01" | "profile-edit" | "stale-conflict" | "reset" | "isolation";

export const r2Scenarios: Record<Exclude<DevScenarioId, "smoke-m02">, readonly Step[]> = {
  // Canonical M01 sequence with explicit profile load after second-account login so SessionProvider's
  // mandatory post-auth profile() check runs without any mock bypass.
  m01: [
    ...scenarios.M01.slice(0, 7),
    step("cart", [], empty),
    ...scenarios.M01.slice(7, 10),
    step("profile", [], {
      diet: "nonveg",
      allergens: [],
      budget: null,
      addressId: id(12),
      version: 1,
    }),
    step("cart", [], { ...empty, id: id(92), budgetPaise: null }),
  ],

  // Authenticated profile + address management (edit profile, edit address, archive secondary address).
  "profile-edit": [
    step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
    step("profile", [], profile),
    step("cart", [], empty),
    step("addresses", [], { addresses: [address, secondaryAddress] }),
    step("saveProfile", [{ ...updatedProfile, version: 1 }], updatedProfile),
    step("cart", [], { ...empty, budgetPaise: null, version: 2 }),
    step(
      "replaceAddress",
      [
        address.id,
        {
          label: updatedAddress.label,
          city: updatedAddress.city,
          lat: updatedAddress.lat,
          lng: updatedAddress.lng,
          version: 1,
        },
      ],
      updatedAddress,
    ),
    step("cart", [], { ...empty, budgetPaise: null, version: 3 }),
    step("archiveAddress", [secondaryAddress.id, 1], undefined),
  ],

  // Stale profile version conflict -> refetch v2 -> explicitly save draft on v2 -> v3.
  "stale-conflict": [
    step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
    step("profile", [], profile),
    step("cart", [], empty),
    reject(
      "saveProfile",
      [{ ...profile, budget: 750, version: 1 }],
      err("VERSION_CONFLICT", "Profile version is stale", 94),
    ),
    step("profile", [], serverConflictProfile),
    step("cart", [], { ...empty, budgetPaise: 60000, version: 2 }),
    step("saveProfile", [{ ...resolvedConflictProfile, version: 2 }], resolvedConflictProfile),
    step("cart", [], { ...empty, budgetPaise: 75000, version: 3 }),
  ],

  // Anonymous password reset request flow (plus fail-closed recovery guidance).
  reset: [
    step("session", [], { state: "anonymous" }),
    step("requestReset", [INERT_DEMO_USER.email], undefined),
  ],

  // Account 1 with active profile + non-empty cart -> Sign out -> Account 2 starts clean on /setup.
  isolation: [
    step("session", [], { state: "authenticated", email: INERT_DEMO_USER.email }),
    step("profile", [], profile),
    step("cart", [], one),
    step("signOut", [], undefined),
    step("signIn", [INERT_SECOND_USER], {
      state: "authenticated",
      email: INERT_SECOND_USER.email,
    }),
    reject("profile", [], err("PROFILE_REQUIRED", "Profile setup required", 95)),
  ],
};

// Validate every R2 dev scenario against the frozen shared contracts on load.
for (const script of Object.values(r2Scenarios)) {
  validateScript(script, now);
}

export const DEV_SCENARIO_OPTIONS: readonly {
  id: DevScenarioId;
  label: string;
  hint: string;
}[] = [
  { id: "smoke-m02", label: "R1 Shell · M02", hint: "Default shell & vegetarian recommendation" },
  { id: "m01", label: "R2 · M01 Auth & Setup", hint: "Login → Signup → Verify → Setup → Logout" },
  {
    id: "profile-edit",
    label: "R2 · Profile & Addresses",
    hint: "Edit diet/budget & manage addresses",
  },
  { id: "stale-conflict", label: "R2 · Stale Conflict", hint: "Version conflict recovery on save" },
  { id: "reset", label: "R2 · Password Reset", hint: "Reset request & fail-closed recovery" },
  { id: "isolation", label: "R2 · Account Isolation", hint: "Account 1 → Logout → Account 2" },
];

export function deterministicIdFactory(
  scenarioId: Exclude<DevScenarioId, "smoke-m02">,
): () => string {
  if (scenarioId === "m01") {
    return () => id(91);
  }
  let counter = 900;
  return () => id(counter++);
}
