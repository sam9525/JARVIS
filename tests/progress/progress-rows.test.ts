import { describe, it, expect } from "vitest";
import {
  isGate,
  progressRows,
} from "../../src/renderer/progress/progress-rows";
import type { SessionTab } from "../../src/renderer/terminal/session-tabs";
import type { Pipeline } from "../../src/shared/types";

const tab = (key: string, label: string): SessionTab => ({
  key,
  label,
  kind: "idle",
  workspaceId: "w",
});

const pipeline = (
  over: Partial<Pipeline> & { sessionKey: string },
): Pipeline => ({
  workspaceId: "w",
  sessionId: "s",
  step: "spec",
  from: "spec",
  ts: 1,
  ...over,
});

describe("progressRows", () => {
  it("follows the order and labels of the tabs", () => {
    const rows = progressRows([tab("a", "main"), tab("b", "fix")], []);
    expect(rows.map((r) => [r.key, r.label])).toEqual([
      ["a", "main"],
      ["b", "fix"],
    ]);
  });

  it("makes no row for a pipeline whose key has no tab", () => {
    const rows = progressRows(
      [tab("a", "main")],
      [pipeline({ sessionKey: "z" })],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].steps).toBeNull();
  });

  it("gives a tab without a pipeline null steps", () => {
    expect(progressRows([tab("a", "main")], [])[0].steps).toBeNull();
  });

  it("marks unknown before from, done to the current step, later after", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [pipeline({ sessionKey: "a", from: "plan-gate", step: "build" })],
    );
    expect(row.steps?.map((s) => s.state)).toEqual([
      "unknown",
      "unknown",
      "unknown",
      "unknown",
      "unknown",
      "done",
      "current",
      "later",
      "later",
    ]);
    expect(row.steps?.[6].step).toBe("build");
  });

  it("copies build while the step is at or past build", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "manual-check",
          build: { done: 3, total: 7 },
        }),
      ],
    );
    expect(row.build).toEqual({ done: 3, total: 7 });
  });

  it("drops build while the step is plan", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "plan",
          build: { done: 3, total: 7 },
        }),
      ],
    );
    expect(row.build).toBeUndefined();
  });
});

describe("isGate", () => {
  it("is true for the three gates only", () => {
    expect(isGate("spec-gate")).toBe(true);
    expect(isGate("plan-gate")).toBe(true);
    expect(isGate("manual-check")).toBe(true);
    expect(isGate("build")).toBe(false);
    expect(isGate("spec-review")).toBe(false);
  });
});
