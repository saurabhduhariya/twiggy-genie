import { expect, test, type Page } from "@playwright/test";

async function slowChat(page: Page, scenario: string) {
  await page.goto(`/chat?devScenario=${scenario}`);
  await page.getByRole("checkbox", { name: /Slow stream/ }).check();
  await page.getByRole("button", { name: "Restart script" }).click();
}

test("Slow recommendations reserve space and give cart feedback only on the returned snapshot", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await slowChat(page, "r4-cart-select");
  const active = page.getByRole("article", { name: "Active response" });
  const menu = page.getByRole("region", { name: "Food recommendations" });
  await page.clock.install();
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1000)));
  await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
  await page.clock.runFor(249);
  await expect(active.locator(".tg-skeleton")).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(active.locator(".tg-skeleton")).toHaveCount(2);
  await expect(active.getByRole("button", { name: "Stop waiting" })).toBeEnabled();
  await expect(menu).toHaveCount(0);
  await page.clock.resume();
  await expect(menu).toHaveCSS("animation-duration", "0.12s");
  await expect(active).toHaveCount(0);
  await page.evaluate(() => {
    document.addEventListener("animationstart", (event) => {
      if (event.target instanceof HTMLElement && event.target.matches(".cart-tint"))
        document.documentElement.dataset.tint = getComputedStyle(event.target).animationDuration;
    });
  });
  await menu
    .getByRole("button", { name: /Add to cart/ })
    .first()
    .click();
  await expect(menu.getByRole("button", { name: /Adding/ })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Cart summary panel" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveAttribute("data-tint", "0.16s");
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: "Cart updated." }),
  ).toHaveText(/Mysore Masala Dosa, quantity 1. Total ₹343/);
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCSS(
    "animation-duration",
    "0.16s",
  );
});

test("Review keeps the submitted total visible while placement is pending", async ({ page }) => {
  await slowChat(page, "r4-m06-high-value");
  await page.getByRole("button", { name: /Order 6 Mysore/ }).click();
  await page.getByRole("button", { name: "Continue to final confirmation" }).click();
  const receipt = page.getByRole("region", { name: "Order placement confirmation" });
  const active = page.getByRole("article", { name: "Active response" });
  await expect(active).toContainText("Reviewed total · ₹2,058");
  await expect(receipt).toHaveCount(0);
  await page.getByRole("button", { name: /Confirm high-value order/ }).click();
  await expect(active).toContainText("Reviewed total · ₹2,058");
  await expect(receipt).toHaveCount(0);
  await expect(receipt).toHaveCSS("animation-duration", "0.14s");
  await expect(receipt.locator("svg")).toHaveCount(1);
});

test("Reduced motion disables utility, overlay, loading, feedback and landing animations", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?devScenario=smoke-m02");
  const gallery = page.getByRole("region", { name: "Development UI state patterns" });
  await expect(gallery.locator(".tg-spinner").first()).toHaveCSS("animation-name", "none");
  await expect(gallery.getByRole("alert").first()).toHaveCSS("animation-name", "none");
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
  await page.setViewportSize({ width: 360, height: 800 });
  await slowChat(page, "r4-cart-select");
  await page.getByRole("button", { name: "Open cart" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveCSS("animation-name", "none");
  await expect(dialog.getByRole("button").first()).toHaveCSS("transition-property", "none");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
  await expect(page.locator(".tg-skeleton").first()).toHaveCSS("animation-name", "none");
  await expect(page.getByRole("region", { name: "Food recommendations" })).toHaveCSS(
    "animation-name",
    "none",
  );
  await page
    .getByRole("button", { name: /Add to cart/ })
    .first()
    .click();
  await expect(page.getByRole("region", { name: "Checkout order review" })).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(page.getByRole("button", { name: /Confirm & place/ })).toBeEnabled();
  await page.goto("/");
  await expect(page.locator(".landing-example__body")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".landing-arrow").first()).toHaveCSS("transition-property", "none");
});

for (const accepted of [true, false]) {
  test(`Quantity feedback follows a ${accepted ? "successful" : "refused"} update`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await slowChat(page, accepted ? "r4-m04-quantity" : "r4-m03-budget");
    await page.getByRole("button", { name: /Order 1 Mysore/ }).click();
    await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();
    await page.getByRole("button", { name: "Open cart" }).click();
    const drawer = page.getByRole("dialog");
    await page.evaluate(() => {
      document.addEventListener("animationstart", (e) => {
        if (e.target instanceof HTMLElement && e.target.matches(".cart-line .previous-amount")) {
          document.documentElement.dataset.crossfade = getComputedStyle(e.target).animationDuration;
        }
      });
    });
    const increase = drawer.getByRole("button", { name: /Increase quantity/ });
    await increase.click();
    await expect(increase).toBeDisabled();
    await expect(drawer.getByLabel(/Quantity of .*: 1/)).toBeVisible();
    await expect(drawer.locator(".amount")).toContainText("₹343");
    if (accepted) {
      await expect(page.locator("html")).toHaveAttribute("data-crossfade", "0.1s");
      await expect(drawer.locator(".amount")).toContainText("₹686");
      await expect(drawer.getByLabel(/Quantity of .*: 2/)).toBeVisible();
    } else {
      await expect(drawer.getByRole("alert")).toContainText("Quantity unchanged");
      await expect(drawer.getByRole("alert")).toHaveCSS("animation-duration", "0.1s");
      await expect(drawer.locator(".amount")).toContainText("₹343");
      await expect(page.locator("html")).not.toHaveAttribute("data-crossfade");
    }
  });
}
