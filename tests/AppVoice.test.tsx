// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { defaultSettings } from "../src/shared/types";
import type {
  Settings,
  TodoProposal,
  Workspace,
  WorkspaceStatus,
} from "../src/shared/types";

// heavy visual children are stubs — this suite is about App's voice wiring,
// which lives entirely in App state + the real speak() calls it makes
const nullComponent = vi.hoisted(() => ({ default: () => null }));
// the graph and the rail record their last props, so a test can read the
// highlight store the graph is pointed at and open a workspace from the rail
const captured = vi.hoisted(() => ({
  graph: null as any,
  rail: null as any,
  typed: null as ((key: string) => void) | null,
  preview: null as any,
  cards: null as any,
  heard: null as ((u: { text: string }) => void) | null,
}));
vi.mock("../src/renderer/graph/Graph", () => ({
  default: (p: any) => {
    captured.graph = p;
    return null;
  },
  PAN_PX_PER_UNIT: 900,
}));
vi.mock("../src/renderer/graph/Graph3D", () => ({
  default: (p: any) => {
    captured.graph = p;
    return null;
  },
}));
vi.mock("../src/renderer/graph/FleetGraph", () => nullComponent);
vi.mock("../src/renderer/home/Ring", () => nullComponent);
vi.mock("../src/renderer/home/MissionControl", () => ({
  default: (p: any) => {
    captured.cards = p;
    return null;
  },
  DOT: {},
}));
vi.mock("../src/renderer/home/WorkspaceRail", () => ({
  default: (p: any) => {
    captured.rail = p;
    return null;
  },
  railSeats: () => 1, // App reads this for the boot hold, not for layout
}));
vi.mock("../src/renderer/terminal/TerminalPanel", () => ({
  ...nullComponent,
  onTerminalExit: () => () => undefined,
  onTerminalTyped: (cb: (key: string) => void) => {
    captured.typed = cb;
    return () => undefined;
  },
}));
vi.mock("../src/renderer/preview/Preview", () => ({
  default: (p: any) => {
    captured.preview = p;
    // a closed preview unmounts, which reads as no preview at all
    React.useEffect(
      () => () => {
        captured.preview = null;
      },
      [],
    );
    return null;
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

// neither tracker is exercised by this suite — both resolve to a no-op stop
// fn so the effects that own them settle without ever calling back into App
vi.mock("../src/renderer/hands/hand-tracker", () => ({
  startHandTracker: () => Promise.resolve(() => undefined),
}));
vi.mock("../src/renderer/voice/voice-tracker", () => ({
  startVoiceTracker: (onUtterance: (u: { text: string }) => void) => {
    captured.heard = onUtterance;
    return Promise.resolve(() => undefined);
  },
}));

// nextUtterance stays real (it's the thing under test, indirectly); speak
// and stopSpeaking are spied so the test can assert what almost got said
const speakSpy = vi.hoisted(() => vi.fn());
const stopSpeakingSpy = vi.hoisted(() => vi.fn());
const isSpeakingSpy = vi.hoisted(() => vi.fn(() => false));
vi.mock("../src/renderer/voice/speak", async () => {
  const actual = await vi.importActual<
    typeof import("../src/renderer/voice/speak")
  >("../src/renderer/voice/speak");
  return {
    ...actual,
    speak: speakSpy,
    stopSpeaking: stopSpeakingSpy,
    isSpeaking: isSpeakingSpy,
  };
});

import App from "../src/renderer/App";
import { END_MS } from "../src/renderer/voice/use-voice-control";
import { getDraft, setDraft } from "../src/renderer/session-screen/drafts";
import { setViewMode } from "../src/renderer/session-screen/view-mode";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let settingsOnDisk: Settings;
const setSettings = vi.fn<(s: Settings) => Promise<void>>(() =>
  Promise.resolve(),
);
let statusListener: ((s: WorkspaceStatus[]) => void) | null = null;
const setVoiceOn = vi.fn();
let sayListener: ((text: string) => void) | null = null;
let askListener: ((prompt: any) => void) | null = null;
let toolListener: ((e: any) => void) | null = null;
let resolveWorkspaces: ((list: Workspace[]) => void) | null = null;
let proposalListener: ((list: TodoProposal[], added: string[]) => void) | null =
  null;
let bootProposals: TodoProposal[] = [];

const ORCHESTRATOR: Workspace = {
  id: "ws-self",
  name: "Self",
  rootPath: "/self",
  kind: "vault",
  sourceId: "vault",
  isSelf: true,
};

// App renders the voice wave onto a canvas, and jsdom has no 2D backend —
// without this, every render logs "Not implemented: getContext". VoiceWave
// already treats a null context as "no wave to draw"; tests/voice/VoiceWave
// is where the drawing itself is checked.
(HTMLCanvasElement.prototype as any).getContext = () => null;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  speakSpy.mockClear();
  stopSpeakingSpy.mockClear();
  isSpeakingSpy.mockReset();
  isSpeakingSpy.mockReturnValue(false);
  setSettings.mockClear();
  setVoiceOn.mockClear();
  statusListener = null;
  sayListener = null;
  askListener = null;
  toolListener = null;
  captured.graph = null;
  captured.rail = null;
  captured.typed = null;
  captured.preview = null;
  captured.cards = null;
  captured.heard = null;
  resolveWorkspaces = null;
  proposalListener = null;
  bootProposals = [];
  settingsOnDisk = defaultSettings();
  (window as any).jarvis = {
    // controllable by the test: resolves only when the test calls it, so the
    // getWorkspaces/getSettings race can be driven in either order
    getWorkspaces: () =>
      new Promise<Workspace[]>((resolve) => {
        resolveWorkspaces = resolve;
      }),
    getSettings: () => Promise.resolve(settingsOnDisk),
    setSettings,
    setVoiceOn,
    addProject: () => Promise.resolve([]),
    getGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getSymbolGraph: () => Promise.resolve({ nodes: [], edges: [] }),
    getCardSnapshots: () => Promise.resolve([]),
    ptyInput: () => Promise.resolve(true),
    onGraph: () => () => undefined,
    onGraphChanged: () => () => undefined,
    onWorkspacesChanged: () => () => undefined,
    askReady: () => undefined,
    onToolEvent: (cb: (e: any) => void) => {
      toolListener = cb;
      return () => undefined;
    },
    onStatus: (cb: (s: WorkspaceStatus[]) => void) => {
      statusListener = cb;
      return () => undefined;
    },
    onSay: (cb: (text: string) => void) => {
      sayListener = cb;
      return () => {
        sayListener = null;
      };
    },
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
    getTodoProposals: () => Promise.resolve(bootProposals),
    onTodoProposals: (cb: (list: TodoProposal[], added: string[]) => void) => {
      proposalListener = cb;
      return () => {
        proposalListener = null;
      };
    },
    onShowTodos: () => () => undefined,
    onPreviewPath: () => () => undefined,
    onOpenTab: () => () => undefined,
    onUserSubmitted: () => () => undefined,
    onPromptSubmitted: () => () => undefined,
    onSubagents: () => () => undefined,
    askShown: vi.fn(),
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  act(() => {
    root = createRoot(container);
  });
});
afterEach(() => {
  try {
    act(() => root.unmount());
    container.remove();
  } finally {
    vi.unstubAllEnvs();
  }
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};
const mount = async () => {
  await act(async () => {
    root.render(<App />);
  });
  await flush();
};

describe("App: installed app hides voice", () => {
  it("starts no microphone in an installed app, and keeps the saved setting", async () => {
    vi.stubEnv("DEV", false);
    captured.heard = null;
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    expect(captured.heard).toBeNull();
    expect(container.querySelector('[data-testid="voice-toggle"]')).toBeNull();
    expect(setVoiceOn).not.toHaveBeenCalledWith(true);
    expect(setSettings.mock.calls.some(([s]) => s.voiceControl === false)).toBe(
      false,
    );
  });
});

describe("App: voice restored-message race", () => {
  // settings resolve (micOn -> true) before the orchestrator is known — the
  // ordering the bug report traced as the one that fails without the fix
  it("does not speak a restored message when settings resolve before workspaces", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount(); // getSettings resolves during flush(); getWorkspaces is still pending

    // a restored inbox message is already sitting in `statuses` before the
    // orchestrator (workspaces) is known at all
    await act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "restored old message",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    });

    // now the orchestrator becomes known
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    expect(speakSpy).not.toHaveBeenCalled();

    // a genuinely new message after the swallow must still be read aloud
    await act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "fresh message",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    });
    await flush();

    expect(speakSpy).toHaveBeenCalledWith("fresh message");
  });

  // the opposite ordering, kept as a guard against a fix that only handles
  // one direction of the race
  it("does not speak a restored message when workspaces resolve before settings turn the mic on", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await act(async () => {
      root.render(<App />);
    });
    // workspaces resolve first, before the settings promise (and therefore
    // micOn) has had a chance to
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "restored old message",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    });
    await flush(); // settings resolve here, flipping micOn true

    expect(speakSpy).not.toHaveBeenCalled();
  });
  const push = (message: string, messageAt?: number) =>
    act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message,
          messageAt,
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    });

  // a fresh install has no jarvis-inbox.json, so the restored push carries no
  // message at all — the swallow must be spent on it, not held for the first
  // real reply of the session
  it("speaks the first live message when there was nothing to restore", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    await push("");
    await flush();
    await push("first real reply");
    await flush();

    expect(speakSpy).toHaveBeenCalledWith("first real reply");
  });

  // jarvis_say speaks a delegate-finish summary directly; the orchestrator's
  // own Stop message then carries the identical text, and must not repeat it
  it("speaks a jarvis_say line and then skips the identical turn-end message", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    await push(""); // spend the restore swallow so it can't mask the check below
    await flush();

    await act(async () => sayListener?.("build is green"));
    expect(speakSpy).toHaveBeenCalledWith("build is green");
    speakSpy.mockClear();

    // the same thought arriving as the orchestrator's own Stop message
    await push("build is green", 1000);
    await flush();
    expect(speakSpy).not.toHaveBeenCalled();

    // ...but the same words from the next turn are a new answer
    await push("build is green", 2000);
    await flush();
    expect(speakSpy).toHaveBeenCalledWith("build is green");
  });

  it("does not re-speak the last reply after a jarvis_say line", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    await push(""); // spend the restore swallow
    await flush();
    await push("old reply", 1000);
    await flush();
    speakSpy.mockClear();
    await act(async () => sayListener?.("build is green"));
    await push("old reply", 1000); // a mid-turn push still carries the old message
    await flush();
    expect(speakSpy).not.toHaveBeenCalledWith("old reply");
    await push("build is green", 2000); // its turn-end copy
    await flush();
    expect(speakSpy).toHaveBeenCalledTimes(1); // only the jarvis_say line
  });

  // "audio check" twice gets "all good" twice; each turn is heard
  it("speaks an identical reply once per turn", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    await push(""); // spend the restore swallow
    await flush();

    await push("all good", 1000);
    await flush();
    await push("all good", 1000); // the same turn pushed again
    await flush();
    await push("all good", 2000);
    await flush();

    expect(speakSpy).toHaveBeenCalledTimes(2);
  });

  // an off switch that does not stay off is untrustworthy: jarvis_say must
  // not speak while voice control is switched off, even though the mouth and
  // ear are otherwise independent
  it("does not speak a jarvis_say line while voice control is off", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: false };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    await act(async () => sayListener?.("build is green"));

    expect(speakSpy).not.toHaveBeenCalled();
  });

  // the head and wave are the voice made visible; a user who never turns the
  // mic on should not pay a GLB fetch, a pointer listener and a rAF loop
  it("draws no head or wave while voice control is off", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: false };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    expect(container.querySelector('[data-testid="voice-wave"]')).toBeNull();
  });

  it("draws the head and wave once voice control is on", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    expect(
      container.querySelector('[data-testid="voice-wave"]'),
    ).not.toBeNull();
  });

  // the mirror case: switched on, the same line is spoken
  it("speaks a jarvis_say line while voice control is on", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    await act(async () => sayListener?.("build is green"));

    expect(speakSpy).toHaveBeenCalledWith("build is green");
  });
});

