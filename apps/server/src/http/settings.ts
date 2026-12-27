import { createHash, randomUUID } from "node:crypto";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import { z } from "zod";
import type { Pool } from "../db/pool.ts";
import type { VerifyAccessToken } from "../auth/supabase.ts";
import { resolvePrincipal } from "../auth/principal.ts";
import type { Principal } from "../auth/principal.ts";
import { issueGrant, listGrants, revokeGrant } from "../auth/grants.ts";
import { EvalProfile, mintEvaluationToken } from "../auth/eval.ts";
import { requestRateLimit } from "./eval-rate.ts";
import { getMenu, search } from "../commerce/search.ts";
import { applyCartCommand, getCart } from "../commerce/cart.ts";
import type { CartCommand } from "../commerce/cart.ts";
import { eventCursor } from "../orders/events.ts";
import type { OrderStreams } from "../orders/events.ts";
import { placeOrder } from "../orders/checkout.ts";
import { cancelOrder, getOrder, listOrders } from "../orders/history.ts";
import type { Clock } from "../orders/history.ts";
import { approveOrder } from "../orders/approval.ts";
import { previewOrder } from "../orders/preview.ts";
import type { ChatRoutes } from "./chat.ts";
import { DiscoveryQuery } from "./discovery-query.ts";
import {
  addAddress,
  archiveAddress,
  getProfile,
  listAddresses,
  replaceAddress,
  saveProfile,
} from "../profiles/service.ts";
import {
  AddressInput,
  AddressUpdate,
  DishId,
  Id,
  Limits,
  Profile,
  OrderQuery,
  Quantity,
  RestaurantId,
  Version,
} from "./contracts.ts";
import { errorHandler, forbidden, HttpError, unauthorized, unavailable } from "./errors.ts";
import { voiceFormat } from "@twiggy/contracts/voice";
import { voiceRoute } from "./voice.ts";
import type { groqTranscriber } from "./voice.ts";

const empty = z.strictObject({});
const versionQuery = z.strictObject({
  version: z
    .string()
    .regex(/^(0|[1-9][0-9]*)$/)
    .transform(Number)
    .pipe(Version),
});
const cartMetadata = { expectedVersion: Version.optional(), limits: Limits.optional() };
const addCartBody = z.strictObject({ dishId: DishId, quantity: Quantity, ...cartMetadata });
const setCartBody = z.strictObject({ quantity: Quantity, ...cartMetadata });
const swapCartBody = z.strictObject({ fromDishId: DishId, toDishId: DishId, ...cartMetadata });
const removeCartQuery = z.strictObject({ expectedVersion: versionQuery.shape.version.optional() });
const tightenCartBody = z.strictObject({ expectedVersion: Version, limits: Limits });
const resetCartBody = z.strictObject({ expectedVersion: Version });

function parseInput<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, "INVALID_REQUEST", "Invalid request");
  return parsed.data;
}

export interface SettingsConfig {
  verify?: VerifyAccessToken;
  enableEval?: boolean;
  demoClock?: boolean;
  clock?: Clock;
  trustProxyHops?: number;
  publicOrigin?: string;
  allowInternalMcp?: boolean;
  allowedOrigins?: readonly string[];
  chat?: ChatRoutes;
  transcribeVoice?: ReturnType<typeof groqTranscriber>;
}

function originValue(value: string): string {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.origin !== value ||
      url.username ||
      url.password
    )
      throw new Error();
    return url.origin;
  } catch {
    throw new Error("Invalid public origin");
  }
}

function isVoiceUpload(req: Request) {
  return req.method === "POST" && req.path === voiceFormat.path;
}

