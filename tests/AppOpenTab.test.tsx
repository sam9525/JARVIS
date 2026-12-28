// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type {
  SessionStatus,
  Workspace,
  WorkspaceStatus,
} from "../src/shared/types";

const nullComponent = vi.hoisted(() => ({ default: () => null }));
const captured = vi.hoisted(() => ({
  previewPath: null as ((path: string) => void) | null,
}));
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
  default: ({ sessionKey }: { sessionKey: string }) => (
    <div data-testid="terminal-key">{sessionKey}</div>
  ),
  onTerminalExit: () => () => undefined,
  onTerminalTyped: () => () => undefined,
}));
vi.mock("../src/renderer/preview/Preview", () => ({
  default: ({ path }: { path?: string }) =>
    path ? <div data-testid="preview-path">{path}</div> : null,
}));
vi.mock("../src/renderer/session/Timeline", () => nullComponent);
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
const speakSpy = vi.hoisted(() => vi.fn());
const stopSpeakingSpy = vi.hoisted(() => vi.fn());
vi.mock("../src/renderer/voice/speak", async () => {
  const actual = await vi.importActual<
    typeof import("../src/renderer/voice/speak")
  >("../src/renderer/voice/speak");
  return { ...actual, speak: speakSpy, stopSpeaking: stopSpeakingSpy };
});

import App from "../src/renderer/App";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(HTMLCanvasElement.prototype as any).getContext = () => null;

let askListener: ((prompt: any) => void) | null = null;
let statusListener: ((s: WorkspaceStatus[]) => void) | null = null;
let openTabListener:
  ((workspaceId: string, sessionKey: string) => void) | null = null;
let setSettings: ReturnType<typeof vi.fn>;
let resolveWorkspaces: ((list: Workspace[]) => void) | null = null;

const SELF: Workspace = {
  id: "ws-self",
  name: "Self",
  rootPath: "/self",
  kind: "vault",
  sourceId: "vault",
  isSelf: true,
};
const SCRATCH: Workspace = {
  id: "ws-scratch",
  name: "Scratch",
  rootPath: "/scratch",
  kind: "vault",
  sourceId: "vault",
  isScratch: true,
};
const PROJECT: Workspace = {
  id: "ws-a",
  name: "Alpha",
  rootPath: "/a",
  kind: "code",
  sourceId: "gitnexus",
};

const session = (
  key: string,
  label: string,
  worktree = label !== "main",
): SessionStatus => ({
  key,
  label,
  kind: "idle",
  live: true,
  call: "",
  since: 0,
  worktree,
});

const statusRow = (
  workspaceId: string,
  sessions: SessionStatus[],
): WorkspaceStatus => ({
  workspaceId,
  kind: "idle",
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions,
});

const initialStatuses = (): WorkspaceStatus[] => [
  statusRow("ws-self", [session("ws-self", "main")]),
  statusRow("ws-scratch", [session("ws-scratch#first", "first", false)]),
  statusRow("ws-a", [
    session("ws-a", "main"),
    session("ws-a#one", "one"),
    session("ws-a#two", "two"),
  ]),
];

