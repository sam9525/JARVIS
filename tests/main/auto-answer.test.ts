import { describe, expect, it } from "vitest";
import { autoAnswerOutput } from "../../src/main/auto-answer";
import type { RawHookEvent } from "../../src/main/event-mapper";
import { buildWorkspaces } from "../../src/main/workspaces";

const vaultWorkspaces = buildWorkspaces("D:\\vault", []);
const workspaces = [
  ...vaultWorkspaces,
  { ...vaultWorkspaces[0], id: "self", rootPath: "D:\\self", isSelf: true },
];

const NOW = 1_000_000;

const opts = (...labels: string[]) =>
  labels.map((label) => ({ label, description: "" }));

const q = (
  header: string,
  labels: string[],
  extra: Record<string, unknown> = {},
) => ({
  question: `${header}?`,
  header,
  multiSelect: false,
  options: opts(...labels),
  ...extra,
});

const ask = (
  questions: unknown,
  over: Partial<RawHookEvent> = {},
): RawHookEvent => ({
  hook_event_name: "PreToolUse",
  tool_name: "AskUserQuestion",
  jarvis_session: "k",
  jarvis_sent_at: NOW,
  cwd: "D:\\vault",
  tool_input: { questions } as Record<string, unknown>,
  ...over,
});

const answersOf = (raw: RawHookEvent) =>
  autoAnswerOutput(raw, workspaces, NOW)?.hookSpecificOutput.updatedInput
    .answers;

