import { execFile } from "node:child_process";

export interface CommitSummary {
  hash: string;
  short: string;
  subject: string;
  author: string;
  /** commit time, epoch milliseconds */
  at: number;
  /** local branch names pointing at this commit */
  branches: string[];
  /** absent when the log ran without counts, after a counted one timed out */
  added?: number;
  removed?: number;
}

export interface GitResult<T> {
  ok: boolean;
  value: T;
  error?: string;
}

const HASH = /^[0-9a-f]{7,40}$/;
const RECORD = "\x1e";
const FIELD = "\x1f";
const TOO_SLOW = "git took too long";

function failure(
  err: { code?: string | number; killed?: boolean; message: string },
  stderr: string,
): Error {
  if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
    return new Error("diff too large to show");
  if (err.killed) return new Error(TOO_SLOW);
  if (/not a git repository/i.test(stderr))
    return new Error("not a git repository");
  return new Error(stderr.trim() || err.message);
}

// quotepath off keeps non-ASCII names literal; no optional locks so a read
// never writes index.lock under a running agent
export function run(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-c", "core.quotepath=false", ...args],
      {
        cwd,
        timeout: 5000,
        windowsHide: true,
        maxBuffer: 16 << 20,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      },
      (err, stdout, stderr) =>
        err ? reject(failure(err, stderr)) : resolve(stdout),
    );
  });
}

async function hasHead(cwd: string): Promise<boolean> {
  try {
    await run(cwd, ["rev-parse", "--verify", "-q", "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

async function attempt<T>(
  empty: T,
  work: () => Promise<T>,
): Promise<GitResult<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (e) {
    return {
      ok: false,
      value: empty,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

function parseLog(out: string, counted: boolean): CommitSummary[] {
  return out
    .split(RECORD)
    .filter(Boolean)
    .map((record) => {
      const [head, ...stats] = record.split("\n");
      const [hash, short, author, at, refs, subject] = head.split(FIELD);
      let added = 0;
      let removed = 0;
      for (const line of stats) {
        const [a, r] = line.split("\t");
        // a binary file reports "-" for both, which counts as 0 lines
        if (/^\d+$/.test(a) && /^\d+$/.test(r)) {
          added += Number(a);
          removed += Number(r);
        }
      }
      return {
        hash,
        short,
        author,
        at: Number(at) * 1000,
        // ref names cannot contain spaces, so ", " never splits a name
        branches: refs ? refs.split(", ") : [],
        subject,
        ...(counted ? { added, removed } : {}),
      };
    });
}

/**
 * Newest-first commits of the checked-out branch, or of every local branch
 * and HEAD with `allBranches`; `since` is epoch ms.
 */
export function gitLog(
  cwd: string,
  opts: { limit: number; since?: number; allBranches?: boolean },
): Promise<GitResult<{ branch: string; commits: CommitSummary[] }>> {
  return attempt({ branch: "", commits: [] }, async () => {
    const limit = Math.max(1, Math.floor(opts.limit));
    const args = [
      "log",
      `--max-count=${limit}`,
      "--no-color",
      "--decorate-refs=refs/heads/",
      `--format=${RECORD}%H${FIELD}%h${FIELD}%an${FIELD}%ct${FIELD}%D${FIELD}%s`,
      ...(opts.allBranches ? ["--branches", "HEAD"] : []),
    ];
    if (opts.since !== undefined)
      args.push(`--since=${new Date(opts.since).toISOString()}`);
    const counted = [
      ...args,
      "--numstat",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
    ];
    if (!(await hasHead(cwd))) {
      // a fresh repo has a branch name but no commits; a non-repo still fails here
      const branch = await run(cwd, ["symbolic-ref", "--short", "HEAD"]);
      return { branch: branch.trim(), commits: [] };
    }
    // counting lines diffs every commit, which a huge repo cannot finish in
    // time; the list alone is cheap, so it is shown without counts instead
    const listing = run(cwd, counted).then(
      (out) => parseLog(out, true),
      async (err: Error) => {
        if (err.message !== TOO_SLOW) throw err;
        return parseLog(await run(cwd, args), false);
      },
    );
    const [branch, commits] = await Promise.all([
      run(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
      listing,
    ]);
    return { branch: branch.trim(), commits };
  });
}

/** One commit's message and patch. The hash is checked before git sees it. */
export function gitShow(
  cwd: string,
  hash: string,
): Promise<GitResult<{ subject: string; body: string; diff: string }>> {
  return attempt({ subject: "", body: "", diff: "" }, async () => {
    if (!HASH.test(hash)) throw new Error("invalid commit hash");
    const out = await run(cwd, [
      "show",
      "--no-color",
      "--no-ext-diff",
      "--no-textconv",
      `--format=${RECORD}%s${FIELD}%b${RECORD}`,
      hash,
    ]);
    const [, message, diff] = out.split(RECORD);
    const [subject, body] = message.split(FIELD);
    return { subject, body: body.trim(), diff: diff.replace(/^\n/, "") };
  });
}

/** The working copy against HEAD, plus files git does not track yet. */
export function gitWorkingDiff(
  cwd: string,
): Promise<GitResult<{ diff: string; untracked: string[]; files: number }>> {
  return attempt({ diff: "", untracked: [], files: 0 }, async () => {
    // with no commit yet, the index is all there is to compare
    const head = await hasHead(cwd);
    // outside a repo `git diff` turns into --no-index and fails on its options
    if (!head) await run(cwd, ["rev-parse", "--git-dir"]);
    const base = head ? "HEAD" : "--cached";
    const [diff, names, others] = await Promise.all([
      run(cwd, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", base]),
      run(cwd, ["diff", "--name-only", "-z", base]),
      run(cwd, ["ls-files", "--others", "--exclude-standard", "-z"]),
    ]);
    const untracked = others.split("\0").filter(Boolean);
    const changed = names.split("\0").filter(Boolean).length;
    return { diff, untracked, files: changed + untracked.length };
  });
}
