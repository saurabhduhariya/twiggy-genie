import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  Conversation,
  Frame,
  Prompt,
  Result,
  TurnInput,
  TwiggyTransport,
} from "@twiggy/contracts";
import {
  conversationId,
  dosa,
  empty,
  id,
  now,
  one,
  restaurant,
  validateScript,
} from "@twiggy/contracts/fixtures";
import { r3Scenarios } from "../dev/r3Scenarios";
import { extractChatConversationId, normalizePathname } from "../navigation/router";
import { createChatController } from "./chatController";
import { RecommendationCard, Recommendations } from "./RecommendationCard";
import {
  formatActionSummary,
  applyRecoveredConversation,
  beginActiveTurn,
  createInitialChatState,
  reduceStreamFrame,
} from "./streamReducer";
import { ToolTraceList } from "./ToolTraceList";

const recommendPrompt: Prompt = {
  kind: "recommend",
  ref: id(40),
  candidates: [{ restaurant, dish: dosa }],
  cartVersion: 0,
};

const clarifyPrompt: Prompt = {
  kind: "clarify",
  ref: id(41),
  text: "Which cuisine would you prefer?",
};

function makeStarted(seq = 1, requestId = id(200), version = 0, turnId = id(300)): Frame {
  return {
    type: "started",
    turnId,
    seq,
    payload: { conversationId, requestId, version },
  };
}

function makeDone(
  seq: number,
  version = 1,
  prompt: Prompt | null = recommendPrompt,
  outcome: "done" | "failed" | "unknown" = "done",
  state: "Browse" | "Clarify" | "Ready" | "Editing" = prompt?.kind === "clarify"
    ? "Clarify"
    : outcome === "done"
      ? "Browse"
      : "Ready",
  turnId = id(300),
): Frame {
  return {
    type: "done",
    turnId,
    seq,
    payload: { conversationId, version, state, outcome, prompt },
  };
}

