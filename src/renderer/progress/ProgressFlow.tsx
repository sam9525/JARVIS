import React from "react";
import type { PipelineStep } from "../../shared/types";
import { LBL, LBL_DIM } from "../ui/hud";
import { isGate } from "./progress-rows";
import NowLine from "./NowLine";
import ReviewButton from "./ReviewButton";
import type { ProgressRow, StepState } from "./progress-rows";
import { outlineClass } from "./progress-style";

const BOX_LABEL: Partial<Record<PipelineStep, string>> = {
  spec: "spec",
  "spec-review": "review",
  plan: "plan",
  "plan-review": "review",
  build: "build",
  merge: "merge",
};

const GATE_LABEL: Partial<Record<PipelineStep, string>> = {
  "spec-gate": "spec gate",
  "plan-gate": "plan gate",
  "manual-check": "manual check",
};

function Arrow({ lit }: { lit: boolean }) {
  const colour = lit
    ? "bg-ink-dim after:border-l-ink-dim"
    : "bg-edge after:border-l-edge";
  return (
    <div
      aria-hidden
      className={`relative h-px w-[18px] flex-none after:absolute after:right-0 after:-top-[3px] after:border-y-[3.5px] after:border-l-[5px] after:border-y-transparent after:content-[''] ${colour}`}
    />
  );
}

function Gate({ step, state }: { step: PipelineStep; state: StepState }) {
  const text =
    state === "current"
      ? "text-warm"
      : state === "done"
        ? "text-ink-muted"
        : "text-ink-dim";
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={`flex h-[30px] w-[30px] rotate-45 items-center justify-center border ${outlineClass(state, step)}`}
      >
        <span className="-rotate-45 font-hud text-[9px]">
          {state === "done" ? "✓" : ""}
        </span>
      </div>
      <span className={`${LBL} ${text}`}>{GATE_LABEL[step]}</span>
    </div>
  );
}

function Box({
  step,
  state,
  build,
}: {
  step: PipelineStep;
  state: StepState;
  build?: ProgressRow["build"];
}) {
  const box = (
    <div
      className={`box-border flex h-[30px] items-center justify-center whitespace-nowrap border px-[9px] font-hud text-[10.5px] uppercase tracking-[0.1em] ${outlineClass(
        state,
        step,
      )}`}
    >
      {BOX_LABEL[step]}
    </div>
  );
  if (step !== "build" || !build) return box;
  return (
    <div className="flex flex-col items-center gap-1">
      {box}
      <div
        className="flex gap-[3px]"
        aria-label={`${build.done} of ${build.total} tasks done`}
      >
        {Array.from({ length: build.total }, (_, i) => (
          <span
            key={i}
            className={`h-1 w-2 ${i < build.done ? "bg-accent" : "bg-edge"}`}
          />
        ))}
      </div>
      <span className={`${LBL} text-accent`}>
        {build.done}/{build.total}
      </span>
    </div>
  );
}

export default function ProgressFlow({
  rows,
  onReview,
}: {
  rows: ProgressRow[];
  onReview(key: string, label: string): void;
}) {
  return (
    <div className="flex flex-col">
      {rows.map((row) => (
        <div
          key={row.key}
          data-testid="progress-row"
          className="flex flex-col gap-2 border-b border-edge/60 px-3.5 py-3.5 last:border-b-0"
        >
          <div className="flex items-center gap-2">
            <span className="min-w-0 truncate text-[12px] text-ink">
              {row.label}
            </span>
            <ReviewButton row={row} onReview={onReview} />
          </div>
          {row.steps ? (
            <div className="flex items-center overflow-x-auto px-1 py-1.5">
              {row.steps.map(({ step, state }, i, all) => (
                <React.Fragment key={step}>
                  {i > 0 && <Arrow lit={all[i - 1].state === "done"} />}
                  {isGate(step) ? (
                    <Gate step={step} state={state} />
                  ) : (
                    <Box step={step} state={state} build={row.build} />
                  )}
                </React.Fragment>
              ))}
            </div>
          ) : (
            <span className={LBL_DIM}>no pipeline</span>
          )}
          <NowLine kind={row.kind} call={row.call} task={row.task} />
        </div>
      ))}
    </div>
  );
}
