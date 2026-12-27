import { expect, test, type Page } from "@playwright/test";

function watchPhotos(page: Page) {
  const photos: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() !== "image") return;
    const url = new URL(request.url());
    if (url.origin !== new URL(page.url()).origin || url.pathname.startsWith("/landing/"))
      photos.push(url.href);
  });
  return photos;
}

for (const width of [320, 390, 768, 1280, 1440]) {
  test(`Genie loads one local editorial crop at ${width}px and removes it on the first turn`, async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const requests = watchPhotos(page);
    await page.goto("/chat?devScenario=r4-cart-select");
    const photo = page.getByRole("img", { name: "Rice and curry garnished with fresh herbs" });
    await photo.scrollIntoViewIfNeeded();
    await photo.evaluate((image: HTMLImageElement) => image.decode());
    await expect(page.getByRole("figure")).toContainText("Illustrative photo");
    const expected = new URL(
      width < 1024 ? "/landing/genie-wide.webp" : "/landing/genie-portrait.webp",
      baseURL,
    ).href;
    expect(await photo.evaluate((image: HTMLImageElement) => image.currentSrc)).toBe(expected);
    await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
    await expect(page.getByRole("region", { name: "Food recommendations" })).toBeVisible();
    await expect(page.getByRole("figure")).toHaveCount(0);
    await page
      .getByRole("button", { name: /Add to cart/ })
      .first()
      .click();
    await expect(page.getByRole("region", { name: "Checkout order review" })).toBeVisible();
    expect(requests).toEqual([expected]);
  });
}

test("Settings, saved carts and restored checkout never fetch editorial photos", async ({
  page,
}) => {
  const requests = watchPhotos(page);
  await page.goto("/settings/mcp?devScenario=r5-mcp");
  await expect(page.getByRole("button", { name: "Create MCP grant" })).toBeEnabled();
  await page.goto("/profile?devScenario=profile-edit");
  await expect(page.getByRole("heading", { name: "Profile & delivery preferences" })).toBeVisible();
  await page.goto("/chat?devScenario=isolation");
  await expect(page.getByRole("region", { name: "Cart summary panel" })).toBeVisible();
  await page.goto("/chat/00000000-0000-4000-8000-000000000005?devScenario=r6-checkout-restore");
  await expect(page.getByRole("button", { name: /Confirm & place order/ })).toBeEnabled();
  expect(requests).toEqual([]);
});

for (const width of [360, 1280]) {
  test(`Image failures keep the home and welcome frames stable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ["/", "/chat?devScenario=r4-cart-select"]) {
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/landing/*.webp", async (request) => {
        await blocked;
        await request.abort();
      });
      await page.goto(route, { waitUntil: "domcontentloaded" });
      const frames = page.getByRole("figure");
      const count = route === "/" ? 2 : 1;
      await expect(frames).toHaveCount(count);
      await frames.last().scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      const dimensions = () =>
        frames.evaluateAll((elements) => elements.map((el) => [el.clientWidth, el.clientHeight]));
      const reserved = await dimensions();
      release();
      await expect(page.getByRole("img", { name: "Illustration of a steaming bowl" })).toHaveCount(
        count,
      );
      expect(await dimensions()).toEqual(reserved);
      for (const [w, h] of reserved) {
        expect(w).toBeGreaterThan(200);
        expect(h).toBeGreaterThan(100);
      }
      await expect(page.locator("figure img")).toHaveCount(0);
      await expect(page.getByText("Illustrative photo")).toHaveCount(0);
      if (route === "/") {
        await expect(page.getByRole("link", { name: /Open Genie/ })).toBeVisible();
      } else {
        await page.getByLabel("Ask Twiggy Genie").fill("Find masala dosa");
        await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
      }
      await page.unroute("**/landing/*.webp");
    }
  });
}

test("Home actions and editorial frames fit at 200% text size", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto("/");
  await page.addStyleTag({ content: "html { font-size: 200% !important }" });
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole("figure")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /Sign in/ })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
  for (const frame of await page.getByRole("figure").all()) {
    await frame.scrollIntoViewIfNeeded();
    await expect(frame.getByText("Illustrative photo")).toBeInViewport();
  }
});
