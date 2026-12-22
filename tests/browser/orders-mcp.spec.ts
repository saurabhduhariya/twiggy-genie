import { expect, test, type Page } from "@playwright/test";

const orderId = "00000000-0000-4000-8000-000000000003";

async function waitForRaceCall(page: Page, op: string, index = 0): Promise<number> {
  await expect
    .poll(() =>
      page.evaluate(({ targetOp, idx }) => {
        const controller = (
          window as unknown as {
            __twiggyRace?: { pending: () => { id: number; op: string }[] };
          }
        ).__twiggyRace;
        return controller?.pending().filter((call) => call.op === targetOp)[idx]?.id ?? null;
      }, { targetOp: op, idx: index }),
    )
    .not.toBeNull();
  return page.evaluate(({ targetOp, idx }) => {
    const controller = (
      window as unknown as {
        __twiggyRace?: { pending: () => { id: number; op: string }[] };
      }
    ).__twiggyRace;
    const call = controller?.pending().filter((item) => item.op === targetOp)[idx];
    if (!call) throw new Error(`Missing pending ${targetOp} call`);
    return call.id;
  }, { targetOp: op, idx: index });
}

test("R5 newest-first history deduplicates cursor overlap and resumes interrupted delivery tracking", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.stack ?? error.message));

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/orders?devScenario=r5-orders");
  await expect(page.getByRole("heading", { name: "Your orders" })).toBeVisible();
  const history = page.getByRole("list", { name: "Order history" });
  await expect(history.getByText("Chaat Hub 1")).toBeVisible();
  await page.getByRole("button", { name: "Load older orders" }).click();
  await expect(history.locator(":scope > li")).toHaveCount(1);

  await page.getByRole("button", { name: "View order & tracking" }).click();
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await expect(page.getByText("Delivered").first()).toBeVisible({ timeout: 12_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(consoleErrors).toEqual([]);
});

test("R5 cancellation requires a deliberate review and only confirms server cancellation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/orders/${orderId}?devScenario=r5-cancel`);
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toBeVisible();
  await expect(page.getByText("Cancel this order?")).toBeVisible();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByText("Order cancelled")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText("Cancellation receipt")).toBeVisible();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toHaveCount(0);
});

test("R5 keeping an order closes the cancellation review without changing its status", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/orders/${orderId}?devScenario=r5-cancel-decline`);
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toBeVisible();
  await page.getByRole("button", { name: "Keep order" }).click();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel order" })).toBeVisible();
  await expect(page.getByText("Cancellation receipt")).toHaveCount(0);
});

test("R5 an open cancellation prompt cannot target a different order after navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/orders/${orderId}?devScenario=r5-cancel-other-order`);
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toBeVisible();
  await page.getByRole("button", { name: "← Back to orders" }).click();
  await expect(page.getByRole("heading", { name: "Your orders" })).toBeVisible();
  const otherOrder = page
    .getByRole("list", { name: "Order history" })
    .locator(":scope > li")
    .filter({ hasText: "Chaat Hub 2" });
  await otherOrder.getByRole("button", { name: "View order & tracking" }).click();
  await expect(page.getByRole("heading", { name: "Chaat Hub 2" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel order" })).toHaveCount(0);
});

test("R5 late cancellation rejection refreshes server order state without a success receipt", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/orders/${orderId}?devScenario=r5-too-late`);
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByRole("region", { name: "Order cancellation review" })).toBeVisible();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(page.getByRole("alert")).toContainText("Cancellation could not be completed");
  await expect(page.getByRole("heading", { name: "Preparing your food" })).toBeVisible();
  await expect(page.getByText("Cancellation receipt")).toHaveCount(0);
});

test("R5 MCP grant appears once, can be copied and dismissed, then revoked with confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/mcp?devScenario=r5-mcp");
  await expect(page.getByRole("heading", { name: "MCP access" })).toBeVisible();
  await expect(page.getByText("/mcp", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  const tokenRegion = page.getByRole("region", { name: "New MCP access token" });
  await expect(tokenRegion).toBeVisible();
  await expect(tokenRegion.getByTestId("mcp-onetime-token")).toHaveText(
    "INERT-FIXTURE-NOT-A-GRANT",
  );
  const hasSecretInStorage = await page.evaluate(() => {
    const values = [localStorage, sessionStorage].flatMap((storage) =>
      Object.keys(storage).map((key) => storage.getItem(key) ?? ""),
    );
    return values.some((value) => value.includes("INERT-FIXTURE-NOT-A-GRANT"));
  });
  expect(hasSecretInStorage).toBe(false);
  const copyToken = tokenRegion.getByRole("button", { name: "Copy token" });
  await copyToken.focus();
  await copyToken.press("Enter");
  const dismissToken = tokenRegion.getByRole("button", { name: "Dismiss token" });
  await dismissToken.focus();
  await dismissToken.press("Enter");
  await expect(tokenRegion).toHaveCount(0);

  const revoke = page.getByRole("button", { name: "Revoke" });
  await revoke.focus();
  await revoke.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Revoke MCP access grant?" });
  await expect(dialog).toBeVisible();
  const confirmRevoke = dialog.getByRole("button", { name: "Confirm revoke" });
  await confirmRevoke.focus();
  await confirmRevoke.press("Enter");
  await expect(page.getByText("No MCP grants have been created yet.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Revoked MCP grant");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("R5 expired grants are labeled and issuance failures are not retried", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings/mcp?devScenario=r5-mcp-expired-error");
  await expect(page.getByRole("heading", { name: "MCP access" })).toBeVisible();
  await expect(page.getByText("Expired", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  await expect(page.getByRole("alert")).toContainText("Grant creation was not retried automatically.");
  await expect(page.getByRole("button", { name: "Create MCP grant" })).toBeEnabled();
  await expect(page.getByRole("region", { name: "New MCP access token" })).toHaveCount(0);
});

test("R5 late grant response after logout never displays the old account token", async ({ page }) => {
  await page.goto("/settings/mcp?devScenario=race-isolation");
  const sessionCall = await waitForRaceCall(page, "session");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      state: "authenticated",
      email: "r5-a@example.invalid",
    });
  }, sessionCall);
  const profileCall = await waitForRaceCall(page, "profile");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      addressId: "00000000-0000-4000-8000-000000000001",
      version: 1,
    });
  }, profileCall);
  const grantsCall = await waitForRaceCall(page, "grants");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, { tokens: [] });
  }, grantsCall);
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  const issueCall = await waitForRaceCall(page, "issueGrant");

  await page.getByRole("button", { name: "Sign out" }).click();
  const signOutCall = await waitForRaceCall(page, "signOut");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, undefined);
  }, signOutCall);
  await expect(page.getByRole("heading", { name: "Sign in to Twiggy Genie" })).toBeVisible();

  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      id: "00000000-0000-4000-8000-000000000099",
      expiresAt: "2026-12-30T10:00:00.000Z",
      token: "LATE-SYNTHETIC-SECRET",
    });
  }, issueCall);
  await expect(page.getByText("LATE-SYNTHETIC-SECRET")).toHaveCount(0);
});
