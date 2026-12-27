import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type {
  Cart,
  ExtraPrompt,
  FirstPrompt,
  Order,
  TurnInput,
  TwiggyTransport,
} from "@twiggy/contracts";
import {
  address,
  dosa,
  empty,
  id,
  now,
  placed,
  profile,
  restaurant,
  six,
  validateScript,
} from "@twiggy/contracts/fixtures";
import { formatPaiseInr } from "../cart/formatters";
import { createChatController } from "../chat/chatController";
import { r4Scenarios } from "../dev/r4Scenarios";
import { CheckoutReviewCard } from "./CheckoutReviewCard";
import { OrderConfirmedCard } from "./OrderConfirmedCard";

const convId = id(5);
const futureIso = new Date(now + 300_000).toISOString();
const pastIso = new Date(now - 10_000).toISOString();

const exact2000Cart: Cart = {
  ...empty,
  version: 1,
  restaurantId: "R001",
  budgetPaise: 300000,
  items: [{ dish: { ...dosa, id: "D0020", pricePaise: 50000 }, quantity: 4, linePaise: 200000 }],
  totalPaise: 200000,
  etaMinutes: 37,
};

const exact2000Prompt: FirstPrompt = {
  kind: "first",
  ref: id(63),
  restaurant,
  preview: {
    cart: exact2000Cart,
    address,
    confirmationId: id(163),
    expiresAt: futureIso,
    requiresExtra: false,
  },
};

