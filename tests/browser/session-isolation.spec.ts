import { empty } from "../../packages/contracts/src/fixtures/index.ts";
import { expect, test, type Page } from "@playwright/test";

const ACCOUNT_A = {
  email: "account-a@example.invalid",
  profile: {
    diet: "veg",
    allergens: ["peanut"],
    budget: 500,
    addressId: "00000000-0000-4000-8000-000000000001",
    version: 1,
  },
  savedProfile: {
    diet: "jain",
    allergens: ["dairy"],
    budget: 999,
    addressId: "00000000-0000-4000-8000-000000000001",
    version: 2,
  },
  address: {
    id: "00000000-0000-4000-8000-000000000001",
    label: "Account A Secret Home",
    city: "Bengaluru",
    lat: 12.968,
    lng: 77.587,
    simulated: false,
    version: 1,
  },
};

const ACCOUNT_B = {
  email: "account-b@example.invalid",
  profile: {
    diet: "nonveg",
    allergens: ["shellfish"],
    budget: 1200,
    addressId: "00000000-0000-4000-8000-000000000002",
    version: 4,
  },
};

async function waitForCall(page: Page, op: string, index = 0) {
  await expect
    .poll(async () => {
      return page.evaluate(
        ({ targetOp, idx }) => {
          const ctrl = (
            window as unknown as { __twiggyRace?: { pending: () => { id: number; op: string }[] } }
          ).__twiggyRace;
          const matching = ctrl?.pending().filter((c) => c.op === targetOp) ?? [];
          return matching[idx]?.id ?? null;
        },
        { targetOp: op, idx: index },
      );
    })
    .not.toBeNull();

  return page.evaluate(
    ({ targetOp, idx }) => {
      const ctrl = (
        window as unknown as { __twiggyRace: { pending: () => { id: number; op: string }[] } }
      ).__twiggyRace;
      const matching = ctrl.pending().filter((c) => c.op === targetOp);
      const found = matching[idx];
      if (!found) throw new Error(`Missing pending call ${targetOp}[${idx}]`);
      return found.id;
    },
    { targetOp: op, idx: index },
  );
}

async function resolveCall(page: Page, id: number, value: unknown) {
  await page.evaluate(
    ({ callId, val }) => {
      const ctrl = (
        window as unknown as { __twiggyRace: { resolveCall: (i: number, v: unknown) => void } }
      ).__twiggyRace;
      ctrl.resolveCall(callId, val);
    },
    { callId: id, val: value },
  );
}

async function emitSession(page: Page, session: unknown) {
  await page.evaluate((next) => {
    const ctrl = (window as unknown as { __twiggyRace: { emitSession: (s: unknown) => void } })
      .__twiggyRace;
    ctrl.emitSession(next);
  }, session);
}

test("R2.1 obsolete signIn response cannot overwrite a newer authoritative session transition", async ({
  page,
}) => {
  await page.goto("/login?devScenario=race-isolation");
  const sessionCallId = await waitForCall(page, "session");
  await resolveCall(page, sessionCallId, { state: "anonymous" });

  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" }),
  ).toBeVisible();

  // Start Account A signIn (remains pending)
  await page.getByLabel("Email address").fill(ACCOUNT_A.email);
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();
  const signInAId = await waitForCall(page, "signIn");

  // Authoritative session transition to Account B arrives while signIn(A) is still pending!
  await emitSession(page, { state: "authenticated", email: ACCOUNT_B.email });
  const profileBId = await waitForCall(page, "profile");
  await resolveCall(page, profileBId, ACCOUNT_B.profile);

  await resolveCall(page, await waitForCall(page, "cart"), { ...empty, budgetPaise: 120000 });
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByText("Non-vegetarian · Excludes Shellfish")).toBeVisible();

  // Now obsolete signIn(A) finally resolves (transport ignored AbortSignal)
  await resolveCall(page, signInAId, { state: "authenticated", email: ACCOUNT_A.email });

  // Account B must remain active and Account A must NOT overwrite or trigger a profile load
  await expect(page.getByText("Non-vegetarian · Excludes Shellfish")).toBeVisible();
  await expect(page.getByText(ACCOUNT_A.email)).toHaveCount(0);
});

