import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  Notification,
  screen,
  session,
  shell,
} from "electron";
import { installIsolationHeaders } from "./isolation-headers";
import os from "node:os";
import path from "node:path";
import { existsSync, promises as fs } from "node:fs";
import started from "electron-squirrel-startup";
import {
  startListener,
  runMappers,
  DEFAULT_PORT,
  type MapperSinks,
} from "./http-listener";
import { watchVault } from "./watcher";
import { reconcileWorkspaces } from "./workspace-reconcile";
import { loadSettings, saveSettings } from "./settings";
import {
  loadWorkspaces,
  normalizeId,
  nameFromRegistry,
  readProjects,
  saveProjects,
} from "./workspaces";
import { resolveSourceId, sourceById } from "./graph-sources/registry";
import { isDirectory } from "./is-directory";
import { runAnalyze } from "./graph-sources/gitnexus-source";
import { cachedGraph } from "./graph-cache";
import { createGraphRefresh } from "./graph-refresh";
import { serial } from "./serial";
import {
  deleteSnapshot,
  loadFingerprinted,
  readSnapshots,
  saveSnapshot,
} from "./card-snapshots";
import { sessionTailPath } from "./hook-install";
import {
  canProposeTodo,
  PEER_CONFIG_NAME,
  usesPeerServer,
  writePeerConfig,
} from "./peer-config";
import { loginShellPath, windowsPath } from "./shell-path";
import { createOrchestrator, submitPrompt } from "./orchestrate";
import { createPeerHost } from "./peer-host";
import { loadReview } from "./review-load";
import { createReviewStore } from "./review-store";
import { createTaskDetails } from "./task-details";
import { DETAILS_LABEL, isDetailsTab } from "./details-tab";
import { confirmSubmit } from "./submit-confirm";
import { installPipelineRules, pipelineRulesTarget } from "./pipeline-rules";
import { createTrustAnswers } from "./trust-answers";
import { readFinishes, writeFinishes } from "./finish-store";
import { createCommandWait } from "./command-wait";
import { createSubmitWait } from "./submit-wait";
import { createPendingInput } from "./pending-input";
import { createSettle } from "./settle";
import { waitQuiet } from "./wait-quiet";
import { deliverBriefing } from "./brief-delivery";
import { isTrusted } from "./folder-trust";
import { createPtyManager, type SpawnFn } from "./pty-manager";
import { findCodexRollout, parseCodexLine } from "./agents/codex-transcript";
import {
  createTranscriptFeed,
  newestTranscript,
  readFileFrom,
} from "./transcript-feed";
import { gitHead, toStatusLineView, userStatusLine } from "./status-line";
import { feedStatusEvent } from "./feed-follow";
import { followAntigravity } from "./agents/antigravity-follow";
import { listSlashCommands } from "./slash-commands";
import { createSubagentWatch } from "./subagent-watch";
import { listTranscripts } from "./transcript-list";
import { savePastedImage } from "./pasted-images";
import { gitLog, gitShow, gitWorkingDiff } from "./git-history";
import {
  BRIEF_AFTER_HOUR,
  finishNudge,
  isFinishNudge,
  LAUNCH_SETTLE_DEADLINE_MS,
  MAIN_AGENT_ENV,
  MAIN_AGENT_MODEL,
  SETTLE_DEADLINE_MS,
  SETTLE_MS,
  typeNudge,
  dailyBriefNudge,
  ensureMainAgent,
  mainAgentWorkspace,
  withMainAgent,
} from "./main-agent";
import { createStatusStore, STALE_MS } from "./workspace-status";
import { inboxRowsToSave } from "./inbox-rows";
import { tabAlert } from "./tab-alert";
import { createAlertNotifier } from "./alert-notifier";
import { ensureScratch, scratchWorkspace } from "./scratch";
import { createSessionRegistry } from "./sessions";
import { createActivityClock } from "./activity-clock";
import { createIdleClose, idleCloseKeys, openPeersOf } from "./idle-close";
import { createMergedClose } from "./merged-close";
import {
  forgetClosed,
  readClosed,
  recordClosed,
  isResumable,
  writeClosed,
  type ClosedSession,
} from "./closed-sessions";
import {
  createWorktree,
  deleteMergedPeerBranch,
  existingWorktreeFolders,
  freePeerBranch,
  headCommit,
  isGitRepo,
  dropFailedLaunchWorktree,
  mergedWorktree,
  removeWorktreeIfDone,
  worktreeCheck,
  worktreeMerged,
  worktreePath,
} from "./worktrees";
import { sweepWorktrees } from "./worktree-sweep";
import { claimSession } from "./claim-session";
import {
  MAIN_LABEL,
  parseSessionKey,
  sessionKey,
  shownName,
} from "../shared/session-key";
import { readAiTitle, topicWord } from "./transcript-title";
import { readsTopic } from "./topic-read";
import { routeTurnEnd } from "./turn-end-route";
import { followsSubagents } from "./subagent-follow";
import { createTts } from "./tts";
import { MsEdgeTTS } from "msedge-tts";
import { createEdgeTts } from "./edge-tts";
import { appendCapped } from "./capped-log";
import { importHead, listHeads, readHead } from "./head-models";
import {
  isSafeModel,
  readPeerModels,
  writePeerModel,
  type PeerCompany,
} from "./peer-models-store";
import {
  antigravityModels,
  peerModelEntry,
  reviewModelFor,
  claudeModels,
  codexModels,
  runAntigravityModels,
} from "./peer-model-lists";
import { createModelListCache } from "./model-list-cache";
import {
  readPeerModelLists,
  writePeerModelLists,
} from "./peer-model-lists-store";
import {
  hasTranscript,
  latestNotes,
  pullNotes,
  readBriefing,
  todayLocal,
  yesterdayLocal,
  transcriptDir,
  writeBriefing,
} from "./briefing";
import { dailyMcpUpdate } from "./mcp-update-day";
import {
  listDirectory,
  mcpCommands,
  readTextOrNull,
  resolveTargets,
  targetPaths,
} from "./mcp-targets";
import {
  runningCommandLines,
  runProgram,
  updateMcpServers,
} from "./mcp-update";
import {
  HEARTBEAT_MS,
  closedRecently,
  hasSessionTranscript,
  isFailedResume,
  readSavedSessions,
  savedSessionOf,
  sessionsToResume,
  writeSavedSessions,
  type SavedSession,
} from "./session-restore";
import { watch, type FSWatcher } from "chokidar";
import { appendAutoApprovals } from "./auto-approvals";
import { createHookReply } from "./hook-reply";
import { staleWorking } from "./stale-tasks";
import { createTodoStore, fileTodoIO, parseTodos } from "./todos";
import { createTitledTodoOps } from "./titled-todo-ops";
import { suggestTitle } from "./todo-title";
import { createProposalStore, proposalsPath } from "./todo-proposals";
import { chartPath, createChartStore } from "./todo-chart";
import { parseChartInput } from "./chart-input";
import { parseProposalChart } from "./proposal-chart";
import { projectOpenTodos } from "./project-todos";
import { startOrder } from "./start-order";
import { countedTabs } from "./tab-limit";
import { lineChanges } from "./git-diff";
import { readTextFile } from "./read-file";
import {
  haikuRunner,
  summarizeQuestion,
  textQuestionPrompt,
} from "./question-summary";
import { askPromptWithSummary } from "./ask-summary";
import { createAskHold, dropsHeldAsk } from "./ask-hold";
import { withAskDocs } from "./ask-docs";
import { createOpenAsks } from "./open-asks";
import { readOpenAsks, writeOpenAsks } from "./open-asks-file";
import { createAskReply } from "./ask-reply";
import { restoreAsk } from "./restore-ask";
import { createEndRestoredAsk } from "./end-restored-ask";
import { createNudgeGate } from "./nudge-gate";
import { resumeMenuLikely } from "./resume-menu";
import { transcriptStart } from "./transcript-start";
import { agentById } from "./agents";
import { claudeAdapter, isClaudeModel } from "./agents/claude";
import { createReadyGate } from "./agents/ready-gate";
import { createAntigravityTerminal } from "./agents/antigravity-terminal";
import {
  antigravityLogPath,
  emptyAntigravityLog,
} from "./agents/antigravity-log";
import {
  createUsageLimitWatch,
  inTurn,
  LIMIT_POLL_MS,
} from "./usage-limit-watch";
import { finishMessage } from "./finish-message";
import { HOOKS_DIR_NAME } from "./agents/antigravity-hooks";
import { briefThenNudge } from "./brief-then-nudge";
import { createPipelineStore } from "./pipeline-store";
import { AGENT_LABELS } from "../shared/agent-labels";
import type {
  AgentId,
  CardLayout,
  LineChanges,
  Settings,
  SessionStatus,
  StatusEvent,
  TurnEnd,
  StatusLineView,
  TodoOp,
  TodoOpResult,
  ProposalChart,
  TodoProposal,
  VaultGraph,
  Workspace,
} from "../shared/types";

if (started) app.quit();

// Windows shows no notification without an app id, and a Squirrel install gets
// its own from Electron.
if (process.platform === "win32" && !app.isPackaged)
  app.setAppUserModelId(process.execPath);

// Chromium blocks a page-initiated play() without user activation, and a
// spoken status arrives from a hook event — no gesture anywhere. Without this
// the cloud voice decodes fine and then silently loses to speechSynthesis.
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// The ElevenLabs key lives in .env at the project root, main-side only, so it
// never crosses the preload bridge. loadEnvFile throws when the file is absent;
// a missing key just means the local voice.
try {
  process.loadEnvFile(path.join(app.getAppPath(), ".env"));
} catch {
  /* no .env */
}
// Every terminal, hook and gitnexus call resolves its binary through PATH.
// Windows reads the stored PATH because the inherited one holds whatever the
// parent app passed down; a packaged macOS app inherits launchd's bare PATH.
const fullPath =
  process.platform === "win32"
    ? windowsPath()
    : app.isPackaged
      ? loginShellPath()
      : null;
if (fullPath) process.env.PATH = fullPath;

const ttsKey = () => process.env.ELEVENLABS_API_KEY ?? "";

async function resolveRootPath(): Promise<string> {
  if (process.env.VAULT_PATH) return process.env.VAULT_PATH;

  const store = path.join(app.getPath("userData"), "jarvis-vault");
  const saved = await fs.readFile(store, "utf8").catch(() => null);
  // reuse the saved vault only if the folder is still there
  if (saved && (await isDirectory(saved))) return saved;

  const picked = dialog.showOpenDialogSync({
    title: "Pick a folder of Markdown notes (an empty folder works)",
    properties: ["openDirectory"],
  });
  if (!picked?.length) {
    app.quit();
    process.exit(0);
  }
  await fs.writeFile(store, picked[0], "utf8");
  return picked[0];
}

