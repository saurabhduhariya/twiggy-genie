import { empty } from "../../packages/contracts/src/fixtures/index.ts";
import { expect, test, type Page } from "@playwright/test";

const CONV_ID = "00000000-0000-4000-8000-000000000005";

test("R3 M02 recommendation flow streams tool traces, assistant text, and recommendation card", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=r3-m02");

  await expect(page.getByRole("heading", { name: "What sounds good?" })).toBeVisible();
  await page.getByRole("button", { name: "Suggest a vegetarian dish" }).click();

  await expect(
    page
      .getByRole("region", { name: "Conversation transcript" })
      .getByText("Try Mysore Masala Dosa."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Food recommendations" })
      .getByText(/Eligible for your profile/),
  ).toHaveCount(0);
  await expect(page.getByText("₹343")).toBeVisible();
  await expect(page.getByText("2 tool checks completed")).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  const cart = page.getByRole("region", { name: "Cart summary panel" });
  await expect(cart.getByText("Your cart is empty")).toBeVisible();
  await expect(cart.getByText("0 items", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/chat/${CONV_ID}`));

  expect(consoleErrors).toEqual([]);
});

test("R3 M02 empty results and clarification reply binding via replyTo", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=r3-m02-empty");

  await page.getByRole("button", { name: "Dinner under ₹50" }).click();
  await expect(
    page.getByRole("region", { name: "Conversation transcript" }).getByText("No matching dishes."),
  ).toBeVisible();
  await expect(page.getByText(/No matching eligible dishes were returned/)).toBeVisible();

  // Clarification flow + follow-up bound via replyTo
  await page.goto("/chat?devScenario=r3-m02-clarify");
  await page.getByRole("button", { name: "Something nice" }).click();
  await expect(page.getByText("Reply to Genie’s question")).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Conversation transcript" })
      .getByText("Which cuisine sounds good?"),
  ).toBeVisible();

  const composer = page.getByLabel("Ask Twiggy Genie");
  await composer.fill("South Indian");
  await composer.press("Enter");
  await expect(page.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
});

test("R3 M03 allergen and budget conflicts show failed tool traces and reconcile cart", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat?devScenario=r3-m03-allergen");

  await page.getByRole("button", { name: "Add Lemon Rice (Regular)" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /ALLERGEN_CONFLICT/ })).toBeVisible();
  await page.getByRole("button", { name: "Open cart" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();

  await page.goto("/chat?devScenario=r3-m03-budget");
  await page.getByRole("button", { name: "Add two Mysore Masala Dosas" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /BUDGET_EXCEEDED/ })).toBeVisible();
  await expect(page.getByText("1× Mysore Masala Dosa")).toBeVisible();
});

test("R3 M07 provider error, lost started lookup recovery, and partial stream recovery", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // Provider error
  await page.goto("/chat?devScenario=r3-m07-provider");
  await page.getByRole("button", { name: "Show dinner" }).click();
  await page.getByText("Error details").click();
  await expect(page.getByText(/PROVIDER_UNAVAILABLE/)).toBeVisible();

  // Lost started -> lookupTurn -> conversation (frozen M07lost recover fixture returns status: "unknown")
  await page.goto("/chat?devScenario=r3-m07-lost");
  await page.getByRole("button", { name: "Show dinner" }).click();
  await expect(page.getByRole("button", { name: "Check last request" })).toBeVisible();
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeDisabled();
  await expect(page.getByRole("button", { name: "New chat" })).toBeDisabled();

  // Partial stream after started -> conversation (frozen M07partial recover fixture returns status: "unknown")
  await page.goto("/chat?devScenario=r3-m07-partial");
  await page.getByRole("button", { name: "Show dinner" }).click();
  await expect(page.getByRole("button", { name: "Check last request" })).toBeVisible();
  await expect(page.getByLabel("Ask Twiggy Genie")).toBeDisabled();
});

test("R3 restores existing /chat/:conversationId without duplicating messages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/chat/${CONV_ID}?devScenario=r3-restore`);

  await expect(
    page
      .getByRole("region", { name: "Conversation transcript" })
      .getByText("Try Mysore Masala Dosa."),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mysore Masala Dosa" })).toBeVisible();
  await expect(page.getByText("Suggest a vegetarian dish")).toHaveCount(1);
});

async function waitForRaceCall(page: Page, op: string, index = 0) {
  await expect
    .poll(async () => {
      return page.evaluate(
        ({ targetOp, idx }) => {
          const ctrl = (
            window as unknown as { __twiggyRace?: { pending: () => { id: number; op: string }[] } }
          ).__twiggyRace;
          const matching = ctrl?.pending().filter((c) => c.op === targetOp) ?? [];
          return matching[idx]?.id ?? null;
        },
        { targetOp: op, idx: index },
      );
    })
    .not.toBeNull();

  return page.evaluate(
    ({ targetOp, idx }) => {
      const ctrl = (
        window as unknown as { __twiggyRace: { pending: () => { id: number; op: string }[] } }
      ).__twiggyRace;
      const found = ctrl.pending().filter((c) => c.op === targetOp)[idx];
      if (!found) throw new Error(`Missing call ${targetOp}[${idx}]`);
      return found.id;
    },
    { targetOp: op, idx: index },
  );
}

test("R3 live streaming, plain-text XSS safety, account switch isolation, and mobile 360px layout", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/chat?devScenario=race-isolation");

  const sessionId = await waitForRaceCall(page, "session");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, { state: "authenticated", email: "a@example.invalid" });
  }, sessionId);
  const profileAId = await waitForRaceCall(page, "profile");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, {
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      addressId: "00000000-0000-4000-8000-000000000001",
      version: 1,
    });
  }, profileAId);
  await page.evaluate(({ id, cart }) => window.__twiggyRace?.resolveCall(id, cart), {
    id: await waitForRaceCall(page, "cart"),
    cart: empty,
  });

  const composer = page.getByLabel("Ask Twiggy Genie");
  await composer.fill("Suggest a vegetarian dish");
  await composer.press("Enter");

  // Wait for active stream
  await expect
    .poll(() => page.evaluate(() => window.__twiggyRace?.pendingStreams().length ?? 0))
    .toBe(1);

  const streamInfo = await page.evaluate(() => {
    const s = window.__twiggyRace?.pendingStreams()[0];
    if (!s) throw new Error("No active stream");
    return s;
  });

  // Push started + tool_started + malicious delta as plain text
  await page.evaluate(
    ({ streamId, reqId, convId }) => {
      window.__twiggyRace?.pushFrame(streamId, {
        type: "started",
        turnId: "00000000-0000-4000-8000-000000000300",
        seq: 1,
        payload: { conversationId: convId, requestId: reqId, version: 0 },
      });
      window.__twiggyRace?.pushFrame(streamId, {
        type: "tool_started",
        turnId: "00000000-0000-4000-8000-000000000300",
        seq: 2,
        payload: { callId: "00000000-0000-4000-8000-000000000101", tool: "search_restaurants" },
      });
      window.__twiggyRace?.pushFrame(streamId, {
        type: "delta",
        turnId: "00000000-0000-4000-8000-000000000300",
        seq: 3,
        payload: { text: "<script>window.__xss=1</script>Account A secret delta" },
      });
    },
    { streamId: streamInfo.id, reqId: streamInfo.input.requestId, convId: CONV_ID },
  );

  await expect(page.getByText("Search restaurants…")).toBeVisible();
  await expect(
    page.getByText("<script>window.__xss=1</script>Account A secret delta"),
  ).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
  ).toBeUndefined();

  // Check zero horizontal overflow at 360px
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Switch to Account B MID-STREAM (transport ignores AbortSignal!)
  await page.evaluate(() => {
    window.__twiggyRace?.emitSession({ state: "authenticated", email: "b@example.invalid" });
  });
  const profileBId = await waitForRaceCall(page, "profile");
  await page.evaluate((id) => {
    window.__twiggyRace?.resolveCall(id, {
      diet: "nonveg",
      allergens: [],
      budget: null,
      addressId: "00000000-0000-4000-8000-000000000002",
      version: 1,
    });
  }, profileBId);
  await page.evaluate(({ id, cart }) => window.__twiggyRace?.resolveCall(id, cart), {
    id: await waitForRaceCall(page, "cart"),
    cart: empty,
  });

  // Push late frame into Account A's stream after Account B is active
  await page.evaluate((streamId) => {
    window.__twiggyRace?.pushFrame(streamId, {
      type: "delta",
      turnId: "00000000-0000-4000-8000-000000000300",
      seq: 4,
      payload: { text: " LEAKED_FRAME" },
    });
    window.__twiggyRace?.endStream(streamId);
  }, streamInfo.id);

  await expect(composer).toBeEnabled();
  await expect(composer).toHaveValue("");
  await expect(page.getByText(/Account A secret delta/)).toHaveCount(0);
  await expect(page.getByText(/LEAKED_FRAME/)).toHaveCount(0);
});