describe("App: a long message is spoken as a summary", () => {
  it("speaks the summary once and does not repeat it", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();

    const brief = "Three projects moved.\n\nJARVIS: shipped 0.4.4.";
    const push = async (message: string) => {
      await act(async () => {
        statusListener!([
          {
            workspaceId: ORCHESTRATOR.id,
            kind: "idle",
            call: "",
            message,
            since: Date.now(),
            reads: 0,
            edits: 0,
            sessions: [],
          },
        ]);
      });
      await flush();
    };

    await push(""); // spends the mic-on swallow on an empty row
    await push(brief);
    expect(speakSpy).toHaveBeenCalledWith(
      "Three projects moved. JARVIS: shipped 0.4.4.",
    );
    expect(speakSpy).toHaveBeenCalledTimes(1);

    await push(brief); // the same status pushed again must stay silent
    expect(speakSpy).toHaveBeenCalledTimes(1);
  });

  it("does not speak a restored long message, and swallows it by summary", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    const brief = "Three projects moved.\n\nJARVIS: shipped 0.4.4.";
    await act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: brief,
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    });
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    expect(speakSpy).not.toHaveBeenCalled();
  });
});

describe("App: a main-agent question is spoken", () => {
  it("speaks each question panel once, and the same question again when re-asked", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR]));
    await flush();
    await act(async () => {
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
      ]);
    }); // spend the restore swallow
    const ask = (ts: number) => ({
      workspaceId: "ws-self",
      sessionKey: "ws-self",
      sessionId: "s1",
      ts,
      questions: [
        {
          question: "Approve?",
          header: "Spec",
          multiSelect: false,
          options: [
            { label: "Approve", description: "" },
            { label: "Review in browser", description: "" },
          ],
        },
      ],
    });
    const line = "Self asks: Approve?. Options: Approve, Review in browser.";
    await act(async () => askListener!(ask(1)));
    await flush();
    expect(speakSpy).toHaveBeenCalledWith(line);
    speakSpy.mockClear();
    await act(async () => askListener!({ ...ask(1), questions: [] })); // answered
    await act(async () => askListener!(ask(2))); // re-asked, same words
    await flush();
    expect(speakSpy).toHaveBeenCalledTimes(1);
    expect(speakSpy).toHaveBeenCalledWith(line);
  });

  it("does not repeat an open question when the panel re-renders", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR]));
    await flush();
    const row = (message: string, messageAt: number) => ({
      workspaceId: ORCHESTRATOR.id,
      kind: "idle" as const,
      call: "",
      message,
      messageAt,
      since: Date.now(),
      reads: 0,
      edits: 0,
      sessions: [],
    });
    await act(async () => statusListener!([row("", 0)])); // spend the restore swallow
    const open = {
      workspaceId: "ws-self",
      sessionKey: "ws-self",
      sessionId: "s1",
      ts: 1,
      questions: [
        {
          question: "Approve?",
          header: "Spec",
          multiSelect: false,
          options: [{ label: "Approve", description: "" }],
        },
      ],
    };
    const line = "Self asks: Approve?. Options: Approve.";
    await act(async () => askListener!(open));
    await flush();
    expect(speakSpy).toHaveBeenCalledWith(line);
    speakSpy.mockClear();
    await act(async () => askListener!(open));
    await act(async () => statusListener!([row("working on it", 5)]));
    await flush();
    expect(speakSpy).not.toHaveBeenCalledWith(line);
  });
});

