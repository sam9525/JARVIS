import type { ChangedFile, ChangeStatus } from "../shared/review";
import { run } from "./git-history";
import { startPoint } from "./worktrees";

function firstErrorLine(err: unknown): Error {
  const raw =
    err &&
    typeof err === "object" &&
    "stderr" in err &&
    typeof err.stderr === "string" &&
    err.stderr.trim()
      ? err.stderr.trim()
      : err instanceof Error
        ? err.message
        : String(err);
  const line = raw.split(/\r?\n/).find((l) => l.trim() !== "") ?? raw;
  return new Error(line.trim());
}

function toStatus(code: string): ChangeStatus {
  if (code === "A") return "added";
  if (code === "D") return "deleted";
  return "modified";
}

function parseDiff(out: string, prefix: string): ChangedFile[] {
  const parts = out.split("\0");
  const changed: ChangedFile[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = parts[i];
    const file = parts[i + 1];
    if (!code || !file) continue;
    if (prefix && !file.startsWith(prefix)) continue;
    changed.push({
      id: prefix ? file.slice(prefix.length) : file,
      status: toStatus(code),
    });
  }
  return changed;
}

export async function reviewChanges(
  root: string,
  cwd: string,
): Promise<{
  branch: string | null;
  changed: ChangedFile[];
  folder: string;
  prefix: string;
}> {
  try {
    const [prefixOut, topOut, branchOut] = await Promise.all([
      run(root, ["rev-parse", "--show-prefix"]),
      run(cwd, ["rev-parse", "--show-toplevel"]),
      run(cwd, ["branch", "--show-current"]),
    ]);
    const prefix = prefixOut.trim().replace(/\\/g, "/");
    const top = topOut.trim().replace(/\\/g, "/").replace(/\/+$/, "");
    const folder = prefix ? `${top}/${prefix.replace(/\/+$/, "")}` : top;
    const branch = branchOut.trim() || null;
    const base = await startPoint(root);
    const mergeBase = (await run(cwd, ["merge-base", base, "HEAD"])).trim();
    const diffOut = await run(cwd, [
      "diff",
      "--name-status",
      "--no-renames",
      "-z",
      mergeBase,
      "HEAD",
    ]);
    return {
      branch,
      changed: parseDiff(diffOut, prefix),
      folder,
      prefix,
    };
  } catch (err) {
    throw firstErrorLine(err);
  }
}
