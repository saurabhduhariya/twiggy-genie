import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import type { Principal } from "../auth/principal.ts";
import { authorizeChat } from "../genie/actor.ts";
import type { Genie } from "../genie/controller.ts";
import { chat, Id } from "./contracts.ts";
import { HttpError, unavailable } from "./errors.ts";

const empty = z.strictObject({});
const headers = { "Content-Type": "text/event-stream; charset=utf-8", "X-Accel-Buffering": "no" };
type Frame = ReturnType<typeof chat.Frame.parse>;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, "INVALID_REQUEST", "Invalid chat request");
  return result.data;
}

function waitForDrain(res: Response, signal: AbortSignal) {
  if (signal.aborted || res.destroyed) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    function settle(drained: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      res.off("drain", drain);
      resolve(drained);
    }
    function stop() {
      settle(false);
    }
    function drain() {
      settle(true);
    }
    const timer = setTimeout(stop, 3000);
    timer.unref();
    signal.addEventListener("abort", stop, { once: true });
    res.once("drain", drain);
  });
}

export function createChatRoutes(genie: Genie, runnerSecret?: string) {
  const active = new Map<AbortController, Promise<void>>();
  let stopping = false;
  const router = express.Router({ strict: true, caseSensitive: true });
  function actor(req: Request, res: Response) {
    parse(empty, req.query);
    return authorizeChat(
      res.locals.principal as Principal,
      req.headersDistinct["x-eval-runner-secret"],
      runnerSecret,
    );
  }

  router.post("/turns", async (req, res) => {
    if (stopping) throw unavailable();
    const principal = actor(req, res);
    if (!req.accepts("text/event-stream"))
      throw new HttpError(406, "INVALID_REQUEST", "Expected text/event-stream");
    const input = parse(chat.TurnInput, req.body);
    res.locals.requestId = input.requestId;
    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    res.once("close", onClose);
    const reserved = await genie.store.reserve(principal, input).catch((error: unknown) => {
      res.off("close", onClose);
      throw error;
    });

    const task = async () => {
      let seq = 0;
      const signal = disconnected.signal;
      async function write(event: Pick<Frame, "type" | "payload">) {
        if (signal.aborted || res.destroyed) return;
        const frame = chat.Frame.parse({ ...event, seq: ++seq, turnId: reserved.id });
        const drained = res.write(`event: ${frame.type}\ndata: ${JSON.stringify(frame)}\n\n`);
        if (!drained && !(await waitForDrain(res, signal))) {
          disconnected.abort();
          res.destroy();
        }
      }
      try {
        if (stopping) disconnected.abort();
        if (!signal.aborted) {
          res.status(200).set(headers);
          res.flushHeaders();
        }
        await write({
          type: "started",
          payload: {
            conversationId: reserved.conversationId,
            requestId: input.requestId,
            version: reserved.version,
          },
        });
        await genie.run(principal, reserved, signal, write);
        if (!res.destroyed) res.end();
      } catch {
        // A receipt may already exist even when the stream cannot deliver a
        // valid final frame. The owner can recover via GET without replay.
        res.destroy();
      } finally {
        res.off("close", onClose);
      }
    };
    const running = task();
    active.set(disconnected, running);
    try {
      await running;
    } finally {
      active.delete(disconnected);
    }
  });

  router.get("/requests/:requestId", async (req, res) => {
    const principal = actor(req, res);
    const id = parse(Id, req.params.requestId);
    res.json(await genie.store.lookup(principal, id));
  });

  router.get("/:conversationId", async (req, res) => {
    const principal = actor(req, res);
    const id = parse(Id, req.params.conversationId);
    res.json(await genie.store.get(principal, id));
  });

  return {
    router,
    async stop() {
      stopping = true;
      for (const controller of active.keys()) controller.abort();
      await Promise.allSettled(active.values());
      genie.vault.clear();
    },
  };
}

export type ChatRoutes = ReturnType<typeof createChatRoutes>;
