/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-empty-function */
import { vi, describe, it, expect, beforeEach } from "vitest";

let states: any[] = [];
let idx = 0;
let effects: { run: () => unknown; deps?: unknown[] }[] = [];

vi.mock("../../src/renderer/preview/markdown", () => ({
  renderNote: vi.fn(async () => ""),
}));

vi.mock("react", async () => {
  const actual = (await vi.importActual("react")) as any;
  return {
    ...actual,
    useState: (init: any) => {
      const i = idx++;
      if (!(i in states))
        states[i] = typeof init === "function" ? init() : init;
      return [
        states[i],
        (v: any) => {
          states[i] = typeof v === "function" ? v(states[i]) : v;
        },
      ];
    },
    useEffect: (run: () => unknown, deps?: unknown[]) => {
      effects.push({ run, deps });
    },
    useLayoutEffect: () => {},
    useRef: (init: any) => ({ current: init }),
  };
});

vi.mock("@xterm/xterm", () => ({
  Terminal: class {
    cols = 80;
    rows = 24;
    loadAddon() {}
    open() {}
    focus() {}
    onData() {}
    writeln() {}
    write() {}
  },
}));
vi.mock("@xterm/addon-fit", () => ({
  FitAddon: class {
    fit() {}
  },
}));

import { renderNote } from "../../src/renderer/preview/markdown";
import TerminalPanel from "../../src/renderer/terminal/TerminalPanel";
import type { Workspace, WorkspaceStatus } from "../../src/shared/types";
import SessionScreen from "../../src/renderer/session-screen/SessionScreen";
import Composer from "../../src/renderer/session-screen/Composer";
import StatusLine from "../../src/renderer/session-screen/StatusLine";
import Segmented from "../../src/renderer/ui/Segmented";
import {
  clearViewMode,
  getViewMode,
  setViewMode,
} from "../../src/renderer/session-screen/view-mode";
import { noteAgentStatuses } from "../../src/renderer/session-screen/agent-view";

const walk = (n: any): any[] =>
  !n || typeof n !== "object"
    ? []
    : Array.isArray(n)
      ? n.flatMap(walk)
      : [n, ...walk(n.props?.children)];

const workspace: Workspace = {
  id: "w1",
  name: "vault",
  rootPath: "D:\\vault",
  kind: "vault",
  sourceId: "vault",
};

const WS: Workspace = {
  id: "d:/x",
  name: "Xray",
  rootPath: "D:/x",
  kind: "code" as const,
  sourceId: "gitnexus",
};

const ptyLaunch = vi.fn(async (..._a: unknown[]) => ({
  ok: true,
  hooksOk: true,
}));

beforeEach(() => {
  states = [];
  idx = 0;
  ptyLaunch.mockClear();
  (global as any).document = {
    createElement: () => ({ style: {}, replaceChildren() {} }),
  };
  (global as any).window = {
    jarvis: {
      ptyLaunch,
      ptyInput: () => Promise.resolve(true),
      ptyResize: () => {},
      onPtyData: () => {},
      onPtyExit: () => {},
      staleReindexCommand: async () => null,
      dismissInbox: vi.fn(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    innerWidth: 1600,
  };
});

// re-runs the component against the persisted state array
function render(props: any = {}): any {
  idx = 0;
  effects = [];
  return TerminalPanel({ workspace, sessionKey: workspace.id, ...props });
}

function find(node: any, pred: (n: any) => boolean): any {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const c of node) {
      const hit = find(c, pred);
      if (hit) return hit;
    }
    return undefined;
  }
  if (pred(node)) return node;
  return find(node.props?.children, pred);
}

function buttons(node: any, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const c of node) buttons(c, out);
    return out;
  }
  if (node.type === "button") out.push(node.props);
  buttons(node.props?.children, out);
  return out;
}

function text(node: any): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return text(node.props?.children);
}

function findButton(tree: any, match: RegExp): any {
  const b = buttons(tree).find((p) => match.test(text(p.children)));
  if (!b) throw new Error(`no button matching ${match}`);
  return b;
}

