import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Response } from "@playwright/test";
import { createPool } from "../../apps/server/src/db/pool.ts";
import { chat } from "../../apps/server/src/http/contracts.ts";
import { testTargets } from "../../ops/db/targets.ts";
import { connect, modern } from "../mcp/client.ts";
import { tool } from "../mcp/journey.ts";

const password = "fixture-password-only";
const id = () => `active-${randomUUID()}@example.test`;
async function login(page: Page, email: string, path = "/chat") {
  await page.goto(path);
  await expect(page.getByRole("heading", { name: "Sign in to Twiggy Genie" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Password").press("Enter");
}

async function setup(page: Page, label = "Home delivery") {
  await expect(
    page.getByRole("heading", { name: "Complete your delivery & dietary profile" }),
  ).toBeVisible();
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 12.9680135, longitude: 77.587095 });
  await page.route("https://photon.komoot.io/reverse?*", (route) => route.fulfill({ status: 503 }));
  await page.getByLabel("Delivery address", { exact: true }).fill(label);
  await page.getByLabel("Supported city").selectOption("Bengaluru");
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByText("Delivery location selected.")).toBeVisible();
  await page.getByRole("button", { name: "Save delivery address" }).click();
  await expect(page.getByText("Delivery address confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Save profile & continue" }).click();
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeVisible();
}

async function send(page: Page, text: string) {
  const composer = page.getByLabel("Ask Twiggy Genie");
  await composer.fill(text);
  await composer.press("Enter");
}

async function order(page: Page, quantity: number) {
  await send(page, `Order ${quantity} Mysore Masala Dosa from Chaat Hub 1`);
  return page.getByRole("region", { name: "Checkout order review" });
}

async function readTrace(response: Response) {
  return (await response.text())
    .split("\n")
    .flatMap((line) =>
      line.startsWith("data: ") ? [chat.Frame.parse(JSON.parse(line.slice(6)))] : [],
    );
}

