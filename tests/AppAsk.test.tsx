// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type { Workspace } from "../src/shared/types";

const nullComponent = vi.hoisted(() => ({ default: () => null }));
const captured = vi.hoisted(() => ({
  typed: null as ((key: string) => void) | null,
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
  ...nullComponent,
  onTerminalExit: () => () => undefined,
  onTerminalTyped: (cb: (key: string) => void) => {
    captured.typed = cb;
    return () => undefined;
  },
}));
// counts mounts, so a test can tell a fresh preview from a reused one
const previewMounts = vi.hoisted(() => ({ count: 0 }));
vi.mock("../src/renderer/preview/Preview", () => ({
  default: function PreviewStub({
    path,
    nodeId,
    line,
    pinned,
    onNavigate,
  }: {
    path?: string;
    nodeId?: string;
    line?: number;
    pinned?: boolean;
    onNavigate?: (nodeId: string) => void;
  }) {
    const [mount] = React.useState(() => ++previewMounts.count);
    return (
      <div
        data-testid="preview"
        data-pinned={String(pinned)}
        data-mount={mount}
        data-node={nodeId}
        data-line={line}
      >
        {path && <div data-testid="preview-path">{path}</div>}
        {nodeId && (
          <button data-testid="follow" onClick={() => onNavigate?.("other")} />
        )}
      </div>
    );
  },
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
import {
  ASK_Z,
  PREVIEW_Z,
  SETTINGS_Z,
  TITLE_BAR_H,
} from "../src/renderer/ui/panel-layout";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
(HTMLCanvasElement.prototype as any).getContext = () => null;

let askListener: ((prompt: any) => void) | null = null;
let listeningWhenReady: boolean[] = [];
let previewPathListener: ((path: string) => void) | null = null;
let autoAnswerListener: ((on: boolean) => void) | null = null;
let toolListener: ((e: any) => void) | null = null;
let resolveWorkspaces: ((list: Workspace[]) => void) | null = null;

const ORCHESTRATOR: Workspace = {
  id: "ws-self",
  name: "Self",
  rootPath: "/self",
  kind: "vault",
  sourceId: "vault",
  isSelf: true,
};

let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  askListener = null;
  listeningWhenReady = [];
  autoAnswerListener = null;
  captured.typed = null;
  (window as any).jarvis = {
    getWorkspaces: () =>
      new Promise<Workspace[]>((resolve) => {
        resolveWorkspaces = resolve;
      }),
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
    onToolEvent: (cb: (e: any) => void) => {
      toolListener = cb;
      return () => undefined;
    },
    onStatus: () => () => undefined,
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
    onAutoAnswer: (cb: (on: boolean) => void) => {
      autoAnswerListener = cb;
      return () => {
        autoAnswerListener = null;
      };
    },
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
      previewPathListener = cb;
      return () => {
        previewPathListener = null;
      };
    },
    onOpenTab: () => () => undefined,
    onUserSubmitted: () => () => undefined,
    onPromptSubmitted: () => () => undefined,
    onSubagents: () => () => undefined,
    askShown: vi.fn(),
    askReady: () => {
      listeningWhenReady.push(askListener !== null);
    },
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
    resolveWorkspaces!([ORCHESTRATOR]);
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const ask = (question: string, sessionKey = "ws-self", offered = false) => ({
  workspaceId: "ws-self",
  sessionKey,
  sessionId: `s-${sessionKey}`,
  ts: 1,
  ...(offered ? { offered: true as const } : {}),
  questions: [
    {
      question,
      header: "",
      multiSelect: false,
      options: [{ label: "Approve", description: "" }],
    },
  ],
});
const clear = (sessionKey = "ws-self") => ({
  ...ask("", sessionKey),
  questions: [],
});
const send = (p: any) => act(async () => askListener!(p));
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const shown = (q: string) => container.textContent?.includes(q) ?? false;

describe("App: an offered ask is held before it shows", () => {
  it("shows a plain ask at once", async () => {
    await send(ask("Plain?"));
    expect(shown("Plain?")).toBe(true);
  });

  it("holds an offered ask for 2000 ms", async () => {
    await send(ask("Held?", "ws-self", true));
    await advance(1999);
    expect(shown("Held?")).toBe(false);
    await advance(1);
    expect(shown("Held?")).toBe(true);
  });

  it("drops an offered ask that clears during the hold", async () => {
    await send(ask("Gone?", "ws-self", true));
    await advance(500);
    await send(clear());
    await advance(2000);
    expect(shown("Gone?")).toBe(false);
  });

  it("restarts the hold for a second offered ask", async () => {
    await send(ask("Again?", "ws-self", true));
    await advance(1500);
    await send(ask("Again?", "ws-self", true));
    await advance(1500);
    expect(shown("Again?")).toBe(false);
    await advance(500);
    expect(shown("Again?")).toBe(true);
  });

  it("drops an offered ask the user types over", async () => {
    await send(ask("Typed?", "ws-self", true));
    await advance(500);
    await act(async () => captured.typed!("ws-self"));
    await advance(2000);
    expect(shown("Typed?")).toBe(false);
  });

  it("drops an offered ask when a new prompt starts the turn", async () => {
    await send(ask("Prompted?", "ws-self", true));
    await advance(500);
    await act(async () =>
      toolListener!({
        sessionId: "s-ws-self",
        workspaceId: "ws-self",
        sessionKey: "ws-self",
        phase: "pre",
        tool: "Prompt",
        nodeIds: [],
        ts: 2,
      }),
    );
    await advance(2000);
    expect(shown("Prompted?")).toBe(false);
  });

  it("holds one session without delaying another", async () => {
    await send(ask("Alpha?", "ws-self", true));
    await send(ask("Beta?", "ws-self#1"));
    expect(shown("Beta?")).toBe(true);
    expect(shown("Alpha?")).toBe(false);
    await advance(2000);
    expect(shown("Beta?")).toBe(true);
    expect(shown("Alpha?")).toBe(false);
    await act(async () => captured.typed!("ws-self#1"));
    expect(shown("Alpha?")).toBe(true);
  });
});

describe("App: questions wait in a queue", () => {
  const queued = (question: string, sessionKey: string, ts: number) => ({
    ...ask(question, sessionKey),
    ts,
  });
  const A = queued("Alpha?", "ws-self#1", 1);
  const B = queued("Beta?", "ws-self#2", 2);
  const C = queued("Gamma?", "ws-self#3", 3);
  const type = (key: string) => act(async () => captured.typed!(key));

  it("a second question waits for the first", async () => {
    await send(A);
    await send(B);
    expect(shown("Alpha?")).toBe(true);
    expect(shown("Beta?")).toBe(false);
  });

  it("a newer question does not replace the shown one", async () => {
    await send(B);
    await send(A);
    expect(shown("Beta?")).toBe(true);
    expect(shown("Alpha?")).toBe(false);
  });

  it("several queued questions open one after another", async () => {
    await send(A);
    await send(B);
    await send(C);
    await type(A.sessionKey);
    expect(shown("Beta?")).toBe(true);
    expect(shown("Gamma?")).toBe(false);
    await type(B.sessionKey);
    expect(shown("Gamma?")).toBe(true);
  });

  it("typing in a waiting session drops only that question", async () => {
    await send(A);
    await send(B);
    await send(C);
    await type(B.sessionKey);
    expect(shown("Alpha?")).toBe(true);
    await type(A.sessionKey);
    expect(shown("Gamma?")).toBe(true);
    expect(shown("Beta?")).toBe(false);
  });

  it("the X opens the next question", async () => {
    await send(A);
    await send(B);
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="panel-close-ask"]',
        ) as HTMLElement
      ).click();
    });
    await advance(500);
    expect(shown("Alpha?")).toBe(false);
    expect(shown("Beta?")).toBe(true);
  });

  it("the shown session re-asks in place", async () => {
    await send(A);
    await send(B);
    await send(queued("Alpha again?", A.sessionKey, 3));
    expect(shown("Alpha again?")).toBe(true);
    expect(shown("Beta?")).toBe(false);
  });

  it("the session clears the head and the next opens", async () => {
    await send(A);
    await send(B);
    await send(clear(A.sessionKey));
    expect(shown("Beta?")).toBe(true);
  });

  it("askShown is sent once per shown question", async () => {
    const askShown = (window as any).jarvis.askShown as ReturnType<
      typeof vi.fn
    >;
    await send(A);
    await send(B);
    expect(askShown.mock.calls).toEqual([[A.sessionKey, 1]]);
    await type(A.sessionKey);
    expect(askShown.mock.calls).toEqual([
      [A.sessionKey, 1],
      [B.sessionKey, 2],
    ]);
  });

  it('"No, go back" on a confirm opens the next', async () => {
    await send({
      ...A,
      source: "confirm" as const,
      questions: [
        {
          question: "Switch model?",
          header: "",
          multiSelect: false,
          options: [
            { label: "Yes, switch", description: "", keys: "1" },
            { label: "No, go back", description: "", keys: "2" },
          ],
        },
      ],
    });
    await send(B);
    expect(shown("Switch model?")).toBe(true);
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-option-1"]') as HTMLElement
      ).click();
    });
    await advance(200);
    expect(shown("Switch model?")).toBe(false);
    expect(shown("Beta?")).toBe(true);
  });
});

