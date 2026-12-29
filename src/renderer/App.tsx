import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Graph from "./graph/Graph";
import Graph3D from "./graph/Graph3D";
import GraphSlot from "./graph/GraphSlot";
import Preview from "./preview/Preview";
import GraphSettingsPanel from "./ui/GraphSettingsPanel";
import { clearAsk } from "./ui/clear-ask";
import AskPanel, { pickAsk, type ReplyResult } from "./ui/AskPanel";
import type { AskPrompt } from "../main/ask-mapper";
import {
  approvedDocClose,
  docPreviewId,
  docWriteOf,
  type DocKind,
} from "./ui/ask-doc";
import { createAskDocStore } from "./ui/ask-doc-store";
import MouthPicker from "./voice/MouthPicker";
import WorkspaceRail, { railSeats } from "./home/WorkspaceRail";
import MissionControl from "./home/MissionControl";
import { combineSubagents } from "./home/subagent-lists";
import type { RunningSubagent } from "../main/subagent-watch";
import HomeHeader from "./home/HomeHeader";
import TerminalPanel, {
  disposeTerminal,
  onTerminalExit,
  onTerminalTyped,
  terminalSize,
} from "./terminal/TerminalPanel";
import SessionTabs from "./terminal/SessionTabs";
import { hasLiveSession } from "./terminal/terminal-fold";
import {
  DEFAULT_TERMINAL_TOGGLE,
  DEFAULT_TODO_TOGGLE,
  matchesCombo,
} from "./ui/key-combo";
import { askTabName } from "./terminal/ask-tab-name";
import {
  cardTab,
  homeTabs,
  pickTab,
  projectTabs,
  peersOf,
  pruneSelections,
  type TabSelection,
} from "./terminal/session-tabs";
import {
  closeSessionTab,
  openSessionTab,
  type NoticeAction,
} from "./terminal/tab-actions";
import { mcpNotice } from "./terminal/mcp-notice";
import FleetGraph from "./graph/FleetGraph";
import Ring from "./home/Ring";
import Segmented from "./ui/Segmented";
import PeerSubTabs from "./terminal/PeerSubTabs";
import EmptyGraph, { canIndex } from "./graph/EmptyGraph";
import Timeline from "./session/Timeline";
import Bezel from "./ui/Bezel";
// One source of truth for the version string: the title was a literal and had
// already drifted two releases behind the manifest.
import { version as appVersion } from "../../package.json";
import VoiceWave from "./voice/VoiceWave";
import type { RigKind } from "./voice/head-rig";
import Panel from "./ui/Panel";
import TodoPanel, { type TodoMode } from "./todos/TodoPanel";
import TodoComposer, { type ComposeRequest } from "./todos/TodoComposer";
import TodoToggle from "./todos/TodoToggle";
import GitPanel, { type GitOpenRequest, type GitSession } from "./git/GitPanel";
import GitToggle from "./git/GitToggle";
import ProgressPanel, { type ProgressView } from "./progress/ProgressPanel";
import ProgressToggle from "./progress/ProgressToggle";
import ProgressProjectPicker from "./progress/ProgressProjectPicker";
import useProgressProject from "./progress/use-progress-project";
import { progressTabs } from "./progress/progress-rows";
import ReviewPanel from "./review/ReviewPanel";
import { isReviewGate } from "./review/is-review-gate";
import { gitProjectOf } from "./git/git-project";
import type { GitTarget } from "./session-screen/git-target";
import { nextViewState } from "./todos/view-geometry";
import { nextAskState } from "./ui/ask-geometry";
import AutoAnswerToggle from "./ui/AutoAnswerToggle";
import TodoView from "./todos/TodoView";
import { taskTitle } from "./todos/task-title";
import { todosGrew } from "./todos/todo-growth";
import { proposalLine } from "./todos/proposal-line";
import { ENTER_MS, runMs, useBootStage } from "./ui/boot-stage";
import {
  ASK_Z,
  SETTINGS_Z,
  besideTodos,
  previewZ,
  fittedView,
  fitHeight,
  fitWithin,
  VIEW_W,
  clampToViewport,
  defaultPanel,
  grabTarget,
  movePanel,
  raise,
  rescaleAll,
  snapToEdges,
  Z_BASE,
} from "./ui/panel-layout";
import { BTN_IDLE, TOP_ROW } from "./ui/hud";
import { appendEvent, foldTo, nextRev } from "./session/replay";
import {
  applyEvent,
  emptyState,
  resetHighlights,
  type HighlightState,
} from "./session/highlight-store";
import { filterGraph } from "./graph/graph-filter";
import { useWorkspaceGraphs } from "./graph/use-workspace-graphs";
import { domainsOf } from "./graph/domain-colors";
import { seedGroups } from "./graph/seed-groups";
import { defaultSettings, groupsFor } from "../shared/types";
import {
  RECENT_PICKS,
  distinctMains,
  hueOfWorkspace,
  hueToHex,
} from "./graph/workspace-color";
import { createPreviewOpener } from "./preview/preview-opener";
import {
  focusedPreviewNode,
  isPathTarget,
  isPreviewEdit,
  previewNoteIds,
  previewWorkspace,
  type PreviewTarget,
} from "./preview/preview-target";
import type {
  AgentId,
  CodeGraphLevel,
  HomeView,
  PanelId,
  PanelMap,
  PanelState,
  Settings,
  Todo,
  TodoList,
  TodoOp,
  TodoOpResult,
  TodoProposal,
  TodoChart,
  ToolEvent,
  VaultGraph,
  Workspace,
  WorkspaceStatus,
} from "../shared/types";
import { parseSessionKey } from "../shared/session-key";
import { displayKind } from "../shared/turn-end";
import { buildWikilinkResolver } from "../shared/wikilink";
import HandToggle from "./hands/HandToggle";
import HandCursor, { type HandCursorHandle } from "./hands/HandCursor";
import { useHandControl } from "./hands/use-hand-control";
import { useHandActions, type HandActions } from "./hands/use-hand-actions";
import { useVoiceControl } from "./voice/use-voice-control";
import { fileList } from "./session-screen/composer-logic";
import { setViewMode, wasAutoFlipped } from "./session-screen/view-mode";
import { noteAgentStatuses } from "./session-screen/agent-view";
import {
  isSpeaking,
  nextUtterance,
  speak,
  stopSpeaking,
  type Spoken,
} from "./voice/speak";
import VoiceToggle from "./voice/VoiceToggle";
import { voiceAvailable } from "./voice/voice-available";
import { whenQuiet } from "./voice/when-quiet";
import { askLine } from "./voice/ask-line";
import type { Graph3DHandle } from "./graph/Graph3D";
import type { GraphHandle } from "./graph/Graph";

const HOME_VIEW_OPTIONS: { value: HomeView; label: string }[] = [
  { value: "cards", label: "Cards" },
  { value: "ring", label: "Ring" },
  { value: "fleet", label: "Fleet" },
];

// vault workspaces have no symbol graph, so this toggle is code-only
const GRAPH_LEVEL_OPTIONS: { value: CodeGraphLevel; label: string }[] = [
  { value: "file", label: "Files" },
  { value: "symbol", label: "Symbols" },
];

// outlasts the hook's 1500 ms timeout, after which Claude Code opens the picker
const OFFERED_HOLD_MS = 2000;

// the same box on the home screen and in a workspace
const SHARED_PANELS = new Set<PanelId>([
  "todos",
  "todo-chart",
  "compose",
  "view",
  "ask",
  "preview",
  "progress",
  "review",
]);

// the list and the chart each keep their own box
const todoBoxOf = (mode: TodoMode): "todos" | "todo-chart" =>
  mode === "chart" ? "todo-chart" : "todos";

// keys the pinned preview, so every click mounts a fresh one
let previewOpenSeq = 0;

// a session that asks again gets a new ts, so this names one question
const askIdOf = (p: AskPrompt): string => `${p.sessionKey}:${p.ts}`;

/** what the review panel draws; `gate` and `badge` only when a gate opened it */
type ShownReview = {
  id: string;
  key: string;
  label: string;
  gate?: AskPrompt;
  badge?: string;
};

const fold = (m: PanelMap): PanelMap =>
  m.terminal ? { ...m, terminal: { ...m.terminal, collapsed: true } } : m;

/** absent entries fall back to defaultPanel, which already folds the terminal */
// Which head a marked mouth belongs to. The built-in helmet has no name of its
// own, so it needs a stand-in — spelt once, because the picker and the wave
// have to agree on it or a marked mouth is stored where nothing reads it.
const headKey = (s: Settings) => s.headModel ?? "__builtin";
// A marked mouth is the consent: the switch is disabled until a head has one,
// so nobody can turn it on beforehand, and a mouth marked by hand that then
// sits shut reads as broken. An explicit false still wins — it is how you
// silence it. Computed here once, because the settings panel draws the same
// switch and `rigKind` is null until a head has loaded.
const mouthOn = (s: Settings) =>
  s.headMouth ?? Boolean(s.headMouths?.[headKey(s)]);

const withFoldedTerminal = (s: Settings): Settings => ({
  ...s,
  panels: { home: fold(s.panels.home), workspace: fold(s.panels.workspace) },
});

