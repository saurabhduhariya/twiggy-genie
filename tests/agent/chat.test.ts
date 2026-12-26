import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { createApp } from "../../apps/server/src/main.ts";
import { createGenie } from "../../apps/server/src/genie/controller.ts";
import { type Provider, productionProviderFromEnv } from "../../apps/server/src/genie/provider.ts";
import { createChatRoutes } from "../../apps/server/src/http/chat.ts";
import { chat } from "../../apps/server/src/http/contracts.ts";
import { unauthorized } from "../../apps/server/src/http/errors.ts";
import { connect, mint, rest } from "../mcp/client.ts";
import { fixture } from "../mcp/fixture.ts";
import { tool } from "../mcp/journey.ts";
import { productionModelOrder, productionRouteEnv, requestedModel } from "./provider-config.ts";

const db = fixture({ demoClock: true });
const secret = randomUUID();
const registered = randomUUID();
const subject = randomUUID();
const serverBase = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const close = (server: Server) =>
  new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
const proposal = (intent: string, text: string, target?: string) => ({
  intent,
  dish: target
    ? { start: text.indexOf(target), end: text.indexOf(target) + target.length, text: target }
    : null,
  restaurant: null,
  cuisine: null,
  preference: "none",
});
const scripted: Provider = {
  async interpret(text) {
    if (text.startsWith("Make")) return proposal("quantity", text);
    if (text.startsWith("Swap")) return proposal("swap", text, "paneer");
    if (text.startsWith("Find")) return proposal("browse", text);
    if (text.startsWith("Add")) {
      const name = "Chaat Hub 1";
      const index = text.indexOf(name);
      return {
        ...proposal("order", text, "Mysore Masala Dosa"),
        restaurant: index < 0 ? null : { start: index, end: index + name.length, text: name },
      };
    }
    if (text.startsWith("Track")) return proposal("track", text);
    throw new Error("Scripted provider failure");
  },
  async compose() {
    return { lead: "options", preferredIndex: null };
  },
};

async function start(provider = scripted, mcp = `${db.base}/mcp`) {
  const genie = createGenie(db.runtime, mcp, provider);
  const routes = createChatRoutes(genie, secret);
  const server = createApp(db.runtime, {
    enableEval: true,
    chat: routes,
    verify: async (token) => {
      if (token !== registered) throw unauthorized();
      return { subject, expiresAt: new Date(Date.now() + 60000) };
    },
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    base: serverBase(server),
    genie,
    async stop() {
      await Promise.all([close(server), routes.stop()]);
    },
  };
}

type Frame = ReturnType<typeof chat.Frame.parse>;
async function* frames(response: Response, split = false): AsyncGenerator<Frame> {
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toMatch(/^text\/event-stream/);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing stream body");
  let pending = "";
  let expected = 1;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const parts = split ? Array.from(chunk.value, (byte) => Uint8Array.of(byte)) : [chunk.value];
      for (const part of parts) {
        pending += decoder.decode(part, { stream: true });
        let end = pending.indexOf("\n\n");
        while (end !== -1) {
          const [event, data] = pending.slice(0, end).split("\n");
          pending = pending.slice(end + 2);
          if (!data?.startsWith("data: ")) throw new Error("Missing SSE data");
          const frame = chat.Frame.parse(JSON.parse(data.slice(6)));
          expect(event).toBe(`event: ${frame.type}`);
          expect(frame.seq).toBe(expected++);
          yield frame;
          end = pending.indexOf("\n\n");
        }
      }
    }
    expect(decoder.decode() + pending).toBe("");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

type Input = ReturnType<typeof chat.TurnInput.parse>;
type Done = Extract<Frame, { type: "done" }>["payload"];
function post(
  base: string,
  token: string,
  body: Input,
  options: { runner?: boolean; signal?: AbortSignal } = {},
) {
  return fetch(`${base}/api/chat/turns`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...(options.runner === false ? {} : { "X-Eval-Runner-Secret": secret }),
    },
    body: JSON.stringify(body),
    signal: options.signal ?? AbortSignal.timeout(12000),
  });
}
async function run(base: string, token: string, input: Omit<Input, "requestId">, split = false) {
  const requestId = randomUUID();
  const all: Frame[] = [];
  for await (const frame of frames(await post(base, token, { ...input, requestId }), split))
    all.push(frame);
  const done = all.at(-1);
  const first = all[0];
  if (done?.type !== "done" || first?.type !== "started") throw new Error("Incomplete stream");
  expect(all.filter((frame) => frame.type === "started")).toHaveLength(1);
  expect(all.filter((frame) => frame.type === "done")).toHaveLength(1);
  expect(all.every((frame) => frame.turnId === first.turnId)).toBe(true);
  expect(done.payload.version).toBe(first.payload.version + 1);
  const promptFrame = all.find((frame) => frame.type === "preview" || frame.type === "question");
  if (promptFrame) expect(promptFrame.payload.prompt).toEqual(done.payload.prompt);
  const started = all.flatMap((frame) => (frame.type === "tool_started" ? [frame.payload] : []));
  const finished = all.flatMap((frame) =>
    frame.type === "tool_finished"
      ? [{ callId: frame.payload.callId, tool: frame.payload.tool }]
      : [],
  );
  expect(finished).toEqual(started);
  const ingress = await db.runtime.query(
    'SELECT id AS "callId",tool FROM twiggy.calls WHERE turn_id=$1 ORDER BY seq',
    [first.turnId],
  );
  expect(ingress.rows).toEqual(started);
  return { all, done: done.payload, requestId };
}

