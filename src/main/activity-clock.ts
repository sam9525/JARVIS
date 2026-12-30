import { PASTE_START } from "./pending-input";
import type { StatusEvent } from "../shared/types";

// Tracks the last real activity per live session key. Terminal output is not
// activity because a repaint after a resize or a focus change is output too.
export function createActivityClock(
  hasPty: (key: string) => boolean,
  now: () => number = Date.now,
): {
  touch(key: string): void;
  statusEvent(e: Pick<StatusEvent, "sessionKey" | "kind" | "ended">): void;
  typed(key: string, data: string): void;
  /** The PC slept: every known key restarts at now. */
  resumed(): void;
  forget(key: string): void;
  /** 0 for a key it does not know, so an untracked tab never reads as idle. */
  msSince(key: string): number;
} {
  const last = new Map<string, number>();

  function touch(key: string): void {
    // Late events from a closed tab must not recreate its entry.
    if (!hasPty(key)) return;
    last.set(key, now());
  }

  return {
    touch,
    statusEvent(e) {
      // An idle notice without a turn end is the idle_prompt timer, not work.
      if (e.kind === "idle" && !e.ended) return;
      touch(e.sessionKey);
    },
    typed(key, data) {
      if (data === "") return;
      // Bare Escape is a keypress; longer escape sequences (other than a
      // bracketed paste) are focus reports, arrows or mouse input.
      if (
        !data.startsWith(PASTE_START) &&
        data.startsWith("\x1b") &&
        data.length > 1
      ) {
        return;
      }
      touch(key);
    },
    resumed() {
      const t = now();
      for (const key of last.keys()) last.set(key, t);
    },
    forget(key) {
      last.delete(key);
    },
    msSince(key) {
      const at = last.get(key);
      return at === undefined ? 0 : Math.max(0, now() - at);
    },
  };
}