test("production browser uses real HTTP and MCP for multi-turn high-value checkout and terminal tracking", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const consoleFaults: string[] = [];
  const prohibited: string[] = [];
  const chatResponses: Response[] = [];
  page.on("console", (entry) => {
    if (
      entry.type() === "error" &&
      !(entry.location().url.endsWith("/api/profile") && entry.text().includes("404"))
    )
      consoleFaults.push(entry.text());
  });
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      path === "/mcp" ||
      path === "/api/eval/token" ||
      (request.method() !== "GET" &&
        /^\/api\/(?:orders|confirmations|cart\/items)(?:\/|$)/.test(path))
    )
      prohibited.push(path);
  });
  page.on("response", (response) => {
    if (new URL(response.url()).pathname === "/api/chat/turns") chatResponses.push(response);
  });
  await login(page, id(), "/chat?devScenario=r4-m06-high-value");
  await setup(page);
  await send(page, "Something nice");
  await expect(page.getByText("Which dish or cuisine would you like?")).toBeVisible();
  await send(page, "Find vegetarian food");
  await expect(page.getByRole("button", { name: "Add to cart" }).first()).toBeVisible();
  await order(page, 5);
  await expect(page.getByRole("button", { name: /Confirm & place order/ })).toBeVisible();
  await send(page, "Make it six");
  await page.getByRole("button", { name: "Continue to final confirmation" }).click();
  await expect(
    page.getByRole("region", { name: "High-value order second confirmation" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm high-value order (₹2,058)" }).click();
  const receipt = page.getByRole("region", { name: "Order placement confirmation" });
  await expect(receipt).toBeVisible();
  await expect(receipt.getByText("₹2,058").first()).toBeVisible();

  const trackRequests: string[] = [];
  let interrupted = false;
  await page.route("**/api/orders/*/events", async (route) => {
    trackRequests.push(route.request().headers()["last-event-id"] ?? "");
    if (!interrupted) {
      interrupted = true;
      await route.abort();
      return;
    }
    await route.continue();
  });
  await receipt.getByRole("button", { name: /Track/ }).click();
  const timeline = page.getByRole("region", { name: "Live order tracking" });
  await expect(timeline.getByText("Completed", { exact: true })).toBeVisible({ timeout: 72000 });
  expect(trackRequests.length).toBeGreaterThan(1);
  expect(trackRequests.every((cursor) => /^[1-5]$/.test(cursor))).toBe(true);
  const orderId = new URL(page.url()).pathname.split("/").at(-1);
  const frames = (await Promise.all(chatResponses.map(readTrace))).flat();
  const confirmations = frames
    .filter((frame) => frame.type === "preview")
    .map((frame) => frame.payload.prompt.kind);
  expect(confirmations.filter((value) => value === "extra")).toHaveLength(1);
  const calls = frames.flatMap((frame) =>
    frame.type === "tool_started"
      ? [{ id: frame.payload.callId, turn_id: frame.turnId, tool: frame.payload.tool }]
      : [],
  );
  expect(calls.filter((call) => call.tool === "place_order")).toHaveLength(1);
  expect(calls.some((call) => call.tool === "update_cart_item")).toBe(true);
  const evidence = createPool(testTargets().runtime);
  try {
    const ingress = await evidence.query(
      "SELECT id,turn_id,tool FROM twiggy.calls WHERE id=ANY($1::uuid[])",
      [calls.map((call) => call.id)],
    );
    expect(ingress.rows).toHaveLength(calls.length);
    expect(ingress.rows).toEqual(expect.arrayContaining(calls));
    const placed = await evidence.query(
      `SELECT o.total_paise,o.status, (SELECT array_agg(a.stage ORDER BY a.recorded_at)
       FROM twiggy.genie_approvals a WHERE a.user_id=o.user_id AND a.confirmation_id=o.confirmation_id) AS stages
       FROM twiggy.orders o WHERE o.id=$1`,
      [orderId],
    );
    expect(placed.rows).toEqual([
      { total_paise: 205800, status: "DELIVERED", stages: ["first", "extra"] },
    ]);
  } finally {
    await evidence.end();
  }
  await page.getByRole("button", { name: "Back to orders" }).click();
  await expect(page.getByText("Chaat Hub 1").first()).toBeVisible();
  expect(prohibited).toEqual([]);
  // A deliberately interrupted SSE request may report a network fault.
  expect(consoleFaults.filter((message) => !message.includes("net::ERR_FAILED"))).toEqual([]);
});

test("lost placement response recovers by receipt, then cancellation and account change preserve isolation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const account = id();
  await login(page, account);
  await setup(page);
  await order(page, 1);
  await page.getByRole("button", { name: "Confirm & place order (₹343)" }).waitFor();
  const seen: (string | undefined)[] = [];
  let committed = false;
  await page.route("**/api/chat/turns", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action?.kind !== "first") {
      await route.continue();
      return;
    }
    seen.push(input.requestId);
    const actual = await route.fetch({ maxRetries: 0 });
    const payload = await actual.text();
    committed = payload.includes('"type":"order"');
    await route.abort();
  });
  let lookedUp = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/chat/requests/")) lookedUp++;
  });
  await page.getByRole("button", { name: "Confirm & place order (₹343)" }).click();
  await expect(page.getByText("Conversation recovered")).toBeVisible();
  expect(committed).toBe(true);
  expect(seen).toHaveLength(1);
  expect(lookedUp).toBeGreaterThan(0);
  const recovered = page.getByRole("region", { name: "Order placement confirmation" });
  await expect(recovered).toBeVisible();
  await recovered.getByRole("button", { name: /Track/ }).click();
  const orderPath = new URL(page.url()).pathname;
  await page.getByRole("button", { name: /Cancel order/ }).click();
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  await expect(
    page.getByRole("region", { name: "Live order tracking" }).getByText("Completed"),
  ).toBeVisible();
  await expect(page.getByText(/Placed .*Status: Cancelled/i)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Twiggy Genie" })).toBeVisible();
  await login(page, id());
  await setup(page, "Other account address");
  await page.evaluate((path) => {
    history.pushState(null, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, orderPath);
  await expect(page.getByText(/not found|unavailable/i).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test("refreshes verified browser Auth and manages one-time MCP grants without browser MCP requests", async ({
  page,
  baseURL,
}) => {
  let refreshed = 0;
  let browserMcp = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token")
      refreshed++;
    if (url.pathname === "/mcp") browserMcp++;
  });
  await login(page, `refresh-${randomUUID()}@example.test`);
  await setup(page);
  expect(refreshed).toBeGreaterThan(0);
  await page.getByRole("link", { name: "MCP Access" }).click();
  await page.getByRole("button", { name: "Create MCP grant" }).click();
  const region = page.getByRole("region", { name: "New MCP access token" });
  await expect(region).toBeVisible();
  const token = await region.getByTestId("mcp-onetime-token").inputValue();
  expect(/^twig_ext_[A-Za-z0-9_-]{43}$/.test(token)).toBe(true);
  const snapshot = await page.evaluate(() => ({
    storageKeys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)],
    cookies: document.cookie.length,
    location: location.href.includes("twig_ext_"),
  }));
  expect(snapshot).toEqual({ storageKeys: [], cookies: 0, location: false });
  if (!baseURL) throw new Error("Missing test origin");
  const assistant = await connect(baseURL, token, modern);
  try {
    expect(await tool(assistant, "view_cart", {})).toMatchObject({
      ok: true,
      data: { total_paise: 0 },
    });
  } finally {
    await assistant.close();
  }
  await region.getByRole("button", { name: "Dismiss token" }).press("Enter");
  await expect(region).toHaveCount(0);
  await page.getByRole("button", { name: "Revoke", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Confirm revoke" }).press("Enter");
  await expect(page.getByText("No MCP grants have been created yet.")).toBeVisible();
  await expect(connect(baseURL, token, modern)).rejects.toThrow();
  expect(browserMcp).toBe(0);
});

test("signup with pending confirmation stays outside protected commerce routes", async ({
  page,
}) => {
  const email = `new-${randomUUID()}@example.test`;
  const commerce: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/")) commerce.push(request.url());
  });
  await page.goto("/signup");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.evaluate(() => {
    history.pushState(null, "", "/orders");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });

  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  expect(commerce).toEqual([]);
});