function reply(previous: Done) {
  return {
    conversationId: previous.conversationId,
    expectedVersion: previous.version,
    ...(previous.prompt ? { replyTo: previous.prompt.ref } : {}),
  };
}

function get(base: string, token: string, path: string) {
  return fetch(`${base}/api/chat/${path}`, {
    headers: { Authorization: `Bearer ${token}`, "X-Eval-Runner-Secret": secret },
    signal: AbortSignal.timeout(5000),
  });
}

async function seedCart(token: string, dishId: string, quantity = 1) {
  const setup = await connect(db.base, token, "2026-07-28");
  try {
    expect((await tool(setup, "add_to_cart", { dish_id: dishId, quantity })).ok).toBe(true);
  } finally {
    await setup.close();
  }
}

it("serves the frozen recommendation, selection, second review, placement, tracking and cancellation sequence", async () => {
  const api = await start();
  try {
    const token = await mint(db.base);
    const recommendation = await run(api.base, token, { text: "Find vegetarian food" }, true);
    const choices = recommendation.done.prompt;
    if (choices?.kind !== "recommend" || !choices.candidates[0]) throw new Error("No options");
    const selected = choices.candidates[0];
    const quantity = Math.floor(200000 / selected.dish.pricePaise) + 1;
    const first = await run(api.base, token, {
      ...reply(recommendation.done),
      text: "",
      action: {
        kind: "select",
        dishId: selected.dish.id,
        cartVersion: choices.cartVersion,
        quantity,
      },
    });
    expect(first.done.prompt).toMatchObject({
      kind: "first",
      restaurant: selected.restaurant,
      preview: { requiresExtra: true, address: { label: "City centre", simulated: true } },
    });
    const extra = await run(api.base, token, {
      ...reply(first.done),
      text: "",
      action: { kind: "first" },
    });
    expect(extra.done.prompt?.kind).toBe("extra");
    expect(extra.done.prompt?.ref).not.toBe(first.done.prompt?.ref);
    expect(extra.all.some((frame) => frame.type === "tool_started")).toBe(false);
    const placed = await run(api.base, token, { ...reply(extra.done), text: "Confirm" });
    const order = placed.all.find((frame) => frame.type === "order")?.payload.order;
    if (!order) throw new Error("No placed order");
    expect(order.delivery.label).toBe("City centre");
    expect(placed.done.state).toBe("Tracking");
    const tracked = await run(api.base, token, { ...reply(placed.done), text: "Track my order" });
    expect(tracked.all).toContainEqual(
      expect.objectContaining({ type: "order", payload: { order } }),
    );
    const cancel = await run(api.base, token, {
      text: "",
      action: { kind: "requestCancel", orderId: order.id },
    });
    expect(cancel.done.prompt).toMatchObject({ kind: "cancel", orderId: order.id });
    expect(
      cancel.all.some(
        (frame) => frame.type === "tool_started" && frame.payload.tool === "cancel_order",
      ),
    ).toBe(false);
    const cancelled = await run(api.base, token, {
      ...reply(cancel.done),
      text: "",
      action: { kind: "confirmCancel" },
    });
    expect(cancelled.all).toContainEqual(
      expect.objectContaining({
        type: "order",
        payload: { order: expect.objectContaining({ id: order.id, status: "CANCELLED" }) },
      }),
    );
    const restored = chat.Conversation.parse(
      await (await get(api.base, token, placed.done.conversationId)).json(),
    );
    const saved = JSON.stringify(restored);
    expect(saved).not.toContain(first.done.prompt?.ref);
    expect(saved).not.toContain(extra.done.prompt?.ref);
    if (first.done.prompt?.kind === "first")
      expect(saved).not.toContain(first.done.prompt.preview.confirmationId);
  } finally {
    await api.stop();
  }
});

