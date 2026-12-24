import { describe, expect, it } from "vitest";
import { now, validateScript } from "@twiggy/contracts/fixtures";
import { r6Scenarios } from "./r6Scenarios";

describe("R6 development playback scenarios", () => {
  it("validates all scripted R6 data against the frozen transport contracts", () => {
    for (const [scenarioId, script] of Object.entries(r6Scenarios)) {
      expect(() => validateScript(script, now), scenarioId).not.toThrow();
    }
  });
});
