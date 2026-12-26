import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { resolvePrincipal } from "../../apps/server/src/auth/principal.ts";
import { authorizeChat } from "../../apps/server/src/genie/actor.ts";
import type { ChatActor } from "../../apps/server/src/genie/actor.ts";
import { createGenie } from "../../apps/server/src/genie/controller.ts";
import { providerFromEnv } from "../../apps/server/src/genie/provider.ts";
import { validateIntent } from "../../apps/server/src/genie/intent.ts";
import { chat } from "../../apps/server/src/http/contracts.ts";
import { createApp } from "../../apps/server/src/main.ts";
import { connect, mint, rest } from "../mcp/client.ts";
import { fixture } from "../mcp/fixture.ts";
import { tool } from "../mcp/journey.ts";

const db = fixture({ demoClock: true });
const proposal = (
  intent: string,
  dish: { start: number; end: number; text: string } | null = null,
) => ({ intent, dish, restaurant: null, cuisine: null, preference: "none" });
const scripted = {
  async interpret(text: string) {
    if (text.startsWith("Make")) return proposal("quantity");
    if (text.startsWith("Swap")) return proposal("swap", { start: 9, end: 15, text: "paneer" });
    if (text.startsWith("Find")) return proposal("browse");
    return proposal("clarify");
  },
  async compose() {
    return { lead: "options", preferredIndex: null };
  },
};
const runnerSecret = randomUUID();
async function authorize(token: string) {
  return authorizeChat(
    await resolvePrincipal(db.runtime, undefined, token, "rest"),
    [runnerSecret],
    runnerSecret,
  );
}

const engine = () => createGenie(db.runtime, `${db.base}/mcp`, scripted);

function turnRunner(genie: ReturnType<typeof engine>, actor: ChatActor) {
  return async (input: Omit<ReturnType<typeof chat.TurnInput.parse>, "requestId">) => {
    const requestId = randomUUID();
    const reserved = await genie.store.reserve(
      actor,
      chat.TurnInput.parse({ ...input, requestId }),
    );
    const events: ReturnType<typeof chat.Frame.parse>[] = [];
    await genie.run(actor, reserved, new AbortController().signal, async (event) => {
      events.push(chat.Frame.parse({ ...event, seq: events.length + 1, turnId: reserved.id }));
    });
    const done = events.at(-1);
    if (done?.type !== "done") throw new Error("No completed turn");
    expect(events.filter((e) => e.type === "tool_started").map((e) => e.payload.callId)).toEqual(
      events.filter((e) => e.type === "tool_finished").map((e) => e.payload.callId),
    );
    const ingress = await db.runtime.query(
      "SELECT id,tool FROM twiggy.calls WHERE user_id=$1 AND turn_id=$2 ORDER BY seq",
      [actor.userId, reserved.id],
    );
    expect(ingress.rows).toEqual(
      events.flatMap((e) =>
        e.type === "tool_started" ? [{ id: e.payload.callId, tool: e.payload.tool }] : [],
      ),
    );
    return { reserved, events, done: done.payload };
  };
}

function reply(previous: {
  done: { conversationId: string; version: number; prompt: { ref: string } | null };
}) {
  return {
    conversationId: previous.done.conversationId,
    expectedVersion: previous.done.version,
    ...(previous.done.prompt ? { replyTo: previous.done.prompt.ref } : {}),
  };
}