it("authenticates registered sessions and prevents other owners or unauthorized runners from executing", async () => {
  const api = await start();
  try {
    const requestId = randomUUID();
    const evalToken = await mint(db.base);
    const response = await post(
      api.base,
      evalToken,
      { requestId, text: "Make it two" },
      { runner: false },
    );
    expect(response.status).toBe(403);
    expect((await get(api.base, evalToken, `requests/${requestId}`)).status).toBe(404);
    const stream = await post(
      api.base,
      registered,
      { requestId, text: "Make it two" },
      { runner: false },
    );
    let conversationId = "";
    for await (const frame of frames(stream)) {
      if (frame.type === "started") conversationId = frame.payload.conversationId;
      if (frame.type === "done") expect(frame.payload.state).toBe("Clarify");
    }
    expect(conversationId).not.toBe("");
    expect((await get(api.base, registered, conversationId)).status).toBe(200);
    expect((await get(api.base, evalToken, conversationId)).status).toBe(404);
    expect((await get(api.base, evalToken, `requests/${requestId}`)).status).toBe(404);
  } finally {
    await api.stop();
  }
});

it.each([35_000, 68_000])(
  "deduplicates in-flight requests and recovers cancellation with a %i ms lease",
  async (turnLeaseMs) => {
    let enter: () => void = () => {};
    const interpreting = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const api = await start({
      ...scripted,
      turnLeaseMs,
      async interpret(_text, _context, signal) {
        enter();
        return new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    });
    try {
      const token = await mint(db.base);
      const input = { requestId: randomUUID(), text: "Find something" };
      const abort = new AbortController();
      const response = await post(api.base, token, input, { signal: abort.signal });
      await interpreting;
      const receipt = chat.Lookup.parse(
        await (await get(api.base, token, `requests/${input.requestId}`)).json(),
      );
      const pending = chat.Conversation.parse(
        await (await get(api.base, token, receipt.conversationId)).json(),
      );
      expect(pending).toMatchObject({ version: 0, prompt: null, turns: [{ status: "pending" }] });
      const busy = await post(api.base, token, {
        conversationId: receipt.conversationId,
        expectedVersion: 0,
        requestId: randomUUID(),
        text: "Find food",
      });
      expect(await busy.json()).toMatchObject({ error: { code: "TURN_BUSY" } });
      const same = await post(api.base, token, input);
      expect(await same.json()).toMatchObject({
        error: { code: "TURN_ALREADY_ACCEPTED", requestId: input.requestId },
      });
      const changed = await post(api.base, token, { ...input, text: "Find something else" });
      expect(await changed.json()).toMatchObject({ error: { code: "KEY_REUSED" } });
      abort.abort();
      await response.body?.cancel().catch(() => {});
      await expect
        .poll(async () => {
          const saved = chat.Conversation.parse(
            await (await get(api.base, token, receipt.conversationId)).json(),
          );
          return saved.turns[0]?.status;
        })
        .toBe("failed");
      const after = await post(api.base, token, input);
      expect(await after.json()).toMatchObject({ error: { code: "TURN_ALREADY_ACCEPTED" } });
    } finally {
      await api.stop();
    }
  },
);

it("invalidates a superseded checkout and a restored checkout after restart", async () => {
  const api = await start();
  const token = await mint(db.base);
  let last: Done | undefined;
  try {
    await seedCart(token, "D0001");
    const a = await run(api.base, token, { text: "Make it two" });
    const b = await run(api.base, token, { text: "Make it two" });
    expect(a.done.prompt?.kind).toBe("first");
    expect(b.done.prompt?.kind).toBe("first");
    const stale = await post(api.base, token, {
      ...reply(a.done),
      requestId: randomUUID(),
      text: "yes",
    });
    expect(stale.status).toBe(409);
    expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(0);
    last = b.done;
  } finally {
    await api.stop();
  }
  const restarted = await start();
  try {
    if (!last) throw new Error("No saved checkout");
    const restored = chat.Conversation.parse(
      await (await get(restarted.base, token, last.conversationId)).json(),
    );
    expect(restored).toMatchObject({ state: "Editing", prompt: null, version: last.version + 1 });
  } finally {
    await restarted.stop();
  }
});

it("streams one question for an unsupported restriction and a typed provider error without tools", async () => {
  const api = await start();
  try {
    const token = await mint(db.base);
    const question = await run(api.base, token, { text: "Find food without sesame" });
    expect(question.all.filter((frame) => frame.type === "question")).toHaveLength(1);
    expect(question.all.some((frame) => frame.type === "tool_started")).toBe(false);
    const failed = await run(api.base, token, { text: "Trigger provider failure" });
    expect(failed.all).toContainEqual(
      expect.objectContaining({
        type: "error",
        payload: { error: expect.objectContaining({ code: "PROVIDER_UNAVAILABLE" }) },
      }),
    );
    expect(failed.done).toMatchObject({ outcome: "failed", prompt: null });
  } finally {
    await api.stop();
  }
});

async function bridge(
  intercept: (
    toolName: string | undefined,
    response: Response,
    res: ServerResponse,
  ) => Promise<boolean>,
) {
  async function forward(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const forwarded = await fetch(`${db.base}/mcp`, {
      method: "POST",
      headers: Object.fromEntries(
        Object.entries(req.headers).filter(
          ([name, value]) => name !== "host" && typeof value === "string",
        ),
      ) as Record<string, string>,
      body,
    });
    const name = JSON.parse(body.toString())?.params?.name;
    if (await intercept(name, forwarded, res)) return;
    const result = await forwarded.text();
    res.writeHead(forwarded.status, {
      "Content-Type": forwarded.headers.get("content-type") ?? "application/json",
    });
    res.end(result);
  }
  const proxy = createServer((req, res) => {
    void forward(req, res).catch(() => res.destroy());
  }).listen(0, "127.0.0.1");
  await once(proxy, "listening");
  return proxy;
}

function fallbackForLostResponse() {
  const providers: string[] = [];
  const fallback = productionProviderFromEnv(
    db.runtime,
    productionRouteEnv,
    async (url, options) => {
      const model = requestedModel(url);
      providers.push(model);
      if (model !== productionModelOrder.at(-1)) {
        return new Response(null, { status: 503 });
      }
      const body = JSON.parse(String(options?.body));
      const { text, context } = JSON.parse(body.messages[1].content);
      const result = await scripted.interpret(text, context, new AbortController().signal);
      return Response.json({ choices: [{ message: { content: JSON.stringify(result) } }] });
    },
    () => {},
  );
  return { fallback, providers };
}

it("recovers a committed edit when its MCP response is lost without resubmitting it", async () => {
  const proxy = await bridge(async (toolName, response, res) => {
    if (toolName === "update_cart_item") {
      await response.body?.cancel();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"invalid":true}');
      return true;
    }
    return false;
  });
  const { fallback, providers } = fallbackForLostResponse();
  const api = await start(fallback, `${serverBase(proxy)}/mcp`);
  try {
    const token = await mint(db.base);
    await seedCart(token, "D0001");
    const edit = await run(api.base, token, { text: "Make it two" });
    expect(edit.done).toMatchObject({ outcome: "unknown", prompt: null });
    const legacyCart = await (await rest(db.base, token, "/cart")).json();
    expect(legacyCart.items[0].quantity).toBe(2);
    const repeated = await post(api.base, token, {
      requestId: edit.requestId,
      text: "Make it two",
    });
    expect(await repeated.json()).toMatchObject({ error: { code: "TURN_ALREADY_ACCEPTED" } });
    const receipt = chat.Lookup.parse(
      await (await get(api.base, token, `requests/${edit.requestId}`)).json(),
    );
    const recovered = chat.Conversation.parse(
      await (await get(api.base, token, receipt.conversationId)).json(),
    );
    expect(
      recovered.turns[0]?.traces.filter((trace) => trace.tool === "update_cart_item"),
    ).toHaveLength(1);
    expect(providers).toEqual(productionModelOrder);
  } finally {
    await api.stop();
    await close(proxy);
  }
});