describe("App: a plain-text question's reply", () => {
  const textAsk = (question: string) => ({
    ...ask(question),
    source: "text" as const,
    questions: [
      {
        question,
        header: "",
        multiSelect: false,
        options: [{ label: "Fast", description: "", reply: "1. Fast" }],
      },
    ],
  });
  const clickOption = async () => {
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-option-0"]') as HTMLElement
      ).click();
    });
    await advance(200);
  };

  it("drops a text ask once its reply is sent", async () => {
    (window as any).jarvis.hasUnsentInput = () => Promise.resolve(false);
    await send(textAsk("Which?"));
    expect(shown("Which?")).toBe(true);
    await clickOption();
    expect(shown("Which?")).toBe(false);
  });

  it("a text clear drops the session's text question", async () => {
    await send(textAsk("Which?"));
    await send({ ...clear(), source: "text" });
    expect(shown("Which?")).toBe(false);
  });

  it("a text clear leaves an AskUserQuestion open", async () => {
    await send(ask("Real?"));
    await send({ ...clear(), source: "text" });
    expect(shown("Real?")).toBe(true);
  });

  it("a text clear does not cancel an offered hold", async () => {
    await send(ask("Held?", "ws-self", true));
    await send({ ...clear(), source: "text" });
    await advance(2000);
    expect(shown("Held?")).toBe(true);
  });

  it("keeps a text ask whose reply is refused for a draft", async () => {
    (window as any).jarvis.hasUnsentInput = () => Promise.resolve(true);
    await send(textAsk("Which?"));
    await clickOption();
    expect(shown("Which?")).toBe(true);
    expect(shown("clear the draft first")).toBe(true);
  });

  it("reports no terminal for a text reply that cannot be written", async () => {
    (window as any).jarvis.hasUnsentInput = () => Promise.resolve(false);
    (window as any).jarvis.ptyInput = () => Promise.resolve(false);
    await send(textAsk("Which?"));
    await clickOption();
    expect(shown("Which?")).toBe(true);
    expect(shown("no terminal is open for this session")).toBe(true);
  });
});

