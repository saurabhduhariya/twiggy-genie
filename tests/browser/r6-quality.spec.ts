import { expect, test } from "@playwright/test";

const viewports = [
  { width: 320, height: 720 },
  { width: 390, height: 844 },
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

    await page.getByRole("link", { name: /Track order|View receipt/ }).click();
    await expect(restaurantHeading).toBeVisible();
    await expect(page.getByText(/HyderabadiFamilyMeal/).first()).toBeVisible();
    await expect(page.getByText(/Delivery entrance SouthWingLevel/)).toBeVisible();
    await page.getByText("Order reference", { exact: true }).click();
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
  await page.getByRole("link", { name: /Track order|View receipt/ }).click();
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

test("button variants keep readable labels and visible focus on paper and white", async ({
  page,
}) => {
  await page.goto("/?devScenario=smoke-m02");
  const gallery = page.getByRole("region", { name: "Development UI state patterns" });
  await expect(gallery).toBeVisible();
  await page.addStyleTag({ content: "button { transition: none !important; }" });
  const fills = {
    primary: ["rgb(7, 91, 78)", "rgb(5, 71, 61)", "rgb(4, 55, 48)"],
    destructive: ["rgb(163, 36, 36)", "rgb(130, 27, 27)", "rgb(105, 22, 22)"],
    secondary: ["rgb(255, 255, 255)", "rgb(230, 242, 239)", "rgb(235, 227, 210)"],
    ghost: ["rgba(0, 0, 0, 0)", "rgb(230, 242, 239)", "rgb(235, 227, 210)"],
  } as const;
  for (const paper of [true, false]) {
    await gallery.evaluate((element, isPaper) => {
      element.closest(".app-shell")?.classList.toggle("paper-theme", isPaper);
      element.style.backgroundColor = isPaper ? "#faf7ee" : "#fff";
    }, paper);
    for (const variant of ["primary", "secondary", "ghost", "destructive"] as const) {
      const group = gallery.getByRole("group", { name: variant, exact: true });
      const enabled = group.getByRole("button", { name: "Enabled" });
      const busy = group.getByRole("button", { name: "Working" });
      await expect(busy).toHaveAttribute("aria-busy", "true");
      for (const button of [busy, group.getByRole("button", { name: "Disabled" })]) {
        await expect(button).toBeDisabled();
        await button.hover();
        await expect(button).toHaveCSS("color", "rgb(84, 100, 94)");
        await expect(button).toHaveCSS("background-color", "rgb(235, 233, 225)");
      }
      await page.mouse.move(0, 0);
      await page.keyboard.press("Tab");
      await enabled.focus();
      await expect(enabled).toHaveCSS("outline-style", "solid");
      await expect(enabled).toHaveCSS("outline-width", "3px");
      const solid = variant === "primary" || variant === "destructive";
      const [rest, hover, pressed] = fills[variant];
      await expect(enabled).toHaveCSS(
        "background-color",
        !paper && variant === "secondary" ? "rgb(255, 255, 255)" : rest,
      );
      await expect(enabled).toHaveCSS(
        "color",
        solid ? "rgb(255, 255, 255)" : variant === "ghost" ? "rgb(55, 79, 75)" : "rgb(21, 47, 43)",
      );
      await enabled.hover();
      await expect(enabled).toHaveCSS("background-color", hover);
      await page.mouse.down();
      await expect(enabled).toHaveCSS("color", solid ? "rgb(255, 255, 255)" : "rgb(21, 47, 43)");
      await expect(enabled).toHaveCSS(
        "background-color",
        !paper && !solid ? "rgb(235, 227, 210)" : pressed,
      );
      await page.mouse.up();
    }
  }
});

for (const viewport of viewports) {
  test(`Genie keeps the first menu action visible on arrival at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/chat?devScenario=r4-cart-select");
    await expect(page.getByRole("region", { name: "Cart summary panel" })).toHaveCount(0);
    await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
    const menu = page.getByRole("region", { name: "Food recommendations" });
    const row = menu.getByRole("article").first();
    await expect(row.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
    await expect(menu.getByText(/Restaurant [0-9]/).first()).toBeVisible();
    await expect(row.getByText(/Dish [0-9]/)).toBeVisible();
    for (const action of [
      row.getByRole("combobox"),
      row.getByRole("button", { name: /Add to cart/ }),
    ]) {
      await expect
        .poll(() =>
          action.evaluate((element) => {
            const { top, left, width, height } = element.getBoundingClientRect();
            return (
              width >= 44 &&
              height >= 44 &&
              element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
            );
          }),
        )
        .toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  });
}

test("Genie reflows with large text, forced colors and landscape height", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark", forcedColors: "active", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 640, height: 360 });
  await page.goto("/chat?devScenario=r4-cart-select");
  await page.addStyleTag({ content: "html {font-size:200% !important}" });
  await page.getByRole("button", { name: "Suggest vegetarian dishes" }).click();
  const add = page.getByRole("button", { name: /Add to cart/ }).first();
  await add.focus();
  await expect(add).toBeFocused();
  await expect(add).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(640);
});

test("Wide scenario labels stay inside the toolbar at narrow and enlarged text sizes", async ({
  page,
}) => {
  await page.goto("/orders?devScenario=r6-long-content");
  const picker = page.getByRole("combobox", { name: "Select scenario" });
  // Exercise the native select's intrinsic width independently of installed fonts.
  await picker.evaluate((select: HTMLSelectElement) => {
    select.add(new Option("Long scenario description ".repeat(5), "width-probe"));
  });
  for (const width of [320, 640]) {
    await page.setViewportSize({ width, height: 720 });
    if (width === 640) await page.addStyleTag({ content: "html { font-size: 200% }" });
    const bounds = await picker.boundingBox();
    expect(bounds).not.toBeNull();
    expect((bounds?.x ?? 0) + (bounds?.width ?? 0)).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
