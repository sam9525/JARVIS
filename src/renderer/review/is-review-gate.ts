import type { AskPrompt } from "../../main/ask-mapper";
import { GATE_OPTIONS, MANUAL_CHECK_GATE } from "../../shared/pipeline-gates";

const EXPECTED_LABELS = GATE_OPTIONS[MANUAL_CHECK_GATE];

export function isReviewGate(prompt: AskPrompt): boolean {
  const fromTool =
    prompt.source === undefined ||
    (prompt.source === "text" && prompt.restored === "tool");
  if (!fromTool) return false;
  if (prompt.questions.length !== 1) return false;
  const [q] = prompt.questions;
  if (q.multiSelect || q.header !== MANUAL_CHECK_GATE) return false;
  if (q.options.length !== EXPECTED_LABELS.length) return false;
  return q.options.every((o, i) => o.label === EXPECTED_LABELS[i]);
}
