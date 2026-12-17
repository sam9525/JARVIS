import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rulesVersion } from "../../src/main/pipeline-rules";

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

  it("groups review findings by consequence in plain words", () => {
    expect(rules).toContain("Breaks the build or loses data");
    expect(rules).toContain("Makes the result wrong");
    expect(rules).toContain("Now:");
    expect(rules).toContain("Change:");
    expect(rules).toContain("If skipped:");
    expect(rules).toContain("See spec line N");
    expect(rules).toMatch(/nice-to-have findings are not asked/i);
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

  it("tells subagents to ignore the file", () => {
    expect(rules).toContain(
      "If you were started as a subagent (by the Agent or Task tool), ignore this whole file.",
    );
  });

  it("tells build subagents not to run the pipeline", () => {
    expect(rules).toContain(
      "You are a build subagent: do not run the JARVIS pipeline.",
    );
  });

  it("hands the worktree's ignored spec and plan back to the main folder", () => {
    for (const text of [
      "docs/superpowers/specs",
      "docs/superpowers/plans",
      "git check-ignore",
      "never a path inside the worktree",
      "nothing is overwritten",
      "Only after every copy succeeds",
      "keep all the originals",
      'header "Handoff"',
      "before the Manual checks: lines",
      "deepest first",
      "non-recursive",
      "below the worktree root",
      "check it holds nothing",
    ]) {
      expect(rules).toContain(text);
    }
  });

  // A reminder, not a guarantee: when this hash changes, raise the version line
  // in src/hook/pipeline-rules.md too, or installed copies keep the old rules.
  it("pins the rules version to the rules text", () => {
    const raw = readFileSync("src/hook/pipeline-rules.md", "utf8").replace(
      /\r\n/g,
      "\n",
    );
    const hash = createHash("sha256").update(raw).digest("hex");
    expect({ version: rulesVersion(raw), hash }).toEqual({
      version: 5,
      hash: "a9593b0c46659dbcc6b98c5cf344585d78688dea775dc65009785ceb4f459c93",
    });
  });
});
