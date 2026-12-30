import { AGENT_LABELS } from "../shared/agent-labels";
import type { AgentId } from "../shared/types";
import {
  isUsageLimit,
  USAGE_LIMIT_HEADER,
  usageLimitReset,
} from "../shared/usage-limit";

// The opener is a model, so a usage limit reaches it as the question to ask.
export function finishMessage(
  agent: AgentId,
  message: string,
  error: string | undefined,
): string {
  if (!isUsageLimit(error)) return message;
  const reset = usageLimitReset(error);
  const bracket = reset ? ` (resets ${reset})` : "";
  const limit = `${AGENT_LABELS[agent]} reached its usage limit${bracket}.`;
  return `${limit} Its work is not finished. Ask the user with AskUserQuestion: header "${USAGE_LIMIT_HEADER}", question "${limit} Should Claude continue?", options "Continue with Claude" and "Stop here", neither marked recommended. Do not give this work to Claude before the answer.`;
}
