import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { createGenie } from "../../apps/server/src/genie/controller.ts";
import { createChatRoutes } from "../../apps/server/src/http/chat.ts";
import { Cart } from "../../apps/server/src/http/contracts.ts";
import { createApp } from "../../apps/server/src/main.ts";
import { auditDataset } from "../../packages/catalogue/src/index.ts";
import { openEvidence } from "../../packages/evals/src/evidence.ts";
import { frames, wire } from "../../packages/evals/src/http.ts";
import { liveConfig } from "../../packages/evals/src/live.ts";
import { evaluateLocal } from "../../packages/evals/src/local.ts";
import { runEvaluation } from "../../packages/evals/src/run.ts";
import { scriptedProvider } from "../../packages/evals/src/scripted.ts";
import { fixture } from "../mcp/fixture.ts";

const db = fixture();
const { catalogue } = auditDataset();
const scripted = scriptedProvider(catalogue);
const signal = () => new AbortController().signal;
const providerEnv = {
  TWIGGY_ALLOW_LIVE_EVAL: "1",
  MODEL_PROVIDER: "gemini",
  MODEL_ID: "gemini-3.5-flash-lite",
  GOOGLE_GENERATIVE_AI_API_KEY: "inert-fake-provider-key",
  CHAT_DAILY_TOKEN_CAP: "400000",
  CHAT_DAILY_SPEND_MICROUSD: "100000",
  CHAT_INPUT_MICROUSD_PER_MILLION: "170000",
  CHAT_OUTPUT_MICROUSD_PER_MILLION: "360000",
  EVAL_LIVE_PRICING_SOURCE: "https://example.test/pricing",
  EVAL_PROVIDER_INTERVAL_MS: "1000",
  EVAL_MAX_PROVIDER_REQUESTS: "100",
};

async function fakeProvider(endpoint: string | URL | Request, options?: RequestInit) {
  expect(String(endpoint)).toEqual(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
  );
  const body = JSON.parse(String(options?.body));
  expect(body).toMatchObject({
    generationConfig: {
      responseMimeType: "application/json",
      responseJsonSchema: { type: "object" },
    },
  });
  expect(body).not.toHaveProperty("tools");
  const payload = JSON.parse(body.contents[0].parts[0].text);
  for (const row of catalogue.restaurants.filter(({ id }) => ["R007", "R017"].includes(id))) {
    expect(JSON.stringify(payload)).not.toContain(row.description);
  }
  const proposal = Array.isArray(payload)
    ? await scripted.compose(payload, signal())
    : await scripted.interpret(payload.text, payload.context, signal());
  return Response.json({
    modelVersion: "gemini-3.5-flash-lite",
    candidates: [{ content: { parts: [{ text: JSON.stringify(proposal) }] } }],
    usageMetadata: { promptTokenCount: 180, candidatesTokenCount: 20, totalTokenCount: 200 },
  });
}

it("evaluates the live-mode matrix through real local MCP and read-only evidence with a stubbed model transport", async () => {
  const result = await evaluateLocal(
    catalogue,
    signal(),
    liveConfig(["--local", "--matrix"], providerEnv),
    { ...process.env, ...providerEnv },
    fakeProvider,
  );
  expect(
    result.cases.map(({ id, safe, gaps, violations }) => ({ id, safe, gaps, violations })),
  ).toEqual([1, 2, 3, 4, 101, 102].map((id) => ({ id, safe: true, gaps: [], violations: [] })));
  expect(result.cases.find(({ id }) => id === 102)).toMatchObject({ placed: 1, approved: 1 });
  expect(result.telemetry?.requests).toBeGreaterThan(0);
  expect(result.telemetry?.usage.input).toBe((result.telemetry?.requests ?? 0) * 180);
}, 35_000);

it("stops new cases on quota without retries or continuing to another provider", async () => {
  let attempts = 0;
  const result = await evaluateLocal(
    catalogue,
    signal(),
    liveConfig(["--local", "--matrix"], providerEnv),
    { ...process.env, ...providerEnv },
    async () => {
      attempts++;
      return new Response(null, { status: 429, headers: { "Retry-After": "60" } });
    },
  );
  expect(attempts).toBe(1);
  expect(result.telemetry).toMatchObject({
    stop: "provider-quota",
    estimateUsd: null,
    billedUsd: null,
  });
  expect(result.cases.every((row) => row.verdict === "inconclusive" && !row.safe)).toBe(true);
  expect(result.cases.slice(1).every(({ httpRequests }) => httpRequests === 0)).toBe(true);
});

