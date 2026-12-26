// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AskPanel, { type ReplyResult } from "../../src/renderer/ui/AskPanel";
import { restoredReply } from "../../src/renderer/ui/restored-reply";
import type { AskPrompt, AskQuestion } from "../../src/main/ask-mapper";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const question = (
  text: string,
  labels: string[],
  opts: { header?: string; multiSelect?: boolean } = {},
): AskQuestion => ({
  question: text,
  header: opts.header ?? "",
  multiSelect: opts.multiSelect ?? false,
  options: labels.map((label) => ({ label, description: "" })),
});

const restoredTool = (questions: AskQuestion[]): AskPrompt => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  ts: 0,
  source: "text",
  restored: "tool",
  questions,
});

const assertNoPickerBytes = (
  calls: ReturnType<typeof vi.fn>["mock"]["calls"],
) => {
  for (const [writes] of calls) {
    for (const chunk of writes as string[]) {
      expect(chunk).not.toContain("\x1b");
      expect(chunk).not.toContain("\r");
    }
  }
};

describe("AskPanel restored questions", () => {
  let root: Root;
  let container: HTMLElement;
  let mounts = 0;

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
    container.querySelector(`[data-testid="${testid}"]`) as HTMLElement | null;
  const must = (testid: string) => {
    const node = el(testid);
    if (!node) throw new Error(`missing [data-testid="${testid}"]`);
    return node;
  };
  const click = (testid: string) =>
    act(async () => {
      must(testid).click();
    });
  const type = (value: string) =>
    act(async () => {
      const input = must("ask-typed") as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const enter = () =>
    act(async () => {
      must("ask-typed").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
  const mount = async (
    p: AskPrompt,
    onAnswer = vi.fn(async (): Promise<ReplyResult> => "sent"),
  ) => {
    await act(async () =>
      root.render(
        <AskPanel
          key={++mounts}
          prompt={p}
          workspaceName="w"
          onAnswer={onAnswer}
        />,
      ),
    );
    return onAnswer;
  };

  it("single-select page sends one restoredReply write on click", async () => {
    const questions = [
      question("Approve it?", ["Approve", "Revise"], { header: "Spec" }),
    ];
    const onAnswer = await mount(restoredTool(questions));
    await click("ask-option-0");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, ["Approve"]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("two single-select pages wait until page two, then send both answers once", async () => {
    const questions = [
      question("First?", ["One", "Two"], { header: "Step 1" }),
      question("Second?", ["Alpha", "Beta"], { header: "Step 2" }),
    ];
    const onAnswer = await mount(restoredTool(questions));
    await click("ask-option-0");
    expect(onAnswer).not.toHaveBeenCalled();
    expect(el("ask-question")?.textContent).toBe("Second?");
    await click("ask-option-1");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, ["One", "Beta"]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("multi-select joins ticked options in option order plus typed text, or (none)", async () => {
    const questions = [
      question("Pick any?", ["A", "B", "C"], { multiSelect: true }),
    ];
    const onAnswer = await mount(restoredTool(questions));
    await click("ask-option-2");
    await click("ask-option-0");
    await type("also this");
    await click("ask-send");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, ["A; C; also this"]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);

    const onEmpty = await mount(restoredTool(questions));
    await click("ask-send");
    expect(onEmpty).toHaveBeenCalledTimes(1);
    expect(onEmpty).toHaveBeenCalledWith([
      restoredReply(questions, ["(none)"]),
    ]);
    assertNoPickerBytes(onEmpty.mock.calls);
  });

  it("Back works after option, typed and multi-select answers, and on a multi-select page two, without calling onAnswer", async () => {
    const cases: Array<{
      name: string;
      questions: AskQuestion[];
      answerPage1First: () => Promise<void>;
      answerPage1Again: () => Promise<void>;
      expectedFirst: string;
    }> = [
      {
        name: "after option",
        questions: [question("Q1", ["A", "B"]), question("Q2", ["X", "Y"])],
        answerPage1First: () => click("ask-option-0"),
        answerPage1Again: () => click("ask-option-1"),
        expectedFirst: "B",
      },
      {
        name: "after typed",
        questions: [question("Q1", ["A", "B"]), question("Q2", ["X", "Y"])],
        answerPage1First: async () => {
          await type("first draft");
          await enter();
        },
        answerPage1Again: async () => {
          await type("second draft");
          await enter();
        },
        expectedFirst: "second draft",
      },
      {
        name: "after multi-select with multi-select page two",
        questions: [
          question("Q1", ["A", "B"], { multiSelect: true }),
          question("Q2", ["X", "Y"], { multiSelect: true }),
        ],
        answerPage1First: async () => {
          await click("ask-option-0");
          await click("ask-send");
        },
        answerPage1Again: async () => {
          // the page comes back with its ticks
          await click("ask-option-0");
          await click("ask-option-1");
          await click("ask-send");
        },
        expectedFirst: "B",
      },
    ];

    for (const c of cases) {
      const onAnswer = await mount(restoredTool(c.questions));
      expect(el("ask-back"), `${c.name}: no Back on page 1`).toBeNull();
      await c.answerPage1First();
      expect(el("ask-question")?.textContent).toBe("Q2");
      expect(el("ask-back"), `${c.name}: Back on page 2`).not.toBeNull();
      await click("ask-back");
      expect(onAnswer).not.toHaveBeenCalled();
      expect(el("ask-question")?.textContent).toBe("Q1");
      expect(el("ask-back")).toBeNull();
      await c.answerPage1Again();
      if (c.questions[1].multiSelect) {
        await click("ask-option-0");
        await click("ask-send");
      } else {
        await click("ask-option-0");
      }
      expect(onAnswer).toHaveBeenCalledTimes(1);
      expect(onAnswer).toHaveBeenCalledWith([
        restoredReply(c.questions, [c.expectedFirst, "X"]),
      ]);
      assertNoPickerBytes(onAnswer.mock.calls);
    }
  });

  it("Fix all recommended on page two of three sends page one's hand answer plus pages two and three recommended labels", async () => {
    const questions = [
      question("Findings 1", ["F1 (Recommended)", "F2", "Fix none"], {
        header: "Review findings",
        multiSelect: true,
      }),
      question(
        "Findings 2",
        ["G1 (Recommended)", "G2 (Recommended)", "Fix none"],
        { header: "Review findings", multiSelect: true },
      ),
      question("Findings 3", ["H1", "Fix none"], {
        header: "Review findings",
        multiSelect: true,
      }),
    ];
    const onAnswer = await mount(restoredTool(questions));
    await click("ask-option-1");
    await click("ask-send");
    expect(onAnswer).not.toHaveBeenCalled();
    expect(el("ask-fix-all")).not.toBeNull();
    await click("ask-fix-all");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, [
        "F2",
        "G1 (Recommended); G2 (Recommended)",
        "Fix none",
      ]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("keeps an option labelled Other clickable and shows the text box", async () => {
    const questions = [question("Pick?", ["Yes", "Other"])];
    const onAnswer = await mount(restoredTool(questions));
    expect(el("ask-typed")).not.toBeNull();
    await click("ask-option-1");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, ["Other"]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("locks the panel and shows the unsent hint when onAnswer resolves unsent", async () => {
    const questions = [question("Approve?", ["Yes", "No"])];
    const onAnswer = vi.fn(async (): Promise<ReplyResult> => "unsent");
    await mount(restoredTool(questions), onAnswer);
    await click("ask-option-0");
    expect(el("ask-foot")?.textContent).toContain(
      "not sent — press Enter in the terminal",
    );
    await click("ask-option-1");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("retries sending the same message when onAnswer resolves draft on the last page", async () => {
    const questions = [
      question("First?", ["A", "B"]),
      question("Second?", ["C", "D"]),
    ];
    const onAnswer = vi
      .fn(async (): Promise<ReplyResult> => "draft")
      .mockResolvedValueOnce("draft")
      .mockResolvedValueOnce("sent");
    await mount(restoredTool(questions), onAnswer);
    await click("ask-option-0");
    await click("ask-option-1");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(el("ask-foot")?.textContent).toContain(
      "clear the draft first, or answer in the terminal",
    );
    await click("ask-option-1");
    expect(onAnswer).toHaveBeenCalledTimes(2);
    expect(onAnswer.mock.calls[1]).toEqual(onAnswer.mock.calls[0]);
    expect(onAnswer).toHaveBeenNthCalledWith(1, [
      restoredReply(questions, ["A", "D"]),
    ]);
    assertNoPickerBytes(onAnswer.mock.calls);
  });

  it("ignores Back and options while the reply is being sent", async () => {
    const questions = [
      question("First?", ["One", "Two"]),
      question("Second?", ["Alpha", "Beta"]),
    ];
    let settle: (r: ReplyResult) => void = () => undefined;
    const onAnswer = await mount(
      restoredTool(questions),
      vi.fn(() => new Promise<ReplyResult>((r) => (settle = r))),
    );
    await click("ask-option-0");
    await click("ask-option-0");
    await click("ask-back");
    await click("ask-option-1");
    expect(el("ask-question")?.textContent).toBe("Second?");
    await act(async () => settle("draft"));
    await click("ask-option-0");
    expect(onAnswer.mock.calls).toEqual([
      [[restoredReply(questions, ["One", "Alpha"])]],
      [[restoredReply(questions, ["One", "Alpha"])]],
    ]);
  });

  it("Back shows the ticks the page was answered with", async () => {
    const questions = [
      question("First?", ["A", "B", "C"], { multiSelect: true }),
      question("Second?", ["Yes"]),
    ];
    const onAnswer = await mount(restoredTool(questions));
    await click("ask-option-1");
    await click("ask-send");
    await click("ask-back");
    expect(must("ask-option-1").getAttribute("aria-checked")).toBe("true");
    await click("ask-send");
    await click("ask-option-0");
    expect(onAnswer).toHaveBeenCalledWith([
      restoredReply(questions, ["B", "Yes"]),
    ]);
  });

  it("treats restored: text identically to a plain-text question", async () => {
    const p: AskPrompt = {
      workspaceId: "w1",
      sessionKey: "w1",
      sessionId: "s1",
      ts: 0,
      source: "text",
      restored: "text",
      questions: [
        {
          question: "Which approach?",
          header: "",
          multiSelect: false,
          options: [
            { label: "Fast", description: "", reply: "1. Fast" },
            { label: "Safe", description: "", reply: "2. Safe" },
          ],
        },
      ],
    };
    const onAnswer = await mount(p);
    await click("ask-option-0");
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith(["1. Fast", "\r"]);
  });
});
