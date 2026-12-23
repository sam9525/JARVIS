import { OUTPUT_REFUSAL } from "./orchestrate";
import type { SessionInfo } from "./sessions";
import type { Workspace } from "../shared/types";

// ponytail: env override exists only to test the close live without waiting
export const IDLE_CLOSE_MS =
  Number(process.env.JARVIS_IDLE_CLOSE_MS) || 60 * 60 * 1000;

/** A longer gap between two checks means the PC slept. Sleep is not idle time,
 * and a turn cut by sleep reads as idle. */
export const WAKE_GAP_MS = 5 * 60 * 1000;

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

export interface IdleCloseDeps {
  /** Live project sessions; never the main agent. */
  keys(): string[];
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

  function kept(key: string, reason: string): void {
    if (loggedReason.get(key) === reason) return;
    loggedReason.set(key, reason);
    deps.log(`${key} kept: ${reason}`);
  }

  /** True when the tab is idle and no sent prompt is waiting to run. */
  function mayClose(key: string): boolean {
    if (deps.msSinceActivity(key) < idleMs) {
      loggedReason.delete(key);
      return false;
    }
    if (deps.unconfirmed(key)) {
      kept(key, "a sent prompt has not run yet");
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
    const work = await deps.keepsWork(key);
    if (work !== null) return kept(key, work);
    // git takes time, and the tab may have been used meanwhile
    if (!mayClose(key)) return;
    if (!(await deps.closeIfIdle(key))) return;
    loggedReason.delete(key);
    deps.log(`${key} closed`);
  }

  return async () => {
    const slept = now() - lastRunAt > WAKE_GAP_MS;
    // recorded even when a check is still running, so a slow one never reads
    // as sleep
    lastRunAt = now();
    if (slept) return deps.resumed();
    if (running) return;
    running = true;
    try {
      const keys = deps.keys();
      for (const key of loggedReason.keys())
        if (!keys.includes(key)) loggedReason.delete(key);
      for (const key of keys) {
        try {
          await check(key);
        } catch (err) {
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
