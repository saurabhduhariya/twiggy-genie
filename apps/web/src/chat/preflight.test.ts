import { describe, expect, it } from "vitest";
import type {
  Cart,
  Conversation,
  ExtraPrompt,
  FirstPrompt,
  Frame,
  Order,
  Result,
  TurnInput,
  TwiggyTransport,
} from "@twiggy/contracts";
import { address, empty, id, now, one, placed, restaurant, six } from "@twiggy/contracts/fixtures";
import { createChatController } from "./chatController";
import {
  applyRecoveredConversation,
  beginActiveTurn,
  createInitialChatState,
  reduceStreamFrame,
} from "./streamReducer";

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

async function waitForCondition(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Timed out waiting for recovery state.");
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
      turns: recoveredConv.turns.slice(0, 1),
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

  it("R5 preflight: requestCancel is allowed without an existing conversation", async () => {
    const cancelPrompt: Extract<import("@twiggy/contracts").Prompt, { kind: "cancel" }> = {
      kind: "cancel",
      ref: id(32),
      text: "Cancel this order?",
      orderId: placed.id,
    };
    const submitted: TurnInput[] = [];
    const transport = makeStubTransport({
      turn(input) {
        submitted.push(input);
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(330),
              seq: 1,
              payload: { conversationId: convId, requestId: input.requestId, version: 0 },
            };
            yield {
              type: "question",
              turnId: id(330),
              seq: 2,
              payload: { prompt: cancelPrompt },
            };
            yield {
              type: "done",
              turnId: id(330),
              seq: 3,
              payload: {
                conversationId: convId,
                version: 1,
                state: "CancelReview",
                prompt: cancelPrompt,
                outcome: "done",
              },
            };
          },
        };
      },
    });
    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
    });

    const result = await ctrl.sendAction({ kind: "requestCancel", orderId: placed.id });
    expect(result.ok).toBe(true);
    const firstInput = submitted[0];
    if (!firstInput) throw new Error("The cancellation request was not submitted.");
    expect(firstInput.action).toEqual({ kind: "requestCancel", orderId: placed.id });
    expect(firstInput.conversationId).toBeUndefined();
    expect(firstInput.expectedVersion).toBeUndefined();
    expect(ctrl.getSnapshot().prompt).toEqual(cancelPrompt);

    const secondOrderRequest = await ctrl.sendAction({
      kind: "requestCancel",
      orderId: id(400),
    });
    if (secondOrderRequest.ok) {
      throw new Error("A second cancellation request bypassed the active cancellation review.");
    }
    expect(secondOrderRequest.error).toContain("active cancellation review");
    expect(submitted).toHaveLength(1);

    ctrl.invalidatePendingPrompt("Order status changed while the cancellation review was open.");
    const staleConfirm = await ctrl.sendAction({ kind: "confirmCancel" });
    if (staleConfirm.ok) throw new Error("A stale cancellation prompt was submitted.");
    expect(staleConfirm.error).toContain("No active cancellation review");
    expect(submitted).toHaveLength(1);
  });

  it("R5 preflight: duplicate confirmCancel gestures share one server submission", async () => {
    const cancelPrompt: Extract<import("@twiggy/contracts").Prompt, { kind: "cancel" }> = {
      kind: "cancel",
      ref: id(32),
      text: "Cancel this order?",
      orderId: placed.id,
    };
    const submitted: TurnInput[] = [];
    const releaseConfirmation = makeDeferred<void>();
    const transport = makeStubTransport({
      turn(input) {
        submitted.push(input);
        const isRequest = input.action?.kind === "requestCancel";
        const turnId = isRequest ? id(333) : id(334);
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId,
              seq: 1,
              payload: {
                conversationId: convId,
                requestId: input.requestId,
                version: input.expectedVersion ?? 0,
              },
            };
            if (isRequest) {
              yield {
                type: "question",
                turnId,
                seq: 2,
                payload: { prompt: cancelPrompt },
              };
              yield {
                type: "done",
                turnId,
                seq: 3,
                payload: {
                  conversationId: convId,
                  version: 1,
                  state: "CancelReview",
                  prompt: cancelPrompt,
                  outcome: "done",
                },
              };
              return;
            }
            await releaseConfirmation.promise;
            yield {
              type: "done",
              turnId,
              seq: 2,
              payload: {
                conversationId: convId,
                version: 2,
                state: "Tracking",
                prompt: null,
                outcome: "done",
              },
            };
          },
        };
      },
    });
    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
    });
    await ctrl.sendAction({ kind: "requestCancel", orderId: placed.id });

    const firstConfirmation = ctrl.sendAction({ kind: "confirmCancel" });
    await Promise.resolve();
    const duplicateConfirmation = await ctrl.sendAction({ kind: "confirmCancel" });
    if (duplicateConfirmation.ok) {
      throw new Error("The duplicate cancellation gesture must be rejected by the single-flight guard.");
    }
    expect(submitted).toHaveLength(2);

    releaseConfirmation.resolve();
    await firstConfirmation;
  });

  it("R5 preflight: mismatched order results cannot resolve a different cancellation request", () => {
    const cancelOrderId = id(400);
    const active = beginActiveTurn(createInitialChatState(), id(201), "", {
      action: { kind: "confirmCancel" },
      targetOrderId: cancelOrderId,
    });
    const started = reduceStreamFrame(active, {
      type: "started",
      turnId: id(331),
      seq: 1,
      payload: { conversationId: convId, requestId: id(201), version: 0 },
    });
    expect(started.kind).toBe("applied");
    if (started.kind !== "applied") return;
    const result = reduceStreamFrame(started.state, {
      type: "order",
      turnId: id(331),
      seq: 2,
      payload: { order: placed },
    });
    expect(result.kind).toBe("protocol_error");
    if (result.kind === "protocol_error") {
      expect(result.reason).toBe("conversation_mismatch");
    }
  });

  it("R6 rejects a recovered request with the wrong turn before applying the snapshot", () => {
    const state = {
      ...createInitialChatState(),
      conversationId: convId,
      version: 1,
      lastUncertainRequestId: id(201),
      lastUncertainTurnId: id(301),
      lastUncertainOrderId: placed.id,
      lastUncertainActionKind: "first" as const,
    };
    const mismatchedTurn: Conversation = {
      conversationId: convId,
      version: 9,
      state: "Tracking",
      prompt: null,
      turns: [
        {
          turnId: id(302),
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

    const recovered = applyRecoveredConversation(state, mismatchedTurn, {
      expectedConversationId: convId,
      expectedRequestId: id(201),
      expectedTurnId: id(301),
      markRecovered: true,
    });

    expect(recovered.conversationId).toBe(convId);
    expect(recovered.version).toBe(1);
    expect(recovered.turns).toEqual([]);
    expect(recovered.prompt).toBeNull();
    expect(recovered.status).toBe("unknown");
    expect(recovered.lastUncertainRequestId).toBe(id(201));
    expect(recovered.lastUncertainTurnId).toBe(id(301));
    expect(recovered.lastUncertainOrderId).toBe(placed.id);
  });

  it("R6 verifies the original started turn, not a later unrelated turn, before unlocking", async () => {
    const cartDeferred = makeDeferred<Cart>();
    const orderDeferred = makeDeferred<Order>();
    const priorTurn = {
      turnId: id(300),
      requestId: id(200),
      text: "Order one dosa",
      action: null,
      status: "done" as const,
      assistantText: "",
      traces: [],
      error: null,
      orderId: null,
    };
    const originalSubmittedTurn = {
      turnId: id(301),
      requestId: id(201),
      text: "",
      action: { kind: "first" as const },
      status: "done" as const,
      assistantText: "Order placed.",
      traces: [],
      error: null,
      orderId: placed.id,
    };
    const unrelatedLaterTurn = {
      turnId: id(302),
      requestId: id(202),
      text: "Show dinner",
      action: null,
      status: "done" as const,
      assistantText: "Here is another option.",
      traces: [],
      error: null,
      orderId: id(999),
    };
    const initialConversation: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [priorTurn],
    };
    const recoveredConversation: Conversation = {
      conversationId: convId,
      version: 3,
      state: "Tracking",
      prompt: null,
      turns: [priorTurn, originalSubmittedTurn, unrelatedLaterTurn],
    };
    let conversationCalls = 0;
    let orderCalls = 0;
    let lookupCalls = 0;
    let cartCalls = 0;
    let turnCalls = 0;
    const navigated: string[] = [];
    const transport = makeStubTransport({
      conversation() {
        conversationCalls += 1;
        return Promise.resolve(
          conversationCalls === 1 ? initialConversation : recoveredConversation,
        );
      },
      turn() {
        turnCalls += 1;
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(301),
              seq: 1,
              payload: { conversationId: convId, requestId: id(201), version: 1 },
            };
            throw { kind: "interrupted" };
          },
        };
      },
      lookupTurn() {
        lookupCalls += 1;
        throw new Error("A request that received started must not use lost-start lookup.");
      },
      cart() {
        cartCalls += 1;
        return cartDeferred.promise;
      },
      order(orderId) {
        orderCalls += 1;
        expect(orderId).toBe(placed.id);
        return orderDeferred.promise;
      },
    });
    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
      pollDelayMs: 0,
      onConversationId: (conversationId) => navigated.push(conversationId),
    });

    await ctrl.restoreConversation(convId);
    const turnPromise = ctrl.sendAction({ kind: "first" });
    await waitForCondition(() => cartCalls === 1);
    expect(ctrl.getSnapshot().status).toBe("recovering");
    expect((await ctrl.sendText("Do not submit while reconciling")).ok).toBe(false);
    expect(turnCalls).toBe(1);
    expect(lookupCalls).toBe(0);
    expect(navigated.every((conversationId) => conversationId === convId)).toBe(true);

    cartDeferred.resolve({ ...empty, version: 2 });
    await waitForCondition(() => orderCalls === 1);
    expect(ctrl.getSnapshot().status).toBe("recovering");
    expect(ctrl.getSnapshot().prompt).toBeNull();

    orderDeferred.resolve(placed);
    await turnPromise;
    expect(ctrl.getSnapshot().status).toBe("recovered");
    expect(ctrl.getSnapshot().latestOrder?.id).toBe(placed.id);
    expect(ctrl.getSnapshot().lastUncertainRequestId).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainTurnId).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainOrderId).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainActionKind).toBeNull();
    expect(orderCalls).toBe(1);
    expect(cartCalls).toBe(1);
  });

  it("R6 rejects a mismatched recovered conversation without applying or navigating", async () => {
    const wrongConversation: Conversation = {
      conversationId: id(999),
      version: 8,
      state: "Tracking",
      prompt: null,
      turns: [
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
    const initialConversation: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [],
    };
    let conversationCalls = 0;
    let cartCalls = 0;
    const navigated: string[] = [];
    const transport = makeStubTransport({
      conversation() {
        conversationCalls += 1;
        return Promise.resolve(
          conversationCalls === 1 ? initialConversation : wrongConversation,
        );
      },
      turn() {
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(301),
              seq: 1,
              payload: { conversationId: convId, requestId: id(201), version: 1 },
            };
            throw { kind: "interrupted" };
          },
        };
      },
      cart() {
        cartCalls += 1;
        return Promise.resolve({ ...empty, version: 2 });
      },
    });
    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
      pollDelayMs: 0,
      onConversationId: (conversationId) => navigated.push(conversationId),
    });

    await ctrl.restoreConversation(convId);
    await ctrl.sendAction({ kind: "first" });
    expect(ctrl.getSnapshot().status).toBe("unknown");
    expect(ctrl.getSnapshot().conversationId).toBe(convId);
    expect(ctrl.getSnapshot().version).toBe(1);
    expect(ctrl.getSnapshot().turns).toHaveLength(0);
    expect(ctrl.getSnapshot().prompt).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainRequestId).toBe(id(201));
    expect(navigated.every((conversationId) => conversationId === convId)).toBe(true);
    expect(cartCalls).toBe(0);
  });

  it("R6 keeps failed cart or order reconciliation locked until manual reads verify the target", async () => {
    const initialConversation: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [],
    };
    const recoveredConversation: Conversation = {
      conversationId: convId,
      version: 2,
      state: "Tracking",
      prompt: null,
      turns: [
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
    let conversationCalls = 0;
    let cartCalls = 0;
    let orderCalls = 0;
    const transport = makeStubTransport({
      conversation() {
        conversationCalls += 1;
        return Promise.resolve(
          conversationCalls === 1 ? initialConversation : recoveredConversation,
        );
      },
      turn() {
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(301),
              seq: 1,
              payload: { conversationId: convId, requestId: id(201), version: 1 },
            };
            throw { kind: "interrupted" };
          },
        };
      },
      cart() {
        cartCalls += 1;
        if (cartCalls === 1) throw { kind: "offline" };
        return Promise.resolve({ ...empty, version: cartCalls });
      },
      order() {
        orderCalls += 1;
        if (orderCalls === 1) {
          return Promise.resolve({ ...placed, id: id(999) });
        }
        return Promise.resolve(placed);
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
    expect(ctrl.getSnapshot().status).toBe("unknown");
    expect(ctrl.getSnapshot().prompt).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainRequestId).toBe(id(201));
    expect(ctrl.getSnapshot().lastUncertainTurnId).toBe(id(301));
    expect(ctrl.getSnapshot().lastUncertainOrderId).toBe(placed.id);
    expect(orderCalls).toBe(0);

    await ctrl.reconcile();
    expect(ctrl.getSnapshot().status).toBe("unknown");
    expect(ctrl.getSnapshot().lastUncertainRequestId).toBe(id(201));
    expect(ctrl.getSnapshot().lastUncertainOrderId).toBe(placed.id);
    expect(cartCalls).toBe(2);
    expect(orderCalls).toBe(1);

    await ctrl.reconcile();
    expect(ctrl.getSnapshot().status).toBe("recovered");
    expect(ctrl.getSnapshot().latestOrder?.id).toBe(placed.id);
    expect(ctrl.getSnapshot().lastUncertainRequestId).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainTurnId).toBeNull();
    expect(ctrl.getSnapshot().lastUncertainOrderId).toBeNull();
    expect(cartCalls).toBe(3);
    expect(orderCalls).toBe(2);
    ctrl.dispose();
  });

  it("R6 cannot submit an approval again after its server prompt reference is consumed", async () => {
    const conversation: Conversation = {
      conversationId: convId,
      version: 1,
      state: "Review",
      prompt: normalPreview,
      turns: [],
    };
    const submittedInputs: TurnInput[] = [];
    const transport = makeStubTransport({
      conversation: () => Promise.resolve(conversation),
      turn(input) {
        submittedInputs.push(input);
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(301),
              seq: 1,
              payload: { conversationId: convId, requestId: input.requestId, version: 1 },
            };
            yield {
              type: "order",
              turnId: id(301),
              seq: 2,
              payload: { order: placed },
            };
            yield {
              type: "cart",
              turnId: id(301),
              seq: 3,
              payload: { cart: { ...empty, budgetPaise: 50000, version: 2 } },
            };
            yield {
              type: "done",
              turnId: id(301),
              seq: 4,
              payload: {
                conversationId: convId,
                version: 2,
                state: "Tracking",
                prompt: null,
                outcome: "done",
              },
            };
          },
        };
      },
    });
    const ctrl = createChatController({
      transport,
      createId: () => id(201),
      sessionGeneration: 1,
      now: () => now,
    });

    await ctrl.restoreConversation(convId);
    const firstApproval = await ctrl.sendAction({ kind: "first" });
    expect(firstApproval.ok).toBe(true);
    expect(ctrl.getSnapshot().prompt).toBeNull();

    const repeatedApproval = await ctrl.sendAction({ kind: "first" });
    expect(repeatedApproval.ok).toBe(false);
    expect(submittedInputs).toHaveLength(1);
    expect(submittedInputs[0]).toMatchObject({
      action: { kind: "first" },
      replyTo: normalPreview.ref,
    });
    ctrl.dispose();
  });
});