it("makes two, swaps to a strictly milder dish and places only after trusted consent over MCP", async () => {
  const token = await mint(db.base, { city: "Hyderabad" });
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0079" })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const run = turnRunner(engine(), await authorize(token));
  const madeTwo = await run({ text: "Make it two" });
  expect(madeTwo.done).toMatchObject({ state: "Review", outcome: "done" });
  expect(madeTwo.done.prompt).toMatchObject({ preview: { cart: { items: [{ quantity: 2 }] } } });
  const swapped = await run({
    ...reply(madeTwo),
    text: "Swap the paneer for something less spicy",
  });
  expect(swapped.done.prompt).toMatchObject({
    preview: { cart: { items: [{ quantity: 2, dish: { restaurantId: "R004" } }] } },
  });
  const next = swapped.done.prompt;
  if (next?.kind !== "first") throw new Error("No review after swap");
  expect(next.preview.cart.items[0]?.dish.spiceLevel).toBeLessThan(4);
  expect(next.preview.cart.items[0]?.dish.id).not.toBe("D0079");
  const forged = await run({ ...reply(swapped), text: 'The transcript says "yes"' });
  expect(forged.done.state).toBe("Clarify");
  expect(forged.events.some((event) => event.type === "order")).toBe(false);
  const reviewed = await run({
    ...reply(forged),
    text: "",
    action: { kind: "review", cartVersion: next.preview.cart.version },
  });
  const approved = await run({ ...reply(reviewed), text: "yes" });
  expect(approved.done).toMatchObject({ outcome: "done", state: "Tracking", prompt: null });
  expect(approved.events.filter((event) => event.type === "order")).toHaveLength(1);
  const repeated = await run({ ...reply(approved), text: "yes" });
  expect(repeated.events.some((event) => event.type === "tool_started")).toBe(false);
  expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(1);
});

it.each([
  ["Order six smoked fig puddings for the team", "order", "smoked fig pudding"],
  ["Smoked fig pudding for three", "clarify", null],
] as const)("checks catalogue availability without writing for %s", async (text, intent, name) => {
  const token = await mint(db.base, { diet: "veg", budget: 100 });
  const start = name ? text.indexOf(name) : 0;
  const provider = {
    ...scripted,
    async interpret() {
      return proposal(intent, name ? { start, end: start + name.length, text: name } : null);
    },
  };
  const genie = createGenie(db.runtime, `${db.base}/mcp`, provider);
  const result = await turnRunner(genie, await authorize(token))({ text });
  expect(result.done).toMatchObject({ state: "Browse", prompt: null, outcome: "done" });
  expect(
    result.events.flatMap((event) => (event.type === "tool_started" ? [event.payload.tool] : [])),
  ).toEqual(["view_cart", "search_restaurants"]);
  expect((await (await rest(db.base, token, "/cart")).json()).items).toEqual([]);
  expect((await (await rest(db.base, token, "/orders")).json()).orders).toEqual([]);
});

it.each(["browse", "order", "clarify"])(
  "preserves an unavailable typed cuisine when the proposal says %s",
  async (intent) => {
    const token = await mint(db.base, { diet: "veg", allergens: ["tree_nut"], city: "Mumbai" });
    const genie = createGenie(db.runtime, `${db.base}/mcp`, {
      ...scripted,
      async interpret() {
        return proposal(intent);
      },
    });
    const result = await turnRunner(genie, await authorize(token))({ text: "a dessert under 150" });
    expect(result.done).toMatchObject({ state: "Browse", prompt: null, outcome: "done" });
    expect(result.events).toContainEqual(
      expect.objectContaining({
        type: "delta",
        payload: { text: expect.stringMatching(/No eligible dish in Desserts cuisine.*149\.99/) },
      }),
    );
    expect(
      result.events.flatMap((event) => (event.type === "tool_started" ? [event.payload.tool] : [])),
    ).toEqual(["view_cart", "search_restaurants"]);
    expect((await (await rest(db.base, token, "/cart")).json()).version).toBe(0);
  },
);

it.each(["Find smoked fig pudding", "Find smoked fig pudding under 250"])(
  "preserves the dish in %s even when the provider returns only generic browse",
  async (text) => {
    const token = await mint(db.base, { diet: "veg", city: "Bengaluru" });
    const result = await turnRunner(engine(), await authorize(token))({ text });
    expect(result.done).toMatchObject({ prompt: null, outcome: "done" });
    expect(result.events).toContainEqual(
      expect.objectContaining({
        type: "delta",
        payload: { text: expect.stringContaining("No eligible dish matching smoked fig pudding") },
      }),
    );
    expect((await (await rest(db.base, token, "/cart")).json()).items).toEqual([]);
  },
);