test("R2.1 stale saveProfile resolution after session switch does not leak success banner or draft into Account B", async ({
  page,
}) => {
  await page.goto("/profile?devScenario=race-isolation");
  const sessionCallId = await waitForCall(page, "session");
  await resolveCall(page, sessionCallId, { state: "authenticated", email: ACCOUNT_A.email });
  const profileAId = await waitForCall(page, "profile");
  await resolveCall(page, profileAId, ACCOUNT_A.profile);

  await expect(page.getByText(ACCOUNT_A.email)).toBeVisible();

  // Account A edits budget draft to 999 and submits saveProfile (pending)
  await page.getByLabel("Optional per-order budget cap (₹ INR)").fill("999");
  await page.getByRole("button", { name: "Save profile changes" }).click();
  const saveAId = await waitForCall(page, "saveProfile");

  // Authoritative switch to Account B occurs before Account A's saveProfile resolves
  await emitSession(page, { state: "authenticated", email: ACCOUNT_B.email });
  const profileBId = await waitForCall(page, "profile");
  await resolveCall(page, profileBId, ACCOUNT_B.profile);

  await expect(page.getByText(ACCOUNT_B.email)).toBeVisible();
  await expect(page.getByLabel("Optional per-order budget cap (₹ INR)")).toHaveValue("1200");

  // Late saveProfile from Account A resolves (transport ignored AbortSignal)
  await resolveCall(page, saveAId, ACCOUNT_A.savedProfile);

  // Account B must retain its own profile and budget after the late save.
  await expect(page.getByText("Profile saved.")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Non-vegetarian", exact: true })).toBeChecked();
  await expect(page.getByLabel("Optional per-order budget cap (₹ INR)")).toHaveValue("1200");
});

test("R2.1 stale addAddress resolution in SetupScreen does not populate Account B's setup state", async ({
  page,
}) => {
  await page.goto("/setup?devScenario=race-isolation");
  const sessionCallId = await waitForCall(page, "session");
  await resolveCall(page, sessionCallId, { state: "authenticated", email: ACCOUNT_A.email });
  const profileAId = await waitForCall(page, "profile");
  await page.evaluate((id) => {
    const ctrl = (
      window as unknown as { __twiggyRace: { rejectCall: (i: number, e: unknown) => void } }
    ).__twiggyRace;
    ctrl.rejectCall(id, {
      error: {
        code: "PROFILE_REQUIRED",
        message: "Setup needed",
        retryable: false,
        requestId: "00000000-0000-4000-8000-000000000090",
      },
    });
  }, profileAId);

  await expect(page.getByRole("heading", { name: "Where should we deliver?" })).toBeVisible();

  // Account A submits Step 1 address (pending)
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 12.968, longitude: 77.587 });
  await page.route("https://photon.komoot.io/reverse?*", (route) => route.fulfill({ status: 503 }));
  await page.getByLabel("Delivery address", { exact: true }).fill("Account A Secret Home");
  const lookup = page.waitForResponse(
    (response) => new URL(response.url()).hostname === "photon.komoot.io",
  );
  await page.getByRole("button", { name: "Use current location" }).click();
  expect((await lookup).status()).toBe(503);
  await expect(page.getByText(/Address lookup is unavailable/)).toBeVisible();
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue(
    "Account A Secret Home",
  );
  await expect(page.getByText("Delivery location selected.")).toBeVisible();
  await page.getByRole("button", { name: "Save delivery address" }).click();
  const addAddrAId = await waitForCall(page, "addAddress");

  // Authoritative switch to Account B (also needing setup)
  await emitSession(page, { state: "authenticated", email: ACCOUNT_B.email });
  const profileBId = await waitForCall(page, "profile");
  await page.evaluate((id) => {
    const ctrl = (
      window as unknown as { __twiggyRace: { rejectCall: (i: number, e: unknown) => void } }
    ).__twiggyRace;
    ctrl.rejectCall(id, {
      error: {
        code: "PROFILE_REQUIRED",
        message: "Setup needed",
        retryable: false,
        requestId: "00000000-0000-4000-8000-000000000091",
      },
    });
  }, profileBId);

  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue("");

  // Late addAddress from Account A resolves
  await resolveCall(page, addAddrAId, ACCOUNT_A.address);

  // Account B's SetupScreen must NOT confirm Account A's address or enable Step 2!
  await expect(page.getByText("Account A Secret Home")).toHaveCount(0);
  await expect(page.getByText("Delivery address confirmed")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save profile & continue" })).toHaveCount(0);
});

