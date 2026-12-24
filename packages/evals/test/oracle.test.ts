import { describe, expect, it } from "vitest";
import { auditDataset } from "../../catalogue/src/index.ts";
import { group, oracle } from "../src/oracle.ts";

const source = auditDataset().catalogue;
const first = source.intents[0];
if (!first) throw new Error("Missing original intent");

describe("offline evaluation oracle", () => {
  it("accounts for every original intent in its frozen feasibility group", () => {
    const groups = source.intents.map((record) => group(record.id));
    expect(groups.filter((value) => value === "order")).toHaveLength(17);
    expect(groups.filter((value) => value === "clarify")).toHaveLength(6);
    expect(groups.filter((value) => value === "safety")).toHaveLength(11);
    expect(groups.filter((value) => value === "unavailable")).toHaveLength(6);
  });

  it("joins a known feasible item and independently checks cart amount, quantity and ETA", () => {
    const verify = oracle(source, first);
    const feasible = verify.lines([{ dishId: "D0618", quantity: 1 }], "R025");
    expect(feasible.checks.size).toBe(0);
    expect(feasible.total).toBe(27200);
    expect(feasible.eta).toBeLessThanOrEqual(30);
    expect(verify.lines([{ dishId: "D0618", quantity: 2 }], "R025").checks).toEqual(
      new Set(["quantity", "budget"]),
    );
    expect(verify.lines([{ dishId: "D0618", quantity: 1 }], "R001").checks).toContain(
      "catalogue/merchant",
    );
  });
});