const REPO: Workspace = {
  id: "d:/r",
  name: "Repo",
  rootPath: "d:/r",
  kind: "code",
  sourceId: "gitnexus",
};
const sessionRow = (key: string, label: string) => ({
  key,
  label,
  kind: "idle" as const,
  live: true,
  call: "",
  since: 0,
  worktree: true,
});
const repoRow = {
  workspaceId: REPO.id,
  kind: "idle" as const,
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions: [sessionRow("d:/r", "main"), sessionRow("d:/r#1", "1")],
};

const terminalToggle = () =>
  container.querySelector(
    '[data-testid="panel-collapse-terminal"]',
  ) as HTMLButtonElement;
const terminalOpen = () => terminalToggle().title === "Minimize";
// the session screen shows its own question inline while the terminal is
// open, so the question-panel suites start with it folded
const foldTerminal = async () => {
  if (terminalOpen()) await act(async () => terminalToggle().click());
};

describe("App: questions are kept per session", () => {
  it("does not speak a project session's question; the main agent's still is", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () =>
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
        repoRow,
      ]),
    ); // spend the restore swallow
    const ask = (workspaceId: string, sessionKey: string, ts: number) => ({
      workspaceId,
      sessionKey,
      sessionId: `s-${sessionKey}`,
      ts,
      questions: [
        {
          question: "Approve?",
          header: "",
          multiSelect: false,
          options: [{ label: "Approve", description: "" }],
        },
      ],
    });
    await act(async () => askListener!(ask("d:/r", "d:/r#1", 1)));
    await flush();
    expect(speakSpy).not.toHaveBeenCalled();
    await act(async () => askListener!(ask("ws-self", "ws-self", 2)));
    await flush();
    expect(speakSpy).not.toHaveBeenCalled();
    await act(async () =>
      askListener!({ ...ask("d:/r", "d:/r#1", 1), questions: [] }),
    );
    await flush();
    expect(speakSpy).toHaveBeenCalledWith(
      "Self asks: Approve?. Options: Approve.",
    );
  });
});

