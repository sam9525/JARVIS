import { describe, expect, it, vi } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { asRestored, restoreAsk } from "../../src/main/restore-ask";

const makePrompt = (source?: "text"): AskPrompt => ({
  workspaceId: "ws-1",
  sessionKey: "ws-1:s-1",
  sessionId: "s-1",
  questions: [
    {
      question: "Continue?",
      header: "Next",
      multiSelect: false,
      options: [{ label: "Yes", description: "Proceed" }],
    },
  ],
  ...(source ? { source } : {}),
  ts: 123,
});

const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

describe("asRestored", () => {
  it("marks a tool question as text-sourced and restored from tool without mutating input", () => {
    const original = makePrompt();
    const restored = asRestored(original);

    expect(restored).toEqual({
      ...original,
      source: "text",
      restored: "tool",
    });
    expect(original.source).toBeUndefined();
    expect(original.restored).toBeUndefined();
  });

  it("marks a text question as restored from text without mutating input", () => {
    const original = makePrompt("text");
    const restored = asRestored(original);

    expect(restored).toEqual({
      ...original,
      source: "text",
      restored: "text",
    });
    expect(original.restored).toBeUndefined();
  });
});

describe("restoreAsk", () => {
  it("waits for ready, then shows asRestored(current())", async () => {
    const ready = deferred();
    const prompt = makePrompt();
    const current = vi.fn(() => prompt);
    const menuLikely = vi.fn(async () => false);
    const menuAnswered = vi.fn(async () => undefined);
    const show = vi.fn();

    const run = restoreAsk({
      ready: ready.promise,
      menuLikely,
      menuAnswered,
      current,
      show,
    });

    await flush();
    expect(current).not.toHaveBeenCalled();
    expect(menuLikely).not.toHaveBeenCalled();
    expect(menuAnswered).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();

    ready.resolve();
    await run;

    expect(menuAnswered).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(asRestored(prompt));
  });

  it("waits for menuAnswered before showing when menuLikely is true", async () => {
    const menu = deferred();
    const prompt = makePrompt("text");
    const menuAnswered = vi.fn(() => menu.promise);
    const show = vi.fn();

    const run = restoreAsk({
      ready: Promise.resolve(),
      menuLikely: vi.fn(async () => true),
      menuAnswered,
      current: () => prompt,
      show,
    });

    await flush();
    expect(menuAnswered).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();

    menu.resolve();
    await run;

    expect(show).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledWith(asRestored(prompt));
  });

  it("does not call menuLikely or show when current() is undefined after ready", async () => {
    const menuLikely = vi.fn(async () => true);
    const menuAnswered = vi.fn(async () => undefined);
    const show = vi.fn();

    await restoreAsk({
      ready: Promise.resolve(),
      menuLikely,
      menuAnswered,
      current: () => undefined,
      show,
    });

    expect(menuLikely).not.toHaveBeenCalled();
    expect(menuAnswered).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it("does not show when current() turns undefined while the menu is open", async () => {
    const menu = deferred();
    let prompt: AskPrompt | undefined = makePrompt();
    const show = vi.fn();

    const run = restoreAsk({
      ready: Promise.resolve(),
      menuLikely: vi.fn(async () => true),
      menuAnswered: vi.fn(() => menu.promise),
      current: () => prompt,
      show,
    });

    await flush();
    prompt = undefined;
    menu.resolve();
    await run;

    expect(show).not.toHaveBeenCalled();
  });
});
