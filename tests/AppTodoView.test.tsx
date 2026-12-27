// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type { TodoChart, Workspace } from "../src/shared/types";
import { parseTodos } from "../src/main/todos";
import { TITLE_BAR_H } from "../src/renderer/ui/panel-layout";
import { panelClass } from "../src/renderer/ui/hud";

// heavy visual children are stubs — this suite is about App's to-do panels
const nullComponent = vi.hoisted(() => ({ default: () => null }));
vi.mock("../src/renderer/graph/Graph", () => ({
  default: () => null,
  PAN_PX_PER_UNIT: 900,
}));
vi.mock("../src/renderer/graph/Graph3D", () => nullComponent);
vi.mock("../src/renderer/graph/FleetGraph", () => nullComponent);
vi.mock("../src/renderer/home/Ring", () => nullComponent);
vi.mock("../src/renderer/home/MissionControl", () => ({
  default: () => null,
  DOT: {},
}));
vi.mock("../src/renderer/home/WorkspaceRail", () => ({
  default: () => null,
  railSeats: () => 1,
}));
vi.mock("../src/renderer/terminal/TerminalPanel", () => ({
  ...nullComponent,
  onTerminalExit: () => () => undefined,
  onTerminalTyped: () => () => undefined,
}));
vi.mock("../src/renderer/preview/Preview", () => nullComponent);
vi.mock("../src/renderer/session/Timeline", () => nullComponent);
vi.mock("../src/renderer/voice/VoiceWave", () => nullComponent);
vi.mock("../src/renderer/graph/GraphSlot", () => ({
  default: ({
    children,
  }: {
    children: (s: { width: number; height: number }) => React.ReactNode;
  }) => <>{children({ width: 800, height: 600 })}</>,
}));
vi.mock("../src/renderer/hands/hand-tracker", () => ({
  startHandTracker: () => Promise.resolve(() => undefined),
}));
vi.mock("../src/renderer/voice/voice-tracker", () => ({
  startVoiceTracker: () => Promise.resolve(() => undefined),
}));

import App from "../src/renderer/App";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const SELF: Workspace = {
  id: "ws-self",
  name: "Self",
  rootPath: "/self",
  kind: "vault",
  sourceId: "vault",
  isSelf: true,
};
const LIST = parseTodos("- [ ] Fix the ring snap @JARVIS 2026-09-27\n");

let showTodos: (() => void) | null = null;
const todoOp = vi.fn(() => Promise.resolve({ ok: true }));
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  todoOp.mockClear();
  (window as any).jarvis = {
    getWorkspaces: () => Promise.resolve([SELF]),
    getSettings: () => Promise.resolve(defaultSettings()),
    setSettings: () => Promise.resolve(),
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput: () => Promise.resolve(true),
    onGraph: () => () => undefined,
    onGraphChanged: () => () => undefined,
    onWorkspacesChanged: () => () => undefined,
    askReady: () => undefined,
    onToolEvent: () => () => undefined,
    onStatus: () => () => undefined,
    onSay: () => () => undefined,
    setVoiceOn: () => undefined,
    ttsVoices: () => Promise.resolve([]),
    ttsModels: () => Promise.resolve([]),
    listHeadModels: () => Promise.resolve([]),
    getNotesDir: () => Promise.resolve(null),
    pickNotesDir: () => Promise.resolve(null),
    clearNotesDir: () => Promise.resolve(null),
    getAutoAnswer: () => Promise.resolve(false),
    onAutoAnswer: () => () => undefined,
    getTodos: () => Promise.resolve(LIST),
    todoOp,
    onTodos: () => () => undefined,
    getMcpUpdate: () => Promise.resolve(null),
    onMcpUpdate: () => () => undefined,
    getTodoChart: () => Promise.resolve({}),
    onTodoChart: () => () => undefined,
    getTodoProposals: () => Promise.resolve([]),
    onTodoProposals: () => () => undefined,
    onUserSubmitted: () => () => undefined,
    onPreviewPath: () => () => undefined,
    onOpenTab: () => () => undefined,
    onShowTodos: (cb: () => void) => {
      showTodos = cb;
      return () => undefined;
    },
    onPromptSubmitted: () => () => undefined,
    onSubagents: () => () => undefined,
  };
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

const $ = (testId: string) =>
  container.querySelector(`[data-testid="${testId}"]`) as HTMLElement | null;
const button = (label: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === label,
  ) as HTMLButtonElement;
// Panel unmounts on a timer once its exit animation has run
const exitPlayed = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });

const openView = async () => {
  await act(async () => root.render(<App />));
  await act(async () => showTodos?.());
  const text = $("todo-row")?.querySelector("span");
  await act(async () => {
    text?.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
  });
};

