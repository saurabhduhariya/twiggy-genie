import { setTimeout as delay } from "node:timers/promises";
import {
  type ProviderRequest,
  geminiModel,
  groqModel,
  isGeminiCandidate,
  providerConfig,
  providerUnavailable,
} from "../../../apps/server/src/genie/provider.ts";

export function liveConfig(args: string[], env: NodeJS.ProcessEnv) {
  if (env.TWIGGY_ALLOW_LIVE_EVAL !== "1") throw new Error("Explicit live approval required");
  const [target, stage, extra] = args;
  if (target !== "--local") {
    // A future hosted runner must bring its own authenticated, scoped evidence path.
    const remote = new URL(env.EVAL_LIVE_ORIGIN ?? "");
    if (remote.protocol !== "https:" || remote.href !== `${remote.origin}/`)
      throw new Error("Hosted evaluation requires a bare HTTPS origin");
    throw new Error("Hosted evaluation requires a verified evidence collector");
  }
  if (
    extra ||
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
  const fallback = stage.startsWith("--fallback-");
  const highEffort = env.EVAL_FLASH_LITE_HIGH === "1";
  if (highEffort && stage !== "--capability" && stage !== "--diagnostic")
    throw new Error("HIGH experiment permits only capability and diagnostic stages");
  const config = providerConfig(env, fallback, highEffort);
  const candidate = config?.kind === "gemini" && isGeminiCandidate(config.model);
  if (
    !config ||
    (config.model !== (fallback ? groqModel : geminiModel) && !candidate) ||
    (candidate && stage !== "--capability" && stage !== "--matrix") ||
    config.inputPrice === 0 ||
    config.outputPrice === 0
  )
    throw new Error("Configure the provider and positive list rates for spend reservations");
  const price = new URL(
    (fallback ? env.EVAL_FALLBACK_PRICING_SOURCE : env.EVAL_LIVE_PRICING_SOURCE) ?? "",
  );
  if (price.protocol !== "https:" || price.username || price.password || price.search || price.hash)
    throw new Error("Supply a public HTTPS model pricing reference");
  const requests = Number(env.EVAL_MAX_PROVIDER_REQUESTS);
  const interval = Number(env.EVAL_PROVIDER_INTERVAL_MS);
  if (
    !Number.isInteger(requests) ||
    requests < 1 ||
    requests >
      (highEffort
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
    pricingSource: price.href,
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
    async beforeRequest(signal: AbortSignal) {
      if (active || stop || samples.length >= config.requests || runSignal.aborted) {
        if (samples.length >= config.requests) stop ??= "provider-request-ceiling";
        throw providerUnavailable();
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
      if (request.status === 429) stop ??= "provider-quota";
      if (request.status === 401 || request.status === 403) stop ??= "provider-credentials";
      if (
        request.usageExceeded ||
        (request.usage && request.usage.input + request.usage.output > request.reservedTokens)
      )
        stop ??= "provider-usage-exceeded-reservation";
    },
    budgetDenied() {
      stop ??= "provider-daily-budget";
    },
    report() {
      const usage = samples.flatMap((request) => request.usage ?? []);
      const complete = usage.length === samples.length;
      const observed = (key: keyof NonNullable<ProviderRequest["usage"]>) =>
        complete && usage.every((row) => row[key] !== null)
          ? usage.reduce((sum, row) => sum + (row[key] ?? 0), 0)
          : null;
      const exactEstimate = usage.every(
        ({ cached }) => cached === 0 || (cached !== null && config.cachedPrice !== undefined),
      );
      // Where cache data or its rate is absent, the uncached price gives a list-price upper estimate.
      const knownUsageEstimateUsd = usage.length
        ? usage.reduce(
            (sum, row) =>
              sum +
              ((row.input - (exactEstimate ? (row.cached ?? 0) : 0)) * config.inputPrice +
                (exactEstimate ? (row.cached ?? 0) * (config.cachedPrice ?? 0) : 0) +
                row.output * config.outputPrice) /
                1e12,
            0,
          )
        : null;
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
        samples: [...samples],
      };
    },
  };
}
