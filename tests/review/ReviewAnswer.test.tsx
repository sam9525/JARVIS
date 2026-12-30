// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AskPrompt } from "../../src/main/ask-mapper";
import { gateWrites } from "../../src/renderer/review/gate-writes";
import ReviewAnswer from "../../src/renderer/review/ReviewAnswer";
import type { ReplyResult } from "../../src/renderer/ui/AskPanel";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makePrompt = (over: Partial<AskPrompt> = {}): AskPrompt => ({
  workspaceId: "repo",
  sessionKey: "repo#1",
  sessionId: "s1",
  ts: 1,
  questions: [
    {
      question: "Open the panel\nCheck the button",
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

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(
  onAnswer: (writes: string[]) => Promise<boolean | ReplyResult> = vi.fn(
    async () => true,
  ),
  prompt: AskPrompt = makePrompt(),
) {
  await act(async () => {
    root.render(<ReviewAnswer prompt={prompt} onAnswer={onAnswer} />);
  });
  return { prompt, onAnswer };
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T =>
  container.querySelector(`[data-testid="${id}"]`) as T;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("ReviewAnswer", () => {
  it("starts unfocused with the terminal hint and option labels", async () => {
    await mount();
    const note = byId<HTMLInputElement>("review-note");
    expect(document.activeElement).not.toBe(note);
    expect(byId("review-option-0").textContent).toBe("Checked, merge");
    expect(byId("review-option-1").textContent).toBe("Merge, check later");
    expect(byId("review-send-back").textContent).toBe("Send back");
    expect(note.placeholder).toBe(
      "What is wrong? The build fixes it and asks again.",
    );
    expect(byId("review-answer-foot").textContent).toBe(
      "or answer in the terminal",
    );
  });

  it("calls onAnswer once with gateWrites for each option button", async () => {
    for (const i of [0, 1]) {
      const onAnswer = vi.fn(async () => true);
      const prompt = makePrompt();
      await mount(onAnswer, prompt);
      await act(async () => {
        byId<HTMLButtonElement>(`review-option-${i}`).click();
      });
      expect(onAnswer).toHaveBeenCalledTimes(1);
      expect(onAnswer).toHaveBeenCalledWith(gateWrites(prompt, { option: i }));
      act(() => root.unmount());
      act(() => {
        root = createRoot(container);
      });
    }
  });

  it("disables Send back for empty or blank notes and sends non-empty notes", async () => {
    const onAnswer = vi.fn(async () => true);
    const prompt = makePrompt();
    await mount(onAnswer, prompt);

    const note = byId<HTMLInputElement>("review-note");
    const sendBack = byId<HTMLButtonElement>("review-send-back");
    expect(sendBack.disabled).toBe(true);

    setInputValue(note, "   ");
    expect(sendBack.disabled).toBe(true);

    setInputValue(note, "button is clipped");
    expect(sendBack.disabled).toBe(false);

    await act(async () => {
      sendBack.click();
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(
      gateWrites(prompt, { note: "button is clipped" }),
    );
  });

  it("submits on Enter only with non-blank text and not while composing", async () => {
    const onAnswer = vi.fn(async () => true);
    const prompt = makePrompt();
    await mount(onAnswer, prompt);

    const note = byId<HTMLInputElement>("review-note");

    // Blank note does nothing on Enter
    setInputValue(note, "   ");
    await act(async () => {
      note.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    expect(onAnswer).not.toHaveBeenCalled();

    // Composing IME Enter does nothing
    setInputValue(note, "bad spacing");
    await act(async () => {
      note.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Enter",
          isComposing: true,
          bubbles: true,
        }),
      );
    });
    expect(onAnswer).not.toHaveBeenCalled();

    // Real Enter submits
    await act(async () => {
      note.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(
      gateWrites(prompt, { note: "bad spacing" }),
    );
  });

  it("blocks a second click before the first promise settles", async () => {
    const pending = deferred<boolean | ReplyResult>();
    const onAnswer = vi.fn(() => pending.promise);
    await mount(onAnswer);

    const opt0 = byId<HTMLButtonElement>("review-option-0");
    const opt1 = byId<HTMLButtonElement>("review-option-1");
    act(() => {
      opt0.click();
      opt1.click();
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);

    pending.resolve(true);
    await flush();
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it.each([true, "sent"] as const)(
    "disables every control and shows sent text after %s",
    async (outcome) => {
      const onAnswer = vi.fn(async () => outcome);
      await mount(onAnswer);

      const note = byId<HTMLInputElement>("review-note");
      setInputValue(note, "check this");

      await act(async () => {
        byId<HTMLButtonElement>("review-option-0").click();
      });
      await flush();

      expect(byId<HTMLButtonElement>("review-option-0").disabled).toBe(true);
      expect(byId<HTMLButtonElement>("review-option-1").disabled).toBe(true);
      expect(byId<HTMLInputElement>("review-note").disabled).toBe(true);
      expect(byId<HTMLButtonElement>("review-send-back").disabled).toBe(true);
      expect(byId("review-answer-foot").textContent).toBe(
        "sent, waiting for Claude",
      );
    },
  );

  it.each([false, "no-terminal"] as const)(
    "re-enables controls, keeps note, and shows warm no-terminal foot after %s",
    async (outcome) => {
      const onAnswer = vi.fn(async () => outcome);
      await mount(onAnswer);

      const note = byId<HTMLInputElement>("review-note");
      setInputValue(note, "keep me");

      await act(async () => {
        byId<HTMLButtonElement>("review-send-back").click();
      });
      await flush();

      expect(byId<HTMLButtonElement>("review-option-0").disabled).toBe(false);
      expect(byId<HTMLButtonElement>("review-option-1").disabled).toBe(false);
      expect(byId<HTMLInputElement>("review-note").disabled).toBe(false);
      expect(byId<HTMLButtonElement>("review-send-back").disabled).toBe(false);
      expect(byId<HTMLInputElement>("review-note").value).toBe("keep me");
      const foot = byId("review-answer-foot");
      expect(foot.textContent).toBe("no terminal is open for this session");
      expect(foot.classList.contains("text-warm")).toBe(true);
    },
  );

  it("re-enables controls, keeps note, and shows draft text after draft", async () => {
    const onAnswer = vi.fn(async () => "draft" as ReplyResult);
    await mount(onAnswer);

    const note = byId<HTMLInputElement>("review-note");
    setInputValue(note, "still here");

    await act(async () => {
      byId<HTMLButtonElement>("review-send-back").click();
    });
    await flush();

    expect(byId<HTMLButtonElement>("review-option-0").disabled).toBe(false);
    expect(byId<HTMLButtonElement>("review-option-1").disabled).toBe(false);
    expect(byId<HTMLInputElement>("review-note").disabled).toBe(false);
    expect(byId<HTMLButtonElement>("review-send-back").disabled).toBe(false);
    expect(byId<HTMLInputElement>("review-note").value).toBe("still here");
    expect(byId("review-answer-foot").textContent).toBe(
      "clear the draft first, or answer in the terminal",
    );
  });

  it("keeps controls disabled and shows unsent text after unsent", async () => {
    const onAnswer = vi.fn(async () => "unsent" as ReplyResult);
    await mount(onAnswer);

    const note = byId<HTMLInputElement>("review-note");
    setInputValue(note, "stuck");

    await act(async () => {
      byId<HTMLButtonElement>("review-send-back").click();
    });
    await flush();

    expect(byId<HTMLButtonElement>("review-option-0").disabled).toBe(true);
    expect(byId<HTMLButtonElement>("review-option-1").disabled).toBe(true);
    expect(byId<HTMLInputElement>("review-note").disabled).toBe(true);
    expect(byId<HTMLButtonElement>("review-send-back").disabled).toBe(true);
    expect(byId("review-answer-foot").textContent).toBe(
      "not sent — press Enter in the terminal",
    );
  });

  it("treats a rejected promise like false", async () => {
    const onAnswer = vi.fn(async () => {
      throw new Error("ipc failed");
    });
    await mount(onAnswer);

    const note = byId<HTMLInputElement>("review-note");
    setInputValue(note, "retryable");

    await act(async () => {
      byId<HTMLButtonElement>("review-send-back").click();
    });
    await flush();

    expect(byId<HTMLButtonElement>("review-option-0").disabled).toBe(false);
    expect(byId<HTMLButtonElement>("review-option-1").disabled).toBe(false);
    expect(byId<HTMLInputElement>("review-note").disabled).toBe(false);
    expect(byId<HTMLButtonElement>("review-send-back").disabled).toBe(false);
    expect(byId<HTMLInputElement>("review-note").value).toBe("retryable");
    const foot = byId("review-answer-foot");
    expect(foot.textContent).toBe("no terminal is open for this session");
    expect(foot.classList.contains("text-warm")).toBe(true);
  });
});