describe("App: to-do view", () => {
  it("opens the view, not the composer, on a double-click", async () => {
    await openView();
    expect($("todo-view")?.textContent).toContain("Fix the ring snap");
    expect($("todo-composer")).toBeNull();
  });

  it("swaps the view for the composer from Edit", async () => {
    await openView();
    await act(async () => button("Edit").click());
    await exitPlayed();
    expect($("todo-view")).toBeNull();
    expect(
      ($("todo-composer")?.querySelector("textarea") as HTMLTextAreaElement)
        .value,
    ).toBe("Fix the ring snap");
  });

  it("deletes the task from the view and closes it", async () => {
    await openView();
    await act(async () => button("Delete").click());
    await exitPlayed();
    expect(todoOp).toHaveBeenCalledWith({
      kind: "delete",
      line: LIST.todos[0].line,
      raw: LIST.todos[0].raw,
    });
    expect($("todo-view")).toBeNull();
  });
});

describe("App: task chart", () => {
  it("draws a pushed chart and keeps it over a late boot fetch", async () => {
    let push!: (c: TodoChart) => void;
    let boot!: (c: TodoChart) => void;
    (window as any).jarvis.onTodoChart = (cb: typeof push) => {
      push = cb;
      return () => undefined;
    };
    (window as any).jarvis.getTodoChart = () =>
      new Promise<TodoChart>((r) => {
        boot = r;
      });
    await act(async () => root.render(<App />));
    await act(async () => showTodos?.());
    await act(async () =>
      push({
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
      }),
    );
    await act(async () => boot({}));
    await act(async () => button("Chart").click());
    expect($("chart-card")?.textContent).toContain("Ring snap");
  });
});

