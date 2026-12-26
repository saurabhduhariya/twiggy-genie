import { afterEach, expect, it, vi } from "vitest";
import { createRealTransport } from "./real";

vi.mock("./auth", () => ({
  createBrowserAuth: () => ({
    access: async (signal: AbortSignal) => ({ token: "test-bearer", signal }),
  }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps chat open through the server lease and interrupts a silent request at 75 seconds", async () => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((delay) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), delay);
    return controller.signal;
  });
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  fetch.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }),
  );

  const transport = createRealTransport({ url: "https://auth.example.test", key: "unused" });
  const turn = transport.turn({ text: "Find a meal", requestId: crypto.randomUUID() });
  const interrupted = expect(turn[Symbol.asyncIterator]().next()).rejects.toEqual({
    kind: "interrupted",
  });
  await vi.advanceTimersByTimeAsync(68_000);
  const requestSignal = fetch.mock.calls[0]?.[1]?.signal;
  expect(requestSignal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(7_000);
  await interrupted;
  expect(fetch).toHaveBeenCalledOnce();
});
