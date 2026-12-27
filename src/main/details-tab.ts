import { MAIN_LABEL, sessionKey } from "../shared/session-key";
import type { SessionStatus } from "../shared/types";

/** The label a task details tab asks for; a taken one becomes `details-2`. */
export const DETAILS_LABEL = "details";

const NUMBERED = new RegExp(`^${DETAILS_LABEL}(-\\d+)?$`);

/** Whether a status row is a task details tab. A peer the main tab opens is
 * always labelled `main-…`, so the bare label under it is the app's own. */
export function isDetailsTab(
  row: Pick<SessionStatus, "label" | "peerOf">,
  workspaceId: string,
): boolean {
  return (
    row.peerOf === sessionKey(workspaceId, MAIN_LABEL) &&
    NUMBERED.test(row.label)
  );
}