describe("TerminalPanel dangerous launch", () => {
  it("spawns nothing on the first click and names the consequence", () => {
    const armButton = findButton(render(), /without permission prompts/);
    armButton.onClick();

    // the whole point: one click must not spawn a permission-free session
    expect(ptyLaunch).not.toHaveBeenCalled();

    const confirmButton = findButton(render(), /Click again/);
    expect(text(confirmButton.children)).toContain("unprompted");

    confirmButton.onClick();
    expect(ptyLaunch).toHaveBeenCalledTimes(1);
    // 5th arg is `dangerous`, after the label
    expect(ptyLaunch.mock.calls[0][4]).toBe(true);
  });

  it("leaves the safe launch a single click", () => {
    findButton(render(), /Launch Claude/).onClick();
    expect(ptyLaunch).toHaveBeenCalledTimes(1);
    expect(ptyLaunch.mock.calls[0][4]).toBe(false);
  });
});

// main spawns the main agent's pty at boot, so the panel never saw that launch
describe("TerminalPanel attaching to a session it did not launch", () => {
  const overlay = (tree: any) =>
    find(tree, (n) => String(n.props?.className ?? "").includes("bg-panel/80"));

  it("shows the launch overlay when no pty is attached", () => {
    expect(overlay(render())).toBeDefined();
  });

  it("hides it while the workspace reports a live pty", () => {
    expect(overlay(render({ live: true }))).toBeUndefined();
  });

  it("lets a later launch it did not make replace a remembered exit", () => {
    render();
    // localStatuses is the second useState; the pty-exit listener writes it
    states[1] = { [workspace.id]: { kind: "exited", code: 0 } };
    expect(overlay(render())).toBeDefined();
    expect(overlay(render({ live: true }))).toBeUndefined();
  });
});

describe("TerminalPanel sessions", () => {
  const overlay = (tree: any) =>
    find(tree, (n) => String(n.props?.className ?? "").includes("bg-panel/80"));

  it("launches the main-folder session from the main key", () => {
    findButton(render(), /Launch Claude/).onClick();
    expect(ptyLaunch.mock.calls[0].slice(0, 2)).toEqual([workspace.id, "main"]);
  });

  // a numbered tab only exists while its session is live; its launch button
  // would start the main session instead
  it("offers no launch on a numbered session's tab", () => {
    expect(overlay(render({ sessionKey: "w1#1" }))).toBeUndefined();
  });

  it("shows a notice with a dismiss control", () => {
    const onDismissNotice = vi.fn();
    const tree = render({
      notice: "Worktree kept: D:/r/.worktrees/1 (dirty)",
      onDismissNotice,
    });
    const notice = find(
      tree,
      (n) => n.props?.["data-testid"] === "terminal-notice",
    );
    expect(text(notice)).toContain("Worktree kept");
    findButton(notice, /✕/).onClick();
    expect(onDismissNotice).toHaveBeenCalled();
    expect(
      find(render(), (n) => n.props?.["data-testid"] === "terminal-notice"),
    ).toBeUndefined();
  });
});

