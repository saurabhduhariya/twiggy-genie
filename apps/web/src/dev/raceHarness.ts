import type {
  Address,
  Cart,
  Profile,
  Session,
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

export type RaceHarnessController = {
  pending: () => { id: number; op: string; args: unknown[]; signalAborted: boolean }[];
  resolveCall: (id: number, value: unknown) => void;
  rejectCall: (id: number, err: unknown) => void;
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
 * Dev-only transport that holds every call in a controllable deferred queue and
 * deliberately ignores AbortSignal so tests prove generation protection works
 * independently of cooperative cancellation.
 */
export function createDeferredRaceTransport(options: {
  onUnmountRequest: () => void;
  onRemountRequest: () => void;
}): { transport: TwiggyTransport; controller: RaceHarnessController } {
  let nextId = 1;
  const calls = new Map<number, PendingCall>();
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
    turn: unimplemented("turn"),
    conversation: unimplemented("conversation"),
    lookupTurn: unimplemented("lookupTurn"),
    orders: unimplemented("orders"),
    order: unimplemented("order"),
    events: unimplemented("events"),
    grants: unimplemented("grants"),
    issueGrant: unimplemented("issueGrant"),
    revokeGrant: unimplemented("revokeGrant"),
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
