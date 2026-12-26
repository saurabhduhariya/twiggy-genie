import { describe, expect, it } from "vitest";
import { validateIntent } from "../../../apps/server/src/genie/intent.ts";
import { providerUsage } from "../../../apps/server/src/genie/provider.ts";
import { liveConfig, measureProvider } from "../src/live.ts";

const env = {
  TWIGGY_ALLOW_LIVE_EVAL: "1",
  MODEL_PROVIDER: "gemini",
  MODEL_ID: "gemini-3.5-flash-lite",
  GOOGLE_GENERATIVE_AI_API_KEY: "test-placeholder",
  CHAT_DAILY_TOKEN_CAP: "400000",
  CHAT_DAILY_SPEND_MICROUSD: "100000",
  CHAT_INPUT_MICROUSD_PER_MILLION: "170000",
  CHAT_CACHED_INPUT_MICROUSD_PER_MILLION: "90000",
  CHAT_OUTPUT_MICROUSD_PER_MILLION: "360000",
  EVAL_LIVE_PRICING_SOURCE: "https://example.test/pricing",
  EVAL_PROVIDER_INTERVAL_MS: "1000",
  EVAL_MAX_PROVIDER_REQUESTS: "100",
};

const productionEnv = {
  ...env,
  MODEL_FALLBACK_PROVIDER: "groq",
  MODEL_FALLBACK_ID: "openai/gpt-oss-120b",
  GROQ_API_KEY: "fallback-placeholder",
  CHAT_PROVIDER_DAILY_TOKEN_CAP: "1000000",
  CHAT_PROVIDER_DAILY_REQUEST_CAP: "92",
  CHAT_FALLBACK_DAILY_TOKEN_CAP: "152000",
  CHAT_FALLBACK_DAILY_REQUEST_CAP: "40",
  CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION: "330000",
  CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION: "710000",
  EVAL_FALLBACK_PRICING_SOURCE: "https://example.test/fallback",
  EVAL_PROVIDER_INTERVAL_MS: "7000",
  EVAL_MAX_PROVIDER_REQUESTS: "132",
  EVAL_MAX_FALLBACK_REQUESTS: "40",
};

