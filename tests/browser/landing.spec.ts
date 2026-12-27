import { expect, test } from "@playwright/test";

for (const width of [360, 1280]) {
  test(`The public order example works by keyboard without a session at ${width}px`, async ({
    page,
  }) => {
    const calls: string[] = [];
    page.on("request", (request) => {
      if (["fetch", "xhr", "eventsource"].includes(request.resourceType()))
        calls.push(new URL(request.url()).pathname);
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto("http://127.0.0.1:4173/");
    await page.evaluate(() => document.fonts.ready);

    const preview = page.getByRole("link", { name: /See how this example works/ });
    await expect(preview).toContainText("Mysore Masala Dosa");
    await expect(preview).toContainText("₹343");
    await expect(preview).toBeInViewport();
    await expect(page.getByRole("link", { name: "Open Genie" })).toBeInViewport();
    await expect(page.getByRole("link", { name: "Connect your AI" })).toHaveAttribute(
      "href",
      "/settings/mcp",
    );
    await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");

    // The shared workspace heading rule previously made the catalogue figures larger than the title.
    const fontSize = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
    const titleSize = await page.getByRole("heading", { level: 1 }).evaluate(fontSize);
    expect(titleSize).toBeGreaterThan(await page.getByText("3,000").evaluate(fontSize));

    await preview.press("Enter");
    await expect(page).toHaveURL(/#how-it-works$/);
    const ticket = page.getByRole("region", { name: "Example order" });
    const next = ticket.getByRole("button");
    await expect(next).toBeInViewport();
    await expect(next).toHaveAccessibleName("Preview the cart");
    await next.press("Enter");
    await expect(page.getByRole("button", { name: /Review your cart/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(ticket).toContainText("1 × Mysore Masala Dosa");
    await expect(ticket).toContainText("₹343");
    await expect(next).toBeFocused();
    await expect(next).toHaveAccessibleName("Preview tracking");
    await next.press("Space");
    await expect(ticket.locator('[aria-current="step"]')).toHaveText("Preparing");
    await expect(next).toHaveAccessibleName("Start again");
    await next.press("Enter");
    await expect(ticket.getByRole("heading")).toHaveText("Mysore Masala Dosa");
    await expect(page.getByRole("button", { name: /Ask for a dish/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(next).toBeFocused();
    expect(calls).toEqual([]);
  });
}