describe("autoAnswerOutput", () => {
  it.each([
    "Spec",
    "Plan",
    " spec ",
    "PLAN",
    "Spec gate",
    "Plan gate",
    "Release note",
    "release note gate",
  ])("answers a %j gate with Approve", (header) => {
    const raw = ask([q(header, ["Approve", "Review in browser"])]);
    expect(answersOf(raw)).toEqual({ [`${header}?`]: "Approve" });
  });

  it.each(["B (Recommended)", "B (recommended)"])(
    "picks the option marked Recommended: %s",
    (marked) => {
      const raw = ask([q("Pick", ["A", marked, "C"])]);
      expect(answersOf(raw)).toEqual({ "Pick?": marked });
    },
  );

  it("leaves a question with no marker", () => {
    expect(
      autoAnswerOutput(ask([q("Pick", ["A", "B"])]), workspaces, NOW),
    ).toBeNull();
  });

  it("leaves a question with two markers", () => {
    const raw = ask([q("Pick", ["A (Recommended)", "B (recommended)"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("leaves a multiSelect question", () => {
    const raw = ask([
      q("Pick", ["A (Recommended)", "B"], { multiSelect: true }),
    ]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("picks all Recommended findings on a multiSelect Review findings question", () => {
    const raw = ask([
      q(
        "Review findings",
        ["Gap in X (Recommended)", "Fix none", "Risk Y (Recommended)"],
        { multiSelect: true },
      ),
    ]);
    expect(answersOf(raw)).toEqual({
      "Review findings?": "Gap in X (Recommended), Risk Y (Recommended)",
    });
  });

  it("falls back to Fix none when no Review findings option is Recommended", () => {
    const raw = ask([
      q("Review findings", ["Gap in X", "Fix none"], {
        multiSelect: true,
      }),
    ]);
    expect(answersOf(raw)).toEqual({
      "Review findings?": "Fix none",
    });
  });

  it("picks Recommended on one review question and Fix none on another", () => {
    const raw = ask([
      q("Review findings", ["Gap in X (Recommended)", "Fix none"], {
        multiSelect: true,
        question: "Must fix (1 of 2)",
      }),
      q("Review findings", ["Risk Y", "Fix none"], {
        multiSelect: true,
        question: "Must fix (2 of 2)",
      }),
    ]);
    expect(answersOf(raw)).toEqual({
      "Must fix (1 of 2)": "Gap in X (Recommended)",
      "Must fix (2 of 2)": "Fix none",
    });
  });

  it("leaves a single-select Review findings question to the user", () => {
    const raw = ask([
      q("Review findings", ["Gap in X (Recommended)"], { multiSelect: false }),
    ]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("leaves the call to the user when one review question lacks Fix none", () => {
    const raw = ask([
      q("Review findings", ["Gap in X", "Fix none"], { multiSelect: true }),
      q("Review findings", ["Risk Y"], { multiSelect: true }),
    ]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("leaves a Review findings question with no Fix none option", () => {
    const raw = ask([
      q("Review findings", ["Gap in X", "Risk Y"], { multiSelect: true }),
    ]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("never answers a Peers question", () => {
    const raw = ask([q("Peers", ["Open both", "Not now"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("never answers a Peers question even with a recommended option", () => {
    const raw = ask([q("Peers", ["Open both (recommended)", "Not now"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it.each([
    ["Checked, merge", "Merge, check later"],
    ["Checked, merge (Recommended)", "Merge, check later"],
    ["Checked, merge", "Merge, check later (Recommended)"],
  ])("merges and leaves the checks for later: %s / %s", (checked, later) => {
    const raw = ask([q("Manual check", [checked, later])]);
    expect(answersOf(raw)).toEqual({ "Manual check?": later });
  });

  it("leaves a Manual check question it cannot answer safely", () => {
    const noOption = ask([q("Manual check", ["Checked, merge", "Stop"])]);
    const multi = ask([
      q("Manual check", ["Checked, merge", "Merge, check later"], {
        multiSelect: true,
      }),
    ]);
    const mixed = ask([
      q("Manual check", ["Checked, merge", "Merge, check later"]),
      q("Pick", ["A", "B"]),
    ]);
    for (const raw of [noOption, multi, mixed])
      expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it.each([
    ["Merge", ["Stop here", "Fix and retry (Recommended)"]],
    ["Handoff", ["Retry (Recommended)", "Stop here"]],
  ])("never answers the %s question", (header, labels) => {
    const raw = ask([q(header, labels)]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("never answers the Start order question", () => {
    const raw = ask([q("Start order", ["Start (Recommended)", "Not now"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("never answers a Trust question even with a recommended option", () => {
    const raw = ask([q("Trust", ["Trust (Recommended)", "Don't trust"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("never answers a Usage limit question even with a recommended option", () => {
    const raw = ask([
      q("Usage limit", ["Continue with Claude (Recommended)", "Stop here"]),
    ]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("does not approve outside a gate", () => {
    expect(
      autoAnswerOutput(
        ask([q("Deploy", ["Approve", "Stop"])]),
        workspaces,
        NOW,
      ),
    ).toBeNull();
  });

  it("a Spec gate with no Approve option waits", () => {
    expect(
      autoAnswerOutput(ask([q("Spec", ["Review", "Stop"])]), workspaces, NOW),
    ).toBeNull();
  });

  it("one unanswerable question makes the prompt wait", () => {
    const raw = ask([q("Spec", ["Approve"]), q("Pick", ["A", "B"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("repeats the questions and adds answers", () => {
    const questions = [
      q("Spec", ["Approve"]),
      q("Pick", ["A (Recommended)", "B"]),
    ];
    const out = autoAnswerOutput(ask(questions), workspaces, NOW);
    expect(out?.hookSpecificOutput.hookEventName).toBe("PreToolUse");
    expect(out?.hookSpecificOutput.permissionDecision).toBe("allow");
    const updated = out?.hookSpecificOutput.updatedInput;
    expect(updated?.questions).toBe(questions);
    expect(updated?.answers).toEqual({
      "Spec?": "Approve",
      "Pick?": "A (Recommended)",
    });
  });

  it("keeps the other fields of tool_input", () => {
    const raw = ask([q("Spec", ["Approve"])]);
    raw.tool_input = { ...raw.tool_input, metadata: { source: "x" } };
    const updated = autoAnswerOutput(raw, workspaces, NOW)?.hookSpecificOutput
      .updatedInput;
    expect(updated?.metadata).toEqual({ source: "x" });
    expect(updated?.answers).toEqual({ "Spec?": "Approve" });
  });

  it("answers an event exactly 1000 ms old", () => {
    const raw = ask([q("Spec", ["Approve"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW + 1000)).not.toBeNull();
  });

  it("leaves an event 1001 ms old for the picker", () => {
    const raw = ask([q("Spec", ["Approve"])]);
    expect(autoAnswerOutput(raw, workspaces, NOW + 1001)).toBeNull();
  });

  it("leaves an event with no send stamp", () => {
    const raw = ask([q("Spec", ["Approve"])], { jarvis_sent_at: undefined });
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("ignores other events", () => {
    const questions = [q("Spec", ["Approve"])];
    expect(
      autoAnswerOutput(
        ask(questions, { jarvis_session: undefined }),
        workspaces,
        NOW,
      ),
    ).toBeNull();
    expect(
      autoAnswerOutput(ask(questions, { tool_name: "Read" }), workspaces, NOW),
    ).toBeNull();
    expect(
      autoAnswerOutput(
        ask(questions, { hook_event_name: "PostToolUse" }),
        workspaces,
        NOW,
      ),
    ).toBeNull();
  });

  it("leaves the main agent's question to the user", () => {
    const raw = ask([q("Spec", ["Approve"])], { cwd: "D:\\self" });
    expect(autoAnswerOutput(raw, workspaces, NOW)).toBeNull();
  });

  it("answers nothing outside a known workspace", () => {
    const questions = [q("Spec", ["Approve"])];
    const noCwd = ask(questions, { cwd: undefined });
    const elsewhere = ask(questions, { cwd: "D:\\elsewhere" });
    expect(autoAnswerOutput(noCwd, workspaces, NOW)).toBeNull();
    expect(autoAnswerOutput(elsewhere, workspaces, NOW)).toBeNull();
  });

  it("bad shapes give null", () => {
    expect(
      autoAnswerOutput({ ...ask([]), tool_input: {} }, workspaces, NOW),
    ).toBeNull();
    expect(autoAnswerOutput(ask("nope"), workspaces, NOW)).toBeNull();
    expect(autoAnswerOutput(ask([]), workspaces, NOW)).toBeNull();
    expect(autoAnswerOutput(ask([null]), workspaces, NOW)).toBeNull();
  });
});
