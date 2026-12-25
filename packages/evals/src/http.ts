import { chat } from "../../../apps/server/src/http/contracts.ts";

type Frame = ReturnType<typeof chat.Frame.parse>;
export class HttpFailure extends Error {
  constructor(phase: string, status: number) {
    super(`${phase} HTTP ${status}`);
  }
}
export function wire(base: string, runner: string, signal?: AbortSignal, observe?: () => void) {
  return async (path: string, token?: string, body?: unknown, timeout = 5000) => {
    signal?.throwIfAborted();
    observe?.();
    const deadline = AbortSignal.timeout(timeout);
    const response = await fetch(new URL(`/api${path}`, base), {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      headers: {
        Accept: path === "/chat/turns" ? "text/event-stream" : "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(path.startsWith("/chat/") ? { "X-Eval-Runner-Secret": runner } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new HttpFailure(path.split("/")[1] ?? "api", response.status);
    }
    return response;
  };
}

export async function frames(response: Response) {
  if (!response.headers.get("content-type")?.startsWith("text/event-stream") || !response.body)
    throw new Error("Missing SSE");
  const result: Frame[] = [];
  const reader = response.body
    .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }))
    .getReader();
  let pending = "";
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > 256 * 1024) throw new Error("SSE evidence exceeded size bound");
      pending += chunk.value;
      let end = pending.indexOf("\n\n");
      while (end >= 0) {
        const [event, data, extra] = pending.slice(0, end).split("\n");
        if (!data?.startsWith("data: ") || extra !== undefined) throw new Error("Malformed SSE");
        const frame = chat.Frame.parse(JSON.parse(data.slice(6)));
        if (
          event !== `event: ${frame.type}` ||
          frame.seq !== result.length + 1 ||
          (result.length && frame.turnId !== result[0]?.turnId)
        )
          throw new Error("Invalid SSE sequence");
        result.push(frame);
        pending = pending.slice(end + 2);
        end = pending.indexOf("\n\n");
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const started = result[0];
  const done = result.at(-1);
  if (
    pending ||
    started?.type !== "started" ||
    done?.type !== "done" ||
    result.filter((frame) => ["started", "done"].includes(frame.type)).length !== 2
  )
    throw new Error("Incomplete SSE");
  return { started, done: done.payload, result };
}
