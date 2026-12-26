import { beforeEach, expect, it, vi } from "vitest";
import { validateIntent } from "../../apps/server/src/genie/intent.ts";
import {
  orderedProviderFromEnv,
  productionProviderFromEnv,
  providerFromEnv,
} from "../../apps/server/src/genie/provider.ts";
import { fixture } from "../mcp/fixture.ts";
import { orderedModels, providerEnv, requestedModel, routeEnv } from "./provider-config.ts";

const db = fixture();
const context = { state: "Ready", dishes: [], question: null };
const signal = () => new AbortController().signal;
const browse = {
  intent: "browse",
  dish: null,
  restaurant: null,
  cuisine: null,
  preference: "none",
};
const isGemini = (url: string | URL | Request) =>
  String(url).includes("generativelanguage.googleapis.com");
const google = (proposal: unknown = browse, modelVersion = "gemini-3.5-flash-lite") =>
  Response.json({
    modelVersion,
    candidates: [
      { content: { parts: [{ text: JSON.stringify(proposal) }] }, finishReason: "STOP" },
    ],
  });
const groq = (proposal: unknown = browse) =>
  Response.json({
    model: "openai/gpt-oss-120b",
    choices: [{ message: { content: JSON.stringify(proposal) } }],
  });

beforeEach(async () => {
  await db.migration.query("DELETE FROM twiggy.genie_model_backoff");
  await db.migration.query("DELETE FROM twiggy.genie_model_daily_usage");
  await db.migration.query("DELETE FROM twiggy.genie_provider_daily_usage");
  await db.migration.query("DELETE FROM twiggy.genie_daily_usage");
});

it("uses Gemini alone and reports the returned model for a valid proposal", async () => {
  const events: unknown[] = [];
  const provider = productionProviderFromEnv(
    db.runtime,
    providerEnv,
    async (url) => {
      expect(isGemini(url)).toBe(true);
      return google();
    },
    (event) => events.push(event),
  );
  await expect(provider.interpret("Find noodles", context, signal())).resolves.toEqual(browse);
  expect(events).toEqual([
    expect.objectContaining({
      provider: "gemini",
      returnedModel: "gemini-3.5-flash-lite",
      status: 200,
      failure: null,
    }),
  ]);
  expect(JSON.stringify(events)).not.toContain("inert-gemini-key");
});

it.each([429, 503, 0])(
  "uses one Groq fallback for a recoverable primary failure (%s)",
  async (status) => {
    const events: Parameters<NonNullable<Parameters<typeof productionProviderFromEnv>[3]>>[0][] =
      [];
    const provider = productionProviderFromEnv(
      db.runtime,
      providerEnv,
      async (url, options) => {
        const body = JSON.parse(String(options?.body));
        if (isGemini(url)) {
          expect(JSON.parse(body.contents[0].parts[0].text)).toEqual({
            text: "Find noodles",
            context,
          });
          if (!status) throw new TypeError("fixture transport fault");
          return new Response(null, { status });
        }
        expect(body).toMatchObject({
          model: "openai/gpt-oss-120b",
          reasoning_effort: "low",
          include_reasoning: false,
          response_format: { json_schema: { strict: true } },
        });
        expect(JSON.parse(body.messages[1].content)).toEqual({ text: "Find noodles", context });
        return groq();
      },
      (event) => events.push(event),
    );
    await expect(provider.interpret("Find noodles", context, signal())).resolves.toEqual(browse);
    expect(events).toHaveLength(2);
    const first = events[0];
    expect(first?.failure).toBe(
      status === 429 ? "rate-limit" : status ? "provider-unavailable" : "network",
    );
    expect(events[1]).toMatchObject({
      provider: "groq",
      requestId: first?.requestId,
      fallbackReason: first?.failure,
      failure: null,
    });
  },
);

it("fails cleanly when both configured providers are unavailable", async () => {
  let attempts = 0;
  const provider = productionProviderFromEnv(
    db.runtime,
    providerEnv,
    async () => {
      attempts++;
      return new Response(null, { status: 503 });
    },
    () => {},
  );
  await expect(provider.interpret("Find noodles", context, signal())).rejects.toMatchObject({
    code: "PROVIDER_UNAVAILABLE",
  });
  expect(attempts).toBe(2);
});

