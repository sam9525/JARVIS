// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import TodoChart from "../../src/renderer/todos/TodoChart";
import { layoutMap } from "../../src/renderer/todos/map-layout";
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
const click = (el: HTMLElement) => act(() => el.click());
const press = (el: HTMLElement, key: string) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
const dimmed = () => cards().map((c) => c.classList.contains("opacity-60"));
const pressed = () => cards().map((c) => c.getAttribute("aria-pressed"));
const strokes = () =>
  [...container.querySelectorAll("svg path")].map((p) =>
    p.getAttribute("class"),
  );

/** One project whose tasks share a group, so every linked task gets a column. */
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

    const visible = cards();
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
    expect(cards()[0].textContent).toContain("low");

    act(() => ($('[title="Open My App"]') as HTMLElement).click());
    expect(onOpenProject).toHaveBeenCalledWith("My App");
  });

  it("shows each task size word and shows not sized when a task has none", () => {
    const list = parseTodos(
      "- [ ] Small task @JARVIS\n" +
        "- [ ] Medium task @JARVIS\n" +
        "- [ ] Hard task @JARVIS\n" +
        "- [ ] Unsized task @JARVIS\n",
    );
    const chart: TodoChartData = {
      jarvis: {
        groups: [{ label: "all", reason: "Sized work" }],
        tasks: [
          { text: "Small task", title: "Small", size: "low", group: "all" },
          { text: "Medium task", title: "Medium", size: "mid", group: "all" },
          { text: "Hard task", title: "Hard", size: "hard", group: "all" },
        ],
        links: [],
      },
    };

    renderChart(list.todos, chart);

    const items = cards();
    expect(items[0].textContent).toContain("low");
    expect(items[1].textContent).toContain("mid");
    expect(items[2].textContent).toContain("hard");
    expect(items[3].textContent).toContain("not sized");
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

    expect(cards()[0].textContent).toContain("Typed title");
    expect(cards()[0].textContent).not.toContain("Sized title");
    expect(cards()[1].textContent).toContain("Charted");
    expect(cards()[1].textContent).not.toContain("Chart title next");
    expect(cards()[2].textContent).toContain("No title at all");
  });

  it("selects on click, Enter and Space, lights the lines and linked cards, dims the rest, clears on the second click", () => {
    const list = parseTodos(
      "- [ ] Task A @JARVIS\n" +
        "- [ ] Task B @JARVIS\n" +
        "- [ ] Task C @JARVIS\n" +
        "- [ ] Task D @JARVIS\n" +
        "- [ ] Other proj task @AeroGraph\n",
    );
    const chart = oneGroup(
      {
        "Task A": "Alpha",
        "Task B": "Beta",
        "Task C": "Gamma",
        "Task D": "Delta",
      },
      [
        { from: "Task A", to: "Task B", kind: "waits", why: "first" },
        { from: "Task C", to: "Task D", kind: "same-code", why: "pair" },
      ],
    );
    const onView = vi.fn();
    renderChart(list.todos, chart, {
      projects: ["JARVIS", "AeroGraph"],
      colors: { JARVIS: "#8b7cf6", AeroGraph: "#7cc6fe" },
      onView,
    });
    expect(dimmed()).toEqual([false, false, false, false, false]);

    click(cards()[0]);
    expect(pressed()).toEqual(["true", "false", "false", "false", "false"]);
    expect(dimmed()).toEqual([false, false, true, true, true]);
    expect(cards()[0].className).toContain("border-accent");
    // the selected line paints last, above the dim one
    expect(strokes()).toEqual(["stroke-ink-dim", "stroke-accent"]);
    expect(onView).not.toHaveBeenCalled();

    click(cards()[0]);
    expect(pressed()[0]).toBe("false");
    expect(dimmed()).toEqual([false, false, false, false, false]);
    expect(strokes()).toEqual(["stroke-ink-dim", "stroke-ink-dim"]);

    press(cards()[1], "Enter");
    expect(pressed()[1]).toBe("true");
    expect(dimmed()).toEqual([false, false, true, true, true]);

    press(cards()[1], " ");
    expect(pressed()[1]).toBe("false");

    press(cards()[2], " ");
    expect(dimmed()).toEqual([true, true, false, false, true]);
    expect(cards()[2].getAttribute("tabindex")).toBe("0");
    expect(cards()[2].classList.contains("select-none")).toBe(true);
  });

  it("keeps the selection on its task when a task above it goes", () => {
    const list = parseTodos("- [ ] Goes @JARVIS\n- [ ] Stays @JARVIS\n");
    renderChart(list.todos);
    click(cards()[1]);

    renderChart(parseTodos("- [ ] Stays @JARVIS\n").todos);

    expect(cards()).toHaveLength(1);
    expect(pressed()).toEqual(["true"]);
  });

  it("calls onView with the task on double click", () => {
    const list = parseTodos("- [ ] Inspect details @JARVIS\n");
    const onView = vi.fn();

    renderChart(list.todos, {}, { onView });

    act(() => {
      cards()[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith(list.todos[0]);
  });

  it("draws waits dashed with a polygon and same code solid without one", () => {
    const list = parseTodos(
      "- [ ] First task @JARVIS\n- [ ] Second task @JARVIS\n",
    );
    const titles = { "First task": "First", "Second task": "Second" };
    const link = { from: "First task", to: "Second task", why: "w" };
    const draw = (kind: "waits" | "same-code") => {
      const chart = oneGroup(titles, [{ ...link, kind }]);
      renderChart(list.todos, chart);
      const [line] = layoutMap(list.todos, chart.jarvis).lines;
      return {
        line,
        paths: [...container.querySelectorAll("svg path")],
        polygons: [...container.querySelectorAll("svg polygon")],
      };
    };

    const waits = draw("waits");
    const [[x, y1], [, y2]] = waits.line.points;
    expect(waits.paths).toHaveLength(1);
    expect(waits.paths[0].getAttribute("stroke-dasharray")).toBe("4 3");
    expect(waits.paths[0].getAttribute("d")).toBe(`M${x} ${y1}L${x} ${y2 - 6}`);
    expect(waits.polygons).toHaveLength(1);
    expect(waits.polygons[0].getAttribute("points")).toBe(
      `${x - 4},${y2 - 6} ${x},${y2} ${x + 4},${y2 - 6}`,
    );

    const same = draw("same-code");
    expect(same.paths).toHaveLength(1);
    expect(same.paths[0].getAttribute("stroke-dasharray")).toBeNull();
    expect(same.paths[0].getAttribute("d")).toBe(`M${x} ${y1}L${x} ${y2}`);
    expect(same.polygons).toHaveLength(0);
  });

  it("points a right and a left arrow at the end of their lines", () => {
    const list = parseTodos(
      "- [ ] First task @JARVIS\n- [ ] Second task @JARVIS\n",
    );
    const column = (label: string) => ({ label, reason: "r" });
    const task = (text: string, group: string) => ({
      text,
      title: text,
      size: "low" as const,
      group,
    });
    const draw = (from: string, to: string) => {
      const chart: TodoChartData = {
        jarvis: {
          groups: [column("a"), column("b")],
          tasks: [task("First task", "a"), task("Second task", "b")],
          links: [{ from, to, kind: "waits", why: "w" }],
        },
      };
      renderChart(list.todos, chart);
      const [line] = layoutMap(list.todos, chart.jarvis).lines;
      const [x, y] = line.points[line.points.length - 1];
      return {
        arrow: line.arrow,
        x,
        y,
        points: $("svg polygon")!.getAttribute("points"),
      };
    };

    const right = draw("First task", "Second task");
    expect(right.arrow).toBe("right");
    expect(right.points).toBe(
      `${right.x - 6},${right.y - 4} ${right.x},${right.y} ${right.x - 6},${right.y + 4}`,
    );

    const left = draw("Second task", "First task");
    expect(left.arrow).toBe("left");
    expect(left.points).toBe(
      `${left.x + 6},${left.y - 4} ${left.x},${left.y} ${left.x + 6},${left.y + 4}`,
    );
    expect($("svg polygon")!.getAttribute("class")).toBe("fill-ink-dim");
    click(cards()[0]);
    expect($("svg polygon")!.getAttribute("class")).toBe("fill-accent");
  });

  it("puts the full text and each link's reason in the tooltip", () => {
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

    expect(cards().map((c) => c.getAttribute("title"))).toEqual([
      "Full text\nSame code as Ring: both change A\nWaits for Sound: needs B",
      "Ring work\nSame code as Short: both change A",
      "Sound work\nNeeded by Short: needs B",
    ]);
  });

  it("has no detail strip and no line guide", () => {
    const list = parseTodos("- [ ] Task A @JARVIS\n- [ ] Task B @JARVIS\n");
    renderChart(
      list.todos,
      oneGroup({ "Task A": "Alpha", "Task B": "Beta" }, [
        { from: "Task A", to: "Task B", kind: "waits", why: "reason text" },
      ]),
    );

    click(cards()[0]);

    expect($('[data-testid="chart-why"]')).toBeNull();
    expect(container.textContent).not.toContain("reason text");
    expect(container.textContent).not.toContain("same code");
    expect(container.textContent).not.toContain("arrow points");
    expect(container.textContent).not.toContain("Click a task");
  });

  it("scrolls sideways inside its own area", () => {
    const list = parseTodos("- [ ] Task A @JARVIS\n- [ ] Task B @JARVIS\n");
    const chart = oneGroup({ "Task A": "Alpha", "Task B": "Beta" });

    renderChart(list.todos, chart);

    const map = cards()[0].parentElement!;
    const layout = layoutMap(list.todos, chart.jarvis);
    expect(map.parentElement!.classList.contains("overflow-x-auto")).toBe(true);
    expect(map.style.width).toBe(`${layout.width}px`);
    expect(map.style.height).toBe(`${layout.height}px`);
    expect(cards()[0].style.left).toBe(`${layout.cards[0].x}px`);
    expect(cards()[0].style.top).toBe(`${layout.cards[0].y}px`);
  });

  it("shows an empty message when there are no open project tasks", () => {
    const list = parseTodos("- [x] Finished @JARVIS\n- [ ] Personal only\n");

    renderChart(list.todos);

    expect(container.textContent).toContain("No open project tasks.");
    expect(cards()).toHaveLength(0);
  });
});
