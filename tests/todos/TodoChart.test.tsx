// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import TodoChart from "../../src/renderer/todos/TodoChart";
import type { Todo, TodoChart as TodoChartData } from "../../src/shared/types";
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

const $ = (sel: string) => container.querySelector(sel) as HTMLElement | null;
const $$ = (sel: string) =>
  [...container.querySelectorAll(sel)] as HTMLElement[];
const cards = () => $$('[data-testid="chart-card"]');
const tasks = () => $$('[data-testid="chart-task"]');
const headings = () => $$('[data-testid="box-heading"]');
const click = (el: HTMLElement) => act(() => el.click());
const press = (el: HTMLElement, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const dimmed = () => cards().map((c) => c.classList.contains("opacity-60"));
const pressed = () => cards().map((c) => c.getAttribute("aria-pressed"));
const paths = () => [...container.querySelectorAll("svg path")];
const strokes = () => paths().map((p) => p.getAttribute("class"));
const arrows = () =>
  [...container.querySelectorAll("svg polygon")].map((p) =>
    p.getAttribute("class"),
  );
const withClass = (name: string) =>
  cards().map((c) => c.classList.contains(name));
const area = () => cards()[0].closest(".w-max") as HTMLElement;

/** A project of open tasks, one per line. */
const open = (...texts: string[]) =>
  parseTodos(texts.map((t) => `- [ ] ${t} @JARVIS\n`).join("")).todos;

/** Group label to task texts; each task's title is its text. */
const grouped = (
  groups: Record<string, string[]>,
  links: TodoChartData[string]["links"] = [],
): TodoChartData => ({
  jarvis: {
    groups: Object.keys(groups).map((label) => ({
      label,
      reason: `why ${label}`,
    })),
    tasks: Object.entries(groups).flatMap(([group, texts]) =>
      texts.map((text) => ({ text, title: text, size: "low" as const, group })),
    ),
    links,
  },
});

const same = (from: string, to: string, why = "w") => ({
  from,
  to,
  kind: "same-code" as const,
  why,
});

/** One project whose tasks share a group. */
const oneGroup = (
  titles: Record<string, string>,
  links: TodoChartData[string]["links"] = [],
): TodoChartData => ({
  jarvis: {
    groups: [{ label: "g", reason: "Together" }],
    tasks: Object.entries(titles).map(([text, title]) => ({
      text,
      title,
      size: "low" as const,
      group: "g",
    })),
    links,
  },
});

function renderChart(
  todos: Todo[],
  chart: TodoChartData = {},
  {
    projects = ["JARVIS"],
    colors = { JARVIS: "#8b7cf6" },
    onView,
    onOpenProject,
  }: {
    projects?: string[];
    colors?: Record<string, string>;
    onView?: (todo: Todo) => void;
    onOpenProject?: (name: string) => void;
  } = {},
) {
  act(() =>
    root.render(
      <TodoChart
        todos={todos}
        projects={projects}
        colors={colors}
        chart={chart}
        onView={onView}
        onOpenProject={onOpenProject}
      />,
    ),
  );
}

describe("TodoChart", () => {
  it("hides Done and Personal tasks and marks a working task with a play arrow", () => {
    const list = parseTodos(
      "- [ ] Open task @JARVIS\n" +
        "- [/] Active task @JARVIS\n" +
        "- [x] Done task @JARVIS\n" +
        "- [ ] Personal errand\n",
    );

    renderChart(list.todos);

    const visible = tasks();
    expect(visible).toHaveLength(2);
    expect(container.textContent).not.toContain("Done task");
    expect(container.textContent).not.toContain("Personal errand");
    expect(visible[0].textContent).not.toContain("▶");
    expect(visible[1].textContent).toContain("▶");
    expect(visible[1].textContent).toContain("Active task");
  });

  it("reads the chart for a spaced project name from its lower-cased projectKey", () => {
    const list = parseTodos("- [ ] Fix splash screen @My-App\n");
    const chart: TodoChartData = {
      "my-app": {
        groups: [{ label: "boot", reason: "Startup issue" }],
        tasks: [
          {
            text: "Fix splash screen",
            title: "Splash fix",
            size: "low",
            group: "boot",
          },
        ],
        links: [],
      },
    };
    const onOpenProject = vi.fn();

    renderChart(list.todos, chart, {
      projects: ["My App"],
      colors: { "My App": "#7cc6fe" },
      onOpenProject,
    });

    expect($('[data-testid="todo-group-name"]')?.textContent).toBe("My App");
    expect(cards()[0].textContent).toContain("Splash fix");
    expect(
      tasks()[0].querySelector('[role="img"]')!.getAttribute("aria-label"),
    ).toBe("Size: low");

    act(() => ($('[title="Open My App"]') as HTMLElement).click());
    expect(onOpenProject).toHaveBeenCalledWith("My App");
  });

  it("shows the title, or the full text without one", () => {
    const list = parseTodos(
      "- [ ] Own title wins @JARVIS\n" +
        "- [ ] Chart title next @JARVIS\n" +
        "- [ ] No title at all @JARVIS\n",
    );
    const todos = [
      { ...list.todos[0], title: "Typed title" },
      list.todos[1],
      list.todos[2],
    ];

    renderChart(
      todos,
      oneGroup({
        "Own title wins": "Sized title",
        "Chart title next": "Charted",
      }),
    );

    expect(tasks()[0].textContent).toContain("Typed title");
    expect(tasks()[0].textContent).not.toContain("Sized title");
    expect(tasks()[1].textContent).toContain("Charted");
    expect(tasks()[1].textContent).not.toContain("Chart title next");
    expect(tasks()[2].textContent).toContain("No title at all");
  });

  it("heads the steps and says what a group waits for", () => {
    renderChart(
      open("Task A", "Task B", "Task C"),
      grouped({ a: ["Task A"], b: ["Task B"], c: ["Task C"] }, [
        same("Task A", "Task B", "both edit x"),
        same("Task A", "Task B", "both edit y"),
      ]),
    );

    expect(container.textContent).toContain("Step 1");
    expect(container.textContent).toContain("can start first");
    expect(container.textContent).toContain("after step 1 is merged");
    expect(headings().map((h) => h.textContent)).toEqual([
      "1. a",
      "2. b",
      "3. c",
    ]);
    expect(cards()[1].textContent).toContain(
      "After a: both edit x; both edit y",
    );
    expect(container.textContent).toContain("Any time");
    expect(container.textContent).toContain(
      "These wait for nothing except a free tab.",
    );
  });

  it("shows only New for a project that was never planned", () => {
    renderChart(open("Fresh"));

    expect(cards()).toHaveLength(1);
    expect(cards()[0].textContent).toContain("New");
    expect(container.textContent).not.toContain("Any time");
    expect(container.textContent).not.toContain("Step 1");
  });

  it("heads a New box below the steps with Any time", () => {
    renderChart(
      open("Task A", "Task B", "Fresh"),
      grouped({ a: ["Task A"], b: ["Task B"] }, [same("Task A", "Task B")]),
    );

    expect(headings().map((h) => h.textContent)).toEqual([
      "1. a",
      "2. b",
      "New",
    ]);
    expect(container.textContent).toContain("Any time");
    expect(container.textContent).toContain(
      "These wait for nothing except a free tab.",
    );
  });

  it("marks sizes without words", () => {
    const chart = grouped({ a: ["Task A"] });
    chart.jarvis.tasks[0].size = "mid";
    renderChart(open("Task A", "Task B"), chart);

    expect(
      tasks().map((t) =>
        t.querySelector('[role="img"]')!.getAttribute("aria-label"),
      ),
    ).toEqual(["Size: mid", "No size yet"]);
    expect(container.textContent).not.toMatch(/\b(low|mid|hard|not sized)\b/);
  });

  it("lights a box, its lines and linked boxes, dims the rest, and clears on the second click", () => {
    const onView = vi.fn();
    renderChart(
      open("Task A", "Task B", "Task C", "Task D"),
      grouped({ a: ["Task A"], b: ["Task B"], c: ["Task C"], d: ["Task D"] }, [
        same("Task A", "Task B"),
        same("Task C", "Task D"),
      ]),
      { onView },
    );
    // step 1 holds a and c, step 2 holds b and d
    const b = () => cards()[2];
    const expectSelected = () => {
      expect(pressed()).toEqual(["false", "false", "true", "false"]);
      expect(dimmed()).toEqual([false, true, false, true]);
      expect(withClass("border-accent")).toEqual([true, false, true, false]);
      expect(withClass("bg-accent/10")).toEqual([false, false, true, false]);
      expect(withClass("hover:bg-edge/30")).toEqual([true, true, false, true]);
      // the lit line paints last, above the dim one
      expect(strokes()).toEqual(["stroke-ink-dim", "stroke-accent"]);
      expect(arrows()).toEqual(["fill-ink-dim", "fill-accent"]);
    };
    const expectClear = () => {
      expect(pressed()).toEqual(["false", "false", "false", "false"]);
      expect(dimmed()).toEqual([false, false, false, false]);
      expect(strokes()).toEqual(["stroke-ink-dim", "stroke-ink-dim"]);
      expect(arrows()).toEqual(["fill-ink-dim", "fill-ink-dim"]);
    };

    expectClear();
    click(b());
    expectSelected();
    click(b());
    expectClear();
    for (const key of ["Enter", " "]) {
      press(b(), key);
      expectSelected();
      press(b(), key);
      expectClear();
    }
    expect(onView).not.toHaveBeenCalled();
  });

  it("does not select a box with no link", () => {
    renderChart(
      open("Task A", "Task B", "Task C"),
      grouped({ a: ["Task A"], b: ["Task B"], c: ["Task C"] }, [
        same("Task A", "Task B"),
      ]),
    );
    const c = cards()[2];

    expect(c.hasAttribute("role")).toBe(false);
    expect(c.hasAttribute("tabindex")).toBe(false);
    expect(withClass("hover:bg-edge/30")).toEqual([true, true, false]);
    click(c);
    expect(dimmed()).toEqual([false, false, false]);
  });

  it("keeps a selection inside its project", () => {
    const chart = grouped({ a: ["Task A"], b: ["Task B"] }, [
      same("Task A", "Task B"),
    ]);
    renderChart(
      parseTodos(
        "- [ ] Task A @JARVIS\n- [ ] Task B @JARVIS\n" +
          "- [ ] Task A @AeroGraph\n- [ ] Task B @AeroGraph\n",
      ).todos,
      { ...chart, aerograph: chart.jarvis },
      { projects: ["JARVIS", "AeroGraph"] },
    );

    click(cards()[0]);

    expect(pressed()).toEqual(["true", "false", "false", "false"]);
    expect(dimmed()).toEqual([false, false, true, true]);
    expect(strokes()).toEqual(["stroke-accent", "stroke-ink-dim"]);
  });

  it("keeps the selection when a task above goes", () => {
    const chart = grouped({ a: ["Goes"], b: ["Task B"], c: ["Task C"] }, [
      same("Task B", "Task C"),
    ]);
    renderChart(open("Goes", "Task B", "Task C"), chart);
    click(cards()[1]);
    expect(pressed()).toEqual(["false", "true", null]);

    renderChart(open("Task B", "Task C"), chart);

    expect(headings().map((h) => h.textContent)).toEqual(["1. b", "2. c"]);
    expect(pressed()).toEqual(["false", "true"]);
  });

  it("dims nothing once the selected box has no link left", () => {
    const chart = grouped({ a: ["Task A"], b: ["Task B"] }, [
      same("Task A", "Task B"),
    ]);
    renderChart(open("Task A", "Task B"), chart);
    click(cards()[1]);

    renderChart(open("Task B"), chart);

    expect(dimmed()).toEqual([false]);
    expect(cards()[0].classList.contains("border-accent")).toBe(false);
  });

  it("opens a task on double click", () => {
    const todos = open("Task A", "Task B");
    const onView = vi.fn();
    renderChart(todos, grouped({ a: ["Task A", "Task B"] }), { onView });

    act(() => {
      tasks()[1].dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });

    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith(todos[1]);
  });

  it("lists the full text and every link in the tooltip", () => {
    const list = parseTodos(
      "- [ ] Full text @JARVIS\n" +
        "- [ ] Ring work @JARVIS\n" +
        "- [ ] Sound work @JARVIS\n",
    );
    renderChart(
      list.todos,
      oneGroup(
        { "Full text": "Short", "Ring work": "Ring", "Sound work": "Sound" },
        [
          {
            from: "Full text",
            to: "Ring work",
            kind: "same-code",
            why: "both change A",
          },
          {
            from: "Sound work",
            to: "Full text",
            kind: "waits",
            why: "needs B",
          },
        ],
      ),
    );

    expect(tasks().map((t) => t.getAttribute("title"))).toEqual([
      "Full text\nSame code as Ring: both change A\nWaits for Sound: needs B",
      "Ring work\nSame code as Short: both change A",
      "Sound work\nNeeded by Short: needs B",
    ]);
  });

  it("shows the group's reason on its heading", () => {
    renderChart(open("Task A"), grouped({ a: ["Task A"] }));
    expect(headings()[0].getAttribute("title")).toBe("why a");
  });

  it("names a single linked task once", () => {
    const chart = grouped({ a: ["Task A"] }, [same("Task A", "Loose one")]);
    renderChart(open("Task A", "Loose one"), chart);

    const box = cards()[1];
    expect(box.querySelector('[data-testid="box-heading"]')).toBeNull();
    expect(box.textContent!.split("Loose one")).toHaveLength(2);
    expect(box.textContent).toContain("After a: w");
  });

  it("draws every step past the third", () => {
    renderChart(
      open("Task A", "Task B", "Task C", "Task D"),
      grouped({ a: ["Task A"], b: ["Task B"], c: ["Task C"], d: ["Task D"] }, [
        same("Task A", "Task B"),
        same("Task B", "Task C"),
        same("Task C", "Task D"),
      ]),
    );

    expect(container.textContent!.match(/Step \d/g)).toEqual([
      "Step 1",
      "Step 2",
      "Step 3",
      "Step 4",
    ]);
    expect(paths()).toHaveLength(3);
    expect(area()).not.toBeNull();
  });

  it("widens a gap that holds many lines", () => {
    const firsts = ["T1", "T2", "T3", "T4", "T5"];
    const groups = {
      ...Object.fromEntries(firsts.map((t) => [`g${t}`, [t]])),
      last: ["Last"],
    };
    const todos = open(...firsts, "Last");

    renderChart(
      todos,
      grouped(
        groups,
        firsts.map((t) => same(t, "Last")),
      ),
    );
    expect(area().style.gridTemplateColumns).toBe("280px 68px 280px");

    renderChart(todos, grouped(groups, [same("T1", "Last")]));
    expect(area().style.gridTemplateColumns).toBe("280px 56px 280px");
  });

  describe("with a ResizeObserver", () => {
    let observers: { callback: () => void; observed: Element[] }[];
    beforeEach(() => {
      observers = [];
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observed: Element[] = [];
          constructor(public callback: () => void) {
            observers.push(this);
          }
          observe(el: Element) {
            this.observed.push(el);
          }
          disconnect() {
            this.observed = [];
          }
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    const todos = open("Task A", "Task B", "Task C");
    const groups = { a: ["Task A"], b: ["Task B"], c: ["Task C"] };
    const renderTwice = () => {
      renderChart(todos, grouped(groups, [same("Task A", "Task B")]));
      expect(paths()).toHaveLength(1);
      renderChart(
        todos,
        grouped(groups, [same("Task A", "Task B"), same("Task B", "Task C")]),
      );
    };
    const newest = () => observers[observers.length - 1];

    it("draws the new lines after a new start order and a resize", () => {
      renderTwice();
      expect(paths()).toHaveLength(2);
      act(() => newest().callback());
      expect(paths()).toHaveLength(2);
    });

    it("measures again when a box added later grows", () => {
      renderTwice();
      const added = cards()[2];
      expect(newest().observed).toContain(area());
      expect(newest().observed).toContain(added);
      const last = () => paths()[1].getAttribute("d");
      const before = last();

      Object.defineProperty(added, "offsetTop", { value: 100 });
      act(() => newest().callback());

      expect(last()).not.toBe(before);
    });
  });

  it("breaks a long word", () => {
    const word = "x".repeat(90);
    renderChart(open(word));
    const title = [...tasks()[0].querySelectorAll("span")].find(
      (s) => s.textContent === word,
    )!;
    expect(title.classList.contains("break-words")).toBe(true);
    expect(title.classList.contains("line-clamp-2")).toBe(true);
  });

  it("scrolls sideways inside its own area", () => {
    renderChart(
      open("Task A", "Task B"),
      grouped({ a: ["Task A"], b: ["Task B"] }, [same("Task A", "Task B")]),
    );
    expect(area().parentElement!.classList.contains("overflow-x-auto")).toBe(
      true,
    );
  });

  it("shows an empty message when there are no open project tasks", () => {
    const list = parseTodos("- [x] Finished @JARVIS\n- [ ] Personal only\n");

    renderChart(list.todos);

    expect(container.textContent).toContain("No open project tasks.");
    expect(cards()).toHaveLength(0);
  });
});