app.whenReady().then(async () => {
  const rootPath = await resolveRootPath(); // unchanged (vault picker)
  const projectsPath = path.join(
    app.getPath("userData"),
    "jarvis-projects.json",
  );
  const extraPaths = await readProjects(projectsPath);
  const loaded = await loadWorkspaces(rootPath, extraPaths);
  const vault = loaded[0];

  // The orchestrator is its own workspace in userData, not the JARVIS repo.
  // isSelf living here is what moves .mcp.json, the home terminal pin and the
  // spoken voice off the repo — and what makes the repo an ordinary delegate
  // jarvis_send can target.
  //
  // Its folder is under userData and the hooks it is built from ship as
  // extraResource, so it exists in a packaged build too.
  const mainAgent = mainAgentWorkspace(
    path.join(app.getPath("userData"), "main-agent"),
  );
  // Scratch sits beside it: the place for jobs that belong to no project.
  const scratch = scratchWorkspace(
    path.join(app.getPath("userData"), "scratch"),
  );
  await ensureScratch(scratch.rootPath).catch((err) =>
    console.error("[jarvis] scratch folder failed:", err),
  );
  const workspaces = withMainAgent(loaded, mainAgent, scratch);

  // The agent writes TODO.md with its own tools; the panel writes it only
  // through this store.
  const todosPath = path.join(mainAgent.rootPath, "TODO.md");
  const todoIO = fileTodoIO(todosPath);
  const todoStore = createTodoStore(todoIO, () => todayLocal());
  const proposalStore = createProposalStore(
    proposalsPath(app.getPath("userData")),
    Date.now,
  );
  const chartStore = createChartStore(chartPath(app.getPath("userData")));

  // graphs load lazily per workspace and stay cached until rescan
  const graphs = new Map<string, Promise<VaultGraph>>();
  const fingerprintOf = (ws: Workspace): Promise<string | null> =>
    sourceById(ws.sourceId)?.fingerprint?.(ws) ?? Promise.resolve(null);
  // every load carries the fingerprint of the index it read, so a card's save
  // names the graph it drew rather than whatever is on disk when it arrives
  const loadGraph = (ws: Workspace): Promise<VaultGraph> =>
    loadFingerprinted(
      () =>
        sourceById(ws.sourceId)?.load(ws) ??
        Promise.resolve({ nodes: [], edges: [] }),
      () => fingerprintOf(ws),
    );
  const graphFor = (id: string): Promise<VaultGraph> => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws) return Promise.resolve({ nodes: [], edges: [] });
    return cachedGraph(graphs, id, () => loadGraph(ws));
  };

  // symbol graphs are a second, independent per-workspace cache — the file
  // graph the rail/cards/preview use is never evicted by opening the symbol view
  const symbolGraphs = new Map<string, Promise<VaultGraph>>();
  const symbolGraphFor = (id: string): Promise<VaultGraph> => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws) return Promise.resolve({ nodes: [], edges: [] });
    // sources own their error handling; a source with no symbol level
    // serves an empty graph rather than main knowing what a gitnexus is
    return cachedGraph(
      symbolGraphs,
      id,
      () =>
        sourceById(ws.sourceId)?.loadSymbols?.(ws) ??
        Promise.resolve({ nodes: [], edges: [] }),
    );
  };

  const snapshotDir = path.join(app.getPath("userData"), "card-snapshots");
  const dropSnapshot = (id: string) =>
    deleteSnapshot(snapshotDir, id).catch((err) =>
      console.error("snapshot delete failed:", err),
    );
  ipcMain.handle("get-card-snapshots", () =>
    readSnapshots(snapshotDir, workspaces, fingerprintOf),
  );
  ipcMain.handle(
    "save-card-snapshot",
    async (
      _e,
      id: string,
      body: { look: string; layout: CardLayout; fingerprint?: string },
    ): Promise<boolean> => {
      const ws = workspaces.find((w) => w.id === id);
      try {
        return await saveSnapshot(snapshotDir, ws, body);
      } catch (err) {
        console.error("snapshot save failed:", err);
        return false;
      }
    },
  );

  ipcMain.handle("get-workspaces", () => workspaces);
  ipcMain.handle("get-graph", (_e, id: string) => graphFor(id));
  ipcMain.handle("get-symbol-graph", (_e, id: string) => symbolGraphFor(id));
  // returns the command that rebuilds this source, or null when it is fresh —
  // a source with no reindexCommand never offers the button
  ipcMain.handle(
    "stale-reindex-command",
    async (_e, id: string): Promise<string | null> => {
      const ws = workspaces.find((w) => w.id === id);
      if (!ws) return null;
      const src = sourceById(ws.sourceId);
      if (!src?.stale || !src.reindexCommand) return null;
      return (await src.stale(ws.rootPath)) ? src.reindexCommand : null;
    },
  );
  ipcMain.handle("rescan", async (_e, id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws) return { nodes: [], edges: [] };
    // re-probe: a source can appear after boot (`/graphify .` or `gitnexus
    // analyze` run in the workspace's own terminal), and refresh is how you say so
    const oldSourceId = ws.sourceId;
    ws.sourceId = await resolveSourceId(ws);
    void dropSnapshot(id);
    const g = await loadGraph(ws);
    // a failed rescan is returned but not cached, so the next ask reads again
    if (g.failed) graphs.delete(id);
    else graphs.set(id, Promise.resolve(g));
    symbolGraphs.delete(id);
    // the renderer holds a copy of the list, and the registry reload compares
    // against this one, so it reports no difference for a source set here
    if (ws.sourceId !== oldSourceId) send("workspaces-changed", undefined);
    return g;
  });

  ipcMain.handle("add-project", async () => {
    const picked = dialog.showOpenDialogSync({
      title: "Add a project folder",
      properties: ["openDirectory"],
    });
    if (!picked?.length) return workspaces; // cancelled
    const rootPathPicked = picked[0];
    const id = normalizeId(rootPathPicked);
    if (workspaces.some((w) => w.id === id)) return workspaces; // already here

    const ws: Workspace = {
      id,
      name: path.basename(rootPathPicked),
      rootPath: rootPathPicked,
      kind: "code",
      sourceId: "unknown",
    };
    ws.sourceId = await resolveSourceId(ws);

    // pushed, never reassigned: startListener holds this array through a
    // () => workspaces getter and the IPC handlers reach it via .find
    workspaces.push(ws);
    extraPaths.push(rootPathPicked);
    await saveProjects(projectsPath, extraPaths).catch(console.error);
    return workspaces;
  });

  ipcMain.handle("index-project", async (_e, id: string) => {
    const ws = workspaces.find((w) => w.id === id);
    if (!ws) return { ok: false, error: "unknown workspace" };
    try {
      await runAnalyze(ws.rootPath);
    } catch (err) {
      // the renderer only has room for this in a tooltip — keep the full text
      // where it can be read
      console.error(`gitnexus analyze failed in ${ws.rootPath}:`, err);
      return { ok: false, error: (err as Error).message };
    }
    // gitnexus picks the registered name itself; the basename guessed at add
    // time would keep failing every loadCodeGraph until it is corrected
    const registry = await fs
      .readFile(path.join(os.homedir(), ".gitnexus", "registry.json"), "utf8")
      .catch(() => null);
    const name = nameFromRegistry(registry, ws.rootPath);
    if (name) ws.name = name;
    ws.sourceId = await resolveSourceId(ws);
    void dropSnapshot(ws.id);
    graphs.delete(ws.id); // next get-graph/rescan re-reads the fresh index
    symbolGraphs.delete(ws.id);
    return { ok: true };
  });

  const settingsPath = path.join(
    app.getPath("userData"),
    "jarvis-settings.json",
  );
  let settings = await loadSettings(settingsPath);
  // session-only: a restart never answers a question on its own
  let autoAnswerOn = false;
  ipcMain.handle("get-auto-answer", () => autoAnswerOn);
  ipcMain.handle("set-auto-answer", (_e, value: unknown) => {
    autoAnswerOn = value === true;
    send("auto-answer", autoAnswerOn);
    return autoAnswerOn;
  });
  ipcMain.handle("get-settings", () => settings);
  ipcMain.handle("set-settings", async (_e, s: Settings) => {
    settings = s;
    await saveSettings(settingsPath, settings);
  });

  // Head models: the renderer names one and gets bytes back, so no renderer
  // path ever reaches the disk.
  const userData = app.getPath("userData");
  ipcMain.handle("list-head-models", () => listHeads(userData));
  ipcMain.handle("read-head-model", (_e, name: string) =>
    readHead(userData, String(name ?? "")),
  );
  ipcMain.handle("pick-head-model", async () => {
    const picked = dialog.showOpenDialogSync({
      title: "Choose a head model",
      filters: [{ name: "glTF binary", extensions: ["glb"] }],
      properties: ["openFile"],
    });
    if (!picked?.length) return {}; // cancelled
    try {
      return { name: await importHead(userData, picked[0]) };
    } catch (err) {
      // The reason travels: swallowing it here made a refused upload look
      // exactly like a cancelled one, so the head simply never appeared.
      console.error("head model import failed:", err);
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

  // The daily briefing's notes folder. The app knows nothing about vaults or
  // a memory/raw layout: it reads the newest *.md in whatever folder this
  // names, and null is the off switch.
  ipcMain.handle(
    "get-notes-dir",
    async () => (await readBriefing(userData)).notesDir,
  );
  ipcMain.handle("pick-notes-dir", async () => {
    const picked = dialog.showOpenDialogSync({
      title: "Choose the daily-notes folder",
      properties: ["openDirectory"],
    });
    const current = await readBriefing(userData);
    if (!picked?.length) return current.notesDir; // cancelled
    await writeBriefing(userData, { ...current, notesDir: picked[0] });
    return picked[0];
  });
  ipcMain.handle("clear-notes-dir", async () => {
    const current = await readBriefing(userData);
    await writeBriefing(userData, { ...current, notesDir: null });
    return null;
  });

  const loadPeerModelList = (company: PeerCompany) =>
    company === "claude"
      ? Promise.resolve(claudeModels())
      : company === "codex"
        ? codexModels(os.homedir())
        : antigravityModels(runAntigravityModels);
  const peerModelList = createModelListCache(loadPeerModelList, {
    read: () => readPeerModelLists(userData),
    write: (lists) => writePeerModelLists(userData, lists),
  });
  const peerCompanies: PeerCompany[] = ["claude", "antigravity", "codex"];
  ipcMain.handle("get-peer-models", async () => {
    const choices = await readPeerModels(userData);
    const entries = await Promise.all(
      peerCompanies.map(async (company) => {
        const list = await peerModelList.saved(company);
        return [
          company,
          peerModelEntry(company, choices[company], list),
        ] as const;
      }),
    );
    return Object.fromEntries(entries);
  });
  ipcMain.handle("refresh-peer-model", async (_e, company: PeerCompany) => {
    if (!peerCompanies.includes(company)) return { error: "unknown company" };
    const list = await peerModelList.refresh(company);
    // Read after the fetch, so a model chosen while it runs is the one judged.
    const choices = await readPeerModels(userData);
    return peerModelEntry(company, choices[company], list);
  });
  ipcMain.handle(
    "set-peer-model",
    async (_e, company: PeerCompany, model: string) => {
      if (!peerCompanies.includes(company)) return { error: "unknown company" };
      if (typeof model !== "string") return { error: "unsafe model name" };
      if (!isSafeModel(model)) {
        const list = await peerModelList.get(company);
        if (!list.some((m) => m.id === model))
          return { error: "unsafe model name" };
      }
      await writePeerModel(userData, company, model);
      return {};
    },
  );
  // Fetched at start, so settings opens on a current list.
  for (const company of peerCompanies) void peerModelList.refresh(company);

  const tts = createTts({ fetch: globalThis.fetch });
  // Edge's TTS endpoint is undocumented and not for a copy given to others, so
  // leave it off in a packaged build.
  const edge = app.isPackaged
    ? null
    : createEdgeTts({
        Client: MsEdgeTTS,
        log: (line) =>
          void appendCapped(
            path.join(app.getPath("userData"), "edge-tts.log"),
            line,
          ),
      });
  ipcMain.handle("tts-speak", async (_e, text: string) => {
    const cfg = {
      apiKey: ttsKey(),
      voiceId: settings.ttsVoiceId ?? "",
      modelId: settings.ttsModelId ?? "eleven_multilingual_v2",
    };
    const line = String(text ?? "");
    const eleven = await tts.speak(cfg, line);
    const bytes = eleven ?? (edge ? await edge.speak(line) : null);
    // the renderer answers null by speaking through speechSynthesis, which
    // sounds nothing like the chosen voice. Say which half was missing and
    // which tier answered instead, or the fallback looks like the setting
    // being ignored.
    if (!eleven) {
      const tier = bytes
        ? "edge"
        : edge
          ? "edge failed, OS voice"
          : "edge off in a package, OS voice";
      console.warn(
        `[tts] elevenlabs no audio — key:${cfg.apiKey ? "set" : "MISSING"} voice:${cfg.voiceId || "MISSING"} model:${cfg.modelId} → ${tier}`,
      );
    }
    return bytes;
  });
  ipcMain.handle("tts-voices", () => tts.voices(ttsKey()));
  ipcMain.handle("tts-models", () => tts.models(ttsKey()));

  installIsolationHeaders(session.defaultSession);
  Menu.setApplicationMenu(null); // kills File/Edit/View… and their accelerators
  // Sized off the display, not a fixed 1400x900: the panel defaults are all
  // percentages of the window, so the window itself has to scale with the
  // screen or the whole HUD is laid out for a monitor the user may not have.
  // workAreaSize excludes the taskbar, so nothing opens underneath it.
  const { workAreaSize } = screen.getPrimaryDisplay();
  const win = new BrowserWindow({
    width: Math.round(workAreaSize.width * 0.8),
    height: Math.round(workAreaSize.height * 0.85),
    backgroundColor: "#02060b",
    // A packaged build carries the icon in its executable; `npm start` runs
    // the stock Electron binary, which only shows ours when handed it here.
    ...(app.isPackaged
      ? {}
      : { icon: path.join(app.getAppPath(), "assets", "icon.png") }),
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  if (!app.isPackaged && process.platform === "darwin")
    app.dock?.setIcon(path.join(app.getAppPath(), "assets", "icon.png"));

  // preview links: window.open(http…) from the renderer lands here
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // raw note HTML must never navigate the app window itself
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    // menu removal also removes Ctrl+Shift+I — keep F12 in dev
    win.webContents.on("before-input-event", (_e, input) => {
      if (input.type === "keyDown" && input.key === "F12")
        win.webContents.toggleDevTools();
    });
  }

  // a node's file inside its workspace, or null for anything that escapes it
  const noteFile = (workspaceId: string, nodeId: string) => {
    const ws = workspaces.find((w) => w.id === workspaceId);
    if (!ws) return null;
    const file = ws.kind === "vault" ? `${nodeId}.md` : nodeId;
    const abs = path.resolve(ws.rootPath, file);
    const rel = path.relative(ws.rootPath, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) return null; // stay inside
    return { root: ws.rootPath, abs, rel };
  };

  ipcMain.handle(
    "read-note",
    async (_e, workspaceId: string, nodeId: string) => {
      const file = noteFile(workspaceId, nodeId);
      return file ? fs.readFile(file.abs, "utf8").catch(() => null) : null;
    },
  );

  ipcMain.handle("read-file", (_e, file: string) =>
    readTextFile(String(file)).then((r) => (r.ok ? r.text : null)),
  );

  ipcMain.handle(
    "line-changes",
    (_e, workspaceId: string, nodeId: string): Promise<LineChanges> => {
      const file = noteFile(workspaceId, nodeId);
      return file
        ? lineChanges(file.root, file.rel)
        : Promise.resolve({ added: [], modified: [], removedAfter: [] });
    },
  );

  const send = (channel: string, payload: unknown, ...rest: unknown[]) => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send(channel, payload, ...rest);
  };

  const alerts = createAlertNotifier({
    window: win,
    isSupported: () => Notification.isSupported(),
    create: (text) => {
      const notification = new Notification(text);
      return {
        onClick: (cb) => notification.on("click", () => cb()),
        onFailed: (cb) => notification.on("failed", (_e, reason) => cb(reason)),
        show: () => notification.show(),
        close: () => notification.close(),
      };
    },
    openTab: (id, key) => send("open-tab", id, key),
    logFailure: (reason) => console.error("desktop alert failed:", reason),
  });

  // the questions open now, on disk so a restart can bring them back. The main
  // agent's nudge waits on a restored one, so every change is a chance to go.
  const openAsks = createOpenAsks(readOpenAsks(userData), (all) => {
    writeOpenAsks(userData, all);
    nudgeGate.statusChanged();
  });
  const restoredAsk = (key: string) =>
    openAsks.isRestored(key) ? openAsks.get(key) : undefined;

  // every live "ask" send goes through the hold, so a summary can finish
  // before the panel opens and a stale hold never sends
  const askHold = createAskHold(
    (p) => {
      send("ask", p);
      openAsks.refined(p);
    },
    (p) => orchestrator.publishQuestion(p),
    (key) => (sessions.get(key)?.agent ?? "claude") !== "claude",
  );

  // the daily MCP update's line, kept for a renderer that loads after it was sent
  let mcpNote: string | null = null;
  ipcMain.handle("get-mcp-update", () => mcpNote);
  const showMcpNote = (note: string | null) => {
    mcpNote = note;
    send("mcp-update", note);
  };

  ipcMain.handle("get-todos", () => todoStore.list());
  // push now rather than wait for the watcher, so the panel never shows the
  // old row for a frame after its own click
  // not awaited: the write already happened, so a failed re-read must not
  // report the op as unsaved
  // queued, so it never reads a file another op has only half written
  const publishTodos = () =>
    todoStore
      .read((list) => list)
      .then((list) => send("todos", list))
      .catch(console.error);
  const titledOps = createTitledTodoOps({
    store: todoStore,
    suggest: (text) =>
      suggestTitle(
        text,
        haikuRunner(path.join(app.getPath("userData"), "question-summary")),
      ),
    onTitled: publishTodos,
  });
  ipcMain.handle("todo-op", async (_e, op: TodoOp) => {
    const result = await titledOps.apply(op);
    if (result.ok) publishTodos();
    return result;
  });

  ipcMain.handle("get-todo-proposals", () => proposalStore.list());
  ipcMain.handle(
    "todo-proposal-answer",
    async (_e, id: unknown, accept: unknown): Promise<TodoOpResult> => {
      if (typeof id !== "string" || typeof accept !== "boolean")
        return { ok: false, error: "malformed answer" };
      let accepted: { proposal: TodoProposal; project: string } | undefined;
      const result = accept
        ? await proposalStore.accept(id, async (p) => {
            const project =
              workspaces.find((w) => w.id === p.workspaceId)?.name ??
              p.workspace;
            accepted = { proposal: p, project };
            const added = await todoStore.apply({
              kind: "add",
              text: p.text,
              title: p.title ?? null,
              project,
              unique: true,
            });
            return !added.ok && added.error === "duplicate"
              ? { ok: false, error: "already on the to-do list" }
              : added;
          })
        : proposalStore.reject(id);
      if (accept && result.ok) publishTodos();
      send("todo-proposals", proposalStore.list(), []);
      if (result.ok && accepted?.proposal.chart) {
        await chartAcceptedTask(
          accepted.project,
          accepted.proposal.text,
          accepted.proposal.chart,
        );
      }
      return result;
    },
  );

  // the chart only decorates the to-do list, so an unreadable file is logged
  // and never fails the caller
  const publishChart = (): void => {
    try {
      send("todo-chart", chartStore.all());
    } catch (err) {
      console.error("reading the task chart failed:", err);
    }
  };
  // the task is already saved, so a chart failure never fails the answer
  const chartAcceptedTask = async (
    project: string,
    text: string,
    info: ProposalChart,
  ): Promise<void> => {
    try {
      const saved = await todoStore.read((list) =>
        chartStore.addTask(project, text, info, list.todos),
      );
      if (saved.ok) publishChart();
      else console.error("adding to the task chart failed:", saved.error);
    } catch (err) {
      console.error("adding to the task chart failed:", err);
    }
  };
  ipcMain.handle("get-todo-chart", () => {
    try {
      return chartStore.all();
    } catch (err) {
      console.error("reading the task chart failed:", err);
      return {};
    }
  });

  const inboxPath = path.join(app.getPath("userData"), "jarvis-inbox.json");
  const status = createStatusStore(() => workspaces.map((w) => w.id));
  status.restore(
    await fs
      .readFile(inboxPath, "utf8")
      .then((t) => JSON.parse(t) as unknown)
      .catch(() => null), // missing or corrupt → the inbox just starts empty
  );

  // the renderer only ever receives pushes, so a restored inbox needs one
  win.webContents.on("did-finish-load", () =>
    send("status", status.snapshot()),
  );
  // did-finish-load can come before React subscribes, and an "ask" sent in
  // between is lost
  const rendererListens = new Promise<void>((resolve) =>
    ipcMain.once("ask-ready", () => resolve()),
  );

  // orchestrator writes bypass this: only the user's own keystrokes are noted
  const pendingInput = createPendingInput();
  // sessions whose session screen input holds text; only the renderer sees it
  const drafted = new Set<string>();
  let voiceOn = false;
  const statusRowOf = (key: string) =>
    status
      .snapshot()
      .flatMap((w) => w.sessions)
      .find((s) => s.key === key);
  const statusKindOf = (key: string) => statusRowOf(key)?.kind;
  const promptOpen = (key: string): boolean => {
    const kind = statusKindOf(key);
    return kind === "asking" || kind === "blocked";
  };
  // an Enter typed now could answer a prompt, or start a turn that ends a
  // restored question before the user has seen it
  const mainWaits = (): boolean =>
    promptOpen(mainAgent.id) ||
    openAsks.isRestored(mainAgent.id) ||
    orchestrator.resumeMenuOpen(mainAgent.id);
  const canPressEnter = (key: string): boolean => {
    const kind = statusKindOf(key);
    return (
      ptyManager.has(key) &&
      !pendingInput.has(key) &&
      kind !== "asking" &&
      kind !== "blocked" &&
      kind !== "working"
    );
  };
  // Codex's hooks ride on its command line and it reports nothing before its
  // first prompt, so its first submit can be waited on before any hook is heard
  const submitWaitFor = (key: string): Promise<boolean> | null => {
    const agent = agentById(sessions.get(key)?.agent).id;
    if (agent === "antigravity") return null;
    return hooksHeardFrom.has(key) || agent === "codex"
      ? submitWait.expect(key)
      : null;
  };
  // typeNudge clears the composer first, so text the user is typing to the
  // main agent holds the nudge too
  const nudgeGate = createNudgeGate(
    () => mainWaits() || pendingInput.has(mainAgent.id),
    (text) => typeNudge((data) => ptyManager.write(mainAgent.id, data), text),
  );
  // closed project sessions the main agent may choose to resume
  let closedSessions: ClosedSession[] = readClosed(userData);
  const setClosed = (next: ClosedSession[]) => {
    closedSessions = next;
    writeClosed(userData, next);
  };
  const commandWait = createCommandWait();
  const submitWait = createSubmitWait();
  // a new Claude tab's first hook, waited on before its first prompt
  const startWait = createSubmitWait();
  const menuLikelyIn = async (
    cwd: string,
    sessionId: string,
  ): Promise<boolean> => {
    const file = path.join(
      transcriptDir(os.homedir(), cwd),
      `${sessionId}.jsonl`,
    );
    // an unreadable transcript is resumed with no guess, as before
    const text = await fs.readFile(file, "utf8").catch(() => "");
    return resumeMenuLikely(text, Date.now());
  };
  const orchestrator = createOrchestrator({
    maxTabs: async () => (await loadSettings(settingsPath)).maxTabs,
    worktreeMerged: (root, cwd) => worktreeMerged(root, cwd),
    initialQueue: readFinishes(userData),
    saveQueue: (list) => writeFinishes(userData, list),
    getWorkspaces: () => workspaces,
    snapshot: () => status.snapshot(),
    sessionsOf: (id) => sessions.forWorkspace(id),
    // a transcript Claude Code has deleted cannot be resumed, so it is not offered
    closedOf: (id) =>
      closedSessions.filter(
        (c) =>
          c.workspaceId === id &&
          existsSync(
            path.join(
              transcriptDir(os.homedir(), c.cwd),
              `${c.sessionId}.jsonl`,
            ),
          ),
      ),
    hasPty: (key) => ptyManager.has(key),
    hasPendingInput: (key) => pendingInput.has(key),
    hasDraft: (key) => drafted.has(key),
    write: (key, data) => writePrompt(key, data),
    // the terminal's own defaults — Opus, Claude with permissions on;
    // Antigravity with its bypass unless read-only, and Codex with its bypass
    // unless read-only or limited by the Codex sandbox setting — at placeholder
    // geometry the panel resizes when it attaches, as with the main agent.
    // The orchestrator waits for the new TUI to go quiet itself. A peer's
    // tab brings its own branch, model and permission mode.
    launch: (ws, label, resumeId, agent, tab, model, unique) =>
      launchSession(ws, {
        label,
        unique,
        cols: 80,
        rows: 24,
        dangerous: tab?.dangerous ?? false,
        model: tab ? tab.model : (model ?? "opus"),
        resumeId,
        agent,
        ...(tab
          ? {
              readOnly: tab.readOnly,
              peerOf: tab.peerOf,
              branch: tab.branch,
              startPoint: tab.startPoint,
            }
          : {}),
      }),
    close: (key, against) => closeSession(key, true, against),
    isTrusted: (folder) => isTrusted(folder),
    agentTrusted: async (agent, cwd, launch) =>
      (await agentById(agent).trusted?.(cwd, launch)) ?? null,
    trustRoot: async (agent, root) =>
      (await agentById(agent).trustRoot?.(root)) ?? null,
    readyState: (key) => readyGate.state(key),
    waitQuiet: (key) => settle.wait(key, LAUNCH_SETTLE_DEADLINE_MS),
    waitCommand: (key, word) => commandWait.expect(key, word),
    waitSubmit: (key) => submitWaitFor(key),
    waitStarted: (key) => startWait.expect(key),
    // Only a key whose hooks are heard has its feed followed, so only it can clear.
    noteDelivered: (key) => {
      if (hooksHeardFrom.has(key)) commandWait.delivered(key);
    },
    ask: (p) => askHold.pass(p),
    resumeMenuLikely: async (key, resumeId) => {
      const cwd = sessions.get(key)?.cwd;
      return cwd ? menuLikelyIn(cwd, resumeId) : false;
    },
    msSinceOutput: (key) => Date.now() - (lastOutputAt.get(key) ?? -Infinity),
    // markDelegated is a status change like any other — push it to the rail
    markDelegated: (key, by) =>
      pushStatus(status.markDelegated(key, by, Date.now())),
    nameSession: (key, word) => pushStatus(status.setTopic(key, word, true)),
    // false when the window is gone; say() reports that rather than going
    // silent, so the agent learns its summary was not heard
    say: (text) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return false;
      win.webContents.send("tts-say", text);
      return true;
    },
    voiceOn: () => voiceOn,
    // false when the window is gone; preview() reports that to the agent
    previewPath: (path) => {
      if (win.isDestroyed() || win.webContents.isDestroyed()) return false;
      win.webContents.send("preview-path", path);
      return true;
    },
    // No session yet means the write fails and the finish just waits in the
    // queue for whenever one starts.
    nudgeMain: (workspace, tab) => nudgeGate.nudge(finishNudge(workspace, tab)),
  });

  // peers: tabs a project session opens over /peer/*, whose finishes go back
  // to that session and never to the main agent
  // the user's Trust answers, noted from the hook and spent by peer_trust
  const trustAnswers = createTrustAnswers();
  const peerHost = createPeerHost({
    trustAnswer: trustAnswers,
    trustRoot: (ws, accept) =>
      orchestrator.trust(ws.id, accept, undefined, "antigravity"),
    mainKey: mainAgent.id,
    sessionOf: (key) => sessions.get(key),
    workspaceOf: (id) => workspaces.find((w) => w.id === id),
    hasPty: (key) => ptyManager.has(key),
    headOf: (cwd) => headCommit(cwd),
    freeBranch: (root, base) => freePeerBranch(root, base),
    deleteBranch: (cwd, branch, into) =>
      deleteMergedPeerBranch(cwd, branch, into),
    reviewModel: async (agent) =>
      reviewModelFor(
        agent,
        (await readPeerModels(userData))[agent],
        peerModelList.get,
      ),
    openTab: (ws, label, agent, tab) =>
      orchestrator.openPeer(ws, label, agent, tab),
    typePrompt: (key, prompt) => submitPrompt(writePrompt, key, prompt),
    waitSubmit: (key) => submitWaitFor(key),
    canPressEnter,
    pressEnter: (key) => writePrompt(key, "\r"),
    close: async (key) => {
      const closed = await closeSession(key, true);
      return closed.kept ? { kept: closed.kept } : {};
    },
    publish: (key, finish) =>
      orchestrator.publishFinish(
        key,
        finish.message,
        finish.ended,
        finish.error,
      ),
  });

  // Every reason that leaves here is spoken to the user, so raw errors stay in
  // the log.
  const taskDetails = createTaskDetails({
    openTodos: async (ws) => {
      try {
        return await todoStore.read((list) =>
          projectOpenTodos(ws.name, list.todos),
        );
      } catch (err) {
        console.error("reading the to-do list for task details failed:", err);
        throw new Error("the to-do list could not be read", { cause: err });
      }
    },
    open: async (ws) => {
      try {
        const model = await reviewModelFor(
          "claude",
          (await readPeerModels(userData)).claude,
          peerModelList.get,
        );
        const opened = await orchestrator.openPeer(
          ws,
          DETAILS_LABEL,
          "claude",
          { readOnly: true, dangerous: false, peerOf: MAIN_LABEL, model },
          true,
        );
        if (opened.ok) return opened;
        console.error(`task details tab in ${ws.name}:`, opened.error);
        return {
          ok: false,
          reason: opened.error.includes("trust question")
            ? "the folder is not trusted"
            : "its tab did not open",
        };
      } catch (err) {
        console.error(`task details tab in ${ws.name}:`, err);
        return { ok: false, reason: "its tab did not open" };
      }
    },
    submit: async (key, prompt) => {
      try {
        // registered before the write so the submit hook cannot slip past
        const submitted = submitWaitFor(key);
        if (!submitPrompt(writePrompt, key, prompt)) return false;
        if (!submitted) return true;
        return await confirmSubmit({
          submitted,
          canPress: () => canPressEnter(key),
          pressEnter: () => writePrompt(key, "\r"),
        });
      } catch (err) {
        console.error(`task details prompt for ${key} failed:`, err);
        return false;
      }
    },
    close: async (key) => {
      await closeSession(key, true);
    },
    save: async (ws, oldText, answer) => {
      const result = await todoStore
        .rewriteText(
          { project: ws.name, oldText, text: answer.text },
          (list) => {
            const placed = chartStore.detailTask(
              ws.name,
              oldText,
              answer.text,
              answer.chart,
              list.todos,
            );
            if (!placed.ok)
              console.error("adding to the task chart failed:", placed.error);
          },
        )
        .catch((err: unknown) => {
          console.error("writing task details failed:", err);
          throw new Error("the to-do list could not be written", {
            cause: err,
          });
        });
      if (result.status === "gone") return;
      if (result.status === "refused") throw new Error(result.error);
      titledOps.rewritten(result);
      await publishTodos();
      publishChart();
    },
    failed: (ws, key, message) =>
      orchestrator.publishFinish(
        key ?? sessionKey(ws.id, DETAILS_LABEL),
        message,
        "failed",
      ),
    interrupted: (ws, message) =>
      orchestrator.queueFinish(
        sessionKey(ws.id, DETAILS_LABEL),
        message,
        "failed",
      ),
    reused: (key) => {
      const info = sessions.get(key);
      return info !== undefined && !info.peerOf;
    },
    log: (line) => console.error(line),
  });
  // The queue learns a tab's key only once it has opened, and never learns the
  // key of one that failed to open; the status row knows both, and outlives
  // the registry entry a close removes first.
  const ownedByTaskDetails = (key: string): boolean =>
    taskDetails.owns(key) ||
    status
      .snapshot()
      .some((r) =>
        r.sessions.some((s) => s.key === key && isDetailsTab(s, r.workspaceId)),
      );

  let savedInbox = "";
  const pushStatus = (changed: boolean) => {
    if (!changed) return;
    nudgeGate.statusChanged();
    const snap = status.snapshot();
    send("status", snap);
    // only Stop carries a message, so this writes rarely despite the call site
    const json = JSON.stringify(inboxRowsToSave(snap));
    if (json === savedInbox) return;
    savedInbox = json;
    fs.writeFile(inboxPath, json, "utf8").catch((err) =>
      console.error("inbox save failed:", err),
    );
  };

  const endRestoredAsk = createEndRestoredAsk({
    openAsks,
    skipQuestion: (key) => pushStatus(status.skipQuestion(key)),
    send: (p) => send("ask", p),
  });

  // one sweep for every workspace — Esc leaves "running" with no Stop to end
  // it, and the TUI goes quiet after Esc while it keeps printing through a
  // long tool call
  const sweepTimer = setInterval(() => {
    const now = Date.now();
    pushStatus(
      status.sweep(now, (key) => now - (lastOutputAt.get(key) ?? -Infinity)),
    );
  }, STALE_MS / 4);
  app.on("before-quit", () => clearInterval(sweepTimer));

  // file-watching stays vault-only; code graphs refresh via rescan and when
  // the GitNexus registry changes
  watchVault(
    vault.rootPath,
    (g) => {
      void dropSnapshot(vault.id);
      graphs.set(vault.id, Promise.resolve(g));
      send("graph", g);
    },
    () => loadGraph(vault),
  );

  // --- PTY ---
  // node-pty is a native module loaded on first launch, never at boot: a bad
  // ABI or a missing prebuild must degrade to "no terminal", not "no app".
  let ptySpawn: SpawnFn | null = null;
  const loadPtySpawn = (): SpawnFn => {
    if (!ptySpawn) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const nodePty = require("node-pty") as { spawn: SpawnFn };
      ptySpawn = (file, args, opts) => nodePty.spawn(file, args, opts);
    }
    return ptySpawn;
  };
  // the briefing and jarvis_launch both wait for a new session to stop painting
  const settle = createSettle(SETTLE_MS);
  // a fresh send reads this to tell a quiet terminal from one mid-command
  const lastOutputAt = new Map<string, number>();
  // when each session last worked or was typed in, read by the idle close
  const activityClock = createActivityClock((key) => ptyManager.has(key));
  // the clock restarts when a prompt is sent, before any hook reports it
  function writePrompt(key: string, data: string): boolean {
    const written = ptyManager.write(key, data);
    if (written) activityClock.touch(key);
    return written;
  }
  // set only while a typed briefing waits for its UserPromptSubmit
  let onMainPrompt: ((prompt: string) => void) | null = null;
  // one feed for every session: the screen reads the transcript, never the pty
  const feed = createTranscriptFeed((key, entries, reset) => {
    send("transcript", key, entries, reset);
    commandWait.seen(key, entries, reset);
  });
  const lastStatusLine = new Map<string, StatusLineView>();
  const subagentWatch = createSubagentWatch((key, list) =>
    send("subagents", key, list),
  );
  // a /clear or resume gives the session a new id, so this runs on every hook
  // and follow() switches only when the folder differs
  function followSubagents(key: string): void {
    const info = sessions.get(key);
    const sessionId = status.sessionId(key);
    if (!info || !sessionId || !ptyManager.has(key)) return;
    const ws = workspaces.find((w) => w.id === info.workspaceId);
    if (!followsSubagents({ ws, agent: info.agent })) return;
    subagentWatch.follow(
      key,
      path.join(transcriptDir(os.homedir(), info.cwd), sessionId, "subagents"),
    );
  }
  // Codex hooks carry no transcript path, so the rollout is found by session
  // id. The id is noted before the scan so hooks arriving meanwhile do not scan
  // again, and forgotten when no file is there yet so the next hook retries.
  const codexFollowed = new Map<string, string>();
  function followCodex(key: string, sessionId: string): void {
    if (!sessionId || codexFollowed.get(key) === sessionId) return;
    codexFollowed.set(key, sessionId);
    void findCodexRollout(os.homedir(), sessionId).then((file) => {
      if (codexFollowed.get(key) !== sessionId || !ptyManager.has(key)) return;
      if (file) void feed.follow(key, file, parseCodexLine);
      else codexFollowed.delete(key);
    });
  }
  // the renderer caches per key, so a key that may be reused is cleared there too
  function stopFeed(key: string): void {
    feed.stop(key);
    codexFollowed.delete(key);
    subagentWatch.stop(key);
    lastStatusLine.delete(key);
    send("transcript", key, [], true);
    send("statusline", key, null);
  }
  // each non-Claude session's turn state, from its launch or resume until its exit
  const readyGate = createReadyGate();
  // Antigravity reports its prompts only as terminal notification codes
  const antigravityTerminal = createAntigravityTerminal({
    agentOf: (id) => sessions.get(id)?.agent,
    cwdOf: (id) => sessions.get(id)?.cwd,
    sessionIdOf: (id) => status.sessionId(id),
    statusKindOf,
    noteGate: (id, name) => readyGate.note(id, name),
    map: (payload) =>
      runMappers(payload, listenerSinks, { askPanel: false, offered: false }),
  });
  // Codex and Antigravity can stop at a usage limit without a hook that says so
  const limitWatch = createUsageLimitWatch({
    rolloutOf: (sessionId) => findCodexRollout(os.homedir(), sessionId),
    logOf: (key) => antigravityLogPath(userData, key),
    size: async (file) => (await fs.stat(file)).size,
    readFrom: readFileFrom,
    working: (key) => ptyManager.has(key) && inTurn(statusRowOf(key)),
    now: Date.now,
    report: ({ key, agent, sessionId, error }) => {
      const cwd = sessions.get(key)?.cwd;
      if (!cwd) return;
      runMappers(
        {
          hook_event_name: "StopFailure",
          error,
          session_id: sessionId,
          cwd,
          jarvis_session: key,
          jarvis_agent: agent,
        },
        listenerSinks,
        { askPanel: false, offered: false },
      );
    },
  });
  const limitTimer = setInterval(() => void limitWatch.tick(), LIMIT_POLL_MS);
  app.on("before-quit", () => clearInterval(limitTimer));
  const isClaudeTab = (key: string) => {
    const info = sessions.get(key);
    return (
      ptyManager.has(key) &&
      info !== undefined &&
      !info.peerOf &&
      agentById(info.agent).id === "claude"
    );
  };
  // each Claude tab's pipeline step; peers and non-Claude tabs have no row
  const pipelines = createPipelineStore(isClaudeTab, {
    folders: (key) => {
      const info = sessions.get(key);
      if (!info) return [];
      const root = workspaces.find((w) => w.id === info.workspaceId)?.rootPath;
      return [...new Set([info.cwd, root].filter((f): f is string => !!f))];
    },
    onChange: () => send("pipelines", pipelines.snapshot()),
  });
  const pushPipelines = (changed: boolean) => {
    if (changed) send("pipelines", pipelines.snapshot());
  };
  ipcMain.handle("get-pipelines", () => pipelines.snapshot());
  // a build peer's reads count for the Claude tab that opened it
  const reviews = createReviewStore({
    ownerOf: (key) => {
      const info = sessions.get(key);
      if (!info || info.readOnly || !ptyManager.has(key)) return null;
      const ws = workspaces.find((w) => w.id === info.workspaceId);
      if (!ws || ws.kind !== "code" || ws.isSelf) return null;
      const owner = info.peerOf
        ? sessionKey(info.workspaceId, info.peerOf)
        : key;
      return isClaudeTab(owner) ? owner : null;
    },
    workspaceOf: (id) => workspaces.find((w) => w.id === id),
  });
  ipcMain.handle("get-review", (_e, key: string) =>
    loadReview(String(key), {
      tab: (k) => {
        const info = sessions.get(k);
        const ws = workspaces.find((w) => w.id === info?.workspaceId);
        if (!info || !ws || ws.kind !== "code") return null;
        return {
          cwd: info.cwd,
          root: ws.rootPath,
          workspaceId: ws.id,
          sourceId: ws.sourceId,
          label: info.label,
        };
      },
      graphFor,
      record: (k) => reviews.get(k),
    }),
  );
  // restored Codex sessions, keyed by session, with the time their resumed
  // launch returned, which isFailedResume reads at exit
  const codexResumes = new Map<
    string,
    { ws: Workspace; label: string; at: number }
  >();
  const ptyManager = createPtyManager(
    (file, args, opts) => loadPtySpawn()(file, args, opts),
    {
      onData: (id, data) => {
        send("pty-data", id, data);
        settle.bump(id);
        lastOutputAt.set(id, Date.now());
        antigravityTerminal.output(id, data);
      },
      onExit: (id, code) => {
        askHold.drop(id);
        openAsks.ended(id);
        send("pty-exit", id, code);
        pendingInput.clear(id);
        antigravityTerminal.forget(id);
        limitWatch.forget(id);
        commandWait.forget(id);
        submitWait.forget(id);
        startWait.forget(id);
        activityClock.forget(id);
        subagentWatch.stop(id);
        orchestrator.resumeMenuEnded(id);
        void peerHost.gone(id);
        taskDetails.gone(id);
        // read before forget: "starting" means no hook was heard
        const gateState = readyGate.state(id);
        readyGate.forget(id);
        // a crashed session's tab stays, and its screen with it
        if (id.includes("#") && code === 0) stopFeed(id);
        pushStatus(status.ptyExited(id, Date.now(), code));
        pushPipelines(pipelines.forget(id));
        reviews.forget(id);
        const resumed = codexResumes.get(id);
        codexResumes.delete(id);
        if (
          resumed &&
          isFailedResume(gateState, code, Date.now() - resumed.at)
        ) {
          console.error(`[jarvis] ${id}: Codex could not resume this session`);
          // the fresh session has no conversation id until its first hook
          resumedWith.delete(id);
          void launchSession(resumed.ws, {
            label: resumed.label,
            cols: 80,
            rows: 24,
            dangerous: false,
            agent: "codex",
          });
        }
      },
    },
  );

  // The topic is stored before the finish is published: the spoken summary and
  // the tab both read it from the snapshot. A failed read still finishes.
  async function onStop(
    s: StatusEvent,
    message: string,
    ended: TurnEnd | "background",
  ): Promise<void> {
    if (ownedByTaskDetails(s.sessionKey)) {
      if (ended !== "background")
        taskDetails.finished(s.sessionKey, {
          message,
          ended,
          ...(s.error ? { error: s.error } : {}),
        });
      return;
    }
    const ws = workspaces.find((w) => w.id === s.workspaceId);
    const { label } = parseSessionKey(s.sessionKey, [s.workspaceId]);
    const agent = sessions.get(s.sessionKey)?.agent;
    const { transcriptPath } = s;
    if (
      ws &&
      transcriptPath &&
      readsTopic({ ws, label, agent, transcriptPath })
    ) {
      try {
        const title = await readAiTitle(transcriptPath);
        const word = topicWord(title ?? "", ws.name);
        if (word) pushStatus(status.setTopic(s.sessionKey, word));
      } catch {
        // no topic this turn; the finish below is still owed
      }
    }
    if (ended === "background") {
      orchestrator.publishFinish(s.sessionKey, message, ended);
      return;
    }
    await peerHost.finish(s.sessionKey, {
      message: finishMessage(agentById(agent).id, message, s.error),
      ended,
      ...(s.error ? { error: s.error } : {}),
    });
  }

  const closeMergedTabs = createMergedClose({
    rootOf: (workspaceId) => {
      const ws = workspaces.find((w) => w.id === workspaceId);
      return ws && !ws.isSelf ? ws.rootPath : null;
    },
    sessionsOf: (workspaceId) => sessions.forWorkspace(workspaceId),
    hasPty: (key) => ptyManager.has(key),
    mergedWorktree: (root, cwd) => mergedWorktree(root, cwd),
    refusal: (key, turnEnded) => orchestrator.idleCloseRefusal(key, turnEnded),
    closeIfIdle: (key, turnEnded) => orchestrator.closeIfIdle(key, turnEnded),
    log: (line) =>
      void appendCapped(path.join(userData, "idle-close.log"), line),
  });

  // A project tab with no work and no typing for IDLE_CLOSE_MS is closed, no
  // matter who opened it; that frees its agent process and MCP servers.
  const closeIdleTabs = createIdleClose({
    // a crashed tab waits for the user
    keys: () =>
      idleCloseKeys(
        workspaces,
        (id) => sessions.forWorkspace(id),
        (key) => ptyManager.has(key),
      ),
    peersOf: (key) => {
      const info = sessions.get(key);
      if (!info) return [];
      return openPeersOf(
        info,
        (id) => sessions.forWorkspace(id),
        (k) => ptyManager.has(k),
      );
    },
    msSinceActivity: (key) => activityClock.msSince(key),
    unconfirmed: (key) => commandWait.unconfirmed(key),
    refusal: (key) => orchestrator.idleCloseRefusal(key),
    // orchestrator.close forces past worktreeCheck, so check it here
    keepsWork: async (key) => {
      const info = sessions.get(key);
      const ws = workspaces.find((w) => w.id === info?.workspaceId);
      if (!info?.worktree || !ws) return null;
      const check = await worktreeCheck(
        ws.rootPath,
        info.cwd,
        await peerHost.mergeTarget(key),
      );
      return check.clean ? null : check.reason;
    },
    closeIfIdle: (key) => orchestrator.closeIfIdle(key),
    log: (line) =>
      void appendCapped(path.join(userData, "idle-close.log"), line),
    resumed: () => activityClock.resumed(),
  });
  const idleCloseTimer = setInterval(() => {
    orchestrator.checkQuiet(Date.now());
    closeIdleTabs().catch((err) => console.error("idle close failed:", err));
  }, 60 * 1000);
  app.on("before-quit", () => clearInterval(idleCloseTimer));

  // sessions whose hooks have reached the listener: proof that a typed prompt
  // can be confirmed by its UserPromptSubmit
  const hooksHeardFrom = new Set<string>();

  const tabRow = (s: StatusEvent) =>
    status
      .snapshot()
      .find((r) => r.workspaceId === s.workspaceId)
      ?.sessions.find((x) => x.key === s.sessionKey);

  // a nudge typed during the user's own turn must not silence that turn's end
  let mainTurnNudged = false;

  // a failing alert must not stop the finish from reaching the main agent
  const alertTab = (s: StatusEvent, before: SessionStatus | undefined) => {
    try {
      const workspace = workspaces.find((w) => w.id === s.workspaceId);
      if (!workspace) return;
      const siblings =
        status.snapshot().find((r) => r.workspaceId === s.workspaceId)
          ?.sessions ?? [];
      const ask = openAsks.get(s.sessionKey);
      const alert = tabAlert({
        event: s,
        before,
        after: siblings.find((x) => x.key === s.sessionKey),
        workspace,
        siblings,
        // a plain-text question ended its turn, so a later permission prompt
        // is news
        questionOpen: ask !== undefined && ask.source !== "text",
        taskDetails: ownedByTaskDetails(s.sessionKey),
        nudged: s.sessionKey === mainAgent.id && mainTurnNudged,
      });
      if (alert) alerts.notify(s.workspaceId, s.sessionKey, alert);
    } catch (err) {
      console.error(`alert for ${s.sessionKey} failed:`, err);
    }
  };

  // the listener's sinks, shared with the notification codes read from a pty
  const listenerSinks: MapperSinks = {
    onEvent: (e) => {
      send("tool-event", e);
      pushStatus(status.countTool(e));
    },
    onStatus: (s) => {
      // a late Stop must not overwrite the limit or finish a peer twice
      if (
        s.fromApp &&
        s.ended !== undefined &&
        !limitWatch.admitEnd(s.sessionKey, s.error)
      )
        return;
      // read before the prompt ends it: an answer is not the briefing's prompt
      const mainRestored = openAsks.isRestored(mainAgent.id);
      if (dropsHeldAsk(s)) {
        askHold.drop(s.sessionKey);
        openAsks.ended(s.sessionKey);
      }
      hooksHeardFrom.add(s.sessionKey);
      if (s.prompt !== undefined) submitWait.seen(s.sessionKey);
      if (s.prompt !== undefined || s.ended !== undefined)
        commandWait.ran(s.sessionKey);
      if (s.sessionKey === mainAgent.id && s.prompt !== undefined) {
        if (!isFinishNudge(s.prompt)) mainTurnNudged = false;
        else if (tabRow(s)?.kind !== "working") mainTurnNudged = true;
      }
      const before = s.kind === "working" ? undefined : tabRow(s);
      pushStatus(status.applyStatus(s));
      if (s.kind !== "working") alertTab(s, before);
      activityClock.statusEvent(s);
      followSubagents(s.sessionKey);
      const agentId = agentById(sessions.get(s.sessionKey)?.agent).id;
      if (
        s.fromApp &&
        s.prompt !== undefined &&
        (agentId === "codex" || agentId === "antigravity")
      )
        limitWatch.prompted(s.sessionKey, agentId, s.sessionId, s.ts);
      if (agentId === "codex")
        followCodex(s.sessionKey, status.sessionId(s.sessionKey));
      if (agentId === "antigravity")
        followAntigravity(feed, os.homedir(), s, ptyManager.has(s.sessionKey));
      else feedStatusEvent(feed, s, ptyManager.has(s.sessionKey));
      if (s.prompt !== undefined) send("prompt-submitted", s.sessionKey);
      // A finish is a Stop, and only a Stop carries a message. Read from the
      // event, not the snapshot: the workspace row is an aggregate, so it can
      // read working while another session's turn has just ended, and a
      // restored inbox or a sweep demotion is never mistaken for a finish.
      if (s.message !== undefined) {
        // the status row, not the registry: a close leaves the registry before
        // the process dies
        const route = routeTurnEnd(
          s,
          status
            .snapshot()
            .some((r) =>
              r.sessions.some((x) => x.key === s.sessionKey && x.peerOf),
            ),
        );
        // the finish goes out before the check because a close drops the gates
        // the finish still has to carry
        const sent = route.finish
          ? onStop(s, s.message, route.finish).catch((err) =>
              console.error(`finish of ${s.sessionKey} failed:`, err),
            )
          : Promise.resolve();
        if (route.closesMergedTabs)
          void sent
            .then(() => closeMergedTabs(s.workspaceId, s.sessionKey))
            .catch((err) =>
              console.error(
                `closing merged tabs in ${s.workspaceId} failed:`,
                err,
              ),
            );
      }
      if (
        s.sessionKey === mainAgent.id &&
        s.prompt !== undefined &&
        !mainRestored
      )
        onMainPrompt?.(s.prompt);
      if (s.sessionKey === mainAgent.id && s.message !== undefined)
        orchestrator.mainTurnEnded();
    },
    onAsk: (asked) => {
      if (ownedByTaskDetails(asked.sessionKey)) return;
      const cwd = sessions.get(asked.sessionKey)?.cwd;
      const ws = workspaces.find((w) => w.id === asked.workspaceId);
      const p = withAskDocs(
        asked,
        cwd && ws
          ? { cwd, root: ws.rootPath, vault: ws.kind === "vault" }
          : null,
      );
      if (p.questions.length === 0) openAsks.cleared(p);
      else openAsks.asked(p);
      if (p.trustRoot) trustAnswers.note(p.sessionKey, p.trustRoot);
      // a hand-run claude shares the workspace key, so the feed may hold
      // another session's transcript: only an app session's question is summarized
      if (
        p.questions.length === 0 ||
        p.offered ||
        p.source === "confirm" ||
        !p.fromApp
      ) {
        askHold.pass(p);
        return;
      }
      askHold.hold(
        p,
        feed
          .poke(p.sessionKey)
          .then(() =>
            askPromptWithSummary(
              p,
              feed.snapshot(p.sessionKey),
              haikuRunner(path.join(userData, "question-summary")),
            ),
          ),
      );
    },
    // the panel opens once Haiku's summary and rewrite are back
    onTextQuestion: (p, reply) => {
      if (ownedByTaskDetails(p.sessionKey)) return;
      openAsks.asked(p);
      const asked = p.questions[0];
      askHold.hold(
        p,
        summarizeQuestion(
          reply,
          { question: asked.question, options: asked.options },
          haikuRunner(path.join(userData, "question-summary")),
        ).then((s) => {
          void appendCapped(
            path.join(userData, "question-summary.log"),
            JSON.stringify({
              sessionKey: p.sessionKey,
              parsed: asked.question,
              raw: s.raw,
            }),
          );
          return textQuestionPrompt(p, s);
        }),
      );
    },
    // a /resume or /clear switches files before the session's next hook
    onSessionStart: (s) => {
      askHold.drop(s.sessionKey);
      // the resume itself reports the same conversation; another one means
      // the question was left behind
      const kept = s.fromApp ? restoredAsk(s.sessionKey) : undefined;
      if (kept && path.basename(s.transcriptPath, ".jsonl") !== kept.sessionId)
        endRestoredAsk(s.sessionKey);
      hooksHeardFrom.add(s.sessionKey);
      feedStatusEvent(feed, s, ptyManager.has(s.sessionKey));
    },
    onPipeline: (s) => {
      // a try each, so that neither store can stop the other
      try {
        pushPipelines(pipelines.apply(s, Date.now()));
      } catch (err) {
        console.error(`pipeline signal of ${s.key} failed:`, err);
      }
      try {
        reviews.apply(s);
      } catch (err) {
        console.error(`review signal of ${s.key} failed:`, err);
      }
    },
    getWorkspaces: () => workspaces,
  };

  const hookReply = createHookReply({
    autoAnswerOn: () => autoAnswerOn,
    workspaces: () => workspaces,
    sessionOf: (key) => sessions.get(key),
    topicOf: (key) =>
      status
        .snapshot()
        .flatMap((w) => w.sessions)
        .find((s) => s.key === key)?.topic ?? "",
    exists: existsSync,
    noteAutoApproved: (key, gates) => orchestrator.noteAutoApproved(key, gates),
    appendApprovals: (entries) => appendAutoApprovals(userData, entries),
    now: Date.now,
  });
  // the to-do tools answer a live Claude project session only
  const todoCaller = (key: string) => {
    const info = sessions.get(key);
    if (key === mainAgent.id || !ptyManager.has(key) || !info)
      return { ok: false as const, error: "not a live JARVIS session" };
    const ws = workspaces.find((w) => w.id === info.workspaceId);
    if (!ws || !canProposeTodo(ws, info))
      return {
        ok: false as const,
        error: "only a Claude project session can use the to-do tools",
      };
    return { ok: true as const, ws, info };
  };
  startListener(
    Number(process.env.JARVIS_PORT ?? DEFAULT_PORT),
    listenerSinks.onEvent,
    listenerSinks.onStatus,
    listenerSinks.getWorkspaces,
    {
      ...orchestrator,
      // opens the panel first: the answer is for the agent, the panel is for
      // the person who asked. send() drops it quietly when no window exists.
      todos: async () => {
        send("show-todos", null);
        const text = await todoIO.read();
        const parsed = parseTodos(text);
        const stale = staleWorking(
          parsed.todos,
          workspaces,
          (id) =>
            sessions
              .forWorkspace(id)
              .filter((s) => !s.peerOf && ptyManager.has(s.key)).length,
          closedSessions,
          Date.now(),
        );
        return { path: todosPath, text, malformed: parsed.malformed, stale };
      },
      todoDetails: async (workspace, task) => {
        const ws = orchestrator.workspaceFor(workspace);
        return "ok" in ws ? ws : taskDetails.request(ws, task);
      },
    },
    listenerSinks.onAsk,
    (key, raw) => {
      const cwd =
        (raw.workspace as { current_dir?: string } | undefined)?.current_dir ??
        sessions.get(key)?.cwd ??
        (key === mainAgent.id ? mainAgent.rootPath : "");
      // the listener's try sees only synchronous throws
      void (cwd ? gitHead(cwd) : Promise.resolve({ branch: "", commit: "" }))
        .then((git) => {
          const view = toStatusLineView(raw, git);
          lastStatusLine.set(key, view);
          send("statusline", key, view);
        })
        .catch((): void => undefined);
    },
    listenerSinks.onSessionStart,
    hookReply.reply,
    (key, hookEventName) => {
      hooksHeardFrom.add(key);
      startWait.seen(key);
      readyGate.note(key, hookEventName);
    },
    {
      ...peerHost,
      open: async (parentKey, agent, label, prompt, role) => {
        const opened = await peerHost.open(
          parentKey,
          agent,
          label,
          prompt,
          role,
        );
        if (role === "review" && (opened as { ok?: boolean }).ok === true)
          pushPipelines(pipelines.peerOpened(parentKey, Date.now()));
        return opened;
      },
    },
    listenerSinks.onTextQuestion,
    listenerSinks.onPipeline,
    async (key, input) => {
      const caller = todoCaller(key);
      if (!caller.ok) return caller;
      const { ws, info } = caller;
      // the live non-main tabs, the same set orchestrate.ts and the tab strip
      // judge a tab name against
      const siblings = (
        status.snapshot().find((r) => r.workspaceId === ws.id)?.sessions ?? []
      ).filter((s) => s.live && s.label !== MAIN_LABEL);
      const own = siblings.find((s) => s.key === key);
      const tab = own ? shownName(own, siblings) : info.label;
      try {
        const result = await todoStore.read((list) => {
          const parsed = parseProposalChart(
            input,
            projectOpenTodos(ws.name, list.todos),
          );
          if (!parsed.ok) return parsed;
          return proposalStore.propose(
            {
              workspaceId: ws.id,
              workspace: ws.name,
              tab,
              text: input.text,
              title: parsed.title,
              chart: parsed.chart,
            },
            list.todos,
          );
        });
        if (!result.ok) return result;
        send("todo-proposals", proposalStore.list(), [result.proposal.id]);
        return { ok: true, id: result.proposal.id };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    (t) => ptyManager.keyOfToken(t),
    async (key, input) => {
      const caller = todoCaller(key);
      if (!caller.ok) return caller;
      const { ws } = caller;
      try {
        const others = await countedTabs(
          sessions.forWorkspace(ws.id).filter((s) => s.key !== key),
          (k) => ptyManager.has(k),
          (s) => worktreeMerged(ws.rootPath, s.cwd),
        );
        const { maxTabs } = await loadSettings(settingsPath);
        // the caller takes no place: it is main, or a side tab that closes
        // before the groups start
        const freeTabs = Math.max(0, maxTabs - others.length);
        const result = await todoStore.read((list) => {
          const open = projectOpenTodos(ws.name, list.todos);
          const parsed = parseChartInput(input, open);
          if (!parsed.ok) return parsed;
          const saved = chartStore.save(ws.name, parsed.chart, list.todos);
          if (!saved.ok) return saved;
          return {
            ok: true as const,
            text: startOrder(parsed.chart, freeTabs, open),
          };
        });
        if (result.ok) publishChart();
        return result;
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },
    (key) => limitWatch.check(key),
  );

  // Claude Code spawns both of these as its own child processes, so they must
  // be real files on disk. extraResource drops src/hook beside the asar as
  // resources/hook; in dev it is still in the source tree.
  const hookDir = app.isPackaged
    ? path.join(process.resourcesPath, "hook")
    : path.join(app.getAppPath(), "src", "hook");
  const forwardPath = path.join(hookDir, "forward.mjs");
  const mcpPath = path.join(hookDir, "mcp.mjs");
  const peerConfigPath = path.join(userData, PEER_CONFIG_NAME);
  // agy reads its hooks from a folder JARVIS owns, never from the user's repo
  const hooksRoot = path.join(userData, HOOKS_DIR_NAME);
  const sessions = createSessionRegistry();
  // a resumed session reports no id until its first hook, so the id it was
  // resumed with stands in — otherwise a close before any prompt forgets it
  const resumedWith = new Map<string, string>();
  // --continue picks the newest conversation in the folder, so the feed does too
  async function followNewest(key: string, cwd: string): Promise<void> {
    const file = await newestTranscript(transcriptDir(os.homedir(), cwd));
    if (file) void feed.follow(key, file);
  }
  // one launch path for the terminal's button, the tab bar's `+` and
  // jarvis_launch. No label means the next free number.
  async function launchSession(
    ws: Workspace,
    opts: {
      label?: string;
      // the label names a new session: a taken one gets -2, -3…
      unique?: boolean;
      cols: number;
      rows: number;
      dangerous: boolean;
      model?: string;
      resumeId?: string;
      agent?: AgentId;
      // a review peer: in its agent's read-only mode
      readOnly?: boolean;
      // the label of the session that opened this peer
      peerOf?: string;
      // a peer's worktree branch and the commit it starts from
      branch?: string;
      startPoint?: string;
    },
  ): Promise<{
    ok: boolean;
    hooksOk: boolean;
    key?: string;
    label?: string;
    worktree?: string;
    error?: string;
  }> {
    const gitRepo = ws.kind === "code" && (await isGitRepo(ws.rootPath));
    const folders = gitRepo ? await existingWorktreeFolders(ws.rootPath) : [];
    // From here to the reservation nothing awaits, so a launch running
    // concurrently either sees this one's reservation or has already made its
    // own: labels stay distinct.
    const claim = claimSession(sessions, ws.id, opts, folders);
    const { key, label } = claim;
    if (claim.launching) return { ok: true, hooksOk: true, key, label };
    try {
      return await startSession(ws, key, label, gitRepo, opts);
    } finally {
      sessions.release(key);
    }
  }

  async function startSession(
    ws: Workspace,
    key: string,
    label: string,
    gitRepo: boolean,
    opts: Parameters<typeof launchSession>[1],
  ): ReturnType<typeof launchSession> {
    const useWorktree = label !== MAIN_LABEL && gitRepo;
    let cwd = ws.rootPath;
    let created = false;
    if (useWorktree) {
      cwd = worktreePath(ws.rootPath, label);
      try {
        const kept = await isDirectory(cwd);
        // a peer must start on its own new branch, never in an earlier
        // peer's kept folder
        if (kept && opts.branch)
          throw new Error(
            `${cwd} holds a kept worktree — merge or remove it, or pass another label`,
          );
        // a folder kept at an earlier close is reopened, not recreated
        if (!kept) {
          await createWorktree(ws.rootPath, label, {
            branch: opts.branch,
            startPoint: opts.startPoint,
          });
          created = true;
        }
      } catch (err) {
        console.error(`worktree create failed in ${ws.rootPath}:`, err);
        return {
          ok: false,
          hooksOk: false,
          key,
          label,
          error: (err as Error).message,
        };
      }
    }
    // a worktree made for this launch holds nothing yet, so a failed launch
    // removes it
    const dropCreatedWorktree = async (): Promise<void> => {
      if (!created) return;
      const removed = await dropFailedLaunchWorktree(
        ws.rootPath,
        cwd,
        opts.branch,
        opts.startPoint,
      ).catch((e) => {
        console.error(`worktree remove failed in ${ws.rootPath}:`, e);
        return null;
      });
      if (removed?.removed && removed.damaged)
        console.error(
          "worktree removal damaged a link target:",
          removed.damaged,
        );
    };
    const adapter = ws.isSelf ? agentById("claude") : agentById(opts.agent);
    // absent on Claude's rows, so a Claude tab reads as it always has
    const agent = adapter.id === "claude" ? undefined : adapter.id;
    // hooks go in the session's own folder: settings.local.json is untracked,
    // so a worktree does not inherit the main folder's
    const hooksOk = await adapter.prepare({
      cwd,
      ws,
      forwardPath,
      mcpPath,
      hooksRoot,
    });
    // a boot starts fresh after a guide rewrite, but a relaunched main agent
    // always continues its conversation — /clear is the only reset, and it is
    // the user's
    const resume = ws.isSelf
      ? await hasTranscript(transcriptDir(os.homedir(), ws.rootPath))
      : (opts.resumeId ?? false);
    // relaunching a live key starts nothing, and its agy still writes the log
    let logFile: string | undefined;
    if (adapter.id === "antigravity" && !ptyManager.has(key)) {
      const logPath = antigravityLogPath(userData, key);
      if (await emptyAntigravityLog(logPath)) logFile = logPath;
    }
    const cmd = await adapter.command({
      dangerous: opts.dangerous,
      model: opts.model,
      resume,
      readOnly: opts.readOnly,
      // every peer is exempt: a review peer is read-only, and a build peer commits
      // with nobody there to approve it
      workspaceOnly: settings.codexSandbox === "workspace" && !opts.peerOf,
      peerConfigPath: usesPeerServer(ws, opts.peerOf)
        ? peerConfigPath
        : undefined,
      forwardPath,
      hooksRoot,
      workspaceRoot: ws.rootPath,
      logFile,
    });
    if (cmd === null) {
      await dropCreatedWorktree();
      return {
        ok: false,
        hooksOk,
        key,
        label,
        error: `${AGENT_LABELS[adapter.id]} not found`,
      };
    }
    const result = {
      hooksOk,
      key,
      label,
      ...(useWorktree ? { worktree: cwd } : {}),
    };
    // a resumed Claude conversation began before this spawn; "This session"
    // in the Git panel counts from there
    const resumedTranscript =
      opts.resumeId && adapter.id === "claude"
        ? path.join(transcriptDir(os.homedir(), cwd), `${opts.resumeId}.jsonl`)
        : undefined;
    const startedAt = resumedTranscript
      ? await transcriptStart(resumedTranscript)
      : undefined;
    try {
      ptyManager.launch(
        key,
        cwd,
        opts.cols,
        opts.rows,
        opts.dangerous,
        opts.model,
        resume,
        adapter.features.statusLine
          ? ((await userStatusLine(os.homedir(), cwd)) ?? undefined)
          : undefined,
        { id: adapter.id, ...cmd },
        ws.isSelf ? MAIN_AGENT_ENV : undefined,
      );
      if (adapter.id !== "claude") readyGate.open(key);
      pendingInput.clear(key);
      if (ws.isSelf && resume === true) void followNewest(key, cwd);
      if (opts.resumeId && adapter.id === "codex")
        followCodex(key, opts.resumeId);
      if (resumedTranscript) void feed.follow(key, resumedTranscript);
      const now = Date.now();
      const launched = status.ptyLaunched(key, now, startedAt);
      const opened = status.sessionOpened(
        key,
        useWorktree,
        now,
        agent,
        opts.peerOf ? sessionKey(ws.id, opts.peerOf) : undefined,
      );
      pushStatus(launched || opened);
    } catch (err) {
      // native load or spawn failure — the terminal reports it, app lives on
      console.error("pty launch failed:", err);
      await dropCreatedWorktree();
      return { ok: false, ...result, error: (err as Error).message };
    }
    sessions.add({
      key,
      workspaceId: ws.id,
      label,
      cwd,
      worktree: useWorktree,
      ...(agent
        ? { agent }
        : isClaudeModel(opts.model)
          ? { model: opts.model }
          : {}),
      ...(opts.peerOf ? { peerOf: opts.peerOf } : {}),
      ...(opts.dangerous ? { dangerous: true } : {}),
      ...(opts.readOnly ? { readOnly: true } : {}),
    });
    activityClock.touch(key);
    // live again, so it is no longer offered as closed; matched by conversation
    // id because the session it replaced was just recorded under the same label
    if (opts.resumeId)
      setClosed(forgetClosed(closedSessions, ws.id, opts.resumeId));
    return { ok: true, ...result };
  }

  // Keeps what a resume of this session needs. Read before the registry and
  // resumedWith forget it; a session that never reported an id has nothing to
  // resume.
  function rememberClosed(key: string): void {
    const info = sessions.get(key);
    // ponytail: a closed Codex tab is not offered for resume; add agent to ClosedSession when that is wanted
    if (info && !isResumable(info)) return;
    const sessionId = status.sessionId(key) || resumedWith.get(key);
    if (!info || !sessionId) return;
    const topic =
      status
        .snapshot()
        .find((r) => r.workspaceId === info.workspaceId)
        ?.sessions.find((s) => s.key === key)?.topic ?? "";
    setClosed(
      recordClosed(closedSessions, {
        workspaceId: info.workspaceId,
        label: info.label,
        sessionId,
        cwd: info.cwd,
        topic,
        closedAt: Date.now(),
      }),
    );
  }

  // Ends a session and forgets it. A worktree is removed only when nothing in
  // it would be lost; otherwise `kept` names the folder and why it stays. A
  // killed pty's exit is never reported by the pty manager, so the status and
  // the renderer hear about it here. The removal waits for the process to
  // exit, because a live cwd cannot be deleted on Windows. `damaged` names a
  // link target that lost entries during the removal. Unless `force`, a
  // worktree holding work stops the close before anything changes and `dirty`
  // says why. `against`, a commit sha, replaces the start point the worktree's
  // commits must already be in before it is removed; a peer's tab defaults to
  // its opener's HEAD, and its branch is settled once the worktree's fate is
  // known.
  async function closeSession(
    key: string,
    force = false,
    against?: string,
  ): Promise<{
    ok: boolean;
    kept?: string;
    dirty?: string;
    damaged?: string;
  }> {
    const target = against ?? (await peerHost.mergeTarget(key));
    const pending = sessions.get(key);
    if (!force && pending?.worktree) {
      const ws = workspaces.find((w) => w.id === pending.workspaceId);
      if (ws) {
        const check = await worktreeCheck(ws.rootPath, pending.cwd, target);
        if (!check.clean) return { ok: false, dirty: check.reason };
      }
    }
    rememberClosed(key);
    // a deliberate close, so the session has not gone quiet; a crash never
    // comes here and is still reported
    orchestrator.forgetSend(key);
    hookReply.forget(key);
    askHold.drop(key);
    openAsks.ended(key);
    // a killed pty reports no exit, so its menu would stay open under the key
    orchestrator.resumeMenuEnded(key);
    const info = sessions.remove(key);
    try {
      resumedWith.delete(key);
      readyGate.forget(key);
      startWait.forget(key);
      antigravityTerminal.forget(key);
      limitWatch.forget(key);
      codexResumes.delete(key);
      stopFeed(key);
      // a parent's peers are judged against its HEAD, so they close before its
      // worktree goes
      await peerHost.gone(key);
      // before the kill, which frees the key at once and then waits: a relaunch
      // on the same key meanwhile keeps its own clock
      activityClock.forget(key);
      const killed = await ptyManager.kill(key);
      // a crashed session has nothing to kill, and this is what ends its tab
      pushStatus(status.ptyExited(key, Date.now(), 0));
      pushPipelines(pipelines.forget(key));
      reviews.forget(key);
      if (killed) send("pty-exit", key, 0);
      if (!info) {
        await peerHost.settleClose(key, false);
        return { ok: killed };
      }
      const closed = await dropSessionWorktree(info, target);
      const branchKept = await peerHost.settleClose(key, closed.removed);
      return branchKept
        ? { ...closed.result, kept: branchKept }
        : closed.result;
    } finally {
      // last, so the next details tab never opens on a key or folder this close
      // still holds; a second close of the same key has no info and must not
      // speak for the first one, which may still be running
      if (info) taskDetails.gone(key);
    }
  }

  // A closed session's worktree goes only when nothing would be lost against
  // `target` (or the usual start point); `removed` says it is gone.
  async function dropSessionWorktree(
    info: { workspaceId: string; cwd: string; worktree: boolean },
    target: string | undefined,
  ): Promise<{
    removed: boolean;
    result: { ok: true; kept?: string; damaged?: string };
  }> {
    if (!info.worktree) return { removed: false, result: { ok: true } };
    const ws = workspaces.find((w) => w.id === info.workspaceId);
    if (!ws)
      return {
        removed: false,
        result: { ok: true, kept: `${info.cwd} (unknown workspace)` },
      };
    try {
      const removed = await removeWorktreeIfDone(
        ws.rootPath,
        info.cwd,
        {},
        target,
      );
      if (!removed.removed)
        return {
          removed: false,
          result: { ok: true, kept: `${info.cwd} (${removed.reason})` },
        };
      if (!removed.damaged) return { removed: true, result: { ok: true } };
      console.error("worktree removal damaged a link target:", removed.damaged);
      return { removed: true, result: { ok: true, damaged: removed.damaged } };
    } catch (err) {
      console.error(`worktree remove failed in ${ws.rootPath}:`, err);
      return {
        removed: false,
        result: { ok: true, kept: `${info.cwd} (${(err as Error).message})` },
      };
    }
  }

  ipcMain.handle(
    "pty-launch",
    (
      _e,
      workspaceId: string,
      label: string | null,
      cols: number,
      rows: number,
      dangerous: boolean,
      model: string | undefined,
      agent?: string,
    ) => {
      const ws = workspaces.find((w) => w.id === workspaceId);
      if (!ws) return { ok: false, hooksOk: false };
      return launchSession(ws, {
        label: label ?? undefined,
        cols,
        rows,
        dangerous,
        model,
        agent: agentById(agent).id,
      });
    },
  );
  ipcMain.handle("pty-close", (_e, key: string, force?: boolean) =>
    closeSession(String(key), force === true),
  );
  ipcMain.handle("get-transcript", (_e, key: string) =>
    feed.snapshot(String(key)),
  );
  ipcMain.handle(
    "get-statusline",
    (_e, key: string) => lastStatusLine.get(String(key)) ?? null,
  );
  ipcMain.handle("list-transcripts", (_e, key: string) => {
    const cwd =
      String(key) === mainAgent.id
        ? mainAgent.rootPath
        : sessions.get(String(key))?.cwd;
    return cwd
      ? listTranscripts(transcriptDir(os.homedir(), cwd))
      : Promise.resolve([]);
  });
  ipcMain.handle("list-commands", (_e, key: string) => {
    const cwd =
      String(key) === mainAgent.id
        ? mainAgent.rootPath
        : sessions.get(String(key))?.cwd;
    return cwd ? listSlashCommands(cwd, os.homedir()) : Promise.resolve([]);
  });
  // the renderer names a workspace id or session key, never a path
  const gitCwd = (key: string): string | undefined =>
    String(key) === mainAgent.id
      ? mainAgent.rootPath
      : (workspaces.find((w) => w.id === String(key))?.rootPath ??
        sessions.get(String(key))?.cwd);
  const noFolder = { ok: false, error: "unknown workspace" };
  ipcMain.handle(
    "git-log",
    (
      _e,
      key: string,
      opts: { limit: number; since?: number; allBranches?: boolean },
    ) => {
      const cwd = gitCwd(key);
      const limit = Math.min(Math.max(Number(opts?.limit) || 50, 1), 500);
      const since = Number.isFinite(opts?.since) ? opts.since : undefined;
      return cwd
        ? gitLog(cwd, { limit, since, allBranches: opts?.allBranches === true })
        : { ...noFolder, value: { branch: "", commits: [] } };
    },
  );
  ipcMain.handle("git-show", (_e, key: string, hash: string) => {
    const cwd = gitCwd(key);
    return cwd
      ? gitShow(cwd, String(hash))
      : { ...noFolder, value: { subject: "", body: "", diff: "" } };
  });
  ipcMain.handle("git-working", (_e, key: string) => {
    const cwd = gitCwd(key);
    return cwd
      ? gitWorkingDiff(cwd)
      : { ...noFolder, value: { diff: "", untracked: [], files: 0 } };
  });
  ipcMain.handle("save-pasted-image", (_e, bytes: Uint8Array, ext: string) => {
    if (!["png", "jpg", "gif", "webp"].includes(ext))
      throw new Error("unsupported image type");
    return savePastedImage(
      path.join(userData, "pasted-images"),
      bytes,
      ext as "png" | "jpg" | "gif" | "webp",
      Date.now(),
    );
  });
  ipcMain.handle("pty-input", (_e, id: string, data: string) => {
    // read once: the key that answers the menu closes it below
    const menuOpen = orchestrator.resumeMenuOpen(id);
    // a session asking, blocked or on its resume menu shows a picker, where a
    // key is a choice
    const picker = promptOpen(id) || menuOpen;
    if (pendingInput.note(id, data, picker)) send("user-submitted", id);
    const written = ptyManager.write(id, data);
    if (id === mainAgent.id) nudgeGate.statusChanged();
    if (written) {
      activityClock.typed(id, data);
      const keyed = status.promptKeyed(id, data, Date.now());
      pushStatus(keyed);
      antigravityTerminal.keyed(id, data, keyed);
      orchestrator.resumeMenuKeyed(id, data);
      if (!menuOpen) {
        // Ctrl+C cancels a picker as Esc does
        const cancels = data === "\x1b" || data === "\x03";
        if (cancels || !data.startsWith("\x1b")) endRestoredAsk(id);
        // other keys leave a live question: the panel's own answers arrive here
        // page by page
        if (cancels) openAsks.escaped(id);
      }
    }
    // typed text or Esc answers or abandons the question; an escape sequence
    // (arrows) only moves the picker
    if (data === "\x1b" || !data.startsWith("\x1b")) askHold.drop(id);
    return written;
  });
  ipcMain.on("voice-on", (_e, on: boolean) => {
    voiceOn = on === true;
  });
  ipcMain.on("draft-state", (_e, key: string, has: boolean) => {
    if (has) drafted.add(String(key));
    else drafted.delete(String(key));
    activityClock.touch(String(key));
  });
  ipcMain.on("ask-skip", (_e, key: unknown) => {
    if (typeof key !== "string") return;
    openAsks.ended(key);
    pushStatus(status.skipQuestion(key));
  });
  const askReply = createAskReply({
    restoredAsk,
    isBlocked: (key) =>
      pendingInput.has(key) ||
      drafted.has(key) ||
      orchestrator.resumeMenuOpen(key),
    expectSubmit: (key) => submitWait.expect(key),
    type: (key, text) => submitPrompt(writePrompt, key, text),
    canPressEnter,
    pressEnter: (key) => writePrompt(key, "\r"),
  });
  ipcMain.handle("ask-reply", (_e, key: unknown, text: unknown) =>
    typeof key === "string" && typeof text === "string"
      ? askReply(key, text)
      : "no-terminal",
  );
  ipcMain.on("inbox-dismiss", (_e, id: unknown) => {
    if (typeof id === "string") pushStatus(status.dismiss(id));
  });
  ipcMain.on("ask-shown", (_e, key: unknown, ts: unknown) => {
    if (
      typeof key === "string" &&
      typeof ts === "number" &&
      Number.isFinite(ts)
    )
      askHold.shown(key, ts);
  });
  ipcMain.handle(
    "has-unsent-input",
    (_e, key: string) =>
      pendingInput.has(String(key)) || drafted.has(String(key)),
  );
  ipcMain.on("pty-resize", (_e, id: string, cols: number, rows: number) =>
    ptyManager.resize(id, cols, rows),
  );

  // The main agent owns the fleet watch and the voice, so it has to be running
  // before any delegate can finish. It is the only session every boot starts;
  // project terminals launch by hand, or resume after a recent close (below).
  let todosWatcher: FSWatcher | undefined;
  const graphRefresh = createGraphRefresh({
    workspaces,
    cache: graphs,
    fingerprintOf,
    loadGraph,
    onReload: (ws, graph) => {
      symbolGraphs.delete(ws.id);
      void dropSnapshot(ws.id);
      send("graph-changed", ws.id, graph);
    },
  });
  // starts before the watcher exists, so it notes the indexes as they are
  // before any registry change is handled
  const graphsSeeded = graphRefresh.seed();
  // A repo indexed while the app is open lands in the GitNexus registry; a
  // missing, deleted or unparseable registry leaves the live list untouched.
  const registryWatcher: FSWatcher = watch(
    path.join(os.homedir(), ".gitnexus", "registry.json"),
    { ignoreInitial: true, awaitWriteFinish: { stabilityThreshold: 300 } },
  );
  // one at a time, so an older registry or graph never replaces a newer one
  const reloadWorkspaces = serial(async () => {
    try {
      await graphsSeeded;
      const registry = JSON.parse(
        await fs.readFile(
          path.join(os.homedir(), ".gitnexus", "registry.json"),
          "utf8",
        ),
      );
      if (!Array.isArray(registry)) return;
      const fresh = await loadWorkspaces(rootPath, extraPaths, registry);
      if (
        reconcileWorkspaces(
          workspaces,
          fresh,
          (id) =>
            sessions.forWorkspace(id).length > 0 ||
            sessions.reserved(id).length > 0,
        )
      )
        send("workspaces-changed", undefined);
      await graphRefresh.refresh();
    } catch (err) {
      console.error(err);
    }
  });
  registryWatcher
    .on("add", reloadWorkspaces)
    .on("change", reloadWorkspaces)
    .on("error", (err) => console.error("[jarvis] registry watcher:", err));
  await installPipelineRules(
    path.join(hookDir, "pipeline-rules.md"),
    pipelineRulesTarget(os.homedir()),
  );
  // Project sessions live at the last close come back if the app reopens
  // within the window. Read before the first heartbeat overwrites the file.
  const savedSessions = await readSavedSessions(userData);
  const bootedAt = Date.now();
  const toResume = sessionsToResume(
    savedSessions,
    bootedAt,
    (id) => workspaces.find((w) => w.id === id)?.rootPath,
  );
  // a question comes back only with the conversation that asked it
  openAsks.retain((key, p) => {
    if (key === mainAgent.id) return closedRecently(savedSessions, bootedAt);
    const saved = toResume[key];
    return (
      saved?.sessionId === p.sessionId && agentById(saved.agent).id === "claude"
    );
  });
  // never awaited: the window loads only after every launch below
  const restoreQuestion = (
    workspaceId: string,
    key: string,
    settled: Promise<unknown>,
    menuLikely: boolean,
  ): void => {
    restoreAsk({
      ready: Promise.all([settled, rendererListens]),
      menuLikely: () => Promise.resolve(menuLikely),
      menuAnswered: async () => {
        await orchestrator.askResumeMenu(workspaceId, key);
        await waitQuiet(
          () => Date.now() - (lastOutputAt.get(key) ?? -Infinity),
          SETTLE_MS,
          LAUNCH_SETTLE_DEADLINE_MS,
        );
      },
      current: () => restoredAsk(key),
      // past the hold, which would announce it to the main agent again
      show: (p) => {
        pushStatus(status.restoreQuestion(key));
        send("ask", p);
      },
    }).catch((err) =>
      console.error(`[jarvis] ${key}: question not restored:`, err),
    );
  };
  try {
    const guideRewritten = await ensureMainAgent(mainAgent.rootPath);
    // The folder exists now. Watching the folder, not the file, sees TODO.md
    // appear for the first time as well as every later write by either side.
    todosWatcher = watch(mainAgent.rootPath, {
      depth: 0,
      ignoreInitial: true,
      // writeFile truncates before it writes; a read in that gap pushes an
      // empty list and the panel flickers
      awaitWriteFinish: { stabilityThreshold: 100, pollInterval: 25 },
    }).on("all", (_event, changed) => {
      if (path.basename(changed) !== "TODO.md") return;
      todoStore
        .list()
        .then((list) => send("todos", list))
        .catch(console.error);
    });
    await claudeAdapter.prepare({
      cwd: mainAgent.rootPath,
      ws: mainAgent,
      forwardPath,
      mcpPath,
      hooksRoot,
    });
    await writePeerConfig(peerConfigPath, path.join(hookDir, "peer.mjs"));
    // a fresh install has no conversation to continue, and no history to brief
    const hasHistory = await hasTranscript(
      transcriptDir(os.homedir(), mainAgent.rootPath),
    );
    // a resumed conversation keeps the guide it loaded, so a rewrite starts fresh
    const resume = hasHistory && !guideRewritten;
    // before the main agent and the restored sessions start their MCP servers,
    // so none of them holds a file the update replaces
    await dailyMcpUpdate({
      userData,
      today: todayLocal(),
      resolve: async () =>
        resolveTargets(
          await mcpCommands(os.homedir(), readTextOrNull),
          await targetPaths(runProgram),
          readTextOrNull,
          listDirectory,
        ),
      update: (targets) =>
        updateMcpServers(targets, {
          run: runProgram,
          commandLines: runningCommandLines,
          now: Date.now,
          readText: readTextOrNull,
          listDir: listDirectory,
        }),
      show: showMcpNote,
    });
    const briefing = await readBriefing(userData);
    const notesDir = briefing.notesDir;
    // the vault workspace reads the note; without one there is no one to ask
    const briefTo = workspaces.find(
      (w) => w.kind === "vault" && !w.isSelf && !w.isScratch,
    );
    // lastBriefed is the briefing's own record, not a transcript mtime: an
    // mtime gate is cancelled by any overnight write, and the morning
    // briefing would silently never fire.
    const due =
      notesDir !== null &&
      briefTo !== undefined &&
      hasHistory &&
      briefing.lastBriefed !== todayLocal() &&
      new Date().getHours() >= BRIEF_AFTER_HOUR;
    // --continue picks the newest conversation, so a question from another one
    // stays behind; both reads come before the launch adds to the transcript
    const newest = resume
      ? await newestTranscript(transcriptDir(os.homedir(), mainAgent.rootPath))
      : null;
    const mainAsk = openAsks.get(mainAgent.id);
    if (!newest || path.basename(newest, ".jsonl") !== mainAsk?.sessionId)
      openAsks.ended(mainAgent.id);
    const mainMenuLikely =
      openAsks.isRestored(mainAgent.id) && mainAsk
        ? await menuLikelyIn(mainAgent.rootPath, mainAsk.sessionId)
        : false;
    // registered before the launch so the first chunk starts the timer; a
    // session still busy at the deadline skips the day rather than typing
    // over it
    // the settle wait also gates the unread-finish nudge, so it runs when no
    // briefing is due too
    const settled = settle.wait(mainAgent.id, SETTLE_DEADLINE_MS);
    // the pull runs during the settle wait, so the launch never waits on the
    // network; the note is picked only once the vault is as fresh as it gets
    const pulled = due && notesDir ? pullNotes(notesDir) : Promise.resolve();
    // placeholder geometry — the terminal panel resizes the pty the moment it
    // attaches, so this size never reaches the screen
    ptyManager.launch(
      mainAgent.id,
      mainAgent.rootPath,
      80,
      24,
      false,
      MAIN_AGENT_MODEL,
      resume,
      (await userStatusLine(os.homedir(), mainAgent.rootPath)) ?? undefined,
      undefined,
      MAIN_AGENT_ENV,
    );
    if (resume) void followNewest(mainAgent.id, mainAgent.rootPath);
    pushStatus(status.ptyLaunched(mainAgent.id, Date.now()));
    if (openAsks.isRestored(mainAgent.id))
      restoreQuestion(mainAgent.id, mainAgent.id, settled, mainMenuLikely);
    const briefOnBoot = async (): Promise<void> => {
      if (!due || !notesDir || !briefTo) return;
      const notes = await latestNotes(notesDir);
      if (notes.length === 0) return;
      const nudge = dailyBriefNudge(
        notes,
        briefTo.name,
        sessionTailPath(hookDir),
        briefing.distillDir
          ? {
              distillDir: briefing.distillDir,
              notesDir,
              yesterday: yesterdayLocal(),
            }
          : undefined,
      );
      const write = (data: string) => ptyManager.write(mainAgent.id, data);
      const outcome = new Promise<boolean>((resolve) => {
        onMainPrompt = (prompt) => {
          onMainPrompt = null;
          resolve(prompt.startsWith("Daily briefing."));
        };
      });
      const landed = await deliverBriefing({
        type: () => typeNudge(write, nudge),
        msSinceOutput: () =>
          Date.now() - (lastOutputAt.get(mainAgent.id) ?? -Infinity),
        hooksHeard: () => hooksHeardFrom.has(mainAgent.id),
        // typeNudge clears the composer, so half-typed text holds the briefing
        promptOpen: () => mainWaits() || pendingInput.has(mainAgent.id),
        outcome,
      });
      onMainPrompt = null;
      // unconfirmed leaves the day unstamped, so the next boot briefs again
      if (!landed) return;
      // re-read: the folder may have been picked since boot
      void readBriefing(userData)
        .then((b) =>
          writeBriefing(userData, { ...b, lastBriefed: todayLocal() }),
        )
        .catch(console.error);
    };
    // finishes saved by the last run wait for a first turn to start; the
    // briefing, when due, goes first so the nudge never types over it
    void Promise.all([settled, pulled]).then(async ([ready]) => {
      if (!ready) return;
      await briefThenNudge(briefOnBoot, () => orchestrator.nudgeIfQueued());
    });
  } catch (err) {
    // no claude on PATH, node-pty failed to load, or the folder could not be
    // created. There is no terminal open yet to print into, so the console is
    // the only place to say it.
    console.error("[jarvis] main agent failed to launch:", err);
    openAsks.ended(mainAgent.id);
  }

  // Worktrees no session will reopen are removed in the background; folders of
  // restoring and live sessions are kept
  const restoring = new Set(
    Object.values(toResume).map((saved) => normalizeId(saved.cwd)),
  );
  for (const ws of workspaces) {
    if (ws.isSelf || ws.kind !== "code") continue;
    // read at each removal, so a session opened during the sweep keeps its folder
    const isInUse = (folder: string) => {
      const id = normalizeId(folder);
      return (
        restoring.has(id) ||
        sessions.forWorkspace(ws.id).some((s) => normalizeId(s.cwd) === id) ||
        sessions
          .reserved(ws.id)
          .some((r) => normalizeId(worktreePath(ws.rootPath, r.label)) === id)
      );
    };
    void isGitRepo(ws.rootPath)
      .then((isRepo) => (isRepo ? sweepWorktrees(ws.rootPath, isInUse) : null))
      .then((swept) => {
        for (const folder of swept?.removed ?? [])
          console.log("[jarvis] swept worktree", folder);
        for (const { path: folder, reason } of swept?.kept ?? [])
          console.log("[jarvis] kept worktree", folder, "-", reason);
      })
      .catch((err) => console.error("[jarvis] worktree sweep failed:", err));
  }
  const saveSessions = () => {
    const live: Record<string, SavedSession> = {};
    const rows = pipelines.snapshot();
    for (const key of ptyManager.keys()) {
      if (key === mainAgent.id) continue;
      const info = sessions.get(key);
      const sid = status.sessionId(key) || resumedWith.get(key);
      const row = rows.find((r) => r.sessionKey === key);
      const review = sid ? reviews.saved(key, sid) : undefined;
      const entry = savedSessionOf(info, sid, row, review);
      if (entry) live[key] = entry;
    }
    writeSavedSessions(userData, live, Date.now());
  };
  const heartbeat = setInterval(saveSessions, HEARTBEAT_MS);
  // the terminal's defaults (Opus, Claude with permissions on; Antigravity with
  // its bypass unless read-only, and Codex with its bypass unless read-only or
  // limited by the Codex sandbox setting), as jarvis_launch uses.
  // A session with no id, or whose transcript is gone, is left for a manual
  // launch rather than started fresh. Scratch comes back by the same rule: only
  // when it was live at the last close.
  const workspaceIds = workspaces.map((w) => w.id);
  for (const [key, saved] of Object.entries(toResume)) {
    const { workspaceId } = parseSessionKey(key, workspaceIds);
    const ws = workspaces.find((w) => w.id === workspaceId && !w.isSelf);
    if (!ws) {
      openAsks.ended(key);
      continue;
    }
    const adapter = agentById(saved.agent);
    // transcripts are filed by folder, so a worktree session's is its own
    const dir = transcriptDir(os.homedir(), saved.cwd);
    if (
      adapter.id === "claude" &&
      !(await hasSessionTranscript(dir, saved.sessionId))
    ) {
      openAsks.ended(key);
      continue;
    }
    // both come before the launch: a resume can add a fresh line that hides
    // the session's age, and output before the wait starts no timer
    const menuLikely =
      openAsks.isRestored(key) &&
      (await menuLikelyIn(saved.cwd, saved.sessionId));
    const settled = openAsks.isRestored(key)
      ? settle.wait(key, LAUNCH_SETTLE_DEADLINE_MS)
      : null;
    resumedWith.set(key, saved.sessionId);
    void launchSession(ws, {
      label: saved.label,
      cols: 80,
      rows: 24,
      dangerous: false,
      ...(adapter.id === "claude" ? { model: saved.model ?? "opus" } : {}),
      resumeId: saved.sessionId,
      agent: saved.agent,
    })
      .then((r) => {
        if (!r.ok) openAsks.ended(key);
        else if (settled) restoreQuestion(ws.id, key, settled, menuLikely);
        if (r.ok && adapter.id === "codex")
          codexResumes.set(key, { ws, label: saved.label, at: Date.now() });
        // a tab already reporting another session has moved past the saved row
        const current = status.sessionId(key);
        const sameSession = r.ok && (!current || current === saved.sessionId);
        if (sameSession && saved.review)
          reviews.restore(key, saved.sessionId, saved.review);
        if (sameSession && saved.pipeline)
          pushPipelines(
            pipelines.restore(
              {
                ...saved.pipeline,
                sessionKey: key,
                workspaceId: ws.id,
                sessionId: saved.sessionId,
              },
              Date.now(),
            ),
          );
      })
      .catch((err) => {
        console.error(`[jarvis] ${key}: restore failed:`, err);
        openAsks.ended(key);
      });
  }

  app.on("before-quit", () => {
    clearInterval(heartbeat);
    // before killAll, while every pty still counts as live
    saveSessions();
    // ponytail: a crash or kill skips this, so those sessions are not offered
    for (const key of ptyManager.keys())
      if (key !== mainAgent.id) rememberClosed(key);
    // the report of cut-off task details is written while the app still runs
    taskDetails.stop();
    feed.stopAll();
    ptyManager.killAll();
    void todosWatcher?.close();
    void registryWatcher.close();
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    win.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
});

app.on("window-all-closed", () => app.quit());
