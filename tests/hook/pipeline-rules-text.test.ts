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
      version: 6,
      hash: "929d4d98dab8ecb2856872c5d227d22cd29364ef4f85ce532dfc5fffd2b8b176",
    });
  });
});

describe("worktree tabs stop at ready to merge", () => {
  it("ends a worktree build with the ready line last", () => {
    for (const text of [
      "git switch --detach",
      "When the build is ready to merge, end your last message with",
      "then, as the very last line, Ready to merge: feature/<label>",
    ])
      expect(rules).toContain(text);
    expect(rules).not.toContain("git -C <main folder> merge");
    expect(rules.indexOf("hands back this task's spec and plan")).toBeLessThan(
      rules.indexOf("When the build is ready to merge"),
    );
  });

  it("keeps the Merge question for rebase conflicts and failing tests only", () => {
    expect(rules).toContain('header "Merge"');
    expect(rules).not.toContain("if the main folder is not on develop, ask");
    expect(rules).not.toContain(
      "fast-forward still fails after one more rebase",
    );
  });

  it("retries from the branch, then detaches again", () => {
    const retry = rules.indexOf("Not merged: feature/<label> (develop moved)");
    const switchBack = rules.indexOf("git switch feature/<label>", retry);
    expect(switchBack).toBeGreaterThan(-1);
    expect(rules.indexOf("git switch --detach", switchBack)).toBeGreaterThan(
      switchBack,
    );
  });

  it("runs no pipeline for a merge prompt", () => {
    expect(rules).toContain(
      "A prompt that starts with Merge feature/ runs only",
    );
  });

  it("tells the main tab how to merge another tab's branch", () => {
    for (const text of [
      "git fetch . feature/<label>:develop",
      "git merge-base --is-ancestor feature/<label> develop",
      "git branch -D feature/<label>",
      "Merged: feature/<label>",
      "Not merged: feature/<label> (develop moved)",
      "Not merged: feature/<label> (main folder has edits)",
      "node .gitnexus/run.cjs analyze",
    ])
      expect(rules).toContain(text);
  });
});
