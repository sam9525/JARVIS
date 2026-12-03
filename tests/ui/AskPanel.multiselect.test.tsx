// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel, { multiSelectKeys } from "../../src/renderer/ui/AskPanel";
import type { AskPrompt } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const question = (multiSelect: boolean, labels: string[]) => ({
  question: "Pick?",
  header: "",
  multiSelect,
  options: labels.map((label) => ({ label, description: "" })),
});
const prompt = (questions: AskPrompt["questions"]): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  questions,
});
const fruit = () => question(true, ["Apple", "Banana", "Cherry"]);

describe("AskPanel multi-select", () => {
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
  const el = (testid: string) =>
    container.querySelector(`[data-testid="${testid}"]`) as HTMLElement;
  const click = (testid: string) =>
    act(async () => {
      el(testid).click();
    });
  const mount = (p: AskPrompt, onAnswer = vi.fn()) =>
    act(async () =>
      root.render(
        <AskPanel prompt={p} workspaceName="w" onAnswer={onAnswer} />,
      ),
    );

  it("a multi-select question is no longer read-only", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit()]), onAnswer);
    expect(el("ask-option-1").getAttribute("role")).toBe("checkbox");
    expect(el("ask-option-1").getAttribute("aria-checked")).toBe("false");
    await click("ask-option-1");
    expect(el("ask-option-1").getAttribute("aria-checked")).toBe("true");
    await click("ask-option-1");
    expect(el("ask-option-1").getAttribute("aria-checked")).toBe("false");
    expect(onAnswer).not.toHaveBeenCalled();
    expect(el("ask-typed")).toBeNull();
    expect(el("ask-foot").textContent).toContain("or answer in the terminal");
  });

  it("Send is disabled with nothing ticked", async () => {
    await mount(prompt([fruit()]));
    expect((el("ask-send") as HTMLButtonElement).disabled).toBe(true);
    await click("ask-option-0");
    expect((el("ask-send") as HTMLButtonElement).disabled).toBe(false);
  });

  it("Send writes the keys as separate writes, then Enter for Submit answers on the last of several questions", async () => {
    const onAnswer = vi.fn();
    await mount(
      prompt([question(false, ["Tea", "Coffee"]), fruit()]),
      onAnswer,
    );
    await click("ask-option-1");
    await click("ask-option-2");
    await click("ask-option-0");
    await click("ask-send");
    expect(onAnswer).toHaveBeenLastCalledWith([
      ...multiSelectKeys([0, 2], 3),
      "\r",
    ]);
    expect(el("ask-foot").textContent).toContain("sent — waiting for Claude");
    expect((el("ask-send") as HTMLButtonElement).disabled).toBe(true);
  });

  it("Send on a lone multi-select question presses Submit, then Submit answers", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit()]), onAnswer);
    await click("ask-option-0");
    await click("ask-option-2");
    await click("ask-send");
    const writes = onAnswer.mock.lastCall?.[0] as string[];
    expect(writes).toEqual([...multiSelectKeys([0, 2], 3), "\r"]);
    expect(writes.slice(-2)).toEqual(["\r", "\r"]);
  });

  it("Send on an earlier question moves on with the ticks cleared", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit(), fruit()]), onAnswer);
    await click("ask-option-1");
    await click("ask-send");
    expect(onAnswer).toHaveBeenLastCalledWith(multiSelectKeys([1], 3));
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-option-1").getAttribute("aria-checked")).toBe("false");
  });

  it('a multi-select question with an agent "Other" option stays read-only', async () => {
    const onAnswer = vi.fn();
    await mount(prompt([question(true, ["Apple", "Other"])]), onAnswer);
    await click("ask-option-0");
    expect(el("ask-option-0").getAttribute("aria-checked")).not.toBe("true");
    expect(el("ask-send")).toBeNull();
    expect(onAnswer).not.toHaveBeenCalled();
    expect(el("ask-foot").textContent).toContain(
      "answer this one in the terminal",
    );
  });
});
