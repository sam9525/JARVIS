import type { AskPrompt } from "./ask-mapper";
import type { OpenAsks } from "./open-asks";

/**
 * Ends a session's restored question when no prompt hook reports its end. The
 * renderer closes a panel on that hook, so here it is sent a text clear;
 * otherwise the panel stays with nothing behind it to answer. Does nothing for
 * a session without a restored question.
 */
export function createEndRestoredAsk(deps: {
  openAsks: Pick<OpenAsks, "get" | "isRestored" | "ended">;
  /** clears the session's "question" status */
  skipQuestion(key: string): void;
  /** sends to the renderer's "ask" channel */
  send(p: AskPrompt): void;
}): (key: string) => void {
  return (key) => {
    const kept = deps.openAsks.get(key);
    if (!kept || !deps.openAsks.isRestored(key)) return;
    deps.openAsks.ended(key);
    deps.skipQuestion(key);
    deps.send({ ...kept, source: "text", questions: [] });
  };
}
