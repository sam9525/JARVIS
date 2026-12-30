import React from "react";
import type { PipelineStep } from "../../shared/types";
import { LBL_DIM } from "../ui/hud";
import NowLine from "./NowLine";
import ReviewButton from "./ReviewButton";
import type { ProgressRow } from "./progress-rows";
import { stateClass } from "./progress-style";

const CHIP_LABEL: Record<PipelineStep, string> = {
  spec: "spec",
  "spec-review": "review",
  "spec-gate": "spec gate",
  plan: "plan",
  "plan-review": "review",
  "plan-gate": "plan gate",
  build: "build",
  "manual-check": "check",
  merge: "merge",
};

export default function ProgressChips({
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
          className="flex flex-col gap-1.5 border-b border-edge/60 px-3 py-2.5 last:border-b-0"
        >
          <div className="flex items-center gap-2">
            <span className="min-w-0 truncate text-[12px] text-ink">
              {row.label}
            </span>
            <ReviewButton row={row} onReview={onReview} />
          </div>
          {row.steps ? (
            <div className="flex flex-wrap items-center gap-1">
              {row.steps.map(({ step, state }) => (
                <span
                  key={step}
                  className={`whitespace-nowrap border px-[7px] py-[3px] font-hud text-[10.5px] uppercase tracking-[0.1em] ${stateClass(state, step)}`}
                >
                  {state === "done" && "✓ "}
                  {CHIP_LABEL[step]}
                  {step === "build" && row.build
                    ? ` ${row.build.done}/${row.build.total}`
                    : ""}
                </span>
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
