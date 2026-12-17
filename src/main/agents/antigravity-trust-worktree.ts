import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { worktreePath } from "../worktrees";
import { queueAntigravitySettingsWrite } from "./antigravity-settings-queue";

const comparable = (p: string) =>
  p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();

/** agy trusts folders one by one, so a worktree of a trusted repo gets its own
 * entry. Entries for that repo's removed worktrees are dropped in the same
 * write. An untrusted repo, or an unreadable file, is left alone. */
export function trustAntigravityWorktree(
  home: string,
  root: string,
  cwd: string,
): Promise<void> {
  return queueAntigravitySettingsWrite(() => addEntry(home, root, cwd));
}

async function addEntry(home: string, root: string, cwd: string) {
  if (comparable(cwd) === comparable(root)) return;
  const file = path.join(home, ".gemini", "antigravity-cli", "settings.json");
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(await fs.readFile(file, "utf8"));
  } catch {
    return;
  }
  const list = settings?.trustedWorkspaces;
  if (!Array.isArray(list)) return;
  const listed = (p: string) =>
    list.some((e) => typeof e === "string" && comparable(e) === comparable(p));
  if (!listed(root)) return;
  const worktrees = comparable(worktreePath(root, "")) + "/";
  const kept = list.filter(
    (e) =>
      typeof e !== "string" ||
      !comparable(e).startsWith(worktrees) ||
      existsSync(e),
  );
  const add = !listed(cwd);
  if (!add && kept.length === list.length) return;
  settings.trustedWorkspaces = add ? [...kept, cwd] : kept;
  await fs.writeFile(file, JSON.stringify(settings, null, 2), "utf8");
}
