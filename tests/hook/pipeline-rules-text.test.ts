import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rulesVersion } from "../../src/main/pipeline-rules";

const raw = readFileSync("src/hook/pipeline-rules.md", "utf8").replace(
  /\r\n/g,
  "\n",
);
const rules = raw.replace(/\s+/g, " ");

describe("pipeline rules file text", () => {
  it("names the peer tool in its opening lines", () => {
    expect(rules.slice(0, 400)).toContain("mcp__peer__peer_open");
  });

  it("states the batch split format", () => {
    expect(rules).toContain("Split into N specs.");
    expect(rules).toContain("Spec K:");
  });

  it("ends every plan with a split that other tabs build", () => {
    const count = (text: string) => rules.split(text).length - 1;
    expect(count("Split into N specs. (also when N is 1)")).toBe(2);
    expect(
      count("The specs are built in other tabs, so your plan ends here."),
    ).toBe(2);
    expect(rules).toContain(
      "`To-do tasks:` starts with the batch step 1, also with one line",
    );
    expect(rules).not.toContain("Go on with spec 1 only");
    expect(rules).not.toContain("steps 3 to 5 run for each spec in order");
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
      "Delete this plan's own build folder in .superpowers/sdd too",
      "also delete the .gitignore there if git ignores it",
    ]) {
      expect(rules).toContain(text);
    }
  });

  it("plans the start order for Open tasks: and skips batch step 1 for To-do group:", () => {
    for (const text of [
      "Open tasks:",
      "To-do group:",
      "jarvis_todo_chart",
      'header "Start order"',
      'options "Start" and "Not now"',
      "mark neither option recommended",
      "After: <labels>",
      "Order not started.",
    ]) {
      expect(rules).toContain(text);
    }
  });

  it("names the reviewed file in every gate and findings question", () => {
    expect(rules).toContain("The question names the spec's path.");
    expect(rules).toContain(
      "The question names the plan's path and lists each task with its peer line.",
    );
    expect(rules).toContain(
      "Every question names the path of the reviewed spec or plan.",
    );
  });

  it("runs the final whole-branch review on opus, in the build step", () => {
    const at = rules.indexOf(
      "Dispatch the final whole-branch review with model opus, even though the skill asks for the most capable available model.",
    );
    expect(at).toBeGreaterThan(
      rules.indexOf("superpowers:subagent-driven-development"),
    );
    expect(at).toBeLessThan(rules.indexOf("Build on a branch feature/<label>"));
  });

  it("gives a new project its rules file between spec approval and the plan", () => {
    const step = rules.slice(
      rules.indexOf('header "Spec"'),
      rules.indexOf("superpowers:writing-plans"),
    );
    for (const text of [
      "only in the main tab, when the repo has a develop branch but no code yet",
      "neither CLAUDE.md nor AGENTS.md holds anything besides the GitNexus section",
      "Run init-project with the approved spec as the Tech Spec",
      "name the spec's path, relative to the repo, in the Tech Spec section, saying it is in the main folder",
      "in place of docs/tech-spec.md",
      "Create CLAUDE.md or merge into it without asking",
      "keep any GitNexus section unchanged",
      "Skip the skill's GitNexus, first commit and develop steps",
      "Commit only the files it wrote or changed, on develop, with git add -f for CLAUDE.md and AGENTS.md",
      "If the skill is missing, say so in one line and go on.",
    ])
      expect(step).toContain(text);
  });

  it("asks before Claude takes over at a usage limit", () => {
    for (const text of [
      'header "Usage limit"',
      '"Continue with Claude"',
      '"Stop here"',
      "ask one question that names both",
      "never on a usage limit",
    ])
      expect(rules).toContain(text);
  });

  // A reminder, not a guarantee: when this hash changes, raise the version line
  // in src/hook/pipeline-rules.md too, or installed copies keep the old rules.
  it("pins the rules version to the rules text", () => {
    const hash = createHash("sha256").update(raw).digest("hex");
    expect({ version: rulesVersion(raw), hash }).toEqual({
      version: 13,
      hash: "e8338ff62fded2db4a1fe496447f6297a18f1e45871a1ff4541442aafadf394c",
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

  it("the Merge question covers the main tab too", () => {
    expect(rules).toContain(
      'commit, run git rebase develop and run the full tests. Ask when the rebase conflicts beyond what you can resolve with confidence or tests fail after the rebase: AskUserQuestion, header "Merge"',
    );
    expect(rules).not.toContain("In a worktree session, ask when");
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

describe("reviewer prompt", () => {
  it.each([
    "Reviewer prompt",
    "absolute path",
    "own checkout",
    "Skip style nits",
    "relevant existing tests",
    "AGENTS.md",
    "No findings.",
    "none (missing from <file>)",
    "repeat Evidence: for each item",
    "the session renumbers",
    "higher severity",
    "the peer's Severity is a proposal",
    "the session sets its severity",
    "Now from Problem",
    "N from the first line of Line",
    'Finding <n>: Fix | Optional | Skip - <reason>. Evidence: "<quoted line>" (<file>:<line>), or: none (missing from <file>)',
  ])("pins %s", (text) => expect(rules).toContain(text));

  it("lists the seven finding fields in order, one per line, in the block", () => {
    const block = raw.slice(
      raw.indexOf("Review <path>."),
      raw.indexOf("No findings.", raw.indexOf("Review <path>.")),
    );
    const fields = [
      "Finding <n>",
      "Line:",
      "Severity:",
      "Evidence:",
      "Problem:",
      "Fix:",
      "If skipped:",
    ];
    const starts = fields.map((f) => block.search(new RegExp(`^${f}`, "m")));
    expect(starts.every((s) => s >= 0)).toBe(true);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(block).toMatch(
      /^Severity: Breaks the build or loses data \| Makes the result wrong \| Nice to have$/m,
    );
    expect(block).toMatch(/^Evidence: "<quoted line>" \(<file>:<line>\)/m);
  });

  it("step 1 sends the reviewer prompt", () => {
    const step1 = rules.slice(
      rules.indexOf("1. Open three review peers"),
      rules.indexOf("2. Check"),
    );
    expect(step1).toContain("Reviewer prompt");
    expect(step1).toContain("absolute path");
  });
});
