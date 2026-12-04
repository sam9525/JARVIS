import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GATE_OPTIONS,
  MANUAL_CHECK_GATE,
  PLAN_GATE,
  SPEC_GATE,
} from "../../src/main/pipeline-gates";
import { PIPELINE_STEPS } from "../../src/shared/types";

const WINDOW = 300;

const prompts = readFileSync("src/hook/mcp.mjs", "utf8")
  .replace(/['"`]\s*\+\s*\n\s*['"`]/g, "")
  .replace(/\n/g, " ")
  .replace(/\s+/g, " ");

function windowsFor(gate: string): string[] {
  const header = `header "${gate}"`;
  const windows: string[] = [];
  let at = prompts.indexOf(header);
  while (at !== -1) {
    windows.push(prompts.slice(at, at + WINDOW));
    at = prompts.indexOf(header, at + 1);
  }
  return windows;
}

describe("pipeline gates match the pipeline prompt in mcp.mjs", () => {
  it.each([SPEC_GATE, MANUAL_CHECK_GATE])(
    "%s: header and every option sit in one window",
    (gate) => {
      const ok = windowsFor(gate).some((w) =>
        GATE_OPTIONS[gate].every((option) => w.includes(`"${option}"`)),
      );
      expect(ok).toBe(true);
    },
  );

  it("Plan: the header is asked, and shares its options with Spec", () => {
    expect(windowsFor(PLAN_GATE).length).toBeGreaterThan(0);
    expect(GATE_OPTIONS[PLAN_GATE]).toEqual(GATE_OPTIONS[SPEC_GATE]);
  });
});

describe("PIPELINE_STEPS", () => {
  it("lists the nine steps from spec to merge", () => {
    expect(PIPELINE_STEPS).toHaveLength(9);
    expect(PIPELINE_STEPS[0]).toBe("spec");
    expect(PIPELINE_STEPS[8]).toBe("merge");
  });
});