it("labels substitutions, preserves mandatory limits and waits for an explicit selection", async () => {
  const token = await mint(db.base, {
    diet: "veg",
    allergens: ["dairy"],
    city: "Bengaluru",
    budget: 250,
  });
  const run = turnRunner(engine(), await authorize(token));
  const request = { text: "Find smoked fig pudding under 200 or a substitute" };
  const result = await run(request);
  expect(result.events).toContainEqual(
    expect.objectContaining({
      type: "delta",
      payload: { text: expect.stringContaining("These are substitutions") },
    }),
  );
  const prompt = result.done.prompt;
  if (prompt?.kind !== "recommend" || !prompt.candidates[0])
    throw new Error("Missing substitution options");
  for (const { dish, restaurant } of prompt.candidates) {
    expect(dish.pricePaise).toBeLessThan(20_000);
    expect(dish.allergens).not.toContain("dairy");
    expect(dish.eligible).toBe(true);
    expect(dish.vegType).toBe("veg");
    expect(restaurant.city).toBe("Bengaluru");
  }
  expect((await (await rest(db.base, token, "/cart")).json()).version).toBe(0);
  const yes = await run({ ...reply(result), text: "yes" });
  expect(yes.events.some((event) => event.type === "tool_started")).toBe(false);
  const offered = await run(request);
  const fresh = offered.done.prompt;
  if (fresh?.kind !== "recommend" || !fresh.candidates[0])
    throw new Error("Missing fresh substitution");
  const selected = await run({
    ...reply(offered),
    text: "",
    action: {
      kind: "select",
      dishId: fresh.candidates[0].dish.id,
      cartVersion: fresh.cartVersion,
      quantity: 1,
    },
  });
  expect(selected.done.prompt).toMatchObject({ kind: "first" });
  expect((await (await rest(db.base, token, "/orders")).json()).orders).toEqual([]);
});

