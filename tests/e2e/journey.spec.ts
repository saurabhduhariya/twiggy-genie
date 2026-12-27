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
  await expect(
    page.getByRole("heading", {
      name: path === "/profile" ? "Sign in to your profile" : "Sign in to Twiggy Genie",
    }),
  ).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByLabel("Password").press("Enter");
}

async function setup(page: Page, label = "Home delivery") {
  await expect(page.getByRole("heading", { name: "Where should we deliver?" })).toBeVisible();
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 12.9680135, longitude: 77.587095 });
  await page.route("https://photon.komoot.io/reverse?*", (route) =>
    route.fulfill({ json: { features: [] } }),
  );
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

test("browsing loads the saved cart and labels dishes from another restaurant", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const email = id();
  await login(page, email);
  await setup(page);
  const review = await order(page, 1);
  await expect(review).toBeVisible();
  await login(page, email);

  const cart = page.getByRole("region", { name: "Cart summary panel" });
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await expect(cart.getByRole("button", { name: "Review order" })).toBeDisabled();
  await expect(cart.getByText("0 items", { exact: true })).toHaveCount(0);
  await expect(cart.getByText("Server total", { exact: true })).toHaveCount(0);
  await send(page, "Find vegetarian food");
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();

  const recommendations = page.getByRole("region", { name: "Food recommendations" });
  const standalone = recommendations
    .getByRole("article")
    .filter({ hasText: "For a separate order" });
  await expect(standalone.first()).toBeVisible();
  await expect(standalone.getByRole("button", { name: "Add to cart" })).toHaveCount(0);

  const browsingPath = new URL(page.url()).pathname;
  await login(page, email, browsingPath);
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await expect(standalone.first()).toBeVisible();

  await send(page, "Find vegetarian food from Chaat Hub 1");
  await recommendations.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(review).toBeVisible();
  await expect(cart).toHaveCount(0);
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(cart.getByText("2 items", { exact: true })).toBeVisible();
  await expect(cart.getByRole("list", { name: "Cart items" }).getByRole("listitem")).toHaveCount(2);
});

