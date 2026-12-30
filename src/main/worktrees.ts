import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  findLinks,
  lostEntries,
  snapshotTargets,
  unlinkAll,
} from "./worktree-links";

const WORKTREES_DIR = ".worktrees";
// ensureHooks writes this into every session folder; untracked, it would make
// a finished worktree look dirty and keep it on disk at close
const HOOK_SETTINGS = ".claude/settings.local.json";

// Folders whose loose files (directly inside, not in a subfolder) tools drop
// into a session's worktree; untracked, they are not work
const TOOL_LEFTOVERS = [".playwright-mcp/"];

// Ignored paths a tool can rebuild; any other ignored path may be the only copy
// of a person's work (a spec under an ignored docs/, a local .env)
const REBUILDABLE = [
  HOOK_SETTINGS,
  "node_modules/",
  "out/",
  "dist/",
  "build/",
  ".vite/",
  ".gitnexus/",
  ".claude/",
  ".mcp.json",
];

// GitNexus rewrites these counts in CLAUDE.md and AGENTS.md on every reindex
const COUNTS = /\(\d+ symbols, \d+ relationships, \d+ execution flows\)/;
const COUNTS_FILES = ["CLAUDE.md", "AGENTS.md"];

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, windowsHide: true }, (err, stdout) =>
      err ? reject(err) : resolve(stdout.trim()),
    );
  });
}

async function succeeds(cwd: string, args: string[]): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

/** The commit new worktrees start from and removal compares against, as a
 *  SHA resolved in the main folder: `develop` when that branch exists, else
 *  the main folder's `HEAD`. A SHA means the same thing from inside a worktree. */
export async function startPoint(root: string): Promise<string> {
  try {
    return await git(root, ["rev-parse", "--verify", "refs/heads/develop"]);
  } catch {
    return git(root, ["rev-parse", "HEAD"]);
  }
}

export function isGitRepo(root: string): Promise<boolean> {
  return succeeds(root, ["rev-parse", "--is-inside-work-tree"]);
}

export function worktreePath(root: string, label: string): string {
  return path.join(root, WORKTREES_DIR, label);
}

function samePath(a: string, b: string): boolean {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

/** Whether git still has the folder registered as a worktree of `root`. */
export async function isWorktreeListed(
  root: string,
  wtPath: string,
): Promise<boolean> {
  try {
    const out = await git(root, ["worktree", "list", "--porcelain"]);
    return out
      .split(/\r?\n/)
      .some(
        (line) =>
          line.startsWith("worktree ") &&
          samePath(line.slice("worktree ".length), wtPath),
      );
  } catch {
    return true;
  }
}

export async function existingWorktreeFolders(root: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(path.join(root, WORKTREES_DIR), {
      withFileTypes: true,
    });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return [];
  }
}

async function excludeSessionFiles(root: string): Promise<void> {
  const excludeFile = path.resolve(
    root,
    await git(root, ["rev-parse", "--git-path", "info/exclude"]),
  );
  let current = "";
  try {
    current = await fs.readFile(excludeFile, "utf8");
  } catch {
    await fs.mkdir(path.dirname(excludeFile), { recursive: true });
  }
  const lines = current.split(/\r?\n/);
  const missing = [`${WORKTREES_DIR}/`, HOOK_SETTINGS].filter(
    (entry) => !lines.includes(entry),
  );
  if (missing.length === 0) return;
  const separator = current === "" || current.endsWith("\n") ? "" : "\n";
  await fs.appendFile(excludeFile, `${separator}${missing.join("\n")}\n`);
}

const FULL_SHA = /^[0-9a-f]{40}$/;
const PEER_BRANCH_PREFIX = "peer/";

