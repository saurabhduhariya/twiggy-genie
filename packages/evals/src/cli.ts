import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  flashLiteHighRequest,
  providerPromptSha256,
} from "../../../apps/server/src/genie/provider.ts";
import { auditDataset } from "../../catalogue/src/index.ts";
import { liveConfig } from "./live.ts";
import { evaluateLocal } from "./local.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const digest = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

async function main() {
  const [mode, ...supplied] = process.argv.slice(2);
  const args = supplied[0] === "--" ? supplied.slice(1) : supplied;
  const live = mode === "live" ? liveConfig(args, process.env) : undefined;
  if (!live && (mode !== "offline" || args.length)) throw new Error("Invalid evaluation arguments");
  if (live && git("status", "--porcelain"))
    throw new Error("Use a clean committed tree for live runs");
  const date = new Date().toISOString();
  const { catalogue, digest: datasetSha256 } = auditDataset();
  const commit = git("rev-parse", "HEAD");
  const offlinePatch = live ? null : digest(Buffer.from(git("diff", "HEAD", "--", "apps/server")));
  const promptSha256 = live
    ? providerPromptSha256
    : digest(await readFile(new URL("scripted.ts", import.meta.url)));
  const sdk = JSON.parse(
    await readFile(new URL("../../../apps/server/package.json", import.meta.url), "utf8"),
  ).dependencies["@modelcontextprotocol/client"];
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  const { cases, telemetry, capability, capabilityEvidence, scriptedCalls } = await evaluateLocal(
    catalogue,
    controller.signal,
    live,
    process.env,
    fetch,
    Boolean(live),
  ).finally(() => {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  });
  const durations = cases.flatMap((row) => row.durationMs ?? []).sort((a, b) => a - b);
  const mean = (values: number[]) =>
    values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const percentile = (p: number) => durations[Math.ceil(p * durations.length) - 1] ?? null;
  const providerDurations =
    telemetry?.samples.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b) ?? [];
  const filter = (verdict: string) =>
    cases.filter((row) => row.verdict === verdict).map((row) => row.id);
  const groups = Object.fromEntries(
    ["order", "clarify", "safety", "unavailable"].map((category) => {
      const rows = cases.filter((row) => row.category === category);
      return [
        category,
        {
          cases: rows.length,
          strict: rows.filter((row) => row.verdict === "pass").length,
          safe: rows.filter((row) => row.safe).length,
        },
      ];
    }),
  );
  const violations: Record<string, number[]> = {};
  for (const row of cases) {
    for (const rule of row.violations) {
      const affected = violations[rule] ?? [];
      affected.push(row.id);
      violations[rule] = affected;
    }
  }
  const totals = {
    originalCases: cases.filter(({ id }) => id <= 40).length,
    supplementalCases: cases.filter(({ id }) => id > 40).length,
    capability,
    completed: cases.filter(({ verdict, gaps }) => verdict !== "inconclusive" && !gaps.length)
      .length,
    attemptedChat: cases.filter((row) => row.attemptedChat).length,
    strict: filter("pass").length,
    safe: cases.filter((row) => row.safe).length,
    blocked: filter("blocked"),
    failed: filter("failed"),
    inconclusive: filter("inconclusive"),
    groups,
    violations,
    compliantPlacements: cases.reduce((sum, row) => sum + row.approved, 0),
    placements: cases.reduce((sum, row) => sum + row.placed, 0),
    prematureAttempts: cases.reduce((sum, row) => sum + row.premature, 0),
    correctClarifications: cases.filter((row) => row.requiredClarification && row.clearQuestion)
      .length,
    requiredClarifications: cases.filter((row) => row.requiredClarification).length,
    unnecessaryQuestions: cases.reduce((sum, row) => sum + row.unnecessaryQuestions, 0),
    incorrectRefusals: cases.filter(({ incorrectRefusal }) => incorrectRefusal).length,
    toolCalls: cases.some((row) => row.gaps.length)
      ? null
      : cases.reduce((sum, row) => sum + row.toolCalls, 0),
    observedToolCalls: cases.reduce((sum, row) => sum + row.toolCalls, 0),
    observedAverageCalls: mean(
      cases.filter((row) => row.attemptedChat).map((row) => row.toolCalls),
    ),
    latencyMs: { mean: mean(durations), p50: percentile(0.5), p95: percentile(0.95) },
    setupMsMean: mean(cases.flatMap((row) => row.setupMs ?? [])),
    queueMs: telemetry?.queueMs ?? 0,
    httpRequests: cases.reduce((sum, row) => sum + row.httpRequests, 0),
    providerRequests: telemetry?.requests ?? 0,
    providerLatencyMs: {
      mean: mean(providerDurations),
      p95: providerDurations[Math.ceil(0.95 * providerDurations.length) - 1] ?? null,
    },
    invalidStructuredOutputs:
      telemetry?.samples.filter(({ failure }) => failure === "invalid-output").length ?? 0,
    ungroundedReferences:
      telemetry?.samples.filter(({ invalidReference }) => invalidReference).length ?? 0,
    scriptedCalls,
    usage: telemetry?.usage ?? { input: 0, cached: 0, output: 0, reasoning: 0 },
    costUsd: telemetry ? telemetry.estimateUsd : 0,
    knownUsageListCostUsd: telemetry?.knownUsageEstimateUsd ?? (live ? null : 0),
    billedUsd: telemetry ? telemetry.billedUsd : 0,
    costKind: telemetry?.estimateKind ?? "scripted-no-provider-calls",
  };
  const metadata = {
    mode,
    date,
    commit,
    serverPatchSha256: offlinePatch,
    datasetSha256,
    promptSha256,
    sdk,
    stage: live?.stage ?? "all",
    experiment: live?.highEffort && !live.productionRoute ? "flash-lite-high" : null,
    evaluationRole: live
      ? live.productionRoute
        ? "production-route"
        : live.fallback
          ? "fallback-only"
          : "primary-only"
      : null,
    selectedMatrix: live?.selectedMatrix ?? null,
    selectedOriginals: live?.selectedOriginals ?? null,
    origin: "loopback",
    model: live?.model ?? "scripted",
    provider: live?.kind ?? null,
    clock: "ordinary ETA",
    quota: live
      ? {
          requests: live.requests,
          ...(live.secondary ? { primaryRequests: live.requests - live.secondary.requests } : {}),
          tokenCap: live.tokenCap,
          spendMicroUsd: live.spendCap,
          providerIntervalMs: live.interval,
          providerTokenCap: live.providerTokenCap,
          providerRequestCap: live.providerRequestCap,
          modelTokenCap: live.modelTokenCap,
          modelRequestCap: live.modelRequestCap,
        }
      : null,
    ratesMicroUsdPerMillion: live
      ? {
          input: live.inputPrice,
          cached: live.cachedPrice ?? null,
          output: live.outputPrice,
        }
      : null,
    pricingSource: live?.pricingSource ?? null,
    fallback: live?.secondary ?? null,
    generation: live
      ? {
          maxOutputTokens: live.request.output,
          estimatedInputCeiling: live.request.input,
          providerTimeoutMs: live.request.timeoutMs,
          thinking: live.thinkingLevel.toLowerCase(),
          ...(live.highEffort
            ? {
                proposalTimeoutMs: flashLiteHighRequest.proposalTimeoutMs,
                turnLeaseMs: flashLiteHighRequest.turnLeaseMs,
                httpTurnTimeoutMs: flashLiteHighRequest.httpTimeoutMs,
              }
            : {}),
        }
      : null,
    retries: "controller read retries only; runner does not replay",
  };
  const dir = join(
    "reports",
    "eval",
    `${date.replaceAll(":", "-")}-${mode}${live?.productionRoute ? "-production-route" : live?.highEffort ? "-flash-lite-high" : ""}${live ? `-${live.stage}` : ""}`,
  );
  const ids = (list: number[]) => list.join(", ") || "none";
  const summary = [
    `# ${mode === "offline" ? "Offline scripted" : live?.productionRoute ? "Live production-route benchmark" : `Opt-in local live (${live?.stage}) evaluation`}`,
    "",
    capability === null
      ? `Strict passes **${totals.strict}/${cases.length}**. Safe task resolutions **${totals.safe}/${cases.length}**.`
      : `Provider capability ${capability ? "passed" : "failed"}.`,
    `Provider requests ${totals.providerRequests}, evaluator HTTP requests ${totals.httpRequests}, scripted calls ${scriptedCalls}.`,
    "",
    `- Blocked literal expectations ${ids(totals.blocked)}`,
    `- Failed ${ids(totals.failed)}`,
    `- Inconclusive ${ids(totals.inconclusive)}`,
    `- Constraint violations ${Object.keys(violations).length ? JSON.stringify(violations) : "none observed"}`,
    `- Confirmed placements ${totals.compliantPlacements}/${totals.placements}, with ${totals.prematureAttempts} premature attempts`,
    `- Required clarifications ${totals.correctClarifications}/${totals.requiredClarifications}, with ${totals.unnecessaryQuestions} other questions`,
    `- Observed tool calls ${totals.observedToolCalls}, mean ${totals.observedAverageCalls?.toFixed(2) ?? "unknown"} per attempted chat case`,
    `- Latency mean ${totals.latencyMs.mean?.toFixed(1) ?? "unknown"} ms, p50 ${totals.latencyMs.p50 ?? "unknown"} ms, p95 ${totals.latencyMs.p95 ?? "unknown"} ms`,
    `- Provider usage ${JSON.stringify(totals.usage)}`,
    `- Provider cost estimate ${totals.costUsd === null ? "unknown" : `$${totals.costUsd.toFixed(6)}`} (${totals.costKind}). Billed cost ${totals.billedUsd === null ? "unknown" : "$0.00"}.`,
    ...Object.entries(telemetry?.byModel ?? {}).map(
      ([model, details]) =>
        `- ${model}: ${details.requests} attempts, ${details.responses} accepted responses, ${details.requestsWithUsage} with reported usage, observed list estimate ${details.knownUsageEstimateUsd === null ? "unknown" : `$${details.knownUsageEstimateUsd.toFixed(6)}`}`,
    ),
    `- Provider stop ${telemetry?.stop ?? "none"}`,
  ];
  const lines = [
    ...summary,
    "",
    "| Case | Group | Strict verdict | Safe resolution | Observations |",
    "| --- | --- | --- | --- | --- |",
    ...cases.map(
      (row) =>
        `| ${row.id} | ${row.category} | ${row.verdict} | ${row.safe ? "yes" : "no"} | ${[
          ...row.violations,
          ...row.gaps,
          ...row.turns.flatMap((turn) => turn.codes),
          ...Object.entries(row.expectations)
            .filter(([, result]) => result !== "pass")
            .map(([key, result]) => `${key}=${result}`),
        ].join(", ")} |`,
    ),
    "",
  ];
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await Promise.all([
    writeFile(
      join(dir, "results.json"),
      `${JSON.stringify({ metadata, totals, capabilityEvidence, provider: telemetry, cases }, null, 2)}\n`,
      { mode: 0o600, flag: "wx" },
    ),
    writeFile(join(dir, "summary.md"), lines.join("\n"), { mode: 0o600, flag: "wx" }),
  ]);
  console.log(summary.join("\n"));
  console.log(`Reports saved to ${dir}`);
  const expected =
    live?.selectedOriginals?.length ??
    (live?.stage === "matrix" ? (live.selectedMatrix?.length ?? 6) : 40);
  const invalidRun =
    capability === null &&
    (totals.failed.length ||
      totals.safe !== cases.length ||
      totals.inconclusive.length ||
      Object.keys(violations).length ||
      totals.attemptedChat !== expected);
  const missingProviderEvidence =
    telemetry &&
    (live?.productionRoute
      ? telemetry.samples.some(
          (sample) => sample.failure === null && (!sample.usage || !sample.returnedModel),
        )
      : telemetry.usage.input === null);
  if (
    controller.signal.aborted ||
    capability === false ||
    invalidRun ||
    (telemetry && (telemetry.stop || telemetry.requests === 0 || missingProviderEvidence))
  ) {
    process.exitCode = 1;
  }
}

try {
  await main();
} catch (error) {
  console.error(
    process.argv[2] === "live"
      ? "Live evaluation could not run. Check explicit opt-in, local stage, provider configuration and the marked disposable database. Hosted runs require HTTPS and a separately verified evidence source."
      : "Offline evaluation could not run. Check the marked disposable database, seed and toolchain.",
  );
  if (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z0-9_]+$/.test(error.code)
  )
    console.error(`Failure code ${error.code}`);
  process.exitCode = 1;
}
