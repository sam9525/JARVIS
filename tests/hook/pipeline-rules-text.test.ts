import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rules = readFileSync("src/hook/pipeline-rules.md", "utf8").replace(
  /\s+/g,
  " ",
);

describe("pipeline rules file text", () => {
  it("names the peer tool in its opening lines", () => {
    expect(rules.slice(0, 400)).toContain("mcp__peer__peer_open");
  });

  it("states the batch split format", () => {
    expect(rules).toContain("Split into N specs.");
    expect(rules).toContain("Spec K:");
  });

  it("asks the review findings question with a plain Fix none", () => {
    expect(rules).toContain('header "Review findings"');
    expect(rules).toContain('"Fix none"');
    expect(rules).not.toContain("Fix none (Recommended)");
  });

  it("opens review peers without an Open both question", () => {
    expect(rules).toContain('no "Open both" question is needed');
  });

  it("tells implementers to run GitNexus impact and detect_changes", () => {
    expect(rules).toContain("run GitNexus impact");
    expect(rules).toContain("detect_changes");
  });

  it("describes the Antigravity build peer", () => {
    expect(rules).toContain("`peer: antigravity`");
    expect(rules).toContain("role build");
    expect(rules).toContain("timeout_seconds 1800");
  });

  it("reports manual checks as passed or pending", () => {
    expect(rules).toContain("Manual checks: passed");
    expect(rules).toContain("Manual checks: pending");
  });

  it("forbids finishing-a-development-branch", () => {
    expect(rules).toContain("Do not use finishing-a-development-branch");
  });

  it.each([
    "superpowers:brainstorming",
    "superpowers:writing-plans",
    "superpowers:subagent-driven-development",
    "interactive-html-review",
    "check by hand",
    "--ff-only",
    "git rebase develop",
  ])("pins %s", (text) => {
    expect(rules).toContain(text);
  });

  it("runs the second opinion with two differently labelled peers", () => {
    expect(rules).toContain("Fix, Optional or Skip");
    expect(rules).toContain("agent claude with label verdict-claude");
    expect(rules).toContain("agent antigravity with label verdict-agy");
  });
});
