import { resolveSessionKey, type RawHookEvent } from "./event-mapper";
import type { PipelineStage, StatusEvent, Workspace } from "../shared/types";
import { resolveWorkspace } from "./workspaces";
import { callSignature } from "../shared/call-signature";
import { errorLabel } from "../shared/turn-end";
import { parseTextQuestion } from "../shared/text-question";
import { toQuestions } from "./ask-mapper";

// The question's own short chip label — what AskUserQuestion provides for
// exactly this purpose. No questions, or no header, and the bare tool name is
// more honest than a guessed subject.
function askHeader(input: Record<string, unknown>): string {
  const qs = input.questions;
  if (!Array.isArray(qs) || qs.length === 0) return "AskUserQuestion";
  const h = (qs[0] as Record<string, unknown> | undefined)?.header;
  return typeof h === "string" && h ? h : "AskUserQuestion";
}

export const STAGE_BY_SKILL: Record<string, PipelineStage> = {
  brainstorming: "Spec",
  "writing-plans": "Plan",
  "subagent-driven-development": "Build",
  "executing-plans": "Build",
};

function questionOf(input: Record<string, unknown>): { question?: string } {
  const question = toQuestions(input.questions)
    .map((q) => q.question)
    .join("\n\n");
  return question ? { question } : {};
}

function stepOf(input: Record<string, unknown>): { step?: string } {
  const d = input.description;
  return typeof d === "string" && d ? { step: d } : {};
}

function stageOf(
  tool: unknown,
  input: Record<string, unknown>,
): { stage?: PipelineStage } {
  if (tool !== "Skill" || typeof input.skill !== "string") return {};
  const stage = STAGE_BY_SKILL[input.skill.split(":").pop() ?? ""];
  return stage ? { stage } : {};
}

function teammateDescriptions(tasks: unknown[]): string[] | null {
  const out: string[] = [];
  for (const t of tasks) {
    if (typeof t !== "object" || t === null) return null;
    const rec = t as { type?: unknown; description?: unknown };
    if (rec.type !== "teammate" || typeof rec.description !== "string")
      return null;
    out.push(rec.description);
  }
  return out;
}

// Second, independent mapper: same raw payload as mapHookEvent, different
// question. This one asks "what is this workspace doing", not "which nodes
// light up". Neither knows about the other.
export function mapStatusEvent(
  raw: RawHookEvent,
  workspaces: Workspace[],
  idle: (transcriptPath: string, descriptions: string[]) => boolean = () =>
    false,
): StatusEvent | null {
  if (!raw.session_id || !raw.cwd) return null;
  const ws = resolveWorkspace(workspaces, raw.cwd);
  if (!ws) return null;
  const sessionKey = resolveSessionKey(raw, ws);
  const common = {
    workspaceId: ws.id,
    sessionKey,
    fromApp: raw.jarvis_session === sessionKey,
    sessionId: raw.session_id,
    ts: Date.now(),
    ...(typeof raw.transcript_path === "string"
      ? { transcriptPath: raw.transcript_path }
      : {}),
  };

  switch (raw.hook_event_name) {
    case "Notification": {
      const t = raw.notification_type;
      if (t === "permission_prompt")
        return { ...common, kind: "blocked", call: "" };
      if (t === "idle_prompt") return { ...common, kind: "idle", call: "" };
      return null; // auth, elicitation, agent-view events are not our business
    }
    case "Stop": {
      const message =
        typeof raw.last_assistant_message === "string"
          ? raw.last_assistant_message
          : undefined;
      // The turn waits on background work, so it is not over, but what it says
      // still reaches the user. A monitor (an Artifact's comment subscription
      // among them) can run for the rest of the session without starting a
      // turn, so it is not waited on. An idle teammate is listed as running
      // too, so its own transcript decides whether the turn waits on it.
      const tasks = Array.isArray(raw.background_tasks)
        ? raw.background_tasks.filter(
            (t) => (t as { type?: unknown } | null)?.type !== "monitor",
          )
        : [];
      const transcript =
        typeof raw.transcript_path === "string" ? raw.transcript_path : null;
      const descriptions =
        tasks.length > 0 && transcript !== null
          ? teammateDescriptions(tasks)
          : null;
      const isQuestion = Boolean(parseTextQuestion(message ?? ""));
      if (
        tasks.length > 0 &&
        !isQuestion &&
        !(
          transcript !== null &&
          descriptions !== null &&
          idle(transcript, descriptions)
        )
      )
        return {
          ...common,
          kind: "working",
          call: "",
          step: "",
          awaitingBackground: true,
          ...(message?.trim() ? { message } : {}),
        };
      return {
        ...common,
        kind: "idle",
        call: "",
        step: "",
        ended: isQuestion ? "question" : "finished",
        awaitingBackground: false,
        message,
      };
    }
    case "StopFailure": {
      const error = typeof raw.error === "string" ? raw.error : "";
      // publishFinish drops empty text, so an error without a message
      // still needs the label to wake the agent
      const message =
        typeof raw.last_assistant_message === "string" &&
        raw.last_assistant_message
          ? raw.last_assistant_message
          : errorLabel(error);
      return {
        ...common,
        kind: "idle",
        call: "",
        step: "",
        ended: "failed",
        awaitingBackground: false,
        error,
        message,
      };
    }
    case "UserPromptSubmit":
      return {
        ...common,
        kind: "working",
        call: "",
        step: "",
        prompt: typeof raw.prompt === "string" ? raw.prompt : undefined,
        awaitingBackground: false,
      };
    case "PreToolUse":
      // asking is ordered before the generic branch: it is the one tool call
      // whose meaning is "stopped", not "working"
      if (raw.tool_name === "AskUserQuestion")
        return {
          ...common,
          kind: "asking",
          call: askHeader(raw.tool_input ?? {}),
          ...questionOf(raw.tool_input ?? {}),
          ...stepOf(raw.tool_input ?? {}),
        };
      return {
        ...common,
        kind: "working",
        call: callSignature(String(raw.tool_name ?? ""), raw.tool_input ?? {}),
        ...stepOf(raw.tool_input ?? {}),
        ...stageOf(raw.tool_name, raw.tool_input ?? {}),
      };
    case "PostToolUse":
      // the question's end is the only tool end that changes what is happening
      return raw.tool_name === "AskUserQuestion"
        ? { ...common, kind: "working", call: "" }
        : null;
    default:
      return null;
  }
}