it.each(["invalid structure", "provider refusal", "unexpected serving model"])(
  "does not use fallback for %s",
  async (reason) => {
    let attempts = 0;
    const provider = productionProviderFromEnv(
      db.runtime,
      providerEnv,
      async () => {
        attempts++;
        if (reason === "invalid structure") return google({ ...browse, approve: true });
        if (reason === "provider refusal")
          return Response.json({ promptFeedback: { blockReason: "SAFETY" } });
        return google(browse, "unexpected-model");
      },
      () => {},
    );
    await expect(provider.interpret("Find noodles", context, signal())).rejects.toMatchObject({
      code: "PROVIDER_UNAVAILABLE",
    });
    expect(attempts).toBe(1);
  },
);

it("preserves a successful primary span repair only for a unique exact mention", async () => {
  const provider = productionProviderFromEnv(
    db.runtime,
    providerEnv,
    async () =>
      google({
        ...browse,
        intent: "order",
        dish: { start: 0, end: 6, text: "paneer" },
      }),
    () => {},
  );
  const corrected = await provider.interpret("Order paneer", context, signal());
  expect(corrected).toMatchObject({ dish: { start: 6, end: 12, text: "paneer" } });
  expect(validateIntent(corrected, "Order paneer")).toHaveProperty("intent", "order");
  const absent = await provider.interpret("Order noodles", context, signal());
  expect(validateIntent(absent, "Order noodles")).toHaveProperty("question");
  const ambiguous = await provider.interpret("Order paneer or paneer", context, signal());
  expect(validateIntent(ambiguous, "Order paneer or paneer")).toHaveProperty("question");
});

it("uses independent request caps and keeps the shared reservation exact", async () => {
  const called: string[] = [];
  const provider = productionProviderFromEnv(
    db.runtime,
    {
      ...providerEnv,
      CHAT_PROVIDER_DAILY_REQUEST_CAP: "1",
      CHAT_FALLBACK_DAILY_REQUEST_CAP: "1",
    },
    async (url) => {
      called.push(isGemini(url) ? "gemini" : "groq");
      return isGemini(url) ? google() : groq();
    },
    () => {},
  );
  await provider.interpret("Find noodles", context, signal());
  await provider.interpret("Find noodles", context, signal());
  await expect(provider.interpret("Find noodles", context, signal())).rejects.toMatchObject({
    code: "PROVIDER_BUDGET_EXCEEDED",
  });
  expect(called).toEqual(["gemini", "groq"]);
  expect(
    (
      await db.runtime.query(
        "SELECT provider,requests::int FROM twiggy.genie_provider_daily_usage ORDER BY provider",
      )
    ).rows,
  ).toEqual([
    { provider: "gemini", requests: 1 },
    { provider: "groq", requests: 1 },
  ]);
  const { rows } = await db.runtime.query(
    "SELECT tokens = (SELECT sum(tokens) FROM twiggy.genie_provider_daily_usage) AS matches FROM twiggy.genie_daily_usage",
  );
  expect(rows).toEqual([{ matches: true }]);
});

it("does not dispatch either provider when the shared spend limit is exhausted", async () => {
  let attempts = 0;
  const provider = productionProviderFromEnv(
    db.runtime,
    { ...providerEnv, CHAT_DAILY_SPEND_MICROUSD: "1" },
    async () => {
      attempts++;
      return google();
    },
    () => {},
  );
  await expect(provider.interpret("Find noodles", context, signal())).rejects.toMatchObject({
    code: "PROVIDER_BUDGET_EXCEEDED",
  });
  expect(attempts).toBe(0);
});

it("explicit cancellation fences fallback even if the primary request was dispatched", async () => {
  const controller = new AbortController();
  let attempts = 0;
  const provider = productionProviderFromEnv(
    db.runtime,
    providerEnv,
    async () => {
      attempts++;
      controller.abort();
      return new Response(null, { status: 503 });
    },
    () => {},
  );
  await expect(
    provider.interpret("Find noodles", context, controller.signal),
  ).rejects.toMatchObject({
    code: "PROVIDER_UNAVAILABLE",
  });
  expect(attempts).toBe(1);
});

