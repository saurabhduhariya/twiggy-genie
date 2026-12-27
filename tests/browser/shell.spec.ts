import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

for (const vp of VIEWPORTS) {
  test(`R1 shell renders cleanly without horizontal overflow at ${vp.width}x${vp.height}`, async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.setViewportSize(vp);
    await page.goto("/?devScenario=smoke-m02");

    await expect(page.getByRole("banner")).toBeVisible();
    await expect(
      page.getByRole("banner").getByText(/Delivery location:|Delivering to/),
    ).toHaveCount(0);
    await expect(page.getByRole("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Twiggy Genie" })).toBeVisible();

    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(vp.width);
    expect(consoleErrors).toEqual([]);
  });
}

test("R1 desktop landmarks, favicon, and keyboard dialog focus restoration", async ({
  page,
  request,
}) => {
  const iconRes = await request.get("/favicon.svg");
  expect(iconRes.ok()).toBe(true);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/?devScenario=smoke-m02");

  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Order cart" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Open cart" })).toBeVisible();

  const trigger = page.getByRole("button", { name: "Inspect dialog focus" });
  await trigger.focus();
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Accessible dialog foundation" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("R1 mobile cart drawer and navigation drawer work via keyboard with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/?devScenario=smoke-m02");

  await expect(page.getByRole("complementary", { name: "Order cart" })).toBeHidden();

  const openCart = page.getByRole("button", { name: "Open cart" });
  await expect(openCart).toBeVisible();
  await openCart.focus();
  await page.keyboard.press("Enter");

  const cartDrawer = page.getByRole("dialog", { name: "Order cart" });
  await expect(cartDrawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(cartDrawer).toHaveCount(0);
  await expect(openCart).toBeFocused();

  const openNav = page.getByRole("button", { name: "Open navigation menu" });
  await openNav.focus();
  await page.keyboard.press("Enter");
  const navDrawer = page.getByRole("dialog", { name: "Navigation" });
  await expect(navDrawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(navDrawer).toHaveCount(0);
  await expect(openNav).toBeFocused();
});

test("new routes start at the top and Back returns to the previous reading position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto("/profile?devScenario=profile-edit");
  await expect(page.getByRole("button", { name: "Save profile changes" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 330));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(100);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("link", { name: "Genie", exact: true }).click();
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.goBack();
  await expect(page.getByRole("button", { name: "Save profile changes" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(before);
});
