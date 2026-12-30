import { docKindOf, toQuestions, type AskQuestion } from "./ask-mapper";
import type { RawHookEvent } from "./event-mapper";
import type { Workspace } from "../shared/types";
import {
  isRecommendedLabel,
  isReviewHeader,
  REVIEW_FIX_NONE,
} from "../shared/review-header";
import { TRUST_HEADER } from "../shared/trust-header";
import { USAGE_LIMIT_HEADER } from "../shared/usage-limit";
import {
  GATE_OPTIONS,
  isManualCheckHeader,
  MANUAL_CHECK_GATE,
} from "../shared/pipeline-gates";
import { resolveWorkspace } from "./workspaces";

export interface AutoAnswerOutput {
  hookSpecificOutput: {
    hookEventName: "PreToolUse";
    permissionDecision: "allow";
    updatedInput: Record<string, unknown>;
  };
}

// The hook gives up at 1500 ms and the picker then opens, so an event older
// than this has an open question and must map as one, not be answered.
const MAX_EVENT_AGE_MS = 1000;

function chooseLabel(q: AskQuestion): string | null {
  // the one multi-select question auto mode answers: pick every Recommended
  // finding, or fall back to Fix none when none are Recommended
  if (isReviewHeader(q.header)) {
    if (!q.multiSelect) return null;
    const picked = q.options
      .filter((o) => isRecommendedLabel(o.label))
      .map((o) => o.label);
    if (picked.length > 0) return picked.join(", ");
    return q.options.some((o) => o.label === REVIEW_FIX_NONE)
      ? REVIEW_FIX_NONE
      : null;
  }
  if (isManualCheckHeader(q.header)) {
    if (q.multiSelect) return null;
    const prefix = GATE_OPTIONS[MANUAL_CHECK_GATE][1].toLowerCase();
    const later = q.options.find((o) =>
      o.label.trim().toLowerCase().startsWith(prefix),
    );
    return later?.label ?? null;
  }
  // opening other agents' tabs, the start order, trust, a usage limit, and a failed merge or handoff are the user's call, recommended or not
  if (
    [
      "peers",
      "start order",
      "merge",
      "handoff",
      TRUST_HEADER.toLowerCase(),
      USAGE_LIMIT_HEADER.toLowerCase(),
    ].includes(q.header.trim().toLowerCase())
  )
    return null;
  if (q.multiSelect) return null;
  if (docKindOf(q.header) !== null) {
    const approve = q.options.find((o) =>
      o.label.trim().toLowerCase().startsWith("approve"),
    );
    return approve?.label ?? null;
  }
  const marked = q.options.filter((o) => isRecommendedLabel(o.label));
  return marked.length === 1 ? marked[0].label : null;
}

// The hook can only answer the prompt as a whole, so one question without a
// clear choice returns null and the picker opens for the user.
export function autoAnswerOutput(
  raw: RawHookEvent,
  workspaces: Workspace[],
  now: number = Date.now(),
): AutoAnswerOutput | null {
  if (
    !raw.jarvis_session ||
    typeof raw.jarvis_sent_at !== "number" ||
    now - raw.jarvis_sent_at > MAX_EVENT_AGE_MS ||
    raw.hook_event_name !== "PreToolUse" ||
    raw.tool_name !== "AskUserQuestion"
  )
    return null;
  // only a known delegate workspace is answered; the main agent's questions
  // and an unknown folder's stay with the user
  if (!raw.cwd) return null;
  const ws = resolveWorkspace(workspaces, raw.cwd);
  if (!ws || ws.isSelf) return null;
  const rawQuestions = raw.tool_input?.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length === 0) return null;
  const questions = toQuestions(rawQuestions);
  if (questions.length !== rawQuestions.length) return null;

  const answers: Record<string, string> = {};
  for (const q of questions) {
    const label = chooseLabel(q);
    if (label === null) return null;
    answers[q.question] = label;
  }
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      updatedInput: { ...raw.tool_input, answers },
    },
  };
}