describe("App: a question restored after a restart", () => {
  const stub = () => (window as any).jarvis;
  const ptyInput = () => stub().ptyInput as ReturnType<typeof vi.fn>;
  beforeEach(() => {
    stub().ptyInput = vi.fn(() => Promise.resolve(true));
  });
  const restoredTool = (question: string, sessionKey?: string, ts = 1) => ({
    ...ask(question, sessionKey),
    ts,
    source: "text" as const,
    restored: "tool" as const,
  });
  const restoredText = (question: string) => ({
    ...restoredTool(question),
    restored: "text" as const,
    questions: [
      {
        question,
        header: "",
        multiSelect: false,
        options: [{ label: "Fast", description: "", reply: "1. Fast" }],
      },
    ],
  });
  const confirmAsk = (options: { label: string; keys: string }[]) => ({
    ...ask("Resume this session?"),
    source: "confirm" as const,
    questions: [
      {
        question: "Resume this session?",
        header: "",
        multiSelect: false,
        options: options.map((o) => ({ ...o, description: "" })),
      },
    ],
  });
  const click = async (testId: string) => {
    await act(async () => {
      (
        container.querySelector(`[data-testid="${testId}"]`) as HTMLElement
      ).click();
    });
    await advance(500);
  };

  it("sends the answer once through askReply and closes on sent", async () => {
    await send(restoredTool("Spec ok?"));
    await click("ask-option-0");
    expect(stub().askReply).toHaveBeenCalledTimes(1);
    expect(stub().askReply).toHaveBeenCalledWith(
      "ws-self",
      expect.stringContaining('"Spec ok?" → Approve'),
    );
    expect(ptyInput()).not.toHaveBeenCalled();
    expect(shown("Spec ok?")).toBe(false);
  });

  it.each([
    ["draft", "clear the draft first"],
    ["unsent", "not sent — press Enter in the terminal"],
  ])("stays open on %s", async (result, hint) => {
    stub().askReply = vi.fn(() => Promise.resolve(result));
    await send(restoredTool("Spec ok?"));
    await click("ask-option-0");
    expect(shown("Spec ok?")).toBe(true);
    expect(shown(hint)).toBe(true);
  });

  it("keeps a newer question that arrives before the reply is confirmed", async () => {
    let confirm!: (result: string) => void;
    stub().askReply = vi.fn(() => new Promise((r) => (confirm = r)));
    await send(restoredTool("Old?"));
    await click("ask-option-0");
    await send({ ...ask("New?"), ts: 300 });
    await act(async () => confirm("sent"));
    expect(shown("New?")).toBe(true);
  });

  it("sends a restored plain-text answer without an Enter", async () => {
    await send(restoredText("Which?"));
    await click("ask-option-0");
    expect(stub().askReply.mock.calls).toEqual([["ws-self", "1. Fast"]]);
    expect(ptyInput()).not.toHaveBeenCalled();
    expect(shown("Which?")).toBe(false);
  });

  it.each([
    ["tool", restoredTool("Closed?")],
    ["text", restoredText("Closed?")],
  ])("the X ends a restored %s question", async (_kind, prompt) => {
    await send(prompt);
    await click("panel-close-ask");
    expect(stub().askSkip.mock.calls).toEqual([["ws-self"]]);
    expect(shown("Closed?")).toBe(false);
  });

  it("reports ready for questions only once it listens for them", () => {
    expect(listeningWhenReady).toEqual([true]);
  });

  it("a text clear closes a restored tool question", async () => {
    await send(restoredTool("Ended?"));
    await send({ ...clear(), source: "text" });
    expect(shown("Ended?")).toBe(false);
  });

  it("the X on a live question does not end it", async () => {
    await send(ask("Live?"));
    await click("panel-close-ask");
    expect(shown("Live?")).toBe(false);
    expect(stub().askSkip).not.toHaveBeenCalled();
    expect(ptyInput()).not.toHaveBeenCalled();
  });

  it("the X on a one-option confirm types that option's keys", async () => {
    await send(confirmAsk([{ label: "Resume as-is", keys: "\x1b" }]));
    await click("panel-close-ask");
    expect(ptyInput().mock.calls).toEqual([["ws-self", "\x1b"]]);
    expect(shown("Resume this session?")).toBe(false);
  });

  it("the X on a two-option confirm types nothing", async () => {
    await send(
      confirmAsk([
        { label: "Yes", keys: "1" },
        { label: "No", keys: "2" },
      ]),
    );
    await click("panel-close-ask");
    expect(ptyInput()).not.toHaveBeenCalled();
    expect(shown("Resume this session?")).toBe(false);
  });

  it("shows the older of two questions restored together first", async () => {
    await act(async () => {
      askListener!(restoredTool("Newer?", "ws-self#1", 200));
      askListener!(restoredTool("Older?", "ws-self#2", 100));
    });
    expect(shown("Older?")).toBe(true);
    expect(shown("Newer?")).toBe(false);
    await click("panel-close-ask");
    expect(shown("Older?")).toBe(false);
    expect(shown("Newer?")).toBe(true);
  });
});