let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  askListener = null;
  statusListener = null;
  openTabListener = null;
  setSettings = vi.fn(() => Promise.resolve());
  captured.previewPath = null;
  (window as any).jarvis = {
    getWorkspaces: () =>
      new Promise<Workspace[]>((resolve) => {
        resolveWorkspaces = resolve;
      }),
    getSettings: () => Promise.resolve(defaultSettings()),
    setSettings,
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput: () => Promise.resolve(true),
    onGraph: () => () => undefined,
    onGraphChanged: () => () => undefined,
    onWorkspacesChanged: () => () => undefined,
    onToolEvent: () => () => undefined,
    onStatus: (cb: (s: WorkspaceStatus[]) => void) => {
      statusListener = cb;
      return () => {
        statusListener = null;
      };
    },
    onSay: () => () => undefined,
    setVoiceOn: () => undefined,
    onAsk: (cb: (prompt: any) => void) => {
      askListener = cb;
      return () => {
        askListener = null;
      };
    },
    ttsVoices: () => Promise.resolve([]),
    ttsModels: () => Promise.resolve([]),
    listHeadModels: () => Promise.resolve([]),
    getNotesDir: () => Promise.resolve(null),
    pickNotesDir: () => Promise.resolve(null),
    clearNotesDir: () => Promise.resolve(null),
    getAutoAnswer: () => Promise.resolve(false),
    onAutoAnswer: () => () => undefined,
    getTodos: () => Promise.resolve({ todos: [], malformed: [] }),
    todoOp: () => Promise.resolve({ ok: true }),
    onTodos: () => () => undefined,
    getMcpUpdate: () => Promise.resolve(null),
    onMcpUpdate: () => () => undefined,
    getTodoChart: () => Promise.resolve({}),
    onTodoChart: () => () => undefined,
    getTodoProposals: () => Promise.resolve([]),
    onTodoProposals: () => () => undefined,
    onShowTodos: () => () => undefined,
    onPreviewPath: (cb: (path: string) => void) => {
      captured.previewPath = cb;
      return () => {
        captured.previewPath = null;
      };
    },
    onOpenTab: (cb: (workspaceId: string, sessionKey: string) => void) => {
      openTabListener = cb;
      return () => {
        openTabListener = null;
      };
    },
    onUserSubmitted: () => () => undefined,
    onPromptSubmitted: () => () => undefined,
    onSubagents: () => () => undefined,
    askShown: vi.fn(),
    askReady: () => undefined,
    askReply: vi.fn(() => Promise.resolve("sent")),
    askSkip: vi.fn(),
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
  await act(async () => {
    root.render(<App />);
  });
  await act(async () => {
    resolveWorkspaces!([SELF, SCRATCH, PROJECT]);
  });
  await act(async () => {
    statusListener!(initialStatuses());
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const openTab = (workspaceId: string, sessionKey: string) =>
  act(async () => {
    openTabListener!(workspaceId, sessionKey);
  });
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const terminalKey = () =>
  container.querySelector('[data-testid="terminal-key"]')?.textContent ?? null;
const savedPanels = async () => {
  await advance(400);
  return (setSettings.mock.calls.at(-1) as any[])[0].panels;
};
const ask = (question: string, sessionKey: string, ts: number) => ({
  workspaceId: "ws-a",
  sessionKey,
  sessionId: `s-${sessionKey}`,
  ts,
  questions: [
    {
      question,
      header: "",
      multiSelect: false,
      options: [{ label: "Approve", description: "" }],
    },
  ],
});
const shown = (q: string) => container.textContent?.includes(q) ?? false;

describe("App: open-tab", () => {
  it("opens a project's tab from home", async () => {
    await openTab("ws-a", "ws-a#two");
    expect(terminalKey()).toBe("ws-a#two");
    expect((await savedPanels()).workspace.terminal.collapsed).toBe(false);
  });

  it("opens a Scratch tab on home", async () => {
    await openTab("ws-a", "ws-a#one");
    await openTab("ws-scratch", "ws-scratch#first");
    expect(terminalKey()).toBe("ws-scratch#first");
    expect((await savedPanels()).home.terminal.collapsed).toBe(false);
  });

  it("opens the main agent on home", async () => {
    await openTab("ws-a", "ws-a#one");
    await openTab("ws-self", "ws-self");
    expect(terminalKey()).toBe("ws-self");
  });

  it("unfolds the terminal of the project already open", async () => {
    await openTab("ws-a", "ws-a#two");
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="panel-collapse-terminal"]',
        ) as HTMLElement
      ).click();
    });
    expect(terminalKey()).toBeNull();
    await openTab("ws-a", "ws-a#one");
    expect(terminalKey()).toBe("ws-a#one");
    expect((await savedPanels()).workspace.terminal.collapsed).toBe(false);
  });

  it("opens the project but keeps the selection when the tab has closed", async () => {
    await openTab("ws-a", "ws-a#two");
    await openTab("ws-self", "ws-self");
    await openTab("ws-a", "ws-a#gone");
    expect(terminalKey()).toBe("ws-a#two");
    await act(async () => {
      statusListener!([
        statusRow("ws-self", [session("ws-self", "main")]),
        statusRow("ws-scratch", [session("ws-scratch#first", "first", false)]),
        statusRow("ws-a", [
          session("ws-a", "main"),
          session("ws-a#one", "one"),
          session("ws-a#two", "two"),
          session("ws-a#gone", "gone"),
        ]),
      ]);
    });
    expect(terminalKey()).toBe("ws-a#two");
  });

  it("shows the clicked tab's question over an older one", async () => {
    await act(async () => askListener!(ask("First?", "ws-a#one", 1)));
    await act(async () => askListener!(ask("Second?", "ws-a#two", 2)));
    expect(shown("First?")).toBe(true);
    expect(shown("Second?")).toBe(false);
    await openTab("ws-a", "ws-a#two");
    expect(shown("Second?")).toBe(true);
    expect(shown("First?")).toBe(false);
  });

  it("keeps the preview when the project is already on screen", async () => {
    await openTab("ws-a", "ws-a#one");
    await act(async () => captured.previewPath!("C:/x/a.md"));
    await openTab("ws-a", "ws-a#two");
    expect(terminalKey()).toBe("ws-a#two");
    expect(
      container.querySelector('[data-testid="preview-path"]')?.textContent,
    ).toBe("C:/x/a.md");
  });

  const tabTwoBecomes = (change: Partial<SessionStatus>) =>
    act(async () => {
      statusListener!(
        initialStatuses().map((row) => ({
          ...row,
          sessions: row.sessions.map((s) =>
            s.key === "ws-a#two" ? { ...s, ...change } : s,
          ),
        })),
      );
    });

  it("shows an asking tab's question that arrives after the click", async () => {
    await act(async () => askListener!(ask("First?", "ws-a#one", 1)));
    await tabTwoBecomes({ kind: "asking" });
    await openTab("ws-a", "ws-a#two");
    await act(async () => askListener!(ask("Second?", "ws-a#two", 2)));
    expect(shown("Second?")).toBe(true);
    expect(shown("First?")).toBe(false);
  });

  it("keeps the question being answered after a click on a finished tab", async () => {
    await act(async () => askListener!(ask("First?", "ws-a#one", 1)));
    await tabTwoBecomes({ ended: "finished" });
    await openTab("ws-a", "ws-a#two");
    await act(async () => askListener!(ask("Second?", "ws-a#two", 2)));
    expect(shown("First?")).toBe(true);
    expect(shown("Second?")).toBe(false);
  });

  it("unfolds the terminal of a project with no live session", async () => {
    await act(async () => {
      statusListener!(
        initialStatuses().filter((row) => row.workspaceId !== "ws-a"),
      );
    });
    await openTab("ws-a", "ws-a");
    expect(terminalKey()).toBe("ws-a");
    expect((await savedPanels()).workspace.terminal.collapsed).toBe(false);
  });

  it("ignores an unknown workspace", async () => {
    const before = terminalKey();
    await openTab("nope", "nope");
    expect(terminalKey()).toBe(before);
  });
});