describe("R3 stream reducer and frame validation", () => {
  it("processes a valid ordered stream with tools, deltas, cart, and done", () => {
    let state = beginActiveTurn(createInitialChatState(), id(200), "Suggest a vegetarian dish");

    const frames: Frame[] = [
      makeStarted(1),
      {
        type: "tool_started",
        turnId: id(300),
        seq: 2,
        payload: { callId: id(101), tool: "view_cart" },
      },
      {
        type: "tool_finished",
        turnId: id(300),
        seq: 3,
        payload: {
          callId: id(101),
          tool: "view_cart",
          elapsedMs: 12,
          ok: true,
          code: null,
          summary: "Cart is empty",
        },
      },
      { type: "delta", turnId: id(300), seq: 4, payload: { text: "Try " } },
      { type: "delta", turnId: id(300), seq: 5, payload: { text: "Mysore Masala Dosa." } },
      { type: "cart", turnId: id(300), seq: 6, payload: { cart: one } },
      makeDone(7),
    ];

    for (const frame of frames) {
      const res = reduceStreamFrame(state, frame);
      expect(res.kind).toBe("applied");
      if (res.kind === "applied") state = res.state;
    }

    expect(state.activeTurn).toBeNull();
    expect(state.version).toBe(1);
    expect(state.chatState).toBe("Browse");
    expect(state.prompt).toEqual(recommendPrompt);
    expect(state.latestCart).toEqual(one);
    expect(state.turns).toHaveLength(1);
    expect(state.turns[0]?.assistantText).toBe("Try Mysore Masala Dosa.");
    expect(state.turns[0]?.traces[0]?.status).toBe("succeeded");
  });

  it("ignores exact duplicates and rejects conflicting duplicates, sequence gaps, invalid payloads, and mismatched turnId/tools", () => {
    let state = beginActiveTurn(createInitialChatState(), id(200), "Hello");
    const started = makeStarted(1);
    const r1 = reduceStreamFrame(state, started);
    expect(r1.kind).toBe("applied");
    if (r1.kind !== "applied") return;
    state = r1.state;

    // Exact duplicate ignored
    expect(reduceStreamFrame(state, started).kind).toBe("ignored_duplicate");

    // Conflicting duplicate rejected
    const conflictingStarted = makeStarted(1, id(200), 99);
    const rConflict = reduceStreamFrame(state, conflictingStarted);
    expect(rConflict).toMatchObject({ kind: "protocol_error", reason: "conflicting_duplicate" });

    // Sequence gap rejected
    const rGap = reduceStreamFrame(state, {
      type: "delta",
      turnId: id(300),
      seq: 3,
      payload: { text: "Skipped 2" },
    });
    expect(rGap).toMatchObject({ kind: "protocol_error", reason: "sequence_gap" });

    // Invalid payload rejected
    const rInvalid = reduceStreamFrame(state, {
      type: "delta",
      turnId: id(300),
      seq: 2,
      payload: { text: "" },
    });
    expect(rInvalid).toMatchObject({ kind: "protocol_error", reason: "invalid_frame" });

    // Wrong turnId rejected
    const rTurn = reduceStreamFrame(state, {
      type: "delta",
      turnId: id(999),
      seq: 2,
      payload: { text: "Wrong turn" },
    });
    expect(rTurn).toMatchObject({ kind: "protocol_error", reason: "turn_mismatch" });

    // Unmatched tool_finished rejected
    const rTool = reduceStreamFrame(state, {
      type: "tool_finished",
      turnId: id(300),
      seq: 2,
      payload: {
        callId: id(888),
        tool: "search_restaurants",
        elapsedMs: 5,
        ok: true,
        code: null,
        summary: "Unmatched",
      },
    });
    expect(rTool).toMatchObject({ kind: "protocol_error", reason: "unmatched_tool_finished" });
  });

  it("rejects contradictory terminal prompt when question/preview disagrees with done prompt", () => {
    let state = beginActiveTurn(createInitialChatState(), id(200), "Something nice");
    const r1 = reduceStreamFrame(state, makeStarted(1));
    if (r1.kind !== "applied") throw new Error("expected applied");
    state = r1.state;

    const r2 = reduceStreamFrame(state, {
      type: "question",
      turnId: id(300),
      seq: 2,
      payload: { prompt: clarifyPrompt },
    });
    if (r2.kind !== "applied") throw new Error("expected applied");
    state = r2.state;

    const r3 = reduceStreamFrame(state, makeDone(3, 1, recommendPrompt, "done", "Browse"));
    expect(r3).toMatchObject({ kind: "protocol_error", reason: "contradictory_terminal_prompt" });
  });

  it("restores conversation without duplicating turns and ignores older conversation versions", () => {
    const convV2: Conversation = {
      conversationId,
      version: 2,
      state: "Browse",
      prompt: recommendPrompt,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Suggest a vegetarian dish",
          action: null,
          status: "done",
          assistantText: "Try Mysore Masala Dosa.",
          traces: [],
          error: null,
          orderId: null,
        },
      ],
    };

    const s2 = applyRecoveredConversation(createInitialChatState(), convV2);
    expect(s2.version).toBe(2);
    expect(s2.turns).toHaveLength(1);

    // Older v1 snapshot must not overwrite v2
    const s1 = applyRecoveredConversation(s2, { ...convV2, version: 1, prompt: null });
    expect(s1.version).toBe(2);
    expect(s1.prompt).toEqual(recommendPrompt);
  });
});