describe("App: Skip on an aside text question", () => {
  it("drops the panel, calls askSkip once and types nothing", async () => {
    const askSkip = vi.fn();
    const ptyInput = vi.fn(() => Promise.resolve(true));
    (window as any).jarvis.askSkip = askSkip;
    (window as any).jarvis.ptyInput = ptyInput;
    const base = ask("Aside?");
    await send({
      ...base,
      source: "text" as const,
      questions: [
        {
          ...base.questions[0],
          aside: true,
          options: [{ label: "Fast", description: "", reply: "1. Fast" }],
        },
      ],
    });
    expect(shown("Aside?")).toBe(true);
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-skip"]') as HTMLElement
      ).click();
    });
    await advance(200);
    expect(shown("Aside?")).toBe(false);
    expect(askSkip).toHaveBeenCalledTimes(1);
    expect(askSkip).toHaveBeenCalledWith("ws-self");
    expect(ptyInput).not.toHaveBeenCalled();
  });
});

describe("App: the auto-answer button follows main", () => {
  it("turns to AUTO ON when main pushes true", async () => {
    expect(container.textContent).not.toContain("AUTO ON");
    await act(async () => autoAnswerListener!(true));
    expect(container.textContent).toContain("AUTO ON");
  });
});

describe("App: the release note gate", () => {
  const NOTE = "C:/tmp/rn-0.7.0.md";
  const gate = (question: string, answer?: string) => ({
    ...ask(question),
    questions: [
      {
        question,
        header: "Release note",
        multiSelect: false,
        options: [
          { label: "Approve", description: "" },
          { label: "Edit", description: "" },
        ],
      },
    ],
    ...(answer ? { answers: [{ header: "Release note", label: answer }] } : {}),
  });
  const previewed = () =>
    container.querySelector('[data-testid="preview-path"]')?.textContent;

  it("opens the note named in the question without leaving home", async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    expect(shown("Preview the release note")).toBe(true);
    expect(previewed()).toBeUndefined();
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-doc"]') as HTMLElement
      ).click();
    });
    expect(previewed()).toBe(NOTE);
  });

  it("each click opens a fresh pinned preview", async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    const open = async () => {
      await act(async () => {
        (
          container.querySelector('[data-testid="ask-doc"]') as HTMLElement
        ).click();
      });
      const el = container.querySelector(
        '[data-testid="preview"]',
      ) as HTMLElement;
      return { ...el.dataset };
    };
    const first = await open();
    const second = await open();
    expect(first.pinned).toBe("true");
    expect(second.pinned).toBe("true");
    expect(second.mount).not.toBe(first.mount);
  });

  it("closes the preview when the gate is cleared with Approve", async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-doc"]') as HTMLElement
      ).click();
    });
    expect(previewed()).toBe(NOTE);
    await send({
      ...clear(),
      answers: [{ header: "Release note", label: "Approve" }],
    });
    expect(previewed()).toBeUndefined();
  });

  it("keeps the preview when the answer is Edit", async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-doc"]') as HTMLElement
      ).click();
    });
    await send({
      ...clear(),
      answers: [{ header: "Release note", label: "Edit" }],
    });
    expect(previewed()).toBe(NOTE);
  });

  it("shows no note button when a later gate names no path", async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    expect(container.querySelector('[data-testid="ask-doc"]')).not.toBeNull();
    await send(gate("Approve the release note?"));
    expect(container.querySelector('[data-testid="ask-doc"]')).toBeNull();
  });

  const openNote = async () => {
    await send(gate(`Note at ${NOTE}. Approve?`));
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-doc"]') as HTMLElement
      ).click();
    });
  };
  const zOf = (id: string) =>
    Number(
      (container.querySelector(`[data-testid="panel-${id}"]`) as HTMLElement)
        .style.zIndex,
    );
  const click = (testId: string) =>
    act(async () => {
      (
        container.querySelector(`[data-testid="${testId}"]`) as HTMLElement
      ).click();
    });

  it("the previewed note draws above the question", async () => {
    await openNote();
    expect(zOf("preview")).toBe(PREVIEW_Z);
    expect(zOf("preview")).toBeGreaterThan(zOf("ask"));
  });

  it("a new question drops the preview below it", async () => {
    await openNote();
    await send({ ...gate("Second gate?"), ts: 2 });
    expect(zOf("preview")).toBeLessThan(ASK_Z);
  });

  it("a minimised preview opens expanded", async () => {
    await openNote();
    await click("panel-collapse-preview");
    await click("panel-close-preview");
    expect(previewed()).toBeUndefined();
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-doc"]') as HTMLElement
      ).click();
    });
    expect(previewed()).toBe(NOTE);
  });

  it("a panel change keeps the stored z", async () => {
    const setSettings = vi.fn(() => Promise.resolve());
    (window as any).jarvis.setSettings = setSettings;
    await openNote();
    await click("panel-collapse-preview");
    await advance(400);
    const saved = (setSettings.mock.calls.at(-1) as any[])[0];
    expect(saved.panels.home.preview.z).toBeLessThan(SETTINGS_Z);
  });
});

