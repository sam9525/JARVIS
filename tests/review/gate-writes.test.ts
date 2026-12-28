import { describe, expect, it } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { gateWrites } from "../../src/renderer/review/gate-writes";
import { answerKeys } from "../../src/renderer/ui/AskPanel";
import { restoredReply } from "../../src/renderer/ui/restored-reply";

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

describe("gateWrites", () => {
  it("writes option picker keys and Enter for a live gate", () => {
    expect(gateWrites(gate(), { option: 0 })).toEqual([answerKeys(0, 3), "\r"]);
    expect(gateWrites(gate(), { option: 1 })).toEqual([answerKeys(1, 3), "\r"]);
  });

  it("writes the typed row keys, single-line note, and Enter for a live gate", () => {
    expect(gateWrites(gate(), { note: " a\r\nb " })).toEqual([
      answerKeys(2, 3),
      "a b",
      "\r",
    ]);
  });

  it("formats a restored tool gate answer with restoredReply", () => {
    const restored = gate({ source: "text", restored: "tool" });
    expect(gateWrites(restored, { option: 1 })).toEqual([
      restoredReply(restored.questions, ["Merge, check later"]),
    ]);
    expect(gateWrites(restored, { note: "a\nb" })).toEqual([
      restoredReply(restored.questions, ["a b"]),
    ]);
  });
});