describe("TerminalPanel inbox", () => {
  const inbox = {
    workspaces: [workspace],
    statuses: [
      {
        workspaceId: "w1",
        kind: "idle" as const,
        call: "",
        message: "all done",
        since: 0,
        reads: 2,
        edits: 1,
      },
    ],
  };
  const open = () => render({ inbox });
  const detail = (tree: any) =>
    find(tree, (n) => n.props?.["data-testid"] === "inbox-detail");

  it("is home-only — a workspace terminal shows no inbox", () => {
    expect(
      find(render(), (n) => n.props?.["data-testid"] === "terminal-inbox"),
    ).toBeUndefined();
  });

  it("opens a detail panel from a row, and closes it on a second click", () => {
    expect(detail(open())).toBeUndefined();

    const row = find(open(), (n) => typeof n.props?.onSelect === "function");
    row.props.onSelect(workspace);
    expect(text(detail(open()).props.children)).toContain("vault");
    // Panel's body is overflow-hidden, so an absolute box placed beside the
    // panel is clipped away and the view silently never appears
    expect(detail(open()).props.className).toContain("fixed");

    row.props.onSelect(workspace);
    expect(detail(open())).toBeUndefined();
  });

  // the message is Claude's markdown — rendered, not shown as **literal**
  it("renders the message through the preview pipeline", () => {
    find(open(), (n) => typeof n.props?.onSelect === "function").props.onSelect(
      workspace,
    );
    const body = find(detail(open()), (n) =>
      String(n.props?.className ?? "").includes("preview-body"),
    );
    expect(body.props.dangerouslySetInnerHTML).toBeDefined();
  });

  it("closes a row and its open detail box", () => {
    const list = () =>
      find(open(), (n) => typeof n.props?.onDismiss === "function");
    list().props.onSelect(workspace);
    list().props.onDismiss(workspace);
    expect((window as any).jarvis.dismissInbox).toHaveBeenCalledWith("w1");
    expect(detail(open())).toBeUndefined();
  });

  it("labels the message Last reply", () => {
    find(open(), (n) => typeof n.props?.onSelect === "function").props.onSelect(
      workspace,
    );
    const shown = text(detail(open()).props.children);
    expect(shown).toContain("Last reply");
    expect(shown).not.toContain("Claude said");
  });

  it("labels an open question Question, not Last reply", () => {
    const asking = {
      ...inbox,
      statuses: [
        {
          ...inbox.statuses[0],
          kind: "asking" as const,
          message: "old",
          question: "Which store?",
        },
      ],
    };
    const tree = () => render({ inbox: asking });
    find(tree(), (n) => typeof n.props?.onSelect === "function").props.onSelect(
      workspace,
    );
    const shown = text(detail(tree()).props.children);
    expect(shown).toContain("Question");
    expect(shown).not.toContain("Last reply");
    effects.find((e) => e.deps?.[0] === "Which store?")?.run();
    expect(renderNote).toHaveBeenCalledWith("Which store?", expect.anything());
  });

  it("offers a resize grip button", () => {
    find(open(), (n) => typeof n.props?.onSelect === "function").props.onSelect(
      workspace,
    );
    expect(
      find(
        detail(open()),
        (n) => n.props?.["aria-label"] === "Resize message box",
      ),
    ).toBeDefined();
  });

  const openDetail = () => {
    find(open(), (n) => typeof n.props?.onSelect === "function").props.onSelect(
      workspace,
    );
    return detail(open());
  };

  it("draws the HUD frame on the detail", () => {
    const frame = find(
      openDetail(),
      (n) =>
        typeof n.props?.className === "string" &&
        n.props.className.includes("hud-frame"),
    );
    const kids = walk(frame.props.children).map((n: any) => n.props?.className);
    expect(kids).toContain("hud-c3");
    expect(kids).toContain("hud-c4");
  });

  it("offers a resize strip on every edge", () => {
    const nodes = walk(openDetail());
    for (const edge of ["n", "s", "e", "w", "nw", "ne", "sw", "se"])
      expect(
        nodes.some(
          (n: any) =>
            n.props?.["data-testid"] === `inbox-detail-resize-${edge}`,
        ),
      ).toBe(true);
  });

  it("the grip button draws no arrow", () => {
    const grip = find(
      openDetail(),
      (n) => n.props?.["aria-label"] === "Resize message box",
    );
    expect(walk(grip.props.children).some((n: any) => n.type === "svg")).toBe(
      false,
    );
  });

  it("the detail root does not clip", () => {
    const root = detail(openDetail());
    expect(root.props.className).not.toContain("overflow-hidden");
    const body = find(
      root,
      (n) =>
        typeof n.props?.className === "string" &&
        n.props.className.includes("overflow-y-auto"),
    );
    expect(body.props.className).not.toContain("overflow-hidden");
  });
});

describe("TerminalPanel panel shell", () => {
  it("no longer owns a width splitter or a collapse tab", () => {
    const nodes = walk((TerminalPanel as any)({ workspace: WS }));
    const classes = nodes
      .map((n: any) => n.props?.className)
      .filter((c: any) => typeof c === "string");
    expect(classes.some((c: string) => c.includes("cursor-col-resize"))).toBe(
      false,
    );
    expect(nodes.some((n: any) => n.props?.title === "Open terminal")).toBe(
      false,
    );
  });

  it("puts the inbox above the terminal body", () => {
    const nodes = walk(
      (TerminalPanel as any)({
        workspace: WS,
        inbox: { workspaces: [WS], statuses: [] },
      }),
    );
    const inbox = nodes.findIndex(
      (n: any) => n.props?.["data-testid"] === "terminal-inbox",
    );
    const body = nodes.findIndex(
      (n: any) => n.props?.["data-testid"] === "terminal-body",
    );
    expect(inbox).toBeGreaterThan(-1);
    expect(body).toBeGreaterThan(inbox);
  });
});

