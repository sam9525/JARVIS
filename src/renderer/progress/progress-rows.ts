import { PIPELINE_STEPS } from "../../shared/types";
import type {
  BuildTask,
  Pipeline,
  PipelineStep,
  SessionStatus,
  StatusKind,
  Workspace,
  WorkspaceStatus,
} from "../../shared/types";
import { projectTabs } from "../terminal/session-tabs";
import type { SessionTab } from "../terminal/session-tabs";

export type StepState = "done" | "current" | "unknown" | "later";

export type ProgressTab = SessionTab & { call?: string };

export interface ProgressRow {
  key: string;
  label: string;
  kind: StatusKind;
  call?: string;
  steps: { step: PipelineStep; state: StepState }[] | null;
  build?: { done: number; total: number };
  task?: BuildTask;
}

const GATES: readonly PipelineStep[] = [
  "spec-gate",
  "plan-gate",
  "manual-check",
];

const ACTIVE_CALL_KINDS: ReadonlySet<StatusKind> = new Set([
  "working",
  "asking",
  "blocked",
]);

function liveCall(session: SessionStatus | undefined): string | undefined {
  if (!session || !session.call || !ACTIVE_CALL_KINDS.has(session.kind)) {
    return undefined;
  }
  return session.call;
}

export const isGate = (step: PipelineStep): boolean => GATES.includes(step);

/** One row per tab, in tab order; a tab with no pipeline has `steps: null`. */
export function progressRows(
  tabs: ProgressTab[],
  pipelines: Pipeline[],
): ProgressRow[] {
  const byKey = new Map(pipelines.map((p) => [p.sessionKey, p]));
  const buildAt = PIPELINE_STEPS.indexOf("build");
  return tabs.map((tab) => {
    const base = {
      key: tab.key,
      label: tab.label,
      kind: tab.kind,
      ...(tab.call ? { call: tab.call } : {}),
    };
    const pipeline = byKey.get(tab.key);
    if (!pipeline) return { ...base, steps: null };
    const current = PIPELINE_STEPS.indexOf(pipeline.step);
    const from = PIPELINE_STEPS.indexOf(pipeline.from);
    const steps = PIPELINE_STEPS.map((step, i) => ({
      step,
      state: (i === current
        ? "current"
        : i > current
          ? "later"
          : i >= from
            ? "done"
            : "unknown") as StepState,
    }));
    return {
      ...base,
      steps,
      ...(pipeline.build && current >= buildAt
        ? { build: { done: pipeline.build.done, total: pipeline.build.total } }
        : {}),
      ...(pipeline.build?.task && pipeline.step === "build"
        ? { task: pipeline.build.task }
        : {}),
    };
  });
}

/**
 * The tabs the panel lists: the strip's top-level tabs, minus any session that
 * is a peer (a peer promoted to top level has no parent but keeps its status).
 */
export function progressTabs(
  ws: Workspace,
  statuses: WorkspaceStatus[],
): ProgressTab[] {
  const peerKeys = new Set(
    statuses
      .flatMap((s) => s.sessions)
      .filter((s) => s.peerOf)
      .map((s) => s.key),
  );
  const sessions = new Map(
    (statuses.find((s) => s.workspaceId === ws.id)?.sessions ?? []).map((s) => [
      s.key,
      s,
    ]),
  );
  return projectTabs(ws, statuses)
    .filter((t) => !t.parent && !peerKeys.has(t.key))
    .map((t) => {
      const call = liveCall(sessions.get(t.key));
      return call ? { ...t, call } : t;
    });
}
