import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitLog, gitShow, gitWorkingDiff } from "../../src/main/git-history";

const IDENTITY = ["-c", "user.name=T", "-c", "user.email=t@t"];
let root: string;

function git(cwd: string, env: Record<string, string>, ...args: string[]) {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
}

function commit(subject: string, isoDate: string): void {
  const env = { GIT_AUTHOR_DATE: isoDate, GIT_COMMITTER_DATE: isoDate };
  git(root, env, "add", "-A");
  git(root, env, "commit", "-m", subject);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-gh-"));
  git(root, {}, "init", "-b", "main");
  await fs.writeFile(path.join(root, "a.txt"), "one\n");
  commit("first", "2024-01-01T00:00:00Z");
  await fs.writeFile(path.join(root, "a.txt"), "one\ntwo\nthree\n");
  commit("second", "2024-06-01T00:00:00Z");
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("gitLog", () => {
  it("lists commits newest first with line counts and the branch", async () => {
    const r = await gitLog(root, { limit: 10 });
    expect(r.ok).toBe(true);
    expect(r.value.branch).toBe("main");
    expect(r.value.commits.map((c) => c.subject)).toEqual(["second", "first"]);
    const [newest, oldest] = r.value.commits;
    expect(newest).toMatchObject({ added: 2, removed: 0, author: "T" });
    expect(newest.hash).toMatch(/^[0-9a-f]{40}$/);
    expect(newest.short).toBe(newest.hash.slice(0, newest.short.length));
    expect(newest.at).toBe(Date.parse("2024-06-01T00:00:00Z"));
    expect(oldest).toMatchObject({ added: 1, removed: 0 });
  });

  it("honours limit and since", async () => {
    const limited = await gitLog(root, { limit: 1 });
    expect(limited.value.commits).toHaveLength(1);
    const since = await gitLog(root, {
      limit: 10,
      since: Date.parse("2024-03-01T00:00:00Z"),
    });
    expect(since.value.commits.map((c) => c.subject)).toEqual(["second"]);
  });

  it("counts a binary file as zero lines", async () => {
    await fs.writeFile(
      path.join(root, "b.bin"),
      Buffer.from([0, 1, 2, 0, 255]),
    );
    commit("binary", "2024-07-01T00:00:00Z");
    const r = await gitLog(root, { limit: 1 });
    expect(r.value.commits[0]).toMatchObject({ added: 0, removed: 0 });
  });

  it("labels the tip of the checked-out branch", async () => {
    const r = await gitLog(root, { limit: 10 });
    expect(r.value.commits.map((c) => c.branches)).toEqual([["main"], []]);
  });

  it("lists other local branches only with allBranches", async () => {
    git(root, {}, "switch", "-c", "side");
    await fs.writeFile(path.join(root, "b.txt"), "b\n");
    commit("on side", "2024-07-01T00:00:00Z");
    git(root, {}, "switch", "main");
    const head = await gitLog(root, { limit: 10 });
    expect(head.value.commits.map((c) => c.subject)).toEqual([
      "second",
      "first",
    ]);
    const all = await gitLog(root, { limit: 10, allBranches: true });
    expect(all.value.commits.map((c) => [c.subject, c.branches])).toEqual([
      ["on side", ["side"]],
      ["second", ["main"]],
      ["first", []],
    ]);
  });

  it("lists every branch on a shared tip", async () => {
    git(root, {}, "branch", "other");
    const r = await gitLog(root, { limit: 1, allBranches: true });
    expect([...r.value.commits[0].branches].sort()).toEqual(["main", "other"]);
  });

  it("keeps a comma inside a branch name", async () => {
    git(root, {}, "branch", "a,b");
    const r = await gitLog(root, { limit: 1, allBranches: true });
    expect([...r.value.commits[0].branches].sort()).toEqual(["a,b", "main"]);
  });

  it("a detached HEAD lists its commits without a HEAD label", async () => {
    git(root, {}, "switch", "--detach", "HEAD~1");
    await fs.writeFile(path.join(root, "c.txt"), "c\n");
    commit("detached", "2024-08-01T00:00:00Z");
    const r = await gitLog(root, { limit: 10, allBranches: true });
    expect(r.value.branch).toBe("HEAD");
    expect(r.value.commits.map((c) => [c.subject, c.branches])).toEqual([
      ["detached", []],
      ["second", ["main"]],
      ["first", []],
    ]);
  });

  it("fails with an error outside a repo", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-plain-"));
    try {
      const r = await gitLog(plain, { limit: 5 });
      expect(r.ok).toBe(false);
      expect(r.value).toEqual({ branch: "", commits: [] });
      expect(r.error).toBe("not a git repository");
    } finally {
      await fs.rm(plain, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

describe("gitShow", () => {
  it("returns the subject, body and diff of a commit", async () => {
    const hash = git(root, {}, "rev-parse", "HEAD").trim();
    const r = await gitShow(root, hash);
    expect(r.ok).toBe(true);
    expect(r.value.subject).toBe("second");
    expect(r.value.diff).toContain("+three");
  });

  it("rejects an invalid hash", async () => {
    for (const bad of ["", "xyz", "--output=x", "HEAD", "abc123;ls"]) {
      const r = await gitShow(root, bad);
      expect(r.ok).toBe(false);
      expect(r.value).toEqual({ subject: "", body: "", diff: "" });
    }
  });
});

describe("gitWorkingDiff", () => {
  it("returns the diff, untracked names and file count of a dirty tree", async () => {
    await fs.writeFile(path.join(root, "a.txt"), "changed\n");
    await fs.writeFile(path.join(root, "new.txt"), "x\n");
    const r = await gitWorkingDiff(root);
    expect(r.ok).toBe(true);
    expect(r.value.diff).toContain("+changed");
    expect(r.value.untracked).toEqual(["new.txt"]);
    expect(r.value.files).toBe(2);
  });

  it("fails with an error outside a repo", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-plain-"));
    try {
      const r = await gitWorkingDiff(plain);
      expect(r.ok).toBe(false);
      expect(r.error).toBe("not a git repository");
    } finally {
      await fs.rm(plain, { recursive: true, force: true, maxRetries: 5 });
    }
  });
});

describe("fresh repo, odd names, big diffs", () => {
  async function freshRepo(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-fresh-"));
    git(dir, {}, "init", "-b", "trunk");
    return dir;
  }
  const drop = (dir: string) =>
    fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });

  it("gitLog on a repo with no commits is ok and empty", async () => {
    const dir = await freshRepo();
    try {
      const r = await gitLog(dir, { limit: 5 });
      expect(r).toEqual({ ok: true, value: { branch: "trunk", commits: [] } });
    } finally {
      await drop(dir);
    }
  });

  it("gitWorkingDiff on a repo with no commits lists untracked and staged files", async () => {
    const dir = await freshRepo();
    try {
      await fs.writeFile(path.join(dir, "staged.txt"), "s\n");
      git(dir, {}, "add", "staged.txt");
      await fs.writeFile(path.join(dir, "loose.txt"), "l\n");
      const r = await gitWorkingDiff(dir);
      expect(r.ok).toBe(true);
      expect(r.value.untracked).toEqual(["loose.txt"]);
      expect(r.value.diff).toContain("+s");
      expect(r.value.files).toBe(2);
    } finally {
      await drop(dir);
    }
  });

  it("returns non-ASCII file names unquoted", async () => {
    await fs.writeFile(path.join(root, "\u00e9.txt"), "x\n");
    const r = await gitWorkingDiff(root);
    expect(r.value.untracked).toEqual(["\u00e9.txt"]);
  });

  it("names an oversized diff in plain words", async () => {
    await fs.writeFile(path.join(root, "a.txt"), "x".repeat(17 << 20) + "\n");
    const r = await gitWorkingDiff(root);
    expect(r.ok).toBe(false);
    expect(r.error).toBe("diff too large to show");
  });
});
