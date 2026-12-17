import { promises as fs } from "node:fs";
import {
  existingWorktreeFolders,
  isWorktreeListed,
  removeWorktreeIfDone,
  worktreePath,
} from "./worktrees";

export interface SweepResult {
  removed: string[];
  kept: { path: string; reason: string }[];
}

async function sweepFolder(
  root: string,
  folder: string,
  isInUse: (absPath: string) => boolean,
  deps: { wait?(ms: number): Promise<void> },
): Promise<{ removed: true } | { removed: false; reason: string }> {
  if (isInUse(folder)) return { removed: false, reason: "in use" };
  if (!(await isWorktreeListed(root, folder))) {
    const entries = await fs.readdir(folder);
    if (entries.length > 0) return { removed: false, reason: "not a worktree" };
    // asked again after the awaits above: a session may have just reopened it
    if (isInUse(folder)) return { removed: false, reason: "in use" };
    await fs.rmdir(folder);
    return { removed: true };
  }
  return removeWorktreeIfDone(root, folder, {
    ...deps,
    isInUse: () => isInUse(folder),
  });
}

/** Removes leftover session worktrees under `root/.worktrees` that no live or
 *  restoring session uses and that hold nothing a person could lose.
 *  `isInUse` is asked again right before each removal, because a session can
 *  open a folder while the sweep runs. */
export async function sweepWorktrees(
  root: string,
  isInUse: (absPath: string) => boolean,
  deps: { wait?(ms: number): Promise<void> } = {},
): Promise<SweepResult> {
  const result: SweepResult = { removed: [], kept: [] };
  for (const label of await existingWorktreeFolders(root)) {
    const folder = worktreePath(root, label);
    try {
      const outcome = await sweepFolder(root, folder, isInUse, deps);
      if (outcome.removed) result.removed.push(folder);
      else result.kept.push({ path: folder, reason: outcome.reason });
    } catch (err) {
      result.kept.push({ path: folder, reason: (err as Error).message });
    }
  }
  return result;
}
