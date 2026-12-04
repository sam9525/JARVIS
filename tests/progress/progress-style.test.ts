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

  it("matches stateClass for every other state", () => {
    for (const state of ["done", "current", "unknown"] as const)
      expect(outlineClass(state, "spec-gate")).toBe(
        stateClass(state, "spec-gate"),
      );
  });
});
