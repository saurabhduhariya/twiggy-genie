import { setTimeout as delay } from "node:timers/promises";
import { ProviderBudgetExceeded } from "../../../apps/server/src/genie/provider-budget.ts";
import {
  type ProviderRequest,
  geminiModel,
  groqModel,
  isGeminiCandidate,
  productionProviderConfigs,
  providerConfig,
  providerUnavailable,
} from "../../../apps/server/src/genie/provider.ts";

export function liveConfig(args: string[], env: NodeJS.ProcessEnv) {
  if (env.TWIGGY_ALLOW_LIVE_EVAL !== "1") throw new Error("Explicit live approval required");
  const [target, stage, option, ...extra] = args;
  if (target !== "--local") {
    // A future hosted runner must bring its own authenticated, scoped evidence path.
    const remote = new URL(env.EVAL_LIVE_ORIGIN ?? "");
    if (remote.protocol !== "https:" || remote.href !== `${remote.origin}/`)
      throw new Error("Hosted evaluation requires a bare HTTPS origin");
    throw new Error("Hosted evaluation requires a verified evidence collector");
  }
  if (
    extra.length ||
    (option !== undefined && (option !== "--production-route" || stage !== "--all")) ||
    !stage ||
    ![
      "--capability",
      "--matrix",
      "--all",
      "--diagnostic",
      "--fallback-capability",
      "--fallback-matrix",
    ].includes(stage)
  )
    throw new Error("Choose exactly one local evaluation stage");
  if (env.EVAL_LIVE_ORIGIN) throw new Error("Local evaluation owns both loopback listeners");
  const productionRoute = option === "--production-route";
  const fallback = stage.startsWith("--fallback-");
  const highEffort = productionRoute || env.EVAL_FLASH_LITE_HIGH === "1";
  if (!productionRoute && highEffort && stage !== "--capability" && stage !== "--diagnostic")
    throw new Error("HIGH experiment permits only capability and diagnostic stages");
  const route = productionRoute ? productionProviderConfigs(env) : undefined;
  const config = route?.[0] ?? providerConfig(env, fallback, highEffort);
  const secondary = route?.[1];
  const candidate = config?.kind === "gemini" && isGeminiCandidate(config.model);
  if (
    !config ||
    (config.model !== (fallback ? groqModel : geminiModel) && !candidate) ||
    (candidate && stage !== "--capability" && stage !== "--matrix") ||
    config.inputPrice === 0 ||
    config.outputPrice === 0
  )
    throw new Error("Configure the provider and positive list rates for spend reservations");
  function pricingSource(value: string | undefined) {
    const url = new URL(value ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
      throw new Error("Supply a public HTTPS model pricing reference");
    return url.href;
  }
  const price = pricingSource(
    fallback ? env.EVAL_FALLBACK_PRICING_SOURCE : env.EVAL_LIVE_PRICING_SOURCE,
  );
  const requests = Number(env.EVAL_MAX_PROVIDER_REQUESTS);
  const fallbackRequests = Number(env.EVAL_MAX_FALLBACK_REQUESTS);
  const interval = Number(env.EVAL_PROVIDER_INTERVAL_MS);
  if (
    !Number.isInteger(requests) ||
    requests < 1 ||
    requests >
      (productionRoute
        ? 132
        : highEffort
          ? stage === "--capability"
            ? 1
            : 19
          : candidate && stage === "--matrix"
            ? 19
            : 400) ||
    !Number.isInteger(interval) ||
    interval < (candidate ? 13_000 : highEffort ? 7000 : 1000) ||
    interval > (candidate ? 15_000 : 7500)
  )
    throw new Error("Configure request ceiling and bounded provider pacing");
  if (
    productionRoute &&
    (!Number.isInteger(fallbackRequests) ||
      fallbackRequests < 1 ||
      fallbackRequests > 40 ||
      requests - fallbackRequests < 1 ||
      requests - fallbackRequests > 92)
  )
    throw new Error("Configure distinct bounded primary and fallback request ceilings");
  const {
    kind,
    model,
    tokenCap,
    spendCap,
    inputPrice,
    outputPrice,
    cachedPrice,
    providerTokenCap,
    providerRequestCap,
    modelTokenCap,
    modelRequestCap,
  } = config;
  const capability = stage.endsWith("capability");
  const selectedMatrix = env.EVAL_MATRIX_CASES?.split(",");
  if (
    selectedMatrix &&
    (!stage.endsWith("matrix") ||
      selectedMatrix.some((id) => !/^[1-9]\d{0,2}$/.test(id)) ||
      new Set(selectedMatrix).size !== selectedMatrix.length)
  ) {
    throw new Error("Use an explicit list of distinct matrix case IDs for targeted diagnostics");
  }
  const selectedOriginals = env.EVAL_ORIGINAL_CASES?.split(",");
  if (
    (stage === "--diagnostic") !== Boolean(selectedOriginals) ||
    (selectedOriginals &&
      (selectedOriginals.some((id) => !/^[1-9]\d?$/.test(id)) ||
        new Set(selectedOriginals).size !== selectedOriginals.length))
  ) {
    throw new Error("Use distinct original IDs only for explicitly labeled primary diagnostics");
  }
  return {
    stage:
      stage === "--diagnostic"
        ? ("diagnostic" as const)
        : stage === "--all"
          ? ("all" as const)
          : capability
            ? ("capability" as const)
            : ("matrix" as const),
    fallback,
    productionRoute,
    selectedMatrix: selectedMatrix?.map(Number),
    selectedOriginals: selectedOriginals?.map(Number),
    kind,
    model,
    tokenCap,
    spendCap,
    inputPrice,
    outputPrice,
    cachedPrice,
    providerTokenCap,
    providerRequestCap,
    modelTokenCap,
    modelRequestCap,
    highEffort,
    thinkingLevel: config.thinkingLevel,
    request: config.request,
    requests: capability ? 1 : requests,
    interval,
    pricingSource: price,
    secondary: secondary && {
      kind: secondary.kind,
      model: secondary.model,
      inputPrice: secondary.inputPrice,
      outputPrice: secondary.outputPrice,
      cachedPrice: secondary.cachedPrice,
      request: secondary.request,
      thinkingLevel: secondary.thinkingLevel,
      providerTokenCap: secondary.providerTokenCap,
      providerRequestCap: secondary.providerRequestCap,
      modelTokenCap: secondary.modelTokenCap,
      modelRequestCap: secondary.modelRequestCap,
      requests: fallbackRequests,
      pricingSource: pricingSource(env.EVAL_FALLBACK_PRICING_SOURCE),
    },
  };
}

export function measureProvider(config: ReturnType<typeof liveConfig>, runSignal: AbortSignal) {
  const samples: ProviderRequest[] = [];
  let active = false;
  let waitMs = 0;
  let pauseUntil = 0;
  let stop: string | null = null;
  let caseId: number | undefined;
  async function pace(signal: AbortSignal) {
    const wait = Math.max(0, Math.ceil(pauseUntil - performance.now()));
    if (wait) {
      const start = performance.now();
      try {
        await delay(wait, undefined, { signal: AbortSignal.any([signal, runSignal]) });
      } finally {
        waitMs += Math.round(performance.now() - start);
      }
    }
    signal.throwIfAborted();
    runSignal.throwIfAborted();
  }
  return {
    stopped: () => stop,
    selectCase: (id: number) => {
      caseId = id;
    },
    waitForTurn: () => pace(runSignal),
    async beforeRequest(signal: AbortSignal, model?: ProviderRequest["model"]) {
      if (active || stop || samples.length >= config.requests || runSignal.aborted) {
        if (samples.length >= config.requests) stop ??= "provider-request-ceiling";
        throw providerUnavailable();
      }
      if (config.secondary) {
        const limit =
          model === config.secondary.model
            ? config.secondary.requests
            : config.requests - config.secondary.requests;
        if (samples.filter((sample) => sample.model === model).length >= limit)
          throw new ProviderBudgetExceeded("model");
      }
      await pace(signal);
    },
    // Called at dispatch, after PostgreSQL atomically reserves the daily budget.
    dispatch() {
      if (active || stop || samples.length >= config.requests || runSignal.aborted)
        throw providerUnavailable();
      active = true;
      pauseUntil = performance.now() + config.interval;
    },
    record(request: ProviderRequest) {
      active = false;
      samples.push(caseId === undefined ? request : { ...request, caseId });
      if (request.status === 429 && !config.productionRoute) stop ??= "provider-quota";
      if (request.status === 401 || request.status === 403) stop ??= "provider-credentials";
      if (
        request.usageExceeded ||
        (request.usage && request.usage.input + request.usage.output > request.reservedTokens)
      )
        stop ??= "provider-usage-exceeded-reservation";
    },
    budgetDenied(scope: ProviderBudgetExceeded["scope"]) {
      if (!config.productionRoute || scope === "shared") stop ??= "provider-daily-budget";
    },
    report() {
      const usage = samples.flatMap((request) => request.usage ?? []);
      const complete = usage.length === samples.length;
      const observed = (key: keyof NonNullable<ProviderRequest["usage"]>) =>
        complete && usage.every((row) => row[key] !== null)
          ? usage.reduce((sum, row) => sum + (row[key] ?? 0), 0)
          : null;
      const rates = (sample: ProviderRequest) =>
        sample.model === config.secondary?.model && config.secondary ? config.secondary : config;
      const hasCacheRate = (sample: ProviderRequest) =>
        sample.usage?.cached === 0 ||
        (sample.usage?.cached != null && rates(sample).cachedPrice !== undefined);
      const exactEstimate = samples.filter((sample) => sample.usage).every(hasCacheRate);
      // Where cache data or its rate is absent, the uncached price gives a list-price upper estimate.
      function knownCost(rows: ProviderRequest[]) {
        const estimates = rows.flatMap((sample) => {
          if (!sample.usage) return [];
          const { input, output, cached } = sample.usage;
          const { inputPrice, outputPrice, cachedPrice } = rates(sample);
          const cache = hasCacheRate(sample) ? (cached ?? 0) : 0;
          return [
            ((input - cache) * inputPrice + cache * (cachedPrice ?? 0) + output * outputPrice) /
              1e12,
          ];
        });
        return estimates.length ? estimates.reduce((sum, usd) => sum + usd, 0) : null;
      }
      const knownUsageEstimateUsd = knownCost(samples);
      const byModel = Object.fromEntries(
        [config.model, ...(config.secondary ? [config.secondary.model] : [])].map((model) => {
          const rows = samples.filter((sample) => sample.model === model);
          const served = rows.filter((sample) => sample.failure === null);
          const knownUsage = rows.flatMap((sample) => sample.usage ?? []);
          const identities = [...new Set(served.flatMap((sample) => sample.returnedModel ?? []))];
          return [
            model,
            {
              requests: rows.length,
              responses: served.length,
              returnedModels: Object.fromEntries(
                identities.map((identity) => [
                  identity,
                  served.filter((sample) => sample.returnedModel === identity).length,
                ]),
              ),
              requestsWithUsage: knownUsage.length,
              observedInputTokens: knownUsage.reduce((sum, row) => sum + row.input, 0),
              observedOutputTokens: knownUsage.reduce((sum, row) => sum + row.output, 0),
              knownUsageEstimateUsd: knownCost(rows),
            },
          ];
        }),
      );
      return {
        requests: samples.length,
        requestsWithUsage: usage.length,
        queueMs: waitMs,
        usage: {
          input: observed("input"),
          cached: observed("cached"),
          output: observed("output"),
          reasoning: observed("reasoning"),
        },
        knownUsageEstimateUsd,
        estimateUsd: complete ? (knownUsageEstimateUsd ?? 0) : null,
        estimateKind: !complete
          ? "unknown"
          : exactEstimate
            ? "list-price"
            : "uncached-list-price-upper-estimate",
        billedUsd: null,
        stop,
        byModel,
        samples: [...samples],
      };
    },
  };
}
