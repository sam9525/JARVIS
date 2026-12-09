import {
  cleanLabel,
  LABEL_MAX_LENGTH,
  sessionKey,
} from "../shared/session-key";
import type { Workspace } from "../shared/types";
import type { TabOptions } from "./orchestrate";
import {
  createPeers,
  type PeerAgent,
  type PeerFinish,
  type PeerRole,
} from "./peers";
import { confirmSubmit } from "./submit-confirm";
import { trustQuestion } from "../shared/trust-header";

/** Appended by the app to every review prompt, whatever the caller wrote. */
export const READ_ONLY_RULE =
  "Read only: do not edit, create or delete any file. Answer in plain text as your final message.";

/** Appended by the app to every build prompt, whatever the caller wrote. */
export const BUILD_RULE =
  "Work only in this folder. Commit your work on this branch. Do not merge, rebase onto another branch, or push. End with a short summary of what changed and how you tested it.";

const AGENT_TAGS: Record<PeerAgent, string> = {
  claude: "claude",
  codex: "codex",
  antigravity: "agy",
};

const PEER_BRANCH_PREFIX = "peer/";

/** The peer's tab label: the parent's label, then the caller's label or
 * `<role>-<agent>`. The parent part is cut so the suffix always fits. */
export function peerLabel(
  parentLabel: string,
  agent: PeerAgent,
  label: string,
  role: PeerRole = "review",
): string {
  const suffix = cleanLabel(label) || `${role}-${AGENT_TAGS[agent]}`;
  const room = Math.max(0, LABEL_MAX_LENGTH - suffix.length - 1);
  const parent = parentLabel.slice(0, room).trim();
  return cleanLabel(parent ? `${parent}-${suffix}` : suffix);
}

export interface PeerHostDeps {
  mainKey: string;
  sessionOf(
    key: string,
  ): { workspaceId: string; label: string; cwd: string } | undefined;
  workspaceOf(id: string): Workspace | undefined;
  hasPty(key: string): boolean;
  /** The folder's HEAD commit sha, or null when it cannot be read. */
  headOf(cwd: string): Promise<string | null>;
  /** `base`, or the first of `base-2`, `base-3`… no branch holds yet. */
  freeBranch(root: string, base: string): Promise<string>;
  /** Deletes the branch when its work is already in `into` (a commit sha);
   * false when it is not, or git refuses. */
  deleteBranch(cwd: string, branch: string, into: string): Promise<boolean>;
  /** The model a review peer of this company opens on. */
  reviewModel(agent: PeerAgent): Promise<string>;
  /** Opens the tab and waits for it to settle; the orchestrator's openPeer. */
  openTab(
    ws: Workspace,
    label: string,
    agent: PeerAgent,
    opts: TabOptions,
  ): Promise<{ ok: true; key: string } | { ok: false; error: string }>;
  /** The two-write submit; false when the tab has no terminal. */
  typePrompt(key: string, prompt: string): boolean;
  /** Resolves on the tab's next submit hook; null when no hook can confirm. */
  waitSubmit(key: string): Promise<boolean> | null;
  /** False while an open prompt would take an Enter as a choice. */
  canPressEnter(key: string): boolean;
  pressEnter(key: string): boolean;
  /** closeSession: judges the worktree against `mergeTarget`, then calls
   * `settleClose`; `kept` says what stayed and why. */
  close(key: string): Promise<{ kept?: string }>;
  /** Hands a non-peer finish to the main agent. */
  publish(key: string, finish: PeerFinish): void;
  /** The user's recorded Trust answers; `take` spends one. */
  trustAnswer: {
    peek(key: string, root: string): boolean;
    take(key: string, root: string): boolean;
  };
  /** Writes the workspace's root to Antigravity's trusted list (or refuses). */
  trustRoot(
    ws: Workspace,
    accept: boolean,
  ): Promise<{ ok: true; note?: string } | { ok: false; error: string }>;
}

interface PeerMeta {
  role: PeerRole;
  branch: string;
  // the opener's folder, kept so a close after the opener left still judges
  // the peer's work against the opener's HEAD
  openerCwd: string;
  // the commit the build branch started at: a Stop still on it has committed nothing
  startPoint: string;
}

/** The app side of peers: who may open them, how their tabs are launched,
 * where their finishes go, and what their close keeps. */
