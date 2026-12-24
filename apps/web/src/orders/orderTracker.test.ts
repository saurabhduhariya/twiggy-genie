import { afterEach, describe, expect, it, vi } from "vitest";
import type { Order, StatusEvent, TwiggyTransport } from "@twiggy/contracts";
import { id, placed, timeline } from "@twiggy/contracts/fixtures";
import { createOrderTrackerRegistry, computeReconnectDelayMs } from "./orderTracker";

function makeTransport(overrides: Partial<TwiggyTransport> = {}): TwiggyTransport {
  const unimplemented = () => {
    throw new Error("Unexpected transport operation");
  };
  return {
    session: unimplemented,
    signIn: unimplemented,
    signUp: unimplemented,
    signOut: unimplemented,
    requestReset: unimplemented,
    updatePassword: unimplemented,
    profile: unimplemented,
    saveProfile: unimplemented,
    addresses: unimplemented,
    addAddress: unimplemented,
    replaceAddress: unimplemented,
    archiveAddress: unimplemented,
    search: unimplemented,
    menu: unimplemented,
    cart: unimplemented,
    resetCart: unimplemented,
    turn: unimplemented,
    conversation: unimplemented,
    lookupTurn: unimplemented,
    orders: unimplemented,
    order: unimplemented,
    events: unimplemented,
    grants: unimplemented,
    issueGrant: unimplemented,
    revokeGrant: unimplemented,
    onSession: () => () => {},
    ...overrides,
  };
}

function orderAt(seq: number): Order {
  const lastEvent = timeline.find((event) => event.seq === seq);
  if (!lastEvent) throw new Error(`Missing fixture event ${seq}`);
  return {
    ...placed,
    status: lastEvent.status,
    events: timeline.slice(0, seq),
  };
}