describe("App: a review finding's preview", () => {
  const SPEC = "docs/superpowers/specs/x-design";
  const review = () => ({
    ...ask("Findings?"),
    namedDocs: { spec: SPEC },
    questions: [
      {
        question: "Findings?",
        header: "Review findings",
        multiSelect: true,
        options: [{ label: "F1", description: "Now: x. See spec line 5." }],
      },
    ],
  });
  const click = (testId: string) =>
    act(async () => {
      (
        container.querySelector(`[data-testid="${testId}"]`) as HTMLElement
      ).click();
    });
  const preview = () => ({
    ...(container.querySelector('[data-testid="preview"]') as HTMLElement)
      .dataset,
  });

  it("passes the finding's line to a fresh pinned preview", async () => {
    await send(review());
    await click("ask-line-0");
    const first = preview();
    await click("ask-line-0");
    const second = preview();
    for (const opened of [first, second]) {
      expect(opened).toMatchObject({ node: SPEC, line: "5", pinned: "true" });
    }
    expect(second.mount).not.toBe(first.mount);
  });

  it("following a link keeps the preview and drops the line", async () => {
    await send(review());
    await click("ask-line-0");
    const before = preview();
    await click("follow");
    const after = preview();
    expect(after).toMatchObject({ node: "other", pinned: "true" });
    expect(after.line).toBeUndefined();
    expect(after.mount).toBe(before.mount);
  });
});

