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
    expect(countBuild(fixtureLog, fixturePlan)).toEqual({
      done: 9,
      total: 10,
      task: { text: "Task 10: Manual run in the app", guess: true },
    });
  });

  it("does not treat 'completed' as complete", () => {
    const plan = "### Task 1: First\n";
    const log = "## Log\n- Task 1: completed\n";
    expect(countBuild(log, plan)).toEqual({
      done: 0,
      total: 1,
      task: { text: "Task 1: First", guess: false },
    });
  });

  it("ignores preamble lines above a ## Log heading", () => {
    const plan = "### Task 1: First\n### Task 2: Second\n";
    const log = [
      "Task 2: complete",
      "- Task 1: complete",
      "## Log",
      "- Task 1: complete",
    ].join("\n");
    expect(countBuild(log, plan)).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Second", guess: true },
    });
  });

  it("counts duplicate plan task headings once", () => {
    const plan = [
      "## Task 1: First",
      "### Task 1: First repeated",
      "#### Task 2: Second",
    ].join("\n");
    const log = "Task 1: complete\nTask 2: in progress\n";
    expect(countBuild(log, plan)).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Second", guess: false },
    });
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
    expect(countBuild(partialSplit, plan)).toEqual({
      done: 0,
      total: 2,
      task: { text: "Task 8: Another", guess: false },
    });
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
    expect(countBuild(log, plan)).toEqual({
      done: 0,
      total: 2,
      task: { text: "Task 2: Second", guess: true },
    });
  });

  it("names the in-progress task from the newest log line", () => {
    const plan = "### Task 1: A\n### Task 2: B\n";
    const log = "## Log\nTask 1: complete\nTask 2: implementer DONE\n";
    expect(countBuild(log, plan)).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: B", guess: false },
    });
  });

  it("guesses the first task with no log line when the newest one is complete", () => {
    const plan = "### Task 1: A\n### Task 2: B\n### Task 3: C\n";
    const log = "## Log\nTask 1: complete\n";
    expect(countBuild(log, plan)).toEqual({
      done: 1,
      total: 3,
      task: { text: "Task 2: B", guess: true },
    });
  });

  it("does not make a waiting task current", () => {
    const plan = "### Task 1: A\n### Task 2: B\n### Task 3: C\n";
    const expected = {
      done: 0,
      total: 3,
      task: { text: "Task 2: B", guess: true },
    };
    expect(
      countBuild("## Log\nTask 1: dispatch DENIED, waits for Sam\n", plan),
    ).toEqual(expected);
    expect(countBuild("## Log\nTask 1: blocked on upstream\n", plan)).toEqual(
      expected,
    );
    expect(countBuild("## Log\nTask 1: waiting for review\n", plan)).toEqual(
      expected,
    );
  });

  it("names no task when every task is done", () => {
    const plan = "### Task 1: A\n### Task 2: B\n";
    const log = "## Log\nTask 1: complete\nTask 2: complete\n";
    expect(countBuild(log, plan)).toEqual({ done: 2, total: 2 });
  });

  it("names no task when the rest all have log lines", () => {
    const plan = "### Task 1: A\n### Task 2: B\n";
    const log = "## Log\nTask 2: blocked\nTask 1: complete\n";
    expect(countBuild(log, plan)).toEqual({ done: 1, total: 2 });
  });

  it("uses the parent heading for a part", () => {
    const plan = "### Task 7: Wire it\n";
    const log = "## Log\nTask 7a: implementer DONE\n";
    expect(countBuild(log, plan)).toEqual({
      done: 0,
      total: 1,
      task: { text: "Task 7: Wire it", guess: false },
    });
  });

  it("prefers the exact id, then the longest parent", () => {
    const plan = "### Task 7: P\n### Task 7a: Q\n";
    expect(countBuild("## Log\nTask 7a: implementer DONE\n", plan)).toEqual({
      done: 0,
      total: 2,
      task: { text: "Task 7a: Q", guess: false },
    });
    expect(countBuild("## Log\nTask 7ab: implementer DONE\n", plan)).toEqual({
      done: 0,
      total: 2,
      task: { text: "Task 7a: Q", guess: false },
    });
  });

  it("skips a parent with a logged part when guessing", () => {
    const plan = "### Task 1: A\n### Task 2: B\n";
    const log = "## Log\nTask 1a: complete\n";
    expect(countBuild(log, plan)).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: B", guess: true },
    });
  });

  it("strips backticks and fills an empty title", () => {
    const plan = "### Task 3: `shell-reads.ts`\n### Task 4:\n";
    expect(countBuild("", plan)).toEqual({
      done: 0,
      total: 2,
      task: { text: "Task 3: shell-reads.ts", guess: true },
    });
    expect(countBuild("## Log\nTask 3: complete\n", plan)).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 4", guess: true },
    });
  });

  it("keeps the first heading per task id", () => {
    const plan = [
      "### Task 1: Real",
      "```md",
      "### Task 1: Example",
      "```",
    ].join("\n");
    expect(countBuild("", plan)).toEqual({
      done: 0,
      total: 1,
      task: { text: "Task 1: Real", guess: true },
    });
  });

  it("follows the fixture", () => {
    const fixtureLines = fixtureLog.split(/\r?\n/);
    const cut = (n: number) => fixtureLines.slice(0, n).join("\n");

    expect(countBuild(cut(35), fixturePlan)?.task).toEqual({
      text: "Task 2: The registry, with Claude behind it",
      guess: true,
    });
    expect(countBuild(cut(40), fixturePlan)?.task).toEqual({
      text: "Task 6: codex-locate.ts",
      guess: false,
    });
    expect(countBuild(cut(49), fixturePlan)?.task).toEqual({
      text: "Task 3: shell-reads.ts",
      guess: false,
    });
    expect(countBuild(cut(59), fixturePlan)?.task).toEqual({
      text: "Task 7: Wire the listener, the forwarder and the launch path",
      guess: false,
    });
    expect(countBuild(cut(97), fixturePlan)?.task).toEqual({
      text: "Task 7: Wire the listener, the forwarder and the launch path",
      guess: false,
    });
    expect(countBuild(fixtureLog, fixturePlan)).toEqual({
      done: 9,
      total: 10,
      task: { text: "Task 10: Manual run in the app", guess: true },
    });
  });
});