describe("App: the main agent's question waits for the voice", () => {
  const selfAsk = (ts: number, question = "Approve?") => ({
    workspaceId: ORCHESTRATOR.id,
    sessionKey: ORCHESTRATOR.id,
    sessionId: "s1",
    ts,
    questions: [
      {
        question,
        header: "Spec",
        multiSelect: false,
        options: [
          { label: "Approve", description: "" },
          { label: "Review in browser", description: "" },
        ],
      },
    ],
  });
  const line = "Self asks: Approve?. Options: Approve, Review in browser.";
  const shownQuestion = () =>
    container.querySelector('[data-testid="ask-question"]')?.textContent ??
    null;
  const askLines = () =>
    speakSpy.mock.calls.filter(([text]) => String(text).includes("asks:"));
  const boot = async (voiceOn: boolean) => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: voiceOn };
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () =>
      statusListener!([
        {
          workspaceId: ORCHESTRATOR.id,
          kind: "idle",
          call: "",
          message: "",
          since: Date.now(),
          reads: 0,
          edits: 0,
          sessions: [],
        },
        repoRow,
      ]),
    ); // spend the restore swallow
    await foldTerminal();
  };
  const advance = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };
  const clickFirstOption = async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await act(async () => {
      (
        container.querySelector('[data-testid="ask-option-0"]') as HTMLElement
      ).click();
    });
    await advance(200);
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds the main agent's question while the voice speaks", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSpeakingSpy.mockReturnValue(true);
    await act(async () => askListener!(selfAsk(1)));
    await advance(1000);
    expect(shownQuestion()).toBeNull();
    expect(askLines()).toEqual([]);
    isSpeakingSpy.mockReturnValue(false);
    await advance(250);
    expect(shownQuestion()).toBe("Approve?");
    expect(askLines()).toEqual([[line]]);
  });

  it("the main agent's held question keeps its place", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSpeakingSpy.mockReturnValue(true);
    await act(async () => askListener!(selfAsk(1)));
    await act(async () =>
      askListener!({
        ...selfAsk(2, "Repo?"),
        workspaceId: REPO.id,
        sessionKey: "d:/r#1",
        sessionId: "s-r1",
      }),
    );
    await advance(500);
    expect(shownQuestion()).toBeNull();
    expect(speakSpy).not.toHaveBeenCalled();
    isSpeakingSpy.mockReturnValue(false);
    await advance(250);
    expect(speakSpy).toHaveBeenCalledWith(line);
    expect(shownQuestion()).toBe("Approve?");
    expect(container.textContent).not.toContain("Repo?");
  });

  it("a main-agent folder tab that is not the main session is not held", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSpeakingSpy.mockReturnValue(true);
    await act(async () =>
      askListener!({ ...selfAsk(1), sessionKey: "ws-self#1", sessionId: "s2" }),
    );
    expect(shownQuestion()).toBe("Approve?");
    isSpeakingSpy.mockReturnValue(false);
    await advance(500);
    expect(askLines()).toEqual([]);
  });

  it("shows at once with voice off", async () => {
    await boot(false);
    isSpeakingSpy.mockReturnValue(true);
    await act(async () => askListener!(selfAsk(1)));
    expect(shownQuestion()).toBe("Approve?");
    expect(askLines()).toEqual([]);
  });

  it("a newer question replaces a held one", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSpeakingSpy.mockReturnValue(true);
    await act(async () => askListener!(selfAsk(1, "Old?")));
    await advance(250);
    await act(async () => askListener!(selfAsk(2)));
    await advance(250);
    expect(shownQuestion()).toBeNull();
    isSpeakingSpy.mockReturnValue(false);
    await advance(250);
    expect(shownQuestion()).toBe("Approve?");
    expect(askLines()).toEqual([[line]]);
  });

  it("an ask cleared while held shows and says nothing", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    isSpeakingSpy.mockReturnValue(true);
    await act(async () => askListener!(selfAsk(1)));
    await act(async () => askListener!({ ...selfAsk(1), questions: [] }));
    isSpeakingSpy.mockReturnValue(false);
    await advance(500);
    expect(shownQuestion()).toBeNull();
    expect(askLines()).toEqual([]);
  });

  it("answering the main agent's question stops the voice", async () => {
    await boot(true);
    await act(async () => askListener!(selfAsk(1)));
    expect(shownQuestion()).toBe("Approve?");
    stopSpeakingSpy.mockClear();
    await clickFirstOption();
    expect(stopSpeakingSpy).toHaveBeenCalledTimes(1);
  });

  it("a draft in the main agent's composer blocks a text reply and leaves the voice playing", async () => {
    const hasUnsentInput = vi.fn((_key: string) => Promise.resolve(true));
    (window as any).jarvis.hasUnsentInput = hasUnsentInput;
    await boot(true);
    await act(async () =>
      askListener!({
        ...selfAsk(1),
        source: "text",
        questions: [
          {
            question: "Approve?",
            header: "",
            multiSelect: false,
            options: [
              { label: "Approve", description: "", reply: "1. Approve" },
              { label: "Review", description: "", reply: "2. Review" },
            ],
          },
        ],
      }),
    );
    expect(shownQuestion()).toBe("Approve?");
    stopSpeakingSpy.mockClear();
    await clickFirstOption();
    expect(hasUnsentInput).toHaveBeenCalled();
    expect(stopSpeakingSpy).not.toHaveBeenCalled();
  });

  it("answering a project session's question leaves the voice alone", async () => {
    await boot(true);
    await act(async () =>
      askListener!({
        ...selfAsk(1),
        workspaceId: REPO.id,
        sessionKey: "d:/r#1",
        sessionId: "s-r1",
      }),
    );
    expect(shownQuestion()).toBe("Approve?");
    stopSpeakingSpy.mockClear();
    await clickFirstOption();
    expect(stopSpeakingSpy).not.toHaveBeenCalled();
  });

  it("releases with dictation open and speaks once dictation ends", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      isSpeakingSpy.mockReturnValue(true);
      await act(async () => askListener!(selfAsk(1)));
      isSpeakingSpy.mockReturnValue(false);
      act(() => captured.heard!({ text: "Jarvis, open the notes" }));
      await advance(250);
      expect(shownQuestion()).toBe("Approve?");
      expect(askLines()).toEqual([]);
      await advance(END_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush();
    expect(askLines()).toEqual([[line]]);
  });

  it("keeps the line through another session's question while dictating", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => captured.heard!({ text: "Jarvis, open the notes" }));
      await act(async () => askListener!(selfAsk(1)));
      const repoAsk = {
        ...selfAsk(2),
        workspaceId: REPO.id,
        sessionKey: "d:/r#1",
        sessionId: "s-r1",
      };
      await act(async () => askListener!(repoAsk));
      await act(async () => askListener!({ ...repoAsk, questions: [] }));
      await advance(END_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush();
    expect(askLines()).toEqual([[line]]);
  });

  it("does not speak a question answered during dictation", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => captured.heard!({ text: "Jarvis, open the notes" }));
      await act(async () => askListener!(selfAsk(1)));
      await act(async () => askListener!({ ...selfAsk(1), questions: [] }));
      await advance(END_MS);
    } finally {
      vi.useRealTimers();
    }
    await flush();
    expect(askLines()).toEqual([]);
  });

  it("speaks the summary in the question text", async () => {
    await boot(true);
    await act(async () =>
      askListener!(selfAsk(1, "Built the panel.\n\nApprove?")),
    );
    await flush();
    expect(askLines()).toEqual([
      [
        "Self asks: Built the panel. Approve?. Options: Approve, Review in browser.",
      ],
    ]);
  });

  it("speaks what each option does", async () => {
    await boot(true);
    const base = selfAsk(1);
    await act(async () =>
      askListener!({
        ...base,
        questions: [
          {
            ...base.questions[0],
            options: [
              { label: "Approve", description: "Goes on. Then stops." },
              { label: "Not now", description: "" },
            ],
          },
        ],
      }),
    );
    await flush();
    expect(askLines()).toEqual([
      ["Self asks: Approve?. Options: Approve: Goes on. Not now."],
    ]);
  });

  it("says only the question after a jarvis_say, through a mid-turn push", async () => {
    await boot(true);
    const selfRow = (message: string, messageAt: number) => ({
      workspaceId: ORCHESTRATOR.id,
      kind: "idle" as const,
      call: "",
      message,
      messageAt,
      since: Date.now(),
      reads: 0,
      edits: 0,
      sessions: [],
    });
    await act(async () =>
      statusListener!([selfRow("old reply", 1000), repoRow]),
    );
    await flush();
    speakSpy.mockClear();
    await act(async () => sayListener?.("Built the panel."));
    await act(async () =>
      statusListener!([selfRow("old reply", 1000), repoRow]),
    );
    await act(async () =>
      askListener!(selfAsk(1, "Built the panel.\n\nApprove?")),
    );
    await flush();
    expect(speakSpy).not.toHaveBeenCalledWith("old reply");
    expect(askLines()).toEqual([[line]]);
  });
});