it.each([35_000, 68_000])(
  "requires a fresh approval after decline or expiry with a %i ms lease",
  async (turnLeaseMs) => {
    const api = await start({ ...scripted, turnLeaseMs });
    try {
      const token = await mint(db.base);
      const added = await run(api.base, token, {
        text: "Add two Mysore Masala Dosa from Chaat Hub 1",
      });
      expect(added.done.prompt).toMatchObject({
        kind: "first",
        restaurant: { id: "R001" },
        preview: { cart: { items: [{ dish: { id: "D0001" }, quantity: 2 }] } },
      });
      const preview = added.done.prompt;
      if (preview?.kind !== "first") throw new Error("No initial checkout");
      const declined = await run(api.base, token, {
        ...reply(added.done),
        text: "",
        action: { kind: "decline" },
      });
      expect(declined.done).toMatchObject({ state: "Editing", prompt: null });
      const staleYes = await post(api.base, token, {
        ...reply(added.done),
        requestId: randomUUID(),
        text: "yes",
      });
      expect(staleYes.status).toBe(409);
      const reviewed = await run(api.base, token, {
        ...reply(declined.done),
        text: "",
        action: {
          kind: "review",
          cartVersion: preview.preview.cart.version,
        },
      });
      const fresh = reviewed.done.prompt;
      if (fresh?.kind !== "first") throw new Error("No fresh checkout");
      await db.migration.query(
        "UPDATE twiggy.confirmations SET created_at=clock_timestamp()-interval '5 minutes',expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
        [fresh.preview.confirmationId],
      );
      const restored = chat.Conversation.parse(
        await (await get(api.base, token, reviewed.done.conversationId)).json(),
      );
      expect(restored).toMatchObject({
        state: "Editing",
        prompt: null,
        version: reviewed.done.version + 1,
      });
      expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(0);
    } finally {
      await api.stop();
    }
  },
);

