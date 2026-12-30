import { describe, expect, it } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { isReviewGate } from "../../src/renderer/review/is-review-gate";

const gate = (over: Partial<AskPrompt> = {}): AskPrompt => ({
  workspaceId: "repo",
  sessionKey: "repo#1",
  sessionId: "s1",
  ts: 1,
  questions: [
    {
      question: "- Open the panel",
      header: "Manual check",
      multiSelect: false,
      options: [
        { label: "Checked, merge", description: "" },
        { label: "Merge, check later", description: "" },
      ],
    },
  ],
  ...over,
});

describe("isReviewGate", () => {
  it("recognises a live manual check gate", () => {
    expect(isReviewGate(gate())).toBe(true);
  });

  it("recognises a restored tool manual check gate", () => {
    expect(isReviewGate(gate({ source: "text", restored: "tool" }))).toBe(true);
  });

  it("rejects text, restored text, and confirm prompts", () => {
    expect(isReviewGate(gate({ source: "text" }))).toBe(false);
    expect(isReviewGate(gate({ source: "text", restored: "text" }))).toBe(
      false,
    );
    expect(isReviewGate(gate({ source: "confirm" }))).toBe(false);
  });

  it("rejects prompts without exactly one question", () => {
    const q = gate().questions[0];
    expect(isReviewGate(gate({ questions: [q, q] }))).toBe(false);
    expect(isReviewGate(gate({ questions: [] }))).toBe(false);
  });

  it("rejects multi-select questions and other headers", () => {
    const q = gate().questions[0];
    expect(
      isReviewGate(gate({ questions: [{ ...q, multiSelect: true }] })),
    ).toBe(false);
    expect(isReviewGate(gate({ questions: [{ ...q, header: "Merge" }] }))).toBe(
      false,
    );
  });

  it("rejects reordered or extra options", () => {
    const q = gate().questions[0];
    expect(
      isReviewGate(
        gate({ questions: [{ ...q, options: [...q.options].reverse() }] }),
      ),
    ).toBe(false);
    expect(
      isReviewGate(
        gate({
          questions: [
            {
              ...q,
              options: [...q.options, { label: "Skip", description: "" }],
            },
          ],
        }),
      ),
    ).toBe(false);
  });
});
