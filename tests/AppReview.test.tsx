// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type { Review } from "../src/shared/review";
import type {
  Pipeline,
  SessionStatus,
  Settings,
  StatusKind,
  Workspace,
  WorkspaceStatus,
} from "../src/shared/types";
import { TITLE_BAR_H } from "../src/renderer/ui/panel-layout";

// heavy visual children are stubs — this suite is about App's review panel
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
vi.mock("../src/renderer/preview/Preview", () => ({
  default: ({ path }: { path?: string }) => (
    <div data-testid="preview-path">{path}</div>
  ),
}));

import App from "../src/renderer/App";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const REPO: Workspace = {
  id: "repo",
  name: "Repo",
  rootPath: "/repo",
  kind: "code",
  sourceId: "gitnexus",
};
const KEY = "repo#1";
const status = (live: boolean, kind: StatusKind): WorkspaceStatus => {
  const session: SessionStatus = {
    key: KEY,
    label: "ring snap",
    kind,
    live,
    call: "",
    since: 0,
    worktree: true,
  };
  return {
    workspaceId: REPO.id,
    kind,
    call: "",
    since: 0,
    reads: 0,
    edits: 0,
    sessions: [session],
  };
};
const PIPELINE: Pipeline = {
  workspaceId: REPO.id,
  sessionKey: KEY,
  sessionId: "s",
  step: "manual-check",
  from: "spec",
  ts: 1,
};
const REVIEW: Review = {
  branch: "feature/ring",
  folder: "/wt/ring",
  changed: [{ id: "src/a.ts", status: "modified" }],
  changedTests: 0,
  affectedTotal: 1,
  unreadTotal: 1,
  unread: [{ id: "src/b.ts", imports: ["src/a.ts"] }],
  hubs: [],
  edges: [{ source: "src/b.ts", target: "src/a.ts" }],
  checks: "",
  noReads: false,
  noIndex: false,
};

let settings: Settings;
let pushStatus!: (s: WorkspaceStatus[]) => void;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  settings = defaultSettings();
  const off = () => () => undefined;
  (window as any).jarvis = {
    getWorkspaces: () => Promise.resolve([REPO]),
    getSettings: () => Promise.resolve(settings),
    setSettings: () => Promise.resolve(),
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput: () => Promise.resolve(true),
    onGraph: off,
    onGraphChanged: off,
    onWorkspacesChanged: off,
    askReady: () => undefined,
    onToolEvent: off,
    onStatus: (cb: typeof pushStatus) => {
      pushStatus = cb;
      return () => undefined;
    },
    onSay: off,
    setVoiceOn: () => undefined,
    ttsVoices: () => Promise.resolve([]),
    ttsModels: () => Promise.resolve([]),
    listHeadModels: () => Promise.resolve([]),
    getNotesDir: () => Promise.resolve(null),
    getAutoAnswer: () => Promise.resolve(false),
    onAutoAnswer: off,
    getTodos: () => new Promise(() => undefined),
    onTodos: off,
    getMcpUpdate: () => Promise.resolve(null),
    onMcpUpdate: off,
    getTodoChart: () => Promise.resolve({}),
    onTodoChart: off,
    getTodoProposals: () => Promise.resolve([]),
    onTodoProposals: off,
    onUserSubmitted: off,
    onPreviewPath: off,
    onOpenTab: () => () => undefined,
    onShowTodos: off,
    onPromptSubmitted: off,
    onSubagents: off,
    getPipelines: () => Promise.resolve([PIPELINE]),
    onPipelines: off,
    getReview: () => Promise.resolve({ ok: true, review: REVIEW }),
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
const click = (el: Element | null | undefined) =>
  act(async () => (el as HTMLElement).click());
// Panel unmounts on a timer once its exit animation has run
const exitPlayed = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });
const openReview = async () => {
  await act(async () => root.render(<App />));
  await act(async () => pushStatus([status(true, "asking")]));
  await click($("progress-toggle"));
  await click(
    [...$("progress-panel")!.querySelectorAll("button")].find(
      (b) => b.textContent === "Review",
    ),
  );
};
const openUnread = () => click(container.querySelector('[title="src/b.ts"]'));

describe("App: review panel", () => {
  it("opens titled with the tab's label", async () => {
    await openReview();
    expect($("panel-review")?.textContent).toContain("REVIEW · RING SNAP");
    expect($("panel-review")?.textContent).toContain("b.ts");
  });

  it("unfolds a review that was left folded", async () => {
    settings.panels.home.review = {
      x: 60,
      y: 60,
      w: 600,
      h: 400,
      collapsed: true,
      z: 20,
    };
    await openReview();
    expect($("panel-review")?.textContent).toContain("b.ts");
  });

  it.each([false, true])(
    "opens an unread file above it (preview folded: %s)",
    async (collapsed) => {
      settings.panels.home.preview = {
        x: 60,
        y: 60,
        w: 400,
        h: 400,
        collapsed,
        z: 20,
      };
      await openReview();
      await openUnread();
      expect($("preview-path")?.textContent).toBe("/wt/ring/src/b.ts");
      const preview = $("panel-preview")!.style;
      expect(parseFloat(preview.height)).toBeGreaterThan(TITLE_BAR_H);
      expect(Number(preview.zIndex)).toBeGreaterThan(
        Number($("panel-review")!.style.zIndex),
      );
    },
  );

  it.each([
    ["its session crashed", [status(false, "crashed")]],
    ["its session is gone", []],
  ])("closes once %s", async (_name, next) => {
    await openReview();
    await act(async () => pushStatus(next));
    // the content stays while the exit plays
    expect($("panel-review")?.textContent).toContain("RING SNAP");
    await exitPlayed();
    expect($("panel-review")).toBeNull();
  });

  it("stays open while its session is live", async () => {
    await openReview();
    await act(async () => pushStatus([status(true, "working")]));
    await exitPlayed();
    expect($("panel-review")).not.toBeNull();
  });
});
