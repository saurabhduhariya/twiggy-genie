import { expect, it } from "vitest";
import { decodeEvents } from "./sse";

function bytes(text: string) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

it("joins split UTF-8, CRLF and multiline data and skips heartbeat comments", async () => {
  const response = bytes(
    ': heartbeat\r\n\r\nevent: delta\r\ndata: {"text":\r\ndata: "₹600"}\r\n\r\nevent: status\nid: 2\ndata: {"seq":2}\n\n',
  );
  const events = [];
  for await (const event of decodeEvents(response, new AbortController().signal))
    events.push(event);
  expect(events).toEqual([
    { event: "delta", data: { text: "₹600" } },
    { event: "status", id: "2", data: { seq: 2 } },
  ]);
});

it("rejects truncated data and invalid UTF-8 instead of accepting an incomplete approval frame", async () => {
  const signal = new AbortController().signal;
  await expect(
    decodeEvents(bytes('event: preview\ndata: {"partial":true}\n'), signal).next(),
  ).rejects.toEqual({ kind: "interrupted" });
  const invalid = new Response(Uint8Array.of(0xff), {
    headers: { "Content-Type": "text/event-stream" },
  });
  await expect(decodeEvents(invalid, signal).next()).rejects.toEqual({ kind: "invalid_response" });
});

it("cancels an open read when the account or subscriber is aborted", async () => {
  const abort = new AbortController();
  let cancelled = false;
  const body = new ReadableStream({
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(body, { headers: { "Content-Type": "text/event-stream" } });
  const pending = decodeEvents(response, abort.signal).next();
  abort.abort();
  await expect(pending).rejects.toEqual({ kind: "aborted" });
  expect(cancelled).toBe(true);
});