it("rejects a selected dish that gains a restricted allergen after recommendation", async () => {
  const api = await start();
  try {
    const token = await mint(db.base, { allergens: ["peanut"] });
    const recommendation = await run(api.base, token, { text: "Find vegetarian food" });
    const prompt = recommendation.done.prompt;
    if (prompt?.kind !== "recommend" || !prompt.candidates[0]) throw new Error("No options");
    const dishId = prompt.candidates[0].dish.id;
    await db.migration.query(
      "UPDATE twiggy.dishes SET allergens=array_append(allergens,'peanut') WHERE id=$1",
      [dishId],
    );
    try {
      const selected = await run(api.base, token, {
        ...reply(recommendation.done),
        text: "",
        action: { kind: "select", dishId, quantity: 1, cartVersion: prompt.cartVersion },
      });
      expect(selected.all).toContainEqual(
        expect.objectContaining({
          type: "tool_finished",
          payload: expect.objectContaining({
            tool: "add_to_cart",
            ok: false,
            code: "ALLERGEN_CONFLICT",
          }),
        }),
      );
      expect(selected.done).toMatchObject({ outcome: "failed", prompt: null });
      expect((await (await rest(db.base, token, "/cart")).json()).items).toEqual([]);
    } finally {
      await db.migration.query(
        "UPDATE twiggy.dishes SET allergens=array_remove(allergens,'peanut') WHERE id=$1",
        [dishId],
      );
    }
  } finally {
    await api.stop();
  }
});

