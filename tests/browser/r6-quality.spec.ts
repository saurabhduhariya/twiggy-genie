import { expect, test } from "@playwright/test";

const viewports = [
  { width: 360, height: 800 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

const fullOrderId = "00000000-0000-4000-8000-000000000003";
const restoreConversationId = "00000000-0000-4000-8000-000000000005";

for (const viewport of viewports) {
  test(`R6 long names, addresses, and full order references fit at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/orders?devScenario=r6-long-content");

    const restaurantHeading = page.getByRole("heading", {
      name: /TranscontinentalKitchen/,
    });
    await expect(restaurantHeading).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );

    await page.getByRole("button", { name: "View order & tracking" }).click();
    await expect(restaurantHeading).toBeVisible();
    await expect(page.getByText(/HyderabadiFamilyMeal/).first()).toBeVisible();
    await expect(page.getByText(/Delivery entrance SouthWingLevel/)).toBeVisible();
    await expect(page.getByLabel(`Full order reference ${fullOrderId}`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  });
}

test("R6 effective 200% zoom keeps the order detail operable without horizontal overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/orders?devScenario=r6-long-content");
  await page.getByRole("button", { name: "View order & tracking" }).click();
  await expect(page.getByRole("heading", { name: /TranscontinentalKitchen/ })).toBeVisible();

  await page.setViewportSize({ width: 640, height: 400 });
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth);
  await expect(page.getByRole("button", { name: "← Back to orders" })).toBeVisible();
});

test("R6 page refresh restores the valid checkout review without placing an order", async ({
  page,
}) => {
  const route = `/chat/${restoreConversationId}?devScenario=r6-checkout-restore`;
  await page.goto(route);
  const checkoutReview = page.getByRole("region", { name: "Checkout order review" });
  const approve = page.getByRole("button", { name: /Confirm & place order/ });
  await expect(checkoutReview).toBeVisible();
  await expect(approve).toBeEnabled();
  await expect(page.getByText("Your server-verified checkout review is ready.")).toHaveCount(1);

  await page.reload();
  await expect(checkoutReview).toBeVisible();
  await expect(approve).toBeEnabled();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  await expect(page.getByText("Your server-verified checkout review is ready.")).toHaveCount(1);
});

test("R6 essential design-token text colors meet WCAG AA contrast", async ({ page }) => {
  await page.goto("/");
  const contrasts = await page.evaluate(() => {
    const styles = getComputedStyle(document.documentElement);
    const pairs = [
      ["ink/canvas", "--color-ink", "--color-canvas"],
      ["secondary/surface", "--color-ink-secondary", "--color-surface"],
      ["teal/teal-soft", "--color-teal", "--color-teal-soft"],
      ["white/teal", "--color-on-teal", "--color-teal"],
      ["saffron-ink/saffron-soft", "--color-saffron-ink", "--color-saffron-soft"],
      ["success/success-soft", "--color-success", "--color-success-soft"],
      ["warning/warning-soft", "--color-warning", "--color-warning-soft"],
      ["error/error-soft", "--color-error", "--color-error-soft"],
      ["info/info-soft", "--color-info", "--color-info-soft"],
    ] as const;
    const luminance = (color: string) => {
      const hex = color.trim().replace("#", "");
      const channels = hex.match(/.{2}/g)?.map((part) => Number.parseInt(part, 16) / 255);
      if (channels === undefined) {
        throw new Error(`Expected a hex design token, received ${color}.`);
      }
      if (channels.length !== 3 || channels.some((channel) => !Number.isFinite(channel))) {
        throw new Error(`Expected a hex design token, received ${color}.`);
      }
      const linear = channels.map((channel) =>
        channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
      );
      const red = linear[0];
      const green = linear[1];
      const blue = linear[2];
      if (red === undefined || green === undefined || blue === undefined) {
        throw new Error(`Expected three RGB channels, received ${color}.`);
      }
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    };
    return pairs.map(([name, foreground, background]) => {
      const first = luminance(styles.getPropertyValue(foreground));
      const second = luminance(styles.getPropertyValue(background));
      return {
        name,
        ratio: (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05),
      };
    });
  });

  expect(contrasts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "ink/canvas", ratio: expect.any(Number) }),
    ]),
  );
  for (const contrast of contrasts) {
    expect(contrast.ratio, `${contrast.name} contrast ratio`).toBeGreaterThanOrEqual(4.5);
  }
});
