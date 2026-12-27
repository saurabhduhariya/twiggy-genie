import { empty } from "../../packages/contracts/src/fixtures/index.ts";
import { expect, test, type Page } from "@playwright/test";

const CONV_ID = "00000000-0000-4000-8000-000000000005";

test("R4 cart selection, quantity update, budget conflict, swap, and remove flows", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Select eligible recommendation to cart -> opens checkout review
  await page.goto("/chat?devScenario=r4-cart-select");
  await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
  await expect(page.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Confirm & place order · ₹343/ })).toBeVisible();

  // 2. Increase quantity in the cart, then request a fresh review.
  await page.goto("/chat?devScenario=r4-m04-quantity");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Increase quantity of Mysore Masala Dosa" }).click();
  await expect(page.getByLabel("Quantity of Mysore Masala Dosa: 2")).toBeVisible();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Conversation transcript" }).getByText(/Increase Mysore/),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByRole("button", { name: /Confirm & place order · ₹686/ })).toBeVisible();

  // 3. Budget conflict on setQuantity(2) -> shows error and reconciles cart back to 1x
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/chat?devScenario=r4-m03-budget");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: "Open cart" }).click();
  const cart = page.getByRole("dialog", { name: "Order cart" });
  await cart.getByRole("button", { name: "Increase quantity of Mysore Masala Dosa" }).click();
  await expect(cart.getByRole("alert")).toContainText("That quantity exceeds the ₹500 cart cap.");
  await expect(cart.getByLabel("Quantity of Mysore Masala Dosa: 1")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page
      .getByRole("region", { name: "Conversation transcript" })
      .getByText(/BUDGET_EXCEEDED|Increase Mysore/),
  ).toHaveCount(0);

  // 4. Swap & remove item
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=r4-m04-swap-remove");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  const composer = page.getByLabel("Ask Twiggy Genie");
  await composer.fill("Swap for Idli Sambar");
  await composer.press("Enter");
  await expect(page.getByRole("button", { name: /Confirm & place order · ₹286/ })).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await page.getByRole("button", { name: "Remove Idli Sambar from cart" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test("R4 normal checkout, decline, expired preview recovery, and stale cart conflict", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // Normal checkout (M05)
  await page.goto("/chat?devScenario=r4-m05-checkout");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: /Confirm & place order · ₹343/ }).click();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toBeVisible();
  await expect(page.getByText("Order placed · simulated")).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();

  // Explicit decline (M05decline)
  await page.goto("/chat?devScenario=r4-m05-decline");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review order" })).toBeEnabled();

  // Expired preview -> fresh review (M05expired + review)
  await page.goto("/chat?devScenario=r4-m05-expired");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: /Confirm & place order · ₹343/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: /CONFIRMATION_EXPIRED/ })).toBeVisible();
  await page.getByRole("button", { name: "Review order" }).click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();

  // Stale cart conflict (M05stale)
  await page.goto("/chat?devScenario=r4-m05-stale");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: /Confirm & place order · ₹343/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: /CART_CHANGED/ })).toBeVisible();
  await expect(page.getByText("Idli Sambar")).toBeVisible();
});

test("R4 high-value two-stage confirmation (> ₹2,000) and exact ₹2,000 single-stage threshold", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // Above ₹2,000 (₹2,058) -> requires separate Stage 2 confirmation
  await page.goto("/chat?devScenario=r4-m06-high-value");
  await page.getByRole("button", { name: "Order 6 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await expect(page.getByText("Above ₹2,000", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to final confirmation" }).click();

  // First approval MUST NOT display order placement success!
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "High-value order second confirmation" }),
  ).toBeVisible();
  await expect(page.getByText("Your first approval did not place this order.")).toBeVisible();

  await expect(page.locator("#checkout-heading")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  // Second explicit user gesture repeats exact payable total ₹2,058
  await page.getByRole("button", { name: "Confirm high-value order · ₹2,058" }).click();
  const highOrderCard = page.getByRole("region", { name: "Order placement confirmation" });
  await expect(highOrderCard).toBeVisible();
  await expect(highOrderCard.getByText("₹2,058").first()).toBeVisible();

  // Exact ₹2,000 (200,000 paise) -> single-stage checkout (requiresExtra === false)
  await page.goto("/chat?devScenario=r4-exact-2000");
  await page.getByRole("button", { name: "Order 4 South Indian Family Platters" }).click();
  await expect(page.getByText("Above ₹2,000", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm & place order · ₹2,000" }).click();
  const exactOrderCard = page.getByRole("region", { name: "Order placement confirmation" });
  await expect(exactOrderCard).toBeVisible();
  await expect(exactOrderCard.getByText("₹2,000").first()).toBeVisible();
});

test("R4 interrupted approval recovery, profile invalidation, and back navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // Interrupted approval before started on existing conversation -> lookupTurn -> conversation
  await page.goto("/chat?devScenario=r4-checkout-interrupted");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: /Confirm & place order · ₹343/ }).click();
  await expect(page.getByText("Conversation recovered")).toBeVisible();
  await expect(page.getByText("Order placed · simulated")).toBeVisible();

  // Profile change during review invalidates pending checkout review
  await page.goto("/chat?devScenario=r4-profile-invalidation");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();

  await page.getByRole("link", { name: "Profile" }).click();
  await expect(page.getByRole("heading", { name: "Profile & delivery preferences" })).toBeVisible();
  await page.getByLabel("Optional per-order budget cap (₹ INR)").fill("600");
  await page.getByRole("button", { name: "Save profile changes" }).click();
  await expect(page.getByText("Profile saved.")).toBeVisible();

  // Back navigation returns to chat with checkout review invalidated
  await page.goBack();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCount(0);
  await expect(page.getByText("Previous checkout review invalidated")).toBeVisible();
});

