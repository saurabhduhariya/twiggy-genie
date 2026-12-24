import {
  Order,
  StatusEvent,
  type Order as OrderType,
  type Status,
  type StatusEvent as StatusEventType,
  type TwiggyTransport,
} from "@twiggy/contracts";
import { isAbortedError, normalizeError } from "../auth/errors";

export const ORDER_PROGRESSION: readonly Status[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export const TERMINAL_STATUSES = new Set<Status>(["DELIVERED", "CANCELLED"]);

export function isTerminalStatus(status: Status): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function isCancellableStatus(status: Status): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

export function isValidStatusTransition(from: Status, to: Status): boolean {
  if (from === "PLACED") return to === "ACCEPTED" || to === "CANCELLED";
  if (from === "ACCEPTED") return to === "PREPARING" || to === "CANCELLED";
  if (from === "PREPARING") return to === "OUT_FOR_DELIVERY";
  if (from === "OUT_FOR_DELIVERY") return to === "DELIVERED";
  return false;
}

export type TrackingConnectionState =
  | "idle"
  | "loading"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "terminal"
  | "error";

export type OrderTrackingSnapshot = {
  orderId: string;
  order: OrderType | null;
  connection: TrackingConnectionState;
  lastSeq: number;
  events: readonly StatusEventType[];
  errorMessage: string | null;
  notice: string | null;
  reconnectAttempt: number;
};

export type OrderTrackerOptions = {
  transport: TwiggyTransport;
  baseReconnectMs?: number;
  maxReconnectMs?: number;
  pollIntervalMs?: number;
  maxReconnectAttempts?: number;
};

export type OrderTrackerRegistry = {
  getSnapshot(orderId: string): OrderTrackingSnapshot;
  subscribe(orderId: string, listener: () => void, initialOrder?: OrderType | null): () => void;
  applyAuthoritativeOrder(order: OrderType): void;
  refreshNow(orderId: string): Promise<void>;
  dispose(): void;
};

function makeInitialSnapshot(orderId: string, initialOrder?: OrderType | null): OrderTrackingSnapshot {
  const validInitial = initialOrder && initialOrder.id === orderId ? initialOrder : null;
  const terminal = validInitial ? isTerminalStatus(validInitial.status) : false;
  const initialEvents = validInitial?.events ?? [];
  return {
    orderId,
    order: validInitial,
    connection: validInitial ? (terminal ? "terminal" : "loading") : "idle",
    lastSeq: initialEvents.at(-1)?.seq ?? 0,
    events: initialEvents,
    errorMessage: null,
    notice: null,
    reconnectAttempt: 0,
  };
}

export function computeReconnectDelayMs(
  attempt: number,
  baseMs = 1000,
  maxMs = 30_000,
): number {
  const clampedAttempt = Math.max(0, attempt);
  const delay = baseMs * 2 ** clampedAttempt;
  return Math.min(maxMs, delay);
}

type OrderEntry = {
  orderId: string;
  snapshot: OrderTrackingSnapshot;
  listeners: Set<() => void>;
  acceptedBySeq: Map<number, StatusEventType>;
  running: boolean;
  disposed: boolean;
  runToken: number;
  abortController: AbortController | null;
  snapshotAbortController: AbortController | null;
  pollTimer: ReturnType<typeof setInterval> | null;
  pollAbortController: AbortController | null;
  pollInFlight: boolean;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectWake: (() => void) | null;
};

export function createOrderTrackerRegistry(options: OrderTrackerOptions): OrderTrackerRegistry {
  const {
    transport,
    baseReconnectMs = 1000,
    maxReconnectMs = 30_000,
    pollIntervalMs = 5000,
    maxReconnectAttempts = 12,
  } = options;

  const entries = new Map<string, OrderEntry>();
  let registryDisposed = false;

  function emit(entry: OrderEntry) {
    for (const listener of entry.listeners) {
      listener();
    }
  }

  function setSnapshot(entry: OrderEntry, next: OrderTrackingSnapshot) {
    entry.snapshot = next;
    emit(entry);
  }

  function stopTimersAndStream(entry: OrderEntry) {
    entry.runToken += 1;
    entry.running = false;
    if (entry.abortController) {
      entry.abortController.abort();
      entry.abortController = null;
    }
    entry.snapshotAbortController?.abort();
    entry.snapshotAbortController = null;
    if (entry.pollTimer !== null) {
      clearInterval(entry.pollTimer);
      entry.pollTimer = null;
    }
    entry.pollAbortController?.abort();
    entry.pollAbortController = null;
    entry.pollInFlight = false;
    if (entry.reconnectTimer !== null) {
      clearTimeout(entry.reconnectTimer);
      entry.reconnectTimer = null;
    }
    entry.reconnectWake?.();
    entry.reconnectWake = null;
  }

  function rejectSnapshot(entry: OrderEntry, message: string) {
    setSnapshot(entry, {
      ...entry.snapshot,
      notice: message,
    });
  }

  function mergeOrderSnapshot(entry: OrderEntry, raw: unknown, notice?: string | null): OrderType | null {
    const parsed = Order.safeParse(raw);
    if (!parsed.success || parsed.data.id !== entry.orderId) {
      return null;
    }
    const nextOrder = parsed.data;
    const prev = entry.snapshot;
    const previousSeq = prev.order?.events.at(-1)?.seq ?? 0;
    const nextOrderSeq = nextOrder.events.at(-1)?.seq ?? 0;
    const nextBySeq = new Map(nextOrder.events.map((event) => [event.seq, event]));
    if (prev.order && nextOrderSeq < previousSeq) {
      rejectSnapshot(entry, "Received an older order snapshot; keeping the last accepted status.");
      return null;
    }
    if (prev.order) {
      const conflictingPrefix = [...entry.acceptedBySeq.values()].some((event) => {
        const incoming = nextBySeq.get(event.seq);
        return (
          !incoming ||
          incoming.status !== event.status ||
          incoming.occurredAt !== event.occurredAt
        );
      });
      if (conflictingPrefix) {
        rejectSnapshot(
          entry,
          "Received a conflicting historical order event; keeping the last accepted timeline.",
        );
        return null;
      }
      const previousTerminal = isTerminalStatus(prev.order.status);
      if (
        previousTerminal &&
        (nextOrder.status !== prev.order.status || nextOrderSeq !== previousSeq)
      ) {
        rejectSnapshot(
          entry,
          "A terminal order cannot reopen or change to another terminal status.",
        );
        return null;
      }
    }
    if (prev.order && nextOrder.events.length < prev.order.events.length) {
      rejectSnapshot(entry, "Received a truncated order event history; keeping the last accepted timeline.");
      return null;
    }
    const terminal = isTerminalStatus(nextOrder.status);
    const nextSeq = nextOrderSeq;
    entry.acceptedBySeq.clear();
    for (const event of nextOrder.events) {
      entry.acceptedBySeq.set(event.seq, event);
    }

    if (terminal) {
      stopTimersAndStream(entry);
    }

    setSnapshot(entry, {
      ...prev,
      order: nextOrder,
      lastSeq: nextSeq,
      events: nextOrder.events,
      connection: terminal ? "terminal" : prev.connection === "loading" ? "connected" : prev.connection,
      errorMessage: null,
      notice: notice !== undefined ? notice : prev.notice,
    });
    return nextOrder;
  }

  function ensurePolling(entry: OrderEntry, token: number) {
    if (entry.pollTimer !== null || registryDisposed || entry.disposed) return;
    entry.pollTimer = setInterval(() => {
      if (registryDisposed || entry.disposed || entry.runToken !== token) return;
      if (entry.pollInFlight) return;
      if (entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status)) {
        stopTimersAndStream(entry);
        return;
      }
      const controller = new AbortController();
      entry.pollAbortController = controller;
      entry.pollInFlight = true;
      void transport
        .order(entry.orderId, controller.signal)
        .then((fresh) => {
          if (
            registryDisposed ||
            entry.disposed ||
            entry.runToken !== token ||
            controller.signal.aborted
          ) {
            return;
          }
          mergeOrderSnapshot(entry, fresh);
        })
        .catch(() => {
          // Keep polling until connected or terminal.
        })
        .finally(() => {
          if (entry.pollAbortController === controller) {
            entry.pollAbortController = null;
            entry.pollInFlight = false;
          }
        });
    }, pollIntervalMs);
  }

  function stopPolling(entry: OrderEntry) {
    if (entry.pollTimer !== null) {
      clearInterval(entry.pollTimer);
      entry.pollTimer = null;
    }
    entry.pollAbortController?.abort();
  }

  async function reconcileSnapshot(
    entry: OrderEntry,
    token: number,
    reason: string | null,
  ): Promise<boolean> {
    if (registryDisposed || entry.disposed || entry.runToken !== token) return false;
    stopPolling(entry);
    const controller = new AbortController();
    entry.snapshotAbortController = controller;
    try {
      const fresh = await transport.order(entry.orderId, controller.signal);
      if (
        registryDisposed ||
        entry.disposed ||
        entry.runToken !== token ||
        controller.signal.aborted
      ) return false;
      const merged = mergeOrderSnapshot(entry, fresh, reason);
      return merged !== null;
    } catch {
      return false;
    } finally {
      if (entry.snapshotAbortController === controller) {
        entry.snapshotAbortController = null;
      }
    }
  }

  async function runTrackingLoop(entry: OrderEntry, token: number) {
    if (registryDisposed || entry.disposed || entry.runToken !== token) return;

    // Step 1: Ensure we have an initial authoritative snapshot.
    if (!entry.snapshot.order) {
      setSnapshot(entry, {
        ...entry.snapshot,
        connection: "loading",
        errorMessage: null,
      });
      const snapshotController = new AbortController();
      entry.snapshotAbortController = snapshotController;
      try {
        const initial = await transport.order(entry.orderId, snapshotController.signal);
        if (
          registryDisposed ||
          entry.disposed ||
          entry.runToken !== token ||
          snapshotController.signal.aborted
        ) return;
        const merged = mergeOrderSnapshot(entry, initial, null);
        if (!merged) {
          setSnapshot(entry, {
            ...entry.snapshot,
            connection: "error",
            errorMessage: "Received a mismatched or malformed order snapshot from the server.",
          });
          entry.running = false;
          return;
        }
        if (isTerminalStatus(merged.status)) {
          return;
        }
      } catch (err) {
        if (registryDisposed || entry.disposed || entry.runToken !== token || isAbortedError(err)) {
          return;
        }
        const norm = normalizeError(err);
        setSnapshot(entry, {
          ...entry.snapshot,
          connection: "error",
          errorMessage: norm.message,
        });
        entry.running = false;
        return;
      } finally {
        if (entry.snapshotAbortController === snapshotController) {
          entry.snapshotAbortController = null;
        }
      }
    } else if (isTerminalStatus(entry.snapshot.order.status)) {
      setSnapshot(entry, {
        ...entry.snapshot,
        connection: "terminal",
      });
      entry.running = false;
      return;
    }

    // Step 2: Stream live events from last accepted sequence with bounded backoff + polling fallback.
    let attempt = 0;
    while (!registryDisposed && !entry.disposed && entry.runToken === token) {
      const currentOrder = entry.snapshot.order;
      if (currentOrder && isTerminalStatus(currentOrder.status)) {
        stopTimersAndStream(entry);
        return;
      }

      stopPolling(entry);
      const controller = new AbortController();
      entry.abortController = controller;
      const afterSeq = entry.snapshot.lastSeq;

      setSnapshot(entry, {
        ...entry.snapshot,
        connection: attempt === 0 ? "connected" : "reconnecting",
        reconnectAttempt: attempt,
      });

      let needsReconcileReason: string | null = null;

      try {
        const stream = transport.events(entry.orderId, afterSeq, controller.signal);
        for await (const rawEvent of stream) {
          if (registryDisposed || entry.disposed || entry.runToken !== token) return;

          // Connected and receiving valid traffic -> reset backoff and stop disconnected polling.
          if (entry.snapshot.connection !== "connected") {
            attempt = 0;
            stopPolling(entry);
            setSnapshot(entry, {
              ...entry.snapshot,
              connection: "connected",
              reconnectAttempt: 0,
              notice: null,
            });
          }

          const parsed = StatusEvent.safeParse(rawEvent);
          if (!parsed.success) {
            needsReconcileReason = "Ignored a malformed status event and refreshed authoritative order state.";
            controller.abort();
            break;
          }
          const ev = parsed.data;
          // Duplicate check: identical event is ignored; conflicting duplicate triggers reconciliation.
          const existing = entry.acceptedBySeq.get(ev.seq);
          if (existing) {
            if (existing.status === ev.status && existing.occurredAt === ev.occurredAt) {
              continue;
            }
            needsReconcileReason = "Detected conflicting duplicate status event; reconciled from server snapshot.";
            controller.abort();
            break;
          }
          if (ev.seq <= entry.snapshot.lastSeq) {
            const matchingEvent = entry.snapshot.order?.events.find((event) => event.seq === ev.seq);
            if (
              matchingEvent?.status === ev.status &&
              matchingEvent.occurredAt === ev.occurredAt
            ) {
              entry.acceptedBySeq.set(ev.seq, ev);
              continue;
            }
            needsReconcileReason = "Detected out-of-order status event; reconciled from server snapshot.";
            controller.abort();
            break;
          }

          // Sequence gap check: must be strictly lastSeq + 1.
          if (ev.seq !== entry.snapshot.lastSeq + 1) {
            needsReconcileReason = "Detected missing status event in stream; reconciled from server snapshot.";
            controller.abort();
            break;
          }

          // Transition check: must follow valid server order lifecycle.
          const curStatus = entry.snapshot.order?.status;
          if (curStatus && !isValidStatusTransition(curStatus, ev.status)) {
            needsReconcileReason = "Rejected invalid order status transition; reconciled from server snapshot.";
            controller.abort();
            break;
          }

          const parsedUpdatedOrder = entry.snapshot.order
            ? Order.safeParse({
                ...entry.snapshot.order,
                status: ev.status,
                events: [...entry.snapshot.order.events, ev],
              })
            : null;
          const updatedOrder =
            parsedUpdatedOrder?.success === true ? parsedUpdatedOrder.data : null;
          if (!updatedOrder) {
            needsReconcileReason =
              "Rejected a status event that did not form a valid authoritative order; refreshed server state.";
            controller.abort();
            break;
          }
          const terminal = isTerminalStatus(ev.status);

          entry.acceptedBySeq.set(ev.seq, ev);
          setSnapshot(entry, {
            ...entry.snapshot,
            order: updatedOrder,
            lastSeq: ev.seq,
            events: [...entry.snapshot.events, ev],
            connection: terminal ? "terminal" : "connected",
            notice: null,
            errorMessage: null,
            reconnectAttempt: 0,
          });

          if (terminal) {
            stopTimersAndStream(entry);
            return;
          }
        }
        if (
          !needsReconcileReason &&
          !(entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status))
        ) {
          needsReconcileReason =
            "The live event stream ended. Refreshed the authoritative order snapshot before reconnecting.";
        }
      } catch (err) {
        if (registryDisposed || entry.disposed || entry.runToken !== token) return;
        if (!needsReconcileReason && !isAbortedError(err)) {
          // A disconnected stream must reconcile authoritative order state before resuming.
          needsReconcileReason =
            "Live tracking was interrupted; refreshed the authoritative order snapshot before reconnecting.";
        }
      } finally {
        if (entry.abortController === controller) {
          entry.abortController = null;
        }
      }

      if (registryDisposed || entry.disposed || entry.runToken !== token) return;
      if (entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status)) {
        stopTimersAndStream(entry);
        return;
      }

      if (needsReconcileReason) {
        await reconcileSnapshot(entry, token, needsReconcileReason);
        if (registryDisposed || entry.disposed || entry.runToken !== token) return;
        if (entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status)) {
          stopTimersAndStream(entry);
          return;
        }
      }

      attempt += 1;
      if (attempt > maxReconnectAttempts) {
        setSnapshot(entry, {
          ...entry.snapshot,
          connection: "disconnected",
          notice: "Live stream disconnected. Polling authoritative order snapshots every 5 seconds.",
          reconnectAttempt: attempt,
        });
        ensurePolling(entry, token);
        entry.running = false;
        return;
      }

      setSnapshot(entry, {
        ...entry.snapshot,
        connection: "reconnecting",
        notice:
          needsReconcileReason ??
          "Live updates interrupted. Reconnecting and polling authoritative order status…",
        reconnectAttempt: attempt,
      });
      ensurePolling(entry, token);

      const delayMs = computeReconnectDelayMs(attempt - 1, baseReconnectMs, maxReconnectMs);
      await new Promise<void>((resolve) => {
        entry.reconnectWake = resolve;
        entry.reconnectTimer = setTimeout(() => {
          entry.reconnectTimer = null;
          entry.reconnectWake = null;
          resolve();
        }, delayMs);
      });
    }
  }

  function getOrCreateEntry(orderId: string, initialOrder?: OrderType | null): OrderEntry {
    let entry = entries.get(orderId);
    if (!entry) {
      entry = {
        orderId,
        snapshot: makeInitialSnapshot(orderId, initialOrder),
        listeners: new Set(),
        acceptedBySeq: new Map(
          (initialOrder?.id === orderId ? initialOrder.events : []).map((event) => [
            event.seq,
            event,
          ]),
        ),
        running: false,
        disposed: false,
        runToken: 0,
        abortController: null,
        snapshotAbortController: null,
        pollTimer: null,
        pollAbortController: null,
        pollInFlight: false,
        reconnectTimer: null,
        reconnectWake: null,
      };
      entries.set(orderId, entry);
    } else if (initialOrder && initialOrder.id === orderId) {
      mergeOrderSnapshot(entry, initialOrder);
    }
    return entry;
  }

  return {
    getSnapshot(orderId: string) {
      return getOrCreateEntry(orderId).snapshot;
    },

    subscribe(orderId: string, listener: () => void, initialOrder?: OrderType | null) {
      if (registryDisposed) return () => {};
      const entry = getOrCreateEntry(orderId, initialOrder);
      entry.listeners.add(listener);

      if (!entry.running && !(entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status))) {
        entry.running = true;
        const token = ++entry.runToken;
        void runTrackingLoop(entry, token);
      }

      return () => {
        entry.listeners.delete(listener);
        if (entry.listeners.size === 0) {
          stopTimersAndStream(entry);
        }
      };
    },

    applyAuthoritativeOrder(order: OrderType) {
      if (registryDisposed) return;
      const entry = getOrCreateEntry(order.id, order);
      mergeOrderSnapshot(entry, order);
    },

    async refreshNow(orderId: string) {
      if (registryDisposed) return;
      const entry = getOrCreateEntry(orderId);
      if (
        entry.snapshot.connection === "disconnected" &&
        !entry.running &&
        entry.listeners.size > 0 &&
        !(entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status))
      ) {
        stopPolling(entry);
        entry.running = true;
        const nextToken = ++entry.runToken;
        setSnapshot(entry, {
          ...entry.snapshot,
          connection: "reconnecting",
          notice: "Reconnecting live order updates…",
        });
        void runTrackingLoop(entry, nextToken);
        return;
      }
      const token = entry.runToken;
      await reconcileSnapshot(entry, token, null);
      if (
        !entry.running &&
        entry.listeners.size > 0 &&
        !(entry.snapshot.order && isTerminalStatus(entry.snapshot.order.status))
      ) {
        entry.running = true;
        const nextToken = ++entry.runToken;
        void runTrackingLoop(entry, nextToken);
      }
    },

    dispose() {
      if (registryDisposed) return;
      registryDisposed = true;
      for (const entry of entries.values()) {
        entry.disposed = true;
        stopTimersAndStream(entry);
        entry.listeners.clear();
      }
      entries.clear();
    },
  };
}
