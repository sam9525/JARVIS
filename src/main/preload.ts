import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { ReviewResult } from "../shared/review";
import type { ScreenEntry } from "../shared/screen-types";
import type {
  CardLayout,
  LineChanges,
  Pipeline,
  Settings,
  StatusLineView,
  StoredSnapshot,
  TodoChart,
  TodoList,
  TodoOp,
  TodoOpResult,
  TodoProposal,
  ToolEvent,
  VaultGraph,
  Workspace,
  WorkspaceStatus,
} from "../shared/types";
import type { AskPrompt } from "./ask-mapper";
import type { AskReplyResult } from "./ask-reply";
import type { TtsOption } from "./tts";
import type { PeerCompany } from "./peer-models-store";
import type { PeerModelEntry } from "./peer-model-lists";
import type { SlashCommand } from "./slash-commands";
import type { TranscriptSummary } from "./transcript-list";
import type { RunningSubagent } from "./subagent-watch";
import type { CommitSummary, GitResult } from "./git-history";

// Every subscription hands back its own disposer. Without one, a second mount
// (StrictMode, or any remount) silently doubles the listener.
function subscribe<A extends unknown[]>(
  channel: string,
  cb: (...args: A) => void,
): () => void {
  const handler = (_e: unknown, ...args: unknown[]) => cb(...(args as A));
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

const api = {
  getWorkspaces: (): Promise<Workspace[]> =>
    ipcRenderer.invoke("get-workspaces"),
  getGraph: (workspaceId: string): Promise<VaultGraph> =>
    ipcRenderer.invoke("get-graph", workspaceId),
  getCardSnapshots: (): Promise<StoredSnapshot[]> =>
    ipcRenderer.invoke("get-card-snapshots"),
  saveCardSnapshot: (
    id: string,
    body: { look: string; layout: CardLayout; fingerprint?: string },
  ): Promise<boolean> => ipcRenderer.invoke("save-card-snapshot", id, body),
  getSymbolGraph: (workspaceId: string): Promise<VaultGraph> =>
    ipcRenderer.invoke("get-symbol-graph", workspaceId),
  onGraph: (cb: (g: VaultGraph) => void) =>
    subscribe<[VaultGraph]>("graph", cb),
  onGraphChanged: (cb: (id: string, g: VaultGraph) => void) =>
    subscribe<[string, VaultGraph]>("graph-changed", cb),
  onWorkspacesChanged: (cb: () => void) =>
    subscribe<[]>("workspaces-changed", cb),
  onToolEvent: (cb: (e: ToolEvent) => void) =>
    subscribe<[ToolEvent]>("tool-event", cb),
  getPipelines: (): Promise<Pipeline[]> => ipcRenderer.invoke("get-pipelines"),
  onPipelines: (cb: (p: Pipeline[]) => void) =>
    subscribe<[Pipeline[]]>("pipelines", cb),
  getReview: (key: string): Promise<ReviewResult> =>
    ipcRenderer.invoke("get-review", key),
  onStatus: (cb: (s: WorkspaceStatus[]) => void) =>
    subscribe<[WorkspaceStatus[]]>("status", cb),
  onAsk: (cb: (p: AskPrompt) => void) => subscribe<[AskPrompt]>("ask", cb),
  // jarvis_say → main → here. The renderer owns playback, so both mouths and
  // the dedupe against the turn-end message live in one place.
  onSay: (cb: (text: string) => void) => subscribe<[string]>("tts-say", cb),
  // jarvis_preview → main → here: an absolute path for the preview panel
  onPreviewPath: (cb: (path: string) => void) =>
    subscribe<[string]>("preview-path", cb),
  onOpenTab: (cb: (workspaceId: string, sessionKey: string) => void) =>
    subscribe<[string, string]>("open-tab", cb),
  // TODO.md: read, one op at a time, a push on every write, and the agent's
  // jarvis_todos asking the panel to open
  getTodos: (): Promise<TodoList> => ipcRenderer.invoke("get-todos"),
  todoOp: (op: TodoOp): Promise<TodoOpResult> =>
    ipcRenderer.invoke("todo-op", op),
  onTodos: (cb: (l: TodoList) => void) => subscribe<[TodoList]>("todos", cb),
  onShowTodos: (cb: () => void) => subscribe<[]>("show-todos", cb),
  // the daily MCP server update's one line, or null once there is nothing to say
  getMcpUpdate: (): Promise<string | null> =>
    ipcRenderer.invoke("get-mcp-update"),
  onMcpUpdate: (cb: (note: string | null) => void) =>
    subscribe<[string | null]>("mcp-update", cb),
  // tasks a session proposed through jarvis_todo_add, waiting on the user
  getTodoProposals: (): Promise<TodoProposal[]> =>
    ipcRenderer.invoke("get-todo-proposals"),
  answerTodoProposal: (id: string, accept: boolean): Promise<TodoOpResult> =>
    ipcRenderer.invoke("todo-proposal-answer", id, accept),
  onTodoProposals: (cb: (list: TodoProposal[], added: string[]) => void) =>
    subscribe<[TodoProposal[], string[]]>("todo-proposals", cb),
  // the start order and task sizes a session saved through jarvis_todo_chart
  getTodoChart: (): Promise<TodoChart> => ipcRenderer.invoke("get-todo-chart"),
  onTodoChart: (cb: (c: TodoChart) => void) =>
    subscribe<[TodoChart]>("todo-chart", cb),
  readNote: (workspaceId: string, nodeId: string): Promise<string | null> =>
    ipcRenderer.invoke("read-note", workspaceId, nodeId),
  readFile: (path: string): Promise<string | null> =>
    ipcRenderer.invoke("read-file", path),
  lineChanges: (workspaceId: string, nodeId: string): Promise<LineChanges> =>
    ipcRenderer.invoke("line-changes", workspaceId, nodeId),
  getAutoAnswer: (): Promise<boolean> => ipcRenderer.invoke("get-auto-answer"),
  setAutoAnswer: (on: boolean): Promise<boolean> =>
    ipcRenderer.invoke("set-auto-answer", on),
  onAutoAnswer: (cb: (on: boolean) => void) =>
    subscribe<[boolean]>("auto-answer", cb),
  getSettings: (): Promise<Settings> => ipcRenderer.invoke("get-settings"),
  setSettings: (s: Settings): Promise<void> =>
    ipcRenderer.invoke("set-settings", s),
  rescan: (workspaceId: string): Promise<VaultGraph> =>
    ipcRenderer.invoke("rescan", workspaceId),
  addProject: (): Promise<Workspace[]> => ipcRenderer.invoke("add-project"),
  indexProject: (
    workspaceId: string,
  ): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke("index-project", workspaceId),
  staleReindexCommand: (workspaceId: string): Promise<string | null> =>
    ipcRenderer.invoke("stale-reindex-command", workspaceId),
  // label "main" is the main-folder session; null opens the next numbered
  // one.
  ptyLaunch: (
    workspaceId: string,
    label: string | null,
    cols: number,
    rows: number,
    dangerous = false,
    model?: string,
    agent?: string,
  ): Promise<{
    ok: boolean;
    hooksOk: boolean;
    key?: string;
    label?: string;
    worktree?: string;
    error?: string;
  }> =>
    ipcRenderer.invoke(
      "pty-launch",
      workspaceId,
      label,
      cols,
      rows,
      dangerous,
      model,
      agent,
    ),
  // `kept` names a worktree folder left on disk, and why; `damaged` names a
  // link target that lost entries during the removal
  ptyClose: (
    key: string,
    force?: boolean,
  ): Promise<{
    ok: boolean;
    kept?: string;
    dirty?: string;
    damaged?: string;
  }> => ipcRenderer.invoke("pty-close", key, force),
  // returns whether a live PTY took the write, so a caller that is not a
  // keyboard (voice) can report a send into a dead session
  ptyInput: (key: string, data: string): Promise<boolean> =>
    ipcRenderer.invoke("pty-input", key, data),
  setVoiceOn: (on: boolean): void => {
    ipcRenderer.send("voice-on", on);
  },
  draftState: (key: string, has: boolean): void => {
    ipcRenderer.send("draft-state", key, has);
  },
  // main holds restored questions until the renderer listens for them
  askReady: (): void => {
    ipcRenderer.send("ask-ready");
  },
  askReply: (key: string, text: string): Promise<AskReplyResult> =>
    ipcRenderer.invoke("ask-reply", key, text),
  askSkip: (key: string): void => {
    ipcRenderer.send("ask-skip", key);
  },
  dismissInbox: (workspaceId: string): void => {
    ipcRenderer.send("inbox-dismiss", workspaceId);
  },
  askShown: (sessionKey: string, ts: number): void => {
    ipcRenderer.send("ask-shown", sessionKey, ts);
  },
  hasUnsentInput: (key: string): Promise<boolean> =>
    ipcRenderer.invoke("has-unsent-input", key),
  ptyResize: (key: string, cols: number, rows: number): void => {
    ipcRenderer.send("pty-resize", key, cols, rows);
  },
  // the key never crosses this bridge — main reads it from .env
  ttsSpeak: (text: string): Promise<Uint8Array<ArrayBuffer> | null> =>
    ipcRenderer.invoke("tts-speak", text),
  ttsVoices: (): Promise<TtsOption[]> => ipcRenderer.invoke("tts-voices"),
  // head models: names in, bytes out — the renderer never sees a disk path
  listHeadModels: (): Promise<string[]> =>
    ipcRenderer.invoke("list-head-models"),
  readHeadModel: (name: string): Promise<Uint8Array | null> =>
    ipcRenderer.invoke("read-head-model", name),
  // `{}` is a cancelled dialog; `error` is a refusal worth showing.
  pickHeadModel: (): Promise<{ name?: string; error?: string }> =>
    ipcRenderer.invoke("pick-head-model"),
  // the daily briefing's notes folder: a path in, a path out — null is off
  getNotesDir: (): Promise<string | null> =>
    ipcRenderer.invoke("get-notes-dir"),
  pickNotesDir: (): Promise<string | null> =>
    ipcRenderer.invoke("pick-notes-dir"),
  clearNotesDir: (): Promise<string | null> =>
    ipcRenderer.invoke("clear-notes-dir"),
  // the review peer's model per company: the first call answers from the saved
  // lists so the page shows at once, the second fetches one company's list
  getPeerModels: (): Promise<Record<PeerCompany, PeerModelEntry>> =>
    ipcRenderer.invoke("get-peer-models"),
  refreshPeerModel: (
    company: PeerCompany,
  ): Promise<PeerModelEntry | { error: string }> =>
    ipcRenderer.invoke("refresh-peer-model", company),
  setPeerModel: (
    company: PeerCompany,
    model: string,
  ): Promise<{ error?: string }> =>
    ipcRenderer.invoke("set-peer-model", company, model),
  ttsModels: (): Promise<TtsOption[]> => ipcRenderer.invoke("tts-models"),
  // the session screen's data: transcript entries (reset = replace, else
  // append), the status line, and a prompt having been submitted
  getTranscript: (key: string): Promise<ScreenEntry[]> =>
    ipcRenderer.invoke("get-transcript", key),
  onTranscript: (
    cb: (key: string, entries: ScreenEntry[], reset: boolean) => void,
  ) => subscribe<[string, ScreenEntry[], boolean]>("transcript", cb),
  getStatusLine: (key: string): Promise<StatusLineView | null> =>
    ipcRenderer.invoke("get-statusline", key),
  // null: the session closed or exited, so its status line is gone
  onStatusLine: (cb: (key: string, view: StatusLineView | null) => void) =>
    subscribe<[string, StatusLineView | null]>("statusline", cb),
  // a session's running subagents; an empty list clears them
  onSubagents: (cb: (key: string, list: RunningSubagent[]) => void) =>
    subscribe<[string, RunningSubagent[]]>("subagents", cb),
  onPromptSubmitted: (cb: (key: string) => void) =>
    subscribe<[string]>("prompt-submitted", cb),
  onUserSubmitted: (cb: (key: string) => void) =>
    subscribe<[string]>("user-submitted", cb),
  listTranscripts: (key: string): Promise<TranscriptSummary[]> =>
    ipcRenderer.invoke("list-transcripts", key),
  listCommands: (key: string): Promise<SlashCommand[]> =>
    ipcRenderer.invoke("list-commands", key),
  gitLog: (
    key: string,
    opts: { limit: number; since?: number; allBranches?: boolean },
  ): Promise<GitResult<{ branch: string; commits: CommitSummary[] }>> =>
    ipcRenderer.invoke("git-log", key, opts),
  gitShow: (
    key: string,
    hash: string,
  ): Promise<GitResult<{ subject: string; body: string; diff: string }>> =>
    ipcRenderer.invoke("git-show", key, hash),
  gitWorking: (
    key: string,
  ): Promise<GitResult<{ diff: string; untracked: string[]; files: number }>> =>
    ipcRenderer.invoke("git-working", key),
  savePastedImage: (
    bytes: Uint8Array,
    ext: "png" | "jpg" | "gif" | "webp",
  ): Promise<string> => ipcRenderer.invoke("save-pasted-image", bytes, ext),
  // "" when the file has no path on disk (e.g. dragged from a browser)
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  onPtyData: (cb: (key: string, data: string) => void) =>
    subscribe<[string, string]>("pty-data", cb),
  onPtyExit: (cb: (key: string, exitCode: number) => void) =>
    subscribe<[string, number]>("pty-exit", cb),
};

contextBridge.exposeInMainWorld("jarvis", api);

export type JarvisApi = typeof api;