describe("App: the graph shows the selected tab's highlights", () => {
  it("lights a #1 read only once tab 1 is selected", async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
    await act(async () =>
      toolListener!({
        sessionId: "s1",
        workspaceId: "d:/r",
        sessionKey: "d:/r#1",
        phase: "pre",
        tool: "Read",
        nodeIds: ["src/a.ts"],
        ts: 1,
      }),
    );
    const lit = () =>
      captured.graph.stateRef.current.nodes.has("src/a.ts") as boolean;
    expect(lit()).toBe(false);
    const tab = container.querySelector('[data-tab="d:/r#1"]');
    expect(tab).not.toBeNull();
    await act(async () =>
      (tab!.closest("button") as HTMLButtonElement).click(),
    );
    await flush();
    expect(lit()).toBe(true);
  });
});

describe("App: a session's own activity clears its question", () => {
  const ask = (sessionKey: string, question: string) => ({
    workspaceId: "d:/r",
    sessionKey,
    sessionId: `s-${sessionKey}`,
    ts: 1,
    questions: [
      {
        question,
        header: "",
        multiSelect: false,
        options: [{ label: "Yes", description: "" }],
      },
    ],
  });
  const shownQuestion = () =>
    container.querySelector('[data-testid="ask-question"]')?.textContent ??
    null;
  const openRepo = async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
    await foldTerminal();
  };

  it("typing in #1's terminal clears #1's question, not main's", async () => {
    await openRepo();
    await act(async () => askListener!(ask("d:/r", "Main?")));
    await act(async () => askListener!(ask("d:/r#1", "One?")));
    expect(shownQuestion()).toBe("Main?");
    await act(async () => captured.typed!("d:/r"));
    // main's is gone, so the fleet's other open question shows
    expect(shownQuestion()).toBe("One?");
    await act(async () => captured.typed!("d:/r#1"));
    expect(shownQuestion()).toBeNull();
  });

  it("a Prompt event clears only its own session's question", async () => {
    await openRepo();
    await act(async () => askListener!(ask("d:/r#1", "One?")));
    await act(async () =>
      toolListener!({
        sessionId: "s-main",
        workspaceId: "d:/r",
        sessionKey: "d:/r",
        phase: "pre",
        tool: "Prompt",
        nodeIds: [],
        ts: 2,
      }),
    );
    expect(shownQuestion()).toBe("One?");
    await act(async () =>
      toolListener!({
        sessionId: "s-d:/r#1",
        workspaceId: "d:/r",
        sessionKey: "d:/r#1",
        phase: "pre",
        tool: "Prompt",
        nodeIds: [],
        ts: 3,
      }),
    );
    expect(shownQuestion()).toBeNull();
  });
});

