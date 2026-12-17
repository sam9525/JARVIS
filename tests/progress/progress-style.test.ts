import { describe, it, expect } from "vitest";
import {
  outlineClass,
  stateClass,
} from "../../src/renderer/progress/progress-style";

describe("outlineClass", () => {
  it("keeps an edge outline on a later step, which chips leave bare", () => {
    expect(stateClass("later", "plan-gate")).toContain("border-transparent");
    expect(outlineClass("later", "plan-gate")).toContain("border-edge");
    expect(outlineClass("later", "plan-gate")).not.toContain(
      "border-transparent",
    );
  });

  it("draws a done step with the ink-dim border", () => {
    expect(outlineClass("done", "plan")).toContain("border-ink-dim");
    expect(outlineClass("done", "plan-gate")).toContain("border-ink-dim");
  });

  it("matches stateClass for the current and unknown states", () => {
    for (const state of ["current", "unknown"] as const)
      expect(outlineClass(state, "spec-gate")).toBe(
        stateClass(state, "spec-gate"),
      );
  });
});