test("second-tab profile changes and expired reviews require fresh approval", async ({
  page,
  browser,
}) => {
  const email = id();
  await login(page, email);
  await setup(page);
  await order(page, 1);
  const approve = page.getByRole("button", { name: "Confirm & place order (₹343)" });
  await expect(approve).toBeEnabled();

  const otherContext = await browser.newContext();
  try {
    const other = await otherContext.newPage();
    await login(other, email, "/profile");
    await expect(
      other.getByRole("heading", { name: "Profile & delivery preferences" }),
    ).toBeVisible();
    await other.getByLabel("Optional per-order budget cap (₹ INR)").fill("3000");
    await other.getByRole("button", { name: "Save profile changes" }).click();
    await expect(other.getByText("Profile saved.")).toBeVisible();
  } finally {
    await otherContext.close();
  }

  const refused = page.waitForResponse(
    (response) => response.url().endsWith("/api/chat/turns") && response.status() === 409,
  );
  await approve.click();
  expect((await (await refused).json()).error.code).toBe("VERSION_CONFLICT");
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  const previewResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/chat/turns") &&
      response.request().postDataJSON().action?.kind === "review",
  );
  await page.getByRole("button", { name: "Review order" }).click();
  const fresh = (await readTrace(await previewResponse)).find((frame) => frame.type === "preview");
  if (!fresh) throw new Error("Missing fresh review");
  const confirmation = fresh.payload.prompt.preview.confirmationId;
  await expect(approve).toBeEnabled();
  const db = createPool(testTargets().migration, "migration");
  try {
    const expired = await db.query(
      `UPDATE twiggy.confirmations SET created_at=clock_timestamp()-interval '6 minutes',
        expires_at=clock_timestamp()-interval '1 minute' WHERE id=$1 AND consumed_at IS NULL`,
      [confirmation],
    );
    expect(expired.rowCount).toBe(1);
    const response = page.waitForResponse(
      (result) => result.url().endsWith("/api/chat/turns") && result.status() === 409,
    );
    await approve.click();
    expect((await (await response).json()).error.code).toBe("VERSION_CONFLICT");
    await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
    const records = await db.query(
      `SELECT c.approved_at,c.consumed_at,
          (SELECT count(*)::int FROM twiggy.orders WHERE user_id=c.user_id) AS orders,
          (SELECT count(*)::int FROM twiggy.genie_approvals WHERE user_id=c.user_id) AS approvals
        FROM twiggy.confirmations c WHERE c.id=$1`,
      [confirmation],
    );
    expect(records.rows).toEqual([
      { approved_at: null, consumed_at: null, orders: 0, approvals: 0 },
    ]);
  } finally {
    await db.end();
  }
});
