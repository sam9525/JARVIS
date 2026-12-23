import type { WorkspaceStatus } from "../shared/types";

// a closed row with no message is saved too, or it comes back after a restart;
// an open question dies with its session, so it is not saved
export function inboxRowsToSave(rows: WorkspaceStatus[]): WorkspaceStatus[] {
  return rows
    .filter((r) => r.kind !== "none" && (r.message || r.dismissed))
    .map((r) => {
      const saved = { ...r };
      delete saved.question;
      return saved;
    });
}