describe("local evaluation admission", () => {
  it("requires explicit approval, a selected provider and matching credentials", () => {
    expect(() => liveConfig(["--local", "--all"], {})).toThrow(/approval/);
    expect(() =>
      liveConfig(["--local", "--all"], {
        ...env,
        GOOGLE_GENERATIVE_AI_API_KEY: "",
        GROQ_API_KEY: "unused",
      }),
    ).toThrow(/provider configuration/);
    expect(() =>
      liveConfig(["--local", "--all"], { ...env, CHAT_DAILY_SPEND_MICROUSD: "0" }),
    ).toThrow(/SPEND/);
  });

  it("refuses arbitrary HTTP origins and an HTTPS host without verified evidence", () => {
    for (const origin of ["http://example.test", "http://127.0.0.1:3000"]) {
      expect(() => liveConfig(["--all"], { ...env, EVAL_LIVE_ORIGIN: origin })).toThrow(/HTTPS/);
      expect(() => liveConfig(["--local", "--all"], { ...env, EVAL_LIVE_ORIGIN: origin })).toThrow(
        /loopback listeners/,
      );
    }
    expect(() =>
      liveConfig(["--all"], { ...env, EVAL_LIVE_ORIGIN: "https://example.test" }),
    ).toThrow(/collector/);
  });

  it("bounds pacing and the one-request capability stage", () => {
    expect(liveConfig(["--local", "--capability"], env)).toMatchObject({
      requests: 1,
      fallback: false,
    });
    const both = {
      ...env,
      MODEL_FALLBACK_PROVIDER: "groq",
      MODEL_FALLBACK_ID: "openai/gpt-oss-120b",
      GROQ_API_KEY: "fallback-placeholder",
      CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION: "330000",
      CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION: "710000",
      EVAL_FALLBACK_PRICING_SOURCE: "https://example.test/pricing",
    };
    expect(liveConfig(["--local", "--fallback-matrix"], both)).toMatchObject({
      kind: "groq",
      fallback: true,
    });
    expect(liveConfig(["--local", "--all"], both)).toMatchObject({
      kind: "gemini",
      fallback: false,
    });
    expect(() => liveConfig(["--local", "--fallback-all"], both)).toThrow(/stage/);
    expect(() =>
      liveConfig(["--local", "--matrix"], { ...env, EVAL_PROVIDER_INTERVAL_MS: "1" }),
    ).toThrow(/pacing/);
  });

  it("allows targeted matrix diagnostics while protecting the full-run scope", () => {
    expect(
      liveConfig(["--local", "--matrix"], { ...env, EVAL_MATRIX_CASES: "2,102" }),
    ).toMatchObject({ selectedMatrix: [2, 102] });
    expect(() => liveConfig(["--local", "--all"], { ...env, EVAL_MATRIX_CASES: "2" })).toThrow(
      /matrix/,
    );
    expect(
      liveConfig(["--local", "--diagnostic"], { ...env, EVAL_ORIGINAL_CASES: "2,13" }),
    ).toMatchObject({ stage: "diagnostic", selectedOriginals: [2, 13], fallback: false });
    expect(() => liveConfig(["--local", "--all"], { ...env, EVAL_ORIGINAL_CASES: "13" })).toThrow(
      /diagnostics/,
    );
  });

  it("admits the selected production route only for the full original benchmark", () => {
    const args = ["--local", "--all", "--production-route"];
    expect(liveConfig(args, productionEnv)).toMatchObject({
      productionRoute: true,
      model: "gemini-3.5-flash-lite",
      thinkingLevel: "HIGH",
      requests: 132,
      secondary: { model: "openai/gpt-oss-120b", requests: 40, request: { timeoutMs: 4300 } },
    });
    expect(() => liveConfig(["--local", "--matrix", "--production-route"], productionEnv)).toThrow(
      /stage/,
    );
    expect(() => liveConfig(args, { ...productionEnv, EVAL_ORIGINAL_CASES: "22" })).toThrow(
      /diagnostics/,
    );
    expect(() => liveConfig(args, { ...productionEnv, GROQ_API_KEY: "" })).toThrow(
      /provider configuration/,
    );
    expect(() => liveConfig(args, { ...productionEnv, EVAL_MAX_FALLBACK_REQUESTS: "41" })).toThrow(
      /ceilings/,
    );
  });

  it.each(["gemini-4-hydrogen", "gemini-helium"])(
    "bounds the isolated candidate campaign for %s",
    (model) => {
      const candidate = {
        ...env,
        MODEL_ID: model,
        EVAL_PROVIDER_INTERVAL_MS: "13000",
        EVAL_MAX_PROVIDER_REQUESTS: "19",
      };
      expect(liveConfig(["--local", "--matrix"], candidate)).toMatchObject({
        model,
        requests: 19,
        interval: 13000,
        modelRequestCap: 20,
        fallback: false,
      });
      expect(() => liveConfig(["--local", "--all"], candidate)).toThrow();
      expect(() =>
        liveConfig(["--local", "--matrix"], {
          ...candidate,
          EVAL_MAX_PROVIDER_REQUESTS: "20",
        }),
      ).toThrow(/ceiling/);
      expect(() =>
        liveConfig(["--local", "--matrix"], {
          ...candidate,
          EVAL_PROVIDER_INTERVAL_MS: "12000",
        }),
      ).toThrow(/pacing/);
    },
  );
});

const proposal = {
  intent: "browse",
  dish: null,
  restaurant: null,
  cuisine: null,
  preference: "none",
};

it("keeps a named food craving read-only when the model proposes an order", () => {
  const text = "Tomato soup please";
  expect(
    validateIntent(
      { ...proposal, intent: "order", dish: { start: 0, end: 11, text: "Tomato soup" } },
      text,
    ),
  ).toMatchObject({ intent: "browse", dish: "Tomato soup" });
});

it("converts generic dessert references to a cuisine without weakening the budget", () => {
  expect(
    validateIntent(
      { ...proposal, dish: { start: 2, end: 9, text: "dessert" } },
      "A dessert under 200",
    ),
  ).toMatchObject({
    intent: "browse",
    dish: undefined,
    cuisine: "Desserts",
    limits: { max_total: 199.99 },
  });
});

it("browses a grounded constraint request and retains unsupported-allergen clarification", () => {
  const ask = { ...proposal, intent: "clarify" };
  expect(validateIntent(ask, "Vegetarian food without dairy")).toMatchObject({
    intent: "browse",
    limits: { diet: "veg", allergens: ["dairy"] },
  });
  expect(validateIntent(ask, "Vegetarian food without sesame")).toHaveProperty("question");
});

it("recognizes an unambiguous typed quantity despite a redundant model question", () => {
  expect(validateIntent({ ...proposal, intent: "clarify" }, "Make it four servings")).toMatchObject(
    { intent: "quantity", qty: 4, dish: undefined },
  );
  expect(validateIntent({ ...proposal, intent: "clarify" }, "Maybe four")).toHaveProperty(
    "question",
  );
});

