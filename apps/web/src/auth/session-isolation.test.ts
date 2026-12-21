import { describe, expect, it } from "vitest";
import type {
  Address,
  Cart,
  Profile,
  Session,
  TwiggyTransport,
} from "@twiggy/contracts";
import { empty } from "@twiggy/contracts/fixtures";
import { createSessionController } from "./sessionStore";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
  signalAborted: () => boolean;
};

function must<T>(value: T | undefined, label = "expected value"): T {
  if (value === undefined) throw new Error(`Missing ${label}`);
  return value;
}

function createDeferred<T>(signal?: AbortSignal): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  let aborted = Boolean(signal?.aborted);
  if (signal) {
    signal.addEventListener(
      "abort",
      () => {
        aborted = true;
        // Deliberately ignore AbortSignal to prove generation protection works
        // independently of cooperative cancellation.
      },
      { once: true },
    );
  }
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject, signalAborted: () => aborted };
}

function createAbortIgnoringTransport() {
  const queues = {
    session: [] as Deferred<Session>[],
    signIn: [] as Deferred<Session>[],
    signUp: [] as Deferred<Session>[],
    signOut: [] as Deferred<void>[],
    requestReset: [] as Deferred<void>[],
    profile: [] as Deferred<Profile>[],
    saveProfile: [] as Deferred<Profile>[],
    addresses: [] as Deferred<{ addresses: Address[] }>[],
    addAddress: [] as Deferred<Address>[],
    replaceAddress: [] as Deferred<Address>[],
    archiveAddress: [] as Deferred<void>[],
    cart: [] as Deferred<Cart>[],
  };

  const listeners = new Set<(session: Session) => void>();

  const push = <K extends keyof typeof queues>(
    key: K,
    signal?: AbortSignal,
  ): (typeof queues)[K][number]["promise"] => {
    const d = createDeferred<unknown>(signal);
    (queues[key] as Deferred<unknown>[]).push(d);
    return d.promise as (typeof queues)[K][number]["promise"];
  };

  const unexpected = (name: string) => () => {
    throw new Error(`Unexpected transport call: ${name}`);
  };

  const transport: TwiggyTransport = {
    session: (signal) => push("session", signal),
    signIn: (_creds, signal) => push("signIn", signal),
    signUp: (_creds, signal) => push("signUp", signal),
    signOut: (signal) => push("signOut", signal),
    requestReset: (_email, signal) => push("requestReset", signal),
    updatePassword: unexpected("updatePassword"),
    profile: (signal) => push("profile", signal),
    saveProfile: (_profile, signal) => push("saveProfile", signal),
    addresses: (signal) => push("addresses", signal),
    addAddress: (_input, _key, signal) => push("addAddress", signal),
    replaceAddress: (_id, _update, signal) => push("replaceAddress", signal),
    archiveAddress: (_id, _version, signal) => push("archiveAddress", signal),
    search: unexpected("search"),
    menu: unexpected("menu"),
    cart: (signal) => push("cart", signal),
    resetCart: unexpected("resetCart"),
    turn: unexpected("turn"),
    conversation: unexpected("conversation"),
    lookupTurn: unexpected("lookupTurn"),
    orders: unexpected("orders"),
    order: unexpected("order"),
    events: unexpected("events"),
    grants: unexpected("grants"),
    issueGrant: unexpected("issueGrant"),
    revokeGrant: unexpected("revokeGrant"),
    onSession(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    transport,
    queues,
    emitSession(next: Session) {
      for (const listener of [...listeners]) {
        listener(next);
      }
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

const PROFILE_A: Profile = {
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
  addressId: "00000000-0000-4000-8000-000000000001",
  version: 1,
};

const PROFILE_B: Profile = {
  diet: "nonveg",
  allergens: ["shellfish"],
  budget: 1200,
  addressId: "00000000-0000-4000-8000-000000000002",
  version: 4,
};

const ADDRESS_A: Address = {
  id: "00000000-0000-4000-8000-000000000001",
  label: "Account A Home",
  city: "Bengaluru",
  lat: 12.968,
  lng: 77.587,
  simulated: false,
  version: 1,
};

const CART_A: Cart = {
  ...empty,
  id: "00000000-0000-4000-8000-000000000050",
  budgetPaise: 50000,
};

async function flushMicrotasks() {
  await Promise.resolve();
  await Promise.resolve();
}

describe("R2.1 asynchronous session isolation", () => {
  it("1. ignores Account A's late profile response after Account B becomes active (even when AbortSignal is ignored)", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await flushMicrotasks();

    const profileA = must(mock.queues.profile[0]);

    // Account B becomes active while Account A's profile() is still in flight
    mock.emitSession({ state: "authenticated", email: "b@example.invalid" });
    await flushMicrotasks();

    expect(profileA.signalAborted()).toBe(true);
    const profileB = must(mock.queues.profile[1]);
    profileB.resolve(PROFILE_B);
    await flushMicrotasks();

    // Late Account A profile resolves AFTER Account B is ready
    profileA.resolve(PROFILE_A);
    await flushMicrotasks();

    const snap = ctrl.getSnapshot();
    expect(snap.session).toEqual({ state: "authenticated", email: "b@example.invalid" });
    expect(snap.profile).toEqual(PROFILE_B);
    expect(snap.profileStatus).toBe("ready");

    ctrl.dispose();
  });

  it("2. rejects Account A's stale saveProfile with aborted instead of returning stale data to callers", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await flushMicrotasks();
    must(mock.queues.profile[0]).resolve(PROFILE_A);
    await flushMicrotasks();

    const savePromise = ctrl.saveProfile({ ...PROFILE_A, budget: 777 });
    const saveCall = must(mock.queues.saveProfile[0]);

    // Switch to Account B before Account A's save resolves
    mock.emitSession({ state: "authenticated", email: "b@example.invalid" });
    await flushMicrotasks();
    must(mock.queues.profile[1]).resolve(PROFILE_B);
    await flushMicrotasks();

    // Account A's save finally resolves
    saveCall.resolve({ ...PROFILE_A, budget: 777, version: 2 });

    await expect(savePromise).rejects.toEqual({ kind: "aborted" });
    expect(ctrl.getSnapshot().profile).toEqual(PROFILE_B);
    expect(ctrl.getSnapshot().previewInvalidationCount).toBe(0);

    ctrl.dispose();
  });

  it("3. rejects superseded address mutations and reads (addAddress, replaceAddress, archiveAddress, loadAddresses, loadCart)", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(
      mock.transport,
      () => "00000000-0000-4000-8000-000000000099",
    );
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await flushMicrotasks();
    must(mock.queues.profile[0]).resolve(PROFILE_A);
    await flushMicrotasks();

    const addP = ctrl.addAddress({ label: "Home", city: "Bengaluru", lat: 12.9, lng: 77.5 });
    const repP = ctrl.replaceAddress(ADDRESS_A.id, {
      label: "Home 2",
      city: "Bengaluru",
      lat: 12.9,
      lng: 77.5,
      version: 1,
    });
    const arcP = ctrl.archiveAddress(ADDRESS_A.id, 1);
    const listP = ctrl.loadAddresses();
    const cartP = ctrl.loadCart();

    // Session transitions to Account B before any of A's operations finish
    mock.emitSession({ state: "authenticated", email: "b@example.invalid" });
    await flushMicrotasks();

    must(mock.queues.addAddress[0]).resolve(ADDRESS_A);
    must(mock.queues.replaceAddress[0]).resolve({ ...ADDRESS_A, version: 2 });
    must(mock.queues.archiveAddress[0]).resolve(undefined);
    must(mock.queues.addresses[0]).resolve({ addresses: [ADDRESS_A] });
    must(mock.queues.cart[0]).resolve(CART_A);

    await expect(addP).rejects.toEqual({ kind: "aborted" });
    await expect(repP).rejects.toEqual({ kind: "aborted" });
    await expect(arcP).rejects.toEqual({ kind: "aborted" });
    await expect(listP).rejects.toEqual({ kind: "aborted" });
    await expect(cartP).rejects.toEqual({ kind: "aborted" });

    expect(ctrl.getSnapshot().addresses).toEqual([]);
    expect(ctrl.getSnapshot().addressesLoaded).toBe(false);
    expect(ctrl.getSnapshot().cart).toBeNull();

    ctrl.dispose();
  });

  it("4. rejects obsolete signIn after an authoritative onSession transition and deduplicates matching onSession events", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "anonymous" });
    await flushMicrotasks();

    // Start signIn(A), then authoritative onSession(B) arrives before signIn(A) resolves
    const signInA = ctrl.signIn({ email: "a@example.invalid", password: "inert" });
    mock.emitSession({ state: "authenticated", email: "b@example.invalid" });
    await flushMicrotasks();

    expect(ctrl.getSnapshot().session).toEqual({
      state: "authenticated",
      email: "b@example.invalid",
    });
    expect(mock.queues.profile.length).toBe(1);

    // Late signIn(A) resolves -> must reject as aborted and keep B active
    must(mock.queues.signIn[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await expect(signInA).rejects.toEqual({ kind: "aborted" });
    expect(ctrl.getSnapshot().session).toEqual({
      state: "authenticated",
      email: "b@example.invalid",
    });
    expect(mock.queues.profile.length).toBe(1);

    // Legitimate provider onSession(C) firing during signIn(C): no duplicate profile() fetch
    const signInC = ctrl.signIn({ email: "c@example.invalid", password: "inert" });
    mock.emitSession({ state: "authenticated", email: "c@example.invalid" });
    await flushMicrotasks();
    must(mock.queues.signIn[1]).resolve({ state: "authenticated", email: "c@example.invalid" });

    await expect(signInC).resolves.toEqual({
      state: "authenticated",
      email: "c@example.invalid",
    });
    expect(mock.queues.profile.length).toBe(2);

    ctrl.dispose();
  });

  it("5. prevents obsolete signIn or profile responses from resurrecting a signed-out account", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await flushMicrotasks();
    const profileA = must(mock.queues.profile[0]);

    // User initiates signOut while profileA is still pending
    const signOutP = ctrl.signOut();
    expect(profileA.signalAborted()).toBe(true);

    must(mock.queues.signOut[0]).resolve(undefined);
    await signOutP;
    expect(ctrl.getSnapshot().session).toEqual({ state: "anonymous" });

    // Obsolete profileA arrives after signOut
    profileA.resolve(PROFILE_A);
    await flushMicrotasks();

    expect(ctrl.getSnapshot().session).toEqual({ state: "anonymous" });
    expect(ctrl.getSnapshot().profile).toBeNull();
    expect(ctrl.getSnapshot().profileStatus).toBe("idle");

    // Start signIn(A), then signOut() before signIn(A) resolves
    const signInA = ctrl.signIn({ email: "a@example.invalid", password: "inert" });
    const signOut2 = ctrl.signOut();
    must(mock.queues.signOut[1]).resolve(undefined);
    await signOut2;

    must(mock.queues.signIn[0]).resolve({ state: "authenticated", email: "a@example.invalid" });
    await expect(signInA).rejects.toEqual({ kind: "aborted" });
    expect(ctrl.getSnapshot().session).toEqual({ state: "anonymous" });

    ctrl.dispose();
  });

  it("6. prevents concurrent signIn calls from applying out-of-order responses or leaking stale errors", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "anonymous" });
    await flushMicrotasks();

    const signInA = ctrl.signIn({ email: "a@example.invalid", password: "inert" });
    const signInB = ctrl.signIn({ email: "b@example.invalid", password: "inert" });

    expect(must(mock.queues.signIn[0]).signalAborted()).toBe(true);

    must(mock.queues.signIn[1]).resolve({ state: "authenticated", email: "b@example.invalid" });
    await expect(signInB).resolves.toEqual({
      state: "authenticated",
      email: "b@example.invalid",
    });

    // Obsolete signInA rejects with a private auth error -> must be normalized to aborted
    must(mock.queues.signIn[0]).reject({
      kind: "auth",
      code: "invalid",
      message: "Account A failed",
    });
    await expect(signInA).rejects.toEqual({ kind: "aborted" });
    expect(ctrl.getSnapshot().session).toEqual({
      state: "authenticated",
      email: "b@example.invalid",
    });

    ctrl.dispose();
  });

  it("7. cleans up onSession listener on dispose and prevents late responses from mutating disposed state", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();
    expect(mock.listenerCount()).toBe(1);

    let notifications = 0;
    ctrl.subscribe(() => {
      notifications += 1;
    });

    const sessionCall = must(mock.queues.session[0]);
    ctrl.dispose();
    expect(mock.listenerCount()).toBe(0);
    expect(sessionCall.signalAborted()).toBe(true);

    sessionCall.resolve({ state: "authenticated", email: "a@example.invalid" });
    await flushMicrotasks();

    expect(notifications).toBe(0);
    expect(ctrl.getSnapshot().session).toBe("loading");
  });

  it("8. (R3 preflight) rejects superseded requestReset after a session transition", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);
    ctrl.start();

    must(mock.queues.session[0]).resolve({ state: "anonymous" });
    await flushMicrotasks();

    const resetP = ctrl.requestReset("a@example.invalid");
    mock.emitSession({ state: "authenticated", email: "b@example.invalid" });
    await flushMicrotasks();

    must(mock.queues.requestReset[0]).resolve(undefined);
    await expect(resetP).rejects.toEqual({ kind: "aborted" });

    ctrl.dispose();
  });

  it("9. (R3 preflight) supports React StrictMode start -> dispose -> start lifecycle cleanly", async () => {
    const mock = createAbortIgnoringTransport();
    const ctrl = createSessionController(mock.transport);

    // StrictMode mount 1 -> cleanup -> mount 2
    ctrl.start();
    const firstSessionCall = must(mock.queues.session[0]);
    ctrl.dispose();
    expect(mock.listenerCount()).toBe(0);

    ctrl.start();
    expect(mock.listenerCount()).toBe(1);
    const secondSessionCall = must(mock.queues.session[1]);

    // Pre-dispose session response must remain ignored
    firstSessionCall.resolve({ state: "authenticated", email: "stale@example.invalid" });
    await flushMicrotasks();
    expect(ctrl.getSnapshot().session).toBe("loading");

    // Second mount's session response applies normally
    secondSessionCall.resolve({ state: "anonymous" });
    await flushMicrotasks();
    expect(ctrl.getSnapshot().session).toEqual({ state: "anonymous" });

    ctrl.dispose();
  });
});