async function waitUntil(predicate: () => boolean, maxRounds = 100): Promise<void> {
  for (let i = 0; i < maxRounds; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Timed out waiting for order tracker update");
}

afterEach(() => {
  vi.useRealTimers();
});

describe("R5 order tracking controller", () => {
  it("resumes after the snapshot cursor, applies valid events, and stops at terminal status", async () => {
    const cursors: number[] = [];
    let streamCalls = 0;
    let streamSignal: AbortSignal | undefined;
    const transport = makeTransport({
      async order(orderId) {
        expect(orderId).toBe(placed.id);
        return placed;
      },
      async *events(orderId, afterSeq, signal) {
        expect(orderId).toBe(placed.id);
        cursors.push(afterSeq);
        streamSignal = signal;
        streamCalls += 1;
        for (const event of timeline.slice(1)) yield event;
      },
    });
    const registry = createOrderTrackerRegistry({
      transport,
      baseReconnectMs: 0,
      maxReconnectAttempts: 2,
    });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "terminal");
    const snapshot = registry.getSnapshot(placed.id);
    expect(cursors).toEqual([1]);
    expect(snapshot.lastSeq).toBe(5);
    expect(snapshot.order?.status).toBe("DELIVERED");
    expect(snapshot.events.map((event) => event.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(streamCalls).toBe(1);
    expect(streamSignal?.aborted).toBe(true);

    unsubscribe();
    registry.dispose();
  });

  it("rejects a sequence gap, reconciles the order, and resumes after the recovered cursor", async () => {
    const cursors: number[] = [];
    let orderCalls = 0;
    const transport = makeTransport({
      async order() {
        orderCalls += 1;
        return orderCalls === 1 ? placed : orderAt(3);
      },
      async *events(_orderId, afterSeq) {
        cursors.push(afterSeq);
        if (cursors.length === 1) {
          yield timeline[2] as StatusEvent; // seq 3; seq 2 is missing
          return;
        }
        yield* timeline.slice(3);
      },
    });
    const registry = createOrderTrackerRegistry({ transport, baseReconnectMs: 0 });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "terminal");
    expect(orderCalls).toBe(2);
    expect(cursors).toEqual([1, 1, 3]);
    expect(registry.getSnapshot(placed.id).order?.status).toBe("DELIVERED");
    expect(registry.getSnapshot(placed.id).events).toEqual(
      registry.getSnapshot(placed.id).order?.events,
    );
    expect(registry.getSnapshot(placed.id).lastSeq).toBe(
      registry.getSnapshot(placed.id).order?.events.at(-1)?.seq,
    );

    unsubscribe();
    registry.dispose();
  });

  it("deduplicates repeated events and reconciles conflicting duplicates before resuming", async () => {
    const cursors: number[] = [];
    let orderCalls = 0;
    const conflictingDuplicate: StatusEvent = {
      ...(timeline[1] as StatusEvent),
      occurredAt: (timeline[2] as StatusEvent).occurredAt,
    };
    const transport = makeTransport({
      async order() {
        orderCalls += 1;
        return orderAt(2);
      },
      async *events(_orderId, afterSeq) {
        cursors.push(afterSeq);
        if (cursors.length === 1) {
          yield timeline[0] as StatusEvent;
          yield timeline[1] as StatusEvent;
          yield timeline[1] as StatusEvent;
          yield conflictingDuplicate;
          return;
        }
        yield* timeline.slice(2);
      },
    });
    const registry = createOrderTrackerRegistry({ transport, baseReconnectMs: 0 });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "terminal");
    expect(orderCalls).toBe(1);
    expect(cursors).toEqual([1, 2]);
    expect(registry.getSnapshot(placed.id).events.map((event) => event.seq)).toEqual([
      1, 2, 3, 4, 5,
    ]);

    unsubscribe();
    registry.dispose();
  });

  it("keeps a disconnected indicator while polling authoritative snapshots every five seconds", async () => {
    vi.useFakeTimers();
    let orderCalls = 0;
    const transport = makeTransport({
      async order() {
        orderCalls += 1;
        return orderCalls === 1 ? placed : orderAt(2);
      },
      events() {
        throw { kind: "interrupted" };
      },
    });
    const registry = createOrderTrackerRegistry({
      transport,
      maxReconnectAttempts: 0,
      pollIntervalMs: 5000,
    });
    const unsubscribe = registry.subscribe(placed.id, () => {});

    await vi.waitFor(() => {
      expect(registry.getSnapshot(placed.id).connection).toBe("disconnected");
    });
    expect(orderCalls).toBe(2);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(orderCalls).toBe(3));
    expect(registry.getSnapshot(placed.id).order?.status).toBe("ACCEPTED");
    expect(registry.getSnapshot(placed.id).connection).toBe("disconnected");

    unsubscribe();
    registry.dispose();
  });

  it("rejects an invalid status transition and reconciles instead of rendering it", async () => {
    let orderCalls = 0;
    const acceptedAt = timeline.find((event) => event.seq === 2)?.occurredAt;
    if (!acceptedAt) throw new Error("Missing accepted fixture event");
    const invalidTransition: StatusEvent = {
      seq: 2,
      status: "PREPARING",
      occurredAt: acceptedAt,
    };
    const transport = makeTransport({
      async order() {
        orderCalls += 1;
        return placed;
      },
      async *events() {
        yield invalidTransition;
      },
    });
    const registry = createOrderTrackerRegistry({ transport, baseReconnectMs: 0 });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => orderCalls >= 2);
    const snapshot = registry.getSnapshot(placed.id);
    expect(snapshot.order?.status).toBe("PLACED");
    expect(snapshot.lastSeq).toBe(1);
    expect(snapshot.notice).toContain("invalid order status transition");

    unsubscribe();
    registry.dispose();
  });

  it("rejects mismatched order snapshots and bounds exponential reconnect delays", async () => {
    const otherOrder = { ...placed, id: id(999) };
    const transport = makeTransport({
      async order() {
        return otherOrder;
      },
      async *events() {},
    });
    const registry = createOrderTrackerRegistry({ transport });
    const unsubscribe = registry.subscribe(placed.id, () => {});

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "error");
    expect(registry.getSnapshot(placed.id).order).toBeNull();
    expect(registry.getSnapshot(placed.id).errorMessage).toContain("mismatched");
    expect(computeReconnectDelayMs(0)).toBe(1000);
    expect(computeReconnectDelayMs(1)).toBe(2000);
    expect(computeReconnectDelayMs(99)).toBe(30_000);

    unsubscribe();
    registry.dispose();
  });

  it("reconciles a valid history prefix and rejects conflicts in historical timestamps", () => {
    const registry = createOrderTrackerRegistry({
      transport: makeTransport(),
    });
    const acceptedSnapshot = orderAt(3);
    registry.applyAuthoritativeOrder(acceptedSnapshot);
    expect(registry.getSnapshot(placed.id).events).toEqual(acceptedSnapshot.events);
    expect(registry.getSnapshot(placed.id).lastSeq).toBe(3);

    const conflictingSnapshot: Order = {
      ...acceptedSnapshot,
      events: acceptedSnapshot.events.map((event, index) =>
        index === 0
          ? {
              ...event,
              occurredAt: new Date(Date.parse(event.occurredAt) + 1).toISOString(),
            }
          : event,
      ),
    };
    registry.applyAuthoritativeOrder(conflictingSnapshot);

    const snapshot = registry.getSnapshot(placed.id);
    expect(snapshot.order).toEqual(acceptedSnapshot);
    expect(snapshot.events).toEqual(acceptedSnapshot.events);
    expect(snapshot.lastSeq).toBe(3);
    expect(snapshot.notice).toContain("conflicting historical");
    registry.dispose();
  });

  it("does not reopen a terminal cancellation from a conflicting later snapshot", () => {
    const cancelled: Order = {
      ...placed,
      status: "CANCELLED",
      events: [
        ...(timeline.slice(0, 2) as StatusEvent[]),
        {
          seq: 3,
          status: "CANCELLED",
          occurredAt: timeline[2]?.occurredAt ?? "2026-12-22T10:00:00.000Z",
        },
      ],
    };
    const registry = createOrderTrackerRegistry({
      transport: makeTransport(),
    });
    registry.applyAuthoritativeOrder(cancelled);
    registry.applyAuthoritativeOrder(orderAt(3));
    registry.applyAuthoritativeOrder(orderAt(5));

    const snapshot = registry.getSnapshot(placed.id);
    expect(snapshot.order?.status).toBe("CANCELLED");
    expect(snapshot.lastSeq).toBe(3);
    expect(snapshot.events).toEqual(cancelled.events);
    expect(snapshot.notice).toContain("conflicting historical");
    registry.dispose();
  });

  it("does not cache an event that makes the authoritative order snapshot malformed", async () => {
    const firstEvent = timeline[0];
    if (!firstEvent) throw new Error("Missing the initial placed event");
    const malformedHistoryEvent: StatusEvent = {
      seq: 2,
      status: "ACCEPTED",
      occurredAt: new Date(Date.parse(firstEvent.occurredAt) - 1000).toISOString(),
    };
    const cursors: number[] = [];
    let streamCalls = 0;
    const transport = makeTransport({
      async order() {
        return placed;
      },
      async *events(_orderId, afterSeq) {
        cursors.push(afterSeq);
        streamCalls += 1;
        if (streamCalls === 1) {
          yield malformedHistoryEvent;
          return;
        }
        yield* timeline.slice(1);
      },
    });
    const registry = createOrderTrackerRegistry({ transport, baseReconnectMs: 0 });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "terminal");
    expect(cursors).toEqual([1, 1]);
    expect(registry.getSnapshot(placed.id).events).toEqual(timeline);
    expect(registry.getSnapshot(placed.id).order?.status).toBe("DELIVERED");
    unsubscribe();
    registry.dispose();
  });

  it("prevents overlapping poll requests and aborts the outstanding poll on unsubscribe", async () => {
    vi.useFakeTimers();
    let resolvePoll!: (order: Order) => void;
    let orderCalls = 0;
    let pollSignal: AbortSignal | undefined;
    const pendingPoll = new Promise<Order>((resolve) => {
      resolvePoll = resolve;
    });
    const transport = makeTransport({
      order(_orderId, signal) {
        orderCalls += 1;
        if (orderCalls === 1) return Promise.resolve(placed);
        pollSignal = signal;
        return pendingPoll;
      },
      events() {
        throw { kind: "interrupted" };
      },
    });
    const registry = createOrderTrackerRegistry({
      transport,
      maxReconnectAttempts: 0,
      pollIntervalMs: 5000,
    });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await vi.waitFor(() => {
      expect(registry.getSnapshot(placed.id).connection).toBe("disconnected");
    });
    expect(orderCalls).toBe(1);
    await vi.advanceTimersByTimeAsync(5000);
    await vi.waitFor(() => expect(orderCalls).toBe(2));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(orderCalls).toBe(2);

    unsubscribe();
    expect(pollSignal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(orderCalls).toBe(2);
    resolvePoll(placed);
    registry.dispose();
  });

  it("manually reconnects tracking after the retry limit is exhausted", async () => {
    const cursors: number[] = [];
    let streamCalls = 0;
    const transport = makeTransport({
      async order() {
        return placed;
      },
      async *events(_orderId, afterSeq) {
        cursors.push(afterSeq);
        streamCalls += 1;
        if (streamCalls === 1) {
          throw { kind: "interrupted" };
        }
        yield* timeline.slice(1);
      },
    });
    const registry = createOrderTrackerRegistry({
      transport,
      baseReconnectMs: 0,
      maxReconnectAttempts: 0,
    });
    const unsubscribe = registry.subscribe(placed.id, () => {}, placed);

    await waitUntil(() => registry.getSnapshot(placed.id).connection === "disconnected");
    await registry.refreshNow(placed.id);
    await waitUntil(() => registry.getSnapshot(placed.id).connection === "terminal");
    expect(cursors).toEqual([1, 1]);
    expect(registry.getSnapshot(placed.id).order?.status).toBe("DELIVERED");
    unsubscribe();
    registry.dispose();
  });

  it("ignores late account-A snapshots after disposal and starts account B with isolated order state", async () => {
    let resolveAccountAOrder!: (order: Order) => void;
    let accountAOrderCalls = 0;
    const accountAOrder = new Promise<Order>((resolve) => {
      resolveAccountAOrder = resolve;
    });
    const accountA = createOrderTrackerRegistry({
      transport: makeTransport({
        order() {
          accountAOrderCalls += 1;
          return accountAOrder;
        },
      }),
    });
    const unsubscribeA = accountA.subscribe(placed.id, () => {});
    await waitUntil(() => accountAOrderCalls === 1);
    unsubscribeA();
    accountA.dispose();

    resolveAccountAOrder({ ...placed, status: "CANCELLED" });
    await Promise.resolve();
    await Promise.resolve();
    expect(accountA.getSnapshot(placed.id).order).toBeNull();

    const accountB = createOrderTrackerRegistry({
      transport: makeTransport({
        async order() {
          return orderAt(3);
        },
        events() {
          throw { kind: "interrupted" };
        },
      }),
      maxReconnectAttempts: 0,
    });
    const unsubscribeB = accountB.subscribe(placed.id, () => {});
    await waitUntil(() => accountB.getSnapshot(placed.id).order?.status === "PREPARING");
    expect(accountB.getSnapshot(placed.id).order?.events.at(-1)?.seq).toBe(3);
    expect(accountA.getSnapshot(placed.id).order).toBeNull();

    unsubscribeB();
    accountB.dispose();
  });
});
