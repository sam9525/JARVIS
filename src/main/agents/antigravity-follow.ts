import type { StatusEvent } from "../../shared/types";
import type { ScreenEntry } from "../../shared/screen-types";
import { parseAntigravityLine } from "./antigravity-feed";
import { insideBrain } from "./antigravity-transcript";

interface FollowTarget {
  follow(
    key: string,
    path: string,
    parse: (line: string) => ScreenEntry[],
  ): unknown;
  poke(key: string): unknown;
}

/** The Antigravity twin of `feedStatusEvent`: follows the hook's transcript
 * with the Antigravity parser, and only inside `~/.gemini/antigravity-cli/brain`,
 * since the path arrives in a body anyone on localhost can POST. */
export function followAntigravity(
  feed: FollowTarget,
  home: string,
  s: Pick<StatusEvent, "sessionKey" | "transcriptPath" | "fromApp">,
  isLive: boolean,
): void {
  if (!isLive || !s.fromApp) return;
  if (s.transcriptPath && insideBrain(home, s.transcriptPath))
    void feed.follow(s.sessionKey, s.transcriptPath, parseAntigravityLine);
  else void feed.poke(s.sessionKey);
}
