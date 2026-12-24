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
    onWorkspacesChanged: () => () => undefined,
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
