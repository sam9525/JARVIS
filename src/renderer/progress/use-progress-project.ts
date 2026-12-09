import { useEffect, useState } from "react";
import { gitProjectOf } from "../git/git-project";
import type { Workspace } from "../../shared/types";

/** Picks the project the Progress panel shows: the active project outside
 * Home, or a remembered fleet pick (defaulting to the first project) on Home. */
export default function useProgressProject(
  fleet: Workspace[],
  active: Workspace | null | undefined,
  showHome: boolean,
  onNoProject: () => void,
): { project: Workspace | null; pick(id: string): void } {
  const [pickId, setPickId] = useState<string | null>(null);

  const project = showHome
    ? (fleet.find((w) => w.id === pickId) ?? fleet[0] ?? null)
    : gitProjectOf(active, false);

  const activeId = gitProjectOf(active, showHome)?.id ?? null;
  useEffect(() => {
    if (activeId !== null) setPickId(activeId);
  }, [activeId]);

  const fleetIds = fleet.map((w) => w.id).join("\0");
  useEffect(() => {
    setPickId((current) =>
      current !== null && !fleet.some((w) => w.id === current) ? null : current,
    );
  }, [fleetIds]);

  const projectId = project?.id ?? null;
  useEffect(() => {
    if (projectId === null) onNoProject();
  }, [projectId]);

  return { project, pick: setPickId };
}
