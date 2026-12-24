// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import TodoPanel, { type TodoMode } from "../../src/renderer/todos/TodoPanel";
import type { Todo, TodoList } from "../../src/shared/types";
import { parseTodos } from "../../src/main/todos";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom lays nothing out and has no scrollIntoView
const scrollIntoView = vi.fn();
HTMLElement.prototype.scrollIntoView = scrollIntoView;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  scrollIntoView.mockClear();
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

const onModeSpy = vi.fn();
// the panel's owner holds the mode
function Held(
  props: Omit<React.ComponentProps<typeof TodoPanel>, "mode" | "onMode">,
) {
  const [mode, setMode] = React.useState<TodoMode>("list");
  return (
    <TodoPanel
      {...props}
      mode={mode}
      onMode={(next) => {
        onModeSpy(next);
        setMode(next);
      }}
    />
  );
}

const FILE =
  "# Todo\n" +
  "- [ ] Fix the ring snap @JARVIS 2026-09-27\n" +
  "- [ ] Call the bank 2026-09-26\n" +
  "- [ ] Ship v0.5.1 @JARVIS 2026-09-25\n" +
  "- [x] Ship v0.5.0 @JARVIS 2026-09-20\n" +
  "- [/] Add the Working tab @JARVIS 2026-10-24\n";
const list: TodoList = parseTodos(FILE);

const ok = () => vi.fn().mockResolvedValue({ ok: true });
const onNew = vi.fn();
const onEdit = vi.fn();
const onView = vi.fn();
beforeEach(() => {
  onNew.mockClear();
  onEdit.mockClear();
  onView.mockClear();
  onModeSpy.mockClear();
});
const render = (
  onOp = ok(),
  todos: TodoList = list,
  editing: Todo | null = null,
) => {
  act(() =>
    root.render(
      <Held
        list={todos}
        projects={["JARVIS", "AeroGraph"]}
        editing={editing}
        onOp={onOp}
        onNew={onNew}
        onEdit={onEdit}
        onView={onView}
      />,
    ),
  );
  return onOp;
};
const $ = (sel: string) => container.querySelector(sel) as HTMLElement;
const $$ = (sel: string) =>
  [...container.querySelectorAll(sel)] as HTMLElement[];
const rows = () => $$('[data-testid="todo-row"]');
const renderWith = (props: Partial<React.ComponentProps<typeof TodoPanel>>) =>
  act(() =>
    root.render(
      <Held
        list={list}
        projects={["JARVIS"]}
        onOp={ok()}
        onNew={onNew}
        onEdit={onEdit}
        {...props}
      />,
    ),
  );

describe("TodoPanel titles", () => {
  const mount = (file: string, chart = {}) =>
    act(() =>
      root.render(
        <Held
          list={parseTodos(file)}
          projects={["JARVIS"]}
          onOp={ok()}
          onNew={onNew}
          onEdit={onEdit}
          chart={chart}
        />,
      ),
    );
  const title = () => $('[data-testid="todo-title"]');
  const text = () => $('[data-testid="todo-text"]');

  it("shows a title over the full text and labels the box with the text", () => {
    mount("- [ ] **Ring** Fix the ring snap @JARVIS\n");
    expect(title().textContent).toBe("Ring");
    expect(text().textContent).toBe("Fix the ring snap");
    expect($('input[type="checkbox"]').getAttribute("aria-label")).toBe(
      "Done: Fix the ring snap",
    );
  });

  it("shows only the text of a task with no title", () => {
    mount("- [ ] Fix the ring snap @JARVIS\n");
    expect(title()).toBeNull();
    expect(text().textContent).toBe("Fix the ring snap");
  });

  it("takes a title from the chart", () => {
    mount("- [ ] Fix the ring snap @JARVIS\n", {
      jarvis: {
        groups: [],
        tasks: [
          {
            text: "Fix the ring snap",
            title: "Ring snap",
            size: "low",
            group: null,
          },
        ],
        links: [],
      },
    });
    expect(title().textContent).toBe("Ring snap");
  });
});

