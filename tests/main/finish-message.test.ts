import { describe, expect, it } from "vitest";
import { finishMessage } from "../../src/main/finish-message";

describe("finishMessage", () => {
  it("tells the opener to ask", () => {
    expect(
      finishMessage("codex", "Usage limit reached", "usage_limit: 4:32 PM"),
    ).toBe(
      'Codex reached its usage limit (resets 4:32 PM). Its work is not finished. Ask the user with AskUserQuestion: header "Usage limit", question "Codex reached its usage limit (resets 4:32 PM). Should Claude continue?", options "Continue with Claude" and "Stop here", neither marked recommended. Do not give this work to Claude before the answer.',
    );
  });

  it("leaves the bracket out without a reset", () => {
    const text = finishMessage(
      "antigravity",
      "Usage limit reached",
      "usage_limit",
    );
    expect(text).toMatch(/^Antigravity reached its usage limit\. Its work/);
    expect(text).toContain(
      'question "Antigravity reached its usage limit. Should Claude continue?"',
    );
    expect(text).not.toContain("(");
  });

  it("keeps any other message", () => {
    expect(finishMessage("codex", "the message", "boom")).toBe("the message");
    expect(finishMessage("codex", "the message", undefined)).toBe(
      "the message",
    );
  });
});
