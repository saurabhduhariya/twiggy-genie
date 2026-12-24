import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import type { Response } from "express";
import type { Principal } from "../auth/principal.ts";
import { requireScope, withOwner } from "../auth/principal.ts";
import type { Pool } from "../db/pool.ts";
import { Version } from "../http/contracts.ts";
import { HttpError, unauthorized, unavailable } from "../http/errors.ts";
import { readOrderTimeline } from "./history.ts";

const pollMs = 1000;
const heartbeatMs = 15000;
const backpressureMs = 5000;
const maxStreams = 100;
const maxOwnerStreams = 4;

export function eventCursor(headers: string[] | undefined) {
  if (headers === undefined) return 0;
  const raw = headers[0];
  if (
    headers.length !== 1 ||
    !raw ||
    !/^(0|[1-9][0-9]*)$/.test(raw) ||
    !Version.safeParse(Number(raw)).success
  )
    throw new HttpError(400, "INVALID_REQUEST", "Invalid event cursor");
  return Number(raw);
}

async function loadEvents(pool: Pool, principal: Principal, id: string, after: number) {
  return withOwner(pool, principal, async (client) => {
    const timeline = await readOrderTimeline(client, principal.userId, id);
    const last = timeline.events.at(-1);
    if (!last || after > last.seq)
      throw new HttpError(400, "INVALID_REQUEST", "Invalid event cursor");
    return {
      events: timeline.events.filter((event) => event.seq > after),
      terminal: timeline.status === "DELIVERED" || timeline.status === "CANCELLED",
    };
  });
}

// Each write is bounded and waits for drain before another write or poll.
// The response close signal interrupts the wait immediately.
async function writeFrame(res: Response, frame: string, signal: AbortSignal) {
  signal.throwIfAborted();
  if (res.destroyed || res.writableEnded) throw new Error("Stream closed");
  if (res.write(frame)) return;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), backpressureMs);
  try {
    await once(res, "drain", { signal: AbortSignal.any([signal, timeout.signal]) });
  } finally {
    clearTimeout(timer);
  }
}

async function streamEvents(
  pool: Pool,
  principal: Principal,
  id: string,
  after: number,
  res: Response,
  signal: AbortSignal,
) {
  // Validate ownership, credential and cursor before committing SSE headers.
  let batch = await loadEvents(pool, principal, id, after);
  if (signal.aborted || res.destroyed) return;
  // The owner check can precede a bounded database wait for the timeline.
  if (Date.now() >= principal.expiresAt) throw unauthorized();
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    "X-Accel-Buffering": "no",
  });
  // Express has no compression middleware; no-transform also instructs proxies.
  res.flushHeaders();
  let heartbeat = performance.now();
  let failures = 0;
  try {
    while (!signal.aborted && Date.now() < principal.expiresAt) {
      for (const event of batch.events) {
        if (Date.now() >= principal.expiresAt) return;
        await writeFrame(
          res,
          `id: ${event.seq}\nevent: status\ndata: ${JSON.stringify(event)}\n\n`,
          signal,
        );
        after = event.seq;
      }
      if (batch.terminal) return;
      if (performance.now() - heartbeat >= heartbeatMs) {
        await writeFrame(res, ": heartbeat\n\n", signal);
        heartbeat = performance.now();
      }
      // No query is in flight while sleeping or waiting for a client to drain.
      // Retry transient DB failures without emitting cached events/heartbeats.
      for (;;) {
        await delay(pollMs, undefined, { signal });
        try {
          batch = await loadEvents(pool, principal, id, after);
          failures = 0;
          break;
        } catch (error) {
          if (signal.aborted || Date.now() >= principal.expiresAt) return;
          if (error instanceof HttpError && error.status < 500) return;
          if (++failures >= 3) return;
        }
      }
    }
  } catch {
    // Disconnect or backpressure deadline. Do not write a JSON error after
    // streaming headers or leave a stalled socket open.
    res.destroy();
  } finally {
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}

export function createOrderStreams() {
  const active = new Map<
    AbortController,
    { ownerId: string; response: Response; done: Promise<void> }
  >();
  let stopping = false;
  return {
    open(pool: Pool, principal: Principal, id: string, after: number, response: Response) {
      requireScope(principal, "commerce");
      if (stopping) throw unavailable();
      if (
        active.size >= maxStreams ||
        [...active.values()].filter((stream) => stream.ownerId === principal.userId).length >=
          maxOwnerStreams
      )
        throw new HttpError(429, "RATE_LIMITED", "Too many active order streams", true);
      const controller = new AbortController();
      const close = () => controller.abort();
      response.once("close", close);
      response.once("error", close);
      const done = streamEvents(pool, principal, id, after, response, controller.signal).finally(
        () => {
          response.removeListener("close", close);
          response.removeListener("error", close);
          active.delete(controller);
        },
      );
      active.set(controller, { ownerId: principal.userId, response, done });
      return done;
    },
    async stop() {
      stopping = true;
      const pending = [...active.entries()];
      for (const [controller, stream] of pending) {
        controller.abort();
        // Destroy any backpressured socket so HTTP shutdown can finish.
        stream.response.destroy();
      }
      await Promise.allSettled(pending.map(([, stream]) => stream.done));
    },
  };
}
export type OrderStreams = ReturnType<typeof createOrderStreams>;
