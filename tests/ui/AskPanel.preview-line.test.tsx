// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel from "../../src/renderer/ui/AskPanel";
import { findingLine } from "../../src/shared/finding-line";
import type { AskPrompt } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("findingLine", () => {
  it("reads the last spec or plan line a description names", () => {
    expect(findingLine("Now: x. See spec line 42.")).toEqual({
      kind: "spec",
      line: 42,
    });
    expect(findingLine("See spec line 3. See plan line 7.")).toEqual({
      kind: "plan",
      line: 7,
    });
    expect(findingLine("no line here")).toBeNull();
    expect(findingLine("See plan line 0.")).toBeNull();
  });
});

describe("AskPanel finding preview", () => {
  let root: Root;
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const prompt = (docs?: AskPrompt["docs"]): AskPrompt => ({
    workspaceId: "w1",
    sessionKey: "w1",
    sessionId: "s1",
    ts: 0,
    questions: [
      {
        question: "Must fix (1 of 1)",
        header: "Review findings",
        multiSelect: true,
        options: [
          {
            label: "F1 (Recommended)",
            description: "Now: x. See plan line 7.",
          },
          { label: "Fix none", description: "" },
        ],
      },
    ],
    ...(docs ? { docs } : {}),
  });
  const mount = (p: AskPrompt, onOpenDoc = vi.fn()) => {
    act(() =>
      root.render(
        <AskPanel
          prompt={p}
          workspaceName="w"
          onAnswer={vi.fn()}
          onOpenDoc={onOpenDoc}
        />,
      ),
    );
    return onOpenDoc;
  };
  const button = () =>
    container.querySelector(
      '[data-testid="ask-line-0"]',
    ) as HTMLButtonElement | null;

  it("opens the plan at the finding's line without ticking it", () => {
    const onOpenDoc = mount(prompt({ plan: "docs/superpowers/plans/p.md" }));
    expect(button()?.textContent).toBe("Preview");
    expect(
      button()?.closest('[role="checkbox"]'),
      "the button sits outside the option row",
    ).toBeNull();
    act(() => button()?.click());
    expect(onOpenDoc).toHaveBeenCalledWith(
      "docs/superpowers/plans/p.md",
      "plan",
      7,
    );
    const option = container.querySelector('[data-testid="ask-option-0"]');
    expect(option?.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector('[data-testid="ask-line-1"]')).toBeNull();
  });

  it("shows no button when the plan is unknown", () => {
    mount(prompt({ spec: "docs/superpowers/specs/s.md" }));
    expect(button()).toBeNull();
  });
});
