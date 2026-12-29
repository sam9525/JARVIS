import {
  cleanLabel,
  MAIN_LABEL,
  parseSessionKey,
  sessionKey,
  shownName,
} from "../shared/session-key";
import type {
  AgentId,
  StatusKind,
  TurnEnd,
  Workspace,
  WorkspaceKind,
  WorkspaceStatus,
} from "../shared/types";
import type { ApprovedGate } from "./auto-approvals";
import { AGENT_LABELS } from "../shared/agent-labels";
import { spokenOptions } from "../shared/spoken-options";
import {
  TRUST_HEADER,
  TRUST_NO,
  TRUST_YES,
  trustQuestion,
} from "../shared/trust-header";
import { agentById, type TrustLaunch } from "./agents";
import type { TrustWrite } from "./agents/antigravity-trust-root";
import { CLAUDE_MODELS } from "./agents/claude";
import type { ReadyState } from "./agents/ready-gate";
import type { AskPrompt } from "./ask-mapper";
import type { ClosedSession } from "./closed-sessions";
import { commandWord } from "./command-wait";
import { LAUNCH_SETTLE_DEADLINE_MS, SETTLE_MS } from "./main-agent";
import { PASTE_END, PASTE_START } from "./pending-input";
import { readTextFile } from "./read-file";
import type { SessionInfo } from "./sessions";
import { confirmSubmit } from "./submit-confirm";
import { countedTabs } from "./tab-limit";
import { topicWord } from "./transcript-title";

// The orchestrator feature's logic, pure over injected deps — no HTTP, no
// Electron. http-listener exposes it on /orchestrate/*; index.ts wires the
// real workspaces/status/pty in. Every PTY call takes a session key.
export interface OrchestrateDeps {
  // finishes the last run left unread
  initialQueue?: Finish[];
  // called with the whole queue after every change to it
  saveQueue?: (list: Finish[]) => void;
  getWorkspaces: () => Workspace[];
  snapshot: () => WorkspaceStatus[];
  // every session JARVIS launched for the workspace and has not closed,
  // live or exited
  sessionsOf: (workspaceId: string) => SessionInfo[];
  // closed sessions of the workspace whose transcript can still be resumed
  closedOf: (workspaceId: string) => ClosedSession[];
  hasPty: (key: string) => boolean;
  // true while the user has typed into the session's terminal and not sent it
  hasPendingInput: (key: string) => boolean;
  hasDraft: (key: string) => boolean;
  write: (key: string, data: string) => boolean;
  // the launch the tab bar's `+` makes; no label means the next free number.
  // resumeId continues that Claude conversation instead of starting empty;
  // no agent means Claude
  launch: (
    ws: Workspace,
    label: string | undefined,
    resumeId?: string,
    agent?: AgentId,
    tab?: TabOptions,
    // a Claude alias; absent means the launch's own default
    model?: string,
    // the label names a new session: a taken word becomes word-2, word-3…
    unique?: boolean,
  ) => Promise<{
    ok: boolean;
    key?: string;
    label?: string;
    worktree?: string;
    error?: string;
  }>;
  // ends the session; `kept` names a worktree left on disk and why. `against`,
  // a commit sha, replaces the start point the worktree's commits must be in
  close: (
    key: string,
    against?: string,
  ) => Promise<{ ok: boolean; kept?: string; damaged?: string }>;
  // Claude Code's own record of the folder-trust prompt; null = unreadable
  isTrusted: (folder: string) => Promise<boolean | null>;
  // the agent's own trust list for the folder; null = the agent keeps none
  agentTrusted: (
    agent: AgentId | undefined,
    cwd: string,
    launch: TrustLaunch,
  ) => Promise<boolean | null>;
  // adds the repo root to the agent's own trust list; null = the agent keeps none
  trustRoot: (
    agent: AgentId | undefined,
    root: string,
  ) => Promise<TrustWrite | null>;
  // resolves once the session's TUI has stopped painting (or a deadline passed)
  waitQuiet: (key: string) => Promise<boolean>;
  // ms since the PTY last printed anything; Infinity = no output seen
  msSinceOutput: (key: string) => number;
  // a non-Claude session's gate state; undefined for a Claude session
  readyState: (key: string) => ReadyState | undefined;
  markDelegated: (key: string, by: string) => void;
  // pins the tab's topic so the session's own title cannot replace it
  nameSession: (key: string, word: string) => void;
  // false = no renderer listening; say() reports that rather than going silent
  say: (text: string) => boolean;
  // whether the renderer's voice is on; the renderer only speaks while it is
  voiceOn: () => boolean;
  // false = no renderer listening; preview() reports that rather than going silent
  previewPath: (path: string) => boolean;
  // types the nudge naming the workspace and tab into the main agent's own
  // session, so a finish reaches it without anyone having parked on jarvis_watch first
  nudgeMain: (workspace: string, tab: string) => void;
  // registers before the write; true when the transcript shows the command ran
  waitCommand: (key: string, word: string) => Promise<boolean>;
  // registers before the write; null when this session cannot confirm a
  // submit, else resolves true on its UserPromptSubmit hook
  waitSubmit: (key: string) => Promise<boolean> | null;
  // registers at the call; true on the first hook, false on exit or close
  waitStarted: (key: string) => Promise<boolean>;
  noteDelivered: (key: string) => void;
  // shows or (no questions) clears the question panel for a session
  ask: (prompt: AskPrompt) => void;
  // whether resuming this transcript likely opens Claude Code's resume menu
  resumeMenuLikely: (key: string, resumeId: string) => Promise<boolean>;
  // the most tabs a workspace may hold before a new one is refused
  maxTabs: () => Promise<number>;
  // whether the worktree at cwd holds nothing its repo's start point lacks
  worktreeMerged: (rootPath: string, cwd: string) => Promise<boolean>;
}

const ESC = "\x1b";

// "/model <name>" in a conversation with history stops on Claude Code's own
// "Switch model?" confirm, which no hook reports. A transcript that stays
// silent this long after the write is read as that confirm being open.
export const MODEL_CONFIRM_MS = 1500;

// A delegate that has sat idle (or closed) this long after a send, with no
// finish published, is reported to the main agent as gone quiet.
export const QUIET_MS = 10 * 60 * 1000;

// one jarvis_list row per live session, or one per workspace that has none
export interface FleetEntry {
  name: string;
  // a read-only review peer: the label of the session that opened it
  peerOf?: string;
  session: string; // "" when the workspace has no live session
  worktree: string; // "" when the session shares the workspace folder
  topic: string; // "" when the session has none
  kind: WorkspaceKind;
  status: StatusKind;
  call: string;
  message: string;
  live: boolean;
  delegatedBy: string;
  agent: AgentId;
  // a Claude session's model alias; absent for another agent
  model?: string;
  ended?: TurnEnd;
  error?: string;
  // a session that has closed and can be resumed with jarvis_launch
  closed?: true;
  closedAt?: string;
}

export type SayResult = { ok: true; muted: boolean } | Failure;
export type SendResult =
  { ok: true; note?: string } | { ok: false; error: string };
type Failure = { ok: false; error: string };
// a new session left open on its agent's trust question, named so the caller
// can point the user at its tab
type TrustRefusal = Failure & { session: string; worktree?: string };
// a new tab refused because the workspace holds its limit of counted tabs
type TabLimitRefusal = Failure & {
  atLimit: true;
  limit: number;
  labels: string[];
};

/** `trustPrompt` is the folder a new session is asking the user to trust —
 * a send before jarvis_trust answers it would land on that prompt. */
