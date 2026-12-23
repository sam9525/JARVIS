import type { WorkspaceStatus } from "../shared/types";

// a closed row with no message is saved too, or it comes back after a restart
export function inboxRowsToSave(rows: WorkspaceStatus[]): WorkspaceStatus[] {
  return rows.filter((r) => r.kind !== "none" && (r.message || r.dismissed));
}