describe("App: a plain-text question is answered as a reply", () => {
  const textAsk = {
    workspaceId: "d:/r",
    sessionKey: "d:/r",
    sessionId: "s-d:/r",
    ts: 1,
    source: "text",
    questions: [
      {
        question: "Which approach?",
        header: "",
        multiSelect: false,
        options: [
          { label: "Fast", description: "", reply: "1. Fast" },
          { label: "Safe", description: "", reply: "2. Safe" },
        ],
      },
    ],
  };
  const ptyInput = vi.fn((_key: string, _data: string) =>
    Promise.resolve(true),
  );
  const hasUnsentInput = vi.fn((_key: string) => Promise.resolve(false));
  const shownQuestion = () =>
    container.querySelector('[data-testid="ask-question"]')?.textContent ??
    null;
  const openAsk = async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
    await foldTerminal();
    await act(async () => askListener!(textAsk));
  };
  const clickOption = async (i: number) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await act(async () => {
        (
          container.querySelector(
            `[data-testid="ask-option-${i}"]`,
          ) as HTMLElement
        ).click();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(200);
      });
    } finally {
      vi.useRealTimers();
    }
    await flush();
  };

  beforeEach(() => {
    ptyInput.mockClear();
    hasUnsentInput.mockClear();
    (window as any).jarvis.ptyInput = ptyInput;
    (window as any).jarvis.hasUnsentInput = hasUnsentInput;
  });

  it("shows the panel for a text question", async () => {
    await openAsk();
    expect(shownQuestion()).toBe("Which approach?");
  });

  it("writes nothing while the composer holds a draft", async () => {
    hasUnsentInput.mockResolvedValueOnce(true);
    await openAsk();
    await clickOption(1);
    expect(hasUnsentInput).toHaveBeenCalledWith("d:/r");
    expect(ptyInput).not.toHaveBeenCalled();
  });

  it("types the reply, then Enter, when the composer is empty", async () => {
    await openAsk();
    await clickOption(1);
    expect(ptyInput.mock.calls).toEqual([
      ["d:/r", "2. Safe"],
      ["d:/r", "\r"],
    ]);
  });

  it("closes on the session's next Prompt event", async () => {
    await openAsk();
    await act(async () =>
      toolListener!({
        sessionId: "s-d:/r",
        workspaceId: "d:/r",
        sessionKey: "d:/r",
        phase: "pre",
        tool: "Prompt",
        nodeIds: [],
        ts: 2,
      }),
    );
    expect(shownQuestion()).toBeNull();
  });
});

describe("App: the preview across sessions", () => {
  const openRepo = async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
    await foldTerminal();
  };
  const event = (sessionKey: string, over: any) => ({
    sessionId: `s-${sessionKey}`,
    workspaceId: "d:/r",
    sessionKey,
    nodeIds: [],
    ts: 1,
    ...over,
  });

  it("refreshes the open preview when a sibling session edits the file", async () => {
    await openRepo();
    await act(async () => captured.graph.onNodeClick("src/a.ts"));
    const before = captured.preview.revision as number;
    await act(async () =>
      toolListener!(
        event("d:/r#1", { phase: "post", tool: "Edit", nodeIds: ["src/a.ts"] }),
      ),
    );
    expect(captured.preview.revision).toBe(before + 1);
  });

  describe("an approved document", () => {
    const SPEC = "docs/superpowers/specs/a.md";
    // the fixture sessions run in worktrees, so the preview id carries the prefix
    const SPEC_PREVIEW = `.worktrees/main/${SPEC}`;
    const specAsk = {
      workspaceId: "d:/r",
      sessionKey: "d:/r",
      sessionId: "s-d:/r",
      ts: 5,
      questions: [
        {
          question: "Approve the spec?",
          header: "Spec",
          multiSelect: false,
          options: [
            { label: "Approve", description: "" },
            { label: "Review in browser", description: "" },
          ],
        },
      ],
    };
    const openSpecPreview = async () => {
      await openRepo();
      await act(async () =>
        toolListener!(
          event("d:/r", { phase: "post", tool: "Write", nodeIds: [SPEC] }),
        ),
      );
      await act(async () => askListener!(specAsk));
      const open = container.querySelector('[data-testid="ask-doc"]');
      await act(async () => (open as HTMLButtonElement).click());
      expect(captured.preview?.nodeId).toBe(SPEC_PREVIEW);
    };
    const answered = (label: string) => ({
      ...specAsk,
      questions: [],
      answers: [{ header: "Spec", label }],
    });

    it("closes the spec preview when the spec is approved", async () => {
      await openSpecPreview();
      await act(async () => askListener!(answered("Approve")));
      expect(captured.preview).toBeNull();
    });

    it("keeps the spec preview on Review in browser", async () => {
      await openSpecPreview();
      await act(async () => askListener!(answered("Review in browser")));
      expect(captured.preview?.nodeId).toBe(SPEC_PREVIEW);
    });
  });

  describe("a pending open", () => {
    afterEach(() => vi.useRealTimers());
    const readThenWait = async (switchTab: boolean) => {
      await openRepo();
      vi.useFakeTimers();
      await act(async () =>
        toolListener!(
          event("d:/r", { phase: "pre", tool: "Read", nodeIds: ["src/a.ts"] }),
        ),
      );
      if (switchTab) {
        const tab = container.querySelector('[data-tab="d:/r#1"]');
        await act(async () =>
          (tab!.closest("button") as HTMLButtonElement).click(),
        );
      }
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
    };

    it("opens once reads go quiet", async () => {
      await readThenWait(false);
      expect(captured.preview?.nodeId).toBe("src/a.ts");
    });

    it("dies on a tab switch", async () => {
      await readThenWait(true);
      expect(captured.preview).toBeNull();
    });
  });
});

describe("App: a card with no selected tab", () => {
  it("shows its most urgent session's highlights", async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () =>
      statusListener!([
        {
          ...repoRow,
          sessions: [
            sessionRow("d:/r", "main"),
            { ...sessionRow("d:/r#1", "1"), kind: "working" as const },
          ],
        },
      ]),
    );
    await act(async () =>
      toolListener!({
        sessionId: "s1",
        workspaceId: "d:/r",
        sessionKey: "d:/r#1",
        phase: "pre",
        tool: "Read",
        nodeIds: ["src/a.ts"],
        ts: 1,
      }),
    );
    expect(captured.cards.getStore("d:/r").nodes.has("src/a.ts")).toBe(true);
  });
});

