import type { AgentId } from "./types";

/** Whether a tab running this agent has a transcript the GUI session screen
 * can show; absent means Claude. */
export const hasSessionView = (agent: AgentId | undefined): boolean =>
  agent === undefined ||
  agent === "claude" ||
  agent === "codex" ||
  agent === "antigravity";