function isPeerBranch(branch: string): boolean {
  return (
    branch.startsWith(PEER_BRANCH_PREFIX) &&
    branch.length > PEER_BRANCH_PREFIX.length &&
    !branch.includes("..") &&
    !/[\s~^:?*[\\]/.test(branch)
  );
}

export async function createWorktree(
  root: string,
  label: string,
  opts: { branch?: string; startPoint?: string } = {},
): Promise<string> {
  const { branch } = opts;
  if (branch !== undefined && !isPeerBranch(branch))
    throw new Error(`branch must be under ${PEER_BRANCH_PREFIX}`);
  if (opts.startPoint !== undefined && !FULL_SHA.test(opts.startPoint))
    throw new Error("start point must be a full commit sha");
  const wtPath = worktreePath(root, label);
  await excludeSessionFiles(root);
  const from = opts.startPoint ?? (await startPoint(root));
  await git(
    root,
    branch
      ? ["worktree", "add", "-b", branch, wtPath, from]
      : ["worktree", "add", "--detach", wtPath, from],
  );
  return wtPath;
}

/** The folder's HEAD commit, or null when it is not in a git repo. */
export async function headCommit(cwd: string): Promise<string | null> {
  try {
    const sha = await git(cwd, ["rev-parse", "--verify", "HEAD"]);
    return FULL_SHA.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

/** `base`, or `base-2`, `base-3`… when a branch of that name exists: an
 *  unmerged peer branch is kept at close, so its name can be taken. */
export async function freePeerBranch(
  root: string,
  base: string,
): Promise<string> {
  const exists = (name: string) =>
    succeeds(root, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`]);
  let name = base;
  for (let n = 2; await exists(name); n += 1) name = `${base}-${n}`;
  return name;
}

/** Deletes a peer branch whose work is already in `into` (a commit sha):
 *  the branch is an ancestor of it, or every one of its patches is there (a
 *  squash or cherry-pick). Only then is `-D` used, since `-d` would judge a
 *  cherry-picked branch unmerged. Run it after the branch's worktree is gone;
 *  false when the name is not a peer branch or the work is not in `into`. */
export async function deleteMergedPeerBranch(
  cwd: string,
  branch: string,
  into: string,
): Promise<boolean> {
  if (!isPeerBranch(branch) || !FULL_SHA.test(into)) return false;
  try {
    const ref = `refs/heads/${branch}`;
    const merged =
      (await succeeds(cwd, ["merge-base", "--is-ancestor", ref, into])) ||
      !(await git(cwd, ["cherry", into, ref]))
        .split("\n")
        .some((line) => line.startsWith("+"));
    return merged && (await succeeds(cwd, ["branch", "-D", branch]));
  } catch {
    return false;
  }
}

/** Ignored paths git reports that are not REBUILDABLE. `matching` reports an
 *  ignored folder once, so a large node_modules is never walked. */
async function ignoredWork(wtPath: string): Promise<string[]> {
  const entries = await git(wtPath, [
    "status",
    "--porcelain",
    "-z",
    "--ignored=matching",
    "--untracked-files=normal",
  ]);
  return entries
    .split("\0")
    .filter((entry) => entry.startsWith("!! "))
    .map((entry) => entry.slice(3))
    .filter((file) => !REBUILDABLE.includes(file));
}

/** Whether the file's only change is the GitNexus counts: each removed line,
 *  paired in order with an added line, holds the counts and equals its pair
 *  once the counts are set aside. Any unpaired line is work. */
async function onlyCountsLineChanged(
  wtPath: string,
  file: string,
): Promise<boolean> {
  const diff = await git(wtPath, [
    "diff",
    "HEAD",
    "-U0",
    "--ignore-cr-at-eol",
    "--",
    file,
  ]);
  const lines = diff.split("\n").map((line) => line.replace(/\r$/, ""));
  const firstHunk = lines.findIndex((line) => line.startsWith("@@"));
  if (firstHunk === -1) return false;
  // -U0 hunk bodies hold only - and + lines (and "\ No newline" markers), so
  // the header's ---/+++ lines are never read as content
  const body = lines.slice(firstHunk).filter((line) => !line.startsWith("@@"));
  const removed = body.filter((line) => line.startsWith("-"));
  const added = body.filter((line) => line.startsWith("+"));
  const setAside = (line: string) => line.slice(1).replace(COUNTS, "()");
  return (
    removed.length > 0 &&
    removed.length === added.length &&
    removed.every(
      (line, i) => COUNTS.test(line) && setAside(line) === setAside(added[i]),
    )
  );
}

/** Whether every commit of HEAD beyond the start point has an equivalent patch
 *  there (a cherry-pick), which git cherry marks with a leading minus. */
async function patchesInStart(wtPath: string, start: string): Promise<boolean> {
  const out = await git(wtPath, ["cherry", start, "HEAD"]);
  return !out.split("\n").some((line) => line.startsWith("+"));
}

/** Any untracked file other than a loose file in a TOOL_LEFTOVERS folder is
 *  work; status lists each untracked file so a filed subfolder shows up. Tracked changes count
 *  only when they differ beyond line endings. */
async function hasUncommittedWork(wtPath: string): Promise<boolean> {
  const entries = (
    await git(wtPath, [
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=all",
      "--ignore-submodules=none",
    ])
  )
    .split("\0")
    .filter((entry) => entry !== "");
  const untracked = entries.filter((entry) => entry.startsWith("??"));
  const isLeftover = (entry: string) =>
    TOOL_LEFTOVERS.some((prefix) => {
      const file = entry.slice(3);
      return (
        file.startsWith(prefix) && !file.slice(prefix.length).includes("/")
      );
    });
  if (untracked.some((entry) => !isLeftover(entry))) return true;
  if (untracked.length === entries.length) return false;
  const changed = await git(wtPath, [
    "diff",
    "HEAD",
    "--ignore-cr-at-eol",
    "--numstat",
  ]);
  for (const entry of changed.split("\n").filter((e) => e !== "")) {
    const file = entry.split("\t")[2];
    if (
      COUNTS_FILES.includes(file) &&
      (await onlyCountsLineChanged(wtPath, file))
    )
      continue;
    return true;
  }
  return false;
}

/** Whether closing the worktree would lose work: uncommitted changes, ignored
 *  files that cannot be rebuilt, or commits not yet in the start point (or in
 *  `against`, a commit sha, when given). A missing folder has nothing to lose;
 *  a git failure counts as not clean so a close never discards on a guess. */
export async function worktreeCheck(
  root: string,
  wtPath: string,
  against?: string,
): Promise<{ clean: true } | { clean: false; reason: string }> {
  try {
    await fs.stat(wtPath);
  } catch {
    return { clean: true };
  }
  try {
    if (await hasUncommittedWork(wtPath)) {
      return { clean: false, reason: "uncommitted changes" };
    }
    const ignored = await ignoredWork(wtPath);
    if (ignored.length > 0) {
      return {
        clean: false,
        reason: `gitignored files (${ignored.join(", ")})`,
      };
    }
    const start = against ?? (await startPoint(root));
    const merged = await succeeds(wtPath, [
      "merge-base",
      "--is-ancestor",
      "HEAD",
      start,
    ]);
    if (!merged && !(await patchesInStart(wtPath, start))) {
      const ahead = await git(wtPath, [
        "rev-list",
        "--count",
        `${start}..HEAD`,
      ]);
      if (ahead !== "0")
        return {
          clean: false,
          reason: against
            ? "commits not merged into the opener's branch"
            : "commits not merged into the start point",
        };
    }
    return { clean: true };
  } catch (err) {
    return { clean: false, reason: (err as Error).message };
  }
}

/** Whether the worktree did work that is now in the start point: HEAD moved
 *  off the commit `git worktree add` checked out (the oldest HEAD reflog
 *  entry) and is an ancestor of the start point (or its patches are there).
 *  Returns `{ keeps }` when merged, with `keeps` null only when nothing is
 *  uncommitted or ignored. */
export async function mergedWorktree(
  root: string,
  wtPath: string,
): Promise<{ keeps: string | null } | null> {
  try {
    const reflog = await git(wtPath, ["reflog", "--format=%H", "HEAD"]);
    const created = reflog.split("\n").pop()?.trim();
    if (!created) return null;
    if ((await git(wtPath, ["rev-parse", "HEAD"])) === created) return null;
    const start = await startPoint(root);
    const inStart =
      (await succeeds(wtPath, [
        "merge-base",
        "--is-ancestor",
        "HEAD",
        start,
      ])) || (await patchesInStart(wtPath, start));
    if (!inStart) return null;
    const check = await worktreeCheck(root, wtPath);
    return { keeps: check.clean ? null : check.reason };
  } catch {
    return null;
  }
}

export async function worktreeMerged(
  root: string,
  wtPath: string,
): Promise<boolean> {
  return (await mergedWorktree(root, wtPath))?.keeps === null;
}

const REMOVE_ATTEMPTS = 3;
const REMOVE_RETRY_MS = 500;

const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface RemoveDeps {
  wait?(ms: number): Promise<void>;
  /** Asked before the links are touched, before every git attempt and before
   *  a direct delete, so a session that opened the folder meanwhile keeps it. */
  isInUse?(): boolean;
  run?(cwd: string, args: string[]): Promise<void>;
}

/** Removes the worktree only when nothing would be lost: no uncommitted
 *  changes or ignored work, and its commits are already in the start point, or
 *  in `against` when given (or it has none). */
export async function removeWorktreeIfDone(
  root: string,
  wtPath: string,
  deps: RemoveDeps = {},
  against?: string,
): Promise<
  { removed: true; damaged?: string } | { removed: false; reason: string }
> {
  try {
    await fs.stat(wtPath);
  } catch {
    return { removed: false, reason: "worktree folder is missing" };
  }
  const check = await worktreeCheck(root, wtPath, against);
  if (!check.clean) return { removed: false, reason: check.reason };
  if (deps.isInUse?.()) return { removed: false, reason: "in use" };
  // git for Windows follows a junction and deletes the files behind it, so
  // links go first, as links
  const links = await findLinks(wtPath);
  const snapshot = await snapshotTargets(links);
  const unlinkFailure = await unlinkAll(links);
  if (unlinkFailure) return { removed: false, reason: unlinkFailure };
  // --force is safe here: worktreeCheck passed and the links are gone, so git
  // deletes only the worktree's own files (leftovers, rebuildable output and
  // line-ending noise that a plain remove would refuse)
  // A tool or indexer can hold a file open for a moment, so a failed remove
  // is tried again before giving up
  const run = deps.run ?? (async (cwd, args) => void (await git(cwd, args)));
  const wait = deps.wait ?? defaultWait;
  for (let attempt = 1; ; attempt += 1) {
    if (deps.isInUse?.()) return { removed: false, reason: "in use" };
    try {
      await run(root, ["worktree", "remove", "--force", wtPath]);
      break;
    } catch (err) {
      // On Windows a locked file makes git delete the rest, drop its record of
      // the worktree and then fail; a second git call would only say "not a
      // working tree", so the leftover folder is deleted directly
      if (!(await isWorktreeListed(root, wtPath))) {
        if (deps.isInUse?.()) return { removed: false, reason: "in use" };
        try {
          await fs.rm(wtPath, {
            recursive: true,
            force: true,
            maxRetries: REMOVE_ATTEMPTS,
            retryDelay: REMOVE_RETRY_MS,
          });
          break;
        } catch (rmErr) {
          return { removed: false, reason: (rmErr as Error).message };
        }
      }
      if (attempt >= REMOVE_ATTEMPTS)
        return { removed: false, reason: (err as Error).message };
      await wait(REMOVE_RETRY_MS);
    }
  }
  await git(root, ["worktree", "prune"]);
  // git leaves the folder behind when something recreated it mid-remove
  await fs.rmdir(wtPath).catch(() => undefined);
  const damaged = await lostEntries(snapshot);
  return damaged ? { removed: true, damaged } : { removed: true };
}

/** Cleans up a launch that failed before its session ran: the folder goes
 *  when nothing in it would be lost against `against` (the peer's start
 *  point, not develop), then its peer branch goes if its work is in there. */
export async function dropFailedLaunchWorktree(
  root: string,
  wtPath: string,
  branch?: string,
  against?: string,
): Promise<Awaited<ReturnType<typeof removeWorktreeIfDone>>> {
  const removed = await removeWorktreeIfDone(root, wtPath, {}, against);
  if (removed.removed && branch && against)
    await deleteMergedPeerBranch(root, branch, against);
  return removed;
}