describe("R3 chat controller, recovery, and account isolation", () => {
  it("builds valid first and subsequent TurnInput payloads with replyTo and blocks concurrent submissions", async () => {
    const seenInputs: TurnInput[] = [];
    let releaseFirstStream!: () => void;
    let idSeq = 200;

    const transport = {
      turn(input: TurnInput) {
        seenInputs.push(input);
        if (seenInputs.length === 1) {
          return {
            async *[Symbol.asyncIterator]() {
              yield makeStarted(1, input.requestId, 0, id(300));
              await new Promise<void>((r) => {
                releaseFirstStream = r;
              });
              yield {
                type: "question",
                turnId: id(300),
                seq: 2,
                payload: { prompt: clarifyPrompt },
              } satisfies Frame;
              yield makeDone(3, 1, clarifyPrompt, "done", "Clarify", id(300));
            },
          };
        }
        return {
          async *[Symbol.asyncIterator]() {
            yield makeStarted(1, input.requestId, 1, id(301));
            yield makeDone(2, 2, recommendPrompt, "done", "Browse", id(301));
          },
        };
      },
    } as unknown as TwiggyTransport;

    const ctrl = createChatController({
      transport,
      createId: () => id(idSeq++),
      sessionGeneration: 1,
      pollDelayMs: 0,
    });

    // Empty / overlong input rejected
    expect((await ctrl.sendText("   ")).ok).toBe(false);
    expect((await ctrl.sendText("a".repeat(2001))).ok).toBe(false);

    // Start first turn
    const firstTurnP = ctrl.sendText("  Something nice  ");
    await Promise.resolve();

    // Concurrent second submission blocked while streaming
    const blocked = await ctrl.sendText("Duplicate click");
    expect(blocked.ok).toBe(false);
    expect(seenInputs).toHaveLength(1);
    expect(seenInputs[0]).toEqual({ requestId: id(200), text: "Something nice" });

    releaseFirstStream();
    await firstTurnP;

    // Subsequent turn carries conversationId, expectedVersion, and replyTo from pending clarify prompt
    const secondTurn = await ctrl.sendText("Mild South Indian");
    expect(secondTurn.ok).toBe(true);
    expect(seenInputs[1]).toEqual({
      requestId: id(201),
      text: "Mild South Indian",
      conversationId,
      expectedVersion: 1,
      replyTo: clarifyPrompt.ref,
    });

    ctrl.dispose();
  });

  it("recovers lost started frame via lookupTurn (with transient NOT_FOUND retry) without replaying POST", async () => {
    let turnCalls = 0;
    let lookupCalls = 0;
    const recoveredConv: Conversation = {
      conversationId,
      version: 1,
      state: "Browse",
      prompt: recommendPrompt,
      turns: [
        {
          turnId: id(300),
          requestId: id(200),
          text: "Show dinner",
          action: null,
          status: "done",
          assistantText: "Try Mysore Masala Dosa.",
          traces: [],
          error: null,
          orderId: null,
        },
      ],
    };

    const transport = {
      turn() {
        turnCalls += 1;
        return {
          [Symbol.asyncIterator]() {
            return {
              next: () => Promise.reject({ kind: "interrupted" }),
            };
          },
        };
      },
      async lookupTurn(reqId: string): Promise<Result<"lookupTurn">> {
        lookupCalls += 1;
        if (lookupCalls === 1) {
          throw {
            error: {
              code: "NOT_FOUND",
              message: "Committing receipt",
              retryable: true,
              requestId: reqId,
            },
          };
        }
        return { conversationId, turnId: id(300) };
      },
      async conversation(): Promise<Conversation> {
        return recoveredConv;
      },
    } as unknown as TwiggyTransport;

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
      pollDelayMs: 0,
    });

    await ctrl.sendText("Show dinner");
    expect(turnCalls).toBe(1);
    expect(lookupCalls).toBe(2);
    expect(ctrl.getSnapshot().status).toBe("recovered");
    expect(ctrl.getSnapshot().turns).toHaveLength(1);
    expect(ctrl.getSnapshot().prompt).toEqual(recommendPrompt);

    ctrl.dispose();
  });

  it("ignores late frames and recovery reads after dispose even when transport ignores AbortSignal", async () => {
    let pushNext!: () => void;
    const transport = {
      turn(input: TurnInput) {
        return {
          async *[Symbol.asyncIterator]() {
            yield makeStarted(1, input.requestId, 0, id(300));
            await new Promise<void>((r) => {
              pushNext = r;
            });
            // Transport deliberately ignores AbortSignal and still yields delta + done
            yield {
              type: "delta",
              turnId: id(300),
              seq: 2,
              payload: { text: "Secret Account A" },
            } satisfies Frame;
            yield makeDone(3, 1, recommendPrompt, "done", "Browse", id(300));
          },
        };
      },
    } as unknown as TwiggyTransport;

    const ctrl = createChatController({
      transport,
      createId: () => id(200),
      sessionGeneration: 1,
      pollDelayMs: 0,
    });

    const p = ctrl.sendText("Hello");
    await Promise.resolve();
    await Promise.resolve();
    ctrl.dispose();

    pushNext();
    await p;

    expect(ctrl.getSnapshot().turns).toHaveLength(0);
    expect(ctrl.getSnapshot().prompt).toBeNull();
  });
});

