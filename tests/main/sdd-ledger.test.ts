import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { countBuild, ledgerPlan } from "../../src/main/sdd-ledger";

const fixtureDir = path.join(__dirname, "..", "fixtures", "sdd");
const fixtureLog = readFileSync(
  path.join(fixtureDir, "codex-adapters-progress.md"),
  "utf8",
);
const fixturePlan = readFileSync(
  path.join(fixtureDir, "codex-adapters-plan.md"),
  "utf8",
);

describe("ledgerPlan", () => {
  it("extracts the plan path from the fixture ledger", () => {
    expect(ledgerPlan(fixtureLog)).toBe(
      "docs/superpowers/plans/2026-11-15-agent-adapters-codex.md",
    );
  });

  it("returns undefined when line 1 has no plan path", () => {
    expect(ledgerPlan("# SDD ledger\nplan: docs/plan.md\n")).toBeUndefined();
    expect(ledgerPlan("# SDD ledger — plan: not-markdown")).toBeUndefined();
    expect(ledgerPlan("")).toBeUndefined();
  });
});

describe("countBuild", () => {
  it("counts completed tasks on the codex adapters fixtures", () => {
    // Tasks 1-10 in plan (total 10). Tasks 1-6, 8, 9 have complete notes,
    // Task 7 is split into 7a and 7b (both complete), and Task 10 is pending.
    expect(countBuild(fixtureLog, fixturePlan)).toEqual({ done: 9, total: 10 });
  });

  it("does not treat 'completed' as complete", () => {
    const plan = "### Task 1: First\n";
    const log = "## Log\n- Task 1: completed\n";
    expect(countBuild(log, plan)).toEqual({ done: 0, total: 1 });
  });

  it("ignores preamble lines above a ## Log heading", () => {
    const plan = "### Task 1: First\n### Task 2: Second\n";
    const log = [
      "Task 2: complete",
      "- Task 1: complete",
      "## Log",
      "- Task 1: complete",
    ].join("\n");
    expect(countBuild(log, plan)).toEqual({ done: 1, total: 2 });
  });

  it("counts duplicate plan task headings once", () => {
    const plan = [
      "## Task 1: First",
      "### Task 1: First repeated",
      "#### Task 2: Second",
    ].join("\n");
    const log = "Task 1: complete\nTask 2: in progress\n";
    expect(countBuild(log, plan)).toEqual({ done: 1, total: 2 });
  });

  it("parses hyphenated task ids such as Task 7-1:", () => {
    const plan = "### Task 7-1: Subtask\n### Task 7-2: Next\n";
    const log = "## Progress\n- Task 7-1: complete (ok)\nTask 7-2: waiting\n";
    expect(countBuild(log, plan)).toEqual({ done: 1, total: 2 });
  });

  it("returns undefined for a plan with no task headings", () => {
    const plan = "# Plan\n\n## Overview\nNo tasks yet.\n";
    const log = "## Log\n- Task 1: complete\n";
    expect(countBuild(log, plan)).toBeUndefined();
  });

  it("requires all split sub-tasks to be complete and ignores splits when own note exists", () => {
    const plan = "### Task 7: Big\n### Task 8: Another\n";
    const partialSplit = [
      "## Log",
      "- Task 7a: complete",
      "- Task 7b: in progress",
      "- Task 8: in progress",
      "- Task 8a: complete",
    ].join("\n");
    expect(countBuild(partialSplit, plan)).toEqual({ done: 0, total: 2 });
  });

  it("uses the latest note per task, ignores indented lines and unknown ids", () => {
    const plan = "### Task 1: First\n### Task 2: Second\n";
    const log = [
      "## Log",
      "- Task 1: complete",
      "- Task 1: needs fixes",
      "  - Task 2: complete",
      "- Task 99: complete",
    ].join("\n");
    expect(countBuild(log, plan)).toEqual({ done: 0, total: 2 });
  });
});
