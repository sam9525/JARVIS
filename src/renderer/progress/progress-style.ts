import type { PipelineStep } from "../../shared/types";
import { isGate } from "./progress-rows";
import type { StepState } from "./progress-rows";

/** Border, text and glow for a step in a state; a current gate draws warm. */
export function stateClass(state: StepState, step: PipelineStep): string {
  switch (state) {
    case "current":
      return isGate(step)
        ? "border-warm text-warm hud-glow-warm"
        : "border-accent text-accent hud-glow-accent";
    case "done":
      return "border-edge text-ink-muted";
    case "unknown":
      return "border-dashed border-edge text-ink-dim";
    case "later":
      return "border-transparent text-ink-dim";
  }
}

/** Like `stateClass`, but a later step keeps its edge outline (flow boxes and gate diamonds). */
export function outlineClass(state: StepState, step: PipelineStep): string {
  return state === "later"
    ? "border-edge text-ink-dim"
    : stateClass(state, step);
}
