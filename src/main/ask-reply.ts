import type { AskPrompt } from "./ask-mapper";
import { confirmSubmit } from "./submit-confirm";

export type AskReplyResult = "sent" | "draft" | "no-terminal" | "unsent";

interface Attempt {
  ts: number;
  result: Promise<AskReplyResult>;
}

export function createAskReply(deps: {
  /** the session's restored question; undefined when it has none */
  restoredAsk(key: string): AskPrompt | undefined;
  /** the composer holds a draft, or the resume menu may be open */
  isBlocked(key: string): boolean;
  /** resolves true on the session's next submit hook */
  expectSubmit(key: string): Promise<boolean>;
  type(key: string, text: string): boolean;
  canPressEnter(key: string): boolean;
  pressEnter(key: string): boolean;
}): (key: string, text: string) => Promise<AskReplyResult> {
  // keyed by session so duplicate calls for the same question share one
  // attempt instead of typing the answer twice
  const attempts = new Map<string, Attempt>();

  const send = async (key: string, text: string): Promise<AskReplyResult> => {
    if (deps.isBlocked(key)) return "draft";
    // arm the submit hook before writing so an immediate submit is not missed
    const submitted = deps.expectSubmit(key);
    if (!deps.type(key, text)) return "no-terminal";
    const confirmed = await confirmSubmit({
      submitted,
      canPress: () => deps.canPressEnter(key),
      pressEnter: () => deps.pressEnter(key),
    });
    return confirmed ? "sent" : "unsent";
  };

  return (key, text) => {
    const ask = deps.restoredAsk(key);
    if (!ask) return Promise.resolve("no-terminal");
    const existing = attempts.get(key);
    if (existing && existing.ts === ask.ts) return existing.result;

    const entry: Attempt = {
      ts: ask.ts,
      result: send(key, text).then((outcome) => {
        // nothing is typed on draft or no-terminal, so a later call may try again
        if (
          (outcome === "draft" || outcome === "no-terminal") &&
          attempts.get(key) === entry
        ) {
          attempts.delete(key);
        }
        return outcome;
      }),
    };
    attempts.set(key, entry);
    return entry.result;
  };
}