export function createPeerHost(deps: PeerHostDeps) {
  // keys between their check and their registration: two opens of the same
  // label at once would otherwise both pass the check and share one tab
  const launching = new Set<string>();
  const metas = new Map<string, PeerMeta>();
  // a build finish still reading its head; a tab gone meanwhile waits for it,
  // so the real finish is kept ahead of the "tab closed" failure
  const finishing = new Map<string, Promise<void>>();

  const peers = createPeers({
    async launch(parentKey, agent, label, role) {
      const parent = deps.sessionOf(parentKey);
      const ws = parent && deps.workspaceOf(parent.workspaceId);
      if (!parent || !ws) return { ok: false, error: "parent closed" };
      const tabLabel = peerLabel(parent.label, agent, label, role);
      const key = sessionKey(ws.id, tabLabel);
      // launching a live key is a no-op that would hand back someone else's tab
      if (launching.has(key) || deps.sessionOf(key) || deps.hasPty(key))
        return {
          ok: false,
          error: `${ws.name} already has a tab "${tabLabel}" — close it or pass another label`,
        };
      launching.add(key);
      try {
        // the peer's own worktree starts at the opener's commit, so it sees
        // the opener's work and a build merges back as a plain branch
        const startPoint = await deps.headOf(parent.cwd);
        if (!startPoint)
          return {
            ok: false,
            error: `could not read the commit of ${parent.label}'s folder ${parent.cwd}`,
          };
        const branch = await deps.freeBranch(
          ws.rootPath,
          `${PEER_BRANCH_PREFIX}${tabLabel}`,
        );
        const build = role === "build";
        const opened = await deps.openTab(ws, tabLabel, agent, {
          ...(build
            ? agent === "claude"
              ? { model: "opus" }
              : {}
            : { model: await deps.reviewModel(agent) }),
          readOnly: !build,
          dangerous: build,
          peerOf: parent.label,
          branch,
          startPoint,
        });
        if (opened.ok)
          metas.set(opened.key, {
            role,
            branch,
            openerCwd: parent.cwd,
            startPoint,
          });
        // the tab, if any, was closed against the start point, so the branch
        // holds nothing of its own
        else await deps.deleteBranch(parent.cwd, branch, startPoint);
        return opened;
      } finally {
        launching.delete(key);
      }
    },
    send: async (key, prompt) => {
      const build = metas.get(key)?.role === "build";
      const rule = build ? BUILD_RULE : READ_ONLY_RULE;
      // registered before the write so the submit hook cannot slip past
      const submitted = deps.waitSubmit(key);
      if (!deps.typePrompt(key, `${prompt.trimEnd()}\n\n${rule}`)) return false;
      if (!submitted) return true;
      // Codex reads an Enter that lands while it still takes in a paste as a
      // newline, and a long paste takes it seconds; Enter is pressed again
      // until the submit hook is heard
      return confirmSubmit({
        submitted,
        canPress: () => deps.canPressEnter(key),
        pressEnter: () => deps.pressEnter(key),
      });
    },
    close: async (key) => (await deps.close(key)).kept,
  });

  async function deliver(key: string, finish: PeerFinish): Promise<void> {
    const meta = metas.get(key);
    let out = finish;
    if (meta?.role === "build") {
      const cwd = deps.sessionOf(key)?.cwd;
      const head = cwd ? await deps.headOf(cwd) : null;
      // an agent can end its turn while its checks still run and commit on a
      // later turn; the wait stays open until a commit or its own timeout
      if (finish.ended === "finished" && head === meta.startPoint) return;
      out = { ...finish, branch: meta.branch, ...(head ? { head } : {}) };
    }
    if (!peers.finished(key, out)) deps.publish(key, out);
  }

  return {
    canOpenPeers(key: string): boolean {
      if (key === deps.mainKey || !deps.hasPty(key)) return false;
      const info = deps.sessionOf(key);
      const ws = info && deps.workspaceOf(info.workspaceId);
      // a review reads a repo; a vault session has nothing to review
      return Boolean(ws && !ws.isSelf && ws.kind === "code");
    },
    open: peers.open,
    wait: peers.wait,
    /** Trusts the caller's repo for Antigravity, only after the app saw the
     * caller's session answer the Trust question for that root. */
    async trust(caller: string, _agent: "antigravity", accept: boolean) {
      const info = deps.sessionOf(caller);
      const ws = info && deps.workspaceOf(info.workspaceId);
      if (!ws) return { ok: false as const, error: "parent closed" };
      if (accept && !deps.trustAnswer.peek(caller, ws.rootPath))
        return {
          ok: false as const,
          error:
            "the user's Trust answer was not seen — ask with AskUserQuestion " +
            `(header "Trust", question "${trustQuestion(ws.rootPath)}"), then call peer_trust`,
        };
      const out = await deps.trustRoot(ws, accept);
      // the answer is spent only once the write held, so a failed write can retry
      if (accept && out.ok) deps.trustAnswer.take(caller, ws.rootPath);
      return out;
    },
    close: peers.close,

    /** A peer's finish goes to its parent's wait, a build's with its branch
     * and head commit; any other is published. */
    async finish(key: string, finish: PeerFinish): Promise<void> {
      const delivery = deliver(key, finish);
      finishing.set(key, delivery);
      try {
        await delivery;
      } finally {
        if (finishing.get(key) === delivery) finishing.delete(key);
      }
    },

    /** The commit a closing peer's worktree must already be in before it is
     * removed: its opener's HEAD. Undefined for any other session. */
    async mergeTarget(key: string): Promise<string | undefined> {
      const meta = metas.get(key);
      if (!meta) return undefined;
      return (await deps.headOf(meta.openerCwd)) ?? undefined;
    },

    /** Called by every close of a peer's tab, after its worktree was removed
     * or kept: a removed worktree's branch is deleted once its work is in the
     * opener's HEAD. Says why a branch stayed; forgets the peer either way. */
    async settleClose(
      key: string,
      worktreeRemoved: boolean,
    ): Promise<string | undefined> {
      const meta = metas.get(key);
      metas.delete(key);
      if (!meta || !worktreeRemoved) return undefined;
      const into = await deps.headOf(meta.openerCwd);
      if (into && (await deps.deleteBranch(meta.openerCwd, meta.branch, into)))
        return undefined;
      return `branch ${meta.branch} (not merged into the opener's branch)`;
    },

    /** A session closed or exited: a peer's parent stops waiting on it, and
     * a parent's peers are closed. */
    async gone(key: string): Promise<void> {
      await finishing.get(key);
      peers.peerGone(key, {
        message: "",
        ended: "failed",
        error: "the peer's tab closed",
      });
      await peers.parentGone(key);
    },
  };
}