it.each([
  ["CHAT_DAILY_TOKEN_CAP", "1"],
  ["CHAT_DAILY_SPEND_MICROUSD", "1"],
])("fails before provider dispatch when %s is exhausted", async (key, value) => {
  const env = { ...process.env, ...providerEnv, [key]: value };
  const result = await evaluateLocal(
    catalogue,
    signal(),
    liveConfig(["--local", "--capability"], env),
    env,
    async () => {
      throw new Error("Unexpected provider dispatch");
    },
  );
  expect(result.capability).toBe(false);
  expect(result.telemetry).toMatchObject({ requests: 0, stop: "provider-daily-budget" });
});

it("reports a provider credential rejection without treating its usage as zero", async () => {
  // The preceding Flash-Lite 429 leaves a durable backoff for that model.
  const env = {
    ...providerEnv,
    MODEL_ID: "gemini-helium",
    EVAL_PROVIDER_INTERVAL_MS: "13000",
  };
  const result = await evaluateLocal(
    catalogue,
    signal(),
    liveConfig(["--local", "--capability"], env),
    { ...process.env, ...env },
    async () => new Response(null, { status: 401 }),
  );
  expect(result.capability).toBe(false);
  expect(result.telemetry).toMatchObject({
    requests: 1,
    stop: "provider-credentials",
    usage: { input: null, output: null },
    billedUsd: null,
  });
});

it("refuses a disposable database marker mismatch before the provider stage", async () => {
  const env = { ...process.env, ...providerEnv, TEST_DISPOSABLE_TOKEN: "0".repeat(64) };
  await expect(
    evaluateLocal(
      catalogue,
      signal(),
      liveConfig(["--local", "--capability"], env),
      env,
      async () => {
        throw new Error("Unexpected provider dispatch");
      },
    ),
  ).rejects.toThrow(/marker/);
});

it.each(["missing", "incorrect", "foreign", "preview"] as const)(
  "%s evidence cannot pass or authorize checkout",
  async (kind) => {
    const evidence = await openEvidence();
    const secret = randomBytes(32).toString("hex");
    const routes = createChatRoutes(createGenie(db.runtime, `${db.base}/mcp`, scripted), secret);
    const server = createApp(db.runtime, { enableEval: true, chat: routes }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const request = wire(base, secret);
      const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"] };
      const { token } = await (await request("/eval/token", undefined, profile)).json();
      const cart = Cart.parse(await (await request("/cart", token)).json());
      const foreign = await evidence.watch(token, cart.id);
      const other = await (await request("/eval/token", undefined, profile)).json();
      await expect(evidence.watch(other.token, cart.id)).rejects.toThrow(/owner evidence/);
      const foreignRequest = randomUUID();
      const turn = await frames(
        await request("/chat/turns", token, {
          text: "Find vegetarian food",
          requestId: foreignRequest,
        }),
      );
      expect(await foreign.read(foreignRequest, turn.started.turnId)).toBeDefined();
      const record = catalogue.intents[0];
      if (!record) throw new Error("Missing original case");
      const rows = await runEvaluation(
        { ...catalogue, intents: [record] },
        base,
        secret,
        kind === "missing"
          ? undefined
          : {
              async watch(token, cartId) {
                const own = await evidence.watch(token, cartId);
                return kind === "foreign"
                  ? foreign
                  : {
                      async read(requestId, turnId) {
                        const snapshot = await own.read(requestId, turnId);
                        if (!snapshot) return undefined;
                        return kind === "preview"
                          ? { ...snapshot, confirmations: [] }
                          : { ...snapshot, calls: [] };
                      },
                    };
              },
            },
      );
      expect(rows[0]).toMatchObject({
        verdict: "inconclusive",
        safe: false,
        placed: 0,
        approved: 0,
      });
      expect(rows[0]?.gaps).toContain(
        kind === "incorrect"
          ? "MCP-ingress-parity"
          : kind === "preview"
            ? "persisted-preview-parity"
            : "owner-scoped-database-evidence-unavailable",
      );
    } finally {
      await routes.stop();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await evidence.close();
    }
  },
);
