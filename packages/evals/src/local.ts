import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { isReady } from "../../../apps/server/src/db/readiness.ts";
import { createGenie } from "../../../apps/server/src/genie/controller.ts";
import type { Provider } from "../../../apps/server/src/genie/provider.ts";
import {
  flashLiteHighRequest,
  productionProviderFromEnv,
  Proposal,
  providerFromEnv,
} from "../../../apps/server/src/genie/provider.ts";
import { createChatRoutes } from "../../../apps/server/src/http/chat.ts";
import { createApp } from "../../../apps/server/src/main.ts";
import type { Catalogue } from "../../catalogue/src/index.ts";
import { openEvidence } from "./evidence.ts";
import { type liveConfig, measureProvider } from "./live.ts";
import { runEvaluation } from "./run.ts";
import { scriptedProvider } from "./scripted.ts";

async function listening(server: Server) {
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function drain(server: Server | undefined) {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
}

export async function evaluateLocal(
  catalogue: Catalogue,
  signal: AbortSignal,
  live?: ReturnType<typeof liveConfig>,
  env: NodeJS.ProcessEnv = process.env,
  fetcher: typeof fetch = fetch,
  protectCampaign = false,
) {
  signal.throwIfAborted();
  const evidence = await openEvidence(env, protectCampaign);
  const monitor = live && measureProvider(live, signal);
  let api: Server | undefined;
  let mcp: Server | undefined;
  let routes: ReturnType<typeof createChatRoutes> | undefined;
  let scriptedCalls = 0;
  try {
    if (!(await isReady(evidence.pool))) throw new Error("Disposable catalogue is not ready");
    let provider: Provider;
    if (monitor) {
      const configured = live?.productionRoute
        ? productionProviderFromEnv(evidence.pool, env, fetcher, undefined, monitor)
        : providerFromEnv(evidence.pool, env, fetcher, monitor, live?.fallback, live?.highEffort);
      if (!configured) throw new Error("Missing selected provider");
      provider = configured;
    } else {
      const scripted = scriptedProvider(catalogue);
      provider = {
        interpret: (...args) => {
          scriptedCalls++;
          return scripted.interpret(...args);
        },
        compose: (...args) => {
          scriptedCalls++;
          return scripted.compose(...args);
        },
      };
    }
    if (live?.stage === "capability") {
      const text = "Find Margherita pizza";
      let intent: Proposal["intent"] | null = null;
      let grounded = false;
      try {
        const result = Proposal.parse(
          await provider.interpret(
            text,
            { state: "Ready", dishes: [], question: null },
            AbortSignal.any([
              signal,
              AbortSignal.timeout(live.request.timeoutMs + (live.highEffort ? 2000 : 0)),
            ]),
          ),
        );
        intent = result.intent;
        grounded =
          result.dish?.text === "Margherita pizza" &&
          [result.dish, result.restaurant, result.cuisine].every(
            (span) => !span || text.slice(span.start, span.end) === span.text,
          );
      } catch {
        // The monitor retains only status, usage and timing from the attempted request.
      }
      const telemetry = monitor?.report();
      const sample = telemetry?.samples[0];
      return {
        cases: [],
        telemetry,
        capability:
          intent === "browse" && grounded && Boolean(sample?.returnedModel && sample.usage),
        capabilityEvidence: { text, intent, grounded },
        scriptedCalls,
      };
    }
    const secret = randomBytes(32).toString("hex");
    mcp = createApp(evidence.pool).listen(0, "127.0.0.1");
    routes = createChatRoutes(
      createGenie(evidence.pool, `${await listening(mcp)}/mcp`, provider),
      secret,
    );
    api = createApp(evidence.pool, { enableEval: true, chat: routes }).listen(0, "127.0.0.1");
    const cases = await runEvaluation(catalogue, await listening(api), secret, evidence, {
      matrix: live?.stage === "matrix",
      ...(live?.selectedMatrix ? { selectedCases: live.selectedMatrix } : {}),
      ...(live?.selectedOriginals ? { selectedCases: live.selectedOriginals } : {}),
      signal,
      ...(live?.highEffort ? { httpTurnTimeoutMs: flashLiteHighRequest.httpTimeoutMs } : {}),
      ...(monitor
        ? {
            stopped: monitor.stopped,
            waitForTurn: monitor.waitForTurn,
            selectCase: monitor.selectCase,
          }
        : {}),
    });
    return {
      cases,
      telemetry: monitor?.report(),
      capability: null,
      capabilityEvidence: null,
      scriptedCalls,
    };
  } finally {
    try {
      await routes?.stop();
      await Promise.all([drain(api), drain(mcp)]);
    } finally {
      await evidence.close();
    }
  }
}
