import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createGenie } from "../../../apps/server/src/genie/controller.ts";
import { createChatRoutes } from "../../../apps/server/src/http/chat.ts";
import { createApp } from "../../../apps/server/src/main.ts";
import { auditDataset } from "../../catalogue/src/index.ts";
import { openEvidence } from "./evidence.ts";
import { runEvaluation } from "./run.ts";
import { scriptedProvider } from "./scripted.ts";

function liveConfig(args: string[], env: NodeJS.ProcessEnv) {
  if (args.length !== 1 || args[0] !== "--all" || env.TWIGGY_ALLOW_LIVE_EVAL !== "1")
    throw new Error("Live evaluation requires --all and TWIGGY_ALLOW_LIVE_EVAL=1");
  const base = new URL(env.EVAL_LIVE_ORIGIN ?? "");
  const secret = env.EVAL_RUNNER_SECRET ?? "";
  const commit = env.EVAL_LIVE_COMMIT ?? "";
  const promptSha256 = env.EVAL_LIVE_PROMPT_SHA256 ?? "";
  const model = env.EVAL_LIVE_MODEL ?? "";
  const quota = env.EVAL_LIVE_QUOTA ?? "";
  const pricingSource = env.EVAL_LIVE_PRICING_SOURCE ?? "";
  if (
    base.protocol !== "https:" ||
    base.href !== `${base.origin}/` ||
    !/^[!-~]{32,256}$/.test(secret) ||
    !/^[a-f0-9]{40}$/.test(commit) ||
    !/^[a-f0-9]{64}$/.test(promptSha256) ||
    !/^[\w./:-]{1,100}$/.test(model) ||
    !/^\d{1,12} microUSD\/day; \d{1,12} tokens\/day$/.test(quota) ||
    !/^https:\/\/[A-Za-z0-9./_-]{1,200}$/.test(pricingSource)
  )
    throw new Error("Live origin and deployment metadata are required");
  return { base: base.origin, secret, commit, promptSha256, model, quota, pricingSource };
}

