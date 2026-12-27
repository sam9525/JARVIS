// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type { VaultGraph, Workspace } from "../src/shared/types";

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
// the stub prints what the real rail would be handed
vi.mock("../src/renderer/home/WorkspaceRail", () => ({
  default: (p: {
    workspaces: Workspace[];
    homeActive: boolean;
    onSelect: (w: Workspace) => void;
  }) => (
    <div data-testid="rail" data-home={String(p.homeActive)}>
      {p.workspaces.map((w) => w.name).join(",")}
      <button onClick={() => p.onSelect(p.workspaces[0])}>open-first</button>
    </div>
  ),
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

const ws = (id: string, name: string, kind: "vault" | "code"): Workspace => ({
  id,
  name,
  rootPath: `/${name}`,
  kind,
  sourceId: kind === "vault" ? "vault" : "gitnexus",
});
const VAULT = ws("ws-vault", "Notes", "vault");
const REPO = ws("ws-repo", "Gamma", "code");

let workspaceList: Workspace[];
let changed: (() => void) | null;
let graphChanged: ((id: string, g: VaultGraph) => void) | null;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  changed = null;
  graphChanged = null;
  workspaceList = [VAULT];
  (window as any).jarvis = {
    getWorkspaces: () => Promise.resolve(workspaceList),
    getSettings: () => Promise.resolve(defaultSettings()),
    setSettings: () => Promise.resolve(),
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput: () => Promise.resolve(true),
    onGraph: () => () => undefined,
    onGraphChanged: (cb: (id: string, g: VaultGraph) => void) => {
      graphChanged = cb;
      return () => undefined;
    },
    onWorkspacesChanged: (cb: () => void) => {
      changed = cb;
      return () => undefined;
    },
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
    onPreviewPath: () => () => undefined,
    onOpenTab: () => () => undefined,
    onUserSubmitted: () => () => undefined,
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

const rail = () =>
  container.querySelector('[data-testid="rail"]') as HTMLElement;

describe("App: workspaces-changed", () => {
  it("pulls the list again and shows a repo that appeared", async () => {
    await act(async () => root.render(<App />));
    expect(rail().textContent).not.toContain("Gamma");

    workspaceList = [VAULT, REPO];
    await act(async () => changed?.());
    expect(rail().textContent).toContain("Gamma");
  });

  it("goes home when the open workspace disappears", async () => {
    workspaceList = [VAULT, REPO];
    await act(async () => root.render(<App />));
    // leave home onto the vault, as a rail click does
    await act(async () =>
      (container.querySelector("button") as HTMLButtonElement).click(),
    );
    expect(rail().dataset.home).toBe("false");

    workspaceList = [REPO];
    await act(async () => changed?.());
    expect(rail().dataset.home).toBe("true");
  });

  it("says the index is empty once the open project has one", async () => {
    workspaceList = [{ ...REPO, sourceId: "unknown" }];
    await act(async () => root.render(<App />));
    await act(async () =>
      (container.querySelector("button") as HTMLButtonElement).click(),
    );
    expect(container.textContent).toContain("No GitNexus index");
    expect(container.textContent).toContain("SRC UNKNOWN");

    workspaceList = [REPO];
    await act(async () => changed?.());
    expect(container.textContent).toContain("Index is empty");
    expect(container.textContent).toContain("SRC GITNEXUS");

    workspaceList = [{ ...REPO, sourceId: "graphify" }];
    await act(async () => changed?.());
    expect(container.querySelector('[data-testid="empty-graph"]')).toBeNull();
  });

  it("speaks of symbols for an empty symbol graph", async () => {
    (window as any).jarvis.getSettings = () =>
      Promise.resolve({ ...defaultSettings(), codeGraphLevel: "symbol" });
    workspaceList = [REPO];
    await act(async () => root.render(<App />));
    await act(async () =>
      (container.querySelector("button") as HTMLButtonElement).click(),
    );
    expect(container.textContent).toContain("No symbols in the index");
  });

  it("shows a graph pushed for the open project", async () => {
    workspaceList = [REPO];
    await act(async () => root.render(<App />));
    await act(async () =>
      (container.querySelector("button") as HTMLButtonElement).click(),
    );
    expect(container.textContent).toContain("Index is empty");
    await act(async () =>
      graphChanged?.(REPO.id, {
        nodes: [{ id: "a.ts", type: "note" }],
        edges: [],
      }),
    );
    expect(container.textContent).not.toContain("Index is empty");
  });
});
