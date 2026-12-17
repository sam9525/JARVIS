import { MAIN_LABEL } from "../shared/session-key";
import type { AgentId, Workspace } from "../shared/types";

/**
 * Whether a turn's end reads the transcript for the tab's topic word: only a
 * Claude session in a project's numbered tab. Another agent's transcript path
 * comes from its hook body on the open `/event` endpoint, so it is never read.
 */
export function readsTopic(turn: {
  ws: Workspace | undefined;
  label: string;
  agent: AgentId | undefined;
  transcriptPath: string | undefined;
}): boolean {
  const { ws, label, agent, transcriptPath } = turn;
  return (
    !!ws &&
    !ws.isSelf &&
    !ws.isScratch &&
    label !== MAIN_LABEL &&
    (agent ?? "claude") === "claude" &&
    !!transcriptPath
  );
}