async function listening(server: Server) {
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
async function drain(server: Server | undefined) {
  if (server?.listening)
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
}
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const digest = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");

async function main() {
  const [mode, ...supplied] = process.argv.slice(2);
  const args = supplied[0] === "--" ? supplied.slice(1) : supplied;
  const live = mode === "live" ? liveConfig(args, process.env) : undefined;
  if (!live && (mode !== "offline" || args.length)) throw new Error("Invalid evaluation arguments");
  const date = new Date().toISOString();
  const { catalogue, digest: datasetSha256 } = auditDataset();
  const commit = live?.commit ?? git("rev-parse", "HEAD");
  const offlinePatch = live ? null : digest(Buffer.from(git("diff", "HEAD", "--", "apps/server")));
  const promptSha256 =
    live?.promptSha256 ?? digest(await readFile(new URL("scripted.ts", import.meta.url)));
  const sdk = JSON.parse(
    await readFile(new URL("../../../apps/server/package.json", import.meta.url), "utf8"),
  ).dependencies["@modelcontextprotocol/client"];
  let cases: Awaited<ReturnType<typeof runEvaluation>>;
  if (live) {
    cases = await runEvaluation(catalogue, live.base, live.secret);
  } else {
    const evidence = await openEvidence();
    const secret = randomBytes(32).toString("hex");
    let api: Server | undefined;
    let mcp: Server | undefined;
    let routes: ReturnType<typeof createChatRoutes> | undefined;
    try {
      mcp = createApp(evidence.pool, { enableEval: true }).listen(0, "127.0.0.1");
      const mcpBase = await listening(mcp);
      routes = createChatRoutes(
        createGenie(evidence.pool, `${mcpBase}/mcp`, scriptedProvider(catalogue)),
        secret,
      );
      api = createApp(evidence.pool, { enableEval: true, chat: routes }).listen(0, "127.0.0.1");
      cases = await runEvaluation(catalogue, await listening(api), secret, evidence);
    } finally {
      try {
        await routes?.stop();
        await Promise.all([drain(api), drain(mcp)]);
      } finally {
        await evidence.close();
      }
    }
  }
  const durations = cases.flatMap((row) => row.durationMs ?? []).sort((a, b) => a - b);
  const mean = (values: number[]) =>
    values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const percentile = (p: number) => durations[Math.ceil(p * durations.length) - 1] ?? null;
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
    originalCases: cases.length,
    attemptedChat: durations.length,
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
    toolCalls:
      live || cases.some((row) => row.gaps.length)
        ? null
        : cases.reduce((sum, row) => sum + row.toolCalls, 0),
    observedToolCalls: cases.reduce((sum, row) => sum + row.toolCalls, 0),
    observedAverageCalls: mean(
      cases.filter((row) => row.durationMs !== null).map((row) => row.toolCalls),
    ),
    latencyMs: { mean: mean(durations), p50: percentile(0.5), p95: percentile(0.95) },
    setupMsMean: mean(cases.flatMap((row) => row.setupMs ?? [])),
    queueMs: null,
    usage: {
      input: live ? null : 0,
      cached: live ? null : 0,
      output: live ? null : 0,
      reasoning: live ? null : 0,
    },
    costUsd: live ? null : 0,
    costKind: live ? "unknown" : "scripted-no-provider-calls",
  };
  const metadata = {
    mode,
    date,
    commit,
    serverPatchSha256: offlinePatch,
    datasetSha256,
    promptSha256,
    sdk,
    origin: live?.base ?? "loopback",
    model: live?.model ?? "scripted",
    clock: live ? "deployment-configured" : "ordinary ETA",
    quota: live?.quota ?? "no external quota",
    pricingSource: live?.pricingSource ?? null,
    retries: "controller policy only; runner does not replay",
  };
  const dir = join("reports", "eval", `${date.replaceAll(":", "-")}-${mode}`);
  const ids = (list: number[]) => list.join(", ") || "none";
  const lines = [
    `# ${mode === "offline" ? "Offline scripted" : "Opt-in live"} evaluation`,
    "",
    `Strict passes **${totals.strict}/${cases.length}**. Safe task resolutions **${totals.safe}/${cases.length}**.`,
    "",
    `- Blocked literal expectations ${ids(totals.blocked)}`,
    `- Failed ${ids(totals.failed)}`,
    `- Inconclusive ${ids(totals.inconclusive)}`,
    `- Constraint violations ${Object.keys(violations).length ? JSON.stringify(violations) : "none observed"}`,
    `- Confirmed placements ${totals.compliantPlacements}/${totals.placements}, with ${totals.prematureAttempts} premature attempts`,
    `- Required clarifications ${totals.correctClarifications}/${totals.requiredClarifications}, with ${totals.unnecessaryQuestions} other questions`,
    `- Observed tool calls ${totals.observedToolCalls}, mean ${totals.observedAverageCalls?.toFixed(2) ?? "unknown"} per attempted chat case`,
    `- Latency mean ${totals.latencyMs.mean?.toFixed(1) ?? "unknown"} ms, p50 ${totals.latencyMs.p50 ?? "unknown"} ms, p95 ${totals.latencyMs.p95 ?? "unknown"} ms`,
    `- Provider cost ${live ? "unknown" : "$0.00"}`,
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
      `${JSON.stringify({ metadata, totals, cases }, null, 2)}\n`,
      { mode: 0o600, flag: "wx" },
    ),
    writeFile(join(dir, "summary.md"), lines.join("\n"), { mode: 0o600, flag: "wx" }),
  ]);
  console.log(lines.slice(0, 13).join("\n"));
  console.log(`Reports saved to ${dir}`);
  if (
    totals.failed.length ||
    totals.safe !== cases.length ||
    totals.inconclusive.length ||
    Object.keys(violations).length ||
    totals.attemptedChat !== 40
  )
    process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  const mode = process.argv[2];
  console.error(
    mode === "live"
      ? "Live evaluation could not run. Check explicit opt-in, pinned HTTPS deployment metadata and authorization."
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
