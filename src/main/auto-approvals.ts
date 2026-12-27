import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { docKindOf, type DocKind } from "../shared/doc-kind";
import { isReviewHeader } from "../shared/review-header";
import { toQuestions } from "./ask-mapper";
import type { RawHookEvent } from "./event-mapper";
import { isManualCheckHeader } from "./pipeline-gates";

/** A gate kind auto mode answers: a doc gate, the review findings question, or the manual check gate. */
export type ApprovedGate = DocKind | "review" | "checks";

/** A doc gate that auto mode answered, kept so the user can see afterwards
 * what went through without them. */
export interface AutoApproval {
  workspace: string;
  session: string;
  topic: string;
  gate: ApprovedGate;
  at: number;
}

export const MAX_AUTO_APPROVALS = 200;

/** The doc gates among the questions of an AskUserQuestion call, in order. */
export function approvedGates(raw: RawHookEvent): ApprovedGate[] {
  const gates: ApprovedGate[] = [];
  for (const q of toQuestions((raw.tool_input ?? {}).questions)) {
    const kind = isReviewHeader(q.header)
      ? "review"
      : isManualCheckHeader(q.header)
        ? "checks"
        : docKindOf(q.header);
    if (kind) gates.push(kind);
  }
  return gates;
}

/** A file of its own: the renderer writes the whole settings object back. */
export const autoApprovalsPath = (userData: string): string =>
  path.join(userData, "jarvis-auto-approvals.json");

/** Newest last, capped at MAX_AUTO_APPROVALS. A missing or corrupt file starts
 * empty; a write error is logged, never thrown. */
export function appendAutoApprovals(
  userData: string,
  entries: AutoApproval[],
): void {
  const file = autoApprovalsPath(userData);
  let existing: AutoApproval[] = [];
  try {
    const raw: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (Array.isArray(raw)) existing = raw as AutoApproval[];
  } catch {
    existing = [];
  }
  const next = [...existing, ...entries].slice(-MAX_AUTO_APPROVALS);
  try {
    writeFileSync(file, JSON.stringify(next, null, 2) + "\n", "utf8");
  } catch (err) {
    console.error("auto-approval save failed:", err);
  }
}
