import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { createAskReply } from "../../src/main/ask-reply";
import {
  SUBMIT_CONFIRM_MS,
  SUBMIT_RETRIES,
} from "../../src/main/submit-confirm";

const makePrompt = (ts: number): AskPrompt => ({
  workspaceId: "ws-1",
  sessionKey: "ws-1:s-1",
  sessionId: "s-1",
  questions: [
    {
      question: "Which path?",
      header: "Path",
      multiSelect: false,
      options: [{ label: "A", description: "Option A" }],
    },
  ],
  source: "text",
  restored: "tool",
  ts,
});

describe("createAskReply", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (overrides?: {
    ask?: AskPrompt | undefined;
    blocked?: boolean;
    typeOk?: boolean;
    canPress?: boolean;
    pressOk?: boolean;
  }) => {
    const state = {
      ask: "ask" in (overrides ?? {}) ? overrides?.ask : makePrompt(100),
      blocked: overrides?.blocked ?? false,
      typeOk: overrides?.typeOk ?? true,
      canPress: overrides?.canPress ?? true,
      pressOk: overrides?.pressOk ?? true,
    };
    const order: string[] = [];
    const resolvers: Array<(submitted: boolean) => void> = [];

    const expectSubmit = vi.fn(() => {
      order.push("expectSubmit");
      return new Promise<boolean>((resolve) => {
        resolvers.push(resolve);
      });
    });
    const type = vi.fn<(_key: string, _text: string) => boolean>(() => {
      order.push("type");
      return state.typeOk;
    });
    const pressEnter = vi.fn(() => state.pressOk);

    const reply = createAskReply({
      restoredAsk: () => state.ask,
      isBlocked: () => state.blocked,
      expectSubmit,
      type,
      canPressEnter: () => state.canPress,
      pressEnter,
    });

    return { state, order, resolvers, expectSubmit, type, pressEnter, reply };
  };

  it("registers expectSubmit before typing and resolves sent on submit", async () => {
    const { order, resolvers, type, reply } = setup();
    const pending = reply("ws-1:s-1", "Path -> A");

    expect(order).toEqual(["expectSubmit", "type"]);
    expect(type).toHaveBeenCalledTimes(1);
    expect(type).toHaveBeenCalledWith("ws-1:s-1", "Path -> A");

    resolvers[0](true);
    await expect(pending).resolves.toBe("sent");
  });

  it("returns no-terminal without typing when there is no restored question", async () => {
    const { expectSubmit, type, reply } = setup({ ask: undefined });
    await expect(reply("ws-1:s-1", "answer")).resolves.toBe("no-terminal");
    expect(expectSubmit).not.toHaveBeenCalled();
    expect(type).not.toHaveBeenCalled();
  });

  it("returns draft without typing when blocked", async () => {
    const { expectSubmit, type, reply } = setup({ blocked: true });
    await expect(reply("ws-1:s-1", "answer")).resolves.toBe("draft");
    expect(expectSubmit).not.toHaveBeenCalled();
    expect(type).not.toHaveBeenCalled();
  });

  it("returns no-terminal when typing fails, and retries once the terminal is back", async () => {
    const { state, resolvers, type, pressEnter, reply } = setup({
      typeOk: false,
    });
    await expect(reply("ws-1:s-1", "answer")).resolves.toBe("no-terminal");
    expect(type).toHaveBeenCalledTimes(1);
    expect(pressEnter).not.toHaveBeenCalled();

    state.typeOk = true;
    const second = reply("ws-1:s-1", "answer");
    expect(type).toHaveBeenCalledTimes(2);
    resolvers[1](true);
    await expect(second).resolves.toBe("sent");
  });

  it("presses Enter SUBMIT_RETRIES times and resolves unsent when no submit arrives", async () => {
    const { pressEnter, reply } = setup({ canPress: true });
    const pending = reply("ws-1:s-1", "answer");

    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1));

    await expect(pending).resolves.toBe("unsent");
    expect(pressEnter).toHaveBeenCalledTimes(SUBMIT_RETRIES);
  });

  it("never presses Enter when canPressEnter is false, then resolves unsent", async () => {
    const { pressEnter, reply } = setup({ canPress: false });
    const pending = reply("ws-1:s-1", "answer");

    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1));

    await expect(pending).resolves.toBe("unsent");
    expect(pressEnter).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent calls for the same question and resolves both sent", async () => {
    const { resolvers, type, reply } = setup();
    const first = reply("ws-1:s-1", "answer");
    const second = reply("ws-1:s-1", "answer");

    expect(type).toHaveBeenCalledTimes(1);

    resolvers[0](true);
    await expect(Promise.all([first, second])).resolves.toEqual([
      "sent",
      "sent",
    ]);
  });

  it("keeps returning unsent for the same ts, then types when a question with a new ts arrives", async () => {
    const { state, resolvers, type, reply } = setup();
    const first = reply("ws-1:s-1", "first");
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1));
    await expect(first).resolves.toBe("unsent");
    expect(type).toHaveBeenCalledTimes(1);

    await expect(reply("ws-1:s-1", "first")).resolves.toBe("unsent");
    expect(type).toHaveBeenCalledTimes(1);

    state.ask = makePrompt(200);
    const next = reply("ws-1:s-1", "second");
    expect(type).toHaveBeenCalledTimes(2);
    expect(type).toHaveBeenLastCalledWith("ws-1:s-1", "second");

    resolvers[1](true);
    await expect(next).resolves.toBe("sent");
  });

  it("types nothing on a repeat call after sent", async () => {
    const { resolvers, type, reply } = setup();
    const first = reply("ws-1:s-1", "answer");
    resolvers[0](true);
    await expect(first).resolves.toBe("sent");

    await expect(reply("ws-1:s-1", "answer")).resolves.toBe("sent");
    expect(type).toHaveBeenCalledTimes(1);
  });

  it("resolves unsent when the session ends before the submit", async () => {
    const { resolvers, pressEnter, reply } = setup();
    const pending = reply("ws-1:s-1", "answer");
    resolvers[0](false);
    await expect(pending).resolves.toBe("unsent");
    expect(pressEnter).not.toHaveBeenCalled();
  });

  it("resolves unsent when the retry Enter cannot be written", async () => {
    const { pressEnter, reply } = setup({ pressOk: false });
    const pending = reply("ws-1:s-1", "answer");
    await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
    await expect(pending).resolves.toBe("unsent");
    expect(pressEnter).toHaveBeenCalledTimes(1);
  });

  it("types after a draft result once the draft is gone", async () => {
    const { state, resolvers, type, reply } = setup({ blocked: true });
    await expect(reply("ws-1:s-1", "answer")).resolves.toBe("draft");
    expect(type).not.toHaveBeenCalled();

    state.blocked = false;
    const retry = reply("ws-1:s-1", "answer");
    expect(type).toHaveBeenCalledTimes(1);
    expect(type).toHaveBeenCalledWith("ws-1:s-1", "answer");

    resolvers[0](true);
    await expect(retry).resolves.toBe("sent");
  });
});