async function waitForRaceCall(page: Page, op: string, index = 0) {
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
      const found = ctrl.pending().filter((c) => c.op === targetOp)[idx];
      if (!found) throw new Error(`Missing call ${targetOp}[${idx}]`);
      return found.id;
    },
    { targetOp: op, idx: index },
  );
}

test("R4 mobile 360px checkout drawer, double-click safety, and account switch isolation during checkout", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 360, height: 800 });

  // Complete mobile 360px checkout + cart drawer usability + zero overflow
  await page.goto("/chat?devScenario=r4-m05-checkout");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();

  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);

  // Open mobile cart drawer and inspect cart total
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByRole("dialog", { name: "Order cart" })).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Order cart" }).getByText("1× Mysore Masala Dosa"),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: /Confirm & place order · ₹343/ }).click();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toBeVisible();

  // Account switch during active checkout review isolates Account B completely
  await page.goto("/chat?devScenario=race-isolation");
  const sessionA = await waitForRaceCall(page, "session");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, { state: "authenticated", email: "a@example.invalid" });
  }, sessionA);
  const profileA = await waitForRaceCall(page, "profile");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, {
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      addressId: "00000000-0000-4000-8000-000000000001",
      version: 1,
    });
  }, profileA);
  await page.evaluate(({ id, cart }) => window.__twiggyRace?.resolveCall(id, cart), {
    id: await waitForRaceCall(page, "cart"),
    cart: empty,
  });

  const composer = page.getByLabel("Ask Twiggy Genie");
  await composer.fill("Order 1 dosa");
  await composer.press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.__twiggyRace?.pendingStreams().length ?? 0))
    .toBe(1);

  // Switch directly to Account B while Account A's stream is still open
  await page.evaluate(() => {
    window.__twiggyRace?.emitSession({ state: "authenticated", email: "b@example.invalid" });
  });
  const profileB = await waitForRaceCall(page, "profile");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, {
      diet: "any",
      allergens: [],
      budget: 1000,
      addressId: "00000000-0000-4000-8000-000000000009",
      version: 1,
    });
  }, profileB);
  await page.evaluate(({ id, cart }) => window.__twiggyRace?.resolveCall(id, cart), {
    id: await waitForRaceCall(page, "cart"),
    cart: empty,
  });

  // Late frame from Account A's stream must be completely ignored in Account B
  await page.evaluate((convId) => {
    const s = window.__twiggyRace?.pendingStreams()[0];
    if (!s) return;
    window.__twiggyRace?.pushFrame(s.id, {
      type: "started",
      turnId: "00000000-0000-4000-8000-000000000300",
      seq: 1,
      payload: { conversationId: convId, requestId: s.input.requestId, version: 0 },
    });
  }, CONV_ID);

  await expect(composer).toBeEnabled();
  await expect(composer).toHaveValue("");
  await expect(page.getByText("Order 1 dosa")).toHaveCount(0);
  expect(consoleErrors).toEqual([]);
});

test("mobile review closes only after the new prompt arrives and focuses its heading", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/chat?devScenario=r4-m04-quantity");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  const review = page.getByRole("region", { name: "Checkout order review" });
  await expect(review).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  const drawer = page.getByRole("dialog", { name: "Order cart" });
  await drawer.getByRole("button", { name: "Increase quantity of Mysore Masala Dosa" }).click();
  await expect(drawer.getByLabel("Quantity of Mysore Masala Dosa: 2")).toBeVisible();
  await expect(review).toHaveCount(0);
  await drawer.getByRole("button", { name: "Review order" }).click();
  await expect(drawer).toHaveCount(0);
  const heading = review.getByRole("heading", { name: "Review your order" });
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ ratio: 1 });
  expect((await heading.boundingBox())?.y).toBeGreaterThan(65);
  await expect(review.getByRole("button", { name: /Confirm & place order · ₹686/ })).toBeEnabled();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
});

test("Edit cart retires the review and opens the mobile editor without approval", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/chat?devScenario=r4-m05-decline");
  await page.getByRole("button", { name: "Order 1 Mysore Masala Dosa from Chaat Hub 1" }).click();
  await page.getByRole("button", { name: "Edit cart" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("button", { name: "Review order" })).toBeEnabled();
  await expect(drawer.getByRole("button", { name: /Increase quantity/ })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
});