describe("App: chart titles", () => {
  it("shows the chart title in the view and as the composer placeholder", async () => {
    (window as any).jarvis.onTodoChart = (cb: (c: TodoChart) => void) => {
      cb({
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
      return () => undefined;
    };
    await openView();
    expect($("todo-view-title")?.textContent).toBe("Ring snap");
    await act(async () => button("Edit").click());
    const box = $("todo-composer")?.querySelector("input") as HTMLInputElement;
    expect(box.placeholder).toBe("Ring snap");
    expect(box.value).toBe("");
  });
});

describe("App: composer titles", () => {
  it("shows the line's title as the value and the chart's as the placeholder", async () => {
    (window as any).jarvis.getTodos = () =>
      Promise.resolve(
        parseTodos("- [ ] **Own title** Fix the ring snap @JARVIS\n"),
      );
    (window as any).jarvis.onTodoChart = (cb: (c: TodoChart) => void) => {
      cb({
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
      return () => undefined;
    };
    await openView();
    await act(async () => button("Edit").click());
    const box = $("todo-composer")?.querySelector("input") as HTMLInputElement;
    expect(box.value).toBe("Own title");
    expect(box.placeholder).toBe("Ring snap");
  });
});

describe("App: panel fitting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const heightOf = (id: string) => parseFloat($(`panel-${id}`)!.style.height);

  it("the todos panel height follows the reported content height both ways", async () => {
    // the list wrapper pads its bottom so the "+" button clears the last row
    const NEW_BUTTON_CLEARANCE = 40;
    let listHeight = 300;
    const observers: (() => void)[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(cb: () => void) {
          observers.push(cb);
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.dataset.testid === "todo-open" ? listHeight : 0;
      },
    );
    await act(async () => root.render(<App />));
    await act(async () => showTodos?.());
    expect(heightOf("todos")).toBe(300 + NEW_BUTTON_CLEARANCE + TITLE_BAR_H);

    listHeight = 200;
    await act(async () => observers.forEach((cb) => cb()));
    expect(heightOf("todos")).toBe(200 + NEW_BUTTON_CLEARANCE + TITLE_BAR_H);

    listHeight = 260;
    await act(async () => observers.forEach((cb) => cb()));
    expect(heightOf("todos")).toBe(260 + NEW_BUTTON_CLEARANCE + TITLE_BAR_H);
  });

  it("a window resize refits the task view without re-centring it", async () => {
    await openView();
    const topBefore = $("panel-view")!.style.top;
    const innerHeight = window.innerHeight;
    Object.defineProperty(window, "innerHeight", {
      value: innerHeight + 200,
      configurable: true,
    });
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
    Object.defineProperty(window, "innerHeight", {
      value: innerHeight,
      configurable: true,
    });
    expect($("panel-view")!.style.top).toBe(topBefore);
  });
});

describe("App: the chart's own box", () => {
  const innerWidth = window.innerWidth;
  const innerHeight = window.innerHeight;
  const size = (width: number, height: number) => {
    Object.defineProperty(window, "innerWidth", {
      value: width,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: height,
      configurable: true,
    });
  };
  beforeEach(() => size(1280, 800));
  afterEach(() => {
    size(innerWidth, innerHeight);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const open = async () => {
    await act(async () => root.render(<App />));
    await act(async () => showTodos?.());
  };
  const press = async (label: string) => {
    await act(async () => button(label).click());
    await exitPlayed();
  };
  const box = (id: string) => {
    const s = $(`panel-${id}`)!.style;
    return {
      left: parseFloat(s.left),
      top: parseFloat(s.top),
      width: parseFloat(s.width),
      z: Number(s.zIndex),
    };
  };
  // several in a row: only a later switch meets a box already in the z order
  const SWITCHES = [
    ["Chart", "todo-chart"],
    ["List", "todos"],
    ["Chart", "todo-chart"],
  ] as const;
  const toggleKey = () =>
    act(async () => {
      // DEFAULT_TODO_TOGGLE, Ctrl+Shift+T
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "KeyT",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
        }),
      );
    });

  it("switches between two boxes and keeps the list's", async () => {
    await open();
    const list = box("todos");
    await press("Chart");
    expect(box("todo-chart").width).toBe(1040);
    expect($("panel-todos")).toBeNull();
    await press("List");
    expect($("panel-todo-chart")).toBeNull();
    const back = box("todos");
    expect([back.left, back.top, back.width]).toEqual([
      list.left,
      list.top,
      list.width,
    ]);
  });

  it("raises and focuses the box it switches to", async () => {
    await openView();
    await press("Chart");
    expect($("panel-todo-chart")!.className).toContain(panelClass(true));
    expect($("panel-view")!.className).not.toContain(panelClass(true));
  });

  it("keeps an open task view above the box it switches to", async () => {
    await openView();
    const before = box("view");
    for (const [label, id] of SWITCHES) {
      await press(label);
      const after = box("view");
      expect(after.z).toBeGreaterThan(box(id).z);
      expect([after.left, after.top]).toEqual([before.left, before.top]);
    }
  });

  it("unfolds a chart box that was saved folded", async () => {
    const saved = defaultSettings();
    saved.panels.home["todo-chart"] = {
      x: 100,
      y: 100,
      w: 1040,
      h: 400,
      z: 20,
      collapsed: true,
    };
    (window as any).jarvis.getSettings = () => Promise.resolve(saved);
    await open();
    await press("Chart");
    expect($("chart-card")).not.toBeNull();
  });

  it("fits the chart's height to its content, also when both views report the same height", async () => {
    // the rows share 300px, so the list and the chart report one height
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return 300 / (this.parentElement?.children.length ?? 1);
      },
    );
    await open();
    const fitted = $("panel-todos")!.style.height;
    // an untouched chart box is half the window high until something fits it
    expect(parseFloat(fitted)).not.toBe(400);
    await press("Chart");
    expect($("panel-todo-chart")!.style.height).toBe(fitted);
  });

  it("opens in the chart's box when the panel is reopened in Chart", async () => {
    await open();
    await press("Chart");
    await toggleKey();
    await exitPlayed();
    expect($("panel-todo-chart")).toBeNull();
    await toggleKey();
    expect($("panel-todo-chart")).not.toBeNull();
    expect($("panel-todos")).toBeNull();
  });

  it("the to-do key closes the chart and blurs a focused card", async () => {
    (window as any).jarvis.getTodos = () =>
      Promise.resolve(
        parseTodos("- [ ] Task A @JARVIS\n- [ ] Task B @JARVIS\n"),
      );
    const task = (text: string, group: string) => ({
      text,
      title: text,
      size: "low" as const,
      group,
    });
    const chart: TodoChart = {
      jarvis: {
        groups: [
          { label: "a", reason: "r" },
          { label: "b", reason: "r" },
        ],
        tasks: [task("Task A", "a"), task("Task B", "b")],
        links: [{ from: "Task A", to: "Task B", kind: "same-code", why: "w" }],
      },
    };
    (window as any).jarvis.getTodoChart = () => Promise.resolve(chart);
    await open();
    await press("Chart");
    expect($("panel-todo-chart")).not.toBeNull();
    const card = $("chart-card")!;
    act(() => card.focus());
    expect(document.activeElement).toBe(card);
    await toggleKey();
    await exitPlayed();
    expect(document.activeElement).not.toBe(card);
    expect($("panel-todo-chart")).toBeNull();
  });

  it("keeps an open composer and its draft on top after a switch", async () => {
    await open();
    await act(async () => button("+").click());
    const draft = () =>
      $("todo-composer")!.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(draft(), "Half a thought");
      draft().dispatchEvent(new Event("input", { bubbles: true }));
    });
    for (const [label, id] of SWITCHES) {
      await press(label);
      expect(draft().value).toBe("Half a thought");
      expect(box("compose").z).toBeGreaterThan(box(id).z);
    }
  });

  it("opens the composer inside the window from the chart", async () => {
    await open();
    await press("Chart");
    await act(async () => button("+").click());
    expect($("panel-todo-chart")).not.toBeNull();
    const { left, width } = box("compose");
    expect(left).toBeGreaterThanOrEqual(10);
    expect(left + width).toBeLessThanOrEqual(window.innerWidth - 10);
  });
});
