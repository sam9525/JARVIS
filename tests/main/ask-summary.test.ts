import { describe, expect, it, vi } from "vitest";
import {
  askPromptWithSummary,
  recentAssistantText,
} from "../../src/main/ask-summary";
import { SUMMARY_RULES } from "../../src/main/question-summary";
import type { AskPrompt } from "../../src/main/ask-mapper";
import type { ScreenEntry } from "../../src/shared/screen-types";

const textEntry = (id: string, markdown: string): ScreenEntry => ({
  kind: "text",
  id,
  markdown,
});

const promptEntry = (id: string, text = "user"): ScreenEntry => ({
  kind: "prompt",
  id,
  text,
});

const toolEntry = (id: string): ScreenEntry => ({
  kind: "tool",
  id,
  name: "Read",
  input: {},
});

const makePrompt = (questions = singleQuestion): AskPrompt => ({
  workspaceId: "ws-1",
  sessionKey: "ws-1:s1",
  sessionId: "s1",
  ts: 1000,
  questions,
});

const singleQuestion: AskPrompt["questions"] = [
  {
    question: "Proceed with the plan?",
    header: "Plan",
    multiSelect: false,
    options: [
      { label: "Approve", description: "Start building" },
      { label: "Revise", description: "Edit the spec" },
    ],
  },
];

describe("recentAssistantText", () => {
  it("takes text after the last prompt", () => {
    const entries: ScreenEntry[] = [
      textEntry("1", "A"),
      promptEntry("2"),
      textEntry("3", "B"),
      toolEntry("4"),
      textEntry("5", "C"),
    ];
    expect(recentAssistantText(entries)).toBe("B\n\nC");
  });

  it("uses only the latest turn", () => {
    const entries: ScreenEntry[] = [
      promptEntry("1"),
      textEntry("2", "A"),
      promptEntry("3"),
      textEntry("4", "B"),
    ];
    expect(recentAssistantText(entries)).toBe("B");
  });

  it("with no prompt takes all text", () => {
    const entries: ScreenEntry[] = [
      textEntry("1", "First"),
      toolEntry("2"),
      textEntry("3", "Second"),
    ];
    expect(recentAssistantText(entries)).toBe("First\n\nSecond");
  });

  it("keeps only the last 20000 characters", () => {
    const entries: ScreenEntry[] = [
      textEntry("1", "H".repeat(5_000) + "T".repeat(20_000)),
    ];
    const recent = recentAssistantText(entries);
    expect(recent).toHaveLength(20_000);
    expect(recent).toBe("T".repeat(20_000));
  });
});

describe("askPromptWithSummary", () => {
  it("skips Haiku when there is no recent text", async () => {
    const p = makePrompt();
    const run = vi.fn();
    const entries: ScreenEntry[] = [textEntry("1", "old"), promptEntry("2")];
    const out = await askPromptWithSummary(p, entries, run);
    expect(run).not.toHaveBeenCalled();
    expect(out).toBe(p);
  });

  it("sets summary from Haiku", async () => {
    const p = makePrompt();
    const run = vi
      .fn()
      .mockResolvedValue(
        JSON.stringify({ result: '{"summary":"Wrote the spec."}' }),
      );
    const out = await askPromptWithSummary(
      p,
      [textEntry("1", "Drafted the spec.")],
      run,
    );
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][1]).toBe(20_000);
    expect(out.summary).toBe("Wrote the spec.");
    expect(out).toEqual({ ...p, summary: "Wrote the spec." });
  });

  it("sends every page's question and option labels", async () => {
    const p = makePrompt([
      {
        question: "Pick a storage engine?",
        header: "Storage",
        multiSelect: false,
        options: [
          { label: "SQLite", description: "Local file" },
          { label: "Postgres", description: "Server" },
        ],
      },
      {
        question: "Enable migrations?",
        header: "Migrations",
        multiSelect: false,
        options: [
          { label: "Auto", description: "Run on start" },
          { label: "Manual", description: "CLI only" },
        ],
      },
    ]);
    const run = vi
      .fn()
      .mockResolvedValue(
        JSON.stringify({ result: '{"summary":"Set up DB."}' }),
      );
    const recent = "Compared local and server database options.";
    await askPromptWithSummary(p, [textEntry("1", recent)], run);

    const stdin: string = run.mock.calls[0][0];
    expect(stdin).toContain("Question 1: Pick a storage engine?");
    expect(stdin).toContain("SQLite");
    expect(stdin).toContain("Postgres");
    expect(stdin).toContain("Question 2: Enable migrations?");
    expect(stdin).toContain("Auto");
    expect(stdin).toContain("Manual");
    for (const rule of SUMMARY_RULES) expect(stdin).toContain(rule);
    expect(stdin).toContain("Session output:");
    expect(stdin).toContain(recent);
  });

  it("returns p on reject, bad JSON, is_error or blank summary", async () => {
    const p = makePrompt();
    const entries: ScreenEntry[] = [textEntry("1", "Did some work.")];

    const rejected = await askPromptWithSummary(
      p,
      entries,
      vi.fn().mockRejectedValue(new Error("claude timed out")),
    );
    expect(rejected).toBe(p);

    const badJson = await askPromptWithSummary(
      p,
      entries,
      vi.fn().mockResolvedValue("not json"),
    );
    expect(badJson).toBe(p);

    const isError = await askPromptWithSummary(
      p,
      entries,
      vi.fn().mockResolvedValue(
        JSON.stringify({
          result: '{"summary":"Ignored."}',
          is_error: true,
        }),
      ),
    );
    expect(isError).toBe(p);

    const blank = await askPromptWithSummary(
      p,
      entries,
      vi
        .fn()
        .mockResolvedValue(JSON.stringify({ result: '{"summary":"   "}' })),
    );
    expect(blank).toBe(p);
  });
});
