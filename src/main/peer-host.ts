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
  /** `git branch -d` run in `cwd`, so "merged" means merged into its HEAD;
   * false when git refuses. */
  deleteBranch(cwd: string, branch: string): Promise<boolean>;
  /** Opens the tab and waits for it to settle; the orchestrator's openPeer. */
  openTab(
    ws: Workspace,
    label: string,
    agent: PeerAgent,
    opts: TabOptions,
  ): Promise<{ ok: true; key: string } | { ok: false; error: string }>;
  /** The two-write submit; false when the tab has no terminal. */
  typePrompt(key: string, prompt: string): boolean;
  /** Closes the tab; its worktree is removed only when its commits are in
   * `against` (a commit sha), else in the usual start point. `removed` is
   * true when the worktree is gone; `kept` says what stayed and why. */
  close(
    key: string,
    against?: string,
  ): Promise<{ removed: boolean; kept?: string }>;
  /** Hands a non-peer finish to the main agent. */
  publish(key: string, finish: PeerFinish): void;
}

interface PeerMeta {
  role: PeerRole;
  branch: string;
  // the opener's folder, kept so a close after the opener left still judges
  // the peer's work against the opener's HEAD
  openerCwd: string;
}

/** The app side of peers: who may open them, how their tabs are launched,
 * where their finishes go, and what their close keeps. */
export function createPeerHost(deps: PeerHostDeps) {
  // keys between their check and their registration: two opens of the same
  // label at once would otherwise both pass the check and share one tab
  const launching = new Set<string>();
  const metas = new Map<string, PeerMeta>();

  // The worktree goes only when its commits are in the opener's HEAD; the
  // branch is then deleted from the opener's folder, where git's own merged
  // check reads that same HEAD.
  async function closePeer(key: string): Promise<string | void> {
    const meta = metas.get(key);
    metas.delete(key);
    if (!meta) return (await deps.close(key)).kept;
    const against = (await deps.headOf(meta.openerCwd)) ?? undefined;
    const closed = await deps.close(key, against);
    if (closed.kept) return closed.kept;
    if (!closed.removed) return;
    if (await deps.deleteBranch(meta.openerCwd, meta.branch)) return;
    return `branch ${meta.branch} (not merged into the opener's HEAD)`;
  }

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
          ...(agent === "claude" ? { model: build ? "opus" : "sonnet" } : {}),
          readOnly: !build,
          dangerous: build,
          peerOf: parent.label,
          branch,
          startPoint,
        });
        if (opened.ok)
          metas.set(opened.key, { role, branch, openerCwd: parent.cwd });
        return opened;
      } finally {
        launching.delete(key);
      }
    },
    send: async (key, prompt) => {
      const build = metas.get(key)?.role === "build";
      const rule = build ? BUILD_RULE : READ_ONLY_RULE;
      return deps.typePrompt(key, `${prompt.trimEnd()}\n\n${rule}`);
    },
    close: closePeer,
  });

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
    close: peers.close,

    /** A peer's finish goes to its parent's wait, a build's with its branch
     * and head commit; any other is published. */
    async finish(key: string, finish: PeerFinish): Promise<void> {
      const meta = metas.get(key);
      let out = finish;
      if (meta?.role === "build") {
        const cwd = deps.sessionOf(key)?.cwd;
        const head = cwd ? await deps.headOf(cwd) : null;
        out = { ...finish, branch: meta.branch, ...(head ? { head } : {}) };
      }
      if (!peers.finished(key, out)) deps.publish(key, out);
    },

    /** A session closed or exited: a peer's parent stops waiting on it, and
     * a parent's peers are closed. */
    async gone(key: string): Promise<void> {
      peers.peerGone(key, {
        message: "",
        ended: "failed",
        error: "the peer's tab closed",
      });
      await peers.parentGone(key);
    },
  };
}
