import { randomUUID } from "node:crypto";
import { toNodeHandler } from "@modelcontextprotocol/node";
import {
  createMcpHandler,
  McpServer,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "@modelcontextprotocol/server";
import express from "express";
import { requireScope, resolvePrincipal } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { errorHandler, forbidden, HttpError, unauthorized, unavailable } from "../http/errors.ts";
import { requestRateLimit } from "../http/eval-rate.ts";
import type { SettingsConfig } from "../http/settings.ts";
import { Id } from "../http/contracts.ts";
import { registerTools } from "./tools.ts";

export function mcpRouter(pool: Pool | undefined, config: SettingsConfig) {
  const router = express.Router({ caseSensitive: true, strict: true });
  const publicHost = config.publicOrigin ? new URL(config.publicOrigin).host : undefined;
  const origins = new Set([...(config.allowedOrigins ?? []), config.publicOrigin]);
  const limit = requestRateLimit(300);

  router.all("/mcp", async (req, res) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.set("Cache-Control", "no-store");
    const hosts = req.headersDistinct.host;
    const localPort = req.socket.localPort;
    const loopbackHosts = ["127.0.0.1", "localhost", "[::1]"].map((host) =>
      localPort === 80 ? host : `${host}:${localPort}`,
    );
    const internal =
      config.allowInternalMcp &&
      hosts?.[0] === loopbackHosts[0] &&
      (req.socket.remoteAddress === "127.0.0.1" || req.socket.remoteAddress === "::ffff:127.0.0.1");
    const allowedHosts = publicHost && !internal ? [publicHost] : loopbackHosts;
    if (hosts?.length !== 1 || !allowedHosts.includes(hosts[0] ?? "")) throw forbidden();

    const suppliedOrigins = req.headersDistinct.origin;
    if (
      suppliedOrigins !== undefined &&
      (suppliedOrigins.length !== 1 || !origins.has(suppliedOrigins[0]))
    )
      throw forbidden();

    const credentials = req.headersDistinct.authorization;
    const bearer =
      credentials?.length === 1 ? /^Bearer ([^\s,]+)$/i.exec(credentials[0] ?? "")?.[1] : undefined;
    if (!bearer) throw unauthorized();
    if (!pool) throw unavailable();
    const turnId = Id.safeParse(req.get("X-Genie-Turn"));
    const principal = await resolvePrincipal(pool, config.verify, bearer, "mcp", turnId.data);
    if (internal && !principal.delegation) throw forbidden();
    const callId = Id.safeParse(req.get("X-Genie-Call"));
    const seq = req.get("X-Genie-Sequence");
    const ingress =
      principal.delegation && callId.success && seq && /^[1-8]$/.test(seq)
        ? { callId: callId.data, seq: Number(seq) }
        : undefined;
    if (principal.delegation && !ingress) throw forbidden();
    requireScope(principal, "commerce");
    if (!principal.credentialId) throw forbidden();
    limit(principal.credentialId);

    if (req.method !== "POST") {
      res.set("Allow", "POST");
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Only POST is supported");
    }
    if (suppliedOrigins?.[0])
      res.set("Access-Control-Allow-Origin", suppliedOrigins[0]).vary("Origin");

    const maxRequestBodySize = 256 * 1024;
    // The SDK's Node adapter and HTTP entry share one tool factory. The entry
    // selects the modern per-request transport or legacy stateless Streamable HTTP.
    const handler = createMcpHandler(
      ({ era }) => {
        const server = new McpServer(
          { name: "twiggy-genie", version: "1.0.0" },
          {
            supportedProtocolVersions:
              era === "modern"
                ? ["2026-07-28", ...SUPPORTED_PROTOCOL_VERSIONS]
                : SUPPORTED_PROTOCOL_VERSIONS,
            capabilities: { tools: { listChanged: false } },
            logger: {},
          },
        );
        registerTools(server, pool, principal, requestId, config, ingress);
        return server;
      },
      {
        legacy: "stateless",
        maxRequestBodySize,
        responseMode:
          req.accepts(["application/json", "text/event-stream"]) === "text/event-stream"
            ? "sse"
            : "auto",
        logger: {},
      },
    );
    try {
      await toNodeHandler(handler, { maxRequestBodySize })(req, res);
    } finally {
      await handler.close();
    }
  });
  router.use(errorHandler);
  return router;
}
