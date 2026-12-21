/// <reference lib="es2026.array" />
import { expect, it } from "vitest";
import { id, scenarios } from "@twiggy/contracts/fixtures";
import { createPlayback } from "./playback";
it("correlates interrupted requests without replay", async () => {
  const client = createPlayback(scenarios.M07lost);
  const requestId = id(800);
  await expect(
    Array.fromAsync(client.turn({ requestId, text: "Show dinner" })),
  ).rejects.toMatchObject({ kind: "interrupted" });
  const { conversationId } = await client.lookupTurn(requestId);
  const c = await client.conversation(conversationId);
  expect(c.turns[0]?.requestId).toBe(requestId);
});
it("blocks unscripted and duplicate approval actions", async () => {
  const client = createPlayback(scenarios.M06);
  const [first, second, third] = scenarios.M06;
  if (!first || !second || !third) throw Error("incomplete fixture");
  await Array.fromAsync(client.turn(...first.args));
  await Array.fromAsync(client.turn(...second.args));
  await expect(Array.fromAsync(client.turn(...second.args))).rejects.toThrow();
  const frames = await Array.fromAsync(client.turn(...third.args));
  expect(frames.filter((f) => f.type === "order")).toHaveLength(1);
});
it("has no fallback on abort or unknown operations", async () => {
  const client = createPlayback(scenarios.M09);
  await expect(client.grants(AbortSignal.abort())).rejects.toMatchObject({ kind: "aborted" });
  await expect(client.profile()).rejects.toThrow();
  expect(await client.grants()).toEqual({ tokens: [] });
});
it("replays order events after the specified cursor", async () => {
  const client = createPlayback(scenarios.M08);
  await client.orders({});
  await client.order(id(3));
  const received: number[] = [];
  async function read() {
    for await (const e of client.events(id(3), 0)) received.push(e.seq);
  }
  await expect(read()).rejects.toMatchObject({ kind: "interrupted" });
  for await (const e of client.events(id(3), 2)) received.push(e.seq);
  expect(received).toEqual([1, 2, 3, 4, 5]);
});
it("correlates each error with the UI request rather than the fixture key", async () => {
  const client = createPlayback(scenarios.M07);
  const frames = await Array.fromAsync(client.turn({ requestId: id(900), text: "Show dinner" }));
  expect(frames.find((f) => f.type === "error")?.payload.error.requestId).toBe(id(900));
});
