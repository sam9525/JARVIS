import { MAIN_LABEL, parseSessionKey } from "../shared/session-key";
import type {
  AgentId,
  PipelineStage,
  SessionStatus,
  StatusEvent,
  StatusKind,
  ToolEvent,
  TurnEnd,
  WorkspaceStatus,
} from "../shared/types";
import { displayKind } from "../shared/turn-end";

// Stop does not fire when the user hits Esc, so a workspace could sit reading
// "running" forever. Staleness closes that gap.
export const STALE_MS = 60000;

// an inbox row from a project last touched days ago should not sit forever:
// 6h of wall-clock idleness with no live terminal and the whole row goes
export const EXPIRE_MS = 6 * 60 * 60 * 1000;

const ESC = "\x1b";

interface Entry {
  workspaceId: string;
  label: string;
  worktree: boolean;
  kind: StatusKind;
  call: string;
  step: string;
  peerOf: string;
  stage: PipelineStage | "";
  // the open question's text, "" when none
  question: string;
  message: string;
  messageAt: number;
  delegatedBy: string;
  delegatedAt: number;
  since: number;
  lastEventAt: number;
  sessionId: string;
  // the session countTool last counted for, which runs ahead of applyStatus on
  // each hook, so it must not touch the id applyStatus compares against
  countedSessionId: string;
  reads: Set<string>;
  edits: Set<string>;
  ptyAlive: boolean;
  // a pty this app spawned. Narrower than ptyAlive, which any hook event
  // sets — a `claude` run by hand in the same folder resolves to the same
  // workspace, and the terminal panel must not read that as its own session.
  ptyOwned: boolean;
  topic: string;
  // a topic named by the sender; a later title word does not replace it
  topicPinned: boolean;
  // how the last turn ended, while nothing has happened since; the idle_prompt
  // timer keeps it, any other kind clears it
  ended: TurnEnd | "";
  // the API error name behind a failed ending
  error: string;
  agent?: AgentId;
  // the last Stop waited on background work; kept through the sweep's
  // demotion, cleared by the next turn start or end
  awaitingBackground: boolean;
  // ms epoch this key's pty spawned (a resumed conversation's own start when
  // known); 0 while no pty of ours runs under the key
  startedAt: number;
}

export interface StatusStore {
  restore(saved: unknown): void;
  applyStatus(e: StatusEvent): boolean;
  countTool(e: ToolEvent): boolean;
  /** A key the user sent to a session. No hook reports a permission answer
   * until the next tool, so the keys that end a prompt end its status here. */
  promptKeyed(key: string, data: string, now: number): boolean;
  /** The user dismissed a plain-text question: its ending reads finished. */
  skipQuestion(key: string): boolean;
  /** An idle session waits on a question asked before the app restarted. */
  restoreQuestion(key: string): boolean;
  /** The user closed a workspace's inbox row. True when newly closed. */
  dismiss(workspaceId: string): boolean;
  markDelegated(key: string, by: string, now: number): boolean;
  /** `startedAt` is a resumed conversation's own start; absent means now. */
  ptyLaunched(key: string, now: number, startedAt?: number): boolean;
  sessionOpened(
    key: string,
    worktree: boolean,
    now: number,
    agent?: AgentId,
    peerOf?: string,
  ): boolean;
  setTopic(key: string, topic: string, pinned?: boolean): boolean;
  ptyExited(key: string, now: number, exitCode: number): boolean;
  /** `msSinceOutput` reads a session's terminal: one that still prints is
   * mid-turn (a long tool sends no hook), so it is not demoted. */
  sweep(now: number, msSinceOutput?: (key: string) => number): boolean;
  snapshot(): WorkspaceStatus[];
  sessionId(key: string): string;
}

// asking and blocked share a rank: both wait on the user
const URGENCY: Record<StatusKind, number> = {
  asking: 0,
  blocked: 0,
  working: 1,
  crashed: 2,
  idle: 3,
  none: 4,
};

const bySessionOrder = (a: Entry, b: Entry): number =>
  a.label === b.label
    ? 0
    : a.label === MAIN_LABEL
      ? -1
      : b.label === MAIN_LABEL
        ? 1
        : a.label < b.label
          ? -1
          : 1;

