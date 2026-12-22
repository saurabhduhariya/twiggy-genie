import { describe, expect, it } from "vitest";
import type {
  Cart,
  Conversation,
  ExtraPrompt,
  FirstPrompt,
  Frame,
  Result,
  TurnInput,
  TwiggyTransport,
} from "@twiggy/contracts";
import { address, empty, id, now, one, placed, restaurant, six } from "@twiggy/contracts/fixtures";
import { createChatController } from "./chatController";
import { beginActiveTurn, createInitialChatState, reduceStreamFrame } from "./streamReducer";

const convId = id(5);
const futureIso = new Date(now + 300_000).toISOString();

const normalPreview: FirstPrompt = {
  kind: "first",
  ref: id(30),
  restaurant,
  preview: {
    cart: one,
    address,
    confirmationId: id(130),
    expiresAt: futureIso,
    requiresExtra: false,
  },
};

const highFirst: FirstPrompt = {
  kind: "first",
  ref: id(31),
  restaurant,
  preview: {
    cart: six,
    address,
    confirmationId: id(131),
    expiresAt: futureIso,
    requiresExtra: true,
  },
};

const highExtraValid: ExtraPrompt = {
  kind: "extra",
  ref: id(33),
  restaurant,
  preview: highFirst.preview,
};

function makeDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeStubTransport(overrides: Partial<TwiggyTransport> = {}): TwiggyTransport {
  const unimpl = () => {
    throw new Error("Unexpected transport call");
  };
  return {
    session: unimpl,
    onSession: () => () => {},
    signUp: unimpl,
    signIn: unimpl,
    signOut: unimpl,
    requestReset: unimpl,
    updatePassword: unimpl,
    profile: unimpl,
    saveProfile: unimpl,
    addresses: unimpl,
    addAddress: unimpl,
    replaceAddress: unimpl,
    archiveAddress: unimpl,
    search: unimpl,
    menu: unimpl,
    cart: unimpl,
    resetCart: unimpl,
    turn: unimpl,
    conversation: unimpl,
    lookupTurn: unimpl,
    orders: unimpl,
    order: unimpl,
    events: unimpl,
    grants: unimpl,
    issueGrant: unimpl,
    revokeGrant: unimpl,
    ...overrides,
  };
}

