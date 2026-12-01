import { projectKey } from "../shared/types";
import type { Todo, Workspace } from "../shared/types";
import type { ClosedSession } from "./closed-sessions";

export const STALE_DAYS = 3;

const DAY_MS = 86_400_000;

/** The `raw` lines of tasks marked working whose project has had no session,
 * live or closed, for STALE_DAYS. A project matching no workspace counts. */
export function staleWorking(
  todos: Todo[],
  workspaces: Workspace[],
  liveCount: (workspaceId: string) => number,
  closed: ClosedSession[],
  now: number,
): string[] {
  const cutoff = now - STALE_DAYS * DAY_MS;
  return todos
    .filter((t) => {
      if (!t.working || !t.project) return false;
      if (t.checks.some((c) => !c.done)) return false;
      const key = t.project.toLowerCase();
      const ws = workspaces.find(
        (w) => projectKey(w.name).toLowerCase() === key,
      );
      if (!ws) return true;
      if (liveCount(ws.id) > 0) return false;
      return !closed.some(
        (c) => c.workspaceId === ws.id && c.closedAt > cutoff,
      );
    })
    .map((t) => t.raw);
}
