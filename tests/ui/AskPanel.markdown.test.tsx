// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import AskPanel from "../../src/renderer/ui/AskPanel";
import type { AskPrompt } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => undefined;

const promptOf = (question: string, label = "Fast"): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  source: "text",
  questions: [
    {
      question,
      header: "",
      multiSelect: false,
      options: [{ label, description: "", reply: "1" }],
    },
  ],
});

describe("AskPanel inline markdown", () => {
  let root: Root | undefined;
  let container: HTMLElement | undefined;
  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
  });

  const mount = async (prompt: AskPrompt) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <AskPanel prompt={prompt} workspaceName="w" onAnswer={noop} />,
      );
    });
    return container.querySelector(
      '[data-testid="ask-question"]',
    ) as HTMLElement;
  };

  it("renders bold and code in the question", async () => {
    const q = await mount(promptOf("**Clean start?** Send `/clear` first?"));
    expect(q.querySelectorAll("strong")).toHaveLength(1);
    expect(q.querySelector("strong")!.textContent).toBe("Clean start?");
    expect(q.querySelectorAll("code")).toHaveLength(1);
    expect(q.querySelector("code")!.textContent).toBe("/clear");
    expect(q.textContent).not.toContain("**");
    expect(q.textContent).not.toContain("`");
  });

  it("shows HTML-looking text literally", async () => {
    const q = await mount(promptOf("Should <AskPanel> stay?"));
    expect(q.textContent).toContain("<AskPanel>");
    expect(q.querySelector("askpanel")).toBeNull();

    const code = await mount(promptOf("Is `<div>` fine?"));
    expect(code.querySelector("code")!.textContent).toBe("<div>");
    expect(code.textContent!.split("<div>")).toHaveLength(2);
  });

  it("keeps line breaks", async () => {
    const q = await mount(promptOf("First?\nSecond?"));
    expect(q.querySelector("br")).not.toBeNull();
  });

  it("shows a long question in full; the panel scrolls", async () => {
    const q = await mount(promptOf("Which?"));
    expect(q.className).not.toContain("max-h-");
    expect(q.className).not.toContain("overflow-y-auto");
  });

  it("renders code in an option label", async () => {
    await mount(promptOf("Which?", "Use `foo`"));
    const option = container!.querySelector('[data-testid="ask-option-0"]')!;
    expect(option.querySelector("code")!.textContent).toBe("foo");
  });
});