describe("TerminalPanel session screen", () => {
  const byTestId = (tree: any, id: string) =>
    find(tree, (n) => n.props?.["data-testid"] === id);
  const live = (props: any = {}) => render({ live: true, ...props });

  beforeEach(() => setViewMode(workspace.id, "screen"));

  it("renders the screen layer by default", () => {
    const layer = byTestId(live(), "session-screen-layer");
    expect(layer).toBeDefined();
    expect(layer.props.className).toContain("absolute inset-0");
    expect(layer.props.hidden).toBeFalsy();
    expect(find(layer, (n) => n.type === SessionScreen)).toBeDefined();
  });

  // the ResizeObserver fits the terminal to its host; a host with no box
  // would shrink the pty to zero columns
  it("keeps the xterm host mounted in screen mode", () => {
    const host = byTestId(live(), "terminal-host");
    expect(host).toBeDefined();
    expect(host.props.hidden).toBeFalsy();
    expect(String(host.props.className)).not.toContain("hidden");
    expect(host.props.style?.display).not.toBe("none");
  });

  it("hides only the layer in raw mode", () => {
    setViewMode(workspace.id, "raw");
    const tree = live();
    expect(byTestId(tree, "session-screen-layer").props.hidden).toBe(true);
    expect(byTestId(tree, "terminal-host").props.hidden).toBeFalsy();
  });

  it("shows the segmented switch", () => {
    const seg = find(live(), (n) => n.type === Segmented);
    expect(seg).toBeDefined();
    expect(seg.props.options.map((o: any) => o.label)).toEqual([
      "screen",
      "raw terminal",
    ]);
    expect(seg.props.value).toBe("screen");
    seg.props.onChange("raw");
    expect(getViewMode(workspace.id)).toBe("raw");
  });

  it("keeps the launch overlay over the screen while nothing runs", () => {
    const tree = render();
    expect(
      find(tree, (n) =>
        String(n.props?.className ?? "").includes("bg-panel/80"),
      ),
    ).toBeDefined();
  });
});

describe("TerminalPanel writes to a dead terminal", () => {
  const noticeText = (tree: any) =>
    text(find(tree, (n) => n.props?.["data-testid"] === "terminal-notice"));
  const screen = (tree: any) => find(tree, (n) => n.type === SessionScreen);

  beforeEach(() => {
    setViewMode(workspace.id, "screen");
    (global as any).window.jarvis.ptyInput = () => Promise.resolve(false);
  });

  it("says so when a permission answer finds no terminal", async () => {
    screen(render({ live: true })).props.onWrite("\r");
    await new Promise((r) => setTimeout(r, 0));
    expect(noticeText(render({ live: true }))).toContain(
      "no terminal open in that session",
    );
  });

  it("says so when a question answer finds no terminal", async () => {
    const onAskAnswer = vi.fn(async () => false);
    screen(render({ live: true, onAskAnswer })).props.onAskAnswer(["1"]);
    await new Promise((r) => setTimeout(r, 0));
    expect(noticeText(render({ live: true, onAskAnswer }))).toContain(
      "no terminal open in that session",
    );
  });

  it("hands a refused text reply back to the panel without a terminal notice", async () => {
    const onAskAnswer = vi.fn(async () => "draft" as const);
    const ask = {
      workspaceId: "w1",
      sessionKey: workspace.id,
      sessionId: "s",
      source: "text" as const,
      ts: 0,
      questions: [],
    };
    const result = screen(
      render({ live: true, onAskAnswer, ask }),
    ).props.onAskAnswer(["hi", "\r"]);
    expect(await result).toBe("draft");
    expect(noticeText(render({ live: true, onAskAnswer, ask }))).not.toContain(
      "no terminal open in that session",
    );
  });
});