const highFirstPrompt: FirstPrompt = {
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

const highExtraPrompt: ExtraPrompt = {
  kind: "extra",
  ref: id(33),
  restaurant,
  preview: highFirstPrompt.preview,
};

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

describe("R4 cart and checkout safety", () => {
  it("validates every dev-only R4 scenario against frozen shared contracts", () => {
    for (const script of Object.values(r4Scenarios)) {
      expect(() => validateScript(script, now)).not.toThrow();
    }
  });

  it("renders exact ₹2,000 checkout as single-stage approval and never exposes confirmationId", () => {
    expect(formatPaiseInr(200000)).toBe("₹2,000");
    const html = renderToStaticMarkup(
      <CheckoutReviewCard
        prompt={exact2000Prompt}
        profile={{ ...profile, budget: 3000 }}
        latestCart={exact2000Cart}
        nowMs={now}
        busy={false}
        uncertain={false}
        onAction={() => {}}
      />,
    );
    expect(html).toContain("Confirm &amp; place order · ₹2,000");
    expect(html).not.toContain("Continue to final confirmation");
    expect(html).not.toContain(exact2000Prompt.preview.confirmationId);
  });

  it("renders two-stage high-value checkout (> ₹2,000) without premature placement success and repeats exact total", () => {
    const stage1Html = renderToStaticMarkup(
      <CheckoutReviewCard
        prompt={highFirstPrompt}
        profile={{ ...profile, budget: 3000 }}
        latestCart={six}
        nowMs={now}
        busy={false}
        uncertain={false}
        onAction={() => {}}
      />,
    );
    expect(stage1Html).toContain("Step 1 of 2");
    expect(stage1Html).toContain("Continue to final confirmation");
    expect(stage1Html).not.toContain("Order placed");
    expect(stage1Html).not.toContain(highFirstPrompt.preview.confirmationId);

    const stage2Html = renderToStaticMarkup(
      <CheckoutReviewCard
        prompt={highExtraPrompt}
        profile={{ ...profile, budget: 3000 }}
        latestCart={six}
        nowMs={now}
        busy={false}
        uncertain={false}
        onAction={() => {}}
      />,
    );
    expect(stage2Html).toContain("Step 2 of 2");
    expect(stage2Html).toContain("Confirm high-value order · ₹2,058");
    expect(stage2Html).toContain("Your first approval did not place this order");
    expect(stage2Html).not.toContain(highExtraPrompt.preview.confirmationId);
  });

  it("disables approval on expired preview or stale cart version and offers Request fresh review", () => {
    const expiredPrompt: FirstPrompt = {
      ...exact2000Prompt,
      preview: { ...exact2000Prompt.preview, expiresAt: pastIso },
    };
    const expiredHtml = renderToStaticMarkup(
      <CheckoutReviewCard
        prompt={expiredPrompt}
        profile={{ ...profile, budget: 3000 }}
        latestCart={exact2000Cart}
        nowMs={now}
        busy={false}
        uncertain={false}
        onAction={() => {}}
      />,
    );
    expect(expiredHtml).toContain("This checkout review is no longer valid");
    expect(expiredHtml).toContain("Request fresh review");

    const staleCart: Cart = { ...exact2000Cart, version: 2 };
    const staleHtml = renderToStaticMarkup(
      <CheckoutReviewCard
        prompt={exact2000Prompt}
        profile={{ ...profile, budget: 3000 }}
        latestCart={staleCart}
        nowMs={now}
        busy={false}
        uncertain={false}
        onAction={() => {}}
      />,
    );
    expect(staleHtml).toContain("Your cart changed. Check the latest items.");
    expect(staleHtml).toContain("Request fresh review");
  });

  it("shows OrderConfirmedCard only for authoritative Order payloads", () => {
    const html = renderToStaticMarkup(<OrderConfirmedCard order={placed} />);
    expect(html).toContain("Order placed");
    expect(html).toContain("simulated");
    expect(html).toContain("₹343");
    expect(html).toContain("Order total");
    expect(html).not.toContain("Total paid");
  });

  it("blocks first approval from placing high-value order and rejects stale/duplicate action submissions", async () => {
    const seenInputs: TurnInput[] = [];
    let releaseStage1!: () => void;

    const transport = makeStubTransport({
      turn(input: TurnInput) {
        seenInputs.push(input);
        if (seenInputs.length === 1) {
          return {
            async *[Symbol.asyncIterator]() {
              yield {
                type: "started",
                turnId: id(300),
                seq: 1,
                payload: { conversationId: convId, requestId: input.requestId, version: 0 },
              };
              yield {
                type: "cart",
                turnId: id(300),
                seq: 2,
                payload: { cart: six },
              };
              yield {
                type: "preview",
                turnId: id(300),
                seq: 3,
                payload: { prompt: highFirstPrompt },
              };
              yield {
                type: "done",
                turnId: id(300),
                seq: 4,
                payload: {
                  conversationId: convId,
                  version: 1,
                  state: "Review",
                  prompt: highFirstPrompt,
                  outcome: "done",
                },
              };
            },
          };
        }
        return {
          async *[Symbol.asyncIterator]() {
            yield {
              type: "started",
              turnId: id(301),
              seq: 1,
              payload: { conversationId: convId, requestId: input.requestId, version: 1 },
            };
            await new Promise<void>((resolve) => {
              releaseStage1 = resolve;
            });
            yield {
              type: "preview",
              turnId: id(301),
              seq: 2,
              payload: { prompt: highExtraPrompt },
            };
            yield {
              type: "done",
              turnId: id(301),
              seq: 3,
              payload: {
                conversationId: convId,
                version: 2,
                state: "Extra",
                prompt: highExtraPrompt,
                outcome: "done",
              },
            };
          },
        };
      },
    });

    let seq = 200;
    const ctrl = createChatController({
      transport,
      createId: () => id(seq++),
      sessionGeneration: 1,
    });

    await ctrl.sendText("Order 6 dosas");
    expect(ctrl.getSnapshot().prompt?.kind).toBe("first");

    // Cannot skip straight to `extra` from `first`
    const skipExtra = await ctrl.sendAction({ kind: "extra" });
    expect(skipExtra.ok).toBe(false);

    // Trigger Stage 1 approval, then immediately double-click `first` -> blocked!
    const stage1Promise = ctrl.sendAction({ kind: "first" });
    await Promise.resolve();
    const doubleClick = await ctrl.sendAction({ kind: "first" });
    expect(doubleClick.ok).toBe(false);
    expect(seenInputs).toHaveLength(2);
    expect(seenInputs[1]).toEqual({
      requestId: id(201),
      text: "",
      conversationId: convId,
      expectedVersion: 1,
      replyTo: highFirstPrompt.ref,
      action: { kind: "first" },
    });

    releaseStage1();
    await stage1Promise;

    // After Stage 1: NO order placed yet; state is Extra with distinct ref!
    expect(ctrl.getSnapshot().latestOrder).toBeNull();
    expect(ctrl.getSnapshot().chatState).toBe("Extra");
    expect(ctrl.getSnapshot().prompt?.kind).toBe("extra");
    expect(ctrl.getSnapshot().prompt?.ref).toBe(highExtraPrompt.ref);
    expect(ctrl.getSnapshot().prompt?.ref).not.toBe(highFirstPrompt.ref);

    // Reusing `first` while in `Extra` is rejected
    const reuseFirst = await ctrl.sendAction({ kind: "first" });
    expect(reuseFirst.ok).toBe(false);
  });

  it("places order ONLY after receiving an authoritative order frame", async () => {
    const orderResult: Order = {
      ...placed,
      items: [{ dishId: dosa.id, name: dosa.name, quantity: 1, unitPaise: 34300 }],
      totalPaise: 34300,
    };

    const transport = makeStubTransport({
      turn(input: TurnInput) {
        if (!input.action) {
          return {
            async *[Symbol.asyncIterator]() {
              yield {
                type: "started",
                turnId: id(300),
                seq: 1,
                payload: { conversationId: convId, requestId: input.requestId, version: 0 },
              };
              yield {
                type: "preview",
                turnId: id(300),
                seq: 2,
                payload: { prompt: exact2000Prompt },
              };
              yield {
                type: "done",
                turnId: id(300),
                seq: 3,
                payload: {
                  conversationId: convId,
                  version: 1,
                  state: "Review",
                  prompt: exact2000Prompt,
                  outcome: "done",
                },
              };
            },
          };
        }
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
              payload: { order: orderResult },
            };
            yield {
              type: "done",
              turnId: id(301),
              seq: 3,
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

    let seq = 200;
    const ctrl = createChatController({
      transport,
      createId: () => id(seq++),
      sessionGeneration: 1,
    });

    await ctrl.sendText("Order platter");
    expect(ctrl.getSnapshot().latestOrder).toBeNull();
    await ctrl.sendAction({ kind: "first" });
    expect(ctrl.getSnapshot().latestOrder?.id).toBe(orderResult.id);
    expect(ctrl.getSnapshot().chatState).toBe("Tracking");
  });
});
