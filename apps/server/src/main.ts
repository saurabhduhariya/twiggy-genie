import express from "express";
import { fileURLToPath } from "node:url";
import { serveWeb } from "./http/web.ts";
import { createGenie } from "./genie/controller.ts";
import { productionProviderFromEnv } from "./genie/provider.ts";
import { createChatRoutes } from "./http/chat.ts";
import { groqTranscriber } from "./http/voice.ts";
import { mcpRouter } from "./mcp/transport.ts";
import { createPool, databaseUrl } from "./db/pool.ts";
import type { Pool } from "./db/pool.ts";
import { isReady } from "./db/readiness.ts";
import { settingsRouter } from "./http/settings.ts";
import type { SettingsConfig } from "./http/settings.ts";
import { createOrderStreams } from "./orders/events.ts";
import { startSimulator } from "./worker/simulator.ts";
import { supabaseVerifier } from "./auth/supabase.ts";

export function createApp(
  pool?: Pool,
  settings: SettingsConfig = {},
  streams = createOrderStreams(),
) {
  const app = express();
  app.disable("x-powered-by");
  if (settings.trustProxyHops !== undefined) {
    if (!Number.isSafeInteger(settings.trustProxyHops) || settings.trustProxyHops < 0)
      throw new Error("Invalid TRUST_PROXY_HOPS");
    app.set("trust proxy", settings.trustProxyHops);
  }
  app.get("/healthz", (_req, res) => res.json({ status: "ok" }));
  app.get("/readyz", async (_req, res) => {
    const ready = await isReady(pool);
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });
  app.use(mcpRouter(pool, settings));
  app.use("/api", settingsRouter(pool, settings, streams));
  return app;
}

export const app = createApp();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  const host = process.env.BIND_HOST ?? "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "0.0.0.0") throw new Error("Invalid BIND_HOST");
  let pool: Pool | undefined;
  if (process.env.DATABASE_URL) {
    try {
      pool = createPool(process.env.DATABASE_URL);
    } catch {
      console.error("Database configuration unavailable");
    }
  }
  const settings: SettingsConfig = {};
  if (process.env.ENABLE_EVAL !== undefined && !["true", "false"].includes(process.env.ENABLE_EVAL))
    throw new Error("Invalid ENABLE_EVAL");
  settings.enableEval = process.env.ENABLE_EVAL === "true";
  if (process.env.DEMO_CLOCK !== undefined && !["true", "false"].includes(process.env.DEMO_CLOCK))
    throw new Error("Invalid DEMO_CLOCK");
  settings.demoClock = process.env.DEMO_CLOCK === "true";
  if (settings.demoClock) console.log("Demo simulator mode: 60-second lifecycle");
  if (process.env.TRUST_PROXY_HOPS !== undefined) {
    if (!/^\d+$/.test(process.env.TRUST_PROXY_HOPS)) throw new Error("Invalid TRUST_PROXY_HOPS");
    settings.trustProxyHops = Number(process.env.TRUST_PROXY_HOPS);
  }
  if (process.env.SUPABASE_URL || process.env.SUPABASE_PUBLISHABLE_KEY) {
    try {
      settings.verify = supabaseVerifier(
        process.env.SUPABASE_URL ?? "",
        process.env.SUPABASE_PUBLISHABLE_KEY ?? "",
      );
    } catch {
      console.error("Auth configuration unavailable");
    }
  }
  if (process.env.PUBLIC_ORIGIN) settings.publicOrigin = process.env.PUBLIC_ORIGIN;
  if (process.env.ALLOWED_ORIGINS)
    settings.allowedOrigins = process.env.ALLOWED_ORIGINS.split(",").map((value) => value.trim());
  if (process.env.GROQ_API_KEY?.trim())
    settings.transcribeVoice = groqTranscriber(process.env.GROQ_API_KEY.trim());
  if (pool && (process.env.MODEL_PROVIDER || process.env.CHAT_MODEL_ORDER !== undefined)) {
    if (!process.env.MCP_URL) throw new Error("Genie requires MCP_URL");
    const provider = productionProviderFromEnv(pool, process.env);
    const runnerSecret = settings.enableEval
      ? process.env.EVAL_RUNNER_SECRET || undefined
      : undefined;
    if (runnerSecret !== undefined && !/^[!-~]{32,256}$/.test(runnerSecret))
      throw new Error("Invalid EVAL_RUNNER_SECRET");
    settings.chat = createChatRoutes(
      createGenie(pool, process.env.MCP_URL, provider),
      runnerSecret,
    );
    if (settings.publicOrigin && process.env.MCP_URL === `http://127.0.0.1:${port}/mcp`)
      settings.allowInternalMcp = true;
  }
  if (
    host === "0.0.0.0" &&
    (!settings.publicOrigin?.startsWith("https://") ||
      !settings.verify ||
      !settings.chat ||
      settings.demoClock ||
      !pool ||
      databaseUrl(process.env.DATABASE_URL).searchParams.get("sslmode") !== "verify-full")
  )
    throw new Error(
      "Public service requires HTTPS origin, Auth, Genie, verified database TLS and the ordinary clock",
    );
  const streams = createOrderStreams();
  const service = createApp(pool, settings, streams);
  // Development serves source via Vite. The compiled entry serves the built SPA.
  if (import.meta.url.endsWith(".js"))
    serveWeb(
      service,
      fileURLToPath(new URL("../../web/dist", import.meta.url)),
      settings.verify ? process.env.SUPABASE_URL : undefined,
    );
  const server = service.listen(port, host, () =>
    console.log(`Health endpoint listening on ${port}`),
  );
  const simulator = pool ? startSimulator(pool) : undefined;
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    // Stop scheduling first. Finish the current bounded batch and drain
    // existing HTTP requests before closing the database pool.
    const drained = new Promise<void>((resolve) => server.close(() => resolve()));
    void Promise.all([drained, simulator?.stop(), streams.stop(), settings.chat?.stop()])
      .then(() => pool?.end())
      .catch(() => console.error("Database shutdown failed"));
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
