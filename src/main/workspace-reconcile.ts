import type { Workspace } from "../shared/types";

const isPermanent = (w: Workspace): boolean =>
  w.kind === "vault" || w.isSelf === true || w.isScratch === true;

// Updates `live` in place, because the orchestrator and the rest of main hold
// the array by reference. A repo that left the registry stays while it is busy.
export function reconcileWorkspaces(
  live: Workspace[],
  fresh: Workspace[],
  isBusy: (id: string) => boolean,
): boolean {
  let changed = false;
  const freshIds = new Set(fresh.map((w) => w.id));

  for (let i = live.length - 1; i >= 0; i--) {
    const w = live[i];
    if (freshIds.has(w.id) || isPermanent(w) || isBusy(w.id)) continue;
    live.splice(i, 1);
    changed = true;
  }

  for (const next of fresh) {
    const existing = live.find((w) => w.id === next.id);
    if (!existing) {
      live.push(next);
      changed = true;
    } else if (
      existing.name !== next.name ||
      existing.sourceId !== next.sourceId
    ) {
      existing.name = next.name;
      existing.sourceId = next.sourceId;
      changed = true;
    }
  }
  return changed;
}
