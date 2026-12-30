import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { reviewChanges } from "../../src/main/review-changes";

const IDENTITY = ["-c", "user.name=T", "-c", "user.email=t@t"];
let root: string;
const extras: string[] = [];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
}

function commit(cwd: string, subject: string): void {
  git(cwd, "add", "-A");
  git(cwd, "commit", "-m", subject);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rc-"));
  git(root, "init", "-b", "main");
  await fs.writeFile(path.join(root, "a.ts"), "export const a = 1;\n");
  await fs.writeFile(path.join(root, "gone.ts"), "export const gone = 1;\n");
  await fs.writeFile(path.join(root, "old.ts"), "export const old = 1;\n");
  commit(root, "initial");
  git(root, "branch", "develop");
  git(root, "switch", "-c", "feat/work", "develop");
  await fs.writeFile(path.join(root, "new.ts"), "export const n = 1;\n");
  await fs.writeFile(path.join(root, "a.ts"), "export const a = 2;\n");
  await fs.rm(path.join(root, "gone.ts"));
  await fs.rename(path.join(root, "old.ts"), path.join(root, "moved.ts"));
  await fs.writeFile(path.join(root, "\u00e9.ts"), "export const e = 1;\n");
  commit(root, "feature changes");
});

afterEach(async () => {
  for (const dir of extras.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("reviewChanges", () => {
  it("lists what the branch changed", async () => {
    const res = await reviewChanges(root, root);
    expect(res.branch).toBe("feat/work");
    expect(res.prefix).toBe("");
    expect(res.folder).not.toContain("\\");
    expect(res.changed).toEqual(
      expect.arrayContaining([
        { id: "new.ts", status: "added" },
        { id: "moved.ts", status: "added" },
        { id: "\u00e9.ts", status: "added" },
        { id: "a.ts", status: "modified" },
        { id: "gone.ts", status: "deleted" },
        { id: "old.ts", status: "deleted" },
      ]),
    );
    expect(res.changed).toHaveLength(6);
  });

  it("ignores commits develop gained later", async () => {
    git(root, "switch", "develop");
    await fs.writeFile(path.join(root, "later.ts"), "export const l = 1;\n");
    commit(root, "later on develop");
    git(root, "switch", "feat/work");

    const res = await reviewChanges(root, root);
    expect(res.changed.map((c) => c.id)).not.toContain("later.ts");
    expect(res.changed).toHaveLength(6);
  });

  it("compares with the main folder's HEAD without develop", async () => {
    git(root, "switch", "main");
    git(root, "branch", "-D", "develop");
    const wt = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rc-wt-"));
    extras.push(wt);
    await fs.rm(wt, { recursive: true, force: true });
    git(root, "worktree", "add", "--detach", wt, "HEAD");
    await fs.writeFile(path.join(wt, "wt-only.ts"), "export const w = 1;\n");
    commit(wt, "worktree commit");

    const res = await reviewChanges(root, wt);
    expect(res.changed).toEqual([{ id: "wt-only.ts", status: "added" }]);
  });

  it("gives no branch on a detached commit", async () => {
    git(root, "switch", "--detach", "HEAD");
    const res = await reviewChanges(root, root);
    expect(res.branch).toBeNull();
    expect(res.changed).toHaveLength(6);
  });

  it("names files from a project in a subfolder", async () => {
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rc-sub-"));
    extras.push(repo);
    git(repo, "init", "-b", "develop");
    const appDir = path.join(repo, "packages", "app");
    await fs.mkdir(path.join(appDir, "src"), { recursive: true });
    await fs.mkdir(path.join(repo, "other"), { recursive: true });
    await fs.writeFile(
      path.join(appDir, "src", "a.ts"),
      "export const a = 1;\n",
    );
    await fs.writeFile(
      path.join(repo, "other", "b.ts"),
      "export const b = 1;\n",
    );
    commit(repo, "init");

    git(repo, "switch", "-c", "feat/sub");
    await fs.writeFile(
      path.join(appDir, "src", "a.ts"),
      "export const a = 2;\n",
    );
    await fs.writeFile(
      path.join(repo, "other", "b.ts"),
      "export const b = 2;\n",
    );
    commit(repo, "sub changes");

    const direct = await reviewChanges(appDir, appDir);
    expect(direct.changed).toEqual([{ id: "src/a.ts", status: "modified" }]);
    expect(direct.prefix).toBe("packages/app/");
    expect(direct.folder.endsWith("/packages/app")).toBe(true);
    expect(direct.folder).not.toContain("\\");

    git(repo, "switch", "develop");
    const wt = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rc-subwt-"));
    extras.push(wt);
    await fs.rm(wt, { recursive: true, force: true });
    git(repo, "worktree", "add", wt, "feat/sub");

    const fromWt = await reviewChanges(appDir, wt);
    expect(fromWt.changed).toEqual([{ id: "src/a.ts", status: "modified" }]);
    expect(fromWt.prefix).toBe("packages/app/");
    expect(fromWt.folder.endsWith("/packages/app")).toBe(true);
    expect(fromWt.folder).not.toContain("\\");
    expect(fromWt.folder).not.toBe(direct.folder);
  });

  it("fails outside a repo", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rc-plain-"));
    extras.push(plain);
    await expect(reviewChanges(plain, plain)).rejects.toThrow(
      /^not a git repository$/,
    );
  });
});