export default function App() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [active, setActive] = useState<Workspace | null>(null);
  const [statuses, setStatuses] = useState<WorkspaceStatus[]>([]);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [settings, setSettings] = useState<Settings>(defaultSettings());
  // Mirrors `settings` synchronously (updated every render, below) so the
  // debounced disk-write timer in `setPanel` always captures the latest
  // value instead of whatever was current when the timer was armed (I4).
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  // Graphs mount only after settings load: swapping the forces/display prop
  // identities while react-force-graph-3d's first async graphData flush is
  // still pending reheats an engine whose layout doesn't exist yet — the
  // animation loop throws and dies, leaving a permanent black screen.
  const [settingsReady, setSettingsReady] = useState(false);
  const [search, setSearch] = useState(""); // transient — cleared on restart
  const [showSettings, setShowSettings] = useState(false);
  const [showTodos, setShowTodos] = useState(false);
  const [todoList, setTodoList] = useState<TodoList>({
    todos: [],
    malformed: [],
  });
  const [showMouthPicker, setShowMouthPicker] = useState(false);
  const [showHome, setShowHome] = useState(true); // open on the command center
  const [homeView, setHomeView] = useState<HomeView>("cards");
  const [ringCentreId, setRingCentreId] = useState<string | null>(null);
  const [autoAnswer, setAutoAnswer] = useState(false);
  useEffect(() => {
    window.jarvis.getAutoAnswer().then(setAutoAnswer).catch(console.error);
    return window.jarvis.onAutoAnswer(setAutoAnswer);
  }, []);
  // MissionControl is hook-free so it stays testable without a DOM — the
  // clock that keeps its "40s ago" honest therefore lives here.
  const [cardNow, setCardNow] = useState(() => Date.now());
  // each session's running subagents; main throttles pushes to twice a second
  const [subagentsBySession, setSubagentsBySession] = useState<
    Record<string, RunningSubagent[]>
  >({});
  useEffect(
    () =>
      window.jarvis.onSubagents((key, list) =>
        setSubagentsBySession((prev) => {
          if (list.length === 0) {
            if (!(key in prev)) return prev;
            const rest = { ...prev };
            delete rest[key];
            return rest;
          }
          return { ...prev, [key]: list };
        }),
      ),
    [],
  );
  const subagentsByWorkspace = useMemo(() => {
    const ids = workspaces.map((w) => w.id);
    return combineSubagents(
      subagentsBySession,
      (key) => parseSessionKey(key, ids).workspaceId,
    );
  }, [subagentsBySession, workspaces]);
  const subagentsOf = useCallback(
    (workspaceId: string) => subagentsByWorkspace[workspaceId] ?? [],
    [subagentsByWorkspace],
  );
  // the open question per session key. The floating panel shows one of them
  // at a time: it stays on its session until that question is decided, then
  // the oldest waiting one opens (`queueHead`).
  const [asks, setAsks] = useState<Map<string, AskPrompt>>(new Map());
  // An answer is two writes 80 ms apart and the panel moves to the next
  // question at once, so a second click would otherwise put its arrows in
  // front of the first answer's Enter. Every answer queues behind the last.
  const askWriteRef = useRef(Promise.resolve());

  const [focusedPanel, setFocusedPanel] = useState<PanelId>("terminal");
  // `open` is kept apart from the request so the panel's exit still has a
  // request to draw while it plays; `seq` remounts the composer per opening
  const [compose, setCompose] = useState<{
    open: boolean;
    request: ComposeRequest;
    seq: number;
  }>({ open: false, request: { mode: "add" }, seq: 0 });
  // kept after close for the same reason as `compose.request`
  const [taskView, setTaskView] = useState<{
    open: boolean;
    todo: Todo | null;
    project: string;
    seq: number;
  }>({ open: false, todo: null, project: "", seq: 0 });
  const [todoMode, setTodoMode] = useState<TodoMode>("list");
  const todoBox = todoBoxOf(todoMode);
  // for readers that outlive a render, or must not re-run on a mode switch
  const todoBoxRef = useRef(todoBox);
  todoBoxRef.current = todoBox;
  const [deckCleared, setDeckCleared] = useState(false);
  // the terminal tab each panel owner shows, keyed by the owner's workspace id
  // (home is the main agent's); no entry, or a key that is not a tab, is main
  const [selectedTabs, setSelectedTabs] = useState<Map<string, TabSelection>>(
    new Map(),
  );
  // a tab action's one-line result, shown only in the owner it came from
  const [terminalNotice, setTerminalNotice] = useState<{
    ownerId: string;
    text: string;
    action?: NoticeAction;
  } | null>(null);
  // fallbacks are not defensive padding: tests/App.test.tsx stubs `window` as
  // `{ jarvis: {} }`, so an unguarded read here yields NaN geometry rather
  // than a visible failure
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
  }));

  useEffect(() => {
    const onResize = () =>
      setViewport({
        width: window.innerWidth || 1280,
        height: window.innerHeight || 800,
      });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const layoutId = showHome ? "home" : "workspace";
  const panels: PanelMap = settings.panels[layoutId];

  // One box on both screens for these, read from the home map. Only the
  // geometry is shared: z stays per layout, since `raise` renormalises a
  // whole map and a z copied across would tie with its neighbours there.
  const panelState = (id: PanelId): PanelState => {
    const own = panels[id] ?? defaultPanel(id, viewport);
    const home = SHARED_PANELS.has(id) ? settings.panels.home[id] : undefined;
    return home ? { ...home, z: own.z } : own;
  };

  // Debounced: a drag would otherwise rewrite jarvis-settings.json once per
  // frame. Renderer state updates immediately; only the disk write waits.
  // Scheduling lives here, not inside the `setSettings` updater — updaters
  // must be pure, and React 18 StrictMode runs them twice.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Takes a patch of the layout's map, not one panel: `raise` renormalises
  // every z at once, and persisting only the focused one leaves the rest on
  // their old values until two tie — after which `raise` short-circuits on
  // `target.z === top` and focus stops reordering anything, permanently.
  const setPanels = useCallback(
    (patch: PanelMap) => {
      setSettings((s) => {
        const otherId = layoutId === "home" ? "workspace" : "home";
        const other = { ...s.panels[otherId] };
        for (const [id, p] of Object.entries(patch) as Array<
          [PanelId, PanelState]
        >)
          if (SHARED_PANELS.has(id))
            // first arrival on the other screen goes on top of its stack: this
            // screen's z can tie a panel there, and a tie stalls `raise`
            other[id] = {
              ...p,
              z:
                other[id]?.z ??
                Math.max(Z_BASE - 1, ...Object.values(other).map((q) => q.z)) +
                  1,
            };
        return {
          ...s,
          panels: {
            ...s.panels,
            [layoutId]: { ...s.panels[layoutId], ...patch },
            [otherId]: other,
          },
        };
      });
      if (saveTimer.current) clearTimeout(saveTimer.current);
      // reads settingsRef at fire time, not whatever was current when the
      // timer was armed — an `updateSettings` write in between must not be
      // clobbered by a stale snapshot (I4)
      saveTimer.current = setTimeout(() => {
        saveTimer.current = null;
        window.jarvis.setSettings(settingsRef.current).catch(console.error);
      }, 400);
    },
    [layoutId],
  );
  const setPanel = useCallback(
    (id: PanelId, next: PanelState) => setPanels({ [id]: next }),
    [setPanels],
  );

  const setTerminalCollapsed = (collapsed: boolean) => {
    const next = { ...panelState("terminal"), collapsed };
    setPanel("terminal", collapsed ? next : clampToViewport(next, viewport));
  };
  // the entry effect and the key listener run outside render, so they reach
  // this render's layout through the ref rather than re-subscribing each time
  const setTerminalCollapsedRef = useRef(setTerminalCollapsed);
  setTerminalCollapsedRef.current = setTerminalCollapsed;

  // Panels ride the window: maximizing, restoring or reopening at a different
  // size rescales them, and a layout saved on a bigger monitor is pulled back
  // on screen by the clamp inside.
  //
  // The reference is `panelViewport` — the window the geometry was written in —
  // not the previous render's size. That makes the rescale idempotent (a
  // second run finds from === to), so StrictMode's double-invoke and a reopen
  // at the same size both leave every width exactly as it was saved.
  useEffect(() => {
    if (!settingsReady) return;
    setSettings((s) => {
      const from = s.panelViewport ?? viewport;
      return {
        ...s,
        panelViewport: viewport,
        panels: {
          home: rescaleAll(s.panels.home, from, viewport, todoBoxRef.current),
          workspace: rescaleAll(
            s.panels.workspace,
            from,
            viewport,
            todoBoxRef.current,
          ),
        },
      };
    });
  }, [settingsReady, viewport]);

  const focusPanel = useCallback(
    (id: PanelId) => {
      setFocusedPanel(id);
      setPanels(raise({ ...panels, [id]: panelState(id) }, id));
    },
    [panels, setPanels],
  );

  // an edit whose task left the file (or moved line) stays open with its
  // draft; the store refuses the save as stale rather than overwrite the line
  const editTarget =
    compose.request.mode === "edit" ? compose.request.todo : null;
  const composeShown = showTodos && compose.open;
  const openCompose = (request: ComposeRequest) => {
    setCompose((c) => ({ open: true, request, seq: c.seq + 1 }));
    setFocusedPanel("compose");
    // placed beside the list only when it opens: a composer already out
    // stays wherever it was moved to
    const at = composeShown
      ? panelState("compose")
      : besideTodos(panelState(todoBox), viewport);
    setPanels(raise({ ...panels, compose: at }, "compose"));
  };
  const closeCompose = () => setCompose((c) => ({ ...c, open: false }));
  const switchTodoMode = (mode: TodoMode) => {
    // the pressed option reports too, and must not pull a moved composer back
    if (mode === todoMode) return;
    setTodoMode(mode);
    const box = todoBoxOf(mode);
    setFocusedPanel(box);
    // a folded box shows no switch to press back, so it opens unfolded
    const saved = panelState(box);
    const at = saved.collapsed
      ? clampToViewport({ ...saved, collapsed: false }, viewport)
      : saved;
    // an open view and the composer stay above the box, so neither is hidden;
    // the composer also follows it. All are placed before the first raise:
    // a z written back between two raises can tie with the one just given
    const placed: PanelMap = { ...panels, [box]: at };
    if (viewShown) placed.view = panelState("view");
    if (composeShown)
      placed.compose = {
        ...besideTodos(at, viewport),
        z: panelState("compose").z,
      };
    let stack = raise(placed, box);
    if (viewShown) stack = raise(stack, "view");
    if (composeShown) stack = raise(stack, "compose");
    setPanels(stack);
  };
  const viewShown = showTodos && taskView.open;
  // the text height the open view last reported; a ref because it changes
  // with every edit and must not re-render the app
  const viewContentHeight = useRef(0);
  const refitView = () => {
    const current = panelState("view");
    // a window resize keeps the view where it was put, minimised or not
    setPanel("view", fitHeight(current, viewContentHeight.current, viewport));
  };
  const refitViewRef = useRef(refitView);
  refitViewRef.current = refitView;
  const onViewContentHeight = (px: number) => {
    // 1px slack: the rows' integer rounding can come out one short
    const fitted = px + 1;
    if (fitted === viewContentHeight.current) return;
    viewContentHeight.current = fitted;
    refitViewRef.current();
  };
  // a window resize rescales the view's height too; the content decides it
  useEffect(() => {
    if (viewShown) refitViewRef.current();
  }, [viewShown, viewport]);
  // re-centred on every opening, unlike the composer: a view is a glance
  const openView = (todo: Todo, project: string) => {
    setTaskView((v) => ({ open: true, todo, project, seq: v.seq + 1 }));
    setFocusedPanel("view");
    setPanels(
      raise(
        {
          ...panels,
          view: fittedView(
            settings.viewWidth ?? VIEW_W,
            viewContentHeight.current,
            viewport,
            panelState(todoBox).z,
          ),
        },
        "view",
      ),
    );
  };
  const closeView = () => setTaskView((v) => ({ ...v, open: false }));
  // closing the list takes its composer and view with it, and reopening it
  // does not bring an old draft back
  useEffect(() => {
    if (showTodos) return;
    setCompose((c) => (c.open ? { ...c, open: false } : c));
    setTaskView((v) => (v.open ? { ...v, open: false } : v));
  }, [showTodos]);

  // jarvis_todos arrives as a push, long after this effect ran; the ref keeps
  // the raise working against the panels map of that moment, not of mount
  const focusPanelRef = useRef(focusPanel);
  focusPanelRef.current = focusPanel;
  // the registered listeners outlive every render, so they read the panel
  // state through these mirrors
  const showTodosRef = useRef(showTodos);
  showTodosRef.current = showTodos;
  const composeOpenRef = useRef(compose.open);
  composeOpenRef.current = compose.open;
  const taskViewOpenRef = useRef(taskView.open);
  taskViewOpenRef.current = taskView.open;
  const lastTodosRef = useRef<TodoList | null>(null);
  useEffect(() => {
    const openTodos = () => {
      setDeckCleared(false);
      setShowTodos(true);
      focusPanelRef.current(todoBoxRef.current);
    };
    const receiveTodos = (list: TodoList) => {
      if (todosGrew(lastTodosRef.current, list) && !showTodosRef.current) {
        openTodos();
      }
      lastTodosRef.current = list;
      setTodoList(list);
    };
    window.jarvis.getTodos().then(receiveTodos).catch(console.error);
    const offList = window.jarvis.onTodos(receiveTodos);
    // the agent says the list is open, so a cleared deck must not hide it
    const offShow = window.jarvis.onShowTodos(openTodos);
    // the agent opens a file by absolute path, over whatever screen is showing
    const offPreviewPath = window.jarvis.onPreviewPath((path) => {
      setDeckCleared(false);
      setPreview({ path });
      focusPanelRef.current("preview");
    });
    // the panel gets out of the way of the next prompt, unless the user is
    // mid-edit in the composer or reading a task
    const offSubmitted = window.jarvis.onUserSubmitted(() => {
      if (!composeOpenRef.current && !taskViewOpenRef.current) {
        setShowTodos(false);
      }
    });
    return () => {
      offList();
      offShow();
      offPreviewPath();
      offSubmitted();
    };
  }, []);

  const [proposals, setProposals] = useState<TodoProposal[]>([]);
  // ids, not proposals: one answered before it is spoken drops out of the line
  const pendingSpeech = useRef<string[]>([]);
  useEffect(() => {
    // the boot fetch can land after a push and must not roll it back
    let pushed = false;
    const off = window.jarvis.onTodoProposals((list, added) => {
      pushed = true;
      pendingSpeech.current.push(...added);
      setProposals(list);
    });
    window.jarvis
      .getTodoProposals()
      .then((list) => {
        if (!pushed) setProposals(list);
      })
      .catch(console.error);
    return off;
  }, []);

  const [todoChart, setTodoChart] = useState<TodoChart>({});
  useEffect(() => {
    // the boot fetch can land after a push and must not roll it back
    let pushed = false;
    const off = window.jarvis.onTodoChart((c) => {
      pushed = true;
      setTodoChart(c);
    });
    window.jarvis
      .getTodoChart()
      .then((c) => {
        if (!pushed) setTodoChart(c);
      })
      .catch(console.error);
    return off;
  }, []);

  // a refused op means the panel was looking at an old file: reload it
  const onTodoOp = useCallback(async (op: TodoOp): Promise<TodoOpResult> => {
    const r = await window.jarvis
      .todoOp(op)
      .catch((e: unknown): TodoOpResult => ({ ok: false, error: String(e) }));
    if (!r.ok) window.jarvis.getTodos().then(setTodoList).catch(console.error);
    return r;
  }, []);

  // the list's natural height; a ref because it changes with every edit and
  // must not re-render the app
  const todosContentHeight = useRef(0);
  const fitTodos = (px: number) => {
    todosContentHeight.current = px;
    const s = panelState(todoBox);
    const next = fitHeight(s, px, viewport);
    // an unchanged box would re-render, re-measure and write again forever
    if (next !== s) setPanel(todoBox, next);
  };
  const fitTodosRef = useRef(fitTodos);
  fitTodosRef.current = fitTodos;
  // a window resize clamps the box, and a switch brings in one that was never
  // fitted; the content decides the height, and reports it only when it changes
  useEffect(() => {
    if (todosContentHeight.current > 0)
      fitTodosRef.current(todosContentHeight.current);
  }, [viewport, todoBox]);

  // the open question's natural height; a ref for the same reason
  const askContentHeight = useRef(0);
  const fitAsk = (px: number) => {
    askContentHeight.current = px;
    const s = panelState("ask");
    const next = fitHeight(s, px, viewport);
    if (next !== s) setPanel("ask", next);
  };
  const fitAskRef = useRef(fitAsk);
  fitAskRef.current = fitAsk;
  useEffect(() => {
    if (askContentHeight.current > 0)
      fitAskRef.current(askContentHeight.current);
  }, [viewport]);

  // the progress list's natural height; a ref for the same reason
  const progressContentHeight = useRef(0);
  const fitProgress = (px: number) => {
    progressContentHeight.current = px;
    const s = panelState("progress");
    if (s.collapsed) return;
    const next = fitWithin(s, px, viewport);
    if (next !== s) setPanel("progress", next);
  };
  const fitProgressRef = useRef(fitProgress);
  fitProgressRef.current = fitProgress;
  // panelViewport is written together with the rescaled panels, so the fit
  // starts from the rescaled box rather than racing viewport before rescale
  useEffect(() => {
    if (progressContentHeight.current > 0)
      fitProgressRef.current(progressContentHeight.current);
  }, [settings.panelViewport]);

  const todoProjects = useMemo(
    () =>
      workspaces.filter((w) => !w.isSelf && !w.isScratch).map((w) => w.name),
    [workspaces],
  );

  // one highlight store per session key; Graph reads stateRef.current per
  // frame, so retargeting .current on switch is all a switch needs
  const storesRef = useRef(new Map<string, HighlightState>());
  const stateRef = useRef(emptyState());
  const activeIdRef = useRef<string | null>(null);
  // the session key of the open workspace's selected tab: the store the graph
  // shows and the log the scrubber replays
  const activeKeyRef = useRef<string | null>(null);
  // A panel owner's tabs and the one it shows: home's for the main agent, the
  // project's own otherwise. The terminal, the question panel and the graph
  // all read the shown tab from here, so an answer lands in the session the
  // terminal shows.
  const shownTabs = (owner: Workspace, home: boolean) => {
    const tabs = home
      ? homeTabs(
          owner,
          workspaces.find((w) => w.isScratch),
          statuses,
        )
      : projectTabs(owner, statuses);
    return { tabs, tab: pickTab(tabs, selectedTabs.get(owner.id)?.key) };
  };
  const selectedKeyOf = (ws: Workspace): string => shownTabs(ws, false).tab.key;
  // openWorkspace is memoised once, so it reads the current selection here
  const selectedKeyOfRef = useRef(selectedKeyOf);
  selectedKeyOfRef.current = selectedKeyOf;
  // whichever graph view is mounted registers its gesture map here
  const handActionsRef = useRef<HandActions>({});

  const graphs = useWorkspaceGraphs({
    active,
    activeIdRef,
    codeGraphLevel: settings.codeGraphLevel,
    workspaces,
    showHome,
    homeView,
    onWorkspacesChanged: setWorkspaces,
  });
  const { graph, graphLoading, cardGraphs, cardsLoaded, indexing } = graphs;

  // event log per session key, feeding the replay scrubber. logRev exists only
  // to re-render the bar as events arrive — the log itself stays in a ref so
  // an append is O(1) rather than an array copy per event.
  const logsRef = useRef(new Map<string, ToolEvent[]>());
  const [replayIndex, setReplayIndex] = useState<number | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [_logRev, setLogRev] = useState(0);

  const storeFor = (id: string): HighlightState => {
    let s = storesRef.current.get(id);
    if (!s) {
      s = emptyState();
      storesRef.current.set(id, s);
    }
    return s;
  };

  // Replay is a retarget of the same ref workspace switching retargets. The
  // live store keeps receiving events while parked, so returning to live needs
  // no catch-up — only a fresh rev so Graph3D re-bakes against the new object.
  const onScrub = useCallback((i: number | null) => {
    const key = activeKeyRef.current;
    if (!key) return;
    setReplayIndex(i);
    if (i === null) {
      const live = storeFor(key);
      live.rev = nextRev();
      stateRef.current = live;
    } else {
      stateRef.current = foldTo(logsRef.current.get(key) ?? [], i);
    }
  }, []);

  // debounced auto-open: last-read file after reads go quiet
  // the auto-open and a graph click preview a file of the workspace on screen
  // on home it only closes: a read there must not cover the command center
  const showHomeRef = useRef(showHome);
  showHomeRef.current = showHome;
  const openActivePreview = useCallback((nodeId: string | null) => {
    const workspaceId = activeIdRef.current;
    if (nodeId && showHomeRef.current) return;
    // a prompt closes the leftovers of a session, not a file the agent opened
    // by path: that one stays until the user closes it
    setPreview((prev) =>
      nodeId === null && isPathTarget(prev)
        ? prev
        : nodeId && workspaceId
          ? { workspaceId, nodeId }
          : null,
    );
  }, []);
  const onPreviewEvent = useMemo(
    () => createPreviewOpener(openActivePreview),
    [openActivePreview],
  );
  // read by the event subscription, which is set up once and would otherwise
  // see only the first render's preview
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const [previewRev, setPreviewRev] = useState(0);
  // the documents each session's questions can preview; read by the
  // once-registered subscribers
  const askDocsRef = useRef(createAskDocStore());
  // pending show-timers of offered asks, keyed by session key
  const offeredHoldsRef = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );
  const workspacesRef = useRef<Workspace[]>([]);
  workspacesRef.current = workspaces;
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;

  const [showGit, setShowGit] = useState(false);
  const [showProgress, setShowProgress] = useState(false);
  // mounted from the first open on, so the panel keeps its content while the
  // exit plays
  const [progressMounted, setProgressMounted] = useState(false);
  const [gitView, setGitView] = useState<{
    projectKey: string;
    name: string;
    session: GitSession | null;
    request: GitOpenRequest | null;
  } | null>(null);
  const gitNonce = useRef(0);
  // projectKey is the folder the history is read from: the project itself, or
  // a session's own folder when the session view sent us here
  const openGit = (
    projectKey: string,
    name: string,
    sessionKey: string | undefined,
    target?: GitTarget,
  ) => {
    // main stamps the start when the session's terminal spawns
    const since =
      sessionKey === undefined
        ? undefined
        : statuses.flatMap((s) => s.sessions).find((x) => x.key === sessionKey)
            ?.startedAt;
    gitNonce.current += 1;
    setGitView({
      projectKey,
      name,
      session:
        sessionKey !== undefined && since !== undefined
          ? { key: sessionKey, since }
          : null,
      request: target ? { target, nonce: gitNonce.current } : null,
    });
    focusPanel("git");
    setShowGit(true);
  };

  const unfoldPanel = (id: PanelId) => {
    setFocusedPanel(id);
    // one write: a second one would overwrite the raised z
    const stored = panelState(id);
    const expanded = stored.collapsed
      ? clampToViewport({ ...stored, collapsed: false }, viewport)
      : stored;
    setPanels(raise({ ...panels, [id]: expanded }, id));
  };

  const [showReview, setShowReview] = useState(false);
  const [reviewTab, setReviewTab] = useState<{
    key: string;
    label: string;
  } | null>(null);
  const openReview = (key: string, label: string) => {
    if (holdsGate(key)) {
      const front = bringForward(key);
      if (!front) setReviewTab({ key, label });
      setShowReview(!front);
    } else {
      setReviewTab({ key, label });
      setShowReview(true);
    }
    unfoldPanel("review");
  };
  // main forgets what a session read when it ends, so its review ends with it
  useEffect(() => {
    if (!reviewTab) return;
    const live = statuses.some((s) =>
      s.sessions.some((x) => x.key === reviewTab.key && x.live),
    );
    if (!live) setShowReview(false);
  }, [statuses, reviewTab]);

  // Keyed on the shown project alone: a status push or a session starting
  // inside the project leaves the id unchanged, so it never re-folds. A layout
  // effect, so a project without a live session never paints an open terminal.
  const shownProjectId = showHome ? null : (active?.id ?? null);
  useLayoutEffect(() => {
    if (shownProjectId === null) return;
    setTerminalCollapsedRef.current(
      !hasLiveSession(statusesRef.current, shownProjectId),
    );
  }, [shownProjectId]);

  const openWorkspace = useCallback(
    (ws: Workspace) => {
      onPreviewEvent.cancel(); // pending open from the old workspace must die
      setPreview(null);
      setActive(ws);
      activeIdRef.current = ws.id;
      activeKeyRef.current = selectedKeyOfRef.current(ws);
      stateRef.current = storeFor(activeKeyRef.current);
      setReplayIndex(null); // the ref above already points at the live store
      // a mid-drag switch must not latch across workspaces (ledger #11)
      grabbedRef.current = undefined;
    },
    [onPreviewEvent],
  );

  const showPreview = (target: PreviewTarget) => {
    onPreviewEvent.cancel();
    setPreview(
      target.pinned ? { ...target, openSeq: ++previewOpenSeq } : target,
    );
    unfoldPanel("preview");
  };

  // opens over whatever screen is showing, reading the question's own workspace
  // and draws above the question until another panel takes focus
  const openDoc = (
    workspaceId: string,
    id: string,
    kind: DocKind,
    line?: number,
  ) => {
    showPreview(
      kind === "release"
        ? { path: id, pinned: true }
        : { workspaceId, nodeId: id, pinned: true, line },
    );
  };
  // (end of openDoc)

  // leaving home and going home both close a preview
  useEffect(() => {
    setPreview(null);
  }, [showHome]);

  // the open workspace left the live list: go home, as the rail's home button
  const activeGone =
    active !== null && !workspaces.some((w) => w.id === active.id);
  useEffect(() => {
    if (!activeGone) return;
    setPreview(null);
    setShowHome(true);
  }, [activeGone]);

  const previewWs = previewWorkspace(preview, workspaces);
  const previewOrphaned =
    preview !== null && !isPathTarget(preview) && previewWs === null;
  // a preview whose workspace was removed closes instead of hiding
  useEffect(() => {
    if (previewOrphaned) setPreview(null);
  }, [previewOrphaned]);
  const focusedNode = focusedPreviewNode(preview, active?.id, showHome);

  useEffect(() => {
    const offs: Array<() => void> = [];
    let cancelled = false;
    window.jarvis.getWorkspaces().then((list) => {
      if (cancelled) return;
      setWorkspaces(list);
      if (list.length === 0) return;
      openWorkspace(list[0]); // vault first
      const vaultId = list[0].id;
      // watcher only feeds the vault — cache under its id, show if on screen
      offs.push(
        window.jarvis.onGraph((g) => graphs.applyWatchedGraph(vaultId, g)),
      );
    });
    window.jarvis
      .getSettings()
      // the terminal always opens folded, whatever it was left at — you land
      // on the graph, and unfolding it is one click
      .then((s) => setSettings(withFoldedTerminal(s)))
      .catch(console.error)
      .finally(() => setSettingsReady(true)); // defaults still render on failure
    offs.push(window.jarvis.onGraphChanged(graphs.applyWatchedGraph));
    // main re-reads the live list (indexed repos come and go); pull it again
    offs.push(
      window.jarvis.onWorkspacesChanged(() => {
        window.jarvis.getWorkspaces().then(setWorkspaces).catch(console.error);
      }),
    );
    offs.push(
      window.jarvis.onToolEvent((e) => {
        // a new turn started, so whatever the question was, it is over. This
        // is also the backstop for a session still running the old matcher.
        if (e.tool === "Prompt") {
          clearTimeout(offeredHoldsRef.current.get(e.sessionKey));
          offeredHoldsRef.current.delete(e.sessionKey);
          setAsks((prev) => {
            if (!prev.has(e.sessionKey)) return prev;
            const next = new Map(prev);
            next.delete(e.sessionKey);
            return next;
          });
        }
        askDocsRef.current.session(e.sessionKey, e.sessionId);
        const docWrite = docWriteOf(
          e,
          workspacesRef.current.find((w) => w.id === e.workspaceId)?.kind ===
            "vault",
        );
        if (docWrite) {
          const inWorktree = statusesRef.current
            .find((w) => w.workspaceId === e.workspaceId)
            ?.sessions.find((s) => s.key === e.sessionKey)?.worktree;
          askDocsRef.current.wrote(
            e.sessionKey,
            docWrite.kind,
            docPreviewId(
              docWrite.nodeId,
              inWorktree ? parseSessionKey(e.sessionKey).label : null,
            ),
          );
        }
        const fresh = appendEvent(logsRef.current, e);
        applyEvent(storeFor(e.sessionKey), e, performance.now());
        if (e.sessionKey === activeKeyRef.current) {
          if (fresh) onScrub(null); // the past being replayed no longer exists
          setLogRev((n) => n + 1);
          onPreviewEvent(e);
        }
        // sessions of one workspace can share its folder, so any of them
        // editing the previewed file makes the preview stale
        if (isPreviewEdit(e, previewRef.current)) setPreviewRev((n) => n + 1);
      }),
    );
    offs.push(
      window.jarvis.onStatus((list) => {
        setStatuses(list);
        noteAgentStatuses(list);
      }),
    );
    // typing into a session means its answer is being given there; the id is
    // that terminal's session key
    const holds = offeredHoldsRef.current;
    const cancelHold = (id: string) => {
      clearTimeout(holds.get(id));
      holds.delete(id);
    };
    const dropAsk = (id: string) => {
      cancelHold(id);
      setAsks((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
    };
    offs.push(onTerminalTyped(dropAsk));
    // an ended session cannot answer, and a later one may reuse its key
    offs.push(onTerminalExit(dropAsk));
    offs.push(
      window.jarvis.onAsk?.((p) => {
        // a text clear closes only a text question: an AskUserQuestion panel
        // and its offered hold belong to the hook that raised them
        if (p.source === "text" && p.questions.length === 0) {
          setAsks((prev) => {
            if (prev.get(p.sessionKey)?.source !== "text") return prev;
            const next = new Map(prev);
            next.delete(p.sessionKey);
            return next;
          });
          return;
        }
        cancelHold(p.sessionKey);
        askDocsRef.current.asked(p);
        const show = () => {
          if (
            p.questions.length === 0 &&
            approvedDocClose(
              p.answers ?? [],
              askDocsRef.current.of(p.sessionKey),
              p.workspaceId,
              previewRef.current,
              p.answeredHeaders ?? [],
            )
          )
            setPreview(null);
          setAsks((prev) => {
            const next = new Map(prev);
            if (p.questions.length === 0) next.delete(p.sessionKey);
            else
              next.set(p.sessionKey, {
                ...p,
                docs: askDocsRef.current.of(p.sessionKey),
              });
            return next;
          });
        };
        // an ask that auto-answer already replied to waits out the hold, so a
        // clear or a keystroke arriving inside it cancels it before it shows
        if (p.offered) {
          holds.set(
            p.sessionKey,
            setTimeout(() => {
              holds.delete(p.sessionKey);
              show();
            }, OFFERED_HOLD_MS),
          );
          return;
        }
        show();
      }) ?? (() => undefined),
    );
    window.jarvis.askReady();
    return () => {
      cancelled = true;
      holds.forEach((timer) => clearTimeout(timer));
      holds.clear();
      for (const off of offs) off();
    };
    // registered once — do not re-register on workspace switch
  }, []);

  // status pushes are the usual repaint trigger, but an all-idle fleet would
  // otherwise freeze every card's age at whatever it read when home opened
  useEffect(() => {
    if (!showHome) return;
    const id = setInterval(() => setCardNow(Date.now()), 15000);
    setCardNow(Date.now());
    return () => clearInterval(id);
  }, [showHome]);

  // re-scan and re-settle. Highlights are cleared only for a single workspace
  // — the fleet refresh on the command center leaves them alone, as before.
  const refreshGraph = useCallback(() => {
    if (!showHome && active) resetHighlights(stateRef.current);
    graphs.refresh();
  }, [showHome, active, graphs.refresh]);

  const addProject = useCallback(() => {
    window.jarvis.addProject().then(setWorkspaces).catch(console.error);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F5") {
        e.preventDefault();
        refreshGraph();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [refreshGraph]);

  const updateSettings = (s: Settings) => {
    setSettings(s); // renderer owns live state; main just persists
    window.jarvis.setSettings(s).catch(console.error);
  };

  // this session's camera. Persisted as Settings.handControl, but kept
  // separately so a tracker failure can stop the camera without touching the
  // preference.
  const [cameraOn, setCameraOn] = useState(false);
  const graph3dHandle = useRef<Graph3DHandle | null>(null);
  const graphHandle = useRef<GraphHandle | null>(null);

  // Screen-pixel cursor. Do NOT mirror x here: hand-tracker.ts already does
  // it at the camera boundary ("mirror x so moving the hand right reads as
  // pointer-right — the same sign a mouse drag produces"), so `nx` arrives
  // already in pointer space. Mirroring again sends the dot the wrong way.
  //
  // Position is not React state: it arrives at tracker frame rate (~30Hz)
  // and is written straight to HandCursor's DOM node through the imperative
  // handle, so a moving hand does not reconcile the whole App tree on every
  // frame (I8). `hasCursor` is the one part that does need a render — the
  // one-time flip from "no frame yet" to "showing the dot".
  const cursorRef = useRef<{ x: number; y: number } | null>(null);
  const handCursorRef = useRef<HandCursorHandle>(null);
  const hasCursorRef = useRef(false);
  const [hasCursor, setHasCursor] = useState(false);
  // Which panel a pinch grabbed. `undefined` means "not decided yet this
  // gesture"; `null` means "decided: nothing" — the distinction is what stops
  // a graph pan that sweeps across a title bar from yanking that panel.
  const grabbedRef = useRef<PanelId | null | undefined>(undefined);

  // the session the home screen pins, and the only one voice talks to
  const orchestrator =
    workspaces.find((w) => w.isSelf) ?? workspaces[0] ?? null;

  // the daily MCP update reports on the main tab; the main process keeps the
  // line, so a window that loads after it was sent still shows it
  const mainId = orchestrator?.id ?? null;
  useEffect(() => {
    const receive = (note: string | null) =>
      setTerminalNotice((n) => mcpNotice(n, note, mainId));
    window.jarvis.getMcpUpdate().then(receive).catch(console.error);
    return window.jarvis.onMcpUpdate(receive);
  }, [mainId]);

  // The rail, the cards and the ring are graph views, and the main agent has
  // no graph. You reach its session from home, which already pins it.
  // A selection whose session has ended is dropped on the next status push,
  // so a later session reusing its label does not take the panel (and the
  // keyboard focus) without the user choosing it.
  useEffect(() => {
    if (!orchestrator) return;
    const scratch = workspaces.find((w) => w.isScratch);
    setSelectedTabs((m) =>
      pruneSelections(m, (ownerId) => {
        if (ownerId === orchestrator.id)
          return homeTabs(orchestrator, scratch, statuses);
        const ws = workspaces.find((w) => w.id === ownerId);
        return ws ? projectTabs(ws, statuses) : null;
      }),
    );
  }, [orchestrator, workspaces, statuses]);

  // Scratch has no graph either, and home's tabs already reach its sessions
  const fleet = useMemo(
    () => workspaces.filter((w) => !w.isSelf && !w.isScratch),
    [workspaces],
  );

  // Switching tabs retargets the graph to that session's live store, the same
  // way opening a workspace does; openWorkspace has already moved the ref when
  // the workspace itself changed.
  const activeKey = active ? selectedKeyOf(active) : null;
  useEffect(() => {
    if (activeKey === null || activeKey === activeKeyRef.current) return;
    activeKeyRef.current = activeKey;
    onPreviewEvent.cancel(); // a pending open from the old session must die
    const live = storeFor(activeKey);
    live.rev = nextRev();
    stateRef.current = live;
    setReplayIndex(null);
  }, [activeKey, onPreviewEvent]);

  // cards and the ring show the selected session, else the most urgent one
  const selectedStoreOf = (workspaceId: string): HighlightState => {
    const ws = workspaces.find((w) => w.id === workspaceId);
    if (!ws) return storeFor(workspaceId);
    const { tabs } = shownTabs(ws, false);
    return storeFor(cardTab(tabs, selectedTabs.get(ws.id)?.key).key);
  };

  // live sessions per agent, for the counter line on each card
  const agentCountsOf = (workspaceId: string): Record<AgentId, number> => {
    const counts: Record<AgentId, number> = {
      claude: 0,
      codex: 0,
      antigravity: 0,
    };
    for (const s of statuses.find((x) => x.workspaceId === workspaceId)
      ?.sessions ?? [])
      if (s.live) counts[s.agent ?? "claude"]++;
    return counts;
  };
  // a non-Claude session's questions and permissions are answered in its terminal
  const isOtherAgentSession = (key: string | undefined): boolean =>
    statuses.some((s) =>
      s.sessions.some(
        (x) => x.key === key && !!x.agent && x.agent !== "claude",
      ),
    );

  // The terminal panel's session and workspace. Its `@` picker offers the
  // workspace's files, read from the card graph cache that the cards and the
  // open graph already fill, so a workspace's graph loads at most once.
  const terminalOwner = showHome ? orchestrator : active;
  const terminalTab = terminalOwner && shownTabs(terminalOwner, showHome).tab;
  const terminalWs =
    terminalTab &&
    (workspaces.find((w) => w.id === terminalTab.workspaceId) ?? terminalOwner);
  const terminalWsId = terminalWs?.id;
  const { requestGraph } = graphs;
  useEffect(() => {
    if (terminalWsId) requestGraph(terminalWsId);
  }, [terminalWsId, requestGraph]);
  const terminalFiles = useMemo(() => {
    const g = terminalWs && cardGraphs.get(terminalWs.id);
    if (!terminalWs || !g) return [];
    const ids = g.nodes.filter((n) => n.type !== "tag").map((n) => n.id);
    return fileList(ids, terminalWs.kind === "vault" ? "vault" : "code");
  }, [terminalWs, cardGraphs]);

  // a prompt submitted after a command flipped to the raw terminal is the
  // user done with it, so the screen comes back
  useEffect(
    () =>
      window.jarvis.onPromptSubmitted((key) => {
        if (wasAutoFlipped(key)) setViewMode(key, "screen");
      }),
    [],
  );

  // the floating question panel and the session screen both answer through
  // this one queue. Resolves false when the session has no terminal.
  const answerAsk = (key: string, writes: string[]): Promise<boolean> => {
    const answered = askWriteRef.current
      .then(async (): Promise<boolean> => {
        // SEPARATE writes, 80 ms apart — never merge them
        for (const [i, w] of writes.entries()) {
          if (i > 0) await new Promise((r) => setTimeout(r, 80));
          if (!(await window.jarvis.ptyInput(key, w))) return false;
        }
        return true;
      })
      // a failed write must not strand every answer behind it
      .catch(() => false);
    askWriteRef.current = answered.then((): void => undefined);
    return answered;
  };

  // A plain-text question is answered by typing into the composer, so a draft
  // the user has there blocks the reply. The ask is dropped once the reply is
  // written, so a remounted panel cannot send it again. The result says which
  // of sent, draft or no-terminal happened.
  const answerPrompt = async (
    key: string,
    writes: string[],
  ): Promise<boolean | ReplyResult> => {
    // the answer makes whatever the main agent is still saying out of date
    const askedBy = asks.get(key)?.workspaceId;
    const askedTs = asks.get(key)?.ts;
    const stopMainVoice = (): void => {
      if (workspaces.find((w) => w.id === askedBy)?.isSelf) stopSpeaking();
    };
    // main types a restored answer itself, because it can hold newlines and
    // needs its submit confirmed
    if (askedTs !== undefined && asks.get(key)?.restored) {
      const result = await window.jarvis.askReply(key, writes[0]);
      if (result === "sent") {
        stopMainVoice();
        setAsks((prev) => clearAsk(prev, key, askedTs));
      }
      return result;
    }
    if (asks.get(key)?.source !== "text") {
      stopMainVoice();
      const confirm = asks.get(key)?.source === "confirm";
      const written = await answerAsk(key, writes);
      // main clears a confirm only when it switches, so the app drops every
      // answered confirm itself; a newer question from the session stays
      if (confirm && written && askedTs !== undefined)
        setAsks((prev) => clearAsk(prev, key, askedTs));
      return written;
    }
    // a refused reply is no answer, so the voice keeps playing until one is written
    if (await window.jarvis.hasUnsentInput(key)) return "draft";
    if (!(await answerAsk(key, writes))) return "no-terminal";
    stopMainVoice();
    setAsks((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    return "sent";
  };

  // A review stays on screen while it plays its exit, and by then its terminal
  // may show something else that must not get the keys.
  const answerGate = async (
    p: AskPrompt,
    writes: string[],
  ): Promise<boolean | ReplyResult> =>
    asks.get(p.sessionKey)?.ts === p.ts
      ? answerPrompt(p.sessionKey, writes)
      : false;

  // Skip ends the question for good: the app drops its copy and main ends the
  // session's "question" status. Closing the panel does neither.
  const skipAsk = (p: AskPrompt) => {
    setAsks((prev) => clearAsk(prev, p.sessionKey, p.ts));
    window.jarvis.askSkip(p.sessionKey);
  };

  // The X closes the app's copy only: Claude Code is still waiting, and the
  // terminal still shows the picker. A restored question has no picker, so its
  // X ends it. A confirm with one choice takes that choice, because hiding the
  // resume question would leave the restored one waiting behind it.
  const closeAsk = (p: AskPrompt) => {
    if (p.restored) {
      skipAsk(p);
      return;
    }
    const options = p.source === "confirm" ? p.questions[0].options : [];
    if (options.length === 1 && options[0].keys !== undefined)
      void answerPrompt(p.sessionKey, [options[0].keys]);
    setAsks((prev) => clearAsk(prev, p.sessionKey, p.ts));
  };

  // the header sits over Cards, Ring and Fleet, so it counts what they render:
  // the main agent's row has no card, no tile and no pip to point at
  const fleetStatuses = useMemo(
    () => statuses.filter((s) => fleet.some((w) => w.id === s.workspaceId)),
    [statuses, fleet],
  );

  // Reading order: chrome, then the rail, then the graph, then the terminal.
  // Stage 3's signal is a constant — nothing needs to load for the terminal
  // panel, it is last because it should be last.
  //
  // Stage 2 waits for the card pass to *settle*, not for a graph to exist: a
  // scan that comes back empty is an answer, and gating on `cardGraphs.size`
  // instead made the 1200ms fallback the normal path for every slow index —
  // the slot then faded in over nothing and the real graph arrived after it,
  // unanimated.
  //
  // The holds are how long each stage's own entrance runs, so nothing starts
  // over something still moving. Only the cards view staggers inside the slot;
  // the ring and fleet views are a single fade.
  // Stage 0 also waits for a frame that actually reached the screen. Settings
  // resolve within a few ms of mount, so the entrance used to start while the
  // renderer was still evaluating its startup work — xterm, the PTY, the first
  // graph fetches — and a compositor animation that never gets a first frame is
  // an animation nobody sees. Two rAFs is the wait: the callbacks queue behind
  // whatever is blocking the main thread, so the second one lands after it.
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);

  const stage = useBootStage(
    [
      settingsReady && painted, // 0 → header + bezel
      workspaces.length > 0, // 1 → rail
      cardsLoaded, // 2 → graph slot
      true, // 3 → terminal / inbox
    ],
    [
      ENTER_MS,
      runMs(railSeats(fleet)),
      runMs(showHome && homeView === "cards" ? fleet.length : 1),
    ],
  );

  // Capture phase, and the key is swallowed even when nothing toggles, so a
  // match never reaches the xterm or the composer underneath.
  const onTerminalToggleKeyRef = useRef<(e: KeyboardEvent) => void>(
    () => undefined,
  );
  onTerminalToggleKeyRef.current = (e) => {
    if (e.target instanceof Element && e.target.closest("[data-key-recorder]"))
      return;
    if (
      !matchesCombo(e, settings.terminalToggleKey ?? DEFAULT_TERMINAL_TOGGLE)
    ) {
      if (!matchesCombo(e, settings.todoToggleKey ?? DEFAULT_TODO_TOGGLE))
        return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || stage < 0 || deckCleared) return;
      // closing hides the panels a focused field may sit in, which would leave
      // the keys going nowhere; a field outside the list keeps its caret
      const focused = document.activeElement as HTMLElement | null;
      if (
        showTodos &&
        focused?.closest(
          '[data-testid="panel-todos"], [data-testid="panel-todo-chart"], [data-testid="panel-compose"], [data-testid="panel-view"]',
        )
      )
        focused.blur();
      if (!showTodos) focusPanel(todoBox);
      setShowTodos(!showTodos);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // a held key repeats; one press is one toggle
    if (e.repeat) return;
    if (!terminalOwner || stage < 3 || deckCleared) return;
    const { collapsed } = panelState("terminal");
    // folding unmounts the focused field in a project, but on home the inbox
    // strip stays mounted and would keep the keys; a field outside the
    // terminal keeps its caret
    const focused = document.activeElement as HTMLElement | null;
    if (!collapsed && focused?.closest('[data-testid="panel-terminal"]'))
      focused.blur();
    setTerminalCollapsedRef.current(!collapsed);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => onTerminalToggleKeyRef.current(e);
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const hands = useHandControl({
    cameraOn,
    actionsRef: handActionsRef,
    // a failure stops this session's camera without rewriting the preference:
    // the setting stays on and the user decides whether to untick it. A
    // failure that edited settings would quietly kill the feature and leave
    // no trace of why (design §3).
    onCameraFailed: () => setCameraOn(false),
  });

  // a disarm mid-drag must not latch across the re-arm either (ledger #11)
  useEffect(() => {
    if (!hands.armed) grabbedRef.current = undefined;
  }, [hands.armed]);

  // two affordances onto one value: the ✋ button and the panel checkbox both
  // land here, so either turns the camera off — and a click after a tracker
  // failure retries even though the persisted value is already true
  const setHandControl = (on: boolean) => {
    setCameraOn(on);
    if (settings.handControl !== on)
      updateSettings({ ...settings, handControl: on });
  };

  // auto-start at launch: turning hands on is a decision about how you drive
  // the app, not one to re-make every session (design §3). Launch only —
  // every later change goes through setHandControl.
  useEffect(() => {
    if (settingsReady && settings.handControl) setCameraOn(true);
  }, [settingsReady]);

  // this session's microphone. Persisted as Settings.voiceControl, but kept
  // separately so a tracker failure can stop the mic without touching the
  // preference — the same split as cameraOn/handControl above.
  const [micOn, setMicOn] = useState(false);
  // Reported by VoiceWave once the head resolves, so the settings panel can
  // grey the mouth switch without loading the model a second time. Null while
  // voice is off, which is why the switch is not disabled on null.
  const [rigKind, setRigKind] = useState<RigKind | null>(null);
  // Why the head is missing, when it is. A model that fails to load leaves an
  // empty box, and the box is nowhere near the setting that chose the model.
  const [headError, setHeadError] = useState<string | null>(null);
  // Whether the loaded head carries colours of its own. Null until one loads,
  // which is why the check below is against false rather than falsy — an
  // unloaded head must not read as a head with nothing to show.
  const [headColoured, setHeadColoured] = useState<boolean | null>(null);
  const voice = useVoiceControl({
    micOn,
    micDeviceId: settings.micDeviceId,
    targetId: orchestrator?.id ?? null,
    onMicFailed: () => setMicOn(false),
  });

  const setVoiceControl = (on: boolean) => {
    setMicOn(on);
    if (settings.voiceControl !== on)
      updateSettings({ ...settings, voiceControl: on });
  };

  useEffect(() => {
    if (settingsReady && settings.voiceControl && voiceAvailable())
      setMicOn(true);
  }, [settingsReady]);

  // A new head answers all three of these itself, but only once it loads.
  // Clearing them on the way in stops the previous head's verdict standing
  // in for the new one — forever, if the new one never loads.
  useEffect(() => {
    setRigKind(null);
    setHeadError(null);
    setHeadColoured(null);
  }, [micOn, settings.headModel]);

  // The mouth. Only the orchestrator's row is read, and only once per turn
  // — spokenRef is a ref because speaking must not itself cause a render.
  const spokenRef = useRef<Spoken>({ text: "", at: null });
  const spokenAskRef = useRef("");
  // the main agent's question is shown once its hold ends; every other
  // session's question shows at once
  const [releasedAskId, setReleasedAskId] = useState("");
  // The panel's queue: the session already shown keeps the panel, else the
  // oldest question opens. A non-Claude session answers in its terminal, and a
  // removed workspace's question would never be decided, so neither queues.
  const [shownKey, setShownKey] = useState<string | null>(null);
  // Gates closed with the X, by askIdOf. Their builds still wait, so the
  // Review button and the tab's alert can bring them back.
  const [putOff, setPutOff] = useState<ReadonlySet<string>>(new Set());
  const queue = useMemo(() => {
    const eligible = new Map(
      [...asks].filter(
        ([key, p]) =>
          !isOtherAgentSession(key) &&
          workspaces.some((w) => w.id === p.workspaceId) &&
          !putOff.has(askIdOf(p)) &&
          // the review the user opened keeps the panel until it is closed
          !(showReview && key !== reviewTab?.key && isReviewGate(p)),
      ),
    );
    return {
      head: pickAsk(eligible, shownKey),
      waiting: Math.max(0, eligible.size - 1),
    };
    // statuses: isOtherAgentSession reads it
  }, [asks, statuses, workspaces, shownKey, putOff, showReview, reviewTab]);
  const queueHead = queue.head;
  const holdsGate = (key: string): boolean => {
    const held = asks.get(key);
    return (
      held !== undefined && !isOtherAgentSession(key) && isReviewGate(held)
    );
  };
  const tabNameOf = (p: AskPrompt): string => {
    const ws = workspaces.find((w) => w.id === p.workspaceId);
    return ws ? askTabName(ws, statuses, p.sessionKey) : "";
  };
  // The question with several pages that the QUESTION panel has begun to
  // answer. The panel alone knows its page, and the terminal is on that page.
  const begunAskRef = useRef<string | null>(null);
  /** false when a half-answered question keeps the panel */
  const bringForward = (key: string): boolean => {
    const held = asks.get(key);
    if (held)
      setPutOff((prev) => {
        const next = new Set(prev);
        next.delete(askIdOf(held));
        return next;
      });
    if (
      floatingAsk &&
      floatingAsk.sessionKey !== key &&
      askIdOf(floatingAsk) === begunAskRef.current
    )
      return false;
    setShownKey(key);
    return true;
  };
  const queueHeadKey = queueHead?.sessionKey ?? null;
  useEffect(() => setShownKey(queueHeadKey), [queueHeadKey]);

  const [openTabSeq, setOpenTabSeq] = useState(0);
  const openTab = (workspaceId: string, key: string) => {
    const ws = workspaces.find((w) => w.id === workspaceId);
    if (!ws) return;
    const home = Boolean(ws.isSelf || ws.isScratch);
    const owner = home ? orchestrator : ws;
    if (!owner) return;
    setDeckCleared(false);
    if (home) {
      setShowHome(true);
    } else {
      setShowHome(false);
      // reopening the project on screen would close its preview
      if (showHome || active?.id !== ws.id) openWorkspace(ws);
    }
    const target = shownTabs(owner, home).tabs.find((t) => t.key === key);
    if (target) {
      setSelectedTabs((m) => new Map(m).set(owner.id, { key, seen: true }));
    }
    // brings the clicked tab's question to the front of the floating panel
    // The kind counts too: the status that raises the alert arrives before a
    // summarised question does.
    if (asks.has(key) || target?.kind === "asking") bringForward(key);
    if (holdsGate(key)) setShowReview(false);
    setOpenTabSeq((n) => n + 1);
  };
  const openTabRef = useRef(openTab);
  openTabRef.current = openTab;
  useEffect(
    () =>
      window.jarvis.onOpenTab((workspaceId, key) =>
        openTabRef.current(workspaceId, key),
      ),
    [],
  );
  // Runs after the effect that folds the terminal on opening a project, so its
  // write wins, and by then the layout is the new screen's.
  useLayoutEffect(() => {
    if (openTabSeq === 0) return;
    setFocusedPanel("terminal");
    const expanded = clampToViewport(
      { ...panelState("terminal"), collapsed: false },
      viewport,
    );
    setPanels(raise({ ...panels, terminal: expanded }, "terminal"));
  }, [openTabSeq]);
  const selfAskHead =
    queueHead && queueHead.sessionKey === workspaces.find((w) => w.isSelf)?.id
      ? queueHead
      : undefined;
  const shownAsks = useMemo(() => {
    const self = workspaces.find((w) => w.isSelf);
    const held = self && asks.get(self.id);
    if (!micOn || !held || `${held.sessionId}:${held.ts}` === releasedAskId)
      return asks;
    const next = new Map(asks);
    next.delete(self.id);
    return next;
  }, [asks, workspaces, micOn, releasedAskId]);
  // A restored session (jarvis-inbox.json carries a last message) or a
  // manual mic-on mid-session both find a message already sitting in
  // `statuses` — without this, the false→true edge reads it aloud as if it
  // just happened. `orchestrator` and `micOn` arrive from two independent
  // async IPC calls with no ordering between them, so arming here cannot
  // depend on `orchestrator` being known yet — it only records that this
  // mic-on session owes a swallow. The speaking effect below consumes the
  // flag once both an orchestrator and a message are actually available,
  // however late that turns out to be. Declared before the speaking effect
  // so it runs first within the same commit and the armed flag is what that
  // effect sees.
  const swallowNextRef = useRef(false);
  // messageAt of the last turn looked at; a status push that still carries it
  // is mid-turn and must not reach nextUtterance, or the old reply is re-read
  // once a jarvis_say line has replaced spokenRef.
  const coveredAtRef = useRef<number | null>(null);
  const prevMicOnRef = useRef(false);
  useEffect(() => {
    if (micOn && !prevMicOnRef.current) swallowNextRef.current = true;
    prevMicOnRef.current = micOn;
  }, [micOn]);
  useEffect(() => {
    if (!micOn || !orchestrator) return;
    const status = statuses.find((s) => s.workspaceId === orchestrator.id);
    if (swallowNextRef.current) {
      // spent on the orchestrator first ROW, message or not. Waiting for a
      // non-empty message instead keeps the flag armed through a fresh
      // install (no jarvis-inbox.json to restore) and eats the first real
      // reply of the session — the one you most need to hear.
      if (!status) return; // no row yet; nothing has been restored or missed
      spokenRef.current = {
        text: status.message ?? "",
        at: status.messageAt ?? null,
      };
      coveredAtRef.current = status.messageAt ?? null;
      swallowNextRef.current = false;
      return;
    }
    if (
      status?.messageAt !== undefined &&
      status.messageAt === coveredAtRef.current
    )
      return;
    const say = nextUtterance(status, spokenRef.current, voice.capturing);
    // A turn is covered once it has been looked at, spoken or not: the
    // turn-end copy of a jarvis_say line is skipped, and the next turn's
    // identical reply must not be read as that same copy again.
    if (!voice.capturing && status?.message) {
      spokenRef.current = {
        text: status.message,
        at: status.messageAt ?? null,
      };
      coveredAtRef.current = status.messageAt ?? null;
    }
    if (say) void speak(say);
  }, [statuses, micOn, orchestrator, voice.capturing]);
  // A fixed template over the question's own words, not composed text. Only
  // the current question, and only for the session we listen to. The panel is
  // released when the mouth is quiet; the line also waits out dictation and is
  // marked spoken only when it is handed to the mouth, so the effect re-runs
  // when dictation ends.
  useEffect(() => {
    const ws = workspaces.find((w) => w.isSelf) ?? workspaces[0];
    const prompt =
      ws && queueHead?.sessionKey === ws.id ? queueHead : undefined;
    if (!ws || !prompt) return;
    // identity, not wording: the same question re-asked is a new panel
    const askId = `${prompt.sessionId}:${prompt.ts}`;
    if (!micOn) {
      setReleasedAskId(askId);
      return;
    }
    if (spokenAskRef.current === askId) return;
    const q = prompt.questions[0];
    const line = askLine(
      ws.name,
      q,
      spokenRef.current.at === null && spokenRef.current.text !== "",
    );
    // marked only when spoken: a re-run that cancels the hold, or finds
    // dictation open, starts a new one
    return whenQuiet(isSpeaking, () => {
      setReleasedAskId(askId);
      if (voice.capturing) return; // the effect re-runs when dictation ends
      spokenAskRef.current = askId;
      void speak(line);
    });
  }, [queueHead, micOn, workspaces, voice.capturing]);
  // A proposal is announced, never shown: the panel stays as the user left it.
  // Held while dictating or while the mouth is busy, so it cuts into neither.
  const micBootedRef = useRef(false);
  useEffect(() => {
    if (!settingsReady) return;
    // the commit that loads settings still has micOn false; the effect that
    // turns it on from settings.voiceControl runs in that same commit
    if (!micBootedRef.current) {
      micBootedRef.current = true;
      if (!micOn && settings.voiceControl) return;
    }
    if (!micOn) {
      pendingSpeech.current = [];
      return;
    }
    const waiting = new Set(pendingSpeech.current);
    const fresh = proposals.filter((p) => waiting.has(p.id));
    pendingSpeech.current = fresh.map((p) => p.id);
    if (fresh.length === 0 || voice.capturing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sayWhenQuiet = () => {
      // nothing re-renders when the mouth closes, so look again
      if (isSpeaking()) {
        timer = setTimeout(sayWhenQuiet, 1000);
        return;
      }
      pendingSpeech.current = [];
      const line = proposalLine(fresh);
      if (line) void speak(line);
    };
    sayWhenQuiet();
    return () => clearTimeout(timer);
  }, [proposals, micOn, settingsReady, voice.capturing]);
  // A long message keeps reading after voice is switched off without this —
  // the mouth must go quiet on the same transition that closes the ear.
  useEffect(() => {
    if (!micOn) stopSpeaking();
  }, [micOn]);
  // main answers jarvis_say with "voice is off" instead of "queued"
  useEffect(() => {
    window.jarvis.setVoiceOn(micOn);
  }, [micOn]);
  // micOnRef, not a dep: onSay's listener is registered once ([] below) and
  // must still read the current mic state on every call, not the state at
  // subscription time.
  const micOnRef = useRef(micOn);
  micOnRef.current = micOn;
  // jarvis_say speaks now, and writes the same text into spokenRef with no
  // turn, so the agent's identical turn-end message is skipped — one thought
  // is never said twice. spokenRef is written even while muted: the dedupe
  // must still catch the turn-end echo once voice comes back on.
  useEffect(
    () =>
      window.jarvis.onSay((text) => {
        spokenRef.current = { text: text.trim(), at: null };
        if (micOnRef.current) void speak(text);
      }),
    [],
  );

  // Cards registers nothing, so a pulse there would claim hands drive
  // something on the one view where they don't (design §3)
  const hasActions = !(showHome && homeView === "cards");

  const onCursor = useCallback((nx: number, ny: number) => {
    const x = nx * window.innerWidth;
    const y = ny * window.innerHeight;
    cursorRef.current = { x, y };
    handCursorRef.current?.setPosition(x, y);
    if (!hasCursorRef.current) {
      hasCursorRef.current = true;
      setHasCursor(true);
    }
  }, []);

  const { project: progressProject, pick: pickProgress } = useProgressProject(
    fleet,
    active,
    showHome,
    () => setShowProgress(false),
  );
  // keeps the content on screen while the panel plays its exit
  const lastProgressProject = useRef<Workspace | null>(null);
  if (progressProject) lastProgressProject.current = progressProject;

  // the stored z stays low; only the drawn (and hit-tested) z is lifted
  const previewOnTopZ = previewZ(
    preview?.pinned === true,
    focusedPanel === "preview",
    panelState("preview").z,
  );

  // the main agent's question at the head waits for its spoken line, and
  // nothing behind it opens meanwhile
  const floatingAsk =
    micOn &&
    selfAskHead &&
    `${selfAskHead.sessionId}:${selfAskHead.ts}` !== releasedAskId
      ? undefined
      : queueHead;
  const gate =
    floatingAsk && isReviewGate(floatingAsk) ? floatingAsk : undefined;

  // Only panels the workspace view is actually rendering may be grabbed. The
  // persisted geometry map (`panels`) also carries panels that are closed or
  // deck-cleared; hit-testing against it latches a dead title bar, silently
  // drags an invisible panel, and refuses to pan the graph for the rest of
  // the gesture (I1).
  const liveWorkspacePanels = useCallback((): PanelMap => {
    if (deckCleared) return {};
    const live: PanelMap = {};
    if (active) live.terminal = panelState("terminal");
    if (preview && (previewWs || isPathTarget(preview)))
      live.preview = { ...panelState("preview"), z: previewOnTopZ };
    // SETTINGS_Z here as well as at render, so a pinch hit-tests the stack the
    // way it looks rather than the way it is stored
    if (showSettings)
      live.settings = { ...panelState("settings"), z: SETTINGS_Z };
    if (showMouthPicker) live.mouth = panelState("mouth");
    if (showTodos) live[todoBox] = panelState(todoBox);
    if (composeShown) live.compose = panelState("compose");
    if (viewShown) live.view = panelState("view");
    if (showGit) live.git = panelState("git");
    if (showProgress && progressProject) live.progress = panelState("progress");
    if (gate) live.review = { ...panelState("review"), z: ASK_Z };
    else if (showReview && reviewTab) live.review = panelState("review");
    return live;
  }, [
    deckCleared,
    active,
    preview,
    previewWs,
    previewOnTopZ,
    showSettings,
    showMouthPicker,
    showTodos,
    todoBox,
    composeShown,
    viewShown,
    showGit,
    showProgress,
    progressProject,
    gate,
    showReview,
    reviewTab,
    panels,
  ]);

  const floatingAskId = floatingAsk ? askIdOf(floatingAsk) : null;
  // main announces a workspace question only once it is reported shown
  const lastShownRef = useRef<string | null>(null);
  const [gateSeq, setGateSeq] = useState(0);
  // a new question takes focus from a pinned preview so it is not buried
  useEffect(() => {
    if (!floatingAsk) {
      lastShownRef.current = null;
      return;
    }
    if (gate) {
      setReviewTab({
        key: gate.sessionKey,
        label: tabNameOf(gate),
      });
      // the gate takes over its own tab's review opened by hand
      setShowReview(false);
      setGateSeq((n) => n + 1);
    }
    setFocusedPanel((f) => (f === "preview" ? (gate ? "review" : "ask") : f));
    if (lastShownRef.current === floatingAskId) return;
    lastShownRef.current = floatingAskId;
    window.jarvis.askShown?.(floatingAsk.sessionKey, floatingAsk.ts);
  }, [floatingAskId]);
  // One render after the gate shows: unfoldPanel writes every panel's layout,
  // and the older one would undo the terminal that openTab unfolds in the
  // same commit.
  useEffect(() => {
    if (gateSeq > 0) unfoldPanel("review");
  }, [gateSeq]);

  const shownReview: ShownReview | null = gate
    ? {
        id: askIdOf(gate),
        key: gate.sessionKey,
        label: tabNameOf(gate),
        gate,
        badge: [
          workspaces.find((w) => w.id === gate.workspaceId)?.name,
          ...(queue.waiting > 0 ? [`${queue.waiting} more waiting`] : []),
        ].join(" · "),
      }
    : showReview && reviewTab
      ? { id: `hand:${reviewTab.key}`, ...reviewTab }
      : null;
  // the closed review stays as it was while the panel plays its exit
  const lastReviewRef = useRef<ShownReview | null>(null);
  useEffect(() => {
    if (shownReview) lastReviewRef.current = shownReview;
  });
  const drawnReview = shownReview ?? lastReviewRef.current;
  const drawnGate = drawnReview?.gate;

  const onHandDrag = useCallback(
    (dx: number, dy: number, fallback: (dx: number, dy: number) => void) => {
      const live = liveWorkspacePanels();
      const target = grabTarget(live, cursorRef.current, grabbedRef.current);
      // the latch survives a frame where the cursor leaves the title bar — but
      // not one where the panel itself went away (clear-the-deck, a close),
      // which would otherwise keep writing geometry for something invisible
      const id = target && target in live ? target : null;
      grabbedRef.current = id;
      if (!id) return fallback(dx, dy);
      // no negation: `dx` is documented "sign matches pointer", and both
      // use-panel-drag's movePanel call and Graph's pan() consume it unmodified
      const px = dx * window.innerWidth;
      const py = dy * window.innerHeight;
      setPanel(
        id,
        movePanel(panelState(id), px, py, {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    },
    [liveWorkspacePanels, setPanel],
  );

  // Edge-snap whatever the pinch was holding when it released (spec §7),
  // then clear the latch so the next pinch decides afresh.
  const snapGrabbed = useCallback(() => {
    const id = grabbedRef.current;
    if (id)
      setPanel(
        id,
        snapToEdges(panelState(id), {
          width: window.innerWidth,
          height: window.innerHeight,
        }),
      );
    grabbedRef.current = undefined;
  }, [setPanel, panels]);

  // the workspace graph's own map, registered only while a workspace is on
  // screen; on home the mounted view owns the map outright. Deliberate cut:
  // no drag on 3D — orbit is 3D's navigation (design §6).
  useHandActions(
    handActionsRef,
    settings.dimensions === "3d"
      ? {
          cursor: onCursor,
          orbit: (v) => graph3dHandle.current?.spin(v),
          zoom: (f) => graph3dHandle.current?.zoom(f),
          // eslint-disable-next-line @typescript-eslint/no-empty-function
          drag: (dx, dy) => onHandDrag(dx, dy, () => {}),
          snap: snapGrabbed,
        }
      : {
          cursor: onCursor,
          drag: (dx, dy) =>
            onHandDrag(dx, dy, (a, b) => graphHandle.current?.pan(a, b)),
          snap: snapGrabbed,
          zoom: (f) => graphHandle.current?.zoom(f),
        },
    !showHome,
  );

  const domains = useMemo(() => domainsOf(graph), [graph]);
  // `active` is a copy from when the project was opened; its source can change
  // afterwards, when the project gets indexed
  const activeEntry = workspaces.find((w) => w.id === active?.id) ?? active;
  // the open workspace's identity hue — the same one Fleet paints its cluster
  // with, so a project looks like itself in both places
  const activeHue = useMemo(
    () => (active ? hueOfWorkspace(active, fleet, settings.mainColors) : 0),
    [active, fleet, settings.mainColors],
  );
  // keyed by name, because a to-do's @token names a workspace, not its id
  const todoColors = useMemo(
    () =>
      Object.fromEntries(
        fleet.map((ws) => [
          ws.name,
          settings.mainColors?.[ws.id] ??
            hueToHex(hueOfWorkspace(ws, fleet, settings.mainColors)),
        ]),
      ),
    [fleet, settings.mainColors],
  );

  // Seed a workspace's groups once, from its own top-level folders, as soon as
  // its graph exists — off `cardGraphs`, which fills as each card's graph
  // loads (every card without a valid stored layout, every graph once Fleet
  // or Ring opens), not off the open workspace. Keying this on `active` meant
  // a project drew no colour until you opened it, so the cards and the fleet
  // showed the unseeded fallback and the palette appeared to change when you
  // came back.
  //
  // `id in groups` marks a workspace seeded, so later deletions are respected.
  // A workspace with no folders is skipped rather than marked: its graph may
  // still be loading, and marking it would freeze it empty. That leaves it in
  // `pending` forever, which is why the write is guarded on a real change —
  // without that guard this effect would write settings, wake on its own
  // write, and loop.
  useEffect(() => {
    if (!settingsReady) return;
    const pending = fleet
      .filter((ws) => !(ws.id in settings.groups))
      .map((ws) => [ws, cardGraphs.get(ws.id)] as const)
      .filter((pair): pair is [Workspace, VaultGraph] => pair[1] !== undefined);

    const groups = { ...settings.groups };
    const mainColors = { ...settings.mainColors };
    let log = [...(settings.recentHues ?? [])];
    let changed = false;

    for (const [ws, g] of pending) {
      // The log threads through the whole loop, so two projects seeded in the
      // same pass cannot come out the same green either.
      const seeded = seedGroups(g, log);
      if (!seeded) continue;
      groups[ws.id] = seeded.groups;
      mainColors[ws.id] = seeded.main;
      log = [...log, ...seeded.hues].slice(-RECENT_PICKS);
      changed = true;
    }

    // The pick log only remembers twelve hues, so a project seeded after that
    // can still draw an older project's colour — and saved settings may hold
    // such a pair already. Only live projects are compared: a removed one
    // keeps its entry but no longer holds its colour. The biggest group wears
    // the main colour, so it moves with it.
    const live = Object.fromEntries(
      Object.entries(mainColors).filter(([id]) =>
        fleet.some((ws) => ws.id === id),
      ),
    );
    const ownColours = Object.fromEntries(
      Object.entries(groups).map(([id, gs]) => [id, gs.map((g) => g.color)]),
    );
    for (const [id, hex] of Object.entries(distinctMains(live, ownColours))) {
      const old = mainColors[id];
      if (hex === old) continue;
      groups[id] = (groups[id] ?? []).map((g) =>
        g.color === old ? { ...g, color: hex } : g,
      );
      mainColors[id] = hex;
      changed = true;
    }

    if (changed)
      updateSettings({ ...settings, groups, mainColors, recentHues: log });
  }, [settingsReady, fleet, cardGraphs, settings]);

  const resolveLink = useMemo(
    () =>
      buildWikilinkResolver(
        preview && !isPathTarget(preview)
          ? previewNoteIds(preview, active?.id, graph, cardGraphs)
          : graph.nodes.filter((n) => n.type === "note").map((n) => n.id),
      ),
    [graph, cardGraphs, preview, active?.id],
  );
  // code workspaces have no sections; force "both" so nothing vanishes.
  // Deps are the four filter fields, NOT `settings` — panel drags and window
  // resizes rewrite `settings.panels`, and a whole-object dep would hand
  // ForceGraph a new graphData identity and restart the simulation (I9).
  const visible = useMemo(
    () =>
      filterGraph(graph, {
        sectionFilter:
          active?.kind === "code" ? "both" : settings.sectionFilter,
        search,
        showTags: settings.showTags,
        showOrphans: settings.showOrphans,
      }),
    [
      graph,
      settings.sectionFilter,
      settings.showTags,
      settings.showOrphans,
      search,
      active?.kind,
    ],
  );

  const view = settings.views[settings.dimensions];

  const telemetry = showHome
    ? `COMMAND CENTER · ${fleet.length} WORKSPACES · ` +
      `${fleetStatuses.filter((s) => displayKind(s) === "asking").length} ASKING · ` +
      `${fleetStatuses.filter((s) => displayKind(s) === "blocked").length} BLOCKED · ` +
      `${fleetStatuses.filter((s) => displayKind(s) === "working").length} WORKING`
    : `FLEET ${workspaces.length} · NODES ${graph.nodes.length} · ` +
      `EDGES ${graph.edges.length} · ` +
      `SRC ${(activeEntry?.sourceId ?? "unknown").toUpperCase()}`;

  const activeStatus = statuses.find((s) => s.workspaceId === active?.id);
  const footRight = showHome
    ? `FLEET READS ${fleetStatuses.reduce((n, s) => n + s.reads, 0)} · ` +
      `EDITS ${fleetStatuses.reduce((n, s) => n + s.edits, 0)}`
    : `READS ${activeStatus?.reads ?? 0} · EDITS ${activeStatus?.edits ?? 0}`;

  const homeViewToggle = (
    <Segmented<HomeView>
      options={HOME_VIEW_OPTIONS}
      value={homeView}
      onChange={setHomeView}
    />
  );

  // the Git button reads the shown project's folder, so it has none to offer
  // on the command center
  const gitProject = gitProjectOf(active, showHome);
  const progressView = settings.progressView ?? "chips";
  // hands + refresh + settings — shown on the workspace graph and the command
  // center
  const graphButtons = (
    <>
      <HandToggle
        cameraOn={cameraOn}
        armed={hands.armed}
        hasActions={hasActions}
        error={hands.error}
        onToggle={() => setHandControl(!cameraOn)}
        onRearm={hands.rearm}
      />
      {voiceAvailable() && (
        <VoiceToggle
          micOn={micOn}
          capturing={voice.capturing}
          error={voice.error}
          onToggle={() => setVoiceControl(!micOn)}
        />
      )}
      <TodoToggle
        open={showTodos}
        waiting={proposals.length}
        onToggle={() => {
          if (!showTodos) focusPanel(todoBox);
          setShowTodos(!showTodos);
        }}
      />
      {gitProject && (
        <GitToggle
          open={showGit}
          onToggle={() => {
            if (showGit) setShowGit(false);
            else
              openGit(
                gitProject.id,
                gitProject.name,
                terminalTab?.workspaceId === gitProject.id
                  ? terminalTab.key
                  : undefined,
              );
          }}
        />
      )}
      {progressProject && (
        <ProgressToggle
          open={showProgress}
          onToggle={() => {
            if (!showProgress) {
              focusPanel("progress");
              setProgressMounted(true);
            }
            setShowProgress(!showProgress);
          }}
        />
      )}
      {!isOtherAgentSession(terminalTab?.key) && (
        <AutoAnswerToggle
          on={autoAnswer}
          onToggle={() =>
            window.jarvis
              .setAutoAnswer(!autoAnswer)
              .then(setAutoAnswer)
              .catch(console.error)
          }
        />
      )}
      <button
        className={BTN_IDLE + " text-[13px]"}
        title="Refresh graph (F5)"
        onClick={refreshGraph}
      >
        ↻
      </button>
      <button
        className={BTN_IDLE + " text-[13px]"}
        title="Graph settings"
        onClick={() => {
          if (!showSettings) setFocusedPanel("settings");
          setShowSettings((v) => !v);
        }}
      >
        ⚙
      </button>
      {/* the one way back for anything hidden */}
      <button
        data-testid="clear-deck"
        className={BTN_IDLE + " border-dashed text-[13px]"}
        title={deckCleared ? "Show panels" : "Clear the deck"}
        onClick={() => setDeckCleared((v) => !v)}
      >
        ▤
      </button>
    </>
  );

  return (
    <div className="relative h-full w-full overflow-hidden bg-abyss">
      <div
        className={
          "absolute inset-0" + (stage >= 2 ? " boot-fade" : " boot-hold")
        }
      >
        <GraphSlot>
          {({ width, height }) =>
            showHome ? (
              <>
                {homeView === "fleet" ? (
                  <FleetGraph
                    workspaces={fleet}
                    mainColors={settings.mainColors}
                    graphs={cardGraphs}
                    view={view}
                    dimensions={settings.dimensions}
                    width={width}
                    height={height}
                    actionsRef={handActionsRef}
                    onOpen={(ws) => {
                      setShowHome(false);
                      openWorkspace(ws);
                    }}
                  />
                ) : homeView === "ring" ? (
                  <Ring
                    workspaces={fleet}
                    mainColors={settings.mainColors}
                    statuses={statuses}
                    graphs={cardGraphs}
                    getStore={selectedStoreOf}
                    groups={settings.groups}
                    view={settings.views["3d"]}
                    filters={{
                      sectionFilter: settings.sectionFilter,
                      showTags: settings.showTags,
                      showOrphans: settings.showOrphans,
                    }}
                    width={width}
                    height={height}
                    indexing={indexing}
                    layoutEpoch={graphs.fleetEpoch}
                    actionsRef={handActionsRef}
                    centreId={ringCentreId}
                    onCentre={setRingCentreId}
                    onIndex={graphs.indexProject}
                    onOpen={(ws) => {
                      setShowHome(false);
                      openWorkspace(ws);
                    }}
                  />
                ) : (
                  <MissionControl
                    workspaces={fleet}
                    mainColors={settings.mainColors}
                    statuses={statuses}
                    graphs={cardGraphs}
                    getStore={selectedStoreOf}
                    agentCounts={agentCountsOf}
                    subagentsOf={subagentsOf}
                    groups={settings.groups}
                    view={settings.views["2d"]}
                    filters={{
                      sectionFilter: settings.sectionFilter,
                      showTags: settings.showTags,
                      showOrphans: settings.showOrphans,
                    }}
                    now={cardNow}
                    stagger={stage >= 2}
                    indexing={indexing}
                    onIndex={graphs.indexProject}
                    onNeedGraph={graphs.requestGraph}
                    snapshotsReady={graphs.snapshotsReady}
                    onSelect={(ws) => {
                      setShowHome(false);
                      openWorkspace(ws);
                    }}
                  />
                )}
              </>
            ) : (
              <>
                {!settingsReady ? null : settings.dimensions === "3d" ? (
                  <Graph3D
                    graph={visible}
                    domains={domains}
                    baseHue={activeHue}
                    groups={groupsFor(settings, active?.id)}
                    display={view.display}
                    forces={view.forces}
                    stateRef={stateRef}
                    onNodeClick={openActivePreview}
                    focusNode={focusedNode}
                    rotationPaused={focusedNode !== null}
                    handleRef={graph3dHandle}
                    width={width}
                    height={height}
                  />
                ) : (
                  <Graph
                    graph={visible}
                    domains={domains}
                    baseHue={activeHue}
                    groups={groupsFor(settings, active?.id)}
                    display={view.display}
                    forces={view.forces}
                    stateRef={stateRef}
                    onNodeClick={openActivePreview}
                    focusNode={focusedNode}
                    handleRef={graphHandle}
                    width={width}
                    height={height}
                  />
                )}
                {active &&
                  activeEntry &&
                  canIndex(activeEntry) &&
                  !graphLoading &&
                  graph.nodes.length === 0 && (
                    <div className="absolute inset-0 z-10 flex items-center justify-center">
                      <EmptyGraph
                        state={indexing[active.id]?.state ?? "idle"}
                        error={indexing[active.id]?.error}
                        failed={graph.failed}
                        indexed={activeEntry.sourceId === "gitnexus"}
                        symbols={settings.codeGraphLevel === "symbol"}
                        onIndex={() => graphs.indexProject(active.id)}
                      />
                    </div>
                  )}
              </>
            )
          }
        </GraphSlot>
      </div>
      {/* The wrapper spans the full window height but the rail's own column
          is mostly empty below the pips — without this the left 56px of a
          full-bleed graph would be a dead strip. The buttons re-enable
          themselves; see the note below. */}
      <div className="pointer-events-none absolute top-0 left-0 z-20 h-full [&_button]:pointer-events-auto">
        <WorkspaceRail
          workspaces={fleet}
          activeId={active?.id ?? null}
          statuses={statuses}
          homeActive={showHome}
          stagger={stage >= 1}
          onAddProject={addProject}
          onHome={() => {
            setPreview(null); // before paint, so the panel does not flash
            setShowHome(true);
          }}
          onSelect={(ws) => {
            setShowHome(false);
            openWorkspace(ws);
          }}
        />
      </div>
      {showHome ? (
        <HomeHeader
          statuses={fleetStatuses}
          enterClass={stage >= 0 ? "boot-in" : "boot-hold"}
        >
          {homeViewToggle}
          {graphButtons}
        </HomeHeader>
      ) : (
        <div className={TOP_ROW + (stage >= 0 ? " boot-in" : " boot-hold")}>
          {active?.kind === "code" && (
            <Segmented<CodeGraphLevel>
              options={GRAPH_LEVEL_OPTIONS}
              value={settings.codeGraphLevel}
              onChange={(codeGraphLevel: CodeGraphLevel) =>
                updateSettings({ ...settings, codeGraphLevel })
              }
            />
          )}
          {graphButtons}
        </div>
      )}
      <div className={stage >= 0 ? "boot-fade" : "boot-hold"}>
        <Bezel
          enterClass={stage >= 0 ? "boot-frame" : undefined}
          title={`JARVIS · V${appVersion}`}
          telemetry={telemetry}
          footRight={footRight}
          footLeft={
            // bottom-anchored column: the slot sets only `bottom`, so the head
            // and wave stack upward and never cover the replay scrubber. The
            // slot is pointer-transparent; only the scrubber opts back in.
            <div className="flex flex-col items-start gap-2">
              {micOn ? (
                <VoiceWave
                  headModel={settings.headModel}
                  colour={settings.headColor}
                  mouth={mouthOn(settings)}
                  mouthRegion={settings.headMouths?.[headKey(settings)]}
                  onRig={setRigKind}
                  onHeadError={setHeadError}
                  onColoured={setHeadColoured}
                  visible={stage >= 0}
                />
              ) : null}
              {showHome ? null : (
                <div className="pointer-events-auto self-stretch">
                  <Timeline
                    log={(activeKey && logsRef.current.get(activeKey)) || []}
                    index={replayIndex}
                    onScrub={onScrub}
                  />
                </div>
              )}
            </div>
          }
        />
      </div>
      {preview && (isPathTarget(preview) || previewWs) && (
        <Panel
          id="preview"
          title={`PREVIEW · ${(isPathTarget(preview)
            ? (preview.path.split(/[\\/]/).pop() ?? preview.path)
            : preview.nodeId
          ).toUpperCase()}`}
          state={{ ...panelState("preview"), z: previewOnTopZ }}
          focused={focusedPanel === "preview"}
          hidden={deckCleared}
          foldTo="left"
          onChange={(next) =>
            setPanel("preview", { ...next, z: panelState("preview").z })
          }
          onFocus={() => focusPanel("preview")}
          onClose={() => setPreview(null)}
        >
          {isPathTarget(preview) ? (
            <Preview
              key={preview.openSeq}
              path={preview.path}
              pinned={preview.pinned}
              revision={previewRev}
              onClose={() => setPreview(null)}
            />
          ) : (
            <Preview
              key={preview.openSeq}
              nodeId={preview.nodeId}
              pinned={preview.pinned}
              revision={previewRev}
              line={preview.line}
              workspace={previewWs!}
              resolveLink={resolveLink}
              onNavigate={(nodeId) =>
                setPreview({
                  workspaceId: preview.workspaceId,
                  nodeId,
                  pinned: preview.pinned,
                  openSeq: preview.openSeq,
                })
              }
              onClose={() => setPreview(null)}
            />
          )}
        </Panel>
      )}

      {(() => {
        const owner = showHome ? orchestrator : active;
        if (!owner) return null;
        // home's terminal collapses to an inbox strip rather than to its title
        // bar — the fleet's state is what you want while the session is parked
        const inboxOnly = showHome && panelState("terminal").collapsed;
        const { tabs, tab } = shownTabs(owner, showHome);
        const ws = workspaces.find((w) => w.id === tab.workspaceId) ?? owner;
        const select = (key: string) => {
          // an action notice (Close anyway) targets the tab it came from
          setTerminalNotice((n) => (n?.action ? null : n));
          setSelectedTabs((m) =>
            new Map(m).set(owner.id, {
              key,
              seen: tabs.some((t) => t.key === key),
            }),
          );
        };
        const notify = (text: string, action?: NoticeAction) =>
          setTerminalNotice({ ownerId: owner.id, text, action });
        const closeTab = (key: string) =>
          closeSessionTab(key, {
            deselect: (closed) =>
              setSelectedTabs((m) => {
                if (m.get(owner.id)?.key !== closed) return m;
                const next = new Map(m);
                next.delete(owner.id);
                return next;
              }),
            dispose: disposeTerminal,
            notify,
          });
        const newTab = () =>
          void openSessionTab(owner.id, terminalSize(tab.key), {
            select,
            notify,
          });
        return (
          <Panel
            id="terminal"
            title={showHome ? "ORCHESTRATOR" : owner.name}
            badge={
              inboxOnly ? undefined : (
                <SessionTabs
                  // per owner, so another owner's tabs never read as new
                  key={owner.id}
                  tabs={tabs}
                  value={tab.key}
                  onSelect={select}
                  onNew={showHome ? undefined : newTab}
                  onClose={closeTab}
                  fit={panelState("terminal").collapsed}
                />
              )
            }
            compactWidth={
              showHome ? Math.round(viewport.width * 0.22) : undefined
            }
            state={panelState("terminal")}
            focused={focusedPanel === "terminal"}
            hidden={deckCleared}
            enterClass={stage >= 3 ? "boot-in" : "boot-hold"}
            onChange={(next) => setPanel("terminal", next)}
            onFocus={() => focusPanel("terminal")}
          >
            <TerminalPanel
              workspace={ws}
              messageBoxSize={settings.messageBoxSize}
              onMessageBoxResize={(messageBoxSize) =>
                updateSettings({ ...settingsRef.current, messageBoxSize })
              }
              header={
                showHome ? undefined : (
                  <PeerSubTabs
                    peers={peersOf(tabs, tab.key)}
                    value={tab.key}
                    onSelect={select}
                    onClose={closeTab}
                  />
                )
              }
              sessionKey={tab.key}
              live={statuses.some((s) =>
                s.sessions.some((x) => x.key === tab.key && x.live),
              )}
              notice={
                terminalNotice?.ownerId === owner.id
                  ? terminalNotice.text
                  : null
              }
              noticeAction={
                terminalNotice?.ownerId === owner.id
                  ? terminalNotice.action
                  : undefined
              }
              onDismissNotice={() => setTerminalNotice(null)}
              inbox={showHome ? { workspaces, statuses } : undefined}
              inboxOnly={inboxOnly}
              visible={stage >= 3}
              ask={shownAsks.get(tab.key)}
              agent={tab.agent}
              sessionStatus={statuses
                .flatMap((s) => s.sessions)
                .find((x) => x.key === tab.key)}
              files={terminalFiles}
              onAskAnswer={(writes) => answerPrompt(tab.key, writes)}
              onAskSkip={() => {
                const open = shownAsks.get(tab.key);
                if (open) skipAsk(open);
              }}
              onOpenDoc={(id, kind, line) => openDoc(ws.id, id, kind, line)}
              onOpenGit={(target) => openGit(tab.key, ws.name, tab.key, target)}
            />
          </Panel>
        );
      })()}

      {/* rendered whether or not it is open: the ⚙ closes this panel from
          outside its title bar, and a panel React has already unmounted has no
          exit left to play. `open` runs it, then Panel drops to null itself. */}
      <Panel
        id="settings"
        title="GRAPH SETTINGS"
        open={showSettings}
        state={{ ...panelState("settings"), z: SETTINGS_Z }}
        focused={focusedPanel === "settings"}
        hidden={deckCleared}
        onChange={(next) => setPanel("settings", next)}
        onFocus={() => focusPanel("settings")}
        onClose={() => setShowSettings(false)}
      >
        <GraphSettingsPanel
          settings={settings}
          activeId={active?.id ?? null}
          search={search}
          onSearchChange={setSearch}
          onSettingsChange={updateSettings}
          onHandControl={setHandControl}
          onVoiceControl={setVoiceControl}
          onResetHighlights={() => resetHighlights(stateRef.current)}
          showSections={active?.kind !== "code"}
          rigKind={rigKind}
          mouthOn={mouthOn(settings)}
          headError={headError}
          headColoured={headColoured}
          onPickMouth={() => {
            setShowMouthPicker(true);
            focusPanel("mouth");
          }}
        />
      </Panel>

      <Panel
        id="git"
        title={`GIT · ${gitView?.name ?? ""}`}
        open={showGit}
        state={panelState("git")}
        focused={focusedPanel === "git"}
        hidden={deckCleared}
        onChange={(next) => setPanel("git", next)}
        onFocus={() => focusPanel("git")}
        onClose={() => setShowGit(false)}
      >
        {gitView && (
          <GitPanel
            key={gitNonce.current}
            projectKey={gitView.projectKey}
            session={gitView.session}
            request={gitView.request}
          />
        )}
      </Panel>

      <Panel
        id="progress"
        title={
          showHome
            ? "PROGRESS"
            : `PROGRESS · ${lastProgressProject.current?.name ?? ""}`
        }
        open={showProgress}
        state={panelState("progress")}
        focused={focusedPanel === "progress"}
        hidden={deckCleared || !progressProject}
        onChange={(next) =>
          setPanel(
            "progress",
            progressContentHeight.current > 0 && !next.collapsed
              ? fitWithin(next, progressContentHeight.current, viewport)
              : next,
          )
        }
        onFocus={() => focusPanel("progress")}
        onClose={() => setShowProgress(false)}
        badge={
          // the title bar starts a drag on press, so the control claims it
          <span
            className="flex min-w-0 items-center gap-2"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {showHome && progressProject && (
              <ProgressProjectPicker
                projects={fleet}
                value={progressProject.id}
                onChange={pickProgress}
              />
            )}
            <Segmented<ProgressView>
              options={[
                { value: "chips", label: "Chips" },
                { value: "flow", label: "Flow" },
              ]}
              value={progressView}
              onChange={(v) => updateSettings({ ...settings, progressView: v })}
            />
          </span>
        }
      >
        {progressMounted && lastProgressProject.current && (
          <ProgressPanel
            tabs={progressTabs(lastProgressProject.current, statuses)}
            view={progressView}
            // +1 covers integer rounding that can come out one short and show a scrollbar
            onContentHeight={(px) => fitProgressRef.current(px + 1)}
            onReview={openReview}
          />
        )}
      </Panel>

      <Panel
        // a new review is a new panel, so an X still counting down on the last
        // one cannot close it
        key={`review:${drawnReview?.id ?? ""}`}
        id="review"
        title={`REVIEW · ${(drawnReview?.label ?? "").toUpperCase()}`}
        badge={
          drawnReview?.badge !== undefined && (
            <span
              className="truncate text-[10px] text-ink-dim"
              title={drawnReview.badge}
            >
              {drawnReview.badge}
            </span>
          )
        }
        open={shownReview !== null}
        state={
          drawnGate
            ? { ...panelState("review"), z: ASK_Z }
            : panelState("review")
        }
        focused={focusedPanel === "review"}
        hidden={deckCleared}
        onChange={(next) =>
          // the lifted layer is drawn, never saved
          setPanel("review", { ...next, z: panelState("review").z })
        }
        onFocus={() => focusPanel("review")}
        onClose={() => {
          // the panel that was closed, not the gate at the head by now
          if (drawnGate)
            setPutOff((prev) => new Set(prev).add(askIdOf(drawnGate)));
          else setShowReview(false);
        }}
      >
        {drawnReview && (
          <ReviewPanel
            sessionKey={drawnReview.key}
            gate={
              drawnGate && {
                prompt: drawnGate,
                onAnswer: (writes) => answerGate(drawnGate, writes),
              }
            }
            waiting={holdsGate(drawnReview.key)}
            onOpenFile={(path) => {
              setDeckCleared(false);
              showPreview(drawnGate ? { path, pinned: true } : { path });
            }}
          />
        )}
      </Panel>

      {/* rendered whether or not it is open, like settings: the ☑ and
          jarvis_todos both open it from outside its title bar */}
      <Panel
        id={todoBox}
        title="TO-DO"
        open={showTodos}
        state={panelState(todoBox)}
        focused={focusedPanel === todoBox}
        hidden={deckCleared}
        onChange={(next) => setPanel(todoBox, next)}
        onFocus={() => focusPanel(todoBox)}
        onClose={() => setShowTodos(false)}
      >
        <TodoPanel
          list={todoList}
          projects={todoProjects}
          colors={todoColors}
          editing={composeShown ? editTarget : null}
          onOp={onTodoOp}
          onNew={() => openCompose({ mode: "add" })}
          onEdit={(todo, project) =>
            openCompose({ mode: "edit", todo, project })
          }
          onView={openView}
          onOpenProject={(name) => {
            const ws = fleet.find((w) => w.name === name);
            if (!ws) return;
            setShowHome(false);
            openWorkspace(ws);
          }}
          onContentHeight={(px) => fitTodosRef.current(px)}
          chart={todoChart}
          mode={todoMode}
          onMode={switchTodoMode}
          proposals={proposals}
          onAnswerProposal={(id, accept) =>
            window.jarvis.answerTodoProposal(id, accept)
          }
        />
      </Panel>

      <Panel
        id="compose"
        title={compose.request.mode === "add" ? "NEW TASK" : "EDIT TASK"}
        open={composeShown}
        state={panelState("compose")}
        focused={focusedPanel === "compose"}
        hidden={deckCleared}
        onChange={(next) => setPanel("compose", next)}
        onFocus={() => focusPanel("compose")}
        onClose={closeCompose}
      >
        <TodoComposer
          key={compose.seq}
          request={compose.request}
          chartTitle={
            // without the line's own title, so a removed one does not come
            // back as its placeholder
            compose.request.mode === "edit"
              ? taskTitle({ ...compose.request.todo, title: null }, todoChart)
              : null
          }
          projects={todoProjects}
          colors={todoColors}
          onOp={onTodoOp}
          onClose={closeCompose}
        />
      </Panel>

      <Panel
        id="view"
        title="TASK"
        open={viewShown}
        state={panelState("view")}
        focused={focusedPanel === "view"}
        hidden={deckCleared}
        onChange={(next) => {
          const { state, viewWidth } = nextViewState(
            next,
            settings.viewWidth ?? VIEW_W,
            viewContentHeight.current,
            viewport,
          );
          if (viewWidth !== undefined)
            setSettings((s) => ({ ...s, viewWidth }));
          setPanel("view", state);
        }}
        onFocus={() => focusPanel("view")}
        onClose={closeView}
      >
        {taskView.todo && (
          <TodoView
            key={taskView.seq}
            todo={taskView.todo}
            title={taskTitle(taskView.todo, todoChart)}
            project={taskView.project}
            colors={todoColors}
            onOp={onTodoOp}
            onContentHeight={onViewContentHeight}
            onEdit={() => {
              const todo = taskView.todo;
              if (!todo) return;
              closeView();
              openCompose({ mode: "edit", todo, project: taskView.project });
            }}
            onClose={closeView}
          />
        )}
      </Panel>

      {(() => {
        const prompt = gate ? undefined : floatingAsk;
        const ws =
          prompt && workspaces.find((w) => w.id === prompt.workspaceId);
        if (!ws || !prompt) return null;
        const askBadge = `${ws.name} · ${askTabName(ws, statuses, prompt.sessionKey)}`;
        return (
          <Panel
            id="ask"
            title="QUESTION"
            badge={
              <span
                className="truncate text-[10px] text-ink-dim"
                title={askBadge}
              >
                {askBadge}
              </span>
            }
            state={{ ...panelState("ask"), z: ASK_Z }}
            focused={focusedPanel === "ask"}
            hidden={deckCleared}
            onChange={(next) =>
              setPanel(
                "ask",
                nextAskState(
                  next,
                  panelState("ask"),
                  askContentHeight.current,
                  viewport,
                ),
              )
            }
            onFocus={() => focusPanel("ask")}
            onClose={() => closeAsk(prompt)}
          >
            <AskPanel
              // a different question starts at its own first page
              key={`${prompt.sessionKey}:${prompt.ts}`}
              prompt={prompt}
              workspaceName={ws.name}
              onAnswer={(writes) => {
                if (prompt.questions.length > 1)
                  begunAskRef.current = askIdOf(prompt);
                return answerPrompt(prompt.sessionKey, writes);
              }}
              onSkip={() => skipAsk(prompt)}
              onOpenDoc={(id, kind, line) =>
                openDoc(prompt.workspaceId, id, kind, line)
              }
              onContentHeight={(px) => fitAskRef.current(px)}
            />
          </Panel>
        );
      })()}

      {showMouthPicker && (
        <Panel
          id="mouth"
          title="PICK THE MOUTH"
          state={panelState("mouth")}
          focused={focusedPanel === "mouth"}
          hidden={deckCleared}
          onChange={(next) => setPanel("mouth", next)}
          onFocus={() => focusPanel("mouth")}
          onClose={() => setShowMouthPicker(false)}
        >
          <MouthPicker
            headModel={settings.headModel}
            initial={settings.headMouths?.[headKey(settings)]}
            onDone={(region) => {
              const key = headKey(settings);
              const next = { ...(settings.headMouths ?? {}) };
              if (region) next[key] = region;
              else delete next[key];
              updateSettings({ ...settings, headMouths: next });
              setShowMouthPicker(false);
            }}
          />
        </Panel>
      )}
      {/* `!showHome`: only the workspace graph registers `cursor`, so on Home
          the dot would otherwise freeze at its last workspace position and
          sit there stationary on a view where hands drive nothing (design §3,
          the same reason Cards suppresses the ✋ pulse). */}
      <HandCursor
        ref={handCursorRef}
        initialX={cursorRef.current?.x ?? 0}
        initialY={cursorRef.current?.y ?? 0}
        visible={cameraOn && hands.armed && !showHome && hasCursor}
      />
    </div>
  );
}
