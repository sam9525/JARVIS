import type { StatusEvent, TurnEnd } from "../shared/types";

/** Where a turn's message goes. A peer's turn that waits on background work is
 * dropped, because peer_wait returns the first finish it gets. */
export function routeTurnEnd(
  s: Pick<StatusEvent, "message" | "ended" | "awaitingBackground">,
  isPeer: boolean,
): { finish: TurnEnd | "background" | null; closesMergedTabs: boolean } {
  if (s.message === undefined || (s.awaitingBackground && isPeer))
    return { finish: null, closesMergedTabs: false };
  if (s.awaitingBackground)
    return { finish: "background", closesMergedTabs: false };
  const finish = s.ended ?? "finished";
  return { finish, closesMergedTabs: finish !== "failed" };
}