test("Clear cart resets a multi-dish cart before ordering from another restaurant", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, id());
  await setup(page);
  const review = await order(page, 1);
  await expect(review).toBeVisible();
  await send(page, "Add 1 Idli Sambar from Chaat Hub 1 under ₹1000");
  const recommendations = page.getByRole("region", { name: "Food recommendations" });
  const selected = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/chat/turns") &&
      response.request().postDataJSON().action?.kind === "select",
  );
  await recommendations
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Idli Sambar (Combo)" }) })
    .getByRole("button", { name: "Add to cart" })
    .click();
  await expect(review.getByText(/Idli Sambar/)).toBeVisible();

  const cart = page.getByRole("region", { name: "Cart summary panel" });
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await expect(cart.getByText(/1× Idli Sambar/)).toBeVisible();
  await expect(cart.getByText(/This order has a saved limit/)).toBeVisible();
  const resets: unknown[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/cart/reset") resets.push(request.postDataJSON());
  });

  await cart.getByRole("button", { name: "Clear cart", exact: true }).press("Enter");
  await expect(cart.getByText(/Clear all items/)).toBeVisible();
  await cart.getByRole("button", { name: "Keep cart" }).click();
  await expect(review).toBeVisible();
  await expect(cart.getByText("2 items", { exact: true })).toBeVisible();
  expect(resets).toHaveLength(0);

  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole("button", { name: "Open cart" }).click();
  const drawer = page.getByRole("dialog", { name: "Order cart" });
  const versionLabel = (await readTrace(await selected)).find((frame) => frame.type === "preview")
    ?.payload.prompt.preview.cart.version;
  await drawer.getByRole("button", { name: "Clear cart", exact: true }).click();
  await drawer.getByRole("button", { name: "Clear cart and start over" }).click();
  await expect(drawer.getByText("Your cart is empty")).toBeVisible();
  await expect(drawer.getByText("No budget cap")).toBeVisible();
  await expect(drawer.getByRole("status").filter({ hasText: "Cart cleared" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Clear cart", exact: true })).toHaveCount(0);
  expect(resets).toEqual([{ expectedVersion: versionLabel }]);
  await page.keyboard.press("Escape");
  await expect(review).toHaveCount(0);

  await send(page, "Find Chole Bhature from Dosa Co 25");
  const choleBhature = recommendations
    .getByRole("region", { name: /Dosa Co 25/ })
    .getByRole("article")
    .filter({
      has: page.getByRole("heading", { name: /Chole Bhature/ }),
    });
  await choleBhature.first().getByRole("button", { name: "Add to cart" }).click();
  await expect(review.getByText(/Chole Bhature/)).toBeVisible();
  await expect(review.getByText(/Mysore Masala Dosa|Idli Sambar/)).toHaveCount(0);
});

test("New chat starts a fresh conversation in the same signed-in tab", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, id());
  await setup(page);
  const review = await order(page, 1);
  await expect(review).toBeVisible();
  const originalPath = new URL(page.url()).pathname;
  expect(originalPath).toMatch(/^\/chat\/[\w-]+$/);

  const composer = page.getByRole("textbox", { name: "Ask Twiggy Genie" });
  const messageComposer = page.getByRole("region", { name: "Message composer" });
  const newChat = messageComposer.getByRole("button", { name: "New chat", exact: true });
  const sendMessage = messageComposer.getByRole("button", { name: "Send message", exact: true });
  const transcript = page.getByRole("region", { name: "Conversation transcript" });
  const cart = page.getByRole("region", { name: "Cart summary panel" });
  const navigations: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest()) navigations.push(new URL(request.url()).pathname);
  });
  const expectComposerButtonOrder = async () => {
    const newChatBox = await newChat.boundingBox();
    const sendBox = await sendMessage.boundingBox();
    expect(newChatBox?.y).toBe(sendBox?.y);
    expect((newChatBox?.x ?? 0) + (newChatBox?.width ?? 0)).toBeLessThan(sendBox?.x ?? 0);
  };

  await expectComposerButtonOrder();
  await composer.fill("An unsent draft");
  await newChat.click();
  await expect(page).toHaveURL(/\/chat$/);
  await expect(composer).toHaveValue("");
  await expect(composer).toBeFocused();
  await expect(transcript).toHaveCount(0);
  await expect(review).toHaveCount(0);
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${originalPath}$`));
  await expect(transcript.getByText("Order 1 Mysore Masala Dosa from Chaat Hub 1")).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await expectComposerButtonOrder();
  await newChat.focus();
  await newChat.press("Enter");
  await expect(composer).toBeFocused();
  const firstTurn = page.waitForRequest(
    (request) => new URL(request.url()).pathname === "/api/chat/turns",
  );
  await send(page, "Find vegetarian food");
  expect(Object.keys((await firstTurn).postDataJSON()).sort()).toEqual(["requestId", "text"]);
  await expect(page).toHaveURL(/\/chat\/[\w-]+$/);
  expect(new URL(page.url()).pathname).not.toBe(originalPath);
  await expect(transcript.getByText("Find vegetarian food", { exact: true })).toBeVisible();
  await expect(transcript.getByText("Order 1 Mysore Masala Dosa from Chaat Hub 1")).toHaveCount(0);
  expect(navigations).toEqual([]);
  expect(page.context().pages()).toEqual([page]);
});

test("cart quantity stays in the cart and a saved order cap survives profile changes until reset", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const email = id();
  await login(page, email);
  await setup(page);
  const cart = page.getByRole("region", { name: "Cart summary panel" });
  const transcript = page.getByRole("region", { name: "Conversation transcript" });
  const review = page.getByRole("region", { name: "Checkout order review" });
  const profileLink = page.getByRole("link", { name: "Profile" });
  const budget = page.getByLabel("Optional per-order budget cap (₹ INR)");
  const saveProfile = page.getByRole("button", { name: "Save profile changes" });
  const increase = cart.getByRole("button", { name: /Increase quantity of Mysore Masala Dosa/ });
  const twoDosas = cart.getByText(/2× Mysore Masala Dosa/);

  await profileLink.click();
  await budget.fill("1000");
  await saveProfile.click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.goBack();
  await send(page, "Order 1 Mysore Masala Dosa from Chaat Hub 1 under ₹500");
  await expect(review).toBeVisible();
  await expect(review.getByText("₹499.99", { exact: true }).first()).toBeVisible();
  await profileLink.click();
  await page.getByRole("button", { name: "Remove budget cap" }).click();
  await saveProfile.click();
  await expect(page.getByText("Profile saved.")).toBeVisible();
  await page.goBack();
  await expect(cart.getByText("Cap ₹499.99", { exact: true })).toBeVisible();
  await increase.click();
  await expect(cart.getByRole("alert")).toContainText(
    "That quantity exceeds the ₹499.99 cart cap.",
  );
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await expect(transcript.getByText(/Increase Mysore|BUDGET_EXCEEDED/)).toHaveCount(0);

  await profileLink.click();
  const startNew = page.getByRole("button", { name: "Start a new cart" });
  await startNew.click();
  await page.getByRole("button", { name: "Keep cart" }).click();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await page.keyboard.press("Escape");
  await startNew.click();
  await page.getByRole("button", { name: "Clear cart and start over" }).click();
  await expect(page.getByText(/Cart cleared/)).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(cart.getByText("Your cart is empty")).toBeVisible();
  await expect(cart.getByText("No budget cap")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.goBack();
  await order(page, 1);
  await expect(review).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await increase.click();
  await expect(twoDosas).toBeVisible();
  await expect(increase).toBeEnabled();
  await expect(review).toHaveCount(0);
  await expect(transcript.getByText(/Increase Mysore/)).toHaveCount(0);

  await page.keyboard.press("Escape");
  const currentConversation = new URL(page.url()).pathname;
  await login(page, email, currentConversation);
  await expect(twoDosas).toBeVisible();
  await expect(transcript.getByText(/Set quantity of|Increase Mysore|BUDGET_EXCEEDED/)).toHaveCount(
    0,
  );

  await cart.getByRole("button", { name: /Decrease quantity of Mysore Masala Dosa/ }).click();
  await expect(cart.getByText(/1× Mysore Masala Dosa/)).toBeVisible();
  await send(page, "Make it two");
  await expect(transcript.getByText("Make it two", { exact: true })).toBeVisible();
  await expect(review.getByText(/2× Mysore Masala Dosa/)).toBeVisible();
  await expect(review).toBeVisible();
});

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
  await expect(
    page
      .getByRole("region", { name: "Conversation transcript" })
      .getByText("Which dish or cuisine would you like?"),
  ).toBeVisible();
  await send(page, "Find vegetarian food");
  await expect(page.getByRole("button", { name: "Add to cart" }).first()).toBeVisible();
  await order(page, 5);
  await expect(page.getByRole("button", { name: /Confirm & place order/ })).toBeVisible();
  await send(page, "Make it six");
  const heading = page.locator("#checkout-heading");
  await expect(heading).toHaveText("Review your order");
  const reviewNearTop = () =>
    heading.evaluate((element) => {
      const top = element.getBoundingClientRect().top;
      return (
        top >= (document.querySelector("header")?.getBoundingClientRect().bottom ?? 0) &&
        top < window.innerHeight / 2
      );
    });
  await expect.poll(reviewNearTop).toBe(true);
  await page.getByRole("button", { name: "Continue to final confirmation" }).click();
  await expect(
    page.getByRole("region", { name: "High-value order second confirmation" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Order placement confirmation" })).toHaveCount(0);
  await expect(heading).toBeFocused();
  await expect.poll(reviewNearTop).toBe(true);
  await page.getByRole("button", { name: "Confirm high-value order · ₹2,058" }).click();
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
  await expect(timeline.getByText("Delivery receipt", { exact: true })).toBeVisible({
    timeout: 72000,
  });
  await expect(timeline.getByText(/6 items/)).toBeVisible();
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
  await page.getByRole("button", { name: "Confirm & place order · ₹343" }).waitFor();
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
  await page.getByRole("button", { name: "Confirm & place order · ₹343" }).click();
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
    page.getByRole("region", { name: "Live order tracking" }).getByText("Cancellation receipt"),
  ).toBeVisible();
  await expect(page.getByText("Order cancelled")).toBeVisible();

  await page.getByRole("button", { name: "Open navigation menu" }).click();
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
    const before = await tool(assistant, "view_cart");
    if (!before.ok) throw new Error("Cart read failed");
    expect(before.data.total_paise).toBe(0);
    const added = await tool(assistant, "add_to_cart", {
      dish_id: "D0001",
      expected_version: before.data.version,
    });
    if (!added.ok) throw new Error("External add failed");
    await region.getByRole("button", { name: "Dismiss token" }).press("Enter");
    await expect(region).toHaveCount(0);
    await page.getByRole("button", { name: "Go to Genie" }).click();
    await page.getByRole("button", { name: "Open cart" }).click();
    const drawer = page.getByRole("dialog", { name: "Order cart" });
    await drawer.getByRole("button", { name: "Refresh cart" }).click();
    await expect(drawer.getByText("Cart updated · 1 item · ₹343")).toBeVisible();
    await expect(drawer.getByRole("button", { name: "Review order" })).toBeDisabled();
    await drawer.getByRole("button", { name: "Continue in Genie" }).click();
    await expect(page.getByLabel("Ask Twiggy Genie")).toBeFocused();
    await send(page, "Find vegetarian food from Chaat Hub 1");
    const cart = page.getByRole("region", { name: "Cart summary panel" });
    await cart.getByRole("button", { name: /Increase quantity of Mysore Masala Dosa/ }).click();
    await expect(cart.getByText("2× Mysore Masala Dosa")).toBeVisible();
    expect(await tool(assistant, "view_cart")).toMatchObject({
      ok: true,
      data: { total_paise: 68600, items: [{ dish: { id: "D0001" }, quantity: 2 }] },
    });
    const stale = await tool(assistant, "update_cart_item", {
      dish_id: "D0001",
      quantity: 3,
      expected_version: added.data.version,
    });
    expect(stale.ok).toBe(false);
    await page.getByRole("link", { name: "MCP Access" }).click();
  } finally {
    await assistant.close();
  }
  await page.getByRole("button", { name: "Revoke access", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Confirm revoke" }).press("Enter");
  await expect(page.getByText("No active grants.")).toBeVisible();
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
  const approve = page.getByRole("button", { name: "Confirm & place order · ₹343" });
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

test("changing destination reviews unsaved preferences, saves both and retires the old checkout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, id());
  await setup(page);
  const review = await order(page, 1);
  await expect(review).toBeVisible();
  await page.getByRole("link", { name: "Profile" }).click();
  await page.getByRole("button", { name: "Load saved addresses" }).click();
  await expect(page.getByRole("button", { name: "Refresh addresses" })).toBeVisible();
  await page.getByRole("button", { name: "Add address" }).click();
  await page.getByLabel("Delivery address", { exact: true }).fill("Office entrance");
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByText("Delivery location selected.")).toBeVisible();
  await page.getByRole("button", { name: "Save new address" }).click();
  const office = page.getByRole("listitem").filter({ hasText: "Office entrance" });
  const useAddress = office.getByRole("button", { name: "Use this address" });
  await expect(useAddress).toBeEnabled();
  const budget = page.getByLabel("Optional per-order budget cap (₹ INR)");
  await budget.fill("750");
  await useAddress.click();
  const dialog = page.getByRole("dialog", { name: "Change delivery address?" });
  await expect(dialog).toContainText("Office entrance");
  await expect(dialog).toContainText("750");
  await dialog.getByRole("button", { name: "Go back" }).click();
  await expect(office.getByText("Active")).toHaveCount(0);
  await expect(budget).toHaveValue("750");
  await useAddress.click();
  await dialog.getByRole("button", { name: "Save address and preferences" }).click();
  await expect(office.getByText("Active")).toBeVisible();
  await expect(office.getByRole("button", { name: "Archive" })).toBeDisabled();
  await expect(budget).toHaveValue("750");
  await expect(page.getByText(/Review your cart again before confirming/)).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeEnabled();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Confirm & place order/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Review order", exact: true }).click();
  await expect(review).toContainText("Office entrance");
});

test("mobile cart keeps a rejected review actionable and resumes a saved cart without sending a turn", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const email = id();
  await login(page, email);
  await setup(page);
  const review = await order(page, 1);
  await expect(review).toBeVisible();
  await review.getByRole("button", { name: "Decline" }).click();
  await expect(review).toHaveCount(0);
  await page.getByRole("button", { name: "Open cart" }).click();
  const drawer = page.getByRole("dialog", { name: "Order cart" });
  let attempts = 0;
  await page.route("**/api/chat/turns", async (route) => {
    attempts++;
    await route.fulfill({
      status: 429,
      json: {
        error: {
          code: "RATE_LIMITED",
          message: "Try again later.",
          retryable: false,
          requestId: randomUUID(),
        },
      },
    });
  });
  const requestReview = drawer.getByRole("button", { name: "Review order", exact: true });
  await requestReview.click();
  await expect(drawer.getByRole("alert")).toBeVisible();
  await expect(requestReview).toBeEnabled();
  await expect(review).toHaveCount(0);
  expect(attempts).toBe(1);

  await login(page, email);
  await page.getByRole("button", { name: "Open cart" }).click();
  await drawer.getByRole("button", { name: "Refresh cart" }).click();
  await expect(requestReview).toBeDisabled();
  await drawer.getByRole("button", { name: "Continue in Genie" }).click();
  await expect(drawer).toHaveCount(0);
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeFocused();
  await expect(page.getByLabel("Ask Twiggy Genie")).toHaveValue("");
  expect(attempts).toBe(1);
});

test("Voice is opt-in, cancellable and editable, including denied and unsupported devices", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  // No microphone, speaker or provider is used. Exercise the app's WAV encoder and HTTP transport.
  await page.addInitScript(() => {
    let starts = 0;
    function count(name: string) {
      document.documentElement.dataset[name] = String(
        Number(document.documentElement.dataset[name] ?? 0) + 1,
      );
    }
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          count("captures");
          if (++starts === 1) throw new DOMException("Denied", "NotAllowedError");
          return { getTracks: () => [{ stop: () => count("stops") }] };
        },
      },
    });
    class Recorder {
      static isTypeSupported() {
        return true;
      }
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable?: (event: { data: Blob }) => void;
      onstop?: () => void;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.ondataavailable?.({ data: new Blob(["fixture"]) });
        this.onstop?.();
      }
    }
    Object.assign(window, {
      MediaRecorder: Recorder,
      OfflineAudioContext: class {
        async decodeAudioData() {
          return {
            numberOfChannels: 1,
            length: 1600,
            getChannelData: () => new Float32Array(1600),
          };
        }
      },
      SpeechSynthesisUtterance: class {},
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ localService: true, lang: "en-IN" }],
        speak: () => count("spoken"),
        cancel: () => count("cancelled"),
      },
    });
  });
  let uploads = 0;
  const text = "मुझे हल्का खाना चाहिए ".repeat(84).trim();
  await page.route("**/voice/transcriptions", (route) => {
    uploads++;
    expect(route.request().postDataBuffer()?.subarray(0, 4).toString()).toBe("RIFF");
    return route.fulfill({ json: { text } });
  });
  await login(page, id());
  await setup(page);
  const record = page.getByRole("button", { name: "Record voice message" });
  const composer = page.getByLabel("Ask Twiggy Genie");
  const root = page.locator("html");
  await expect(page.getByText("Groq transcribes voice clips.")).toBeVisible();
  await expect(root).not.toHaveAttribute("data-captures");
  await page.getByRole("button", { name: "Find masala dosa" }).click();
  await expect(composer).toHaveValue("Find masala dosa");
  await expect(composer).toBeFocused();
  await expect(page).toHaveURL(/\/chat$/);
  await composer.clear();
  await record.click();
  await expect(page.getByText(/Microphone access was denied/)).toBeVisible();
  await record.click();
  await page.getByRole("button", { name: "Cancel voice" }).click();
  await expect(root).toHaveAttribute("data-stops", "1");
  await composer.fill("Please");
  await record.click();
  expect(uploads).toBe(0);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await expect(composer).toHaveValue(`Please ${text}`);
  await expect(page).toHaveURL(/\/chat$/);
  expect(uploads).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await send(page, "Find vegetarian food");
  const listen = page.getByRole("button", { name: "Read response aloud" }).first();
  await expect(listen).toBeEnabled();
  await expect(root).not.toHaveAttribute("data-spoken");
  await listen.click();
  await page.getByRole("button", { name: "Stop speaking" }).click();
  await expect(root).toHaveAttribute("data-cancelled", "1");
  await record.click();
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(root).toHaveAttribute("data-stops", "3");
  expect(uploads).toBe(1);
  await page.evaluate(() => Object.defineProperty(window, "MediaRecorder", { value: undefined }));
  await composer.fill("Text still works");
  await expect(record).toBeDisabled();
  await expect(page.getByText("Voice recording is unavailable in this browser.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});

test("Only the public home preloads one matching local hero and the second photo stays lazy", async ({
  page,
  baseURL,
}) => {
  const images: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "image" && !request.url().endsWith("/favicon.svg"))
      images.push(request.url());
  });
  for (const width of [390, 1440]) {
    // Resizing a live picture would also request the new crop for the previous document.
    await page.goto("about:blank");
    await page.setViewportSize({ width, height: 844 });
    images.length = 0;
    await page.goto("/");
    const hero = page.getByRole("img", { name: /Golden dosa/ });
    const rolls = page.getByRole("img", { name: /Toasted kathi rolls/ });
    await expect(hero).toHaveAttribute("fetchpriority", "high");
    await expect(rolls).toHaveAttribute("loading", "lazy");
    await rolls.scrollIntoViewIfNeeded();
    await page
      .locator("figure img")
      .evaluateAll((images) =>
        Promise.all(images.map((image) => (image as HTMLImageElement).decode())),
      );
    const active = await page
      .locator('link[rel="preload"][as="image"]')
      .evaluateAll((links) =>
        links.flatMap((link) =>
          link instanceof HTMLLinkElement && matchMedia(link.media).matches ? [link.href] : [],
        ),
      );
    const lead = new URL(
      width === 390 ? "/landing/masala-dosa-small.webp" : "/landing/masala-dosa.webp",
      baseURL,
    ).href;
    const secondary = new URL(
      width === 390 ? "/landing/kathi-rolls-small.webp" : "/landing/kathi-rolls.webp",
      baseURL,
    ).href;
    expect(active).toEqual([lead]);
    expect(images.sort()).toEqual([lead, secondary].sort());
  }
  images.length = 0;
  await page.goto("/settings/mcp");
  await expect(page.getByLabel("Email address")).toBeVisible();
  await expect(page.locator('link[rel="preload"][as="image"]')).toHaveCount(0);
  expect(images).toEqual([]);
});
