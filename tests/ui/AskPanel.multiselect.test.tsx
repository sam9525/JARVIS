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
  const type = (value: string) =>
    act(async () => {
      const input = el("ask-typed") as HTMLTextAreaElement;
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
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
    expect(el("ask-typed")).not.toBeNull();
    expect(el("ask-foot").textContent).toContain("or answer in the terminal");
  });

  it("Send is enabled with nothing ticked, on every question", async () => {
    await mount(prompt([fruit(), fruit()]));
    expect((el("ask-send") as HTMLButtonElement).disabled).toBe(false);
    await click("ask-send");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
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

  it("Send on a lone multi-select question presses Submit once, with no review Enter", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit()]), onAnswer);
    await click("ask-option-0");
    await click("ask-option-2");
    await click("ask-send");
    const writes = onAnswer.mock.lastCall?.[0] as string[];
    expect(writes).toEqual(multiSelectKeys([0, 2], 3));
    expect(writes.slice(-2)).not.toEqual(["\r", "\r"]);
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

  describe("multiSelectKeys", () => {
    const D = "\x1b[B";
    const U = "\x1b[A";
    const rep = (k: string, n: number) => Array<string>(n).fill(k);

    it("with no ticks and no text is unchanged", () => {
      expect(multiSelectKeys([], 3)).toEqual([
        ...rep(D, 6),
        ...rep(U, 4),
        ...rep(D, 4),
        "\r",
      ]);
      expect(multiSelectKeys([], 3, undefined)).toEqual(multiSelectKeys([], 3));
    });

    it("walks to the Type something row, writes the text whole, then Next", () => {
      expect(multiSelectKeys([0], 3, "hi")).toEqual([
        ...rep(D, 6),
        ...rep(U, 4),
        " ",
        ...rep(D, 3),
        "hi",
        D,
        "\r",
      ]);
    });

    it("counts from the last ticked row to the Type something row", () => {
      expect(multiSelectKeys([2], 3, "hi")).toEqual([
        ...rep(D, 6),
        ...rep(U, 4),
        ...rep(D, 2),
        " ",
        D,
        "hi",
        D,
        "\r",
      ]);
    });

    it("walks from the top to the Type something row with no ticks", () => {
      expect(multiSelectKeys([], 3, "hi")).toEqual([
        ...rep(D, 6),
        ...rep(U, 4),
        ...rep(D, 3),
        "hi",
        D,
        "\r",
      ]);
    });
  });

  it("the box shows on a multi-select question; typed text is cleaned and sent without ticks", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit(), fruit()]), onAnswer);
    await type("  a b ");
    await click("ask-send");
    expect(onAnswer).toHaveBeenLastCalledWith(multiSelectKeys([], 3, "a b"));
  });

  it("the last of several questions' full keys end with the review Enter", async () => {
    const onAnswer = vi.fn();
    await mount(
      prompt([question(false, ["Tea", "Coffee"]), fruit()]),
      onAnswer,
    );
    await click("ask-option-0");
    await click("ask-option-1");
    await type("x");
    await click("ask-send");
    const D = "\x1b[B";
    expect(onAnswer).toHaveBeenLastCalledWith([
      ...Array<string>(6).fill(D),
      ...Array<string>(4).fill("\x1b[A"),
      D,
      " ",
      D,
      D,
      "x",
      D,
      "\r",
      "\r",
    ]);
  });

  it("Enter in the box sends like the Send button", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit(), fruit()]), onAnswer);
    await click("ask-option-0");
    await type("hi");
    await act(async () => {
      el("ask-typed").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenLastCalledWith(multiSelectKeys([0], 3, "hi"));
  });

  it("Enter does nothing once sent", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit()]), onAnswer);
    await click("ask-send");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    await act(async () => {
      el("ask-typed").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    expect(onAnswer).toHaveBeenCalledTimes(1);
  });

  it("after Send on question 1 the box is empty and nothing is ticked; the box locks after the last send", async () => {
    await mount(prompt([fruit(), fruit()]));
    await click("ask-option-1");
    await type("hi");
    await click("ask-send");
    expect((el("ask-typed") as HTMLTextAreaElement).value).toBe("");
    expect(el("ask-option-1").getAttribute("aria-checked")).toBe("false");
    await click("ask-send");
    expect((el("ask-typed") as HTMLTextAreaElement).disabled).toBe(true);
  });
});
