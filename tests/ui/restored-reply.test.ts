import { describe, expect, it } from "vitest";
import type { AskQuestion } from "../../src/main/ask-mapper";
import { restoredReply } from "../../src/renderer/ui/restored-reply";

const INTRO =
  "JARVIS restarted before you got my answers to your last question. Continue with these answers:";

const q = (header: string, question: string): AskQuestion => ({
  header,
  question,
  multiSelect: false,
  options: [],
});

describe("restoredReply", () => {
  it("formats a single question with its header and answer", () => {
    expect(restoredReply([q("Spec", "Approve it?")], ["Approve"])).toBe(
      `${INTRO}\n` + '- [Spec] "Approve it?" → Approve',
    );
  });

  it("formats two questions as two bullet lines in order", () => {
    expect(
      restoredReply(
        [q("Spec", "Approve it?"), q("Plan", "Start now?")],
        ["Approve", "Yes"],
      ),
    ).toBe(
      `${INTRO}\n` +
        '- [Spec] "Approve it?" → Approve\n' +
        '- [Plan] "Start now?" → Yes',
    );
  });

  it("omits the bracketed header when the header is empty", () => {
    expect(restoredReply([q("", "Approve it?")], ["Approve"])).toBe(
      `${INTRO}\n` + '- "Approve it?" → Approve',
    );
  });

  it("collapses whitespace in a question onto one line and keeps quotes", () => {
    expect(restoredReply([q("Spec", 'a\r\n\nb  "c"')], ["Approve"])).toBe(
      `${INTRO}\n` + '- [Spec] "a b "c"" → Approve',
    );
  });

  it("truncates a 2,000-character question to its first 200 characters plus an ellipsis", () => {
    const longQuestion = "a".repeat(200) + "b".repeat(1800);
    expect(restoredReply([q("Spec", longQuestion)], ["Approve"])).toBe(
      `${INTRO}\n` + `- [Spec] "${"a".repeat(200)}…" → Approve`,
    );

    const exact = "x".repeat(200);
    expect(restoredReply([q("Spec", exact)], ["Approve"])).toBe(
      `${INTRO}\n` + `- [Spec] "${exact}" → Approve`,
    );
  });

  it("collapses whitespace in an answer onto one line without truncating it", () => {
    expect(restoredReply([q("Spec", "Notes?")], ["x\ny"])).toBe(
      `${INTRO}\n` + '- [Spec] "Notes?" → x y',
    );

    const longAnswer = `${"z".repeat(150)}\n${"w".repeat(150)}`;
    expect(restoredReply([q("Spec", "Notes?")], [longAnswer])).toBe(
      `${INTRO}\n` +
        `- [Spec] "Notes?" → ${"z".repeat(150)} ${"w".repeat(150)}`,
    );
  });
});
