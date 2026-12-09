import type { RawHookEvent } from "./event-mapper";
import { TRUST_HEADER, TRUST_YES } from "../shared/trust-header";

export const TRUST_ANSWER_TTL_MS = 600_000;

export interface TrustAnswers {
  note(sessionKey: string, root: string): void;
  take(sessionKey: string, root: string): boolean;
  peek(sessionKey: string, root: string): boolean;
}

const TRUST_QUESTION_RE = /^Trust (.+) for Antigravity\?$/;
const TRUST_HEADER_KEY = TRUST_HEADER.toLowerCase();

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function normalizeRoot(root: string): string {
  return root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

// Reads only tool_response.answers (never tool_input.answers) so a crafted or
// echoed input cannot grant trust without a recorded user reply.
export function trustedRootOf(raw: RawHookEvent): string | null {
  if (!isRecord(raw.tool_response)) return null;
  const answers = raw.tool_response.answers;
  if (!isRecord(answers)) return null;
  const input = isRecord(raw.tool_input) ? raw.tool_input : {};
  const rawQuestions = raw.tool_response.questions ?? input.questions;
  if (!Array.isArray(rawQuestions)) return null;
  for (const item of rawQuestions) {
    if (!isRecord(item)) continue;
    const header = typeof item.header === "string" ? item.header : "";
    if (header.trim().toLowerCase() !== TRUST_HEADER_KEY) continue;
    const question = typeof item.question === "string" ? item.question : "";
    const match = TRUST_QUESTION_RE.exec(question);
    if (!match) continue;
    if (
      Object.prototype.hasOwnProperty.call(answers, question) &&
      answers[question] === TRUST_YES
    ) {
      return match[1];
    }
  }
  return null;
}

// ponytail: /event is unauthenticated, so a session that runs Bash unasked can
// forge this answer; such a session can already write agy's settings itself.
// Recording only AskPanel clicks would close it, at the cost of terminal answers.
export function createTrustAnswers(now: () => number = Date.now): TrustAnswers {
  const records = new Map<string, { root: string; at: number }>();

  const peek = (sessionKey: string, root: string): boolean => {
    const rec = records.get(sessionKey);
    if (!rec) return false;
    if (now() - rec.at > TRUST_ANSWER_TTL_MS) return false;
    return rec.root === normalizeRoot(root);
  };

  return {
    note(sessionKey, root) {
      records.set(sessionKey, { root: normalizeRoot(root), at: now() });
    },
    peek,
    take(sessionKey, root) {
      const ok = peek(sessionKey, root);
      records.delete(sessionKey);
      return ok;
    },
  };
}
