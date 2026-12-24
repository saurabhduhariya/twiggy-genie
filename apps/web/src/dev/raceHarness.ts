import type {
  Address,
  Cart,
  Conversation,
  Frame,
  Profile,
  Result,
  Session,
  TurnInput,
  TwiggyTransport,
} from "@twiggy/contracts";

type PendingCall = {
  id: number;
  op: string;
  args: unknown[];
  signalAborted: boolean;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
};

type ActiveStream = {
  id: number;
  input: TurnInput;
  signalAborted: boolean;
  buffer: ({ kind: "frame"; frame: unknown } | { kind: "end" } | { kind: "error"; err: unknown })[];
  waiter: (() => void) | null;
};

export type RaceHarnessController = {
  pending: () => { id: number; op: string; args: unknown[]; signalAborted: boolean }[];
  pendingStreams: () => { id: number; input: TurnInput; signalAborted: boolean }[];
  resolveCall: (id: number, value: unknown) => void;
  rejectCall: (id: number, err: unknown) => void;
  pushFrame: (streamId: number, frame: unknown) => void;
  endStream: (streamId: number) => void;
  failStream: (streamId: number, err: unknown) => void;
  emitSession: (session: Session) => void;
  listenerCount: () => number;
  unmountApp: () => void;
  remountApp: () => void;
};

declare global {
  interface Window {
    __twiggyRace?: RaceHarnessController;
  }
}

/**
 * Dev-only transport that holds every call and stream in a controllable queue and
 * deliberately ignores AbortSignal so tests prove generation protection works
 * independently of cooperative cancellation.
 */
export function createDeferredRaceTransport(options: {
  onUnmountRequest: () => void;
  onRemountRequest: () => void;
}): { transport: TwiggyTransport; controller: RaceHarnessController } {
  let nextId = 1;
  const calls = new Map<number, PendingCall>();
  const streams = new Map<number, ActiveStream>();
  const listeners = new Set<(session: Session) => void>();

  function enqueue<T>(op: string, args: unknown[], signal?: AbortSignal): Promise<T> {
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
      const entry: PendingCall = {
        id,
        op,
        args,
        signalAborted: Boolean(signal?.aborted),
        resolve: resolve as (value: unknown) => void,
        reject,
      };
      if (signal) {
        signal.addEventListener(
          "abort",
          () => {
            entry.signalAborted = true;
            // Deliberately do NOT reject on abort so late responses still arrive!
          },
          { once: true },
        );
      }
      calls.set(id, entry);
    });
  }

  function enqueueStream(input: TurnInput, signal?: AbortSignal): AsyncIterable<Frame> {
    const id = nextId++;
    const entry: ActiveStream = {
      id,
      input,
      signalAborted: Boolean(signal?.aborted),
      buffer: [],
      waiter: null,
    };
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          entry.signalAborted = true;
        },
        { once: true },
      );
    }
    streams.set(id, entry);

    return {
      async *[Symbol.asyncIterator]() {
        while (true) {
          if (entry.buffer.length === 0) {
            await new Promise<void>((resolve) => {
              entry.waiter = resolve;
            });
            entry.waiter = null;
          }
          const next = entry.buffer.shift();
          if (!next) continue;
          if (next.kind === "end") {
            streams.delete(id);
            return;
          }
          if (next.kind === "error") {
            streams.delete(id);
            throw next.err;
          }
          yield next.frame as Frame;
        }
      },
    };
  }

  const unimplemented = (op: string) => () => {
    throw new Error(`Unexpected race transport operation: ${op}`);
  };

  const transport: TwiggyTransport = {
    session: (signal) => enqueue<Session>("session", [], signal),
    signIn: (creds, signal) => enqueue<Session>("signIn", [creds], signal),
    signUp: (creds, signal) => enqueue<Session>("signUp", [creds], signal),
    signOut: (signal) => enqueue<void>("signOut", [], signal),
    requestReset: (email, signal) => enqueue<void>("requestReset", [email], signal),
    updatePassword: unimplemented("updatePassword"),
    profile: (signal) => enqueue<Profile>("profile", [], signal),
    saveProfile: (next, signal) => enqueue<Profile>("saveProfile", [next], signal),
    addresses: (signal) => enqueue<{ addresses: Address[] }>("addresses", [], signal),
    addAddress: (input, key, signal) => enqueue<Address>("addAddress", [input, key], signal),
    replaceAddress: (id, update, signal) =>
      enqueue<Address>("replaceAddress", [id, update], signal),
    archiveAddress: (id, version, signal) =>
      enqueue<void>("archiveAddress", [id, version], signal),
    search: unimplemented("search"),
    menu: unimplemented("menu"),
    cart: (signal) => enqueue<Cart>("cart", [], signal),
    resetCart: unimplemented("resetCart"),
    turn: (input, signal) => enqueueStream(input, signal),
    conversation: (id, signal) => enqueue<Conversation>("conversation", [id], signal),
    lookupTurn: (requestId, signal) => enqueue<Result<"lookupTurn">>("lookupTurn", [requestId], signal),
    orders: (query, signal) => enqueue<Result<"orders">>("orders", [query], signal),
    order: (orderId, signal) => enqueue<Result<"order">>("order", [orderId], signal),
    events: unimplemented("events"),
    grants: (signal) => enqueue<Result<"grants">>("grants", [], signal),
    issueGrant: (signal) => enqueue<Result<"issueGrant">>("issueGrant", [], signal),
    revokeGrant: (grantId, signal) =>
      enqueue<Result<"revokeGrant">>("revokeGrant", [grantId], signal),
    onSession(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const controller: RaceHarnessController = {
    pending() {
      return [...calls.values()].map(({ id, op, args, signalAborted }) => ({
        id,
        op,
        args,
        signalAborted,
      }));
    },
    pendingStreams() {
      return [...streams.values()].map(({ id, input, signalAborted }) => ({
        id,
        input,
        signalAborted,
      }));
    },
    resolveCall(id, value) {
      const entry = calls.get(id);
      if (!entry) throw new Error(`No pending call #${id}`);
      calls.delete(id);
      entry.resolve(value);
    },
    rejectCall(id, err) {
      const entry = calls.get(id);
      if (!entry) throw new Error(`No pending call #${id}`);
      calls.delete(id);
      entry.reject(err);
    },
    pushFrame(streamId, frame) {
      const entry = streams.get(streamId);
      if (!entry) throw new Error(`No active stream #${streamId}`);
      entry.buffer.push({ kind: "frame", frame });
      entry.waiter?.();
    },
    endStream(streamId) {
      const entry = streams.get(streamId);
      if (!entry) throw new Error(`No active stream #${streamId}`);
      entry.buffer.push({ kind: "end" });
      entry.waiter?.();
    },
    failStream(streamId, err) {
      const entry = streams.get(streamId);
      if (!entry) throw new Error(`No active stream #${streamId}`);
      entry.buffer.push({ kind: "error", err });
      entry.waiter?.();
    },
    emitSession(next) {
      for (const listener of [...listeners]) {
        listener(next);
      }
    },
    listenerCount() {
      return listeners.size;
    },
    unmountApp: options.onUnmountRequest,
    remountApp: options.onRemountRequest,
  };

  return { transport, controller };
}
