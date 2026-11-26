import {
  cleanLabel,
  LABEL_MAX_LENGTH,
  sessionKey,
} from "../shared/session-key";
import type { Workspace } from "../shared/types";
import type { TabOptions } from "./orchestrate";
import { createPeers, type PeerAgent, type PeerFinish } from "./peers";

/** Appended by the app to every review prompt, whatever the caller wrote. */
export const READ_ONLY_RULE =
  "Read only: do not edit, create or delete any file. Answer in plain text as your final message.";

const AGENT_TAGS: Record<PeerAgent, string> = {
  claude: "claude",
  antigravity: "agy",
};

/** The peer's tab label: the parent's label, then the caller's label or
 * `review-<agent>`. The parent part is cut so the suffix always fits. */
export function peerLabel(
  parentLabel: string,
  agent: PeerAgent,
  label: string,
): string {
  const suffix = cleanLabel(label) || `review-${AGENT_TAGS[agent]}`;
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
  /** Opens the tab and waits for it to settle; the orchestrator's openPeer. */
  openTab(
    ws: Workspace,
    label: string,
    agent: PeerAgent,
    opts: TabOptions,
  ): Promise<{ ok: true; key: string } | { ok: false; error: string }>;
  /** The two-write submit; false when the tab has no terminal. */
  typePrompt(key: string, prompt: string): boolean;
  close(key: string): Promise<void>;
  /** Hands a non-peer finish to the main agent. */
  publish(key: string, finish: PeerFinish): void;
}

/** The app side of review peers: who may open them, how their tabs are
 * launched, and where their finishes go. */
export function createPeerHost(deps: PeerHostDeps) {
  // keys between their check and their registration: two opens of the same
  // label at once would otherwise both pass the check and share one tab
  const launching = new Set<string>();
  const peers = createPeers({
    async launch(parentKey, agent, label) {
      const parent = deps.sessionOf(parentKey);
      const ws = parent && deps.workspaceOf(parent.workspaceId);
      if (!parent || !ws) return { ok: false, error: "parent closed" };
      const tabLabel = peerLabel(parent.label, agent, label);
      const key = sessionKey(ws.id, tabLabel);
      // launching a live key is a no-op that would hand back someone else's tab
      if (launching.has(key) || deps.sessionOf(key) || deps.hasPty(key))
        return {
          ok: false,
          error: `${ws.name} already has a tab "${tabLabel}" — close it or pass another label`,
        };
      launching.add(key);
      try {
        // a worktree session's peers read its worktree, not the workspace root
        return await deps.openTab(ws, tabLabel, agent, {
          cwd: parent.cwd,
          ...(agent === "claude" ? { model: "sonnet" } : {}),
          readOnly: true,
          peerOf: parent.label,
        });
      } finally {
        launching.delete(key);
      }
    },
    send: async (key, prompt) =>
      deps.typePrompt(key, `${prompt.trimEnd()}\n\n${READ_ONLY_RULE}`),
    close: (key) => deps.close(key),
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

    /** A peer's finish goes to its parent's wait; any other is published. */
    finish(key: string, finish: PeerFinish): void {
      if (!peers.finished(key, finish)) deps.publish(key, finish);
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
