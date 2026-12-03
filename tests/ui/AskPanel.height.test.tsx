// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel, { type ReplyResult } from "../../src/renderer/ui/AskPanel";
import type { AskPrompt } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const question = (text: string) => ({
  question: text,
  header: "",
  multiSelect: false,
  options: [{ label: "Yes", description: "" }],
});
const prompt = (texts: string[], source?: "text"): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  ...(source ? { source } : {}),
  questions: texts.map(question),
});

describe("AskPanel content height", () => {
  let root: Root;
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    // jsdom lays nothing out: the question is 40px and every other row 20px
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "ask-question" ? 40 : 20;
      },
    );
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });
  const click = (testid: string) =>
    act(async () => {
      (
        container.querySelector(`[data-testid="${testid}"]`) as HTMLElement
      ).click();
    });

  it("reports its content height and reports again on the next question", async () => {
    const onContentHeight = vi.fn();
    await act(async () =>
      root.render(
        <AskPanel
          prompt={prompt(["One?", "Two?"])}
          workspaceName="w"
          onAnswer={() => undefined}
          onContentHeight={onContentHeight}
        />,
      ),
    );
    const first = onContentHeight.mock.calls.at(-1)![0] as number;
    expect(first).toBeGreaterThan(0);
    const calls = onContentHeight.mock.calls.length;

    // the second question is 60px taller than the first
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "ask-question" ? 100 : 20;
      },
    );
    await click("ask-option-0");
    expect(onContentHeight.mock.calls.length).toBeGreaterThan(calls);
    expect(onContentHeight.mock.calls.at(-1)![0]).toBe(first + 60);
  });

  it("reports again when the refused hint appears", async () => {
    const onContentHeight = vi.fn();
    const onAnswer = () => Promise.resolve<ReplyResult>("draft");
    await act(async () =>
      root.render(
        <AskPanel
          prompt={prompt(["One?"], "text")}
          workspaceName="w"
          onAnswer={onAnswer}
          onContentHeight={onContentHeight}
        />,
      ),
    );
    const calls = onContentHeight.mock.calls.length;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "ask-foot" ? 60 : 20;
      },
    );
    await click("ask-option-0");
    expect(onContentHeight.mock.calls.length).toBe(calls + 1);
  });
});