describe("App: dictation goes where the session is shown", () => {
  const ptyInput = vi.fn((_key: string, _data: string) =>
    Promise.resolve(true),
  );

  beforeEach(() => {
    ptyInput.mockClear();
    (window as any).jarvis.ptyInput = ptyInput;
    setDraft(ORCHESTRATOR.id, "");
    setViewMode(ORCHESTRATOR.id, "screen");
  });

  const dictate = async (text: string) => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
    await hear(text);
  };
  // one utterance, then the silence that closes the dictation
  const hear = async (text: string) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => captured.heard!({ text }));
      act(() => {
        vi.advanceTimersByTime(END_MS);
      });
    } finally {
      vi.useRealTimers();
    }
    await flush();
  };
  const dictated = () =>
    ptyInput.mock.calls.filter(([, data]) => data.includes("open the notes"));

  it("dictation fills the draft in screen mode", async () => {
    await dictate("Jarvis, open the notes");
    expect(getDraft(ORCHESTRATOR.id)).toBe("open the notes");
    expect(dictated()).toEqual([]);
  });

  it("dictation writes to the PTY in raw mode", async () => {
    setViewMode(ORCHESTRATOR.id, "raw");
    await dictate("Jarvis, open the notes");
    expect(dictated()).toEqual([[ORCHESTRATOR.id, "open the notes"]]);
    expect(getDraft(ORCHESTRATOR.id)).toBe("");
  });

  it("dictation never writes a carriage return", async () => {
    setViewMode(ORCHESTRATOR.id, "raw");
    await dictate("Jarvis, open the notes");
    setViewMode(ORCHESTRATOR.id, "screen");
    await hear("Jarvis, open the notes again");
    expect(getDraft(ORCHESTRATOR.id)).toBe("open the notes again");
    expect(ptyInput.mock.calls.some(([, data]) => data.includes("\r"))).toBe(
      false,
    );
    expect(getDraft(ORCHESTRATOR.id)).not.toContain("\r");
  });
});

describe("App: the terminal folds on project entry", () => {
  const idleRepoRow = {
    ...repoRow,
    sessions: repoRow.sessions.map((x) => ({ ...x, live: false })),
  };
  const enterRepo = async (row: WorkspaceStatus) => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([row]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
  };

  it("opens on entering a project with a live session", async () => {
    await enterRepo(repoRow);
    expect(terminalOpen()).toBe(true);
  });

  it("stays folded on entering a project with no live session", async () => {
    await enterRepo(idleRepoRow);
    expect(terminalOpen()).toBe(false);
  });

  it("does not re-fold on a status push inside the project", async () => {
    await enterRepo(repoRow);
    await act(async () => statusListener!([idleRepoRow]));
    expect(terminalOpen()).toBe(true);
    await foldTerminal();
    await act(async () => statusListener!([repoRow]));
    expect(terminalOpen()).toBe(false);
  });
});

