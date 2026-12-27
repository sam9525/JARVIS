import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendAutoApprovals,
  approvedGates,
  autoApprovalsPath,
  MAX_AUTO_APPROVALS,
  type AutoApproval,
} from "../../src/main/auto-approvals";

const ask = (headers: string[]) => ({
  hook_event_name: "PreToolUse",
  tool_name: "AskUserQuestion",
  tool_input: {
    questions: headers.map((header) => ({
      question: `${header}?`,
      header,
      options: [{ label: "Yes" }],
    })),
  },
});

const entry = (n: number): AutoApproval => ({
  workspace: "w",
  session: "s",
  topic: "t",
  gate: "spec",
  at: n,
});

describe("approvedGates", () => {
  it("keeps the doc gates in order", () => {
    expect(
      approvedGates(ask(["Spec", "Plan gate", "Release note", "Pick one"])),
    ).toEqual(["spec", "plan", "release"]);
  });
  it("records a Review findings question as the review gate", () => {
    expect(approvedGates(ask(["Review findings", "Plan"]))).toEqual([
      "review",
      "plan",
    ]);
  });
  it("records a Manual check question as the checks gate", () => {
    expect(approvedGates(ask([" manual check ", "Plan"]))).toEqual([
      "checks",
      "plan",
    ]);
  });
  it("is empty without a doc header", () => {
    expect(approvedGates(ask(["Pick one"]))).toEqual([]);
  });
});

describe("appendAutoApprovals", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "auto-approvals-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const read = (): AutoApproval[] =>
    JSON.parse(readFileSync(autoApprovalsPath(dir), "utf8"));

  it("caps at 200 with the newest last", () => {
    for (let i = 1; i <= MAX_AUTO_APPROVALS + 1; i++)
      appendAutoApprovals(dir, [entry(i)]);
    const list = read();
    expect(list).toHaveLength(MAX_AUTO_APPROVALS);
    expect(list[0].at).toBe(2);
    expect(list[list.length - 1].at).toBe(MAX_AUTO_APPROVALS + 1);
  });
  it("starts empty when the file is corrupt", () => {
    writeFileSync(autoApprovalsPath(dir), "{nope", "utf8");
    appendAutoApprovals(dir, [entry(1)]);
    expect(read()).toEqual([entry(1)]);
  });
});