it("keeps an explicit diet out of the cuisine filter", () => {
  expect(
    validateIntent(
      { ...proposal, cuisine: { start: 12, end: 22, text: "vegetarian" } },
      "Find a mild vegetarian dinner",
    ),
  ).toMatchObject({ intent: "browse", cuisine: undefined, limits: { diet: "veg", max_spice: 2 } });
});

it("binds an omitted merchant from the typed order clause and refuses conflicting proposals", () => {
  const request = "Order paneer from Saffron Kitchen, not Pine Cafe";
  const proposed = { ...proposal, intent: "order", dish: { start: 6, end: 12, text: "paneer" } };
  expect(validateIntent(proposed, request)).toMatchObject({
    intent: "order",
    restaurant: "saffron kitchen",
  });
  const partial = request.indexOf("Saffron");
  expect(
    validateIntent(
      { ...proposed, restaurant: { start: partial, end: partial + 7, text: "Saffron" } },
      request,
    ),
  ).toMatchObject({ restaurant: "saffron kitchen" });
  const start = request.indexOf("Pine Cafe");
  expect(
    validateIntent(
      { ...proposed, restaurant: { start, end: start + 9, text: "Pine Cafe" } },
      request,
    ),
  ).toHaveProperty("question");
});

describe("provider usage and cost", () => {
  it("accounts for the two serving models and keeps the alternate route available after a primary quota response", async () => {
    const monitor = measureProvider(
      liveConfig(["--local", "--all", "--production-route"], productionEnv),
      new AbortController().signal,
    );
    monitor.selectCase(22);
    const sample = { elapsedMs: 1, reservedTokens: 200, reservedMicroUsd: 100 };
    monitor.record({
      ...sample,
      model: "gemini-3.5-flash-lite",
      status: 429,
      usage: null,
      failure: "rate-limit",
    });
    monitor.budgetDenied("model");
    expect(monitor.stopped()).toBeNull();
    const usage = { input: 100, cached: 0, output: 20, reasoning: 5 };
    monitor.record({
      ...sample,
      model: "gemini-3.5-flash-lite",
      status: 200,
      usage,
      failure: null,
    });
    monitor.record({ ...sample, model: "openai/gpt-oss-120b", status: 200, usage, failure: null });
    const report = monitor.report();
    expect(report.samples.map(({ caseId }) => caseId)).toEqual([22, 22, 22]);
    expect(report.byModel["gemini-3.5-flash-lite"]).toMatchObject({ requests: 2, responses: 1 });
    expect(report.byModel["openai/gpt-oss-120b"]?.knownUsageEstimateUsd).toBeCloseTo(0.0000472, 10);
    expect(report.knownUsageEstimateUsd).toBeCloseTo(0.0000714, 10);
    expect(report.estimateUsd).toBeNull();
  });
  it("counts Gemini reasoning once and cached tokens as a subset of input", () => {
    expect(
      providerUsage(true, {
        usageMetadata: {
          promptTokenCount: 100,
          cachedContentTokenCount: 20,
          candidatesTokenCount: 10,
          thoughtsTokenCount: 5,
          totalTokenCount: 115,
        },
      }),
    ).toEqual({ input: 100, cached: 20, output: 15, reasoning: 5 });
  });

  it("counts Groq reasoning inside completion and leaves missing breakdowns unknown", () => {
    expect(
      providerUsage(false, {
        usage: {
          prompt_tokens: 100,
          completion_tokens: 15,
          total_tokens: 115,
          completion_tokens_details: { reasoning_tokens: 5 },
        },
      }),
    ).toEqual({ input: 100, cached: null, output: 15, reasoning: 5 });
    expect(
      providerUsage(false, {
        usage: {
          prompt_tokens: 100,
          completion_tokens: 15,
          total_tokens: 115,
          prompt_tokens_details: { cached_tokens: 101 },
        },
      }),
    ).toBeNull();
  });

  it("reports list estimated cost, never claims free or invoiced charges", () => {
    const monitor = measureProvider(
      liveConfig(["--local", "--all"], env),
      new AbortController().signal,
    );
    monitor.record({
      status: 200,
      elapsedMs: 1,
      reservedTokens: 200,
      reservedMicroUsd: 30,
      usage: { input: 100, cached: 20, output: 15, reasoning: 5 },
    });
    expect(monitor.report().estimateUsd).toBeCloseTo(0.0000208, 10);
    expect(monitor.report()).toMatchObject({ billedUsd: null, estimateKind: "list-price" });
    monitor.record({
      status: 502,
      elapsedMs: 1,
      reservedTokens: 200,
      reservedMicroUsd: 30,
      usage: null,
    });
    expect(monitor.report()).toMatchObject({
      estimateUsd: null,
      billedUsd: null,
      requestsWithUsage: 1,
      usage: { input: null, output: null },
    });
  });

  it("cancels a queued request without dispatching it", async () => {
    const run = new AbortController();
    const monitor = measureProvider(liveConfig(["--local", "--all"], env), run.signal);
    monitor.dispatch();
    monitor.record({
      status: 200,
      elapsedMs: 1,
      reservedTokens: 200,
      reservedMicroUsd: 30,
      usage: null,
    });
    const waiting = monitor.beforeRequest(new AbortController().signal);
    run.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    expect(monitor.report().requests).toBe(1);
  });
});