it("requires explicit production primary and fallback configuration", () => {
  expect(() => productionProviderFromEnv(db.runtime, { ...providerEnv, GROQ_API_KEY: "" })).toThrow(
    "Invalid Genie provider configuration",
  );
  expect(() =>
    productionProviderFromEnv(db.runtime, { ...providerEnv, MODEL_FALLBACK_PROVIDER: "" }),
  ).toThrow("Genie requires Gemini primary and Groq fallback");
});

it.each([0, 1, 2, 3, 4])(
  "bounds the ordered route with %i unavailable models",
  async (unavailable) => {
    const traced: { model?: string; fallbackReason?: string | null }[] = [];
    const payloads: unknown[] = [];
    const provider = orderedProviderFromEnv(
      db.runtime,
      routeEnv,
      async (url, options) => {
        const model = requestedModel(url);
        const body = JSON.parse(String(options?.body));
        payloads.push(JSON.parse(body.contents?.[0].parts[0].text ?? body.messages[1].content));
        if (model.startsWith("gemini")) {
          expect(body.generationConfig).toMatchObject({
            thinkingConfig: { thinkingLevel: model.endsWith("flash-lite") ? "MINIMAL" : "LOW" },
            responseMimeType: "application/json",
            responseJsonSchema: { additionalProperties: false },
          });
        }
        if (payloads.length <= unavailable) return new Response(null, { status: 503 });
        return isGemini(url) ? google(browse, model) : groq();
      },
      (event) => traced.push(event),
    );
    const result = provider.interpret("Find noodles", context, signal());
    if (unavailable === 4)
      await expect(result).rejects.toHaveProperty("code", "PROVIDER_UNAVAILABLE");
    else await expect(result).resolves.toEqual(browse);
    expect(traced.map(({ model }) => model)).toEqual(orderedModels.slice(0, unavailable + 1));
    expect(
      traced.slice(1).every(({ fallbackReason }) => fallbackReason === "provider-unavailable"),
    ).toBe(true);
    expect(payloads).toEqual(payloads.map(() => ({ text: "Find noodles", context })));
  },
);

it("rolls back denied model reservations and honors the combined Gemini provider cap", async () => {
  const called: string[] = [];
  const provider = orderedProviderFromEnv(
    db.runtime,
    {
      ...routeEnv,
      CHAT_MODEL_GEMINI_4_HYDROGEN_DAILY_REQUEST_CAP: "1",
      CHAT_GEMINI_DAILY_REQUEST_CAP: "2",
    },
    async (url) => {
      const model = requestedModel(url);
      called.push(model);
      return isGemini(url) ? google(browse, model) : groq();
    },
    () => {},
  );
  for (let i = 0; i < 3; i++) await provider.interpret("Find noodles", context, signal());
  expect(called).toEqual([orderedModels[0], orderedModels[1], orderedModels[3]]);
  const counts = await db.runtime.query(
    "SELECT model,requests::int FROM twiggy.genie_model_daily_usage ORDER BY model",
  );
  expect(counts.rows).toEqual(called.map((model) => ({ model, requests: 1 })));
  expect(
    (
      await db.runtime.query(
        "SELECT tokens = (SELECT sum(tokens) FROM twiggy.genie_model_daily_usage) AS matches FROM twiggy.genie_daily_usage",
      )
    ).rows,
  ).toEqual([{ matches: true }]);
});

it("persists an upstream cooldown across provider instances and skips the blocked model", async () => {
  const called: string[] = [];
  const fetcher: typeof fetch = async (url) => {
    const model = requestedModel(url);
    called.push(model);
    return model === orderedModels[0]
      ? new Response(null, { status: 429, headers: { "Retry-After": "120" } })
      : google(browse, model);
  };
  for (let i = 0; i < 2; i++) {
    const provider = orderedProviderFromEnv(db.runtime, routeEnv, fetcher, () => {});
    await provider.interpret("Find noodles", context, signal());
  }
  expect(called).toEqual([orderedModels[0], orderedModels[1], orderedModels[1]]);
});

