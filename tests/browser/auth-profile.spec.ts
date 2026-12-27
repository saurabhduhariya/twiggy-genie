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
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" }),
  ).toBeVisible();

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
    page.getByRole("heading", { level: 1, name: "Where should we deliver?" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save profile & continue" })).toHaveCount(0);

  // 5. Save address first, then save profile v0 -> v1
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 12.9680135, longitude: 77.587095 });
  await page.route("https://photon.komoot.io/reverse?*", (route) =>
    route.fulfill({
      json: {
        features: [
          {
            properties: {
              countrycode: "IN",
              type: "street",
              name: "Sample Street",
              city: "Bengaluru",
            },
          },
        ],
      },
    }),
  );
  await page.getByLabel("Supported city").selectOption("Bengaluru");
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue(
    "Sample Street, Bengaluru",
  );
  await expect(page.getByText("Delivery location selected.")).toBeVisible();
  await page.getByLabel("Delivery address", { exact: true }).fill("Home");
  await page.getByRole("button", { name: "Save delivery address" }).click();
  await expect(page.getByText("Delivery address confirmed")).toBeVisible();

  await page.getByRole("checkbox", { name: "Peanut" }).check();
  await page.getByLabel("Optional per-order budget cap (₹ INR)").fill("500");
  await page.getByRole("button", { name: "Save profile & continue" }).click();

  // 6. Authenticated workspace shows active restrictions
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByText("Vegetarian · Excludes Peanut")).toBeVisible();
  await expect(page.getByText("Cap ₹500", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  // 7. Navigate to /profile and reload profile (M01 step 8)
  await page.getByRole("link", { name: "Profile" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Profile & delivery preferences" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Reload profile" }).click();
  await expect(page.getByText("Profile reloaded.")).toBeVisible();

  // 8. Sign out -> Sign in as second account -> verify clean isolated state
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" }),
  ).toBeVisible();

  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByLabel("Ask Twiggy Genie")).toBeVisible();
  await expect(page.getByText("second@example.invalid")).toHaveCount(0);
  await expect(page.getByText(/Excludes Peanut/)).toHaveCount(0);
  await page.getByRole("button", { name: "Open cart" }).click();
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
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await expect(page.getByLabel("Optional per-order budget cap (₹ INR)")).toHaveValue("");

  // Edit Home address
  const homeRow = page.locator("li", { hasText: "Home" });
  await homeRow.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Delivery address", { exact: true }).fill("Home (Main Gate)");
  await page.getByRole("button", { name: "Save address changes" }).click();
  await expect(page.getByText("Delivery address updated.")).toBeVisible();

  // Archive secondary Office address (active Home Archive button remains disabled)
  await expect(
    page.locator("li", { hasText: "Home (Main Gate)" }).getByRole("button", { name: "Archive" }),
  ).toBeDisabled();
  await page.locator("li", { hasText: "Office" }).getByRole("button", { name: "Archive" }).click();
  await page.getByRole("button", { name: "Confirm archive" }).click();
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

  await expect(page.getByText("Profile changed elsewhere")).toBeVisible();
  await expect(page.getByLabel("Optional per-order budget cap (₹ INR)")).toHaveValue("750");

  await page.getByRole("button", { name: "Save my draft" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
});

test("R2 password reset shows generic confirmation and keeps recovery fail-closed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/reset?devScenario=reset");

  await expect(page.getByRole("heading", { level: 1, name: "Reset your password" })).toBeVisible();
  await expect(page.getByText("Verified recovery session required")).toHaveCount(0);

  await page.getByLabel("Email address").fill("demo@example.invalid");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(
    page.getByText(
      "If an account exists for that email address, password reset instructions have been sent.",
    ),
  ).toBeVisible();

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(360);
});

test("R2 account isolation wipes first account cart and profile on logout", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=isolation");

  await expect(page.getByLabel("Ask Twiggy Genie")).toBeVisible();
  await expect(page.getByText("1× Mysore Masala Dosa")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign in to Twiggy Genie" }),
  ).toBeVisible();

  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Where should we deliver?" }),
  ).toBeVisible();
  await expect(page.getByText("Mysore Masala Dosa")).toHaveCount(0);
  await expect(page.getByText("demo@example.invalid")).toHaveCount(0);
});

test("R2 mobile setup handles denied browser geolocation and offers a keyboard map picker", async ({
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
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Email address").fill("second@example.invalid");
  await page.getByLabel("Password").fill("inert-test-input");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(
    page.getByRole("heading", { level: 1, name: "Where should we deliver?" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(
    page.getByText("Location permission was denied. Choose a pin on the map."),
  ).toBeVisible();

  await page.getByLabel("Delivery address", { exact: true }).fill("Home");
  await page.getByRole("button", { name: "Save delivery address" }).click();
  await expect(
    page.getByText("Use your current location or choose a pin on the map."),
  ).toBeVisible();

  await page.route("https://tile.openstreetmap.org/**", (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Choose pin on map" }).click();
  await expect(page.getByText(/Map tiles are unavailable/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this pin" })).toBeDisabled();
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue("Home");
  await page.getByRole("button", { name: "Hide map" }).click();
  await page.route("https://tile.openstreetmap.org/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>',
    }),
  );
  await page.route("https://photon.komoot.io/reverse?*", (route) =>
    route.fulfill({
      json: {
        features: [
          {
            properties: {
              countrycode: "IN",
              type: "street",
              name: "Sample Pin Road",
              city: "Bengaluru",
            },
          },
        ],
      },
    }),
  );
  await page.getByRole("button", { name: "Choose pin on map" }).click();
  await expect(page.getByRole("region", { name: "Bengaluru delivery map" })).toHaveAttribute(
    "tabindex",
    "0",
  );
  await page.getByRole("region", { name: "Bengaluru delivery map" }).press("ArrowRight");
  await page.getByRole("button", { name: "Use this pin" }).click();
  await expect(page.getByText("Delivery location selected.")).toBeVisible();
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue("Home");
  await page.getByRole("button", { name: "Use suggested address" }).click();
  await expect(page.getByLabel("Delivery address", { exact: true })).toHaveValue(
    "Sample Pin Road, Bengaluru",
  );

  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(360);
});
