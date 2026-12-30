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
import type { AskPrompt } from "../src/main/ask-mapper";
import { gateWrites } from "../src/renderer/review/gate-writes";
import {
  ASK_Z,
  SETTINGS_Z,
  TITLE_BAR_H,
} from "../src/renderer/ui/panel-layout";

// heavy visual children are stubs — this suite is about App's review panel
const nullComponent = vi.hoisted(() => ({ default: () => null }));
const terminal = vi.hoisted(
  () => ({}) as { typed(key: string): void; exit(key: string): void },
);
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
  onTerminalExit: (cb: (key: string) => void) => {
    terminal.exit = cb;
    return () => undefined;
  },
  onTerminalTyped: (cb: (key: string) => void) => {
    terminal.typed = cb;
    return () => undefined;
  },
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
const OTHER = "repo#2";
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
    sessions: [
      session,
      { ...session, key: OTHER, label: "other", kind: "idle", live: true },
    ],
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
let pushAsk!: (p: AskPrompt) => void;
let openTab!: (workspaceId: string, key: string) => void;
let ptyInput: ReturnType<typeof vi.fn>;
let askShown: ReturnType<typeof vi.fn>;
let askSkip: ReturnType<typeof vi.fn>;
let setSettings: ReturnType<typeof vi.fn>;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  settings = defaultSettings();
  ptyInput = vi.fn(() => Promise.resolve(true));
  askShown = vi.fn();
  askSkip = vi.fn();
  setSettings = vi.fn(() => Promise.resolve());
  const off = () => () => undefined;
  (window as any).jarvis = {
    getWorkspaces: () => Promise.resolve([REPO]),
    getSettings: () => Promise.resolve(settings),
    setSettings,
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput,
    askShown,
    askSkip,
    askReply: vi.fn(() => Promise.resolve("sent")),
    onAsk: (cb: typeof pushAsk) => {
      pushAsk = cb;
      return () => undefined;
    },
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
    onOpenTab: (cb: typeof openTab) => {
      openTab = cb;
      return () => undefined;
    },
    onShowTodos: off,
    onPromptSubmitted: off,
    onSubagents: off,
    getPipelines: () =>
      Promise.resolve([PIPELINE, { ...PIPELINE, sessionKey: OTHER }]),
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
const start = async () => {
  await act(async () => root.render(<App />));
  await act(async () => pushStatus([status(true, "asking")]));
};
/** presses the Review button of the first or second tab in Progress */
const pressReview = async (tab: 0 | 1) => {
  if (!$("progress-panel")) await click($("progress-toggle"));
  await click(
    [...$("progress-panel")!.querySelectorAll("button")].filter(
      (b) => b.textContent === "Review",
    )[tab],
  );
};
const openReview = async () => {
  await start();
  await pressReview(0);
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

const question = (
  key: string,
  ts: number,
  header: string,
  options: string[],
): AskPrompt => ({
  workspaceId: REPO.id,
  sessionKey: key,
  sessionId: `s-${key}`,
  ts,
  questions: [
    {
      header,
      question: `${header} of ${key}?`,
      multiSelect: false,
      options: options.map((label) => ({ label, description: "" })),
    },
  ],
});
const gateOf = (key: string, ts: number) =>
  question(key, ts, "Manual check", ["Checked, merge", "Merge, check later"]);
const specOf = (key: string, ts: number) =>
  question(key, ts, "Spec", ["Approve", "Review in browser"]);
const ask = (p: AskPrompt) => act(async () => pushAsk(p));
const clear = (p: AskPrompt) => ask({ ...p, questions: [] });
const zOf = (testId: string) => Number($(testId)!.style.zIndex);
const reviewText = () => $("panel-review")?.textContent ?? "";
const saved = async (): Promise<Settings> => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 450));
  });
  return setSettings.mock.calls.at(-1)![0] as Settings;
};

