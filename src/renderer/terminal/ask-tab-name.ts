import { parseSessionKey } from "../../shared/session-key";
import type { Workspace, WorkspaceStatus } from "../../shared/types";
import { projectTabs } from "./session-tabs";

/** The tab label for the session that asked, as the tab strip shows it. */
export function askTabName(
  ws: Workspace,
  statuses: WorkspaceStatus[],
  sessionKey: string,
): string {
  const tab = projectTabs(ws, statuses).find((t) => t.key === sessionKey);
  return tab?.label ?? parseSessionKey(sessionKey, [ws.id]).label;
}
