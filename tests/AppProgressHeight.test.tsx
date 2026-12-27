// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, type Workspace } from "../src/shared/types";
import { parseTodos } from "../src/main/todos";
import { TITLE_BAR_H } from "../src/renderer/ui/panel-layout";

// heavy visual children are stubs — this suite is about App's progress panel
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
const PROJECT: Workspace = {
  id: "ws-proj",
  name: "Project",
  rootPath: "/proj",
  kind: "code",
  sourceId: "gitnexus",
};
const EMPTY_TODOS = parseTodos("");

describe("App: progress panel height", () => {
  const initialWidth = window.innerWidth;
  const initialHeight = window.innerHeight;
  let root: Root;
  let container: HTMLDivElement;
  let content: number;

  const setViewport = (width: number, height: number) => {
    Object.defineProperty(window, "innerWidth", {
      value: width,
      configurable: true,
    });
    Object.defineProperty(window, "innerHeight", {
      value: height,
      configurable: true,
    });
  };

  beforeEach(() => {
    content = 150;
    setViewport(1600, 900);
    // jsdom lays nothing out, so give the progress panel's body child a known height
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.parentElement?.dataset.testid === "progress-panel"
          ? content
          : 0;
      },
    );
    (window as any).jarvis = {
      getWorkspaces: () => Promise.resolve([SELF, PROJECT]),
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
      getTodos: () => Promise.resolve(EMPTY_TODOS),
      todoOp: () => Promise.resolve({ ok: true }),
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
      onShowTodos: () => () => undefined,
      onPromptSubmitted: () => () => undefined,
      onSubagents: () => () => undefined,
      getPipelines: () => Promise.resolve([]),
      onPipelines: () => () => undefined,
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
    setViewport(initialWidth, initialHeight);
    vi.restoreAllMocks();
  });

  const $ = (testId: string): HTMLElement => {
    const el = container.querySelector(
      `[data-testid="${testId}"]`,
    ) as HTMLElement | null;
    if (!el) throw new Error(`missing [data-testid="${testId}"]`);
    return el;
  };

  const openProgress = async () => {
    await act(async () => root.render(<App />));
    await act(async () => {
      $("progress-toggle").click();
    });
  };

  const resizeHeight = async (height: number) => {
    setViewport(1600, height);
    await act(async () => {
      window.dispatchEvent(new Event("resize"));
    });
  };

  it("fits the content", async () => {
    content = 150;
    await openProgress();
    expect($("panel-progress").style.height).toBe("189px");
  });

  it("stops at the default maximum", async () => {
    content = 2000;
    await openProgress();
    expect($("panel-progress").style.height).toBe("360px");
  });

  it("keeps the fit across a window resize", async () => {
    content = 150;
    await openProgress();
    expect($("panel-progress").style.height).toBe("189px");
    await resizeHeight(700);
    expect($("panel-progress").style.height).toBe("189px");
  });

  it("dragging the bottom edge down leaves a short panel at its content", async () => {
    content = 150;
    await openProgress();
    const fire = (target: EventTarget, type: string, clientY: number) =>
      act(async () => {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientY }));
      });
    await fire($("panel-resize-s-progress"), "pointerdown", 400);
    await fire(window, "pointermove", 500);
    expect($("panel-progress").style.height).toBe("189px");
    await fire(window, "pointermove", 380);
    expect($("panel-progress").style.height).toBe("169px");
    await fire(window, "pointerup", 500);
    expect($("panel-progress").style.height).toBe("189px");
  });

  it("a resize while folded leaves the title bar alone, and unfolding fits again", async () => {
    content = 150;
    await openProgress();
    expect($("panel-progress").style.height).toBe("189px");

    await act(async () => {
      $("panel-collapse-progress").click();
    });
    await resizeHeight(700);
    expect($("panel-progress").style.height).toBe(`${TITLE_BAR_H}px`);

    await act(async () => {
      $("panel-collapse-progress").click();
    });
    expect($("panel-progress").style.height).toBe("189px");
  });
});
