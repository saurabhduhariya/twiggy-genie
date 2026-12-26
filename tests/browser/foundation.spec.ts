import { expect, test } from "@playwright/test";

test("health shell boots without external services", async ({ request }) => {
  const res = await request.get("http://127.0.0.1:3101/healthz");
  expect(res.ok()).toBe(true);
  expect(await res.json()).toEqual({ status: "ok" });
});
for (const width of [360, 1280]) {
  test(`mock recommendation at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/?devScenario=smoke-m02");
    await expect(page.getByText("Development mock")).toBeVisible();
    await page.getByRole("button", { name: "Suggest a vegetarian dish" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
    await expect(page.getByText(/₹343 · 37 min/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  });
}
test("production cannot activate mocks even by URL", async ({ page, request }) => {
  await page.goto("http://127.0.0.1:4173/?devScenario=smoke-m02&mock=true");
  await expect(page.getByRole("heading", { name: "Order food in your words." })).toBeVisible();
  await expect(page.getByText(/Development mock/)).toHaveCount(0);

  await page.goto("http://127.0.0.1:4173/chat?mock=true");
  const unavailable = page.getByRole("alert").filter({ hasText: "Service unavailable" });
  const login = page.getByRole("heading", { name: "Sign in to Twiggy Genie" });
  await expect(unavailable.or(login)).toBeVisible();
  await expect(page.getByRole("button", { name: "Suggest a vegetarian dish" })).toHaveCount(0);
  await expect(page.getByText(/Development mock/)).toHaveCount(0);

  const scriptSrc = await page.locator('script[type="module"]').getAttribute("src");
  expect(scriptSrc).toMatch(/^\/assets\/.+\.js$/);
  const bundle = await request.get(`http://127.0.0.1:4173${scriptSrc}`);
  expect(bundle.ok()).toBe(true);
  const productionCode = await bundle.text();
  for (const developmentMarker of [
    "INERT-FIXTURE-NOT-A-GRANT",
    "LATE-SYNTHETIC-SECRET",
    "r6-long-content",
    "Development mock",
  ]) {
    expect(productionCode).not.toContain(developmentMarker);
  }
});

test("public homepage showcases the ordering flow at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.locator(".landing")).toHaveCSS("background-color", "rgb(250, 247, 238)");
  await expect(page.getByRole("heading", { name: "Order food in your words." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Genie" })).toHaveAttribute("href", "/chat");
  const example = page.getByRole("region", { name: "Example order" });
  await expect(example.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
  await page.getByRole("button", { name: /Review your cart/ }).press("Enter");
  await expect(example.getByRole("heading", { name: "Ready for your review" })).toBeVisible();
  await page.getByRole("button", { name: /Follow your order/ }).press("Enter");
  await expect(example.getByRole("heading", { name: "Preparing your food" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up MCP access" })).toHaveAttribute("href", "/settings/mcp");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
