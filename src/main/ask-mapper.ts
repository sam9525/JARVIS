import { resolveSessionKey, type RawHookEvent } from "./event-mapper";
import type { Workspace } from "../shared/types";
import { resolveWorkspace } from "./workspaces";
import { trustedRootOf } from "./trust-answers";
import type { DocKind } from "../shared/doc-kind";

export { docKindOf, type DocKind } from "../shared/doc-kind";

export interface AskOption {
  label: string;
  description: string;
  // text questions only: the words typed into the terminal when picked
  reply?: string;
  // app-raised confirms only: the exact keys typed when picked, with no Enter
  keys?: string;
}

export interface AskQuestion {
  question: string;
  header: string;
  multiSelect: boolean;
  options: AskOption[];
  aside?: true;
}

export interface AskAnswer {
  header: string;
  label: string;
}

export interface AskPrompt {
  workspaceId: string;
  sessionKey: string;
  sessionId: string;
  questions: AskQuestion[];
  // set only on a clear: the offered option each question was answered with
  answers?: AskAnswer[];
  // set only on a clear: every question that got an answer, offered label or not
  answeredHeaders?: string[];
  // set only on a PostToolUse clear that answered Trust for an Antigravity root
  trustRoot?: string;
  ts: number;
  // main answered this question through the hook reply; the renderer holds its panel
  offered?: true;
  // "text" marks a question read from a plain reply, not an AskUserQuestion
  // call; "confirm" marks a TUI confirm that lists only its own options
  source?: "text" | "confirm";
  // what a question asked before an app restart was; its picker is gone, so
  // the answer is typed as a prompt
  restored?: "tool" | "text";
  // the question came from a session this app started
  fromApp?: true;
  // the renderer fills this from the session's writes; main never sets it
  docs?: Partial<Record<DocKind, string>>;
  // main sets these from disk, as preview node ids: the file a question names,
  // and else the newest in the session's folder
  namedDocs?: Partial<Record<"spec" | "plan", string>>;
  newestDocs?: Partial<Record<"spec" | "plan", string>>;
  // Haiku's short account of the output that led to the question
  summary?: string;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");

// A hook payload is not a contract. Anything that is not the shape we expect
// is dropped rather than throwing — the panel showing one fewer option beats
// the mapper taking the listener's third try block down.
function toOptions(v: unknown): AskOption[] {
  if (!Array.isArray(v)) return [];
  const out: AskOption[] = [];
  for (const raw of v) {
    if (raw === null || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const label = str(o.label);
    if (!label) continue;
    out.push({ label, description: str(o.description) });
  }
  return out;
}

export function toQuestions(v: unknown): AskQuestion[] {
  if (!Array.isArray(v)) return [];
  const out: AskQuestion[] = [];
  for (const raw of v) {
    if (raw === null || typeof raw !== "object") continue;
    const q = raw as Record<string, unknown>;
    const question = str(q.question);
    if (!question) continue;
    out.push({
      question,
      header: str(q.header),
      multiSelect: q.multiSelect === true,
      options: toOptions(q.options),
    });
  }
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function answersSource(raw: RawHookEvent): {
  questions: AskQuestion[];
  answers: Record<string, unknown> | null;
} {
  const response = isRecord(raw.tool_response) ? raw.tool_response : {};
  const input = isRecord(raw.tool_input) ? raw.tool_input : {};
  const questions = toQuestions(response.questions ?? input.questions);
  const answers = isRecord(response.answers)
    ? response.answers
    : isRecord(input.answers)
      ? input.answers
      : null;
  return { questions, answers };
}

const hasReply = (v: unknown): boolean =>
  (typeof v === "string" && v.trim().length > 0) ||
  (Array.isArray(v) && v.length > 0);

function toAnsweredHeaders(raw: RawHookEvent): string[] {
  const { questions, answers } = answersSource(raw);
  if (!answers) return [];
  const out: string[] = [];
  for (const q of questions) {
    if (hasReply(answers[q.question])) out.push(q.header);
  }
  return out;
}

// Claude Code reports the answers as { [question text]: chosen label } in
// tool_response and echoes them in tool_input. A reply that is not exactly one
// of the question's offered labels (free text, a multi-select join) is dropped,
// so a caller can trust every label it gets.
export function toAnswers(raw: RawHookEvent): AskAnswer[] {
  const { questions, answers } = answersSource(raw);
  if (!answers) return [];
  const out: AskAnswer[] = [];
  for (const q of questions) {
    const label = answers[q.question];
    if (typeof label === "string" && q.options.some((o) => o.label === label))
      out.push({ header: q.header, label });
  }
  return out;
}

/**
 * Third, independent mapper: same raw payload as mapHookEvent and
 * mapStatusEvent, a third question — "what is this workspace asking".
 *
 * Two return values: `undefined` means this event is not about questions and
 * nothing should change; a prompt with no questions means *this* workspace's
 * question is over. The clear carries a workspace id like every other prompt
 * does, because a fleet can hold several open questions at once and answering
 * one must not close the rest.
 */
export function mapAskEvent(
  raw: RawHookEvent,
  workspaces: Workspace[],
): AskPrompt | undefined {
  if (raw.tool_name !== "AskUserQuestion") return undefined;
  if (!raw.session_id || !raw.cwd) return undefined;
  const ws = resolveWorkspace(workspaces, raw.cwd);
  if (!ws) return undefined;
  if (raw.hook_event_name === "PostToolUse") {
    const trustRoot = trustedRootOf(raw);
    const answeredHeaders = toAnsweredHeaders(raw);
    return {
      workspaceId: ws.id,
      sessionKey: resolveSessionKey(raw, ws),
      sessionId: raw.session_id,
      questions: [],
      answers: toAnswers(raw),
      ...(answeredHeaders.length > 0 ? { answeredHeaders } : {}),
      ...(trustRoot !== null ? { trustRoot } : {}),
      ts: Date.now(),
    };
  }
  if (raw.hook_event_name !== "PreToolUse") return undefined;
  const questions = toQuestions((raw.tool_input ?? {}).questions);
  // an empty panel is worse than no panel
  if (questions.length === 0) return undefined;
  const sessionKey = resolveSessionKey(raw, ws);
  return {
    workspaceId: ws.id,
    sessionKey,
    sessionId: raw.session_id,
    questions,
    ...(raw.jarvis_session === sessionKey ? { fromApp: true as const } : {}),
    ts: Date.now(),
  };
}
