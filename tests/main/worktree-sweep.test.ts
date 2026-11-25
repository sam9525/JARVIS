import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { sweepWorktrees } from "../../src/main/worktree-sweep";
import { createWorktree, worktreePath } from "../../src/main/worktrees";
import { normalizeId } from "../../src/main/workspaces";

const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
}

const wait = () => Promise.resolve();
let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-sweep-"));
  git(root, "init", "-b", "develop");
  await fs.writeFile(path.join(root, "a.txt"), "a");
  git(root, "add", "a.txt");
  git(root, "commit", "-m", "init");
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("sweepWorktrees", () => {
  it("removes a merged clean worktree", async () => {
    const wt = await createWorktree(root, "1");
    const result = await sweepWorktrees(root, () => false, { wait });
    expect(result.removed).toEqual([wt]);
    expect(result.kept).toEqual([]);
    await expect(fs.stat(wt)).rejects.toThrow();
  });

  it("keeps a worktree that is in use", async () => {
    const wt = await createWorktree(root, "1");
    const result = await sweepWorktrees(
      root,
      (folder) => normalizeId(folder) === normalizeId(wt),
      { wait },
    );
    expect(result.removed).toEqual([]);
    expect(result.kept).toEqual([{ path: wt, reason: "in use" }]);
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("removes an empty folder that is not a worktree", async () => {
    const dir = worktreePath(root, "9");
    await fs.mkdir(dir, { recursive: true });
    const result = await sweepWorktrees(root, () => false, { wait });
    expect(result.removed).toEqual([dir]);
    await expect(fs.stat(dir)).rejects.toThrow();
  });

  it("keeps a non-empty folder that is not a worktree", async () => {
    const dir = worktreePath(root, "9");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "note.txt"), "x");
    const result = await sweepWorktrees(root, () => false, { wait });
    expect(result.kept).toEqual([{ path: dir, reason: "not a worktree" }]);
    await expect(fs.stat(dir)).resolves.toBeDefined();
  });

  it("keeps a worktree with uncommitted work", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "new.txt"), "x");
    const result = await sweepWorktrees(root, () => false, { wait });
    expect(result.removed).toEqual([]);
    expect(result.kept).toEqual([{ path: wt, reason: "uncommitted changes" }]);
  });

  it("keeps a worktree that a session opens after the sweep started", async () => {
    const wt = await createWorktree(root, "1");
    let asked = 0;
    const result = await sweepWorktrees(root, () => ++asked > 1, { wait });
    expect(result.removed).toEqual([]);
    expect(result.kept).toEqual([{ path: wt, reason: "in use" }]);
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("keeps going when one folder throws", async () => {
    const first = await createWorktree(root, "1");
    const second = await createWorktree(root, "2");
    const result = await sweepWorktrees(
      root,
      (folder) => {
        if (folder === first) throw new Error("boom");
        return false;
      },
      { wait },
    );
    expect(result.kept).toEqual([{ path: first, reason: "boom" }]);
    expect(result.removed).toEqual([second]);
  });
});
