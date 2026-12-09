import { describe, expect, it } from "vitest";
import { clearAsk } from "../../src/renderer/ui/clear-ask";
import type { AskPrompt } from "../../src/main/ask-mapper";

const ask = (ts: number): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "k",
  sessionId: "s1",
  ts,
  questions: [],
});

describe("clearAsk", () => {
  it("drops the ask whose ts matches", () => {
    const next = clearAsk(new Map([["k", ask(5)]]), "k", 5);
    expect(next.has("k")).toBe(false);
  });

  it("returns the same map when a newer question replaced the one closed", () => {
    const asks = new Map([["k", ask(6)]]);
    expect(clearAsk(asks, "k", 5)).toBe(asks);
  });

  it("returns the same map when no question is open", () => {
    const asks = new Map<string, AskPrompt>();
    expect(clearAsk(asks, "k", 5)).toBe(asks);
  });
});
