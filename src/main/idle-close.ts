import { OUTPUT_REFUSAL } from "./orchestrate";
import type { SessionInfo } from "./sessions";
import type { Workspace } from "../shared/types";

// ponytail: env override exists only to test the close live without waiting
export const IDLE_CLOSE_MS =
  Number(process.env.JARVIS_IDLE_CLOSE_MS) || 60 * 60 * 1000;

/** A longer gap between two checks means the PC slept. Sleep is not idle time,
 * and a turn cut by sleep reads as idle. */
export const WAKE_GAP_MS = 5 * 60 * 1000;

/** A git call that hangs must not hold up the check of every other tab. */
export const GIT_CHECK_LIMIT_MS = 60 * 1000;

const PROMPT_WAITING = "a sent prompt has not run yet";

/** Keys of live sessions in project workspaces. The main agent never closes,
 * and a session without a terminal waits for the user. */
export function idleCloseKeys(
  workspaces: Workspace[],
  sessionsOf: (workspaceId: string) => SessionInfo[],
  hasPty: (key: string) => boolean,
): string[] {
  return workspaces
    .filter((w) => !w.isSelf)
    .flatMap((w) => sessionsOf(w.id))
    .filter((s) => hasPty(s.key))
    .map((s) => s.key);
}

/** Keys of the live helper tabs a session opened. `peerOf` holds the opener's
 * label, not its key. */
export function openPeersOf(
  opener: SessionInfo,
  sessionsOf: (workspaceId: string) => SessionInfo[],
  hasPty: (key: string) => boolean,
): string[] {
  return sessionsOf(opener.workspaceId)
    .filter((s) => s.peerOf === opener.label && hasPty(s.key))
    .map((s) => s.key);
}

export interface IdleCloseDeps {
  /** Live project sessions; never the main agent. */
  keys(): string[];
  /** The open helper tabs of a tab; closing it closes them too. */
  peersOf(key: string): string[];
  msSinceActivity(key: string): number;
  /** True while a sent prompt has not run. */
  unconfirmed(key: string): boolean;
  /** Why `closeIfIdle` would refuse; null when it would close. */
  refusal(key: string): string | null;
  /** Why the session's worktree must stay; null when nothing would be lost. */
  keepsWork(key: string): Promise<string | null>;
  /** False when the session was left open. */
  closeIfIdle(key: string): Promise<boolean>;
  log(line: string): void;
  /** Restarts every activity clock. */
  resumed(): void;
}

export async function withLimit<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error("git check timed out")),
      GIT_CHECK_LIMIT_MS,
    );
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** Returns the check to run once a minute. It closes every session idle for
 * `idleMs` and remembers each tab's last logged reason, so a tab that stays
 * open logs one line, not one a minute. */
export function createIdleClose(
  deps: IdleCloseDeps,
  idleMs = IDLE_CLOSE_MS,
  now: () => number = Date.now,
): () => Promise<void> {
  const loggedReason = new Map<string, string>();
  let lastRunAt = now();
  let running = false;

  const slept = (): boolean => now() - lastRunAt > WAKE_GAP_MS;

  function kept(key: string, reason: string): void {
    if (loggedReason.get(key) === reason) return;
    loggedReason.set(key, reason);
    deps.log(`${key} kept: ${reason}`);
  }

  /** Why a helper tab in use keeps its opener open; null when none does. */
  function peerInUse(key: string): string | null {
    for (const peer of deps.peersOf(key)) {
      if (deps.msSinceActivity(peer) < idleMs)
        return `its helper tab ${peer} is still in use`;
      if (deps.unconfirmed(peer))
        return `its helper tab ${peer}: ${PROMPT_WAITING}`;
    }
    return null;
  }

  /** Why the worktree of the tab or of a helper must stay; null when none. */
  async function heldWork(key: string): Promise<string | null> {
    const own = await withLimit(deps.keepsWork(key));
    if (own !== null) return own;
    for (const peer of deps.peersOf(key)) {
      const work = await withLimit(deps.keepsWork(peer));
      if (work !== null) return `its helper tab ${peer}: ${work}`;
    }
    return null;
  }

  /** True when the tab is idle and no sent prompt is waiting to run. */
  function mayClose(key: string): boolean {
    if (deps.msSinceActivity(key) < idleMs) {
      loggedReason.delete(key);
      return false;
    }
    if (deps.unconfirmed(key)) {
      kept(key, PROMPT_WAITING);
      return false;
    }
    return true;
  }

  async function check(key: string): Promise<void> {
    if (!mayClose(key)) return;
    const refusal = deps.refusal(key);
    // recent output passes within seconds, so it is not worth a line
    if (refusal === OUTPUT_REFUSAL) return;
    if (refusal !== null) return kept(key, refusal);
    const busyPeer = peerInUse(key);
    if (busyPeer !== null) return kept(key, busyPeer);
    const work = await heldWork(key);
    if (slept()) return;
    if (work !== null) return kept(key, work);
    // git takes time, and the tab or a helper may have been used meanwhile
    if (!mayClose(key)) return;
    const usedPeer = peerInUse(key);
    if (usedPeer !== null) return kept(key, usedPeer);
    if (!(await deps.closeIfIdle(key))) return;
    loggedReason.delete(key);
    deps.log(`${key} closed`);
  }

  return async () => {
    const woke = slept();
    // recorded even when a check is still running, so a slow one never reads
    // as sleep
    lastRunAt = now();
    if (woke) return deps.resumed();
    if (running) return;
    running = true;
    try {
      const keys = deps.keys();
      for (const key of loggedReason.keys())
        if (!keys.includes(key)) loggedReason.delete(key);
      for (const key of keys) {
        // the next run restarts the clocks
        if (slept()) return;
        try {
          await check(key);
        } catch (err) {
          if (slept()) return;
          kept(
            key,
            `check failed: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    } finally {
      running = false;
    }
  };
}