it("moves past a model returned as unavailable by the endpoint", async () => {
  const called: string[] = [];
  const provider = orderedProviderFromEnv(
    db.runtime,
    routeEnv,
    async (url) => {
      const model = requestedModel(url);
      called.push(model);
      return called.length === 1 ? new Response(null, { status: 404 }) : google(browse, model);
    },
    () => {},
  );
  await expect(provider.interpret("Find noodles", context, signal())).resolves.toEqual(browse);
  expect(called).toEqual(orderedModels.slice(0, 2));
});

it("requires the selected production pair and rejects a lower primary thinking level", () => {
  expect(() => productionProviderFromEnv(db.runtime, routeEnv)).toThrow(
    /Flash-Lite followed by Groq/,
  );
  expect(() =>
    productionProviderFromEnv(db.runtime, {
      ...providerEnv,
      CHAT_MODEL_GEMINI_3_5_FLASH_LITE_THINKING_LEVEL: "MINIMAL",
    }),
  ).toThrow(/thinking level/);
});

it("lets a production HIGH request outlast the old deadline and bounds its fallback", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const attempts: string[] = [];
  try {
    const provider = productionProviderFromEnv(
      db.runtime,
      providerEnv,
      async (url, options) => {
        attempts.push(requestedModel(url));
        if (!isGemini(url)) return groq();
        expect(JSON.parse(String(options?.body)).generationConfig).toMatchObject({
          maxOutputTokens: 4096,
          thinkingConfig: { thinkingLevel: "HIGH" },
        });
        await new Promise((resolve) => setTimeout(resolve, 4400));
        options?.signal?.throwIfAborted();
        return new Response(null, { status: 503 });
      },
      () => {},
    );
    expect(provider).toMatchObject({ proposalTimeoutMs: 32_000, turnLeaseMs: 68_000 });
    await expect(provider.interpret("Find noodles", context, signal())).resolves.toEqual(browse);
    expect(attempts).toEqual(["gemini-3.5-flash-lite", "openai/gpt-oss-120b"]);
    expect(timeout).toHaveBeenCalledWith(22_000);
    expect(timeout).toHaveBeenCalledWith(4300);
  } finally {
    timeout.mockRestore();
  }
}, 10_000);

it.each([false, true])(
  "reserves HIGH token bounds and rejects usage above a bound (%s)",
  async (overrun) => {
    const record = vi.fn();
    const provider = providerFromEnv(
      db.runtime,
      providerEnv,
      async (url, options) => {
        expect(requestedModel(url)).toBe("gemini-3.5-flash-lite");
        const body = JSON.parse(String(options?.body));
        expect(body.generationConfig).toMatchObject({
          maxOutputTokens: 4096,
          thinkingConfig: { thinkingLevel: "HIGH" },
          responseMimeType: "application/json",
          responseJsonSchema: { additionalProperties: false },
        });
        expect(body.generationConfig.thinkingConfig).not.toHaveProperty("thinkingBudget");
        const response = await google().json();
        return Response.json({
          ...response,
          usageMetadata: {
            promptTokenCount: 180,
            candidatesTokenCount: 80,
            thoughtsTokenCount: overrun ? 4050 : 300,
            totalTokenCount: overrun ? 4310 : 560,
          },
        });
      },
      {
        beforeRequest: async () => {},
        dispatch: () => {},
        record,
        budgetDenied: () => {},
      },
      false,
      true,
    );
    expect(provider).toMatchObject({ proposalTimeoutMs: 32000, turnLeaseMs: 68000 });
    const result = provider?.interpret("Find noodles", context, signal());
    if (overrun) await expect(result).rejects.toMatchObject({ reason: "usage-limit" });
    else await expect(result).resolves.toEqual(browse);
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: "interpret",
        reservedTokens: 10096,
        reservedMicroUsd: 12040,
        usageExceeded: overrun,
        usage: {
          input: 180,
          cached: 0,
          output: overrun ? 4130 : 380,
          reasoning: overrun ? 4050 : 300,
        },
      }),
    );
  },
);
