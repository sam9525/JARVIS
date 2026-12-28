import { MAIN_LABEL, shownName } from "../shared/session-key";
import { parseTextQuestion } from "../shared/text-question";
import { errorLabel } from "../shared/turn-end";
import type { SessionStatus, StatusEvent, Workspace } from "../shared/types";
import { isUsageLimit } from "../shared/usage-limit";

export interface TabAlert {
  title: string;
  body: string;
}

export interface TabAlertInput {
  event: StatusEvent;
  before: SessionStatus | undefined;
  after: SessionStatus | undefined;
  workspace: Workspace;
  siblings: SessionStatus[];
  questionOpen: boolean;
  taskDetails: boolean;
  /** a main agent turn that a finish nudge began */
  nudged: boolean;
}

type AlertState = "waiting" | "finished" | "failed";

const QUESTION_MAX = 200;

function alertState(row: SessionStatus | undefined): AlertState | null {
  if (!row) return null;
  if (row.kind === "asking" || row.kind === "blocked") return "waiting";
  if (row.kind === "idle") {
    if (row.ended === "question") return "waiting";
    if (row.ended === "finished") return "finished";
    if (row.ended === "failed") return "failed";
  }
  return null;
}

function formatQuestion(raw: string | undefined): string {
  const text = raw?.replace(/\s+/g, " ").trim() ?? "";
  if (!text) return "Asking a question";
  const points = [...text];
  if (points.length <= QUESTION_MAX) return text;
  return `${points.slice(0, QUESTION_MAX - 1).join("")}…`;
}

function alertTitle(
  workspace: Workspace,
  after: SessionStatus,
  siblings: SessionStatus[],
): string {
  if (after.label === MAIN_LABEL) return workspace.name;
  const named = siblings.filter((s) => s.live && s.label !== MAIN_LABEL);
  return `${workspace.name} · ${shownName(after, named)}`;
}

function alertBody(after: SessionStatus, event: StatusEvent): string {
  if (after.kind === "blocked") return "Needs your permission";
  if (after.kind === "asking") return formatQuestion(event.question);
  if (after.ended === "question") {
    const parsed = event.message ? parseTextQuestion(event.message) : null;
    return formatQuestion(parsed?.question);
  }
  if (after.ended === "failed") return errorLabel(after.error);
  return "Finished";
}

export function tabAlert(input: TabAlertInput): TabAlert | null {
  const {
    event,
    before,
    after,
    workspace,
    siblings,
    questionOpen,
    taskDetails,
    nudged,
  } = input;
  if (!event.fromApp || event.offered || taskDetails) return null;
  if (!after?.live) return null;
  const next = alertState(after);
  if (!next || next === alertState(before)) return null;
  // A background subagent can flip before to working while a question is still
  // open; a permission prompt on that question is noise, while a new asking
  // event is a fresh question.
  if (questionOpen && after.kind === "blocked") return null;
  // Peers report turn endings to their parent tab rather than the user. A usage
  // limit still alerts, because only the user can wait it out or add credit.
  if (
    after.peerOf &&
    after.kind !== "asking" &&
    after.kind !== "blocked" &&
    !(next === "failed" && isUsageLimit(after.error))
  )
    return null;
  // The project tab whose finish sent the nudge has already alerted.
  if (workspace.isSelf && nudged && next === "finished") return null;
  return {
    title: alertTitle(workspace, after, siblings),
    body: alertBody(after, event),
  };
}