describe("App: review gate", () => {
  beforeEach(start);

  it("opens the review for a gate, not the question panel", async () => {
    await ask(gateOf(KEY, 1));
    expect($("panel-review")).not.toBeNull();
    expect($("review-option-0")).not.toBeNull();
    expect($("panel-ask")).toBeNull();
    expect(askShown.mock.calls).toEqual([[KEY, 1]]);
  });

  it("names the project and counts the questions behind the gate", async () => {
    const badge = () =>
      $("panel-title-review")!.querySelector('[title^="Repo"]')?.textContent;
    await ask(gateOf(KEY, 1));
    expect(badge()).toBe("Repo");
    await ask(specOf(OTHER, 2));
    expect(badge()).toBe("Repo · 1 more waiting");
  });

  it("waits behind an open question", async () => {
    await ask(specOf(OTHER, 1));
    await ask(gateOf(KEY, 2));
    expect($("panel-ask")).not.toBeNull();
    expect($("panel-review")).toBeNull();
    await clear(specOf(OTHER, 1));
    expect($("panel-ask")).toBeNull();
    expect($("review-option-0")).not.toBeNull();
  });

  it("holds a question back until the gate is answered", async () => {
    await ask(gateOf(KEY, 1));
    await ask(specOf(OTHER, 2));
    expect($("panel-ask")).toBeNull();
    await clear(gateOf(KEY, 1));
    expect($("panel-ask")).not.toBeNull();
    await exitPlayed();
    expect($("panel-review")).toBeNull();
  });

  it("shows two gates one after the other", async () => {
    await ask(gateOf(KEY, 1));
    await ask(gateOf(OTHER, 2));
    expect(reviewText()).toContain("REVIEW · RING SNAP");
    await clear(gateOf(KEY, 1));
    expect(reviewText()).toContain("REVIEW · OTHER");
  });

  it("writes the picked option as separate writes", async () => {
    const gate = gateOf(KEY, 1);
    await ask(gate);
    await click($("review-option-1"));
    await exitPlayed();
    expect(ptyInput.mock.calls).toEqual(
      gateWrites(gate, { option: 1 }).map((w) => [KEY, w]),
    );
  });

  it("puts the gate off with the X, and Review brings it back", async () => {
    await ask(gateOf(KEY, 1));
    await ask(specOf(OTHER, 2));
    await click($("panel-close-review"));
    await exitPlayed();
    expect($("panel-review")).toBeNull();
    expect($("panel-ask")).not.toBeNull();
    expect(askSkip).not.toHaveBeenCalled();
    await pressReview(0);
    expect($("review-option-0")).not.toBeNull();
    expect($("panel-ask")).toBeNull();
  });

  it("brings a put-off gate back when its alert is clicked", async () => {
    // a stored, folded terminal is what a stale layout write would restore
    await act(async () => openTab(REPO.id, OTHER));
    await click($("panel-collapse-terminal"));
    await ask(gateOf(KEY, 1));
    await click($("panel-close-review"));
    await exitPlayed();
    expect($("panel-review")).toBeNull();
    await act(async () => openTab(REPO.id, KEY));
    expect($("review-option-0")).not.toBeNull();
    const { workspace } = (await saved()).panels;
    expect(workspace.terminal!.collapsed).toBe(false);
    const layers = Object.values(workspace).map((p) => p.z);
    expect(new Set(layers).size).toBe(layers.length);
  });

  it("opens without the bar once a typed key dropped the gate", async () => {
    await ask(gateOf(KEY, 1));
    await act(async () => terminal.typed(KEY));
    await exitPlayed();
    await pressReview(0);
    expect(reviewText()).toContain("Answer in the terminal");
    expect($("review-option-0")).toBeNull();
  });

  it("opens without the bar for another question, left in its place", async () => {
    await ask(specOf(OTHER, 1));
    await ask(question(KEY, 2, "Merge", ["Stop here", "Fix and retry"]));
    await pressReview(0);
    expect(reviewText()).toContain("REVIEW · RING SNAP");
    expect(reviewText()).toContain("Answer in the terminal");
    expect($("panel-ask")!.textContent).toContain(`Spec of ${OTHER}?`);
  });

  it("holds a gate back while another tab's review is open by hand", async () => {
    await ask(gateOf(KEY, 1));
    await pressReview(1);
    expect(reviewText()).toContain("REVIEW · OTHER");
    expect($("review-option-0")).toBeNull();
    await click($("panel-close-review"));
    await exitPlayed();
    expect(reviewText()).toContain("REVIEW · RING SNAP");
    expect($("review-option-0")).not.toBeNull();
  });

  it("closes a review opened by hand when another gate's alert is clicked", async () => {
    await pressReview(0);
    await ask(gateOf(OTHER, 1));
    expect(reviewText()).toContain("REVIEW · RING SNAP");
    await act(async () => openTab(REPO.id, OTHER));
    expect(reviewText()).toContain("REVIEW · OTHER");
    expect($("review-option-0")).not.toBeNull();
  });

  it("adds the bar to a review opened by hand when its tab asks", async () => {
    await pressReview(0);
    expect($("review-option-0")).toBeNull();
    await ask(gateOf(KEY, 1));
    expect($("review-option-0")).not.toBeNull();
  });

  it("says the gate waits while another question is on screen", async () => {
    await pressReview(0);
    await ask(specOf(OTHER, 1));
    await ask(gateOf(KEY, 2));
    expect(reviewText()).toContain("Waits for the open question");
    expect($("review-option-0")).toBeNull();
    await clear(specOf(OTHER, 1));
    expect($("review-option-0")).not.toBeNull();
  });

  it("keeps the next gate when the closed one is cleared mid-exit", async () => {
    await ask(gateOf(KEY, 1));
    await ask(gateOf(OTHER, 2));
    await click($("panel-close-review"));
    await clear(gateOf(KEY, 1));
    expect(reviewText()).toContain("REVIEW · OTHER");
    await exitPlayed();
    expect(reviewText()).toContain("REVIEW · OTHER");
    expect($("review-option-0")).not.toBeNull();
  });

  it("puts the closed gate off when another tab's question comes up mid-exit", async () => {
    await ask(gateOf(KEY, 1));
    await ask(specOf(OTHER, 2));
    await click($("panel-close-review"));
    await act(async () => openTab(REPO.id, OTHER));
    await exitPlayed();
    await clear(specOf(OTHER, 2));
    expect($("panel-review")).toBeNull();
  });

  it.each([
    ["Review", () => pressReview(0)],
    ["the alert", () => act(async () => openTab(REPO.id, KEY))],
  ])(
    "keeps a half-answered question on its page when %s asks for a gate",
    async (_, bring) => {
      const two: AskPrompt = {
        ...specOf(OTHER, 1),
        questions: [
          ...specOf(OTHER, 1).questions,
          ...question(OTHER, 1, "Plan", ["Approve", "Revise"]).questions,
        ],
      };
      await ask(two);
      await ask(gateOf(KEY, 2));
      await click($("panel-ask")!.querySelector('[data-testid^="ask-option"]'));
      // the answer's own Enter comes in a later write
      await exitPlayed();
      expect($("panel-ask")!.textContent).toContain("Question 2 of 2");
      await bring();
      expect($("panel-ask")!.textContent).toContain("Question 2 of 2");
      expect($("review-option-0")).toBeNull();
      await clear(two);
      expect($("review-option-0")).not.toBeNull();
    },
  );

  it("writes nothing from a gate that is on its way out", async () => {
    await ask(gateOf(KEY, 1));
    await act(async () => terminal.typed(KEY));
    // the bar stays as it was while the exit plays
    await click($("review-option-0"));
    await exitPlayed();
    expect(ptyInput).not.toHaveBeenCalled();
    expect($("panel-review")).toBeNull();
  });

  it("draws at the question layer and never saves that layer", async () => {
    await ask(gateOf(KEY, 1));
    expect(zOf("panel-review")).toBe(ASK_Z);
    await click($("panel-collapse-review"));
    const review = (await saved()).panels.home.review!;
    expect(review.collapsed).toBe(true);
    expect(review.z).toBeLessThan(SETTINGS_Z);
  });

  it("opens a file above the gate, and a new gate above that file", async () => {
    await ask(gateOf(KEY, 1));
    await openUnread();
    expect($("preview-path")?.textContent).toBe("/wt/ring/src/b.ts");
    expect(zOf("panel-preview")).toBeGreaterThan(zOf("panel-review"));
    await ask(gateOf(OTHER, 2));
    await clear(gateOf(KEY, 1));
    expect(reviewText()).toContain("REVIEW · OTHER");
    expect(zOf("panel-review")).toBeGreaterThan(zOf("panel-preview"));
  });

  it("shows the next gate when the open one's session ends", async () => {
    await ask(gateOf(KEY, 1));
    await ask(gateOf(OTHER, 2));
    await act(async () => terminal.exit(KEY));
    expect(reviewText()).toContain("REVIEW · OTHER");
  });
});

describe("App: review gate over a folded review", () => {
  it("unfolds it", async () => {
    settings.panels.home.review = {
      x: 60,
      y: 60,
      w: 600,
      h: 400,
      collapsed: true,
      z: 20,
    };
    await start();
    await ask(gateOf(KEY, 1));
    expect($("review-option-0")).not.toBeNull();
    expect(parseFloat($("panel-review")!.style.height)).toBeGreaterThan(
      TITLE_BAR_H,
    );
  });
});
