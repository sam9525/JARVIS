import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import {
  existingWorktreeFolders,
  removeWorktreeIfDone,
  worktreePath,
} from "./worktrees";
import { normalizeId } from "./workspaces";

export interface SweepResult {
  removed: string[];
  kept: { path: string; reason: string }[];
}

function listedWorktrees(root: string): Promise<Set<string>> {
  return new Promise((resolve) => {
    execFile(
      "git",
      ["worktree", "list", "--porcelain"],
      { cwd: root, windowsHide: true },
      (err, stdout) => {
        const listed = new Set<string>();
        if (!err)
          for (const line of stdout.split(/\r?\n/))
            if (line.startsWith("worktree "))
              listed.add(normalizeId(line.slice("worktree ".length)));
        resolve(listed);
      },
    );
  });
}

/** Removes leftover session worktrees under `root/.worktrees` that no live or
 *  restoring session uses and that hold nothing a person could lose. */
export async function sweepWorktrees(
  root: string,
  inUse: Set<string>,
  deps: { wait?(ms: number): Promise<void> } = {},
): Promise<SweepResult> {
  const result: SweepResult = { removed: [], kept: [] };
  const listed = await listedWorktrees(root);
  for (const label of await existingWorktreeFolders(root)) {
    const folder = worktreePath(root, label);
    const id = normalizeId(folder);
    if (inUse.has(id)) {
      result.kept.push({ path: folder, reason: "in use" });
      continue;
    }
    if (!listed.has(id)) {
      const isEmpty =
        (await fs.readdir(folder).catch(() => ["?"])).length === 0;
      if (
        isEmpty &&
        (await fs.rmdir(folder).then(
          () => true,
          () => false,
        ))
      )
        result.removed.push(folder);
      else result.kept.push({ path: folder, reason: "not a worktree" });
      continue;
    }
    const outcome = await removeWorktreeIfDone(root, folder, deps);
    if (outcome.removed) result.removed.push(folder);
    else result.kept.push({ path: folder, reason: outcome.reason });
  }
  return result;
}