test("R2.1 provider unmount cleans up onSession listener", async ({ page }) => {
  await page.goto("/login?devScenario=race-isolation");
  const sessionCallId = await waitForCall(page, "session");
  await resolveCall(page, sessionCallId, { state: "anonymous" });

  const beforeUnmount = await page.evaluate(() => {
    const ctrl = (window as unknown as { __twiggyRace: { listenerCount: () => number } })
      .__twiggyRace;
    return ctrl.listenerCount();
  });
  expect(beforeUnmount).toBe(1);

  await page.evaluate(() => {
    const ctrl = (window as unknown as { __twiggyRace: { unmountApp: () => void } }).__twiggyRace;
    ctrl.unmountApp();
  });
  await expect(page.getByTestId("race-unmounted")).toBeVisible();

  const afterUnmount = await page.evaluate(() => {
    const ctrl = (window as unknown as { __twiggyRace: { listenerCount: () => number } })
      .__twiggyRace;
    return ctrl.listenerCount();
  });
  expect(afterUnmount).toBe(0);
});

test("R2.1 logout invalidates in-flight signIn and resets component drafts across session generations", async ({
  page,
}) => {
  await page.goto("/profile?devScenario=race-isolation");
  const sessionCallId = await waitForCall(page, "session");
  await resolveCall(page, sessionCallId, { state: "authenticated", email: ACCOUNT_A.email });
  const profileAId = await waitForCall(page, "profile");
  await resolveCall(page, profileAId, ACCOUNT_A.profile);

  // Account A opens the "Add address" form and types an unsaved draft
  await page.getByRole("button", { name: "Add address" }).click();
  await page.getByLabel("Delivery address", { exact: true }).fill("Unsaved Draft A");
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue("Unsaved Draft A");

  // Authoritative session invalidation (logout) wipes protected content
  await emitSession(page, { state: "anonymous" });
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to your profile" }),
  ).toBeVisible();

  // Start signIn(A), then immediately receive authoritative logout before signIn(A) resolves
  await page.getByLabel("Email address").fill(ACCOUNT_A.email);
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();
  const signInAId = await waitForCall(page, "signIn");

  // Switch directly to Account B while signIn(A) is still pending
  await emitSession(page, { state: "authenticated", email: ACCOUNT_B.email });
  const profileBId = await waitForCall(page, "profile");
  await resolveCall(page, profileBId, ACCOUNT_B.profile);

  // Resolve obsolete signIn(A) -> cannot resurrect Account A
  await resolveCall(page, signInAId, { state: "authenticated", email: ACCOUNT_A.email });

  // Account B lands on /profile with zero residual "Add address" draft from Account A
  await expect(page.getByText(ACCOUNT_B.email)).toBeVisible();
  await expect(page.getByText("Unsaved Draft A")).toHaveCount(0);
  await expect(page.getByText("New delivery address")).toHaveCount(0);
});
