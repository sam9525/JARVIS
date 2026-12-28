import { resolveSessionKey, type RawHookEvent } from "./event-mapper";
import { resolveWorkspace } from "./workspaces";
import { STAGE_BY_SKILL } from "./status-mapper";
import { toAnswers, toQuestions, type AskQuestion } from "./ask-mapper";
import {
  APPROVE,
  GATE_OPTIONS,
  MANUAL_CHECK_GATE,
  PLAN_GATE,
  SPEC_GATE,
} from "../shared/pipeline-gates";
import {
  PIPELINE_STEPS,
  type Pipeline,
  type PipelineStep,
  type Workspace,
} from "../shared/types";

export interface PipelineSignal {
  key: string;
  workspaceId: string;
  tagged: boolean;
  raw: RawHookEvent;
}

const MERGE_COMMAND =
  /\bgit\s+(?:-C\s+(?:"[^"]+"|\S+)\s+)?merge\s+--ff-only\s+[\w./-]+/;
const DETACH_COMMAND = /\bgit\s+switch\s+--detach\b/;
const PLANS_DIR = "docs/superpowers/plans/";

export function pipelineSignal(
  raw: RawHookEvent,
  workspaces: Workspace[],
): PipelineSignal | null {
  if (!raw.session_id || !raw.cwd) return null;
  const ws = resolveWorkspace(workspaces, raw.cwd);
  if (!ws) return null;
  const key = resolveSessionKey(raw, ws);
  return {
    key,
    workspaceId: ws.id,
    tagged:
      typeof raw.jarvis_session === "string" && raw.jarvis_session === key,
    raw,
  };
}

export function planKey(path: string): string | undefined {
  const normal = path.replaceAll("\\", "/").toLowerCase();
  const at = normal.indexOf(PLANS_DIR);
  return at < 0 ? undefined : normal.slice(at);
}

export function peerOpened(
  prev: Pipeline | undefined,
  now: number,
): Pipeline | undefined {
  if (prev?.step === "spec") return { ...prev, step: "spec-review", ts: now };
  if (prev?.step === "plan") return { ...prev, step: "plan-review", ts: now };
  return undefined;
}

type Stage = "Spec" | "Plan" | "Build";

export function gateQuestion(raw: RawHookEvent): AskQuestion | undefined {
  const input = raw.tool_input ?? {};
  for (const q of toQuestions(input.questions)) {
    const options = Object.hasOwn(GATE_OPTIONS, q.header)
      ? GATE_OPTIONS[q.header]
      : undefined;
    const labels = q.options.map((o) => o.label);
    if (
      options &&
      labels.length === options.length &&
      options.every((o, i) => o === labels[i])
    )
      return q;
  }
  return undefined;
}

function gateStep(raw: RawHookEvent): PipelineStep | undefined {
  const q = gateQuestion(raw);
  if (!q) return undefined;
  if (q.header === SPEC_GATE) return "spec-gate";
  if (q.header === PLAN_GATE) return "plan-gate";
  if (q.header === MANUAL_CHECK_GATE) return "manual-check";
  return undefined;
}

function approvedStage(raw: RawHookEvent): Stage | undefined {
  for (const a of toAnswers(raw)) {
    if (a.label !== APPROVE) continue;
    if (a.header === SPEC_GATE) return "Plan";
    if (a.header === PLAN_GATE) return "Build";
  }
  return undefined;
}

export function stageOfSkill(raw: RawHookEvent): Stage | undefined {
  const skill = raw.tool_input?.skill;
  if (typeof skill !== "string") return undefined;
  const name = skill.split(":").pop() ?? "";
  return Object.hasOwn(STAGE_BY_SKILL, name) ? STAGE_BY_SKILL[name] : undefined;
}

function earlier(a: PipelineStep, b: PipelineStep): PipelineStep {
  return PIPELINE_STEPS.indexOf(a) <= PIPELINE_STEPS.indexOf(b) ? a : b;
}

function enterStage(
  prev: Pipeline | undefined,
  stage: Stage,
  now: number,
  s: PipelineSignal,
): Pipeline {
  const identity = {
    sessionKey: s.key,
    workspaceId: s.workspaceId,
    sessionId: s.raw.session_id ?? "",
    ts: now,
  };
  if (stage === "Spec") return { ...identity, step: "spec", from: "spec" };
  if (stage === "Plan") {
    const rest = { ...prev };
    delete rest.build;
    delete rest.buildStartedAt;
    delete rest.plan;
    delete rest.planLocked;
    return {
      ...rest,
      ...identity,
      step: "plan",
      from: prev ? earlier(prev.from, "plan") : "plan",
    };
  }
  const wasBuild = prev?.step === "build";
  return {
    ...prev,
    ...identity,
    step: "build",
    from: prev ? earlier(prev.from, "build") : "build",
    buildStartedAt: wasBuild ? prev.buildStartedAt : now,
    planLocked: wasBuild ? prev.planLocked : true,
  };
}

function enterStep(
  prev: Pipeline | undefined,
  step: PipelineStep,
  now: number,
  s: PipelineSignal,
): Pipeline {
  return {
    ...prev,
    sessionKey: s.key,
    workspaceId: s.workspaceId,
    sessionId: s.raw.session_id ?? "",
    ts: now,
    step,
    from: prev ? earlier(prev.from, step) : step,
  };
}

/**
 * The pipeline after one hook event: the new row, `undefined` for no change,
 * or "clear" to drop the row.
 */
export function nextPipeline(
  prev: Pipeline | undefined,
  s: PipelineSignal,
  now: number,
): Pipeline | undefined | "clear" {
  const raw = s.raw;
  if (raw.hook_event_name === "SessionStart") {
    return raw.source !== "compact" && raw.session_id !== prev?.sessionId
      ? "clear"
      : undefined;
  }
  const stale = prev !== undefined && prev.sessionId !== raw.session_id;
  const p = stale ? undefined : prev;
  const input = raw.tool_input ?? {};

  let result: Pipeline | undefined;
  if (raw.hook_event_name === "PreToolUse") {
    if (raw.tool_name === "Skill") {
      const stage = stageOfSkill(raw);
      if (stage) result = enterStage(p, stage, now, s);
    } else if (raw.tool_name === "AskUserQuestion") {
      const step = gateStep(raw);
      if (step) result = enterStep(p, step, now, s);
    } else if (
      raw.tool_name === "Bash" &&
      p?.step === "manual-check" &&
      typeof input.command === "string" &&
      (MERGE_COMMAND.test(input.command) || DETACH_COMMAND.test(input.command))
    ) {
      result = enterStep(p, "merge", now, s);
    } else if (
      (raw.tool_name === "Write" || raw.tool_name === "Read") &&
      p &&
      !p.planLocked &&
      typeof input.file_path === "string"
    ) {
      const plan = planKey(input.file_path);
      if (plan) result = { ...p, plan, ts: now };
    }
  } else if (
    raw.hook_event_name === "PostToolUse" &&
    raw.tool_name === "AskUserQuestion"
  ) {
    const stage = approvedStage(raw);
    if (stage) result = enterStage(p, stage, now, s);
  }
  return result ?? (stale ? "clear" : undefined);
}