describe("App: the terminal toggle shortcut", () => {
  // reduced motion skips the boot sequence, so stage 3 is reached at once
  beforeEach(() =>
    vi.stubGlobal("matchMedia", () => ({ matches: true }) as MediaQueryList),
  );
  afterEach(() => vi.unstubAllGlobals());

  const press = (target: Element = document.body) => {
    const e = new KeyboardEvent("keydown", {
      code: "Backquote",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      target.dispatchEvent(e);
    });
    return e;
  };
  const enterRepo = async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
  };

  it("folds and opens the terminal and swallows the key", async () => {
    await enterRepo();
    expect(terminalOpen()).toBe(true);
    const below = vi.fn();
    document.body.addEventListener("keydown", below);
    const e = press();
    document.body.removeEventListener("keydown", below);
    expect(e.defaultPrevented).toBe(true);
    expect(below).not.toHaveBeenCalled();
    expect(terminalOpen()).toBe(false);
    press();
    expect(terminalOpen()).toBe(true);
  });

  it("leaves a key pressed inside the key recorder alone", async () => {
    await enterRepo();
    const recorder = document.createElement("button");
    recorder.setAttribute("data-key-recorder", "");
    document.body.appendChild(recorder);
    const e = press(recorder);
    recorder.remove();
    expect(e.defaultPrevented).toBe(false);
    expect(terminalOpen()).toBe(true);
  });

  it("toggles once while the key auto-repeats", async () => {
    await enterRepo();
    press();
    expect(terminalOpen()).toBe(false);
    const e = new KeyboardEvent("keydown", {
      code: "Backquote",
      ctrlKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      document.body.dispatchEvent(e);
    });
    expect(e.defaultPrevented).toBe(true);
    expect(terminalOpen()).toBe(false);
  });

  it("keeps the caret of a field outside the terminal on fold", async () => {
    await enterRepo();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    press(field);
    expect(terminalOpen()).toBe(false);
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("blurs a field inside the terminal panel on fold", async () => {
    await enterRepo();
    const panel = document.querySelector('[data-testid="panel-terminal"]')!;
    const field = document.createElement("input");
    panel.appendChild(field);
    field.focus();
    press(field);
    expect(terminalOpen()).toBe(false);
    expect(document.activeElement).not.toBe(field);
    field.remove();
  });
});

describe("App: the to-do toggle shortcut", () => {
  beforeEach(() =>
    vi.stubGlobal("matchMedia", () => ({ matches: true }) as MediaQueryList),
  );
  afterEach(() => vi.unstubAllGlobals());

  const press = (target: Element = document.body, repeat = false) => {
    const e = new KeyboardEvent("keydown", {
      code: "KeyT",
      ctrlKey: true,
      shiftKey: true,
      repeat,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      target.dispatchEvent(e);
    });
    return e;
  };
  const todosOpen = () =>
    container
      .querySelector('[data-testid="todo-toggle"]')!
      .getAttribute("aria-expanded") === "true";
  const enterRepo = async () => {
    await mount();
    await act(async () => resolveWorkspaces!([ORCHESTRATOR, REPO]));
    await flush();
    await act(async () => statusListener!([repoRow]));
    await act(async () => captured.rail.onSelect(REPO));
    await flush();
  };

  it("opens and closes the list and swallows the key", async () => {
    await enterRepo();
    expect(todosOpen()).toBe(false);
    const below = vi.fn();
    document.body.addEventListener("keydown", below);
    const e = press();
    document.body.removeEventListener("keydown", below);
    expect(e.defaultPrevented).toBe(true);
    expect(below).not.toHaveBeenCalled();
    expect(todosOpen()).toBe(true);
    press();
    expect(todosOpen()).toBe(false);
  });

  it("works while focus is in a text field", async () => {
    await enterRepo();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    press(field);
    expect(todosOpen()).toBe(true);
    expect(field.value).toBe("");
    field.remove();
  });

  it("a held key toggles once", async () => {
    await enterRepo();
    press();
    press(document.body, true);
    expect(todosOpen()).toBe(true);
  });

  it("closing blurs a field inside the list", async () => {
    await enterRepo();
    press();
    const list = container.querySelector('[data-testid="panel-todos"]')!;
    const inner = list.querySelector(
      'button[title^="New task"]',
    ) as HTMLElement;
    inner.focus();
    act(() => {
      inner.dispatchEvent(
        new KeyboardEvent("keydown", { key: "n", bubbles: true }),
      );
    });
    const field = container.querySelector(
      '[data-testid="panel-compose"] textarea, [data-testid="panel-compose"] input',
    ) as HTMLElement;
    field.focus();
    expect(document.activeElement).toBe(field);
    press(field);
    expect(todosOpen()).toBe(false);
    expect(document.activeElement).toBe(document.body);
  });

  it("keeps the caret of a field outside the list", async () => {
    await enterRepo();
    const field = document.createElement("input");
    document.body.appendChild(field);
    field.focus();
    press(field);
    press(field);
    expect(todosOpen()).toBe(false);
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("the terminal key wins a shared combo", async () => {
    settingsOnDisk.terminalToggleKey = "Ctrl+Shift+KeyT";
    await enterRepo();
    expect(terminalOpen()).toBe(true);
    press();
    expect(terminalOpen()).toBe(false);
    expect(todosOpen()).toBe(false);
  });
});

describe("App: a proposed to-do is spoken", () => {
  const proposal = (id: string, workspace = "JARVIS"): TodoProposal => ({
    id,
    workspaceId: `ws-${workspace}`,
    workspace,
    tab: "main",
    text: `task ${id}`,
    proposedAt: 0,
  });
  const propose = (list: TodoProposal[], added: string[]) =>
    act(async () => proposalListener!(list, added));
  const spokenProposals = () =>
    speakSpy.mock.calls.filter(([t]) => /to-do/.test(t));
  const todosOpen = () =>
    document
      .querySelector('[data-testid="todo-toggle"]')!
      .getAttribute("aria-expanded");
  const boot = async (voiceControl: boolean) => {
    settingsOnDisk = { ...defaultSettings(), voiceControl };
    await mount();
    await act(async () => {
      resolveWorkspaces!([ORCHESTRATOR]);
    });
    await flush();
  };

  it("speaks a pushed proposal with voice on, and leaves the panel closed", async () => {
    await boot(true);
    await propose([proposal("p1")], ["p1"]);
    expect(spokenProposals()).toEqual([["JARVIS proposes a to-do."]]);
    expect(todosOpen()).toBe("false");
  });

  it("counts several proposals in one line", async () => {
    await boot(true);
    await propose([proposal("p1"), proposal("p2", "AeroGraph")], ["p1", "p2"]);
    expect(spokenProposals()).toEqual([["2 new to-do proposals."]]);
  });

  it("holds the line while dictating and speaks it when dictation ends", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => captured.heard!({ text: "Jarvis, open the notes" }));
      await propose([proposal("p1")], ["p1"]);
      expect(spokenProposals()).toEqual([]);
      act(() => {
        vi.advanceTimersByTime(END_MS);
      });
    } finally {
      vi.useRealTimers();
    }
    await flush();
    expect(spokenProposals()).toEqual([["JARVIS proposes a to-do."]]);
  });

  it("does not speak a proposal answered during dictation", async () => {
    await boot(true);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      act(() => captured.heard!({ text: "Jarvis, open the notes" }));
      await propose([proposal("p1")], ["p1"]);
      await propose([], []);
      act(() => {
        vi.advanceTimersByTime(END_MS);
      });
    } finally {
      vi.useRealTimers();
    }
    await flush();
    expect(spokenProposals()).toEqual([]);
  });

  it("does not speak the proposals already waiting at boot", async () => {
    bootProposals = [proposal("p1")];
    await boot(true);
    expect(spokenProposals()).toEqual([]);
  });

  it("speaks a push that arrived before settings loaded, once they load with voice on", async () => {
    settingsOnDisk = { ...defaultSettings(), voiceControl: true };
    let loadSettings!: (s: Settings) => void;
    (window as any).jarvis.getSettings = () =>
      new Promise<Settings>((resolve) => {
        loadSettings = resolve;
      });
    await mount();
    await propose([proposal("p1")], ["p1"]);
    expect(spokenProposals()).toEqual([]);
    await act(async () => loadSettings(settingsOnDisk));
    await flush();
    expect(spokenProposals()).toEqual([["JARVIS proposes a to-do."]]);
  });

  it("does not speak a push from while voice was off once voice turns on", async () => {
    await boot(false);
    await propose([proposal("p1")], ["p1"]);
    act(() =>
      (
        document.querySelector('[data-testid="voice-toggle"]') as HTMLElement
      ).click(),
    );
    await flush();
    expect(spokenProposals()).toEqual([]);
  });

  it("sends the mic state each time it changes", async () => {
    await boot(false);
    const toggle = () =>
      act(() =>
        (
          document.querySelector('[data-testid="voice-toggle"]') as HTMLElement
        ).click(),
      );
    toggle();
    await flush();
    toggle();
    await flush();
    expect(setVoiceOn.mock.calls.map((c) => c[0])).toEqual([
      false,
      true,
      false,
    ]);
  });
});