describe("TerminalPanel turn endings", () => {
  const detailFor = (ended: "question" | "failed") => {
    const inbox = {
      workspaces: [workspace],
      statuses: [
        {
          workspaceId: "w1",
          kind: "idle" as const,
          call: "",
          message: "hm",
          since: 0,
          reads: 0,
          edits: 0,
          sessions: [],
          ended,
        },
      ],
    };
    find(
      render({ inbox }),
      (n) => typeof n.props?.onSelect === "function",
    ).props.onSelect(workspace);
    return find(
      render({ inbox }),
      (n) => n.props?.["data-testid"] === "inbox-detail",
    );
  };

  it("shows an idle question's detail as asking", () => {
    expect(text(detailFor("question").props.children)).toContain("asking you");
  });

  it("shows an idle error's detail as crashed", () => {
    expect(text(detailFor("failed").props.children)).toContain("crashed");
  });

  it("leaves the composer ungated for an idle question", () => {
    setViewMode(workspace.id, "screen");
    const tree = render({
      sessionStatus: { kind: "idle", call: "", ended: "question" },
    });
    const footer = find(tree, (n) => n.type === SessionScreen).props.footer;
    const composer = find(footer, (n) => "awaitingAnswer" in (n.props ?? {}));
    expect(composer.props.awaitingAnswer).toBe(false);
  });

  const gated = (ask: any, sessionStatus: any) => {
    setViewMode(workspace.id, "screen");
    const footer = find(
      render({ ask, sessionStatus }),
      (n) => n.type === SessionScreen,
    ).props.footer;
    return find(footer, (n) => "awaitingAnswer" in (n.props ?? {})).props
      .awaitingAnswer;
  };
  const question = {
    workspaceId: "w1",
    sessionKey: workspace.id,
    sessionId: "s",
    ts: 0,
    questions: [],
  };
  const idle = { kind: "idle", call: "" };

  it("leaves the composer ungated while a text question is open", () => {
    expect(gated({ ...question, source: "text" }, idle)).toBe(false);
  });

  it("gates the composer while a picker question is open", () => {
    expect(gated(question, idle)).toBe(true);
  });

  it("gates the composer for a blocked session even with a text question open", () => {
    expect(
      gated({ ...question, source: "text" }, { kind: "blocked", call: "" }),
    ).toBe(true);
  });
});