describe("TodoPanel content height", () => {
  // jsdom lays nothing out: a section is 10px plus 20px per row
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return (
          10 + 20 * this.querySelectorAll('[data-testid="todo-row"]').length
        );
      },
    );
  });
  afterEach(() => vi.restoreAllMocks());
  const mount = (todos: TodoList, onContentHeight: (px: number) => void) =>
    act(() =>
      root.render(
        <Held
          list={todos}
          projects={[]}
          onOp={ok()}
          onNew={onNew}
          onEdit={onEdit}
          onContentHeight={onContentHeight}
        />,
      ),
    );

  it("reports a smaller height when a task is removed", () => {
    const report = vi.fn();
    mount(parseTodos("- [ ] a\n- [ ] b\n- [ ] c\n"), report);
    const first = report.mock.calls.at(0)![0];
    mount(parseTodos("- [ ] a\n"), report);
    expect(report.mock.calls.at(-1)![0]).toBeLessThan(first);
  });

  it("reports room under the last row for the + button", () => {
    const report = vi.fn();
    mount(parseTodos("- [ ] a\n"), report);
    // the view switch is 10, TO DO 10 + 20, WORKING and DONE 10 each, plus the
    // 40px clearance
    expect(report.mock.calls.at(-1)![0]).toBe(100);
  });

  it("reports a larger height when DONE unfolds", () => {
    const report = vi.fn();
    mount(parseTodos("- [ ] a\n- [x] b\n- [x] c\n"), report);
    const folded = report.mock.calls.at(-1)![0];
    act(() => ($('[data-testid="todo-done"] button') as HTMLElement).click());
    expect(report.mock.calls.at(-1)![0]).toBeGreaterThan(folded);
  });

  it("reports nothing new when only the owner's callback changes", () => {
    mount(list, vi.fn());
    const afterResize = vi.fn();
    mount(list, afterResize);
    expect(afterResize).not.toHaveBeenCalled();
  });
});

