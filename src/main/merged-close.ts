import { withLimit } from "./idle-close";
import { OUTPUT_REFUSAL } from "./orchestrate";
import type { SessionInfo } from "./sessions";
import { MAIN_LABEL } from "../shared/session-key";

export interface MergedCloseDeps {
  /** The project's folder; null for an unknown workspace and the main agent. */
  rootOf(workspaceId: string): string | null;
  sessionsOf(workspaceId: string): SessionInfo[];
  hasPty(key: string): boolean;
  mergedWorktree(
    root: string,
    cwd: string,
  ): Promise<{ keeps: string | null } | null>;
  refusal(key: string, turnEnded: boolean): string | null;
  closeIfIdle(key: string, turnEnded: boolean): Promise<boolean>;
  log(line: string): void;
}

/** Any session's turn ending can be the merge that finishes a sibling's
 * work, so every idle worktree tab of the workspace is checked. The tab
 * whose Stop this is has ended its turn, so its repaint does not hold it. */
export function createMergedClose(
  deps: MergedCloseDeps,
): (workspaceId: string, stoppedKey: string) => Promise<void> {
  const logged = new Map<string, { workspaceId: string; reason: string }>();
  let chain: Promise<void> = Promise.resolve();

  function isLive(workspaceId: string, key: string): boolean {
    return (
      deps.hasPty(key) &&
      deps.sessionsOf(workspaceId).some((s) => s.key === key)
    );
  }

  function logOnce(workspaceId: string, key: string, line: string): void {
    if (logged.get(key)?.reason === line) return;
    logged.set(key, { workspaceId, reason: line });
    deps.log(line);
  }

  function kept(workspaceId: string, key: string, reason: string): void {
    logOnce(workspaceId, key, `${key} merged, kept: ${reason}`);
  }

  async function check(
    root: string,
    workspaceId: string,
    info: SessionInfo,
    turnEnded: boolean,
  ): Promise<void> {
    const merged = await withLimit(deps.mergedWorktree(root, info.cwd));
    if (!isLive(workspaceId, info.key)) return;
    if (merged === null) return;
    if (merged.keeps !== null) return kept(workspaceId, info.key, merged.keeps);
    const refusal = deps.refusal(info.key, turnEnded);
    // recent output passes within seconds, so it is not worth a line
    if (refusal === OUTPUT_REFUSAL) return;
    if (refusal !== null) return kept(workspaceId, info.key, refusal);
    // a close removes the worktree with git, and a hung one would stop the chain
    if (await withLimit(deps.closeIfIdle(info.key, turnEnded))) {
      logged.delete(info.key);
      deps.log(`${info.key} merged, closed`);
      return;
    }
    if (!isLive(workspaceId, info.key)) return;
    kept(workspaceId, info.key, "close failed");
  }

  async function run(workspaceId: string, stoppedKey: string): Promise<void> {
    const root = deps.rootOf(workspaceId);
    if (root === null) return;
    const sessions = deps.sessionsOf(workspaceId);
    const openKeys = new Set(sessions.map((s) => s.key));
    for (const [key, entry] of logged) {
      if (entry.workspaceId === workspaceId && !openKeys.has(key)) {
        logged.delete(key);
      }
    }
    for (const info of sessions) {
      if (
        !info.worktree ||
        info.label === MAIN_LABEL ||
        !isLive(workspaceId, info.key)
      )
        continue;
      try {
        await check(root, workspaceId, info, info.key === stoppedKey);
      } catch (err) {
        if (!isLive(workspaceId, info.key)) continue;
        const message = err instanceof Error ? err.message : String(err);
        logOnce(
          workspaceId,
          info.key,
          `${info.key} merged check failed: ${message}`,
        );
      }
    }
  }

  return (workspaceId: string, stoppedKey: string): Promise<void> => {
    const next = chain.then(() => run(workspaceId, stoppedKey));
    chain = next.catch(() => undefined);
    return next;
  };
}
