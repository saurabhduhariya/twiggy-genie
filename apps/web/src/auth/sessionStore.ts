import type {
  Address,
  Cart,
  Profile,
  Session,
  TwiggyTransport,
} from "@twiggy/contracts";
import type { ProfileLoadStatus } from "../navigation/router";
import {
  isAbortedError,
  isProfileRequiredError,
  normalizeError,
  type NormalizedError,
} from "./errors";

export const ABORTED_TRANSPORT_ERROR = { kind: "aborted" } as const;

export type SessionSnapshot = {
  session: "loading" | Session;
  sessionError: NormalizedError | null;
  sessionGeneration: number;
  profile: Profile | null;
  profileStatus: ProfileLoadStatus;
  profileError: NormalizedError | null;
  addresses: Address[];
  addressesLoaded: boolean;
  cart: Cart | null;
  previewInvalidationCount: number;
};

export type SessionActions = {
  transport: TwiggyTransport;
  createId: () => string;
  signIn: (credentials: { email: string; password: string }) => Promise<Session>;
  signUp: (credentials: { email: string; password: string }) => Promise<Session>;
  signOut: () => Promise<void>;
  requestReset: (email: string) => Promise<void>;
  retrySession: () => Promise<void>;
  reloadProfile: () => Promise<Profile | null>;
  saveProfile: (next: Profile) => Promise<Profile>;
  loadAddresses: () => Promise<Address[]>;
  addAddress: (
    input: { label: string; city: Address["city"]; lat: number; lng: number },
    key?: string,
  ) => Promise<Address>;
  replaceAddress: (
    id: string,
    update: { label: string; city: Address["city"]; lat: number; lng: number; version: number },
  ) => Promise<Address>;
  archiveAddress: (id: string, version: number) => Promise<void>;
  loadCart: () => Promise<Cart | null>;
  resetCart: (version: number) => Promise<Cart>;
  applyCartSnapshot: (snapshot: Cart, expectedGeneration: number) => void;
};

export type SessionController = SessionActions & {
  getSnapshot: () => SessionSnapshot;
  subscribe: (listener: () => void) => () => void;
  start: () => void;
  dispose: () => void;
};

function sameSession(a: "loading" | Session, b: Session): boolean {
  if (a === "loading") return false;
  if (a.state !== b.state) return false;
  if (a.state === "anonymous") return true;
  if (a.state === "verificationPending" && b.state === "verificationPending") {
    return a.email === b.email;
  }
  if (a.state === "authenticated" && b.state === "authenticated") {
    return a.email === b.email;
  }
  return false;
}