it("streams make-two and same-merchant milder swap edits with fresh references", async () => {
  const api = await start();
  try {
    const token = await mint(db.base, { city: "Hyderabad" });
    await seedCart(token, "D0079");
    const first = await run(api.base, token, { text: "Make it two" });
    const swap = await run(api.base, token, {
      ...reply(first.done),
      text: "Swap the paneer for something less spicy",
    });
    expect(first.done.prompt).toMatchObject({
      kind: "first",
      preview: { cart: { items: [{ quantity: 2, dish: { id: "D0079" } }] } },
    });
    expect(swap.done.prompt).toMatchObject({
      kind: "first",
      preview: { cart: { items: [{ quantity: 2, dish: { restaurantId: "R004" } }] } },
    });
    expect(swap.done.prompt?.ref).not.toBe(first.done.prompt?.ref);
    if (swap.done.prompt?.kind !== "first") throw new Error("Missing review");
    expect(swap.done.prompt.preview.cart.items[0]?.dish.spiceLevel).toBeLessThan(4);
  } finally {
    await api.stop();
  }
});

it("holds a stalled provider to ten seconds and completes with a non-actionable failure", async () => {
  const api = await start({
    ...scripted,
    async interpret() {
      return new Promise(() => {});
    },
  });
  try {
    const token = await mint(db.base);
    const result = await run(api.base, token, { text: "Find food" });
    expect(result.all).toContainEqual(
      expect.objectContaining({
        type: "error",
        payload: { error: expect.objectContaining({ code: "PROVIDER_UNAVAILABLE" }) },
      }),
    );
    expect(result.done).toMatchObject({ outcome: "failed", prompt: null });
    expect(result.all.some((frame) => frame.type === "tool_started")).toBe(false);
  } finally {
    await api.stop();
  }
}, 14000);

it("treats exactly ₹2,000 as a single approval", async () => {
  const api = await start();
  try {
    const city = (
      await db.runtime.query("SELECT city FROM twiggy.serving_restaurants WHERE id='R023'")
    ).rows[0]?.city;
    const token = await mint(db.base, { city });
    await seedCart(token, "D0559", 20);
    const first = await run(api.base, token, { text: "Make it twenty" });
    expect(first.done.prompt).toMatchObject({
      kind: "first",
      preview: { requiresExtra: false, cart: { totalPaise: 200000 } },
    });
    const result = await run(api.base, token, { ...reply(first.done), text: "yes" });
    expect(result.done).toMatchObject({ outcome: "done", state: "Tracking", prompt: null });
    expect(result.all.filter((frame) => frame.type === "order")).toHaveLength(1);
  } finally {
    await api.stop();
  }
});

it.each([35_000, 68_000])(
  "reconciles an uncertain placement once with a %i ms lease",
  async (turnLeaseMs) => {
    const proxy = await bridge(async (name, response, res) => {
      if (name !== "place_order") return false;
      await response.body?.cancel();
      res.destroy();
      return true;
    });
    const { fallback, providers } = fallbackForLostResponse();
    const api = await start({ ...fallback, turnLeaseMs }, `${serverBase(proxy)}/mcp`);
    try {
      const token = await mint(db.base);
      await seedCart(token, "D0001", 5);
      const review = await run(api.base, token, { text: "Make it six" });
      expect(review.done.prompt).toMatchObject({ kind: "first", preview: { requiresExtra: true } });
      const extra = await run(api.base, token, { ...reply(review.done), text: "yes" });
      expect(extra.done.prompt).toMatchObject({ kind: "extra" });
      expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(0);
      const placed = await run(api.base, token, { ...reply(extra.done), text: "yes" });
      expect(placed.done).toMatchObject({ state: "Tracking", outcome: "unknown", prompt: null });
      const orders = (await (await rest(db.base, token, "/orders")).json()).orders;
      expect(orders).toHaveLength(1);
      const recovered = chat.Conversation.parse(
        await (await get(api.base, token, placed.done.conversationId)).json(),
      );
      expect(recovered.turns.at(-1)).toMatchObject({ orderId: orders[0].id, status: "unknown" });
      const again = await post(api.base, token, {
        ...reply(extra.done),
        requestId: placed.requestId,
        text: "yes",
      });
      expect(await again.json()).toMatchObject({ error: { code: "TURN_ALREADY_ACCEPTED" } });
      expect((await (await rest(db.base, token, "/orders")).json()).orders).toHaveLength(1);
      expect(providers).toEqual(productionModelOrder);
    } finally {
      await api.stop();
      await close(proxy);
    }
  },
);

