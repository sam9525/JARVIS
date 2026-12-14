import type { AskPrompt } from "./ask-mapper";

export interface AskHold {
  /** sends at once; drops the session's hold first (a text clear drops only a text hold) */
  pass(p: AskPrompt): void;
  /** holds p until `finished` settles, then sends what it resolved to (p itself on reject),
   *  if p is still the session's open hold */
  hold(p: AskPrompt, finished: Promise<AskPrompt>): void;
  /** drops the session's hold without sending */
  drop(sessionKey: string): void;
}

const isTextClear = (p: AskPrompt): boolean =>
  p.source === "text" && p.questions.length === 0;

/** Holds each session's pending AskPrompt until its summary settles, dropping
 * stale holds when superseded, cleared, or explicitly dropped. */
export function createAskHold(send: (p: AskPrompt) => void): AskHold {
  const open = new Map<string, AskPrompt>();

  return {
    pass(p) {
      if (isTextClear(p)) {
        if (open.get(p.sessionKey)?.source === "text")
          open.delete(p.sessionKey);
      } else {
        open.delete(p.sessionKey);
      }
      send(p);
    },

    hold(p, finished) {
      const { sessionKey, ts } = p;
      open.set(sessionKey, p);
      const deliver = (out: AskPrompt): void => {
        const current = open.get(sessionKey);
        if (current !== p || current.ts !== ts) return;
        open.delete(sessionKey);
        send(out);
      };
      void finished.then(deliver, () => deliver(p));
    },

    drop(sessionKey) {
      open.delete(sessionKey);
    },
  };
}