describe("App: jarvis_preview over a cleared deck", () => {
  it("un-hides the deck when a path arrives", async () => {
    const toggle = () =>
      container.querySelector(
        'button[title="Show panels"], button[title="Clear the deck"]',
      ) as HTMLElement;
    await act(async () => toggle().click());
    expect(toggle().title).toBe("Show panels");
    await act(async () => previewPathListener!("C:/x/a.md"));
    expect(toggle().title).toBe("Clear the deck");
    expect(
      container.querySelector('[data-testid="preview-path"]')?.textContent,
    ).toBe("C:/x/a.md");
  });
});

describe("App: the ask panel fits its content", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const heightOf = () =>
    parseFloat(
      (container.querySelector('[data-testid="panel-ask"]') as HTMLElement)
        .style.height,
    );
  const stubQuestionHeight = (px: number) =>
    vi
      .spyOn(HTMLElement.prototype, "offsetHeight", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.dataset.testid === "ask-question" ? px : 0;
      });

  it("the ask panel height follows the reported content height", async () => {
    stubQuestionHeight(100);
    await send(ask("Fits?"));
    expect(heightOf()).toBe(100 + TITLE_BAR_H);
  });

  it("it stays clamped to the viewport for a very long question", async () => {
    stubQuestionHeight(50000);
    await send(ask("Long?"));
    expect(heightOf()).toBeLessThan(window.innerHeight);
    expect(heightOf()).toBeGreaterThan(0);
  });
});

describe("App: the question readout speaks the summary and the last paragraph", () => {
  beforeEach(async () => {
    speakSpy.mockClear();
    stopSpeakingSpy.mockClear();
    act(() => root.unmount());
    (window as any).jarvis.getSettings = () =>
      Promise.resolve({ ...defaultSettings(), voiceControl: true });
    act(() => {
      root = createRoot(container);
    });
    await act(async () => {
      root.render(<App />);
    });
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
  });

  const askWithOptions = (question: string, labels: string[]) => ({
    ...ask(question),
    questions: [
      {
        question,
        header: "",
        multiSelect: false,
        options: labels.map((label) => ({ label, description: "" })),
      },
    ],
  });

  it("reads the summary and the last paragraph of a long question", async () => {
    await send(
      askWithOptions(
        "Summary one.\n\nSummary two.\n\nWhich sessions should I resume?",
        ["A", "B"],
      ),
    );
    expect(speakSpy).toHaveBeenCalledTimes(1);
    const spoken = speakSpy.mock.calls[0][0] as string;
    expect(spoken).toBe(
      "Self asks: Summary one. Summary two. Which sessions should I resume?. Options: A, B.",
    );
  });

  it("reads a one-paragraph question as before", async () => {
    await send(askWithOptions("Which sessions should I resume?", ["A", "B"]));
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledWith(
      "Self asks: Which sessions should I resume?. Options: A, B.",
    );
  });
});

describe("App: question summary", () => {
  it("shows a summary from the ask message", async () => {
    await send({ ...ask("Which?"), summary: "Did X." });
    expect(shown("Did X.")).toBe(true);
    expect(
      container.querySelector('[data-testid="ask-summary"]')?.textContent,
    ).toBe("Did X.");
  });
});
