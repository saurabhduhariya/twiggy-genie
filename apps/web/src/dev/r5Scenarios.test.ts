import { describe, expect, it } from "vitest";
import { now, placed, validateScript } from "@twiggy/contracts/fixtures";
import { r5Scenarios } from "./r5Scenarios";

describe("R5 development playback scenarios", () => {
  it("validates every M08/M09-based script against the frozen transport contracts", () => {
    for (const [scenarioId, script] of Object.entries(r5Scenarios)) {
      expect(() => validateScript(script, now), scenarioId).not.toThrow();
    }
  });

  it("models cursor pagination overlap, authoritative snapshot recovery, and M08 progression", () => {
    const script = r5Scenarios["r5-orders"];
    expect(script.map((item) => item.op)).toEqual([
      "session",
      "profile",
      "cart",
      "orders",
      "orders",
      "order",
      "events",
      "order",
      "events",
    ]);
    expect(script[4]?.args[0]).toEqual({ cursor: "m08-older-page", limit: 20 });
    expect(script[6]?.args).toEqual([placed.id, 1]);
    expect(script[8]?.args).toEqual([placed.id, 2]);
  });

  it("keeps grant tokens synthetic and places cancellation behind two explicit typed turns", () => {
    const grantReply = r5Scenarios["r5-mcp"].find((item) => item.op === "issueGrant")?.reply;
    expect(grantReply).toMatchObject({ token: "INERT-FIXTURE-NOT-A-GRANT" });

    const cancelTurns = r5Scenarios["r5-cancel"].filter((item) => item.op === "turn");
    expect(cancelTurns).toHaveLength(2);
    expect(cancelTurns[0]?.args[0]).toMatchObject({
      action: { kind: "requestCancel", orderId: placed.id },
    });
    expect(cancelTurns[1]?.args[0]).toMatchObject({
      action: { kind: "confirmCancel" },
      replyTo: expect.any(String),
    });
  });

  it("uses a frozen-expiry grant and one explicitly failed issue request", () => {
    const script = r5Scenarios["r5-mcp-expired-error"];
    expect(script[3]?.op).toBe("grants");
    expect(script[4]).toMatchObject({ op: "issueGrant", failure: { kind: "offline" } });
    expect(script.filter((item) => item.op === "issueGrant")).toHaveLength(1);
  });
});