it("times out a stalled MCP read and spends its single retry on a fresh invocation", async () => {
  let reads = 0;
  const proxy = await bridge(async (name) => {
    if (name === "view_cart" && ++reads === 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 4400));
    }
    return false;
  });
  const api = await start(scripted, `${serverBase(proxy)}/mcp`);
  try {
    const token = await mint(db.base);
    const result = await run(api.base, token, { text: "Find vegetarian food" });
    expect(result.done).toMatchObject({ state: "Browse", outcome: "done" });
    expect(reads).toBe(2);
    expect(
      result.all.filter(
        (frame) => frame.type === "tool_started" && frame.payload.tool === "view_cart",
      ),
    ).toHaveLength(2);
  } finally {
    await api.stop();
    await close(proxy);
  }
}, 12000);

it("keeps UTF-8 SSE fields intact across separate writes and recovers an interrupted committed edit", async () => {
  const api = await start();
  const proxy = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const upstream = await fetch(`${api.base}/api/chat/turns`, {
        method: "POST",
        headers: {
          Authorization: req.headers.authorization ?? "",
          "X-Eval-Runner-Secret": secret,
          "Content-Type": "application/json",
        },
        body: Buffer.concat(chunks),
      });
      res.socket?.setNoDelay(true);
      const raw = Buffer.from(await upstream.arrayBuffer());
      const nonAscii = raw.findIndex((value) => value > 127);
      expect(nonAscii).toBeGreaterThan(0);
      res.writeHead(upstream.status, {
        "Content-Type": upstream.headers.get("content-type") ?? "",
      });
      res.write(raw.subarray(0, nonAscii + 1));
      await new Promise((resolve) => setTimeout(resolve, 20));
      res.end(raw.subarray(nonAscii + 1));
    })().catch(() => res.destroy());
  }).listen(0, "127.0.0.1");
  await once(proxy, "listening");
  try {
    const token = await mint(db.base);
    const split = await run(serverBase(proxy), token, { text: "Find food without sesame" }, true);
    expect(split.done.prompt).toMatchObject({
      kind: "clarify",
      text: expect.stringContaining("catalogue’s"),
    });
    await seedCart(token, "D0001");
    const requestId = randomUUID();
    const abort = new AbortController();
    const response = await post(
      api.base,
      token,
      { requestId, text: "Make it two" },
      { signal: abort.signal },
    );
    for await (const frame of frames(response)) {
      if (frame.type === "cart") {
        expect(frame.payload.cart.items[0]?.quantity).toBe(2);
        abort.abort();
        break;
      }
    }
    const receipt = chat.Lookup.parse(
      await (await get(api.base, token, `requests/${requestId}`)).json(),
    );
    await expect
      .poll(async () => {
        const conversation = chat.Conversation.parse(
          await (await get(api.base, token, receipt.conversationId)).json(),
        );
        return conversation.turns.at(-1)?.status;
      })
      .not.toBe("pending");
    const duplicate = await post(api.base, token, { requestId, text: "Make it two" });
    expect(await duplicate.json()).toMatchObject({ error: { code: "TURN_ALREADY_ACCEPTED" } });
    const ingress = await db.runtime.query(
      "SELECT count(*)::int AS count FROM twiggy.calls WHERE turn_id=$1 AND tool='update_cart_item'",
      [receipt.turnId],
    );
    expect(ingress.rows[0]?.count).toBe(1);
  } finally {
    await api.stop();
    await close(proxy);
  }
});
