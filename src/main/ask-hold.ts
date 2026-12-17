import type { AskPrompt } from "./ask-mapper";
import type { StatusEvent } from "../shared/types";

export interface AskHold {
  /** sends at once; drops the session's hold first (a text clear drops only a text hold) */
  pass(p: AskPrompt): void;
  /** holds p until `finished` settles, then sends what it resolved to (p itself on reject),
   *  if p is still the session's open hold */
  hold(p: AskPrompt, finished: Promise<AskPrompt>): void;
  /** drops the session's hold and pending publish without sending */
  drop(sessionKey: string): void;
  /** publishes the session's pending question if its timestamp matches `ts` */
  shown(sessionKey: string, ts: number): void;
}

/** A held question is moot once the user submits a prompt or the turn fails.
 *  A tool call alone does not end it: a background subagent of the same
 *  session reports `working` while the question is still open. */
export const dropsHeldAsk = (s: StatusEvent): boolean =>
  s.prompt !== undefined || s.ended === "failed";

const isTextClear = (p: AskPrompt): boolean =>
  p.source === "text" && p.questions.length === 0;

// a fresh tool question from an app session; text questions reach the
// main agent through their Stop, the others are not the agent's question
const isPublishable = (p: AskPrompt): boolean =>
  p.questions.length > 0 &&
  p.fromApp === true &&
  !p.offered &&
  !p.source &&
  !p.trustRoot;

/** Holds each session's pending AskPrompt until its summary settles, dropping
 * stale holds when superseded, cleared, or explicitly dropped, and waits for
 * the renderer to show a publishable question before announcing it. */
export function createAskHold(
  send: (p: AskPrompt) => void,
  publish: (p: AskPrompt) => void = () => undefined,
  isImmediate: (sessionKey: string) => boolean = () => false,
): AskHold {
  const open = new Map<string, AskPrompt>();
  const pending = new Map<string, AskPrompt>();

  const sent = (p: AskPrompt): void => {
    send(p);
    if (!isPublishable(p)) return;
    if (isImmediate(p.sessionKey)) publish(p);
    else pending.set(p.sessionKey, p);
  };

  return {
    pass(p) {
      if (isTextClear(p)) {
        if (open.get(p.sessionKey)?.source === "text")
          open.delete(p.sessionKey);
      } else {
        open.delete(p.sessionKey);
        pending.delete(p.sessionKey);
      }
      sent(p);
    },

    hold(p, finished) {
      const { sessionKey } = p;
      pending.delete(sessionKey);
      open.set(sessionKey, p);
      const deliver = (out: AskPrompt): void => {
        const current = open.get(sessionKey);
        if (current !== p) return;
        open.delete(sessionKey);
        pending.delete(sessionKey);
        sent(out);
      };
      void finished.then(deliver, () => deliver(p));
    },

    drop(sessionKey) {
      pending.delete(sessionKey);
      open.delete(sessionKey);
    },

    shown(sessionKey, ts) {
      const p = pending.get(sessionKey);
      if (!p || p.ts !== ts) return;
      pending.delete(sessionKey);
      publish(p);
    },
  };
}