export function createSessionController(
  transport: TwiggyTransport,
  createId: () => string = () => crypto.randomUUID(),
): SessionController {
  let state: SessionSnapshot = {
    session: "loading",
    sessionError: null,
    sessionGeneration: 0,
    profile: null,
    profileStatus: "idle",
    profileError: null,
    addresses: [],
    addressesLoaded: false,
    cart: null,
    previewInvalidationCount: 0,
  };

  let generation = 0;
  let authOpSeq = 0;
  let disposed = false;
  let started = false;
  let unsubscribeTransport: (() => void) | null = null;

  const accountControllers = new Set<AbortController>();
  const authControllers = new Set<AbortController>();
  const listeners = new Set<() => void>();

  function emit() {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function updateState(patch: Partial<SessionSnapshot>) {
    if (disposed) return;
    state = { ...state, ...patch };
    emit();
  }

  function abortSet(set: Set<AbortController>) {
    for (const controller of set) {
      controller.abort();
    }
    set.clear();
  }

  function trackController(set: Set<AbortController>) {
    const controller = new AbortController();
    set.add(controller);
    return {
      controller,
      cleanup: () => {
        set.delete(controller);
      },
    };
  }

  function advanceGeneration(): number {
    abortSet(accountControllers);
    generation += 1;
    if (!disposed) {
      state = {
        ...state,
        sessionGeneration: generation,
        profile: null,
        profileStatus: "idle",
        profileError: null,
        addresses: [],
        addressesLoaded: false,
        cart: null,
        previewInvalidationCount: 0,
      };
      emit();
    }
    return generation;
  }

  async function fetchProfileForGeneration(
    gen: number,
    options?: { silent?: boolean; throwOnAborted?: boolean },
  ): Promise<Profile | null> {
    if (disposed || gen !== generation) {
      if (options?.throwOnAborted) throw ABORTED_TRANSPORT_ERROR;
      return null;
    }

    if (!options?.silent) {
      updateState({ profileStatus: "loading", profileError: null });
    } else {
      updateState({ profileError: null });
    }

    const { controller, cleanup } = trackController(accountControllers);
    try {
      const result = await transport.profile(controller.signal);
      if (disposed || gen !== generation) {
        if (options?.throwOnAborted) throw ABORTED_TRANSPORT_ERROR;
        return null;
      }
      const changed = state.profile !== null && state.profile.version !== result.version;
      updateState({
        previewInvalidationCount: state.previewInvalidationCount + (changed ? 1 : 0),
        profile: result,
        profileStatus: result.addressId ? "ready" : "setupRequired",
        profileError: null,
      });
      return result;
    } catch (err) {
      if (disposed || gen !== generation || isAbortedError(err)) {
        if (options?.throwOnAborted) throw ABORTED_TRANSPORT_ERROR;
        return null;
      }
      if (isProfileRequiredError(err)) {
        updateState({
          profile: null,
          profileStatus: "setupRequired",
          profileError: null,
        });
        return null;
      }
      // Keep the editable profile mounted if a background conflict refresh fails.
      if (options?.silent && state.profile) throw err;
      updateState({
        profile: null,
        profileError: normalizeError(err),
        profileStatus: "error",
      });
      return null;
    } finally {
      cleanup();
    }
  }

  function applySessionTransition(nextSession: Session) {
    if (disposed) return;
    const gen = advanceGeneration();
    updateState({ session: nextSession, sessionError: null });
    if (nextSession.state === "authenticated") {
      void fetchProfileForGeneration(gen);
    }
  }

  async function bootstrapSession() {
    if (disposed) return;
    abortSet(authControllers);
    const opSeq = ++authOpSeq;
    advanceGeneration();
    updateState({ session: "loading", sessionError: null });

    const { controller, cleanup } = trackController(authControllers);
    try {
      const current = await transport.session(controller.signal);
      if (disposed || opSeq !== authOpSeq) return;
      const gen = generation;
      updateState({ session: current, sessionError: null });
      if (current.state === "authenticated") {
        void fetchProfileForGeneration(gen);
      }
    } catch (err) {
      if (disposed || opSeq !== authOpSeq || isAbortedError(err)) return;
      updateState({
        session: { state: "anonymous" },
        sessionError: normalizeError(err),
      });
    } finally {
      cleanup();
    }
  }

  async function runAuthAction(
    action: (signal: AbortSignal) => Promise<Session>,
  ): Promise<Session> {
    if (disposed) throw ABORTED_TRANSPORT_ERROR;
    abortSet(authControllers);
    const opSeq = ++authOpSeq;
    const { controller, cleanup } = trackController(authControllers);
    try {
      const result = await action(controller.signal);
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      if (opSeq === authOpSeq) {
        applySessionTransition(result);
        return result;
      }
      // If the provider emitted onSession with the exact same session during this
      // auth call (seq advanced by 1), avoid duplicate generation bump/profile load.
      if (authOpSeq === opSeq + 1 && sameSession(state.session, result)) {
        return result;
      }
      throw ABORTED_TRANSPORT_ERROR;
    } catch (err) {
      if (disposed || opSeq !== authOpSeq) {
        throw ABORTED_TRANSPORT_ERROR;
      }
      throw err;
    } finally {
      cleanup();
    }
  }

  const controllerApi: SessionController = {
    transport,
    createId,

    getSnapshot() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    start() {
      if (started && !disposed) return;
      disposed = false;
      started = true;
      unsubscribeTransport?.();
      unsubscribeTransport = transport.onSession((nextSession) => {
        if (disposed) return;
        if (sameSession(state.session, nextSession)) return;
        authOpSeq += 1;
        applySessionTransition(nextSession);
      });
      void bootstrapSession();
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      started = false;
      authOpSeq += 1;
      generation += 1;
      unsubscribeTransport?.();
      unsubscribeTransport = null;
      abortSet(authControllers);
      abortSet(accountControllers);
      listeners.clear();
    },

    signIn(credentials) {
      return runAuthAction((signal) => transport.signIn(credentials, signal));
    },

    signUp(credentials) {
      return runAuthAction((signal) => transport.signUp(credentials, signal));
    },

    async signOut() {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      abortSet(authControllers);
      const opSeq = ++authOpSeq;
      advanceGeneration();

      const { controller, cleanup } = trackController(authControllers);
      try {
        await transport.signOut(controller.signal);
        if (disposed) throw ABORTED_TRANSPORT_ERROR;
        if (opSeq === authOpSeq) {
          updateState({ session: { state: "anonymous" }, sessionError: null });
          return;
        }
        if (authOpSeq === opSeq + 1 && sameSession(state.session, { state: "anonymous" })) {
          return;
        }
        throw ABORTED_TRANSPORT_ERROR;
      } catch (err) {
        if (disposed || opSeq !== authOpSeq) {
          throw ABORTED_TRANSPORT_ERROR;
        }
        throw err;
      } finally {
        cleanup();
      }
    },

    async requestReset(email) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      abortSet(authControllers);
      const opSeq = ++authOpSeq;
      const { controller, cleanup } = trackController(authControllers);
      try {
        await transport.requestReset(email, controller.signal);
        if (disposed || opSeq !== authOpSeq) throw ABORTED_TRANSPORT_ERROR;
      } catch (err) {
        if (disposed || opSeq !== authOpSeq) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    retrySession: bootstrapSession,

    reloadProfile() {
      return fetchProfileForGeneration(generation, {
        silent: state.profile?.addressId !== null && state.profile !== null,
        throwOnAborted: true,
      });
    },

    async saveProfile(next) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const saved = await transport.saveProfile(next, controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        updateState({
          profile: saved,
          profileStatus: saved.addressId ? "ready" : "setupRequired",
          profileError: null,
          previewInvalidationCount: state.previewInvalidationCount + 1,
        });
        return saved;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async loadAddresses() {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const res = await transport.addresses(controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        updateState({
          addresses: res.addresses,
          addressesLoaded: true,
        });
        return res.addresses;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async addAddress(input, key) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const created = await transport.addAddress(input, key ?? createId(), controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        updateState({
          addresses: [...state.addresses.filter((a) => a.id !== created.id), created],
        });
        return created;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async replaceAddress(id, update) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const updated = await transport.replaceAddress(id, update, controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        const activeAddressChanged = state.profile?.addressId === updated.id;
        updateState({
          addresses: state.addresses.map((item) => (item.id === updated.id ? updated : item)),
          previewInvalidationCount: activeAddressChanged
            ? state.previewInvalidationCount + 1
            : state.previewInvalidationCount,
        });
        return updated;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async archiveAddress(id, version) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        await transport.archiveAddress(id, version, controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        updateState({
          addresses: state.addresses.filter((item) => item.id !== id),
        });
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async loadCart() {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const snapshot = await transport.cart(controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        if (!state.cart || snapshot.id !== state.cart.id || snapshot.version >= state.cart.version) {
          updateState({ cart: snapshot });
        }
        return snapshot;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    async resetCart(version) {
      if (disposed) throw ABORTED_TRANSPORT_ERROR;
      const gen = generation;
      const { controller, cleanup } = trackController(accountControllers);
      try {
        const snapshot = await transport.resetCart(version, controller.signal);
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        controllerApi.applyCartSnapshot(snapshot, gen);
        return snapshot;
      } catch (err) {
        if (disposed || gen !== generation) throw ABORTED_TRANSPORT_ERROR;
        throw err;
      } finally {
        cleanup();
      }
    },

    applyCartSnapshot(snapshot, expectedGeneration) {
      if (disposed || expectedGeneration !== generation) return;
      if (!state.cart || snapshot.id !== state.cart.id || snapshot.version >= state.cart.version) {
        updateState({ cart: snapshot });
      }
    },
  };

  return controllerApi;
}
