import { execFile } from "node:child_process";

export interface CommitSummary {
  hash: string;
  short: string;
  subject: string;
  author: string;
  /** commit time, epoch milliseconds */
  at: number;
  added: number;
  removed: number;
}

export interface GitResult<T> {
  ok: boolean;
  value: T;
  error?: string;
}

const HASH = /^[0-9a-f]{7,40}$/;
const RECORD = "\x1e";
const FIELD = "\x1f";

function run(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      { cwd, timeout: 5000, windowsHide: true, maxBuffer: 16 << 20 },
      (err, stdout, stderr) =>
        err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout),
    );
  });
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

function parseLog(out: string): CommitSummary[] {
  return out
    .split(RECORD)
    .filter(Boolean)
    .map((record) => {
      const [head, ...stats] = record.split("\n");
      const [hash, short, author, at, subject] = head.split(FIELD);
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
        subject,
        added,
        removed,
      };
    });
}

/** Newest-first commits of the checked-out branch; `since` is epoch ms. */
export function gitLog(
  cwd: string,
  opts: { limit: number; since?: number },
): Promise<GitResult<{ branch: string; commits: CommitSummary[] }>> {
  return attempt({ branch: "", commits: [] }, async () => {
    const limit = Math.max(1, Math.floor(opts.limit));
    const args = [
      "log",
      `--max-count=${limit}`,
      "--no-color",
      "--numstat",
      `--format=${RECORD}%H${FIELD}%h${FIELD}%an${FIELD}%ct${FIELD}%s`,
    ];
    if (opts.since !== undefined)
      args.push(`--since=${new Date(opts.since).toISOString()}`);
    const [branch, out] = await Promise.all([
      run(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]),
      run(cwd, args),
    ]);
    return { branch: branch.trim(), commits: parseLog(out) };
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
    const [diff, names, others] = await Promise.all([
      run(cwd, ["diff", "--no-color", "--no-ext-diff", "HEAD"]),
      run(cwd, ["diff", "--name-only", "HEAD"]),
      run(cwd, ["ls-files", "--others", "--exclude-standard"]),
    ]);
    const untracked = others.split("\n").filter(Boolean);
    const changed = names.split("\n").filter(Boolean).length;
    return { diff, untracked, files: changed + untracked.length };
  });
}
