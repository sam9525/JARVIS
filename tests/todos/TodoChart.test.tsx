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
const rows = () => $$('[data-testid="chart-row"]');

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

    const visible = rows();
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
    expect(rows()[0].textContent).toContain("Splash fix");
    expect(rows()[0].textContent).toContain("low");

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

    const items = rows();
    expect(items[0].textContent).toContain("low");
    expect(items[1].textContent).toContain("mid");
    expect(items[2].textContent).toContain("hard");
    expect(items[3].textContent).toContain("not sized");
  });

  it("selects on click and Enter, shows link reasons, dims unlinked rows, and clears on second click", () => {
    const list = parseTodos(
      "- [ ] Task A @JARVIS\n" +
        "- [ ] Task B @JARVIS\n" +
        "- [ ] Task C @JARVIS\n" +
        "- [ ] Other proj task @AeroGraph\n",
    );
    const chart: TodoChartData = {
      jarvis: {
        groups: [{ label: "work", reason: "Core work" }],
        tasks: [
          { text: "Task A", title: "Alpha", size: "low", group: "work" },
          { text: "Task B", title: "Beta", size: "mid", group: "work" },
          { text: "Task C", title: "Gamma", size: "hard", group: "work" },
        ],
        links: [
          {
            from: "Task A",
            to: "Task B",
            kind: "same-code",
            why: "Both edit the same store.",
          },
          {
            from: "Task A",
            to: "Task B",
            kind: "waits",
            why: "Beta needs Alpha first.",
          },
        ],
      },
    };

    renderChart(list.todos, chart, {
      projects: ["JARVIS", "AeroGraph"],
      colors: { JARVIS: "#8b7cf6", AeroGraph: "#7cc6fe" },
    });

    expect($('[data-testid="chart-why"]')?.textContent).toBe(
      "Click a task to see why its lines are there.",
    );

    // Click Alpha -> selects Alpha, lights Beta, dims Gamma and other projects
    act(() => rows()[0].click());
    expect(rows()[0].getAttribute("aria-pressed")).toBe("true");
    expect(rows()[1].getAttribute("aria-pressed")).toBe("false");
    expect(rows()[0].classList.contains("opacity-60")).toBe(false);
    expect(rows()[1].classList.contains("opacity-60")).toBe(false);
    expect(rows()[2].classList.contains("opacity-60")).toBe(true);
    expect(rows()[3].classList.contains("opacity-60")).toBe(true);
    expect($('[data-testid="chart-why"]')?.textContent).toContain(
      "Both edit the same store.",
    );
    expect($('[data-testid="chart-why"]')?.textContent).toContain(
      "Beta needs Alpha first.",
    );
    expect(
      [...container.querySelectorAll("svg path")].every((p) =>
        p.getAttribute("class")?.includes("stroke-accent"),
      ),
    ).toBe(true);

    // Second click clears selection
    act(() => rows()[0].click());
    expect(rows()[0].getAttribute("aria-pressed")).toBe("false");
    expect(rows()[2].classList.contains("opacity-60")).toBe(false);
    expect(rows()[3].classList.contains("opacity-60")).toBe(false);
    expect($('[data-testid="chart-why"]')?.textContent).toBe(
      "Click a task to see why its lines are there.",
    );

    // Enter selects as well
    act(() => {
      rows()[1].dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    expect(rows()[1].getAttribute("aria-pressed")).toBe("true");
    expect(rows()[0].classList.contains("opacity-60")).toBe(false);
    expect(rows()[2].classList.contains("opacity-60")).toBe(true);
    expect($('[data-testid="chart-why"]')?.textContent).toContain(
      "Both edit the same store.",
    );

    // Space clears it, as on a native button
    act(() => {
      rows()[1].dispatchEvent(
        new KeyboardEvent("keydown", { key: " ", bubbles: true }),
      );
    });
    expect(rows()[1].getAttribute("aria-pressed")).toBe("false");
  });

  it("calls onView with the task on double click", () => {
    const list = parseTodos("- [ ] Inspect details @JARVIS\n");
    const onView = vi.fn();

    renderChart(list.todos, {}, { onView });

    act(() => {
      rows()[0].dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith(list.todos[0]);
  });

  it("draws a polygon at the to row and stroke-dasharray for waits, and neither for same-code", () => {
    const list = parseTodos(
      "- [ ] First task @JARVIS\n" +
        "- [ ] Waiting task @JARVIS\n" +
        "- [ ] Sibling A @JARVIS\n" +
        "- [ ] Sibling B @JARVIS\n",
    );

    // Case 1: waits line
    const waitsChart: TodoChartData = {
      jarvis: {
        groups: [{ label: "seq", reason: "Ordered" }],
        tasks: [
          { text: "First task", title: "First", size: "low", group: "seq" },
          { text: "Waiting task", title: "Waiting", size: "mid", group: "seq" },
        ],
        links: [
          {
            from: "First task",
            to: "Waiting task",
            kind: "waits",
            why: "Waiting needs First.",
          },
        ],
      },
    };

    renderChart(list.todos.slice(0, 2), waitsChart);

    const waitsPaths = [...container.querySelectorAll("svg path")];
    const waitsPolygons = [...container.querySelectorAll("svg polygon")];
    expect(waitsPaths).toHaveLength(1);
    expect(waitsPaths[0].getAttribute("stroke-dasharray")).toBeTruthy();
    expect(waitsPolygons).toHaveLength(1);
    // Head is 42, First row is 42..68 (center 55), Waiting row is 68..94 (center 81)
    expect(waitsPolygons[0].getAttribute("points")).toContain(",81 ");

    // Case 2: same-code line
    const sameCodeChart: TodoChartData = {
      jarvis: {
        groups: [{ label: "pair", reason: "Shared file" }],
        tasks: [
          { text: "Sibling A", title: "A", size: "low", group: "pair" },
          { text: "Sibling B", title: "B", size: "low", group: "pair" },
        ],
        links: [
          {
            from: "Sibling A",
            to: "Sibling B",
            kind: "same-code",
            why: "Same module.",
          },
        ],
      },
    };

    renderChart(list.todos.slice(2, 4), sameCodeChart);

    const samePaths = [...container.querySelectorAll("svg path")];
    const samePolygons = [...container.querySelectorAll("svg polygon")];
    expect(samePaths).toHaveLength(1);
    expect(samePaths[0].getAttribute("stroke-dasharray")).toBeNull();
    expect(samePolygons).toHaveLength(0);
  });

  it("shows an empty message when there are no open project tasks", () => {
    const list = parseTodos("- [x] Finished @JARVIS\n- [ ] Personal only\n");

    renderChart(list.todos);

    expect(container.textContent).toContain("No open project tasks.");
    expect(rows()).toHaveLength(0);
  });
});