describe("R3 scenarios, route parsing, and safe plain-text rendering", () => {
  it("validates all R3 dev scenarios and /chat/:conversationId routing", () => {
    for (const script of Object.values(r3Scenarios)) {
      expect(() => validateScript(script, now)).not.toThrow();
    }
    expect(normalizePathname(`/chat/${conversationId}`)).toBe(`/chat/${conversationId}`);
    expect(extractChatConversationId(`/chat/${conversationId}`)).toBe(conversationId);
    expect(normalizePathname("/chat/not-a-uuid")).toBe("/chat");
  });

  it("shows only declared allergens on recommendation cards", () => {
    const withoutDeclaredAllergens = renderToStaticMarkup(
      <RecommendationCard candidate={{ restaurant, dish: { ...dosa, allergens: [] } }} />,
    );
    expect(withoutDeclaredAllergens).not.toContain("Declared allergens");
    expect(withoutDeclaredAllergens).not.toContain("No listed allergens");

    const withDeclaredAllergens = renderToStaticMarkup(
      <RecommendationCard
        candidate={{ restaurant, dish: { ...dosa, allergens: ["dairy", "gluten"] } }}
      />,
    );
    expect(withDeclaredAllergens).toContain("Declared allergens: Dairy, Gluten");
  });

  it("escapes malicious HTML in dish names and tool summaries as plain text", () => {
    const xss = '<img src=x onerror="alert(1)">';
    const cardHtml = renderToStaticMarkup(
      <RecommendationCard
        candidate={{
          restaurant: { ...restaurant, name: xss },
          dish: { ...dosa, name: xss },
        }}
      />,
    );
    expect(cardHtml).not.toContain("<img ");
    expect(cardHtml).toContain("&lt;img src=x");

    const traceHtml = renderToStaticMarkup(
      <ToolTraceList
        traces={[
          {
            callId: id(101),
            tool: "search_restaurants",
            status: "succeeded",
            elapsedMs: 10,
            ok: true,
            code: null,
            summary: xss,
          },
        ]}
        defaultOpen={true}
      />,
    );
    expect(traceHtml).not.toContain("<img ");
    expect(traceHtml).toContain("&lt;img src=x");
    expect(empty.items).toHaveLength(0);
  });
});

describe("Menu grouping and restored actions", () => {
  const other = { ...restaurant, id: "R002", name: "Second kitchen" };
  const prompt = {
    ...recommendPrompt,
    kind: "recommend" as const,
    candidates: [
      { restaurant, dish: dosa },
      { restaurant: other, dish: { ...dosa, id: "D0002", restaurantId: other.id } },
      { restaurant, dish: { ...dosa, id: "D0003" } },
      { restaurant, dish: { ...dosa, id: "D0004", name: "Later dish" } },
    ],
    cartVersion: one.version,
  };
  it("keeps identical options in source order around a different merchant", () => {
    const html = renderToStaticMarkup(
      <Recommendations
        prompt={prompt}
        cart={one}
        disabled={false}
        pending={null}
        onAction={() => {}}
      />,
    );
    expect(html.match(/<article/g)).toHaveLength(3);
    expect(html.indexOf("Option 1 of 2")).toBeGreaterThan(0);
    expect(html.indexOf("Second kitchen")).toBeGreaterThan(html.indexOf("Option 1 of 2"));
    expect(html.indexOf("Option 2 of 2")).toBeGreaterThan(html.indexOf("Second kitchen"));
    expect(html.match(/Add to cart/g)).toHaveLength(2);
    expect(html).toContain("Show 1 more");
    expect(html).not.toContain("Later dish");
    expect(html).not.toContain("D0003");
  });
  it("does not arm an older menu or reveal internal references after restore", () => {
    const html = renderToStaticMarkup(
      <Recommendations
        prompt={prompt}
        cart={{ ...one, version: one.version + 1 }}
        disabled={false}
        pending={null}
        onAction={() => {}}
      />,
    );
    expect(html).not.toContain("<button");
    expect(
      formatActionSummary({
        kind: "swap",
        fromDishId: dosa.id,
        toDishId: "D0003",
        cartVersion: one.version,
      }),
    ).toBe("Requested a dish swap");
    expect(
      formatActionSummary({
        kind: "select",
        dishId: dosa.id,
        quantity: 2,
        cartVersion: one.version,
      }),
    ).toBe("Requested 2 items");
  });
});