describe("TerminalPanel on a Codex session", () => {
  const codex = { kind: "idle" as const, call: "", agent: "codex" as const };
  const byTestId = (tree: any, id: string) =>
    find(tree, (n) => n.props?.["data-testid"] === id);
  const viewSwitch = (tree: any) =>
    find(
      tree,
      (n) =>
        n.type === Segmented &&
        n.props.options.some((o: any) => o.value === "raw"),
    );

  beforeEach(() => setViewMode(workspace.id, "screen"));

  it("gets the view switch, screen and composer, but no Claude-only parts", () => {
    const tree = render({ live: true, agent: "codex", sessionStatus: codex });
    expect(viewSwitch(tree)).toBeDefined();
    const screen = find(tree, (n) => n.type === SessionScreen);
    expect(screen).toBeDefined();
    expect(screen.props.ask).toBeUndefined();
    expect(screen.props.permissionCard).toBe(false);
    // the composer and status line ride in the screen's footer
    const footer = screen.props.footer;
    expect(find(footer, (n) => n.type === Composer).props.slashList).toBe(
      false,
    );
    expect(find(footer, (n) => n.type === StatusLine)).toBeUndefined();
    expect(byTestId(tree, "terminal-host")).toBeDefined();
  });

  it("shows a new Codex tab's terminal until its first hook", () => {
    clearViewMode(workspace.id);
    const sessions = (kind: "idle" | "working"): WorkspaceStatus[] => [
      {
        workspaceId: workspace.id,
        since: 0,
        reads: 0,
        edits: 0,
        kind,
        call: "",
        sessions: [
          {
            key: workspace.id,
            label: "",
            kind,
            live: true,
            call: "",
            since: 0,
            worktree: false,
            agent: "codex" as const,
          },
        ],
      },
    ];
    noteAgentStatuses(sessions("idle"));
    let tree = render({ live: true, agent: "codex", sessionStatus: codex });
    expect(byTestId(tree, "session-screen-layer").props.hidden).toBe(true);
    expect(viewSwitch(tree).props.value).toBe("raw");
    noteAgentStatuses(sessions("working"));
    tree = render({
      live: true,
      agent: "codex",
      sessionStatus: { ...codex, kind: "working" },
    });
    expect(byTestId(tree, "session-screen-layer").props.hidden).toBe(false);
    noteAgentStatuses([]);
  });

  it("opens a Codex tab with no status yet on its terminal, with no Claude-only parts", () => {
    clearViewMode(workspace.id);
    const tree = render({ live: true, agent: "codex" });
    expect(text(byTestId(tree, "agent-mark"))).toBe("Codex");
    expect(viewSwitch(tree).props.value).toBe("raw");
    expect(byTestId(tree, "session-screen-layer").props.hidden).toBe(true);
    const screen = find(tree, (n) => n.type === SessionScreen);
    expect(screen.props.ask).toBeUndefined();
    expect(screen.props.permissionCard).toBe(false);
    const footer = screen.props.footer;
    expect(find(footer, (n) => n.type === Composer).props.slashList).toBe(
      false,
    );
    expect(find(footer, (n) => n.type === StatusLine)).toBeUndefined();
  });

  it("opens a Claude tab with no status yet on its screen", () => {
    clearViewMode(workspace.id);
    const tree = render({ live: true });
    expect(byTestId(tree, "session-screen-layer").props.hidden).toBe(false);
  });

  it("gives an Antigravity session the screen, but no Claude-only parts", () => {
    const tree = render({
      live: true,
      agent: "antigravity",
      sessionStatus: { kind: "idle", call: "", agent: "antigravity" },
    });
    expect(viewSwitch(tree)).toBeDefined();
    const screen = find(tree, (n) => n.type === SessionScreen);
    expect(screen.props.ask).toBeUndefined();
    expect(screen.props.permissionCard).toBe(false);
    const footer = screen.props.footer;
    expect(find(footer, (n) => n.type === Composer).props.slashList).toBe(
      false,
    );
    expect(find(footer, (n) => n.type === StatusLine)).toBeUndefined();
    expect(byTestId(tree, "terminal-host")).toBeDefined();
  });

  it("keeps the screen and its switch for a Claude session", () => {
    const tree = render({
      live: true,
      agent: "claude",
      sessionStatus: { kind: "idle", call: "", agent: "claude" },
    });
    expect(viewSwitch(tree)).toBeDefined();
    const screen = find(tree, (n) => n.type === SessionScreen);
    expect(screen.props.permissionCard).toBe(true);
    const footer = screen.props.footer;
    expect(find(footer, (n) => n.type === Composer).props.slashList).toBe(true);
    expect(find(footer, (n) => n.type === StatusLine)).toBeDefined();
  });
});

describe("TerminalPanel agent mark", () => {
  const mark = (tree: any) =>
    find(tree, (n) => n.props?.["data-testid"] === "agent-mark");

  it("names Claude on the left of the screen | raw line", () => {
    const tree = render({
      live: true,
      agent: "claude",
      sessionStatus: { kind: "idle", call: "", agent: "claude" },
    });
    const m = mark(tree);
    expect(text(m)).toBe("Claude");
    expect(m.props.className).toContain("mr-auto");
    const row = find(
      tree,
      (n) =>
        Array.isArray(n.props?.children) &&
        n.props.children.some(
          (c: any) => c?.props?.["data-testid"] === "agent-mark",
        ),
    );
    expect(
      find(row, (n) => n.type === Segmented && n.props.value === "screen"),
    ).toBeDefined();
  });

  it("names Codex for a Codex session", () => {
    const tree = render({
      live: true,
      agent: "codex",
      sessionStatus: { kind: "idle", call: "", agent: "codex" },
    });
    expect(text(mark(tree))).toBe("Codex");
  });

  it("names Antigravity for an Antigravity session", () => {
    const tree = render({
      live: true,
      agent: "antigravity",
      sessionStatus: { kind: "idle", call: "", agent: "antigravity" },
    });
    expect(text(mark(tree))).toBe("Antigravity");
  });
});
