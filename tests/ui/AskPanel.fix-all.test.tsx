// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel, {
  multiSelectKeys,
  recommendedTicks,
} from "../../src/renderer/ui/AskPanel";
import type { AskPrompt, AskQuestion } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const q = (
  labels: string[],
  header = "Review findings",
  multiSelect = true,
): AskQuestion => ({
  question: "Pick?",
  header,
  multiSelect,
  options: labels.map((label) => ({ label, description: "" })),
});
const page0 = () => q(["A (Recommended)", "B", "Fix none"]);
const page1 = () => q(["B", "C (Recommended)", "D (Recommended)", "Fix none"]);
const prompt = (questions: AskQuestion[], source?: "confirm"): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  questions,
  ...(source ? { source } : {}),
});

describe("recommendedTicks", () => {
  it("returns Recommended indices, else Fix none, else null", () => {
    expect(recommendedTicks(page0())).toEqual([0]);
    expect(recommendedTicks(q(["B", "Fix none"]))).toEqual([1]);
    expect(recommendedTicks(q(["B"]))).toBeNull();
  });
});

describe("AskPanel Fix all recommended", () => {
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
  const el = (id: string) =>
    container.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const click = (id: string) =>
    act(async () => {
      el(id)!.click();
    });
  const mount = async (p: AskPrompt, onAnswer = vi.fn()) => {
    await act(async () =>
      root.render(
        <AskPanel prompt={p} workspaceName="w" onAnswer={onAnswer} />,
      ),
    );
    return onAnswer;
  };

  it("sends every page in one call, then the final Enter", async () => {
    const onAnswer = await mount(prompt([page0(), page1()]));
    await click("ask-fix-all");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      ...multiSelectKeys([0], 3),
      ...multiSelectKeys([1, 2], 4),
      "\r",
    ]);
    expect(el("ask-fix-all")).toBeNull();
  });

  it("sends a lone question without a trailing Enter", async () => {
    const onAnswer = await mount(prompt([page0()]));
    await click("ask-fix-all");
    expect(onAnswer).toHaveBeenCalledWith(multiSelectKeys([0], 3));
  });

  it("sends only the remaining page after page 1 was answered", async () => {
    const onAnswer = await mount(prompt([page0(), page1()]));
    await click("ask-send");
    onAnswer.mockClear();
    await click("ask-fix-all");
    expect(onAnswer).toHaveBeenCalledWith([
      ...multiSelectKeys([1, 2], 4),
      "\r",
    ]);
  });

  it("is absent when a remaining page does not qualify", async () => {
    const bad = [
      [page0(), q(["A", "B"], "Review findings", false)],
      [page0(), q(["A (Recommended)"], "Other")],
      [page0(), q(["A", "B"])],
    ];
    for (const questions of bad) {
      await mount(prompt(questions));
      expect(el("ask-fix-all")).toBeNull();
    }
    await mount(prompt([q(["A (Recommended)", "other"])]));
    expect(el("ask-fix-all")).toBeNull();
  });
});