describe("TodoPanel", () => {
  it("shows open tasks grouped by project, with counts and ages", () => {
    render();
    expect($('[data-testid="todo-open"]').textContent).toContain("TO DO (3)");
    const groups = $$('[data-testid="todo-open"] [data-testid="todo-group"]');
    expect(
      groups.map(
        (g) => g.querySelector('[data-testid="todo-group-name"]')?.textContent,
      ),
    ).toEqual(["JARVIS", "Personal"]);
    expect(groups[0].textContent).toContain("2");
    expect(rows()[0].textContent).toContain("Fix the ring snap");
    // the age reads relative; the exact created date is its tooltip
    expect(rows()[0].querySelector('[title="2026-09-27"]')).not.toBeNull();
  });

  it("numbers each row per group and puts the date last, after the icons", () => {
    render();
    const parts = (r: HTMLElement) =>
      [...r.children].map((c) => c.getAttribute("title") ?? c.tagName);
    expect(rows().map((r) => r.firstElementChild?.textContent)).toEqual([
      "1.",
      "2.",
      "1.",
      "1.",
    ]);
    expect(parts(rows()[0])).toEqual([
      "SPAN",
      "INPUT",
      "SPAN",
      "Start working",
      "Edit",
      "Delete",
      "No size yet",
      "2026-09-27",
    ]);
  });

  it("takes the icons out of the layout until the row is hovered or focused", () => {
    render();
    for (const title of ["Start working", "Edit", "Delete"]) {
      const icon = $(`[data-testid="todo-row"] [title="${title}"]`);
      expect(icon.classList).toContain("hidden");
      expect(icon.classList).toContain("group-hover:inline-block");
      expect(icon.classList).toContain("group-focus-within:inline-block");
    }
  });

  it("colours a workspace header and opens that workspace from it", () => {
    const onOpenProject = vi.fn();
    act(() =>
      root.render(
        <Held
          list={list}
          projects={["JARVIS", "AeroGraph"]}
          colors={{ JARVIS: "#8b7cf6" }}
          onOp={ok()}
          onNew={onNew}
          onEdit={onEdit}
          onOpenProject={onOpenProject}
        />,
      ),
    );
    const [jarvis, personal] = $$(
      '[data-testid="todo-open"] [data-testid="todo-group"]',
    );
    expect(jarvis.innerHTML).toContain("#8b7cf6");
    act(() =>
      (jarvis.querySelector('[title="Open JARVIS"]') as HTMLElement).click(),
    );
    expect(onOpenProject).toHaveBeenCalledWith("JARVIS");
    // Personal is no workspace, so it has nothing to open
    expect(personal.querySelector("[title^='Open']")).toBeNull();
  });

  it("folds Done by default and unfolds it on click", () => {
    render();
    const done = $('[data-testid="todo-done"]');
    expect(done.textContent).toContain("DONE (1)");
    expect(done.querySelectorAll('[data-testid="todo-row"]')).toHaveLength(0);
    act(() => (done.querySelector("button") as HTMLElement).click());
    expect(done.querySelectorAll('[data-testid="todo-row"]')).toHaveLength(1);
  });

  it("ticks a task with its line and raw text", () => {
    const onOp = render();
    act(() => (rows()[0].querySelector("input") as HTMLElement).click());
    expect(onOp).toHaveBeenCalledWith({
      kind: "toggle",
      line: 1,
      raw: "- [ ] Fix the ring snap @JARVIS 2026-09-27",
    });
  });

  it("deletes a task", () => {
    const onOp = render();
    act(() => $$('[data-testid="todo-row"] [title="Delete"]')[1].click());
    expect(onOp).toHaveBeenCalledWith({
      kind: "delete",
      line: 3,
      raw: "- [ ] Ship v0.5.1 @JARVIS 2026-09-25",
    });
  });

  it("asks for the composer from the + button and from N", () => {
    render();
    act(() => ($('[title="New task (N)"]') as HTMLElement).click());
    expect(onNew).toHaveBeenCalledTimes(1);
    const checkbox = rows()[0].querySelector("input") as HTMLElement;
    // a ticked checkbox keeps focus, and N must still work from there
    act(() => {
      checkbox.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", bubbles: true }),
      );
    });
    expect(onNew).toHaveBeenCalledTimes(2);
  });

  it("asks for an edit with the task and its project's chip", () => {
    render();
    act(() => $$('[data-testid="todo-row"] [title="Edit"]')[0].click());
    expect(onEdit).toHaveBeenCalledWith(list.todos[0], "JARVIS");
    act(() => $$('[data-testid="todo-row"] [title="Edit"]')[2].click()); // grouped: row 3 is Personal
    expect(onEdit).toHaveBeenLastCalledWith(list.todos[1], "");
  });

  it("asks for the view on a row double-click, never the composer", () => {
    render();
    const dbl = (el: Element) =>
      act(() => {
        el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
    dbl(rows()[0].querySelector("span") as Element);
    expect(onView).toHaveBeenCalledWith(list.todos[0], "JARVIS");
    expect(onEdit).not.toHaveBeenCalled();
    // a double-click on the checkbox is two ticks, not a view
    dbl(rows()[1].querySelector("input") as Element);
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it("lights the row the composer is editing", () => {
    render(ok(), list, list.todos[2]);
    const lit = rows().filter((r) => r.className.includes("bg-accent/10"));
    expect(lit.map((r) => r.textContent)).toEqual([
      expect.stringContaining("Ship v0.5.1"),
    ]);
  });

  it("shows why a tick was refused", async () => {
    render(vi.fn().mockResolvedValue({ ok: false, error: "stale" }));
    await act(async () =>
      (rows()[0].querySelector("input") as HTMLElement).click(),
    );
    expect($('[data-testid="todo-error"]').textContent).toBe(
      "Not saved: stale",
    );
  });

  it("scrolls a refusal into view", async () => {
    render(vi.fn().mockResolvedValue({ ok: false, error: "stale" }));
    expect(scrollIntoView).not.toHaveBeenCalled();
    await act(async () =>
      (rows()[0].querySelector("input") as HTMLElement).click(),
    );
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(
      $('[data-testid="todo-error"]'),
    );
  });

  const drag = (from: HTMLElement, to: HTMLElement) =>
    act(() => {
      from.dispatchEvent(new Event("dragstart", { bubbles: true }));
      to.dispatchEvent(
        new Event("dragover", { bubbles: true, cancelable: true }),
      );
      to.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    });

  it("drags a row onto another row of the same project", () => {
    const onOp = render();
    const [first, second] = rows(); // both JARVIS, lines 1 and 3
    drag(second, first);
    expect(onOp).toHaveBeenCalledWith({
      kind: "move",
      line: 3,
      raw: "- [ ] Ship v0.5.1 @JARVIS 2026-09-25",
      toLine: 1,
      toRaw: "- [ ] Fix the ring snap @JARVIS 2026-09-27",
    });
  });

  it("refuses a drop into another project", () => {
    const onOp = render();
    const personal = rows().find((r) =>
      r.textContent?.includes("Call the bank"),
    )!;
    drag(rows()[0], personal);
    expect(onOp).not.toHaveBeenCalled();
  });

  it("clears dragged state on dragend outside a drop target", () => {
    const onOp = render();
    const [first, second] = rows();
    act(() => {
      second.dispatchEvent(new Event("dragstart", { bubbles: true }));
      second.dispatchEvent(new Event("dragend", { bubbles: true }));
      first.dispatchEvent(
        new Event("drop", { bubbles: true, cancelable: true }),
      );
    });
    expect(onOp).not.toHaveBeenCalled();
  });

  it("shows TO DO, WORKING and DONE in that order, working unfolded", () => {
    render();
    const titles = $$("section > button").map((b) => b.textContent);
    expect(titles).toEqual(["▾ TO DO (3)", "▾ WORKING (1)", "▸ DONE (1)"]);
    expect($('[data-testid="todo-working"]').textContent).toContain(
      "Add the Working tab",
    );
    expect($('[data-testid="todo-open"]').textContent).not.toContain(
      "Add the Working tab",
    );
  });

  it("moves a row to working and back with its line and raw", () => {
    const onOp = render();
    const open = rows().find((r) => r.textContent?.includes("Fix the ring"))!;
    act(() =>
      (open.querySelector("[title='Start working']") as HTMLElement).click(),
    );
    expect(onOp).toHaveBeenLastCalledWith({
      kind: "work",
      line: 1,
      raw: "- [ ] Fix the ring snap @JARVIS 2026-09-27",
    });
    const working = rows().find((r) =>
      r.textContent?.includes("Add the Working tab"),
    )!;
    expect(working.querySelector("[title='Start working']")).toBeNull();
    act(() =>
      (working.querySelector("[title='Back to to do']") as HTMLElement).click(),
    );
    expect(onOp).toHaveBeenLastCalledWith({
      kind: "work",
      line: 5,
      raw: "- [/] Add the Working tab @JARVIS 2026-10-24",
    });
  });

  it("has no working button on a done row", () => {
    render();
    act(() => ($('[data-testid="todo-done"] > button') as HTMLElement).click());
    const done = $('[data-testid="todo-done"] [data-testid="todo-row"]');
    expect(done.querySelector("[title='Start working']")).toBeNull();
    expect(done.querySelector("[title='Back to to do']")).toBeNull();
  });

  it("refuses a drop of a working row onto a TO DO row of the same project", () => {
    const onOp = render();
    const working = rows().find((r) =>
      r.textContent?.includes("Add the Working tab"),
    )!;
    drag(working, rows()[0]);
    expect(onOp).not.toHaveBeenCalled();
  });
});

describe("TodoPanel checks", () => {
  const withChecks = parseTodos(
    "- [ ] Ship it 2026-09-27\n  - [ ] one\n  - [x] two\n",
  );
  const box = (label: string) =>
    container.querySelector(
      `input[aria-label="${label}"]`,
    ) as HTMLInputElement | null;

  it("shows checks under their task and ticks one", () => {
    const onOp = ok();
    render(onOp, withChecks);
    const one = box("Check: one")!;
    expect(one.checked).toBe(false);
    expect(box("Check: two")!.checked).toBe(true);
    act(() => one.click());
    expect(onOp).toHaveBeenCalledWith({
      kind: "check",
      line: 1,
      raw: "  - [ ] one",
    });
  });

  it("shows the check count", () => {
    render(ok(), withChecks);
    expect(
      container.querySelector('[data-testid="todo-row"]')!.textContent,
    ).toContain("1/2");
  });

  it("double-clicking a check does not open the task view", () => {
    render(ok(), withChecks);
    const text = [
      ...container.querySelectorAll('[data-testid="todo-check"] span'),
    ].find((e) => e.textContent === "one")!;
    act(() => {
      text.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onView).not.toHaveBeenCalled();
  });
});

describe("TodoPanel proposals", () => {
  const proposal = {
    id: "p1",
    workspaceId: "ws-jarvis",
    workspace: "JARVIS",
    tab: "main",
    text: "Show closed tabs in Fleet view",
    proposedAt: 0,
  };
  const renderWith = (onAnswerProposal: any) =>
    act(() =>
      root.render(
        <Held
          list={list}
          projects={["JARVIS"]}
          onOp={ok()}
          onNew={onNew}
          onEdit={onEdit}
          proposals={[proposal]}
          onAnswerProposal={onAnswerProposal}
        />,
      ),
    );
  const add = () => $('[data-testid="proposal-add"]') as HTMLButtonElement;

  it("shows the section above TO DO", () => {
    renderWith(vi.fn().mockResolvedValue({ ok: true }));
    const text = container.textContent!;
    expect(text).toContain("PROPOSED");
    expect(text.indexOf("PROPOSED")).toBeLessThan(text.indexOf("TO DO"));
  });

  it("a refused answer shows its error under the card", async () => {
    renderWith(vi.fn().mockResolvedValue({ ok: false, error: "duplicate" }));
    await act(async () => add().click());
    expect(container.textContent).toContain("duplicate");
    expect(add().disabled).toBe(false);
  });

  it("a rejected answer re-enables the buttons and says the app is unreachable", async () => {
    let reject!: (e: unknown) => void;
    const onAnswer = vi.fn(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    renderWith(onAnswer);
    act(() => add().click());
    expect(onAnswer).toHaveBeenCalledWith("p1", true);
    expect(add().disabled).toBe(true);
    await act(async () => reject(new Error("ipc gone")));
    expect(add().disabled).toBe(false);
    expect(container.textContent).toContain("could not reach the app");
  });
});

describe("TodoPanel chart view", () => {
  const press = (label: string) =>
    act(() =>
      $$("button")
        .find((b) => b.textContent === label)!
        .click(),
    );
  const sections = () => $$("section[data-testid^='todo-']");
  const chartCards = () => $$('[data-testid="chart-card"]');
  it("opens on the list", () => {
    render();
    expect($('[data-testid="todo-open"]')).not.toBeNull();
    expect(chartCards()).toHaveLength(0);
  });

  it("swaps the sections for the chart and back", () => {
    render();
    press("Chart");
    expect(onModeSpy).toHaveBeenCalledWith("chart");
    expect(chartCards().length).toBeGreaterThan(0);
    expect(sections()).toHaveLength(0);
    press("List");
    expect(chartCards()).toHaveLength(0);
    expect(sections()).toHaveLength(3);
  });

  it("keeps the proposed tasks in both views", () => {
    renderWith({
      proposals: [
        {
          id: "p1",
          workspaceId: "ws-jarvis",
          workspace: "JARVIS",
          tab: "main",
          text: "Show closed tabs in Fleet view",
          proposedAt: 0,
        },
      ],
    });
    expect(container.textContent).toContain("PROPOSED");
    press("Chart");
    expect(container.textContent).toContain("PROPOSED");
  });

  it("asks for the view on a chart double-click", () => {
    render();
    press("Chart");
    act(() => {
      $$('[data-testid="chart-task"]')[0].dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true }),
      );
    });
    expect(onView).toHaveBeenCalledWith(list.todos[0], "JARVIS");
  });

  it("draws the chart it is given", () => {
    renderWith({
      chart: {
        jarvis: {
          groups: [{ label: "Release", reason: "Blocks the rest" }],
          tasks: [
            {
              text: "Ship v0.5.1",
              title: "Release build",
              size: "low",
              group: "Release",
            },
          ],
          links: [],
        },
      },
    });
    press("Chart");
    expect(chartCards()[0].textContent).toContain("Release build");
  });
});

describe("TodoPanel sizes", () => {
  const mark = (row: HTMLElement) => row.querySelector('[role="img"]');
  const sized = {
    jarvis: {
      groups: [],
      tasks: ["Open one", "Busy one", "Done one"].map((text) => ({
        text,
        title: text,
        size: "mid" as const,
        group: null,
      })),
      links: [],
    },
  };

  it("marks open and working project tasks, never done or Personal ones", () => {
    renderWith({
      list: parseTodos(
        "- [ ] Open one @JARVIS\n- [ ] Unsized one @JARVIS\n- [ ] Errand\n" +
          "- [/] Busy one @JARVIS\n- [x] Done one @JARVIS\n",
      ),
      chart: sized,
    });
    act(() =>
      $$("button")
        .find((b) => b.textContent?.includes("DONE"))!
        .click(),
    );
    const label = (text: string) =>
      mark(rows().find((r) => r.textContent!.includes(text))!)?.getAttribute(
        "aria-label",
      );
    expect(label("Open one")).toBe("Size: mid");
    expect(label("Unsized one")).toBe("No size yet");
    expect(label("Busy one")).toBe("Size: mid");
    expect(label("Done one")).toBeUndefined();
    expect(label("Errand")).toBeUndefined();
  });

  it("puts the mark after the check count and keeps the age slot without a date", () => {
    renderWith({
      list: parseTodos("- [ ] Open one @JARVIS\n  - [x] a\n  - [ ] b\n"),
      chart: sized,
    });
    const [count, size, age] = [...rows()[0].children].slice(-3);
    expect(count.textContent).toBe("1/2");
    expect(size).toBe(mark(rows()[0]));
    expect(age.className).toContain("w-8");
    expect(age.textContent).toBe("");
  });
});
