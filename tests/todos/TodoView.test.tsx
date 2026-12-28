// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import TodoView from "../../src/renderer/todos/TodoView";
import { parseTodos } from "../../src/main/todos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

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

const todo = parseTodos("- [ ] Fix the ring snap @JARVIS 2026-09-27\n")
  .todos[0];
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  ) as HTMLButtonElement;

const render = (
  onOp = vi.fn().mockResolvedValue({ ok: true }),
  shown = todo,
  title: string | null = null,
) => {
  const onEdit = vi.fn();
  const onClose = vi.fn();
  act(() =>
    root.render(
      <TodoView
        todo={shown}
        title={title}
        project="JARVIS"
        colors={{}}
        onOp={onOp}
        onEdit={onEdit}
        onClose={onClose}
      />,
    ),
  );
  return { onOp, onEdit, onClose };
};

describe("TodoView", () => {
  it("shows the task, its project and its created date", () => {
    render();
    const text = container.textContent ?? "";
    expect(text).toContain("Fix the ring snap");
    expect(text).toContain("JARVIS");
    expect(text).toContain("2026-09-27");
  });

  it("shows a title above the full text, and none without one", () => {
    const shown = () =>
      container.querySelector('[data-testid="todo-view-title"]');
    render(undefined, todo, "Ring");
    expect(shown()?.textContent).toBe("Ring");
    expect(shown()?.nextElementSibling?.textContent).toBe("Fix the ring snap");
    render(undefined, todo, null);
    expect(shown()).toBeNull();
  });

  it("labels a working task Working", () => {
    render(undefined, parseTodos("- [/] Fix the ring snap\n").todos[0]);
    expect(container.textContent).toContain("Working");
  });

  it("asks for the composer from Edit", () => {
    const { onEdit, onOp } = render();
    act(() => button("Edit").click());
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onOp).not.toHaveBeenCalled();
  });

  it("deletes the task by line and raw, then closes", async () => {
    const { onOp, onClose } = render();
    await act(async () => button("Delete").click());
    expect(onOp).toHaveBeenCalledWith({
      kind: "delete",
      line: todo.line,
      raw: todo.raw,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stays open and says why when the delete is refused", async () => {
    const { onClose } = render(
      vi.fn().mockResolvedValue({ ok: false, error: "stale" }),
    );
    await act(async () => button("Delete").click());
    expect(onClose).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "stale",
    );
  });

  it("shows a labelled task as points with the chart", () => {
    render(
      undefined,
      parseTodos("- [ ] Today it waits. Change: go.\n").todos[0],
    );
    expect(
      container.querySelector('[data-testid="task-chart"]'),
    ).not.toBeNull();
    expect(
      container
        .querySelector('[data-testid="todo-view"]')
        ?.classList.contains("@container"),
    ).toBe(true);
  });

  it("dims a done task's labels", () => {
    render(
      undefined,
      parseTodos("- [x] Today it waits. Change: go.\n").todos[0],
    );
    const labels = [
      ...container.querySelectorAll('[data-testid="task-label"]'),
    ];
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label.classList.contains("text-ink-dim")).toBe(true);
    }
    const chart = container.querySelector('[data-testid="task-chart"]');
    expect(chart).not.toBeNull();
    expect(chart?.closest(".line-through")).not.toBeNull();
  });

  describe("content height", () => {
    let observers: { cb: () => void; disconnect: ReturnType<typeof vi.fn> }[];
    let textHeight: number;
    const mount = (
      onContentHeight: (px: number) => void,
      title: string | null = null,
    ) =>
      act(() =>
        root.render(
          <TodoView
            todo={todo}
            title={title}
            project="JARVIS"
            colors={{}}
            onOp={vi.fn()}
            onEdit={vi.fn()}
            onClose={vi.fn()}
            onContentHeight={onContentHeight}
          />,
        ),
      );

    beforeEach(() => {
      observers = [];
      textHeight = 100;
      vi.stubGlobal(
        "ResizeObserver",
        class {
          disconnect = vi.fn();
          constructor(cb: () => void) {
            observers.push({ cb, disconnect: this.disconnect });
          }
          observe = vi.fn();
        },
      );
      vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
        () => textHeight,
      );
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
        20,
      );
      vi.spyOn(window, "getComputedStyle").mockReturnValue({
        rowGap: "8px",
        paddingTop: "8px",
        paddingBottom: "10px",
      } as CSSStyleDeclaration);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    // text 100 + chips 20 + buttons 20 + 2 gaps 16 + padding 18
    it("reports the height nothing scrolls at, once", () => {
      const report = vi.fn();
      mount(report);
      expect(report).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith(174);
    });

    it("counts the title, and reports again when the title changes", () => {
      const report = vi.fn();
      mount(report, "Ring");
      expect(report).toHaveBeenLastCalledWith(202);
      mount(report, null);
      expect(report).toHaveBeenLastCalledWith(174);
    });

    it("stays quiet when the observer fires with the same size", () => {
      const report = vi.fn();
      mount(report);
      act(() => observers[0].cb());
      expect(report).toHaveBeenCalledTimes(1);
    });

    it("reports a new size", () => {
      const report = vi.fn();
      mount(report);
      textHeight = 160;
      act(() => observers[0].cb());
      expect(report).toHaveBeenLastCalledWith(234);
    });

    it("disconnects on unmount", () => {
      mount(vi.fn());
      const { disconnect } = observers[0];
      act(() => root.render(<div />));
      expect(disconnect).toHaveBeenCalled();
    });

    it("reports once without ResizeObserver", () => {
      vi.stubGlobal("ResizeObserver", undefined);
      const report = vi.fn();
      mount(report);
      expect(report).toHaveBeenCalledTimes(1);
    });
  });
});

describe("TodoView checks", () => {
  it("lists the task's checks", () => {
    render(
      undefined,
      parseTodos("- [ ] Ship it\n  - [ ] one\n  - [x] two\n").todos[0],
    );
    const items = [...container.querySelectorAll('[data-testid="todo-check"]')];
    expect(items.map((e) => e.textContent)).toEqual(["one", "two"]);
    expect(items[1].className).toContain("line-through");
  });
});