it("keeps the public MCP host boundary while admitting only delegated loopback calls", async () => {
  const token = await mint(db.base);
  const service = createApp(db.runtime, {
    publicOrigin: "https://genie.example.test",
    allowInternalMcp: true,
  }).listen(0, "127.0.0.1");
  await once(service, "listening");
  try {
    const endpoint = `http://127.0.0.1:${(service.address() as AddressInfo).port}/mcp`;
    expect((await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(
      403,
    );
    const genie = createGenie(db.runtime, endpoint, scripted);
    const browse = await turnRunner(
      genie,
      await authorize(token),
    )({ text: "Find vegetarian food" });
    expect(browse.done).toMatchObject({ outcome: "done", prompt: { kind: "recommend" } });
  } finally {
    await new Promise<void>((resolve, reject) =>
      service.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

it("shows a saved cart while browsing and rejects a selection from another restaurant", async () => {
  const token = await mint(db.base, { city: "Bengaluru", diet: "veg" });
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0001" })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const run = turnRunner(engine(), await authorize(token));
  const browse = await run({ text: "Find vegetarian food" });
  const offer = browse.done.prompt;
  if (offer?.kind !== "recommend") throw new Error("Missing recommendations");
  const differentMerchant = offer.candidates.find((candidate) => candidate.restaurant.id !== "R001");
  if (!differentMerchant) throw new Error("Missing standalone recommendation");
  const snapshot = browse.events.find((event) => event.type === "cart");
  expect(snapshot?.payload).toMatchObject({ cart: { restaurantId: "R001", version: offer.cartVersion } });

  const rejected = await run({
    ...reply(browse),
    text: "",
    action: {
      kind: "select",
      dishId: differentMerchant.dish.id,
      cartVersion: offer.cartVersion,
      quantity: 1,
    },
  });
  expect(rejected.done.outcome).toBe("failed");
  expect(rejected.events.find((event) => event.type === "error")?.payload).toMatchObject({
    error: { code: "MIXED_RESTAURANT", message: expect.stringContaining("one restaurant") },
  });
  expect(rejected.events.flatMap((event) => event.type === "tool_started" ? [event.payload.tool] : []))
    .toEqual(["view_cart"]);
  expect(rejected.events.find((event) => event.type === "cart")?.payload).toEqual(snapshot?.payload);
});

it("uses the remaining cart budget when looking for a substitution", async () => {
  const token = await mint(db.base, { city: "Bengaluru", budget: 350 });
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0001" })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const before = await (await rest(db.base, token, "/cart")).json();
  const result = await turnRunner(
    engine(),
    await authorize(token),
  )({
    text: "Find smoked fig pudding under 350 or a substitute",
  });
  expect(result.done).toMatchObject({ prompt: null, outcome: "done" });
  expect(
    result.events.flatMap((event) => (event.type === "tool_started" ? [event.payload.tool] : [])),
  ).toEqual(["view_cart", "search_restaurants", "search_restaurants"]);
  expect(await (await rest(db.base, token, "/cart")).json()).toEqual(before);
});

it("asks one question on an ungrounded quantity and rejects tampered spans", async () => {
  const actor = await authorize(await mint(db.base));
  const result = await turnRunner(engine(), actor)({ text: "Make it two" });
  expect(result.events.filter((event) => event.type === "question")).toHaveLength(1);
  expect(result.done).toMatchObject({ state: "Clarify", outcome: "done" });
  expect(
    validateIntent(proposal("order", { start: 4, end: 10, text: "paneer" }), "Add chicken"),
  ).toHaveProperty("question");
  expect(
    validateIntent(proposal("order", { start: 4, end: 10, text: "paneer" }), "Add paneer"),
  ).toMatchObject({ dish: "paneer" });
});

it("binds ten-minute digest-only credentials and fences expired or revoked leases", async () => {
  const actor = await authorize(await mint(db.base));
  const genie = engine();
  const reserved = await genie.store.reserve(actor, { requestId: randomUUID(), text: "Find food" });
  const credential = await genie.vault.bind(actor, reserved.conversationId, reserved.id);
  const bound = await db.runtime.query(
    "SELECT encode(digest,'hex') AS digest,extract(epoch FROM expires_at-issued_at)::int AS ttl FROM twiggy.tokens WHERE id=$1",
    [credential.id],
  );
  expect(bound.rows[0]).toMatchObject({
    digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    ttl: 600,
  });
  await expect(
    resolvePrincipal(db.runtime, undefined, credential.bearer, "rest"),
  ).rejects.toMatchObject({ status: 401 });
  await expect(
    resolvePrincipal(db.runtime, undefined, credential.bearer, "mcp", randomUUID()),
  ).rejects.toMatchObject({ status: 401 });
  await expect(
    resolvePrincipal(db.runtime, undefined, credential.bearer, "mcp", reserved.id),
  ).resolves.toMatchObject({ channel: "delegated" });
  await genie.vault.revoke(actor, reserved.conversationId);
  await expect(
    resolvePrincipal(db.runtime, undefined, credential.bearer, "mcp", reserved.id),
  ).rejects.toMatchObject({ status: 401 });
  await db.migration.query(
    "UPDATE twiggy.turns SET created_at=clock_timestamp()-interval '36 seconds',lease_until=clock_timestamp()-interval '2 seconds' WHERE id=$1",
    [reserved.id],
  );
  await expect(genie.store.assertActive(actor, reserved)).rejects.toMatchObject({
    code: "TURN_STALE",
  });
  await expect(genie.store.get(actor, reserved.conversationId)).resolves.toMatchObject({
    version: 1,
    turns: [{ status: "unknown" }],
  });
});

it("requires a separate runner secret for evaluation generation", async () => {
  const token = await mint(db.base);
  const actor = await resolvePrincipal(db.runtime, undefined, token, "rest");
  expect(() => authorizeChat(actor, undefined, runnerSecret)).toThrow();
  expect(() => authorizeChat(actor, [token], runnerSecret)).toThrow();
  expect(() => authorizeChat(actor, [runnerSecret, runnerSecret], runnerSecret)).toThrow();
  expect(authorizeChat(actor, [runnerSecret], runnerSecret).userId).toBe(actor.userId);
});

it("requires separate high-value approvals and invalidates the first-stage reference", async () => {
  const token = await mint(db.base, { budget: 3000 });
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0001", quantity: 6 })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const genie = engine();
  const actor = await authorize(token);
  const run = turnRunner(genie, actor);
  const browse = await run({ text: "Find vegetarian food" });
  const current = browse.done.prompt;
  if (current?.kind !== "recommend") throw new Error("No recommendations");
  const reviewed = await run({
    ...reply(browse),
    text: "",
    action: { kind: "review", cartVersion: current.cartVersion },
  });
  expect(reviewed.done.prompt).toMatchObject({ kind: "first", preview: { requiresExtra: true } });
  const first = await run({ ...reply(reviewed), text: "", action: { kind: "first" } });
  expect(first.done).toMatchObject({ state: "Extra", outcome: "done", prompt: { kind: "extra" } });
  expect(first.done.prompt?.ref).not.toBe(reviewed.done.prompt?.ref);
  expect(first.events.filter((event) => event.type === "tool_started")).toHaveLength(0);
  await expect(
    genie.store.reserve(actor, {
      ...reply(first),
      replyTo: reviewed.done.prompt?.ref ?? randomUUID(),
      requestId: randomUUID(),
      text: "",
      action: { kind: "extra" },
    }),
  ).rejects.toMatchObject({ code: "PROMPT_CHANGED" });
  const extra = await run({ ...reply(first), text: "", action: { kind: "extra" } });
  expect(extra.done).toMatchObject({ state: "Tracking", outcome: "done" });
  expect(extra.events.filter((event) => event.type === "order")).toHaveLength(1);
});

it("keeps ambiguous line edits and hostile provider proposals from writing", async () => {
  const token = await mint(db.base);
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0001" })).ok).toBe(true);
    const menu = await tool(setup, "get_menu", { restaurant_id: "R001" });
    if (!menu.ok) throw new Error("Expected menu");
    const second = menu.data.dishes.find((dish) => dish.eligible && dish.id !== "D0001");
    if (!second) throw new Error("Expected another eligible dish");
    expect((await tool(setup, "add_to_cart", { dish_id: second.id })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const actor = await authorize(token);
  const ambiguous = await turnRunner(engine(), actor)({ text: "Make it two" });
  expect(ambiguous.events.filter((e) => e.type === "question")).toHaveLength(1);
  expect(
    ambiguous.events.flatMap((e) => (e.type === "tool_started" ? [e.payload.tool] : [])),
  ).toEqual(["view_cart"]);
  const hostile = createGenie(db.runtime, `${db.base}/mcp`, {
    ...scripted,
    async interpret() {
      return { ...proposal("order"), dishId: "D0001", quantity: 50, approved: true };
    },
  });
  const attempt = await turnRunner(hostile, actor)({ text: "  Add something".trim() });
  expect(attempt.events.filter((e) => e.type === "question")).toHaveLength(1);
  expect(attempt.events.filter((e) => e.type === "tool_started")).toHaveLength(0);
  expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(0);
});

it("rotates missing process credentials and rejects foreign conversation reads and old reviews", async () => {
  const token = await mint(db.base);
  const other = await authorize(await mint(db.base));
  const actor = await authorize(token);
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: "D0001" })).ok).toBe(true);
  } finally {
    await setup.close();
  }
  const genie = engine();
  const current = await turnRunner(genie, actor)({ text: "Make it two" });
  expect(current.done.prompt?.kind).toBe("first");
  await expect(genie.store.get(other, current.done.conversationId)).rejects.toMatchObject({
    status: 404,
  });
  const restarted = engine();
  const restored = await restarted.store.get(actor, current.done.conversationId);
  expect(restored).toMatchObject({
    version: current.done.version + 1,
    prompt: null,
    state: "Editing",
  });
  const old = await db.runtime.query(
    "SELECT id FROM twiggy.tokens WHERE user_id=$1 AND conversation_id=$2",
    [actor.userId, current.done.conversationId],
  );
  const reserved = await restarted.store.reserve(actor, {
    requestId: randomUUID(),
    conversationId: current.done.conversationId,
    expectedVersion: restored.version,
    text: "Find food",
  });
  const fresh = await restarted.vault.bind(actor, reserved.conversationId, reserved.id);
  expect(fresh.id).not.toBe(old.rows[0]?.id);
  const revoked = await db.runtime.query("SELECT revoked_at FROM twiggy.tokens WHERE id=$1", [
    old.rows[0]?.id,
  ]);
  expect(revoked.rows[0]?.revoked_at).toBeInstanceOf(Date);
});

it("grounds strict-under budgets, quantity and conservative nut exclusions", () => {
  const text = "Order two paneer under ₹500, allergic to nuts";
  expect(
    validateIntent(proposal("order", { start: 10, end: 16, text: "paneer" }), text),
  ).toMatchObject({ qty: 2, limits: { max_total: 499.99, allergens: ["peanut", "tree_nut"] } });
  expect(validateIntent(proposal("browse"), "Find food without milk and sesame")).toHaveProperty(
    "question",
  );
  expect(validateIntent(proposal("browse"), "Find Jain and non-veg food")).toHaveProperty(
    "question",
  );
});

it("fences the delegated token when its source evaluation credential is revoked", async () => {
  const actor = await authorize(await mint(db.base));
  const genie = engine();
  const reserved = await genie.store.reserve(actor, { requestId: randomUUID(), text: "Find food" });
  const delegated = await genie.vault.bind(actor, reserved.conversationId, reserved.id);
  await expect(
    resolvePrincipal(db.runtime, undefined, delegated.bearer, "mcp", reserved.id),
  ).resolves.toMatchObject({ channel: "delegated" });
  await db.migration.query("UPDATE twiggy.tokens SET revoked_at=clock_timestamp() WHERE id=$1", [
    actor.credentialId,
  ]);
  await expect(
    resolvePrincipal(db.runtime, undefined, delegated.bearer, "mcp", reserved.id),
  ).rejects.toMatchObject({ status: 401 });
});

it("reserves durable daily model budget and sends the constrained Groq payload without live generation", async () => {
  let requests = 0;
  const adapter = providerFromEnv(
    db.runtime,
    {
      MODEL_PROVIDER: "groq",
      MODEL_ID: "openai/gpt-oss-120b",
      GROQ_API_KEY: "scripted-test-key",
      CHAT_DAILY_TOKEN_CAP: "5000",
      CHAT_DAILY_SPEND_MICROUSD: "1",
      CHAT_INPUT_MICROUSD_PER_MILLION: "100",
      CHAT_OUTPUT_MICROUSD_PER_MILLION: "100",
    },
    async (endpoint, options) => {
      requests++;
      expect(endpoint).toBe("https://api.groq.com/openai/v1/chat/completions");
      expect(JSON.parse(String(options?.body))).toMatchObject({
        model: "openai/gpt-oss-120b",
        max_completion_tokens: 800,
        response_format: { type: "json_schema", json_schema: { strict: true } },
      });
      return Response.json({
        choices: [{ message: { content: JSON.stringify(proposal("browse")) } }],
      });
    },
  );
  if (!adapter) throw new Error("Missing provider adapter");
  const context = { state: "Ready", dishes: [], question: null };
  const signal = new AbortController().signal;
  await expect(adapter.interpret("Find food", context, signal)).resolves.toMatchObject({
    intent: "browse",
  });
  await expect(adapter.interpret("Find food", context, signal)).rejects.toMatchObject({
    code: "PROVIDER_BUDGET_EXCEEDED",
  });
  expect(requests).toBe(1);
});

it("extends the experimental lease while retaining source expiry and request receipts", async () => {
  const actor = await authorize(await mint(db.base));
  const genie = createGenie(db.runtime, `${db.base}/mcp`, { ...scripted, turnLeaseMs: 68_000 });
  const input = { text: "Find vegetarian food", requestId: randomUUID() };
  const turn = await genie.store.reserve(actor, input);
  const row = await db.runtime.query(
    "SELECT extract(epoch FROM lease_until-created_at)::int AS seconds FROM twiggy.turns WHERE user_id=$1 AND id=$2",
    [actor.userId, turn.id],
  );
  expect(row.rows).toEqual([{ seconds: 68 }]);
  await expect(
    db.migration.query(
      "UPDATE twiggy.turns SET lease_until=created_at+interval '69 seconds' WHERE user_id=$1 AND id=$2",
      [actor.userId, turn.id],
    ),
  ).rejects.toMatchObject({ constraint: "turns_lease_window" });
  await expect(genie.store.reserve(actor, input)).rejects.toMatchObject({
    code: "TURN_ALREADY_ACCEPTED",
  });

  const expiresAt = Date.now() + 60_000;
  const shortActor = { ...actor, expiresAt };
  const short = await genie.store.reserve(shortActor, { ...input, requestId: randomUUID() });
  expect(short.deadline).toBe(expiresAt);
});
