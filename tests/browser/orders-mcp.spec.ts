import { expect, test, type Page } from "@playwright/test";

const orderId = "00000000-0000-4000-8000-000000000003";

async function waitForRaceCall(page: Page, op: string, index = 0): Promise<number> {
  await expect
    .poll(() =>
      page.evaluate(
        ({ targetOp, idx }) => {
          const controller = (
            window as unknown as {
              __twiggyRace?: { pending: () => { id: number; op: string }[] };
            }
          ).__twiggyRace;
          return controller?.pending().filter((call) => call.op === targetOp)[idx]?.id ?? null;
        },
        { targetOp: op, idx: index },
      ),
    )
    .not.toBeNull();
  return page.evaluate(
    ({ targetOp, idx }) => {
      const controller = (
        window as unknown as {
          __twiggyRace?: { pending: () => { id: number; op: string }[] };
        }
      ).__twiggyRace;
      const call = controller?.pending().filter((item) => item.op === targetOp)[idx];
      if (!call) throw new Error(`Missing pending ${targetOp} call`);
      return call.id;
    },
    { targetOp: op, idx: index },
  );
}

async function authenticateMcpRaceTransport(page: Page): Promise<void> {
  await page.goto("/settings/mcp?devScenario=race-isolation");
  const sessionCall = await waitForRaceCall(page, "session");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      state: "authenticated",
      email: "r6-account@example.invalid",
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
  await expect(page.getByRole("button", { name: "Create MCP grant" })).toBeEnabled();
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
  const canvas = await page
    .locator("body")
    .evaluate((body) => getComputedStyle(body).backgroundColor);
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByRole("dialog", { name: "Order cart" })).toHaveCSS(
    "background-color",
    canvas,
  );
  await page.keyboard.press("Escape");
  const history = page.getByRole("list", { name: "Order history" });
  await expect(history.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await page.getByRole("button", { name: "Load older orders" }).click();
  await expect(history.locator(":scope > li")).toHaveCount(1);

  await page.getByRole("link", { name: /Track order|View receipt/ }).click();
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await expect(page.getByText("Delivered").first()).toBeVisible({ timeout: 12_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(consoleErrors).toEqual([]);
});

test("R6 order tracking reconciles a missing event and continues from the authoritative cursor", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/orders/${orderId}?devScenario=r5-gap-recovery`);
  await expect(page.getByRole("heading", { name: "Chaat Hub 1" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible({
    timeout: 10_000,
  });
  const currentStep = page.locator('[aria-current="step"]');
  await expect(currentStep).toContainText("Delivered");
  await expect(currentStep).toHaveCSS("animation-duration", "0.16s");
  await page.getByText("Tracking details").click();
  await expect(page.getByText("Server sequence #5")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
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
  const steps = page.getByRole("region", { name: "Live order tracking" }).getByText(/^Step [1-5]$/);
  await expect(steps).toHaveCount(5);
  for (const step of await steps.all()) {
    await expect(step).toHaveCSS("opacity", "1");
    await expect(step).toHaveCSS("font-size", "14px");
  }
  await expect(page.getByRole("button", { name: "Keep order" })).toBeFocused();
  const confirm = page.getByRole("button", { name: "Confirm cancellation" });
  await expect(confirm).toHaveCSS("background-color", "rgb(163, 36, 36)");
  await expect(confirm).toHaveCSS("color", "rgb(255, 255, 255)");
  await confirm.click();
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
  await otherOrder.getByRole("link", { name: /Track order|View receipt/ }).click();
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
  await expect(page.getByRole("heading", { name: "Connect an assistant" })).toBeVisible();
  await page.getByText("Server address and setup details").click();
  await expect(page.getByLabel("MCP endpoint URL")).toHaveValue(new URL("/mcp", page.url()).href);
  const createGrant = page.getByRole("button", { name: "Create MCP grant" });
  await expect(createGrant).toHaveCSS("background-color", "rgb(7, 91, 78)");
  await expect(createGrant).toHaveCSS("color", "rgb(255, 255, 255)");
  await createGrant.click();
  const tokenRegion = page.getByRole("region", { name: "New MCP access token" });
  await expect(tokenRegion).toBeVisible();
  await expect(tokenRegion.getByTestId("mcp-onetime-token")).toHaveValue(
    "INERT-FIXTURE-NOT-A-GRANT",
  );
  const field = tokenRegion.getByLabel("One-time MCP bearer token");
  await expect(field).toHaveAttribute("type", "password");
  await expect(tokenRegion.getByRole("heading")).toBeFocused();
  await expect(page.getByRole("button", { name: "Open cart" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Cart summary" })).toHaveCount(0);
  await expect(tokenRegion.getByRole("button", { name: "Copy token" })).toBeInViewport({
    ratio: 1,
  });
  await tokenRegion.getByRole("button", { name: "Show token" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await tokenRegion.getByRole("button", { name: "Hide token" }).click();
  await expect(field).toHaveAttribute("type", "password");
  const hasSecretInStorage = await page.evaluate(() => {
    const values = [localStorage, sessionStorage].flatMap((storage) =>
      Object.keys(storage).map((key) => storage.getItem(key) ?? ""),
    );
    return values.some((value) => value.includes("INERT-FIXTURE-NOT-A-GRANT"));
  });
  expect(hasSecretInStorage).toBe(false);
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          if (value !== "INERT-FIXTURE-NOT-A-GRANT") throw new Error("Unexpected copy value");
        },
      },
    }),
  );
  const copyToken = tokenRegion.getByRole("button", { name: "Copy token" });
  const dimensions = await copyToken.boundingBox();
  await copyToken.focus();
  await copyToken.press("Enter");
  await expect(tokenRegion.getByRole("button", { name: "Copied token" })).toBeVisible();
  const copied = tokenRegion.getByRole("button", { name: "Copied token" });
  await expect(copied.locator("svg")).toBeVisible();
  expect(await copied.boundingBox()).toMatchObject({
    width: dimensions?.width,
    height: dimensions?.height,
  });
  await expect(copyToken).toBeVisible();
  await expect(tokenRegion.getByRole("status")).toBeEmpty();
  const dismissToken = tokenRegion.getByRole("button", { name: "Dismiss token" });
  await dismissToken.focus();
  await dismissToken.press("Enter");
  await expect(tokenRegion).toHaveCount(0);

  const revoke = page.getByRole("button", { name: "Revoke" });
  await revoke.focus();
  await revoke.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Revoke access?" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(revoke).toBeFocused();
  await revoke.press("Enter");
  await expect(dialog).toBeVisible();
  const confirmRevoke = dialog.getByRole("button", { name: "Confirm revoke" });
  await expect(confirmRevoke).toHaveCSS("background-color", "rgb(163, 36, 36)");
  await expect(confirmRevoke).toHaveCSS("color", "rgb(255, 255, 255)");
  await confirmRevoke.focus();
  await confirmRevoke.press("Enter");
  await expect(page.getByText("No active grants.")).toBeVisible();
  await expect(page.getByRole("status")).toContainText("Revoked MCP grant");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.goto("/orders?devScenario=r5-orders");
  await page.goto("/settings/mcp?devScenario=r5-mcp");
  await expect(page.getByRole("region", { name: "New MCP access token" })).toHaveCount(0);
});

test("R5 expired grants are labeled and issuance failures are not retried", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/settings/mcp?devScenario=r5-mcp-expired-error");
  await expect(page.getByRole("heading", { name: "Connect an assistant" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Cart summary panel" })).toHaveCount(0);
  await expect(page.getByText("Expired", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  await expect(page.getByRole("alert")).toContainText("A grant may have been created.");
  const createButton = page.getByRole("button", { name: "Reload grants before creating" });
  await expect(createButton).toBeDisabled();
  await expect(page.getByRole("region", { name: "New MCP access token" })).toHaveCount(0);
  await page.getByRole("button", { name: "Reload grants", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create MCP grant" })).toBeEnabled();
});

test("R5 late grant response after logout never displays the old account token", async ({
  page,
}) => {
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

test("R6 MCP copy fallback selects the value and never reports a failed write as copied", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
  });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/settings/mcp?devScenario=r5-mcp");

  await page.getByText("Server address and setup details").click();
  const endpointInput = page.getByRole("textbox", { name: "MCP endpoint URL" });
  await page.getByRole("button", { name: "Copy endpoint" }).click();
  await expect(page.getByRole("status")).toContainText("Clipboard access is unavailable");
  await expect(endpointInput).toBeFocused();
  await expect(page.getByRole("button", { name: "Copy endpoint" })).toBeVisible();

  await page.getByRole("button", { name: "Create MCP grant" }).click();
  const tokenRegion = page.getByRole("region", { name: "New MCP access token" });
  const tokenInput = page.getByLabel("One-time MCP bearer token");
  await expect(tokenInput).toHaveValue("INERT-FIXTURE-NOT-A-GRANT");
  await page.getByRole("button", { name: "Copy token" }).click();
  await expect(page.getByRole("status")).toContainText("press Ctrl+C or Command+C");
  await expect(tokenInput).toBeFocused();
  await expect(tokenInput).toHaveAttribute("type", "text");
  expect(
    await tokenInput.evaluate(
      (el: HTMLInputElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  ).toBe(true);
  await expect(tokenRegion.getByRole("button", { name: "Copy token" })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("clipboard denied")) },
    });
  });
  await page.getByRole("button", { name: "Copy token" }).click();
  await expect(page.getByRole("status")).toContainText("Clipboard access is unavailable");
  await expect(tokenInput).toBeFocused();
  await expect(tokenInput).toHaveAttribute("type", "text");
  expect(
    await tokenInput.evaluate(
      (el: HTMLInputElement) => el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  ).toBe(true);
  await expect(tokenRegion.getByRole("button", { name: "Copy token" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("R6 MCP token disappears at grant expiry", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-21T10:00:00.000Z") });
  await page.goto("/settings/mcp?devScenario=r5-mcp");
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  const tokenRegion = page.getByRole("region", { name: "New MCP access token" });
  await expect(tokenRegion).toBeVisible();

  await page.clock.fastForward(8 * 24 * 60 * 60 * 1000);
  await expect(tokenRegion).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("grant has expired");
});

test("R6 duplicate grant issuance and revocation gestures produce one request each", async ({
  page,
}) => {
  await authenticateMcpRaceTransport(page);

  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Create MCP grant"),
    );
    button?.click();
    button?.click();
  });
  const issueCalls = await page.evaluate(
    () => window.__twiggyRace?.pending().filter((call) => call.op === "issueGrant").length ?? 0,
  );
  expect(issueCalls).toBe(1);
  const issueCall = await waitForRaceCall(page, "issueGrant");
  const grantId = "00000000-0000-4000-8000-000000000099";
  const grant = {
    id: grantId,
    expiresAt: "2026-12-28T10:00:00.000Z",
  };
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      ...{
        id: "00000000-0000-4000-8000-000000000099",
        expiresAt: "2026-12-28T10:00:00.000Z",
      },
      token: "INERT-R6-DUPLICATE-TEST-ONLY",
    });
  }, issueCall);
  const refreshAfterIssue = await waitForRaceCall(page, "grants");
  await page.evaluate(
    ({ callId, tokens }) => window.__twiggyRace?.resolveCall(callId, { tokens }),
    { callId: refreshAfterIssue, tokens: [grant] },
  );

  const revoke = page.getByRole("button", { name: "Revoke" });
  await revoke.click();
  const dialog = page.getByRole("dialog", { name: "Revoke access?" });
  const confirmRevoke = dialog.getByRole("button", { name: "Confirm revoke" });
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Confirm revoke"),
    );
    button?.click();
    button?.click();
  });
  const revokeCalls = await page.evaluate(
    () => window.__twiggyRace?.pending().filter((call) => call.op === "revokeGrant").length ?? 0,
  );
  expect(revokeCalls).toBe(1);
  const revokeCall = await waitForRaceCall(page, "revokeGrant");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, undefined);
  }, revokeCall);
  const refreshAfterRevoke = await waitForRaceCall(page, "grants");
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, { tokens: [] });
  }, refreshAfterRevoke);
  await expect(page.getByText("No active grants.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(confirmRevoke).toHaveCount(0);
});

test("R6 a newly issued token supersedes the prior one and dismissal clears both", async ({
  page,
}) => {
  await authenticateMcpRaceTransport(page);
  const create = page.getByRole("button", { name: "Create MCP grant" });

  await create.click();
  const firstIssue = await waitForRaceCall(page, "issueGrant");
  const firstGrant = {
    id: "00000000-0000-4000-8000-000000000101",
    expiresAt: "2026-12-28T10:00:00.000Z",
  };
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      ...{
        id: "00000000-0000-4000-8000-000000000101",
        expiresAt: "2026-12-28T10:00:00.000Z",
      },
      token: "INERT-R6-FIRST-TOKEN",
    });
  }, firstIssue);
  const firstRefresh = await waitForRaceCall(page, "grants");
  await page.evaluate(
    ({ callId, tokens }) => window.__twiggyRace?.resolveCall(callId, { tokens }),
    { callId: firstRefresh, tokens: [firstGrant] },
  );
  const tokenInput = page.getByLabel("One-time MCP bearer token");
  await expect(tokenInput).toHaveValue("INERT-R6-FIRST-TOKEN");

  await create.click();
  await expect(page.getByRole("button", { name: "Keep token" })).toBeFocused();
  await page.getByRole("button", { name: "Create another grant" }).click();
  const secondIssue = await waitForRaceCall(page, "issueGrant");
  const secondGrant = {
    id: "00000000-0000-4000-8000-000000000102",
    expiresAt: "2026-12-28T10:00:00.000Z",
  };
  await page.evaluate((callId) => {
    window.__twiggyRace?.resolveCall(callId, {
      ...{
        id: "00000000-0000-4000-8000-000000000102",
        expiresAt: "2026-12-28T10:00:00.000Z",
      },
      token: "INERT-R6-SECOND-TOKEN",
    });
  }, secondIssue);
  const secondRefresh = await waitForRaceCall(page, "grants");
  await page.evaluate(
    ({ callId, tokens }) => window.__twiggyRace?.resolveCall(callId, { tokens }),
    { callId: secondRefresh, tokens: [firstGrant, secondGrant] },
  );
  await expect(tokenInput).toHaveValue("INERT-R6-SECOND-TOKEN");

  await page.getByRole("button", { name: "Dismiss token" }).click();
  await expect(page.getByRole("region", { name: "New MCP access token" })).toHaveCount(0);
});

test("a delayed clipboard response cannot reveal a dismissed token or announce success", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: () =>
          new Promise<void>((resolve) => {
            window.addEventListener("finish-copy", () => resolve(), { once: true });
          }),
      },
    });
  });
  await page.goto("/settings/mcp?devScenario=r5-mcp");
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  await page.getByRole("button", { name: "Copy token" }).click();
  await page.getByRole("button", { name: "Dismiss token" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-copy")));
  await expect(page.getByRole("status")).toContainText("Token hidden");
  await expect(page.getByTestId("mcp-onetime-token")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create MCP grant" })).toBeFocused();
});