it("treats a narrowed plural order target as a read-only availability check", () => {
  const text = "Order six chocolate cakes for the party";
  const dish = "chocolate cake";
  const start = text.indexOf(dish);
  expect(
    validateIntent(
      {
        ...proposal,
        intent: "order",
        dish: { start, end: start + dish.length, text: dish },
      },
      text,
    ),
  ).toMatchObject({ intent: "browse", dish, qty: 6 });
  expect(
    validateIntent({ ...proposal, intent: "order" }, "Order six cakes or cupcakes"),
  ).toHaveProperty("question");
});

it("uses a typed named serving request for grounded browse when the model asks a vague question", () => {
  const clarify = { ...proposal, intent: "clarify" };
  expect(validateIntent(clarify, "Tomato soup for two")).toMatchObject({
    intent: "browse",
    dish: "tomato soup",
    qty: 2,
  });
  expect(validateIntent(clarify, "Something nice for two")).toHaveProperty("question");
  expect(validateIntent(clarify, "Tomato soup for 1.5")).toHaveProperty("question");
});

it("admits HIGH solely as a bounded primary capability or focused diagnostic", () => {
  const experiment = {
    ...env,
    EVAL_FLASH_LITE_HIGH: "1",
    EVAL_MAX_PROVIDER_REQUESTS: "1",
    EVAL_PROVIDER_INTERVAL_MS: "7000",
  };
  expect(liveConfig(["--local", "--capability"], experiment)).toMatchObject({
    highEffort: true,
    thinkingLevel: "HIGH",
    request: { input: 6000, output: 4096, timeoutMs: 22000 },
  });
  const diagnostic = {
    ...experiment,
    EVAL_ORIGINAL_CASES: "2,7",
    EVAL_MAX_PROVIDER_REQUESTS: "19",
  };
  expect(liveConfig(["--local", "--diagnostic"], diagnostic)).toMatchObject({
    selectedOriginals: [2, 7],
    requests: 19,
  });
  expect(() => liveConfig(["--local", "--all"], experiment)).toThrow(/permits only/);
  expect(() =>
    liveConfig(["--local", "--diagnostic"], {
      ...diagnostic,
      EVAL_MAX_PROVIDER_REQUESTS: "20",
    }),
  ).toThrow(/ceiling/);
  expect(() =>
    liveConfig(["--local", "--capability"], {
      ...experiment,
      EVAL_PROVIDER_INTERVAL_MS: "6999",
    }),
  ).toThrow(/pacing/);
  expect(() =>
    liveConfig(["--local", "--capability"], {
      ...experiment,
      CHAT_MODEL_GEMINI_3_5_FLASH_LITE_THINKING_LEVEL: "LOW",
    }),
  ).toThrow(/thinking level/);
});

it("keeps a full typed dish target when a suffix was repeated as a cuisine", () => {
  const text = "Tomato soup for two";
  const soup = { start: 7, end: 11, text: "soup" };
  expect(validateIntent({ ...proposal, dish: soup, cuisine: soup }, text)).toMatchObject({
    intent: "browse",
    dish: "tomato soup",
    cuisine: undefined,
    qty: 2,
  });
  expect(
    validateIntent(
      {
        ...proposal,
        dish: { start: 0, end: 4, text: "soup" },
        cuisine: soup,
      },
      text,
    ),
  ).toHaveProperty("question");
  const cuisine = { start: 0, end: 6, text: "French" };
  expect(
    validateIntent(
      {
        ...proposal,
        dish: { start: 7, end: 11, text: "soup" },
        cuisine,
      },
      "French soup for two",
    ),
  ).toMatchObject({ dish: "soup", cuisine: "French", qty: 2 });
});
