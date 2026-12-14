// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel, { answerKeys, backKeys } from "../../src/renderer/ui/AskPanel";
import type { AskPrompt } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const UP = "\x1b[A";
const DOWN = "\x1b[B";
const LEFT = "\x1b[D";

const question = (text: string, labels: string[], multiSelect = false) => ({
  question: text,
  header: "",
  multiSelect,
  options: labels.map((label) => ({ label, description: "" })),
});
const prompt = (
  questions: AskPrompt["questions"],
  source?: AskPrompt["source"],
): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  questions,
  ...(source ? { source } : {}),
});
const fruit = () => question("Pick a fruit", ["Apple", "Banana", "Cherry"]);
const color = () => question("Pick a color", ["Red", "Green"]);

// Replays keys on a model of the Claude Code 2.1.346 single-select picker as
// observed in a live TUI: rows are the options then "Type something else",
// Up wraps from the first row to the last, Down clamps on the last row, Left
// moves to the previous question (ignored on the first question and on the
// "Type something else" row), and a question keeps its cursor on the option
// it was answered with.
function replay(
  rowCounts: number[],
  start: { page: number; cursor: number[] },
  keys: string[],
) {
  let page = start.page;
  const cursor = [...start.cursor];
  for (const k of keys) {
    const rows = rowCounts[page];
    if (k === UP) cursor[page] = (cursor[page] - 1 + rows) % rows;
    else if (k === DOWN) cursor[page] = Math.min(cursor[page] + 1, rows - 1);
    else if (k === LEFT) {
      if (page > 0 && cursor[page] !== rows - 1) page -= 1;
    } else throw new Error(`unexpected key ${JSON.stringify(k)}`);
  }
  return { page, cursor: cursor[page] };
}

describe("backKeys", () => {
  it("leaves the current question at the bottom, steps back, and homes the previous one", () => {
    expect(backKeys(4, 4)).toEqual([
      DOWN,
      DOWN,
      DOWN,
      DOWN,
      UP,
      LEFT,
      DOWN,
      DOWN,
      DOWN,
      DOWN,
      UP,
      UP,
      UP,
    ]);
    expect(backKeys(4, 4)).not.toContain("\r");
    expect(backKeys(3, 5).every((k) => !k.includes("\r"))).toBe(true);
  });

  it("lands on option 0 of the previous question from every row of the current one", () => {
    for (const [rows, prevRows] of [
      [4, 4],
      [3, 4],
      [4, 3],
      [2, 6],
    ]) {
      for (let row = 0; row < rows; row++) {
        // the previous question's cursor stays wherever it was answered
        for (let prevRow = 0; prevRow < prevRows - 1; prevRow++) {
          expect(
            replay(
              [prevRows, rows],
              { page: 1, cursor: [prevRow, row] },
              backKeys(rows, prevRows),
            ),
          ).toEqual({ page: 0, cursor: 0 });
        }
      }
    }
  });

  it("is followed by option keys that land on the option clicked", () => {
    const after = replay([4, 3], { page: 1, cursor: [1, 2] }, backKeys(3, 4));
    expect(after).toEqual({ page: 0, cursor: 0 });
    const homing = answerKeys(2, 4)
      .split("\x1b")
      .filter(Boolean)
      .map((k) => "\x1b" + k);
    expect(replay([4], { page: 0, cursor: [0] }, homing).cursor).toBe(2);
  });
});

describe("AskPanel Back", () => {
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
  const enter = () =>
    act(async () => {
      el("ask-typed").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
  let mounts = 0;
  // a fresh key per mount, so no page state carries over between prompts
  const mount = (p: AskPrompt, onAnswer = vi.fn()) =>
    act(async () =>
      root.render(
        <AskPanel
          key={++mounts}
          prompt={p}
          workspaceName="w"
          onAnswer={onAnswer}
        />,
      ),
    );

  it("Back appears on page 2 after page 1 was answered by an option", async () => {
    await mount(prompt([fruit(), color()]));
    await click("ask-option-1");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).not.toBeNull();
    expect(el("ask-back").textContent).toBe("Back");
  });

  it("Back writes backKeys and shows page 1 again", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit(), color()]), onAnswer);
    await click("ask-option-1");
    onAnswer.mockClear();
    await click("ask-back");
    // page 2 has two options plus its "Type something" row; page 1 has three
    expect(onAnswer).toHaveBeenCalledWith(backKeys(3, 4));
    expect(el("ask-question").textContent).toBe("Pick a fruit");
    expect(el("ask-foot").textContent).toContain("Question 1 of 2");
    expect(el("ask-foot").textContent).toContain("or answer in the terminal");
    expect(el("ask-back")).toBeNull();
  });

  it("answering page 1 again uses the option keys and moves to page 2", async () => {
    const onAnswer = vi.fn();
    await mount(prompt([fruit(), color()]), onAnswer);
    await click("ask-option-1");
    await click("ask-back");
    onAnswer.mockClear();
    await click("ask-option-2");
    expect(onAnswer).toHaveBeenCalledWith([answerKeys(2, 4), "\r"]);
    expect(el("ask-question").textContent).toBe("Pick a color");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).not.toBeNull();
  });

  it("no Back on page 1", async () => {
    await mount(prompt([fruit(), color()]));
    expect(el("ask-back")).toBeNull();
  });

  it("no Back for text or confirm prompts", async () => {
    await mount(prompt([fruit(), color()], "confirm"));
    await click("ask-option-1");
    expect(el("ask-back")).toBeNull();
    await mount(prompt([fruit(), color()], "text"));
    await click("ask-option-1");
    expect(el("ask-back")).toBeNull();
  });

  it("no Back after page 1 was answered with typed text", async () => {
    await mount(prompt([fruit(), color()]));
    await type("Durian");
    await enter();
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).toBeNull();
  });

  it("no Back after page 1 was multi-select", async () => {
    await mount(prompt([question("Pick some", ["A", "B"], true), color()]));
    await click("ask-send");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).toBeNull();
  });

  it("no Back once the last page is sent", async () => {
    await mount(prompt([fruit(), color()]));
    await click("ask-option-0");
    expect(el("ask-back")).not.toBeNull();
    await click("ask-option-1");
    expect(el("ask-foot").textContent).toContain("sent");
    expect(el("ask-back")).toBeNull();
  });

  it("no Back when the current page is multi-select or read-only", async () => {
    await mount(prompt([fruit(), question("Pick some", ["A", "B"], true)]));
    await click("ask-option-0");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).toBeNull();
    await mount(prompt([fruit(), question("Pick", ["A", "Other"])]));
    await click("ask-option-0");
    expect(el("ask-foot").textContent).toContain("Question 2 of 2");
    expect(el("ask-back")).toBeNull();
  });
});
