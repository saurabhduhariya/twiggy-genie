import express from "express";
import { createPool } from "./db/pool.ts";
import type { Pool } from "./db/pool.ts";
import { isReady } from "./db/readiness.ts";

export function createApp(pool?: Pool) {
  const app = express();
  app.disable("x-powered-by");
  app.get("/healthz", (_req, res) => res.json({ status: "ok" }));
  app.get("/readyz", async (_req, res) => {
    const ready = await isReady(pool);
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
  });
  return app;
}

export const app = createApp();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  let pool: Pool | undefined;
  if (process.env.DATABASE_URL) {
    try {
      pool = createPool(process.env.DATABASE_URL);
    } catch {
      console.error("Database configuration unavailable");
    }
  }
  const server = createApp(pool).listen(port, "127.0.0.1", () =>
    console.log(`Health endpoint listening on ${port}`),
  );
  const shutdown = () => {
    server.close(() => {
      void pool?.end().catch(() => console.error("Database shutdown failed"));
    });
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
