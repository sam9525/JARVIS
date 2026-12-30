import { MAIN_LABEL } from "../shared/session-key";
import type { SessionInfo } from "./sessions";

/** Labels of the tabs that count against the max tabs limit: sessions with a
 * terminal, never peers, never main (it only plans, asks and merges), and never
 * a side worktree whose branch is merged (the user only has to close it). */
export async function countedTabs(
  sessions: SessionInfo[],
  hasPty: (key: string) => boolean,
  merged: (s: SessionInfo) => Promise<boolean>,
): Promise<string[]> {
  const candidates = sessions.filter(
    (s) => hasPty(s.key) && !s.peerOf && s.label !== MAIN_LABEL,
  );
  const counted = await Promise.all(
    candidates.map(async (s) => !(s.worktree && (await merged(s)))),
  );
  return candidates.filter((_, i) => counted[i]).map((s) => s.label);
}
