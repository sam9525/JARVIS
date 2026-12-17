import type { AskPrompt } from "../../main/ask-mapper";

/** Drops the open question of a session, but only the one the caller saw: a
 *  newer question that replaced it meanwhile stays. Returns the same map when
 *  nothing changes, so React skips the render. */
export function clearAsk(
  asks: Map<string, AskPrompt>,
  key: string,
  ts: number,
): Map<string, AskPrompt> {
  if (asks.get(key)?.ts !== ts) return asks;
  const next = new Map(asks);
  next.delete(key);
  return next;
}