export type DeliveredResult =
  | {
      ok: true;
      session?: string;
      worktree?: string;
      trustPrompt?: string;
      // set for a slash command: false = the wait ran out before it showed
      finished?: boolean;
      // set for a confirmed prompt: false = no submit hook arrived after the retries
      submitted?: boolean;
    }
  | Failure
  | TrustRefusal
  | TabLimitRefusal;

export type LaunchResult =
  | {
      ok: true;
      session: string;
      worktree?: string;
      trustPrompt?: string;
      // the prompt waits for the user to answer the resume menu
      held?: true;
      // the prompt was not written, because the trust question is open
      sent?: false;
      // set for a slash command: false = the wait ran out before it showed
      finished?: boolean;
      // set for a confirmed prompt: false = no submit hook arrived after the retries
      submitted?: boolean;
    }
  | Failure
  | TrustRefusal
  | TabLimitRefusal;

export type CloseResult =
  { ok: true; kept?: string; damaged?: string } | Failure;

/** A peer's tab: its own worktree on `branch` from `startPoint`, on `model`,
 * in its agent's read-only mode (a review) or full bypass (a build). Without
 * a branch and start point the worktree is an ordinary tab's. */
export interface TabOptions {
  model?: string;
  readOnly: boolean;
  dangerous: boolean;
  /** the label of the session that opened the peer */
  peerOf: string;
  branch?: string;
  /** the opener's HEAD commit sha */
  startPoint?: string;
}

export interface SendOptions {
  session?: string;
  fresh?: boolean;
  // names a fresh session's tab; ignored without `fresh`
  label?: string;
  // the fresh session's agent; ignored without `fresh`
  agent?: AgentId;
  // the fresh session's Claude model; refused without `fresh`
  model?: string;
  // a send to the main tab clears it first unless this continues the last task
  followUp?: boolean;
}

const MODEL_ERROR = `model must be one of ${CLAUDE_MODELS.join(", ")}`;

// the model reaches the command line, so only a listed alias passes
function modelRefusal(
  model: string | undefined,
  agent: AgentId | undefined,
): Failure | null {
  if (model === undefined) return null;
  if (agent && agent !== "claude")
    return { ok: false, error: "model applies to Claude sessions only" };
  if (!(CLAUDE_MODELS as readonly string[]).includes(model))
    return { ok: false, error: MODEL_ERROR };
  return null;
}

// the trust prompt opens on "No, exit": Down moves to "Yes", Enter confirms
const TRUST_DOWN = "\x1b[B";
const KEY_GAP_MS = 80;
// A prompt over 1024 bytes reaches the TUI in 1024-byte pieces, and a busy TUI
// can keep only the last piece.
const MAX_PLAIN_BYTES = 1024;

/** Types a prompt and submits it: the CR goes as its own write a beat
 * later, since one chunk is read as a paste and a CR inside it is a newline.
 * False when the session has no terminal. */
export function submitPrompt(
  write: (key: string, data: string) => boolean,
  key: string,
  prompt: string,
): boolean {
  if (!write(key, sendPayload(prompt))) return false;
  setTimeout(() => write(key, "\r"), KEY_GAP_MS);
  return true;
}

/** The bytes to write for a prompt. A paste block has an explicit end marker,
 * so it does not depend on how the TUI reads the pieces. A short single line
 * stays plain because a slash command inside a paste is text. ESC is dropped
 * so no prompt text can close or open a block. */
export function sendPayload(prompt: string): string {
  const text = prompt
    .replace(/\r\n?/g, "\n")
    .replaceAll("\x1b", "")
    // every other C0 control and DEL; tab and newline stay for multi-line prompts
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    .trimEnd();
  if (!text.includes("\n") && Buffer.byteLength(text) <= MAX_PLAIN_BYTES)
    return text;
  return PASTE_START + text + PASTE_END;
}

const BUSY: ReadonlySet<StatusKind> = new Set(["working", "asking", "blocked"]);

/** Only a summary is spoken, and this cap is what enforces that: a whole
 * project output pasted in is rejected with an error naming the number. */
export const MAX_SAY = 500;
/** A close refuses a terminal that printed within this window: a long Bash
 * call sends no hook, so its status can read idle while it still runs. */
export const CLOSE_QUIET_MS = 2000;
export const OUTPUT_REFUSAL =
  "busy (output in the last 2 s) — it can close once it goes quiet";
export const WATCH_DEFAULT_S = 60;
export const WATCH_MAX_S = 300;
/** A watcher that has been away long enough to bank 50 finishes is not
 * watching. Past the cap the oldest goes. */
export const QUEUE_MAX = 50;

/** "quiet" is a session that went silent without a turn ending; "background" is
 * a turn that stopped to wait on background work. */
export type FinishEnd = TurnEnd | "quiet" | "background";

export interface Finish {
  workspace: string;
  session: string;
  topic?: string;
  message: string;
  ended: FinishEnd;
  error?: string;
  /** Doc gates that auto mode approved during this turn. */
  autoApproved?: ApprovedGate[];
}

export type WatchResult = Finish | { timeout: true };

function endingOf(
  r: { ended?: TurnEnd; error?: string } | undefined,
): Pick<FleetEntry, "ended" | "error"> {
  return {
    ...(r?.ended ? { ended: r.ended } : {}),
    ...(r?.error ? { error: r.error } : {}),
  };
}

function findWorkspace(all: Workspace[], target: string) {
  const q = String(target ?? "")
    .trim()
    .toLowerCase();
  return all.find((w) => w.name.toLowerCase() === q || w.id === q);
}

function unknownWorkspace(all: Workspace[], target: string): Failure {
  const names = all.map((w) => w.name).join(", ");
  return {
    ok: false,
    error: `no workspace "${target}" — workspaces: ${names}`,
  };
}

const sameLabel = (a: string, b: string) =>
  a.toLowerCase() === b.trim().toLowerCase();