export function createStatusStore(
  workspaceIds: () => Iterable<string> = () => [],
): StatusStore {
  const entries = new Map<string, Entry>();
  // workspaces whose inbox row the user closed
  const dismissed = new Set<string>();

  // An entry records its own workspace id and label: from the caller's owner
  // when it has one (an event names its workspace), else parsed from the key
  // against the live workspace list, since a workspace id may hold a `#`. A
  // given owner also corrects an entry first made from a bare key.
  const entry = (
    key: string,
    now: number,
    owner?: { workspaceId: string; label: string },
  ): Entry => {
    let e = entries.get(key);
    if (!e) {
      const { workspaceId, label } =
        owner ?? parseSessionKey(key, workspaceIds());
      e = {
        workspaceId,
        label,
        worktree: false,
        kind: "none",
        call: "",
        step: "",
        peerOf: "",
        stage: "",
        question: "",
        message: "",
        messageAt: 0,
        delegatedBy: "",
        delegatedAt: 0,
        since: now,
        lastEventAt: now,
        sessionId: "",
        countedSessionId: "",
        reads: new Set(),
        edits: new Set(),
        ptyAlive: false,
        ptyOwned: false,
        topic: "",
        topicPinned: false,
        ended: "",
        error: "",
        awaitingBackground: false,
        startedAt: 0,
      };
      entries.set(key, e);
    }
    if (owner) {
      e.workspaceId = owner.workspaceId;
      e.label = owner.label;
    }
    return e;
  };

  const ownerOf = (ev: {
    workspaceId: string;
    sessionKey: string;
  }): { workspaceId: string; label: string } => ({
    workspaceId: ev.workspaceId,
    label: parseSessionKey(ev.sessionKey, [ev.workspaceId]).label,
  });

  const resetCounts = (e: Entry) => {
    e.reads.clear();
    e.edits.clear();
  };

  return {
    // Closing the app must not lose the last thing Claude said, or bring back a
    // row the user closed. Only the message and the closed mark are kept: a
    // restored workspace has no live terminal, so it reads idle with no counts
    // until a session actually starts.
    restore(saved) {
      if (!Array.isArray(saved)) return;
      for (const raw of saved as Partial<WorkspaceStatus>[]) {
        if (typeof raw?.workspaceId !== "string") continue;
        // read first: a closed row may have no message
        if (raw.dismissed === true) dismissed.add(raw.workspaceId);
        if (typeof raw.message !== "string" || !raw.message) continue;
        const since = typeof raw.since === "number" ? raw.since : Date.now();
        const e = entry(raw.workspaceId, since, {
          workspaceId: raw.workspaceId,
          label: MAIN_LABEL,
        });
        e.kind = "idle";
        e.message = raw.message;
        e.messageAt = since;
        e.since = since;
      }
    },

    applyStatus(ev) {
      // the app's own pty is gone, so this is a late hook from a closed or
      // crashed tab; applying it would mark a dead session live for good
      if (ev.fromApp && !entries.get(ev.sessionKey)?.ptyOwned) return false;
      const e = entry(ev.sessionKey, ev.ts, ownerOf(ev));
      // the idle_prompt timer (idle with no ending) is not news
      const reopened =
        (ev.kind !== "idle" || !!ev.ended) && dismissed.delete(ev.workspaceId);
      // A new session's inbox starts empty — but only work takes a workspace
      // over. Claude's ~60s idle Notification, and every event from a second
      // `claude` in the same folder (a CLI window resolves to the same
      // workspace as the app's own terminal), arrive under an unfamiliar id
      // and must not blank the last message. Work announces itself first:
      // UserPromptSubmit, then tools.
      const sessionChanged =
        ev.sessionId !== e.sessionId && ev.kind === "working";
      // an entry that has never seen a session adopts whichever id speaks
      // first, so that session's own later events don't read as a takeover
      if (sessionChanged || !e.sessionId) e.sessionId = ev.sessionId;
      if (sessionChanged) {
        if (e.countedSessionId !== ev.sessionId) resetCounts(e);
        e.message = "";
        // provenance shares the message's lifecycle, except for a mark made
        // after the old session's last event: a fresh send's /clear opens a
        // new session id, and that mark labels the turn the new id starts
        if (e.delegatedAt < e.lastEventAt) e.delegatedBy = "";
      }
      // a permission prompt carries no call of its own; the pending PreToolUse
      // call is exactly what the user needs to see, so keep it. A turn left
      // waiting on background work runs no call, and its row shows the message;
      // a peer's waiting turn is not reported, so its call stays
      const call = ev.awaitingBackground && !e.peerOf ? "" : ev.call || e.call;
      // only Stop carries a message; keep the prior one otherwise so a running
      // turn still remembers the last thing Claude said
      const step = sessionChanged ? (ev.step ?? "") : (ev.step ?? e.step);
      const stage = sessionChanged ? (ev.stage ?? "") : (ev.stage ?? e.stage);
      // a permission prompt leaves the question open behind it
      const question =
        ev.kind === "blocked"
          ? e.question
          : ev.kind === "asking"
            ? (ev.question ?? "")
            : "";
      const message = ev.message ?? e.message;
      const messageAt = ev.message === undefined ? e.messageAt : ev.ts;
      // a turn end from another session id (a hand-run CLI in the same folder,
      // or a late Stop from an old session) says nothing about this entry's
      // turn; e.sessionId is already settled for this event above
      const incoming = ev.sessionId === e.sessionId ? ev.ended : undefined;
      const ended: TurnEnd | "" =
        ev.kind !== "idle" ? "" : (incoming ?? e.ended);
      const awaitingBackground = ev.awaitingBackground ?? e.awaitingBackground;
      const error =
        ev.kind !== "idle" ? "" : incoming ? (ev.error ?? "") : e.error;
      const changed =
        sessionChanged ||
        e.ended !== ended ||
        e.error !== error ||
        e.kind !== ev.kind ||
        e.call !== call ||
        e.step !== step ||
        e.stage !== stage ||
        e.question !== question ||
        e.message !== message ||
        e.messageAt !== messageAt ||
        e.awaitingBackground !== awaitingBackground;
      if (e.kind !== ev.kind) e.since = ev.ts;
      e.kind = ev.kind;
      e.ended = ended;
      e.error = error;
      e.call = call;
      e.step = step;
      e.stage = stage;
      e.question = question;
      e.message = message;
      e.messageAt = messageAt;
      e.awaitingBackground = awaitingBackground;
      e.lastEventAt = ev.ts;
      e.ptyAlive = true; // events only arrive from a live session
      return changed || reopened;
    },

    countTool(ev) {
      const e = entry(ev.sessionKey, ev.ts, ownerOf(ev));
      let changed = false;
      // a new session clears the counts but must NOT swallow the event that
      // announced it — that event is itself the session's first activity
      if (ev.sessionId !== e.countedSessionId) {
        e.countedSessionId = ev.sessionId;
        resetCounts(e);
        changed = true;
      }
      if (ev.tool === "Prompt") {
        const had = e.reads.size > 0 || e.edits.size > 0;
        resetCounts(e);
        return changed || had;
      }
      const before = e.reads.size + e.edits.size;
      // only an opened file counts as a read — a search match is not a read
      if (ev.phase === "pre" && ev.tool === "Read")
        for (const id of ev.nodeIds) e.reads.add(id);
      if (ev.phase === "post" && (ev.tool === "Edit" || ev.tool === "Write"))
        for (const id of ev.nodeIds) e.edits.add(id);
      return changed || e.reads.size + e.edits.size !== before;
    },

    skipQuestion(key) {
      const e = entries.get(key);
      if (!e || e.ended !== "question") return false;
      e.ended = "finished";
      return true;
    },

    restoreQuestion(key) {
      const e = entries.get(key);
      if (!e || e.kind !== "idle" || e.ended === "question") return false;
      e.ended = "question";
      return true;
    },

    dismiss(workspaceId) {
      if (dismissed.has(workspaceId)) return false;
      dismissed.add(workspaceId);
      return true;
    },

    promptKeyed(key, data, now) {
      const e = entries.get(key);
      if (!e) return false;
      // an Enter at a permission prompt reads as working while the question's
      // next page is still open, and no hook reports its Esc
      const prompted =
        e.kind === "blocked" ||
        e.kind === "asking" ||
        (data === ESC && e.question !== "");
      if (!prompted) return false;
      if (data === ESC) {
        e.kind = "idle";
        e.call = "";
        // only Esc: an Enter can be a step to the question's next page
        e.question = "";
      } else if (
        e.kind === "blocked" &&
        (data.includes("\r") || /^\d$/.test(data))
      ) {
        e.kind = "working";
        e.lastEventAt = now; // the sweep counts its quiet time from the answer
      } else {
        return false; // a question's Enter can step to its next page
      }
      e.since = now;
      return true;
    },

    // set by orchestrate.send once the prompt is in the PTY. It survives the
    // turn it labels, whether that turn's UserPromptSubmit arrives under the
    // same session id or the new one /clear opened, and dies with the session
    // after that
    markDelegated(id, by, now) {
      const e = entry(id, now);
      const changed = e.delegatedBy !== by;
      e.delegatedBy = by;
      e.delegatedAt = now;
      return changed;
    },

    // a closed row stays closed here: JARVIS relaunches live tabs at start
    ptyLaunched(id, now, startedAt = now) {
      const e = entry(id, now);
      const wasOwned = e.ptyOwned;
      // a pty already ours keeps the start it had
      if (!wasOwned) e.startedAt = startedAt;
      e.ptyAlive = true;
      e.ptyOwned = true;
      // a restored row carries the timestamp of the message it was saved with,
      // which can already be older than EXPIRE_MS — opening a terminal must not
      // hand the next sweep a six-hour-stale clock for a session starting now
      e.lastEventAt = now;
      if (e.kind === "none") {
        e.kind = "idle";
        e.since = now;
        return true;
      }
      // a restored row is already idle, so the kind says nothing — but the
      // renderer reads `live` to know a session it never launched is running
      return !wasOwned;
    },

    sessionOpened(key, worktree, now, agent, peerOf) {
      const e = entry(key, now);
      // a reopened label is a new conversation, so the old topic is dropped
      const changed =
        e.worktree !== worktree ||
        e.agent !== agent ||
        e.peerOf !== (peerOf ?? "") ||
        e.topic !== "" ||
        e.step !== "" ||
        e.stage !== "";
      e.worktree = worktree;
      e.agent = agent;
      e.peerOf = peerOf ?? "";
      e.step = "";
      e.stage = "";
      e.topic = "";
      e.topicPinned = false;
      return changed;
    },

    setTopic(key, topic, pinned = false) {
      const e = entries.get(key);
      if (!e || (e.topicPinned && !pinned)) return false;
      const changed = e.topic !== topic;
      e.topic = topic;
      e.topicPinned = pinned;
      return changed;
    },

    // A clean exit is what closing a terminal looks like, so it reads as no
    // session. A non-zero exit is a different fact and gets its own word —
    // and keeps the message, because what Claude last said still matters
    // when the session dies.
    ptyExited(id, now, exitCode) {
      const e = entries.get(id);
      if (!e) return false;
      const wasOwned = e.ptyOwned;
      const hadStart = e.startedAt !== 0;
      const wasWaiting = e.awaitingBackground;
      e.ptyOwned = false;
      e.startedAt = 0;
      e.awaitingBackground = false;
      e.question = "";
      if (e.kind === "none") return wasOwned || hadStart || wasWaiting;
      if (exitCode !== 0) dismissed.delete(e.workspaceId);
      e.ptyAlive = false;
      e.kind = exitCode === 0 ? "none" : "crashed";
      e.ended = "";
      e.error = "";
      e.call = "";
      e.step = "";
      e.since = now; // types.ts documents since as the last KIND change
      return true;
    },

    sweep(now, msSinceOutput = () => Infinity) {
      let changed = false;
      // collect, then delete — never delete mid-iteration
      const expired: string[] = [];
      for (const [id, e] of entries) {
        // demote only; staleness must never invent "waiting"
        if (
          e.kind === "working" &&
          e.ptyAlive &&
          now - e.lastEventAt >= STALE_MS &&
          msSinceOutput(id) >= STALE_MS
        ) {
          e.kind = "idle";
          e.step = ""; // Stop never fired, so nothing else will clear it
          e.since = now;
          changed = true;
        }
        // forgetting, not tombstoning: the next hook event recreates the
        // entry. A live terminal keeps its row no matter how quiet — a card
        // reading "no session" beside an open terminal would be a lie — but
        // it does not keep the message: six hours on, "Claude said" is stale
        // whether or not the terminal it was said in is still open.
        if (now - e.lastEventAt >= EXPIRE_MS) {
          if (!e.ptyAlive) expired.push(id);
          else if (e.message) {
            e.message = "";
            e.delegatedBy = ""; // provenance shares the message's lifecycle
            changed = true;
          }
        }
      }
      for (const id of expired) entries.delete(id);
      return changed || expired.length > 0;
    },

    snapshot() {
      const byWorkspace = new Map<string, [string, Entry][]>();
      for (const pair of entries) {
        const group = byWorkspace.get(pair[1].workspaceId) ?? [];
        group.push(pair);
        byWorkspace.set(pair[1].workspaceId, group);
      }
      return [...byWorkspace].map(([workspaceId, group]) => {
        group.sort((x, y) => bySessionOrder(x[1], y[1]));
        const all = group.map(([, e]) => e);
        // the sort is stable, so ties keep the main-first order
        // ranked by display kind, so a failed idle session outranks a plain one
        const urgent = all.reduce((best, e) =>
          URGENCY[displayKind(e)] < URGENCY[displayKind(best)] ? e : best,
        );
        // a helper reports to the tab that opened it, not to the user
        const latest = all
          .filter((e) => !e.peerOf)
          .sort((x, y) => y.messageAt - x.messageAt)[0] ?? {
          message: "",
          messageAt: 0,
        };
        // a waiting tab sets the row, so its own message goes with it, but only
        // while it reads working: the flag outlives the sweep's demotion, and an
        // idle tab must not hide a sibling's newer reply
        const said =
          urgent.kind === "working" &&
          urgent.awaitingBackground &&
          urgent.message &&
          !urgent.peerOf
            ? urgent
            : latest;
        const question =
          urgent.question || all.find((e) => e.question)?.question;
        const sessions: SessionStatus[] = group.map(([key, e]) => ({
          key,
          label: e.label,
          kind: e.kind,
          live: e.ptyOwned,
          call: e.call,
          since: e.since,
          worktree: e.worktree,
          ...(e.topic ? { topic: e.topic } : {}),
          ...(e.ended ? { ended: e.ended } : {}),
          ...(e.ended === "failed" && e.error ? { error: e.error } : {}),
          ...(e.agent ? { agent: e.agent } : {}),
          ...(e.peerOf ? { peerOf: e.peerOf } : {}),
          ...(e.awaitingBackground ? { awaitingBackground: true } : {}),
          ...(e.startedAt ? { startedAt: e.startedAt } : {}),
        }));
        // idle sessions tie in urgency, so one unended idle session (a
        // staleness demotion) vetoes a finished marker; a question or failure
        // is worth showing whatever its siblings did
        const workspaceEnded =
          urgent.kind === "idle" && urgent.ended
            ? urgent.ended !== "finished" ||
              all.every((e) => e.kind !== "idle" || e.ended)
              ? urgent.ended
              : undefined
            : undefined;
        return {
          workspaceId,
          kind: urgent.kind,
          call: urgent.call,
          ...(urgent.step ? { step: urgent.step } : {}),
          ...(urgent.stage ? { stage: urgent.stage } : {}),
          ...(question ? { question } : {}),
          message: said.message,
          messageAt: said.messageAt,
          delegatedBy: urgent.delegatedBy,
          live: all.some((e) => e.ptyOwned),
          ...(workspaceEnded ? { ended: workspaceEnded } : {}),
          ...(workspaceEnded === "failed" && urgent.error
            ? { error: urgent.error }
            : {}),
          since: urgent.since,
          ...(dismissed.has(workspaceId) ? { dismissed: true } : {}),
          reads: all.reduce((n, e) => n + e.reads.size, 0),
          edits: all.reduce((n, e) => n + e.edits.size, 0),
          sessions,
        };
      });
    },

    // "" until a hook has spoken for this session
    sessionId(id) {
      return entries.get(id)?.sessionId ?? "";
    },
  };
}
