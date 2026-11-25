import type { AgentId, Workspace } from "../shared/types";

/**
 * Whether a session's subagents folder is watched: Claude sessions only, since
 * only Claude writes one, and never the main agent's, whose card never shows.
 */
export function followsSubagents(session: {
  ws: Workspace | undefined;
  agent: AgentId | undefined;
}): boolean {
  return !session.ws?.isSelf && (session.agent ?? "claude") === "claude";
}
