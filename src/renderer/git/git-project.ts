import type { Workspace } from "../../shared/types";

/** The project the Git button opens on: the shown project, never the command
 * centre, the main agent's folder or Scratch. Null hides the button. */
export function gitProjectOf(
  active: Workspace | null | undefined,
  showHome: boolean,
): Workspace | null {
  if (showHome || !active || active.isSelf || active.isScratch) return null;
  return active;
}
