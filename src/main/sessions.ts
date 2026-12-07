import type { AgentId } from "../shared/types";

export interface SessionInfo {
  key: string;
  workspaceId: string;
  label: string;
  cwd: string;
  worktree: boolean;
  /** Opened by the orchestrator's jarvis_launch; only these idle-close. */
  delegated: boolean;
  /** The agent running in the tab; absent means Claude. */
  agent?: AgentId;
  /** The Claude model alias the session was launched with; absent for another agent. */
  model?: string;
  /** A read-only review peer: the label of the session that opened it. */
  peerOf?: string;
  /** Launched with Claude's permission bypass; Codex and Antigravity get theirs whenever they are not read-only. */
  dangerous?: boolean;
  /** Launched in the agent's read-only mode. */
  readOnly?: boolean;
}

export type Reservation = Pick<SessionInfo, "key" | "workspaceId" | "label">;

/** Every session JARVIS launched and has not closed, live or exited: a
 * session that ended on its own keeps its entry, so closing its tab still
 * finds the worktree to remove. A reservation holds a key while its launch is
 * still awaiting, so a second launch started meanwhile sees its label and
 * sees it as taken. */
export function createSessionRegistry() {
  const sessions = new Map<string, SessionInfo>();
  const reservations = new Map<string, Reservation>();
  return {
    reserve(r: Reservation): boolean {
      if (reservations.has(r.key)) return false;
      reservations.set(r.key, r);
      return true;
    },
    release(key: string): void {
      reservations.delete(key);
    },
    reserved(workspaceId: string): Reservation[] {
      return [...reservations.values()].filter(
        (r) => r.workspaceId === workspaceId,
      );
    },
    add(s: SessionInfo): void {
      sessions.set(s.key, s);
    },
    remove(key: string): SessionInfo | undefined {
      const s = sessions.get(key);
      sessions.delete(key);
      return s;
    },
    get(key: string): SessionInfo | undefined {
      return sessions.get(key);
    },
    forWorkspace(workspaceId: string): SessionInfo[] {
      return [...sessions.values()].filter(
        (s) => s.workspaceId === workspaceId,
      );
    },
  };
}
