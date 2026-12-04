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

/** Like `stateClass`, but a later step keeps its edge outline and a done step an ink-dim one (flow boxes and gate diamonds). */
export function outlineClass(state: StepState, step: PipelineStep): string {
  if (state === "later") return "border-edge text-ink-dim";
  if (state === "done") return "border-ink-dim text-ink-muted";
  return stateClass(state, step);
}