const worktreeOf = (s: SessionInfo) => (s.worktree ? s.cwd : "");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function createOrchestrator(deps: OrchestrateDeps) {
  const topicOf = (workspaceId: string, key: string) =>
    deps
      .snapshot()
      .find((r) => r.workspaceId === workspaceId)
      ?.sessions.find((s) => s.key === key)?.topic ?? "";

  // "label (topic)" for a session that has a topic, else the bare label
  const labels = (list: SessionInfo[], ws: Workspace) =>
    list
      .map((s) => {
        const topic = topicOf(ws.id, s.key);
        return topic && topic !== s.label ? `${s.label} (${topic})` : s.label;
      })
      .join(", ");

  async function tabLimitRefusal(
    ws: Workspace,
  ): Promise<TabLimitRefusal | null> {
    const [counted, limit] = await Promise.all([
      countedTabs(deps.sessionsOf(ws.id), deps.hasPty, (s) =>
        deps.worktreeMerged(ws.rootPath, s.cwd),
      ),
      deps.maxTabs(),
    ]);
    if (counted.length < limit) return null;
    return {
      ok: false,
      atLimit: true,
      limit,
      labels: counted,
      error: `at the tab limit (${limit}) in ${ws.name}: ${counted.join(", ")} — queue it and send it after a finish`,
    };
  }

  // the live non-main sessions a tab name is judged against: the same set the
  // tab strip uses, so a spoken name and a shown name agree
  const tabSiblings = (workspaceId: string) =>
    (
      deps.snapshot().find((r) => r.workspaceId === workspaceId)?.sessions ?? []
    ).filter((s) => s.live && s.label !== MAIN_LABEL);

  // a label wins; then the name a tab shows (topic, or topic + label when
  // another tab shares it); then the one session whose bare topic matches
  function findSession(
    list: SessionInfo[],
    name: string,
    ws: Workspace,
  ): SessionInfo | undefined {
    const byLabel = list.find((s) => sameLabel(s.label, name));
    if (byLabel) return byLabel;
    const siblings = tabSiblings(ws.id);
    const byShown = list.find((s) => {
      const row = siblings.find((r) => r.key === s.key);
      return row !== undefined && sameLabel(shownName(row, siblings), name);
    });
    if (byShown) return byShown;
    const byTopic = list.filter((s) => {
      const topic = topicOf(ws.id, s.key);
      return topic !== "" && sameLabel(topic, name);
    });
    return byTopic.length === 1 ? byTopic[0] : undefined;
  }

  // A Claude Code session cannot act on its own, so jarvis_watch parks until a
  // delegate finishes. One shared queue is correct because the topology
  // guarantees one watcher: mcp-install writes .mcp.json into the isSelf
  // workspace only. No cursor to thread, no per-caller state.
  const queue: Finish[] = [...(deps.initialQueue ?? [])];
  // every change to the queue goes through here, so the saved copy never lags
  const changeQueue = (change: (q: Finish[]) => void): void => {
    change(queue);
    deps.saveQueue?.([...queue]);
  };
  let waiter: ((f: Finish) => void) | null = null;
  // finishes watch has handed out since the main agent's turn last ended; a
  // turn that read none cannot be the one that was meant to drain the queue
  let handedOut = 0;
  // sends still waiting on their finish, one per session; quietSince is when
  // the session was first seen quiet, null while it is working or not yet seen
  const awaitingFinish = new Map<
    string,
    { workspaceId: string; label: string; quietSince: number | null }
  >();
  // gates auto mode approved, per session, until that session's finish carries them
  const autoApproved = new Map<string, ApprovedGate[]>();
  const forgetSend = (key: string): void => {
    awaitingFinish.delete(key);
    autoApproved.delete(key);
  };

  function enqueue(finish: Finish): void {
    changeQueue((q) => {
      q.push(finish);
      if (q.length > QUEUE_MAX) q.shift();
    });
  }

  // hands a finish to the parked watcher, else queues it and nudges the main
  // agent. A parked waiter never reaches the nudge, so a finish wakes the
  // agent exactly one way.
  function deliverFinish(finish: Finish): void {
    if (waiter) {
      const w = waiter;
      waiter = null;
      handedOut++;
      w(finish);
      return;
    }
    enqueue(finish);
    // Nobody is parked, so nothing would read the queue on its own — a
    // Claude Code session at an idle prompt does not act. The nudge is what
    // starts the turn that drains it.
    deps.nudgeMain(finish.workspace, finish.topic ?? finish.session);
  }

  // resolves a delegate sessionKey to the workspace/session/topic fields a
  // Finish carries; null for unknown workspaces or the orchestrator itself
  function finishTarget(
    sessionKey: string,
  ): Pick<Finish, "workspace" | "session" | "topic"> | null {
    const all = deps.getWorkspaces();
    const { workspaceId, label } = parseSessionKey(
      sessionKey,
      all.map((w) => w.id),
    );
    const ws = all.find((w) => w.id === workspaceId);
    // the orchestrator waking on its own turn ending is a loop with itself
    if (!ws || ws.isSelf) return null;
    const siblings = tabSiblings(ws.id);
    const own = siblings.find((r) => r.key === sessionKey);
    return {
      workspace: ws.name,
      session: label,
      ...(own?.topic ? { topic: shownName(own, siblings) } : {}),
    };
  }

  // the workspace a tool names, minus the orchestrator itself: self-send is
  // the one loop the one-orchestrator topology can't rule out
  function delegate(target: string): Workspace | Failure {
    const all = deps.getWorkspaces();
    const ws = findWorkspace(all, target);
    if (!ws) return unknownWorkspace(all, target);
    if (ws.isSelf) {
      return {
        ok: false,
        error: `refused: ${ws.name} is the orchestrator itself`,
      };
    }
    return ws;
  }

  const liveSessions = (ws: Workspace) =>
    deps.sessionsOf(ws.id).filter((s) => deps.hasPty(s.key));

  // the named live session, else the only one that is no peer; several and none named is a
  // refusal, so a prompt never lands in a session the agent did not mean
  function pickSession(
    ws: Workspace,
    session: string | undefined,
  ): SessionInfo | Failure {
    const live = liveSessions(ws);
    if (live.length === 0) {
      return {
        ok: false,
        error: `${ws.name} has no session — launch it first`,
      };
    }
    if (session !== undefined && session.trim()) {
      const named = findSession(live, session, ws);
      return (
        named ?? {
          ok: false,
          error: `${ws.name} has no live session "${session}" — sessions: ${labels(live, ws)}`,
        }
      );
    }
    // a peer answers only its opener, so it is never the session meant
    const own = live.filter((s) => !s.peerOf);
    if (own.length === 0) {
      return {
        ok: false,
        error: `${ws.name} has only helper tabs open — launch a session first`,
      };
    }
    if (own.length > 1) {
      return {
        ok: false,
        error: `${ws.name} has several sessions — pass session: ${labels(own, ws)}`,
      };
    }
    return own[0];
  }

  const sessionKind = (key: string, workspaceId: string): StatusKind =>
    deps
      .snapshot()
      .find((r) => r.workspaceId === workspaceId)
      ?.sessions.find((s) => s.key === key)?.kind ?? "none";

  /** Why a session cannot close yet, phrased to follow `is `; null when it can.
   * `turnEnded` skips the output-quiet rule: the session's own Stop already
   * says its turn is over, and its terminal repaints right after. */
  function closeBlocker(
    key: string,
    workspaceId: string,
    turnEnded = false,
  ): string | null {
    const kind = sessionKind(key, workspaceId);
    if (BUSY.has(kind)) {
      return `busy (${kind}) — it can close once its turn ends`;
    }
    if (
      !turnEnded &&
      deps.hasPty(key) &&
      deps.msSinceOutput(key) < CLOSE_QUIET_MS
    ) {
      return OUTPUT_REFUSAL;
    }
    return null;
  }

  /** Why `closeIfIdle` would leave a session open, phrased to follow `is `;
   * null when it would close. A session that is unknown counts as refused. */
  function idleCloseRefusal(key: string, turnEnded = false): string | null {
    const owner = deps
      .getWorkspaces()
      .find((w) => deps.sessionsOf(w.id).some((s) => s.key === key));
    if (!owner) return "not open";
    const blocker = closeBlocker(key, owner.id, turnEnded);
    if (blocker) return blocker;
    const sessions =
      deps.snapshot().find((r) => r.workspaceId === owner.id)?.sessions ?? [];
    const row = sessions.find((s) => s.key === key);
    if (row?.awaitingBackground) {
      return "waiting on background work";
    }
    // Closing a parent force-closes its peers, so any peer that must stay
    // keeps the parent open too. Passing turnEnded skips OUTPUT_REFUSAL on
    // the peer without letting recent output mask its other refusals.
    const openKeys = new Set(deps.sessionsOf(owner.id).map((s) => s.key));
    for (const peer of sessions) {
      if (peer.peerOf !== key || peer.key === key || !openKeys.has(peer.key))
        continue;
      const reason = idleCloseRefusal(peer.key, true);
      if (reason !== null) {
        return `its helper tab "${peer.label}" is ${reason}`;
      }
    }
    // The user answers a question in this tab, so it must outlive the merge.
    if (row?.ended === "question") {
      return "waiting on your answer to its question";
    }
    // the menu's panel and any held prompt end with the session
    if (resumeMenus.has(key)) {
      return "waiting on your answer to its resume question";
    }
    if (deps.hasPendingInput(key) || deps.hasDraft(key)) {
      return "holding unsent text";
    }
    return null;
  }

  // An agent's trust question takes Enter as its answer, so no prompt may be
  // typed into a session that still shows one.
  function agentTrustError(
    ws: Workspace,
    agent: AgentId | undefined,
    label: string,
  ): Failure {
    return {
      ok: false,
      error: `${ws.name}'s ${AGENT_LABELS[agentById(agent).id]} session "${label}" shows its trust question — ask the user in the question panel whether they trust ${ws.rootPath} for ${AGENT_LABELS[agentById(agent).id]}, then call jarvis_trust with agent: "${agentById(agent).id}", session: "${label}" and accept`,
    };
  }

  // the agent's own trust list for the folder; null for an agent whose trust
  // prompt Claude Code's record answers
  const agentTrust = (
    agent: AgentId | undefined,
    cwd: string,
    launch: TrustLaunch,
  ) =>
    agentById(agent).features.trustCheck
      ? Promise.resolve(null)
      : deps.agentTrusted(agent, cwd, launch);
  const peerTrustAsk = (name: string, root: string, agentName: string) =>
    `${name} was not opened — ${root} is not trusted for ${agentName}. Ask the user with AskUserQuestion (header "${TRUST_HEADER}", question "${trustQuestion(root)}", options "${TRUST_YES}" and "${TRUST_NO}", neither marked recommended), then call peer_trust with agent "antigravity" and accept true only on "${TRUST_YES}", then call peer_open again. If several peers were refused, ask once.`;
  const launchOf = (s: SessionInfo): TrustLaunch => ({
    dangerous: s.dangerous === true,
    readOnly: s.readOnly === true,
  });

  // An agent with its own trust list is trusted by writing the repo root to
  // that list; no key is typed into its question. A session stuck on the
  // question is closed on either answer, so a fresh launch reads the list.
  async function trustAgentRoot(
    ws: Workspace,
    agent: AgentId,
    accept: boolean,
    s: SessionInfo | undefined,
  ): Promise<SendResult> {
    const name = AGENT_LABELS[agentById(agent).id];
    const stuck =
      s !== undefined &&
      (await agentTrust(agent, s.cwd, launchOf(s))) === false;
    let note = `declined — nothing was written to ${name}'s trusted folders`;
    if (accept) {
      const wrote = await deps.trustRoot(agent, ws.rootPath);
      if (wrote === null)
        return { ok: false, error: `${name} keeps no trusted-folder list` };
      if (!wrote.ok)
        return {
          ok: false,
          error: `could not trust ${ws.rootPath} for ${name}: ${wrote.error}`,
        };
      note = wrote.already
        ? `${ws.rootPath} is already trusted for ${name}`
        : `trusted ${ws.rootPath} for ${name} — launch again`;
    }
    if (!stuck) return { ok: true, note };
    // a turn in flight is never cut off; a tab on its trust question reads
    // as asking, blocked or idle, never working
    if (sessionKind(s.key, ws.id) === "working")
      return {
        ok: true,
        note: `${note}; its session "${s.label}" is working, so nothing was closed`,
      };
    const out = await deps.close(s.key);
    if (!out.ok)
      return {
        ok: true,
        note: `${note}; its session "${s.label}" could not be closed — ask the user to close it`,
      };
    forgetSend(s.key);
    note += `; its session "${s.label}" was closed`;
    return { ok: true, note };
  }

  function launchFailure(ws: Workspace, error: string | undefined): Failure {
    const start = `${ws.name}'s session failed to start`;
    if (error === "Codex not found")
      return {
        ok: false,
        error: `${start} — Codex not found: install the Codex app or put codex.exe on PATH`,
      };
    if (error === "Antigravity not found")
      return {
        ok: false,
        error: `${start} — Antigravity not found: install the Antigravity CLI (agy)`,
      };
    return {
      ok: false,
      error: `${start} — is the claude CLI on PATH? (${error ?? "unknown error"})`,
    };
  }

  // Opens a session and waits for its TUI to go quiet, since text written
  // before raw mode is dropped. Trust is read for the session's own folder,
  // which for a worktree is not the workspace root. A session showing its
  // agent's own trust question stays open and is reported as a failure, so
  // no caller writes into it.
  async function open(
    ws: Workspace,
    label: string | undefined,
    topic = "",
    resumeId?: string,
    agent?: AgentId,
    tab?: TabOptions,
    model?: string,
    unique?: boolean,
    awaitHook = false,
  ) {
    const out = await deps.launch(
      ws,
      label,
      resumeId,
      agent,
      tab,
      model,
      unique,
    );
    if (!out.ok || !out.key) {
      return launchFailure(ws, out.error);
    }
    if (topic) deps.nameSession(out.key, out.label ?? topic);
    // The spawn is synchronous and PTY output arrives as I/O callbacks, which
    // cannot run before this continuation: the waiter exists before the first
    // chunk, as the settle needs.
    const quiet = deps.waitQuiet(out.key);
    const start =
      awaitHook && agentById(agent).id === "claude"
        ? {
            wait: deps.waitStarted(out.key),
            deadline: Date.now() + LAUNCH_SETTLE_DEADLINE_MS,
          }
        : undefined;
    const folder = out.worktree ?? ws.rootPath;
    const trusted = agentById(agent).features.trustCheck
      ? await deps.isTrusted(folder)
      : null;
    const launch = {
      dangerous: tab?.dangerous ?? false,
      readOnly: tab?.readOnly ?? false,
    };
    if ((await agentTrust(agent, folder, launch)) === false) {
      const session = out.label ?? "";
      const refusal: TrustRefusal = {
        ...agentTrustError(ws, agent, session),
        session,
        ...(out.worktree ? { worktree: out.worktree } : {}),
      };
      return refusal;
    }
    const settled = await quiet;
    return {
      ok: true as const,
      key: out.key,
      session: out.label ?? "",
      worktree: out.worktree,
      trustPrompt: trusted === false ? folder : undefined,
      settled,
      start,
    };
  }

  // Waits for a new Claude tab's first hook within its launch budget, then
  // polls until the TUI is quiet for SETTLE_MS (or past the budget, allowing
  // up to 3 s after a late hook). Never closes the tab.
  async function awaitStart(
    key: string,
    start: { wait: Promise<boolean>; deadline: number },
  ): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timed = new Promise<false>((resolve) => {
      timer = setTimeout(
        () => resolve(false),
        Math.max(0, start.deadline - Date.now()),
      );
    });
    const heard = await Promise.race([start.wait, timed]);
    clearTimeout(timer);
    if (!heard) return false;
    const limit = Math.max(start.deadline, Date.now() + 3000);
    while (deps.msSinceOutput(key) < SETTLE_MS && Date.now() < limit) {
      await new Promise<void>((resolve) =>
        setTimeout(resolve, Math.min(100, Math.max(0, limit - Date.now()))),
      );
    }
    return true;
  }

  // A fresh session has no history, so only a send to a live one can hit the
  // confirm. The panel closes when the transcript shows /model ran; a confirm
  // left past the command deadline keeps its panel until the user types in
  // the terminal or the session ends.
  function askModelConfirm(
    workspaceId: string,
    key: string,
    model: string,
    ran: Promise<boolean>,
  ): void {
    const base = { workspaceId, sessionKey: key, sessionId: "" };
    let shown = false;
    const timer = setTimeout(() => {
      shown = true;
      deps.ask({
        ...base,
        ts: Date.now(),
        source: "confirm",
        questions: [
          {
            question: "Switch model?",
            header: "",
            multiSelect: false,
            options: [
              { label: `Yes, switch to ${model}`, description: "" },
              { label: "No, go back", description: "" },
            ],
          },
        ],
      });
    }, MODEL_CONFIRM_MS);
    void ran.then((confirmed) => {
      clearTimeout(timer);
      if (shown && confirmed)
        deps.ask({ ...base, ts: Date.now(), questions: [] });
    });
  }

  // sessions whose resume menu may be open: an Enter there picks a row, and
  // the focused row can be "Resume from summary", which runs /compact
  // session key → the menu's workspace and the promise its close resolves
  const resumeMenus = new Map<
    string,
    { workspaceId: string; closed: Promise<void>; resolve: () => void }
  >();

  // Esc is the only key that means the same in every resume menu: resume the
  // full session as-is. The other rows are left to the terminal.
  function askResumeMenu(workspaceId: string, key: string): Promise<void> {
    // a menu already open keeps its promise, so every caller hears the close
    let menu = resumeMenus.get(key);
    if (!menu) {
      let resolve!: () => void;
      const closed = new Promise<void>((r) => (resolve = r));
      menu = { workspaceId, closed, resolve };
      resumeMenus.set(key, menu);
    }
    deps.ask({
      workspaceId,
      sessionKey: key,
      sessionId: "",
      ts: Date.now(),
      source: "confirm",
      questions: [
        {
          question: "Resume this session?",
          header: "",
          multiSelect: false,
          options: [
            {
              label: "Resume as-is",
              description:
                "Keeps the full session. For a summary, pick it in the terminal.",
              keys: "\x1b",
            },
          ],
        },
      ],
    });
    return menu.closed;
  }

  function closeResumeMenu(key: string): void {
    const menu = resumeMenus.get(key);
    if (!menu) return;
    resumeMenus.delete(key);
    deps.ask({
      workspaceId: menu.workspaceId,
      sessionKey: key,
      sessionId: "",
      ts: Date.now(),
      questions: [],
    });
    menu.resolve();
  }

  function deliver(key: string, prompt: string): boolean {
    // the caller sends no identity — it can only be the one workspace that
    // has the tools, which mcp-install pins to isSelf
    const by = deps.getWorkspaces().find((w) => w.isSelf)?.name ?? "JARVIS";
    // the session can die between the hasPty probe and the write, so mark the
    // delegation only once the prompt is actually in the PTY
    if (!deps.write(key, sendPayload(prompt))) return false;
    deps.markDelegated(key, by);
    deps.noteDelivered(key);
    // a slash command ends with no finish of its own, so it is not awaited
    if (commandWord(prompt) === null) {
      const { workspaceId, label } = parseSessionKey(
        key,
        deps.getWorkspaces().map((w) => w.id),
      );
      awaitingFinish.set(key, { workspaceId, label, quietSince: null });
    }
    // Claude Code's TUI treats one arriving chunk as a paste, so a trailing
    // "\r" lands as a newline in the composer instead of submitting. Send the
    // CR as its own write a beat later, after the end marker of a paste block —
    // indistinguishable from typing Enter. deliverConfirmed watches for the
    // submit hook and presses Enter again when it does not come.
    setTimeout(() => deps.write(key, "\r"), KEY_GAP_MS);
    return true;
  }

  // Delivers a prompt and, for a non-slash prompt in a session whose hooks
  // are heard, waits for its submit hook, pressing Enter again when it does
  // not come. The wait registers before the write so the hook cannot slip past.
  // Null means the write failed; no `submitted` means nothing could confirm.
  async function deliverConfirmed(
    key: string,
    prompt: string,
  ): Promise<{ submitted?: boolean } | null> {
    const { workspaceId } = parseSessionKey(
      key,
      deps.getWorkspaces().map((w) => w.id),
    );
    // a prompt typed into a working session is queued, so no submit hook follows
    const submitted =
      commandWord(prompt) === null &&
      sessionKind(key, workspaceId) !== "working"
        ? deps.waitSubmit(key)
        : null;
    if (!deliver(key, prompt)) return null;
    if (!submitted) return {};
    return {
      submitted: await confirmSubmit({
        submitted,
        canPress: () => {
          const kind = sessionKind(key, workspaceId);
          return (
            deps.hasPty(key) &&
            !deps.hasPendingInput(key) &&
            kind !== "asking" &&
            kind !== "blocked" &&
            kind !== "working"
          );
        },
        pressEnter: () => deps.write(key, "\r"),
      }),
    };
  }

  // Delivers to a session that has just gone quiet. A slash command's wait
  // starts before the write so it sees the command run. Null means the
  // session ended before the prompt.
  async function deliverOpened(
    key: string,
    prompt: string,
  ): Promise<{ finished?: boolean; submitted?: boolean } | null> {
    const command = commandWord(prompt);
    const ran = command ? deps.waitCommand(key, command) : null;
    if (!deps.hasPty(key)) return null;
    const delivered = await deliverConfirmed(key, prompt);
    if (!delivered) return null;
    return ran ? { finished: await ran } : delivered;
  }

  // prompts a resumed session keeps until the user answers its resume menu
  // session key → the prompt and its workspace id
  const heldPrompts = new Map<
    string,
    { workspaceId: string; prompt: string }
  >();
  // session key → the token of the release waiting on that session's quiet.
  // The session's end removes it, so a new session opened on the same key
  // while the release waits never receives the old prompt.
  const releases = new Map<string, symbol>();

  // A held prompt goes in once the answered menu has redrawn, under the same
  // checks as a send to a live session: it never lands on the user's typed
  // text or as the Enter of an open prompt. A quiet that missed its deadline
  // still releases, since a summary resume can run past it.
  async function releaseHeld(
    workspaceId: string,
    key: string,
    prompt: string,
  ): Promise<void> {
    const token = Symbol(key);
    releases.set(key, token);
    await deps.waitQuiet(key);
    const current = releases.get(key) === token;
    if (current) releases.delete(key);
    const kind = sessionKind(key, workspaceId);
    const reason =
      !current || !deps.hasPty(key)
        ? "the session ended"
        : deps.hasPendingInput(key)
          ? "the session holds text the user has not sent"
          : kind === "asking" || kind === "blocked"
            ? `the session is ${kind}`
            : null;
    if (reason !== null || !deliver(key, prompt)) {
      console.error(
        `[orchestrate] held prompt for ${key} not sent: ${reason ?? "the session ended"}`,
      );
    }
  }

  const orchestrator = {
    list(): FleetEntry[] {
      const byId = new Map(deps.snapshot().map((s) => [s.workspaceId, s]));
      return deps.getWorkspaces().flatMap((w): FleetEntry[] => {
        const row = byId.get(w.id);
        const base = {
          name: w.name,
          kind: w.kind,
          message: row?.message ?? "",
          delegatedBy: row?.delegatedBy ?? "",
          agent: "claude" as const,
        };
        const closed = deps.closedOf(w.id).map((c): FleetEntry => ({
          name: w.name,
          kind: w.kind,
          message: "",
          delegatedBy: "",
          agent: "claude",
          session: c.label,
          worktree: "",
          topic: c.topic,
          status: "none",
          call: "",
          live: false,
          closed: true,
          closedAt: new Date(c.closedAt).toISOString(),
        }));
        const live = liveSessions(w);
        if (live.length === 0) {
          return [
            {
              ...base,
              session: "",
              worktree: "",
              topic: "",
              status: row?.kind ?? "none",
              call: row?.call ?? "",
              // the main agent's own pty is keyed by its workspace id and is
              // not in the session registry
              live: deps.hasPty(w.id),
              ...endingOf(row),
            },
            ...closed,
          ];
        }
        const rows = live.map((s) => {
          const own = row?.sessions.find((r) => r.key === s.key);
          return {
            ...base,
            session: s.label,
            worktree: worktreeOf(s),
            topic: own?.topic ?? "",
            status: own?.kind ?? "none",
            call: own?.call ?? "",
            live: true,
            agent: s.agent ?? "claude",
            ...(!s.agent || s.agent === "claude"
              ? s.model
                ? { model: s.model }
                : {}
              : {}),
            ...(s.peerOf ? { peerOf: s.peerOf } : {}),
            ...endingOf(own),
          };
        });
        return [...rows, ...closed];
      });
    },

    askResumeMenu,

    /** A key the user typed into a session, from the terminal or the panel. */
    resumeMenuKeyed(key: string, data: string): void {
      // arrows only move the menu's cursor, and the terminal sends focus and
      // mouse reports as escape sequences too: of those, only a lone Esc answers
      if (data.startsWith(ESC) && data !== ESC) return;
      closeResumeMenu(key);
      const held = heldPrompts.get(key);
      heldPrompts.delete(key);
      if (held) void releaseHeld(held.workspaceId, key, held.prompt);
    },

    /** While the resume menu may be open, a key picks a row rather than
     * typing into the composer. */
    resumeMenuOpen(key: string): boolean {
      return resumeMenus.has(key);
    },

    resumeMenuEnded(key: string): void {
      heldPrompts.delete(key);
      releases.delete(key);
      closeResumeMenu(key);
    },

    /** `fresh` opens a new session and sends there; otherwise the prompt goes
     * to the named session, or the only live one. */
    async send(
      target: string,
      prompt: string,
      opts: SendOptions = {},
    ): Promise<DeliveredResult> {
      const ws = delegate(target);
      if ("ok" in ws) return ws;
      if (!String(prompt ?? "").trim()) {
        return { ok: false, error: "empty prompt" };
      }
      const refused = modelRefusal(
        opts.model,
        opts.fresh ? opts.agent : undefined,
      );
      if (refused) return refused;
      if (opts.model !== undefined && !opts.fresh) {
        return {
          ok: false,
          error:
            "model applies only to a new session (fresh: true or jarvis_launch)",
        };
      }
      if (opts.fresh) {
        const atLimit = await tabLimitRefusal(ws);
        if (atLimit) return atLimit;
        // the word names the session, its worktree folder and its tab; a
        // word already in use gets a number suffix
        const found = ws.isScratch ? "" : topicWord(opts.label ?? "", ws.name);
        const word = found === MAIN_LABEL ? "" : found;
        const opened = await open(
          ws,
          word || undefined,
          word,
          undefined,
          opts.agent,
          undefined,
          opts.model,
          Boolean(word),
          true,
        );
        if (!opened.ok) return opened;
        const where = {
          session: opened.session,
          ...(opened.worktree ? { worktree: opened.worktree } : {}),
        };
        if (opened.trustPrompt) {
          return { ok: true, ...where, trustPrompt: opened.trustPrompt };
        }
        if (!opened.settled) {
          return {
            ok: false,
            error: `${ws.name}'s new session "${opened.session}" did not settle — prompt not sent`,
          };
        }
        if (opened.start && !(await awaitStart(opened.key, opened.start))) {
          return {
            ok: false,
            error: `${ws.name}'s new session "${opened.session}" did not start: the tab ended or no hook was heard within 20 s — prompt not sent`,
          };
        }
        const sent = await deliverOpened(opened.key, prompt);
        if (!sent) {
          return {
            ok: false,
            error: `${ws.name}'s new session "${opened.session}" ended before the prompt`,
          };
        }
        return { ok: true, ...where, ...sent };
      }
      const s = pickSession(ws, opts.session);
      if ("ok" in s) return s;
      // its finish goes to its opener, and the prompt would lack the read-only rule
      if (s.peerOf) {
        return {
          ok: false,
          error: `${s.label} is a review peer of ${s.peerOf}; it answers only its opener`,
        };
      }
      // a send would append to the user's half-typed text
      if (deps.hasPendingInput(s.key)) {
        return {
          ok: false,
          error: `${ws.name}'s session "${s.label}" has text the user has not sent — send with fresh: true instead`,
        };
      }
      if (resumeMenus.has(s.key)) {
        return {
          ok: false,
          error: `${ws.name}'s session "${s.label}" may be showing Claude Code's resume menu — ask the user to answer it, or send with fresh: true`,
        };
      }
      if ((await agentTrust(s.agent, s.cwd, launchOf(s))) === false)
        return agentTrustError(ws, s.agent, s.label);
      // the Enter would pick an option in the open prompt
      const kind = sessionKind(s.key, ws.id);
      if (kind === "asking" || kind === "blocked") {
        return {
          ok: false,
          error: `${ws.name}'s session "${s.label}" is ${kind}, waiting on the user — ask them to answer it, or send with fresh: true`,
        };
      }
      // after its first prompt, a gated session takes a send only once its
      // turn has ended
      if (deps.readyState(s.key) === "used") {
        const row = deps
          .snapshot()
          .find((r) => r.workspaceId === ws.id)
          ?.sessions.find((r) => r.key === s.key);
        if (row?.kind !== "idle" || !row.ended) {
          return {
            ok: false,
            error: `${ws.name}'s ${AGENT_LABELS[agentById(s.agent).id]} session "${s.label}" has not ended its turn — wait for its finish, or send with fresh: true`,
          };
        }
      }
      const command = commandWord(prompt);
      // a new task starts on a clean context; a follow-up keeps the one it has
      if (
        command === null &&
        !opts.followUp &&
        s.label === MAIN_LABEL &&
        (s.agent === undefined || s.agent === "claude")
      ) {
        if (kind === "working") {
          return {
            ok: false,
            error: `${ws.name}'s main tab is working — send with fresh: true, or followUp: true to queue on it`,
          };
        }
        const cleared = deps.waitCommand(s.key, "/clear");
        if (!deliver(s.key, "/clear")) {
          return {
            ok: false,
            error: `${ws.name}'s session ended before delivery`,
          };
        }
        if (!(await cleared)) {
          return {
            ok: false,
            error: `/clear on ${ws.name}'s main tab had not finished — task not sent; check the tab`,
          };
        }
        // the redrawn composer must be reading before the task is typed
        await deps.waitQuiet(s.key);
        // the wait can run long enough for the tab to end or the user to act
        const clearedNote = " (the tab was cleared; the task was not sent)";
        if (!deps.hasPty(s.key)) {
          return {
            ok: false,
            error: `${ws.name}'s session ended before delivery${clearedNote}`,
          };
        }
        if (deps.hasPendingInput(s.key)) {
          return {
            ok: false,
            error: `${ws.name}'s session "${s.label}" has text the user has not sent — send with fresh: true instead${clearedNote}`,
          };
        }
        const after = sessionKind(s.key, ws.id);
        if (after === "asking" || after === "blocked") {
          return {
            ok: false,
            error: `${ws.name}'s session "${s.label}" is ${after}, waiting on the user — ask them to answer it, or send with fresh: true${clearedNote}`,
          };
        }
      }
      const ran = command ? deps.waitCommand(s.key, command) : null;
      const confirmed = await deliverConfirmed(s.key, prompt);
      if (!confirmed) {
        return {
          ok: false,
          error: `${ws.name}'s session ended before delivery`,
        };
      }
      const model = prompt.trim().split(/\s+/);
      if (ran && command === "/model" && model.length === 2)
        askModelConfirm(ws.id, s.key, model[1], ran);
      return {
        ok: true,
        session: s.label,
        ...(s.worktree ? { worktree: s.cwd } : {}),
        ...(ran ? { finished: await ran } : confirmed),
      };
    },

    /** `resume` continues the label's last closed conversation. A live
     * session holding that label is closed first, only when it is idle. */
    async launch(
      target: string,
      label?: string,
      resume = false,
      agent?: AgentId,
      prompt?: string,
      model?: string,
    ): Promise<LaunchResult> {
      const ws = delegate(target);
      if ("ok" in ws) return ws;
      // a resume reopens a Claude conversation, so its agent is Claude
      const refused = modelRefusal(model, resume ? undefined : agent);
      if (refused) return refused;
      const cleaned = cleanLabel(String(label ?? "")) || undefined;
      // session keys compare against MAIN_LABEL exactly, so any case of
      // "main" is normalised before it reaches deps.launch
      let wanted =
        cleaned && sameLabel(MAIN_LABEL, cleaned) ? MAIN_LABEL : cleaned;
      if (!wanted) {
        // no label: the main tab, or a side tab while main is mid-turn
        const main = liveSessions(ws).find((s) => s.label === MAIN_LABEL);
        if (!main || !BUSY.has(sessionKind(main.key, ws.id))) {
          wanted = MAIN_LABEL;
        }
      }
      let resumeId: string | undefined;
      if (resume) {
        const label = wanted ?? MAIN_LABEL;
        const record = deps
          .closedOf(ws.id)
          .find((c) => sameLabel(c.label, label));
        if (!record) {
          return {
            ok: false,
            error: `${ws.name} has no closed session "${label}" to resume — launch without resume`,
          };
        }
        // read before the close below, which records the live one in its place
        resumeId = record.sessionId;
        wanted = record.label;
        const holder = liveSessions(ws).find((s) =>
          sameLabel(s.label, record.label),
        );
        if (holder) {
          const reason = idleCloseRefusal(holder.key);
          if (reason !== null) {
            return {
              ok: false,
              error: `${ws.name}'s live session "${holder.label}" is ${reason} — it was not replaced`,
            };
          }
          await orchestrator.closeIfIdle(holder.key);
        }
      }
      if (wanted && liveSessions(ws).some((s) => sameLabel(s.label, wanted))) {
        return {
          ok: false,
          error: `${ws.name} already has a live session "${wanted}" — jarvis_send to it`,
        };
      }
      if (!resume && wanted !== MAIN_LABEL) {
        const atLimit = await tabLimitRefusal(ws);
        if (atLimit) return atLimit;
      }
      const task = String(prompt ?? "").trim() ? String(prompt) : "";
      // a resume reopens a Claude conversation, so it ignores agent
      const opened = await open(
        ws,
        wanted,
        "",
        resumeId,
        resume ? undefined : agent,
        undefined,
        model,
        undefined,
        Boolean(task),
      );
      if (!opened.ok) return opened;
      const menu = Boolean(
        resumeId && (await deps.resumeMenuLikely(opened.key, resumeId)),
      );
      if (menu) void askResumeMenu(ws.id, opened.key);
      const where = {
        ok: true as const,
        session: opened.session,
        ...(opened.worktree ? { worktree: opened.worktree } : {}),
      };
      // the trust question is open, and an Enter would answer it
      if (opened.trustPrompt) {
        return {
          ...where,
          trustPrompt: opened.trustPrompt,
          ...(task ? { sent: false as const } : {}),
        };
      }
      // the release waits for quiet itself, so a held prompt needs no settle
      if (menu && task) {
        heldPrompts.set(opened.key, { workspaceId: ws.id, prompt: task });
        return { ...where, held: true };
      }
      // text written before raw mode is dropped
      if (!opened.settled) {
        return {
          ok: false,
          error: `${ws.name}'s session "${opened.session}" did not settle — ${task ? "prompt not sent" : "not ready"}`,
        };
      }
      if (!task) return where;
      if (opened.start && !(await awaitStart(opened.key, opened.start))) {
        return {
          ok: false,
          error: `${ws.name}'s session "${opened.session}" did not start: the tab ended or no hook was heard within 20 s — prompt not sent`,
        };
      }
      const sent = await deliverOpened(opened.key, task);
      if (!sent) {
        return {
          ok: false,
          error: `${ws.name}'s session "${opened.session}" ended before the prompt`,
        };
      }
      return { ...where, ...sent };
    },

    workspaceFor: delegate,

    /** Opens a peer's tab and waits for it to settle. A tab left on
     * a trust question or that never settled is closed, since nothing may be
     * typed into it. `unique` numbers a taken label instead of reusing it. */
    async openPeer(
      ws: Workspace,
      label: string,
      agent: AgentId,
      tab: TabOptions,
      unique = false,
    ): Promise<{ ok: true; key: string } | Failure> {
      const agentName = AGENT_LABELS[agentById(agent).id];
      const name = `${ws.name}'s ${agentName} peer "${label}"`;
      if (
        agent === "antigravity" &&
        (await agentTrust(agent, ws.rootPath, {
          dangerous: tab.dangerous ?? false,
          readOnly: tab.readOnly ?? false,
        })) === false
      ) {
        return {
          ok: false,
          error: peerTrustAsk(name, ws.rootPath, agentName),
        };
      }
      const opened = await open(
        ws,
        label,
        "",
        undefined,
        agent,
        tab,
        undefined,
        unique,
        true,
      );
      if (!opened.ok) {
        // only a trust refusal leaves the tab open
        const left = "session" in opened ? opened.session : undefined;
        if (typeof left !== "string") return opened;
        // a new worktree holds nothing beyond its start point
        await deps.close(sessionKey(ws.id, left), tab.startPoint);
        return {
          ok: false,
          error: peerTrustAsk(name, ws.rootPath, agentName),
        };
      }
      const refusal = opened.trustPrompt
        ? `${name} stopped on its trust question — ${opened.trustPrompt} is not trusted for ${agentName}. Tell the user; the main agent can trust it with jarvis_trust. Then call peer_open again.`
        : !opened.settled
          ? `${name} did not settle`
          : null;
      if (refusal !== null) {
        await deps.close(opened.key, tab.startPoint);
        return { ok: false, error: refusal };
      }
      if (opened.start && !(await awaitStart(opened.key, opened.start))) {
        // a tab the user closed is already closing; closing again races worktree removal
        if (deps.sessionsOf(ws.id).some((s) => s.key === opened.key)) {
          await deps.close(opened.key, tab.startPoint);
        }
        return {
          ok: false,
          error: `${name} did not start: the tab ended or no hook was heard within 20 s`,
        };
      }
      return { ok: true, key: opened.key };
    },

    /** Ends a session the user named. A turn in flight is never cut off:
     * a working, asking or blocked session is refused. */
    async close(target: string, session: string): Promise<CloseResult> {
      const ws = delegate(target);
      if ("ok" in ws) return ws;
      const known = deps.sessionsOf(ws.id);
      const s = findSession(known, String(session ?? ""), ws);
      if (!s) {
        return {
          ok: false,
          error: `${ws.name} has no session "${session}" — sessions: ${labels(known, ws) || "none"}`,
        };
      }
      const blocker = closeBlocker(s.key, ws.id);
      if (blocker) {
        return {
          ok: false,
          error: `${ws.name}'s session "${s.label}" is ${blocker}`,
        };
      }
      const out = await deps.close(s.key);
      // a close someone asked for is not a session that went quiet
      if (out.ok) forgetSend(s.key);
      return {
        ok: true,
        ...(out.kept ? { kept: out.kept } : {}),
        ...(out.damaged ? { damaged: out.damaged } : {}),
      };
    },

    idleCloseRefusal,

    /** Closes a session by key when it is idle and quiet, under the same busy
     * rule as `close`, and holds no unsent text or draft. False means it was left open.
     * `turnEnded` is for the session whose own Stop asked for the check. */
    async closeIfIdle(key: string, turnEnded = false): Promise<boolean> {
      if (idleCloseRefusal(key, turnEnded) !== null) return false;
      const out = await deps.close(key);
      if (out.ok) forgetSend(key);
      return out.ok;
    },

    /** Drops the send a session still owes a finish for. A deliberate close
     * calls it: a tab someone closed has not gone quiet. */
    forgetSend,

    /** Answers a new session's folder-trust prompt with the user's choice.
     * Keys go in only while Claude Code's config still says untrusted, so they
     * can never land in a live composer. */
    async trust(
      target: string,
      accept: boolean,
      session?: string,
      agent?: AgentId,
    ): Promise<SendResult> {
      const ws = delegate(target);
      if ("ok" in ws) return ws;
      const named = session !== undefined && session.trim() !== "";
      if (!named && agent !== undefined && agent !== "claude")
        return trustAgentRoot(ws, agent, accept, undefined);
      const s = pickSession(ws, session);
      if ("ok" in s) return s;
      if (named && s.agent !== undefined && s.agent !== "claude")
        return trustAgentRoot(ws, s.agent, accept, s);
      const adapter = agentById(s.agent);
      if (adapter.features.trustCheck === false) {
        return {
          ok: false,
          error: `${ws.name}'s session "${s.label}" runs ${AGENT_LABELS[adapter.id]} — ask the user whether they trust ${ws.rootPath} for ${AGENT_LABELS[adapter.id]}, then call jarvis_trust with agent: "${adapter.id}" and accept`,
        };
      }
      const trusted = await deps.isTrusted(s.cwd);
      if (trusted === null) {
        return {
          ok: false,
          error:
            "could not read ~/.claude.json, so there is no telling whether a " +
            `trust prompt is showing — ask the user to answer it in ${ws.name}'s terminal`,
        };
      }
      if (trusted) {
        return {
          ok: false,
          error: `${ws.name}'s folder is already trusted — there is no prompt to answer`,
        };
      }
      // "No, exit" is the highlighted choice, so declining is Enter alone
      if (!accept) {
        deps.write(s.key, "\r");
        return { ok: true };
      }
      const quiet = deps.waitQuiet(s.key);
      // separate writes: one chunk holding both keys reads as a paste
      deps.write(s.key, TRUST_DOWN);
      await sleep(KEY_GAP_MS);
      deps.write(s.key, "\r");
      await quiet;
      if (!deps.hasPty(s.key)) {
        return {
          ok: false,
          error: `${ws.name}'s session exited — the prompt did not take "Yes"`,
        };
      }
      return { ok: true };
    },

    noteAutoApproved(sessionKey: string, gates: ApprovedGate[]): void {
      const noted = autoApproved.get(sessionKey) ?? [];
      autoApproved.set(sessionKey, [...new Set([...noted, ...gates])]);
    },

    publishFinish(
      sessionKey: string,
      message: string,
      ended: FinishEnd = "finished",
      error?: string,
    ): void {
      // the real finish is still to come, so the quiet watch stays on
      if (ended !== "background") awaitingFinish.delete(sessionKey);
      const text = String(message ?? "").trim();
      if (!text) return;
      const target = finishTarget(sessionKey);
      if (!target) return;
      const gates = autoApproved.get(sessionKey);
      const finish: Finish = {
        ...target,
        message: text,
        ended,
        ...(error ? { error } : {}),
        ...(gates?.length ? { autoApproved: gates } : {}),
      };
      autoApproved.delete(sessionKey);
      deliverFinish(finish);
    },

    // For a finish reported while the app quits: a parked watcher and the main
    // agent die with it, so only the saved queue reaches the next start.
    queueFinish(sessionKey: string, message: string, ended: FinishEnd): void {
      const text = message.trim();
      if (!text) return;
      const target = finishTarget(sessionKey);
      if (target) enqueue({ ...target, message: text, ended });
    },

    publishQuestion(p: AskPrompt): void {
      const target = finishTarget(p.sessionKey);
      if (!target) return;
      const parts = [
        p.summary?.trim() ?? "",
        ...p.questions.map((q) => {
          const text = q.question.trim();
          if (!text) return "";
          const opts = spokenOptions(q);
          return opts ? `${text}\nOptions: ${opts}` : text;
        }),
      ].filter(Boolean);
      const message = parts.join("\n\n");
      if (!message) return;
      deliverFinish({ ...target, message, ended: "question" });
    },

    // Called once a minute: reports a delegate that sent no finish and has sat
    // quiet for QUIET_MS, since nothing else would ever tell the main agent.
    checkQuiet(now: number): void {
      for (const [key, rec] of [...awaitingFinish]) {
        const row = deps
          .snapshot()
          .find((r) => r.workspaceId === rec.workspaceId)
          ?.sessions.find((s) => s.key === key);
        const kind = row?.kind ?? "none";
        const closed = !deps.hasPty(key);
        // a turn waiting on background work reads idle once the sweep demotes
        // it, but its finish is still to come
        const busy =
          (kind !== "idle" && kind !== "none") || row?.awaitingBackground;
        if (!closed && busy) {
          rec.quietSince = null;
          continue;
        }
        if (rec.quietSince === null) {
          rec.quietSince = now;
          continue;
        }
        if (now - rec.quietSince < QUIET_MS) continue;
        awaitingFinish.delete(key);
        const ws = deps.getWorkspaces().find((w) => w.id === rec.workspaceId);
        if (!ws) continue;
        const minutes = Math.round((now - rec.quietSince) / 60000);
        deliverFinish({
          workspace: ws.name,
          session: rec.label,
          ended: "quiet",
          message: `No finish ${minutes} minutes after the last send; the session ${closed ? "has closed" : "is idle"}.`,
        });
      }
    },

    watch(
      timeoutSeconds = WATCH_DEFAULT_S,
      signal?: AbortSignal,
    ): Promise<WatchResult> {
      const queued = queue[0];
      if (queued) {
        changeQueue((q) => q.shift());
        handedOut++;
        return Promise.resolve(queued);
      }
      const secs = Math.min(
        Math.max(Number(timeoutSeconds) || WATCH_DEFAULT_S, 1),
        WATCH_MAX_S,
      );
      return new Promise<WatchResult>((resolve) => {
        if (signal?.aborted) return resolve({ timeout: true });
        const fire = (f: Finish) => {
          clearTimeout(timer);
          resolve(f);
        };
        // a timeout and a caller that walks away both drop the parked
        // resolver, or the next finish resolves a promise nobody is holding
        // and the entry is lost
        const release = () => {
          clearTimeout(timer);
          if (waiter === fire) waiter = null;
          resolve({ timeout: true });
        };
        const timer = setTimeout(release, secs * 1000);
        signal?.addEventListener("abort", release, { once: true });
        waiter = fire;
      });
    },

    // A nudge types one prompt, so a second queued finish waits for another.
    // Nudge again only if this turn read a finish: a turn that read none and
    // still left the queue full would otherwise nudge forever.
    mainTurnEnded(): void {
      const read = handedOut > 0;
      handedOut = 0;
      const next = queue[0];
      if (read && next)
        deps.nudgeMain(next.workspace, next.topic ?? next.session);
    },

    nudgeIfQueued(): void {
      const next = queue[0];
      if (next) deps.nudgeMain(next.workspace, next.topic ?? next.session);
    },

    say(text: string): SayResult {
      const t = String(text ?? "").trim();
      if (!t) return { ok: false, error: "empty text" };
      if (t.length > MAX_SAY)
        return {
          ok: false,
          error: `text is ${t.length} characters — the cap is ${MAX_SAY}; speak a summary, not the output`,
        };
      if (!deps.say(t))
        return { ok: false, error: "no JARVIS window is listening" };
      return { ok: true, muted: !deps.voiceOn() };
    },

    async preview(path: string): Promise<SendResult> {
      const read = await readTextFile(path);
      if (!read.ok) return { ok: false, error: read.error };
      if (!deps.previewPath(path))
        return { ok: false, error: "no JARVIS window is listening" };
      return { ok: true };
    },
  };
  return orchestrator;
}

export type Orchestrator = ReturnType<typeof createOrchestrator>;
