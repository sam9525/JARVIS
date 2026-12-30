import { describe, expect, it, vi } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { createEndRestoredAsk } from "../../src/main/end-restored-ask";
import { createOpenAsks } from "../../src/main/open-asks";

const KEY = "ws-1";
const ask: AskPrompt = {
  workspaceId: "ws-1",
  sessionKey: KEY,
  sessionId: "s-1",
  questions: [
    {
      question: "Which path?",
      header: "Path",
      multiSelect: false,
      options: [{ label: "A", description: "" }],
    },
  ],
  fromApp: true,
  ts: 100,
};

const setup = (saved: Record<string, AskPrompt>) => {
  const openAsks = createOpenAsks(saved, () => undefined);
  const skipQuestion = vi.fn<(key: string) => void>();
  const send = vi.fn<(p: AskPrompt) => void>();
  const end = createEndRestoredAsk({ openAsks, skipQuestion, send });
  return { openAsks, skipQuestion, send, end };
};

describe("createEndRestoredAsk", () => {
  it("ends the question, its status and its panel", () => {
    const { openAsks, skipQuestion, send, end } = setup({ [KEY]: ask });
    end(KEY);
    expect(openAsks.get(KEY)).toBeUndefined();
    expect(skipQuestion.mock.calls).toEqual([[KEY]]);
    expect(send.mock.calls).toEqual([
      [{ ...ask, source: "text", questions: [] }],
    ]);
  });

  it("leaves a live question alone", () => {
    const { openAsks, skipQuestion, send, end } = setup({});
    openAsks.asked(ask);
    end(KEY);
    expect(openAsks.get(KEY)).toEqual(ask);
    expect(skipQuestion).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});