export function settingsRouter(
  pool: Pool | undefined,
  config: SettingsConfig,
  streams: OrderStreams,
) {
  const router = express.Router();
  const voice = express.Router({ caseSensitive: true, strict: true });
  voice.post(voiceFormat.path, voiceRoute(config.transcribeVoice));
  const publicOrigin = config.publicOrigin ? originValue(config.publicOrigin) : undefined;
  const origins = new Set([
    ...(config.allowedOrigins ?? []).map(originValue),
    ...(publicOrigin ? [publicOrigin] : []),
  ]);
  const rates = new Map<string, number>();
  const limitMint = requestRateLimit(120);
  let rateWindow = 0;
  router.use((req, res, next) => {
    res.locals.requestId = randomUUID();
    res.set("Cache-Control", "no-store");
    let host: URL;
    try {
      host = new URL(
        `${publicOrigin ? new URL(publicOrigin).protocol : "http:"}//${req.headers.host ?? ""}`,
      );
      if (
        host.username ||
        host.password ||
        host.pathname !== "/" ||
        host.search ||
        host.hash ||
        (publicOrigin
          ? host.host !== new URL(publicOrigin).host
          : !["127.0.0.1", "localhost", "[::1]"].includes(host.hostname))
      ) {
        throw forbidden();
      }
    } catch {
      next(forbidden());
      return;
    }
    const origin = req.get("Origin");
    const voiceUpload = isVoiceUpload(req);
    if (voiceUpload && (!origin || req.headersDistinct.origin?.length !== 1)) {
      next(forbidden());
      return;
    }
    if (origin) {
      if (
        !origins.has(origin) &&
        (publicOrigin !== undefined || origin !== `http://${host.host}`)
      ) {
        next(forbidden());
        return;
      }
      res.set("Access-Control-Allow-Origin", origin).vary("Origin");
      if (req.method === "OPTIONS") {
        res.set("Access-Control-Allow-Methods", "GET, PUT, POST, PATCH, DELETE, OPTIONS");
        res.set(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type, Idempotency-Key, Last-Event-ID",
        );
        res.status(204).end();
        return;
      }
    }
    if (!voiceUpload && ["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
      next(new HttpError(415, "INVALID_REQUEST", "Expected application/json"));
      return;
    }
    if (
      ["GET", "DELETE"].includes(req.method) &&
      ((req.headers["content-length"] && req.headers["content-length"] !== "0") ||
        req.headers["transfer-encoding"])
    ) {
      next(new HttpError(400, "INVALID_REQUEST", "Unexpected request body"));
      return;
    }
    next();
  });
  const json = express.json({ limit: "16kb", strict: true });
  router.post(
    "/eval/token",
    (req, _res, next) => {
      if (!config.enableEval) throw new HttpError(404, "NOT_FOUND", "Resource not found");
      limitMint(req.ip ?? req.socket.remoteAddress ?? "unknown");
      next();
    },
    json,
    async (req, res) => {
      parseInput(empty, req.query);
      const profile = parseInput(EvalProfile, req.body);
      if (!pool) throw unavailable();
      res.status(200).json(await mintEvaluationToken(pool, profile));
    },
  );
  router.use((req, res, next) => {
    if (isVoiceUpload(req)) next();
    else json(req, res, next);
  });
  router.use(async (req, res, next) => {
    if (!pool) throw unavailable();
    const headers = req.headersDistinct.authorization;
    const match = headers?.length === 1 ? /^Bearer ([^\s,]+)$/i.exec(headers[0] ?? "") : null;
    if (!match?.[1]) throw unauthorized();
    const window = Math.floor(Date.now() / 60000);
    if (window !== rateWindow) {
      rates.clear();
      rateWindow = window;
    }
    const key = createHash("sha256").update(match[1]).digest("hex");
    const count = rates.get(key) ?? 0;
    if (count >= 300 || (count === 0 && rates.size >= 10000))
      throw new HttpError(429, "RATE_LIMITED", "Too many requests", true);
    const principal = await resolvePrincipal(pool, config.verify, match[1], "rest");
    // Recheck after the asynchronous credential verification.
    const current = rates.get(key) ?? 0;
    if (current >= 300 || (current === 0 && rates.size >= 10000))
      throw new HttpError(429, "RATE_LIMITED", "Too many requests", true);
    rates.set(key, current + 1);
    res.locals.principal = principal;
    next();
  });

  router.use(voice);
  if (config.chat) router.use("/chat", config.chat.router);

  function route(
    operation: (req: Request, principal: Principal, db: Pool, res: Response) => Promise<unknown>,
  ) {
    return async (req: Request, res: Response) => {
      if (!pool) throw unavailable();
      const value = await operation(req, res.locals.principal as Principal, pool, res);
      if (value === undefined) res.status(204).end();
      else res.status(200).json(value);
    };
  }
  function noQuery(req: Request) {
    parseInput(empty, req.query);
  }
  function noBody(req: Request) {
    if (req.body !== undefined) parseInput(empty, req.body);
  }
  async function mutateCart(
    req: Request,
    p: Principal,
    db: Pool,
    res: Response,
    command: CartCommand,
  ) {
    const headers = req.headersDistinct["idempotency-key"];
    const key =
      headers === undefined
        ? undefined
        : parseInput(Id, headers.length === 1 ? headers[0] : undefined);
    const receipt = await applyCartCommand(db, p, { ...command, idempotencyKey: key });
    // A replay acknowledges its original committed version. The Cart body is
    // a separate, fresh authoritative read, including later edits or prices.
    res.set("X-Cart-Committed-Version", String(receipt.version));
    res.set("Access-Control-Expose-Headers", "X-Cart-Committed-Version");
    return getCart(db, p);
  }
  router.get(
    "/restaurants",
    route(async (req, p, db) => {
      noBody(req);
      return search(db, p, parseInput(DiscoveryQuery, req.query));
    }),
  );
  router.get(
    "/restaurants/:id/menu",
    route(async (req, p, db) => {
      noBody(req);
      return getMenu(
        db,
        p,
        parseInput(RestaurantId, req.params.id),
        parseInput(DiscoveryQuery, req.query),
      );
    }),
  );
  router.get(
    "/cart",
    route(async (req, p, db) => {
      noBody(req);
      noQuery(req);
      return getCart(db, p);
    }),
  );
  router.post(
    "/cart/items",
    route(async (req, p, db, res) => {
      noQuery(req);
      return mutateCart(req, p, db, res, { type: "add", ...parseInput(addCartBody, req.body) });
    }),
  );
  router.patch(
    "/cart/items/:dishId",
    route(async (req, p, db, res) => {
      noQuery(req);
      return mutateCart(req, p, db, res, {
        type: "set",
        dishId: parseInput(DishId, req.params.dishId),
        ...parseInput(setCartBody, req.body),
      });
    }),
  );
  router.delete(
    "/cart/items/:dishId",
    route(async (req, p, db, res) => {
      noBody(req);
      return mutateCart(req, p, db, res, {
        type: "remove",
        dishId: parseInput(DishId, req.params.dishId),
        ...parseInput(removeCartQuery, req.query),
      });
    }),
  );
  router.post(
    "/cart/swap",
    route(async (req, p, db, res) => {
      noQuery(req);
      return mutateCart(req, p, db, res, { type: "swap", ...parseInput(swapCartBody, req.body) });
    }),
  );
  router.put(
    "/cart/limits",
    route(async (req, p, db, res) => {
      noQuery(req);
      return mutateCart(req, p, db, res, {
        type: "tighten",
        ...parseInput(tightenCartBody, req.body),
      });
    }),
  );
  router.post(
    "/cart/reset",
    route(async (req, p, db, res) => {
      noQuery(req);
      return mutateCart(req, p, db, res, { type: "reset", ...parseInput(resetCartBody, req.body) });
    }),
  );
  router.post(
    "/confirmations/:id/approve",
    route(async (req, p, db) => {
      noQuery(req);
      const body = parseInput(z.strictObject({ stage: z.enum(["first", "extra"]) }), req.body);
      return approveOrder(db, p, parseInput(Id, req.params.id), body.stage);
    }),
  );
  router.post(
    "/orders/preview",
    route(async (req, p, db) => {
      noQuery(req);
      const body = parseInput(z.strictObject({ expectedVersion: Version.optional() }), req.body);
      return previewOrder(db, p, body.expectedVersion);
    }),
  );
  router.post(
    "/orders",
    route(async (req, p, db) => {
      noQuery(req);
      const body = parseInput(
        z.strictObject({ confirmationId: Id, highValueConfirmed: z.literal(true).optional() }),
        req.body,
      );
      return placeOrder(db, p, body.confirmationId, body.highValueConfirmed, config.demoClock);
    }),
  );
  router.get(
    "/orders",
    route(async (req, p, db) => {
      noBody(req);
      const query = parseInput(
        z.strictObject({
          limit: z
            .string()
            .regex(/^[1-9][0-9]*$/)
            .transform(Number)
            .pipe(OrderQuery.shape.limit.unwrap())
            .optional(),
          cursor: z
            .string()
            .min(1)
            .max(200)
            .regex(/^[A-Za-z0-9_-]+$/)
            .optional(),
        }),
        req.query,
      );
      return listOrders(db, p, query);
    }),
  );
  router.get(
    "/orders/:id",
    route(async (req, p, db) => {
      noQuery(req);
      noBody(req);
      return getOrder(db, p, parseInput(Id, req.params.id));
    }),
  );
  router.get("/orders/:id/events", async (req, res) => {
    noQuery(req);
    noBody(req);
    if (!pool) throw unavailable();
    await streams.open(
      pool,
      res.locals.principal as Principal,
      parseInput(Id, req.params.id),
      eventCursor(req.headersDistinct["last-event-id"]),
      res,
    );
  });
  router.post(
    "/orders/:id/cancel",
    route(async (req, p, db) => {
      noQuery(req);
      parseInput(empty, req.body);
      return cancelOrder(db, p, parseInput(Id, req.params.id), config.clock);
    }),
  );
  router.get(
    "/profile",
    route(async (req, p, db) => {
      noQuery(req);
      noBody(req);
      return getProfile(db, p);
    }),
  );
  router.put(
    "/profile",
    route(async (req, p, db) => {
      noQuery(req);
      return saveProfile(db, p, parseInput(Profile, req.body));
    }),
  );
  router.get(
    "/addresses",
    route(async (req, p, db) => {
      noQuery(req);
      noBody(req);
      return listAddresses(db, p);
    }),
  );
  router.post(
    "/addresses",
    route(async (req, p, db) => {
      noQuery(req);
      const headers = req.headersDistinct["idempotency-key"];
      const key = parseInput(Id, headers?.length === 1 ? headers[0] : undefined);
      return addAddress(db, p, parseInput(AddressInput, req.body), key);
    }),
  );
  router.put(
    "/addresses/:id",
    route(async (req, p, db) => {
      noQuery(req);
      return replaceAddress(
        db,
        p,
        parseInput(Id, req.params.id),
        parseInput(AddressUpdate, req.body),
      );
    }),
  );
  router.delete(
    "/addresses/:id",
    route(async (req, p, db) => {
      noBody(req);
      await archiveAddress(
        db,
        p,
        parseInput(Id, req.params.id),
        parseInput(versionQuery, req.query).version,
      );
    }),
  );
  router.get(
    "/tokens",
    route(async (req, p, db) => {
      noQuery(req);
      noBody(req);
      return listGrants(db, p);
    }),
  );
  router.post(
    "/tokens",
    route(async (req, p, db) => {
      noQuery(req);
      parseInput(empty, req.body);
      return issueGrant(db, p);
    }),
  );
  router.delete(
    "/tokens/:id",
    route(async (req, p, db) => {
      noQuery(req);
      noBody(req);
      await revokeGrant(db, p, parseInput(Id, req.params.id));
    }),
  );
  router.use((_req: Request, _res: Response, next: NextFunction) =>
    next(new HttpError(404, "NOT_FOUND", "Resource not found")),
  );
  router.use(errorHandler);
  return router;
}