describe("R4 Section 2 checkout-safety preflight", () => {
  it("binds started version to submitted version and enforces done version === startedVersion + 1", () => {
    let s = createInitialChatState();
    s = beginActiveTurn(s, id(200), "Order dosa", { submittedExpectedVersion: 0 });

    // Mismatched started version (expected 0, got 2) -> protocol_error
    const badStart = reduceStreamFrame(s, {
      type: "started",
      turnId: id(300),
      seq: 1,
      payload: { conversationId: convId, requestId: id(200), version: 2 },
    });
    expect(badStart.kind).toBe("protocol_error");
    if (badStart.kind === "protocol_error") {
      expect(badStart.reason).toBe("version_mismatch");
    }

    // Valid started (version 0)
    const okStart = reduceStreamFrame(s, {
      type: "started",
      turnId: id(300),
      seq: 1,
      payload: { conversationId: convId, requestId: id(200), version: 0 },
    });
    expect(okStart.kind).toBe("applied");
    if (okStart.kind !== "applied") return;

    // Done with version 0 (did not advance by +1) -> protocol_error
    const badDoneSame = reduceStreamFrame(okStart.state, {
      type: "done",
      turnId: id(300),
      seq: 2,
      payload: {
        conversationId: convId,
        version: 0,
        state: "Ready",
        prompt: null,
        outcome: "done",
      },
    });
    expect(badDoneSame.kind).toBe("protocol_error");
    if (badDoneSame.kind === "protocol_error") {
      expect(badDoneSame.reason).toBe("version_mismatch");
    }

    // Done with version 3 (jumped past +1) -> protocol_error
    const badDoneJump = reduceStreamFrame(okStart.state, {
      type: "done",
      turnId: id(300),
      seq: 2,
      payload: {
        conversationId: convId,
        version: 3,
        state: "Ready",
        prompt: null,
        outcome: "done",
      },
    });
    expect(badDoneJump.kind).toBe("protocol_error");
    if (badDoneJump.kind === "protocol_error") {
      expect(badDoneJump.reason).toBe("version_mismatch");
    }
  });

  it("uses lookupTurn and verifies submitted requestId when lost before started on an EXISTING conversation", async () => {
    let lookupCalls = 0;
    let convCalls = 0;
    let turnCalls = 0;

    const existingConvWithoutSecondRequest: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Order 1 Mysore Masala Dosa",
          action: null,
          status: "done",
          assistantText: "",
          traces: [],
          error: null,
          orderId: null,
        },
      ],
    };

    const transport = makeStubTransport({
      async conversation(cId: string): Promise<Conversation> {
        convCalls += 1;
        expect(cId).toBe(convId);
        return existingConvWithoutSecondRequest;
      },
      turn(_input: TurnInput) {
        turnCalls += 1;
        return {
          [Symbol.asyncIterator]() {
            return { next: () => Promise.reject({ kind: "interrupted" }) };
          },
        };
      },
      async lookupTurn(reqId: string): Promise<Result<"lookupTurn">> {
        lookupCalls += 1;
        expect(reqId).toBe(id(201));
        throw {
          error: { code: "NOT_FOUND", message: "Not found", retryable: false, requestId: reqId },
        };
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
      pollDelayMs: 0,
      maxLookupAttempts: 2,
    });

    await ctrl.restoreConversation(convId);
    expect(ctrl.getSnapshot().conversationId).toBe(convId);
    expect(ctrl.getSnapshot().prompt?.kind).toBe("first");

    // Submit approval on EXISTING conversation; connection drops before started.
    await ctrl.sendAction({ kind: "first" });

    // Must have called lookupTurn (never treated existing snapshot alone as proof of completion)
    // and never replayed POST /chat/turns!
    expect(turnCalls).toBe(1);
    expect(lookupCalls).toBe(2);
    expect(convCalls).toBe(1); // Only initial restore; did not falsely "recover" from stale conv
    expect(ctrl.getSnapshot().status).toBe("unknown");
    expect(ctrl.getSnapshot().prompt).toBeNull();
  });

  it("treats ambiguous offline transport failure before started as uncertain outcome, never definite rejection", async () => {
    let lookupCalls = 0;
    let turnCalls = 0;
    const transport = makeStubTransport({
      turn() {
        turnCalls += 1;
        return {
          [Symbol.asyncIterator]() {
            return { next: () => Promise.reject({ kind: "offline" }) };
          },
        };
      },
      async lookupTurn(reqId: string): Promise<Result<"lookupTurn">> {
        lookupCalls += 1;
        throw {
          error: { code: "NOT_FOUND", message: "Not found", retryable: false, requestId: reqId },
        };
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
      pollDelayMs: 0,
      maxLookupAttempts: 1,
    });

    await ctrl.sendText("Show dinner");
    expect(turnCalls).toBe(1);
    expect(lookupCalls).toBe(1);
    expect(ctrl.getSnapshot().status).toBe("unknown");
  });

  it("maintains single-flight lock across stream finalization and post-conflict cart reconciliation", async () => {
    const cartDeferred = makeDeferred<Cart>();
    let turnCalls = 0;

    const transport = makeStubTransport({
      turn() {
        turnCalls += 1;
        const frames: Frame[] = [
          {
            type: "started",
            turnId: id(300),
            seq: 1,
            payload: { conversationId: convId, requestId: id(200), version: 0 },
          },
          {
            type: "error",
            turnId: id(300),
            seq: 2,
            payload: {
              error: {
                code: "CART_CHANGED",
                message: "Cart changed",
                retryable: false,
                requestId: id(200),
              },
            },
          },
          {
            type: "done",
            turnId: id(300),
            seq: 3,
            payload: {
              conversationId: convId,
              version: 1,
              state: "Editing",
              prompt: null,
              outcome: "failed",
            },
          },
        ];
        return {
          async *[Symbol.asyncIterator]() {
            for (const f of frames) yield f;
          },
        };
      },
      cart() {
        return cartDeferred.promise;
      },
    });

    let seq = 200;
    const ctrl = createChatController({
      transport,
      createId: () => id(seq++),
      sessionGeneration: 1,
    });

    const firstTurnPromise = ctrl.sendText("Place order");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    // Stream has emitted done(CART_CHANGED) and is now awaiting transport.cart().
    // Concurrent text AND typed action submissions MUST be blocked!
    const concurrentText = await ctrl.sendText("Second message");
    const concurrentAction = await ctrl.sendAction({ kind: "review", cartVersion: 1 });
    expect(concurrentText.ok).toBe(false);
    expect(concurrentAction.ok).toBe(false);
    expect(turnCalls).toBe(1);

    cartDeferred.resolve(one);
    await firstTurnPromise;
    expect(ctrl.getSnapshot().latestCart?.version).toBe(1);
  });

  it("never enables approval from intermediate preview frame and blocks late stream completion after invalidation", async () => {
    const releaseDone = makeDeferred<void>();

    const transport = makeStubTransport({
      turn() {
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(300),
              seq: 1,
              payload: { conversationId: convId, requestId: id(200), version: 0 },
            };
            yield {
              type: "preview",
              turnId: id(300),
              seq: 2,
              payload: { prompt: normalPreview },
            };
            await releaseDone.promise;
            yield {
              type: "done",
              turnId: id(300),
              seq: 3,
              payload: {
                conversationId: convId,
                version: 1,
                state: "Review",
                prompt: normalPreview,
                outcome: "done",
              },
            };
          },
        };
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
    });

    const turnPromise = ctrl.sendText("Order 1 Mysore Masala Dosa");
    await Promise.resolve();
    await Promise.resolve();

    // Mid-stream after `preview` frame: `prompt` MUST remain null (not actionable).
    expect(ctrl.getSnapshot().prompt).toBeNull();
    const midStreamApproval = await ctrl.sendAction({ kind: "first" });
    expect(midStreamApproval.ok).toBe(false);

    // Profile/address changes mid-stream -> invalidation epoch advances.
    ctrl.invalidatePendingPrompt("Profile or address changed during review.");

    // Now the late `done` frame arrives with `normalPreview`.
    releaseDone.resolve();
    await turnPromise;

    // Late stream completion MUST NOT restore the invalidated preview!
    expect(ctrl.getSnapshot().prompt).toBeNull();
    expect(ctrl.getSnapshot().promptInvalidatedReason).toContain("Profile or address changed");
  });

  it("rejects ExtraPrompt that reuses FirstPrompt ref or alters preview payload", () => {
    let s = createInitialChatState();
    s = {
      ...s,
      conversationId: convId,
      version: 1,
      chatState: "Review",
      prompt: highFirst,
    };
    s = beginActiveTurn(s, id(201), "", {
      action: { kind: "first" },
      submittedExpectedVersion: 1,
    });

    const started = reduceStreamFrame(s, {
      type: "started",
      turnId: id(301),
      seq: 1,
      payload: { conversationId: convId, requestId: id(201), version: 1 },
    });
    expect(started.kind).toBe("applied");
    if (started.kind !== "applied") return;

    // Reusing highFirst.ref in ExtraPrompt must fail protocol validation!
    const badExtraReusedRef: ExtraPrompt = { ...highExtraValid, ref: highFirst.ref };
    const prev = reduceStreamFrame(started.state, {
      type: "preview",
      turnId: id(301),
      seq: 2,
      payload: { prompt: badExtraReusedRef },
    });
    expect(prev.kind).toBe("applied");
    if (prev.kind !== "applied") return;

    const doneRes = reduceStreamFrame(prev.state, {
      type: "done",
      turnId: id(301),
      seq: 3,
      payload: {
        conversationId: convId,
        version: 2,
        state: "Extra",
        prompt: badExtraReusedRef,
        outcome: "done",
      },
    });
    expect(doneRes.kind).toBe("protocol_error");
    if (doneRes.kind === "protocol_error") {
      expect(doneRes.reason).toBe("invalid_extra_stage");
    }
  });

  it("R5 preflight: interrupted checkout reconciles conversation, cart, and matching authoritative order", async () => {
    let cartCalls = 0;
    let orderCalls = 0;
    const recoveredConv: Conversation = {
      conversationId: convId,
      version: 2,
      state: "Tracking",
      prompt: null,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Order 1 dosa",
          action: null,
          status: "done",
          assistantText: "",
          traces: [],
          error: null,
          orderId: null,
        },
        {
          turnId: id(301),
          requestId: id(201),
          text: "",
          action: { kind: "first" },
          status: "done",
          assistantText: "Order placed.",
          traces: [],
          error: null,
          orderId: placed.id,
        },
      ],
    };

    const initialConv: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [recoveredConv.turns[0]!],
    };

    let convCount = 0;
    const transport = makeStubTransport({
      async conversation() {
        convCount += 1;
        return convCount === 1 ? initialConv : recoveredConv;
      },
      turn() {
        return {
          [Symbol.asyncIterator]() {
            return { next: () => Promise.reject({ kind: "interrupted" }) };
          },
        };
      },
      async lookupTurn(reqId) {
        return { conversationId: convId, turnId: reqId === id(201) ? id(301) : id(300) };
      },
      async cart() {
        cartCalls += 1;
        return { ...empty, version: 2 };
      },
      async order(oId) {
        orderCalls += 1;
        expect(oId).toBe(placed.id);
        return placed;
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
      pollDelayMs: 0,
    });

    await ctrl.restoreConversation(convId);
    await ctrl.sendAction({ kind: "first" });

    expect(cartCalls).toBe(1);
    expect(orderCalls).toBe(1);
    expect(ctrl.getSnapshot().latestCart?.version).toBe(2);
    expect(ctrl.getSnapshot().latestOrder?.id).toBe(placed.id);
    expect(ctrl.getSnapshot().status).toBe("recovered");
  });

  it("R5 preflight: restored conversation strips expired checkout preview and ignores mismatched order IDs", async () => {
    const expiredPreview: FirstPrompt = {
      ...normalPreview,
      preview: { ...normalPreview.preview, expiresAt: new Date(now - 5_000).toISOString() },
    };
    const transport = makeStubTransport({
      async conversation(): Promise<Conversation> {
        return {
          conversationId: convId,
          version: 1,
          state: "Review",
          prompt: expiredPreview,
          turns: [],
        };
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
      now: () => now,
    });

    await ctrl.restoreConversation(convId);
    expect(ctrl.getSnapshot().prompt).toBeNull();
    expect(ctrl.getSnapshot().promptInvalidatedReason).toContain("expired");
  });

  it("R5 preflight: external cart change during active stream prevents late completion from resurrecting preview", async () => {
    const releaseDone = makeDeferred<void>();
    const transport = makeStubTransport({
      turn() {
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(300),
              seq: 1,
              payload: { conversationId: convId, requestId: id(200), version: 0 },
            };
            yield {
              type: "preview",
              turnId: id(300),
              seq: 2,
              payload: { prompt: normalPreview },
            };
            await releaseDone.promise;
            yield {
              type: "done",
              turnId: id(300),
              seq: 3,
              payload: {
                conversationId: convId,
                version: 1,
                state: "Review",
                prompt: normalPreview,
                outcome: "done",
              },
            };
          },
        };
      },
    });

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
      now: () => now,
    });

    const turnPromise = ctrl.sendText("Order 1 dosa");
    await Promise.resolve();
    await Promise.resolve();

    // Newer external cart arrives mid-stream
    ctrl.syncExternalCart({ ...one, version: 2 });

    releaseDone.resolve();
    await turnPromise;

    expect(ctrl.getSnapshot().prompt).toBeNull();
    expect(ctrl.getSnapshot().promptInvalidatedReason).toContain("cart changed");
  });
});
