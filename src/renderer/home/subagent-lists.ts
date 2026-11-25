import type { RunningSubagent } from "../../main/subagent-watch";

export function combineSubagents(
  bySession: Record<string, RunningSubagent[]>,
  workspaceOf: (sessionKey: string) => string | undefined,
): Record<string, RunningSubagent[]> {
  const byWorkspace: Record<string, RunningSubagent[]> = {};
  for (const [key, list] of Object.entries(bySession)) {
    if (list.length === 0) continue;
    const workspaceId = workspaceOf(key);
    if (workspaceId === undefined) continue;
    (byWorkspace[workspaceId] ??= []).push(...list);
  }
  return byWorkspace;
}
