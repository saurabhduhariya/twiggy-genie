import { expect, test } from "@playwright/test";

test("R2 M01 full auth, verification pending, setup, profile reload, and logout isolation", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=m01");

  // 1. Anonymous user is redirected to /login
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" })).toBeVisible();

  // 2. Invalid login displays generic error
  await page.getByLabel("Email address").fill("demo@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Email or password is incorrect");

  // 3. Signup returns verificationPending and blocks protected routes
  await page.getByRole("button", { name: "Create an account" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Create your account" })).toBeVisible();
  await page.getByLabel("Email address").fill("demo@example.invalid");
  await page.getByLabel("Password", { exact: true }).fill("inert-test-input");
  await page.getByLabel("Confirm password").fill("inert-test-input");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Check your email" })).toBeVisible();
  await expect(page.getByText("demo@example.invalid")).toBeVisible();

  // 4. Sign in -> PROFILE_REQUIRED -> /setup
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page.getByLabel("Email address").fill("demo@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Complete your delivery & dietary profile" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save profile & continue" })).toBeDisabled();

  // 5. Save address first, then save profile v0 -> v1
  await page.getByLabel("Delivery label").fill("Home");
  await page.getByLabel("Supported city").selectOption("Bengaluru");
  await page.getByLabel("Latitude").fill("12.9680135");
  await page.getByLabel("Longitude").fill("77.587095");
  await page.getByRole("button", { name: "Save delivery address" }).click();
  await expect(page.getByText("Delivery address confirmed")).toBeVisible();

  await page.getByRole("checkbox", { name: "Peanut" }).check();
  await page.getByLabel("Optional per-order budget cap (₹ INR)").fill("500");
  await page.getByRole("button", { name: "Save profile & continue" }).click();

  // 6. Authenticated workspace shows active restrictions
  await expect(page.getByRole("heading", { level: 1, name: "Twiggy Genie" })).toBeVisible();
  await expect(page.getByText("No Peanut")).toBeVisible();
  await expect(page.getByText("₹500", { exact: true })).toBeVisible();

  // 7. Navigate to /profile and reload profile (M01 step 8)
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Profile & delivery preferences" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reload profile" }).click();
  await expect(page.getByText("Reloaded authoritative profile (version 1).")).toBeVisible();

  // 8. Sign out -> Sign in as second account -> verify clean isolated state
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" })).toBeVisible();

  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByText("second@example.invalid")).toBeVisible();
  await expect(page.getByText("No Peanut")).toHaveCount(0);
  await page.getByRole("button", { name: "Check cart snapshot" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test("R2 profile editing, address edit, and secondary address archive", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/profile?devScenario=profile-edit");

  await expect(
    page.getByRole("heading", { level: 1, name: "Profile & delivery preferences" }),
  ).toBeVisible();

  // Load saved addresses
  await page.getByRole("button", { name: "Load saved addresses" }).click();
  await expect(page.getByText("Office")).toBeVisible();

  // Edit profile: Jain, uncheck Peanut, remove budget cap (null)
  await page.getByRole("radio", { name: /Jain/ }).check();
  await page.getByRole("checkbox", { name: "Peanut" }).uncheck();
  await page.getByRole("button", { name: "Remove budget cap" }).click();
  await page.getByRole("button", { name: "Save profile changes" }).click();
  await expect(page.getByText("Profile saved (version 2).")).toBeVisible();
  await expect(page.getByText("No budget cap").first()).toBeVisible();

  // Edit Home address
  const homeRow = page.locator("li", { hasText: "Home" });
  await homeRow.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Delivery label").fill("Home (Main Gate)");
  await page.getByRole("button", { name: "Save address changes" }).click();
  await expect(page.getByText('Updated "Home (Main Gate)" to version 2.')).toBeVisible();

  // Archive secondary Office address (active Home Archive button remains disabled)
  await expect(page.locator("li", { hasText: "Home (Main Gate)" }).getByRole("button", { name: "Archive" })).toBeDisabled();
  await page.locator("li", { hasText: "Office" }).getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText('Archived delivery address "Office".')).toBeVisible();
});

test("R2 stale profile version conflict preserves draft and recovers via explicit re-save", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/profile?devScenario=stale-conflict");

  await expect(
    page.getByRole("heading", { level: 1, name: "Profile & delivery preferences" }),
  ).toBeVisible();

  await page.getByLabel("Optional per-order budget cap (₹ INR)").fill("750");
  await page.getByRole("button", { name: "Save profile changes" }).click();

  await expect(page.getByText("Profile changed elsewhere — review before saving")).toBeVisible();
  await expect(page.getByText(/server now holds version 2/i)).toBeVisible();

  await page.getByRole("button", { name: "Save my draft on v2" }).click();
  await expect(page.getByText("Profile saved (version 3).")).toBeVisible();
});

test("R2 password reset shows generic confirmation and keeps recovery fail-closed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/reset?devScenario=reset");

  await expect(page.getByRole("heading", { level: 1, name: "Reset your password" })).toBeVisible();
  await expect(page.getByText("Verified recovery session required")).toBeVisible();

  await page.getByLabel("Email address").fill("demo@example.invalid");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(
    page.getByText("If an account exists for that email address, password reset instructions have been sent."),
  ).toBeVisible();

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(360);
});

test("R2 account isolation wipes first account cart and profile on logout", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=isolation");

  await expect(page.getByText("demo@example.invalid")).toBeVisible();
  await page.getByRole("button", { name: "Check cart snapshot" }).click();
  await expect(page.getByText("1× Mysore Masala Dosa")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" })).toBeVisible();

  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Complete your delivery & dietary profile" }),
  ).toBeVisible();
  await expect(page.getByText("Mysore Masala Dosa")).toHaveCount(0);
  await expect(page.getByText("demo@example.invalid")).toHaveCount(0);
});

test("R2 mobile setup handles denied browser geolocation and preserves manual fallback", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition(_ok: unknown, err: (e: { code: number }) => void) {
          err({ code: 1 });
        },
      },
    });
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/chat?devScenario=isolation");
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Check cart snapshot" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Complete your delivery & dietary profile" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Use browser location" }).click();
  await expect(
    page.getByText("Location permission was denied. You can enter latitude and longitude manually below."),
  ).toBeVisible();

  // Invalid coordinates validation
  await page.getByLabel("Delivery label").fill("Home");
  await page.getByLabel("Latitude").fill("999");
  await page.getByLabel("Longitude").fill("77.58");
  await page.getByRole("button", { name: "Save delivery address" }).click();
  await expect(page.getByText("Enter a valid latitude between -90 and 90.")).toBeVisible();

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(360);
});
