import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  createWorktree,
  deleteMergedPeerBranch,
  dropFailedLaunchWorktree,
  existingWorktreeFolders,
  freePeerBranch,
  headCommit,
  isGitRepo,
  mergedWorktree,
  removeWorktreeIfDone,
  worktreeCheck,
  worktreeMerged,
  worktreePath,
} from "../../src/main/worktrees";

const IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", [...IDENTITY, ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
}

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-wt-"));
  git(root, "init", "-b", "develop");
  await fs.writeFile(path.join(root, "a.txt"), "a");
  git(root, "add", "a.txt");
  git(root, "commit", "-m", "init");
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
});

describe("worktrees", () => {
  it("creates a detached worktree at develop and excludes the folder once", async () => {
    const wt = await createWorktree(root, "1");
    await createWorktree(root, "2");
    expect(wt).toBe(worktreePath(root, "1"));
    expect(git(wt, "rev-parse", "HEAD")).toBe(
      git(root, "rev-parse", "develop"),
    );
    expect(() => git(wt, "symbolic-ref", "-q", "HEAD")).toThrow();
    const exclude = await fs.readFile(
      path.join(root, ".git", "info", "exclude"),
      "utf8",
    );
    expect(exclude.split(".worktrees/").length - 1).toBe(1);
    expect(await existingWorktreeFolders(root)).toEqual(["1", "2"]);
  });

  it("removes a worktree holding only the JARVIS hook settings, excluded once", async () => {
    const wt = await createWorktree(root, "1");
    await createWorktree(root, "2");
    await fs.mkdir(path.join(wt, ".claude"));
    await fs.writeFile(path.join(wt, ".claude", "settings.local.json"), "{}");
    const exclude = await fs.readFile(
      path.join(root, ".git", "info", "exclude"),
      "utf8",
    );
    expect(exclude.split(".claude/settings.local.json").length - 1).toBe(1);
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
  });

  it("lists no folders when .worktrees is missing", async () => {
    expect(await existingWorktreeFolders(root)).toEqual([]);
  });

  it("removes a clean worktree with no commits of its own", async () => {
    const wt = await createWorktree(root, "1");
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
    await expect(fs.stat(wt)).rejects.toThrow();
  });

  it("keeps a worktree with uncommitted changes", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "new.txt"), "x");
    const result = await removeWorktreeIfDone(root, wt);
    expect(result.removed).toBe(false);
    expect(!result.removed && result.reason).toContain("uncommitted");
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("keeps a worktree whose commit is not in develop, removes it once merged", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "b.txt"), "b");
    git(wt, "add", "b.txt");
    git(wt, "commit", "-m", "work");
    const kept = await removeWorktreeIfDone(root, wt);
    expect(kept.removed).toBe(false);
    expect(!kept.removed && kept.reason).toContain("not merged");

    git(root, "merge", "--ff-only", git(wt, "rev-parse", "HEAD"));
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
  });

  it("detects a git repo", async () => {
    expect(await isGitRepo(root)).toBe(true);
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-plain-"));
    try {
      expect(await isGitRepo(plain)).toBe(false);
    } finally {
      await fs.rm(plain, { recursive: true, force: true });
    }
  });
});

describe("worktrees without a develop branch", () => {
  beforeEach(() => {
    git(root, "branch", "-m", "develop", "main");
  });

  it("keeps a worktree holding a commit of its own", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "b.txt"), "b");
    git(wt, "add", "b.txt");
    git(wt, "commit", "-m", "work");
    const result = await removeWorktreeIfDone(root, wt);
    expect(result.removed).toBe(false);
    expect(!result.removed && result.reason).toContain("not merged");
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("removes a clean worktree with no commits of its own", async () => {
    const wt = await createWorktree(root, "1");
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
  });
});

describe("removeWorktreeIfDone retry", () => {
  it("retries a failing remove and then removes the worktree", async () => {
    const wt = await createWorktree(root, "1");
    const waits: number[] = [];
    let calls = 0;
    const result = await removeWorktreeIfDone(root, wt, {
      wait: async (ms) => {
        waits.push(ms);
      },
      run: async (cwd, args) => {
        calls += 1;
        if (calls < 3) throw new Error("file in use");
        git(cwd, ...args);
      },
    });
    expect(result).toEqual({ removed: true });
    expect(calls).toBe(3);
    expect(waits).toEqual([500, 500]);
    await expect(fs.stat(wt)).rejects.toThrow();
  });

  it("gives up after three failures with the git error as reason", async () => {
    const wt = await createWorktree(root, "1");
    let calls = 0;
    const result = await removeWorktreeIfDone(root, wt, {
      wait: () => Promise.resolve(),
      run: async () => {
        calls += 1;
        throw new Error("file in use");
      },
    });
    expect(calls).toBe(3);
    expect(result).toEqual({ removed: false, reason: "file in use" });
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });
});

describe("removeWorktreeIfDone after a half-done remove", () => {
  it("deletes the leftover folder when git already dropped the worktree", async () => {
    const wt = await createWorktree(root, "1");
    await fs.mkdir(path.join(wt, ".claude"));
    await fs.writeFile(path.join(wt, ".claude", "settings.local.json"), "{}");
    let calls = 0;
    const result = await removeWorktreeIfDone(root, wt, {
      wait: () => Promise.resolve(),
      run: async (cwd) => {
        calls += 1;
        await fs.rm(path.join(wt, ".git"));
        git(cwd, "worktree", "prune");
        throw new Error("Permission denied");
      },
    });
    expect(result).toEqual({ removed: true });
    expect(calls).toBe(1);
    await expect(fs.stat(wt)).rejects.toThrow();
  });

  it("keeps a folder that is in use right before the remove", async () => {
    const wt = await createWorktree(root, "1");
    const result = await removeWorktreeIfDone(root, wt, {
      isInUse: () => true,
    });
    expect(result).toEqual({ removed: false, reason: "in use" });
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("makes no further attempt once the folder comes into use", async () => {
    const wt = await createWorktree(root, "1");
    let inUse = false;
    let calls = 0;
    const result = await removeWorktreeIfDone(root, wt, {
      wait: () => Promise.resolve(),
      isInUse: () => inUse,
      run: async () => {
        calls += 1;
        inUse = true;
        throw new Error("file in use");
      },
    });
    expect(result).toEqual({ removed: false, reason: "in use" });
    expect(calls).toBe(1);
    await expect(fs.stat(wt)).resolves.toBeDefined();
  });

  it("keeps the leftover folder when it comes into use before the direct delete", async () => {
    const wt = await createWorktree(root, "1");
    let inUse = false;
    const result = await removeWorktreeIfDone(root, wt, {
      wait: () => Promise.resolve(),
      isInUse: () => inUse,
      run: async (cwd) => {
        await fs.rm(path.join(wt, ".git"));
        git(cwd, "worktree", "prune");
        inUse = true;
        throw new Error("Permission denied");
      },
    });
    expect(result).toEqual({ removed: false, reason: "in use" });
    await expect(fs.stat(path.join(wt, "a.txt"))).resolves.toBeDefined();
  });
});

describe("removeWorktreeIfDone on a missing folder", () => {
  it("reports the folder as missing instead of throwing", async () => {
    const result = await removeWorktreeIfDone(root, worktreePath(root, "9"));
    expect(result.removed).toBe(false);
    expect(!result.removed && result.reason).toContain("missing");
  });
});

describe("worktreeCheck", () => {
  it("reports a clean worktree as clean", async () => {
    const wt = await createWorktree(root, "1");
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
  });

  it("reports uncommitted changes", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "new.txt"), "x");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  it("ignores untracked tool leftovers and removes the worktree", async () => {
    const wt = await createWorktree(root, "1");
    await fs.mkdir(path.join(wt, ".playwright-mcp"));
    await fs.writeFile(path.join(wt, ".playwright-mcp", "console.log"), "x");
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
    await expect(fs.stat(wt)).rejects.toThrow();
    expect(git(root, "worktree", "list")).not.toContain(".worktrees");
  });

  it("counts a file filed in a .playwright-mcp subfolder as work", async () => {
    const wt = await createWorktree(root, "1");
    await fs.mkdir(path.join(wt, ".playwright-mcp", "review-shots"), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(wt, ".playwright-mcp", "review-shots", "a.png"),
      "x",
    );
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  it("counts an untracked file as work whatever status.showUntrackedFiles says", async () => {
    git(root, "config", "status.showUntrackedFiles", "no");
    const wt = await createWorktree(root, "1");
    await fs.mkdir(path.join(wt, "src"));
    await fs.writeFile(path.join(wt, "src", "work.ts"), "x");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  it("counts another untracked file as work, leftovers or not", async () => {
    const wt = await createWorktree(root, "1");
    await fs.mkdir(path.join(wt, "src"));
    await fs.writeFile(path.join(wt, "src", "new.ts"), "x");
    const dirty = { clean: false, reason: "uncommitted changes" };
    expect(await worktreeCheck(root, wt)).toEqual(dirty);
    await fs.mkdir(path.join(wt, ".playwright-mcp"));
    await fs.writeFile(path.join(wt, ".playwright-mcp", "console.log"), "x");
    expect(await worktreeCheck(root, wt)).toEqual(dirty);
  });

  it("counts an untracked file with a space in its name as work", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "a b.txt"), "x");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  it("ignores a line-ending-only change", async () => {
    git(root, "config", "core.autocrlf", "false");
    await fs.writeFile(path.join(root, "a.txt"), "a\n");
    git(root, "commit", "-am", "lf");
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "a.txt"), "a\r\n");
    expect(git(wt, "status", "--porcelain")).not.toBe("");
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
  });

  it("counts a content change as uncommitted changes", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "a.txt"), "b");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  it("reports unmerged commits", async () => {
    const wt = await createWorktree(root, "1");
    await fs.writeFile(path.join(wt, "b.txt"), "b");
    git(wt, "add", "b.txt");
    git(wt, "commit", "-m", "work");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "commits not merged into the start point",
    });
  });

  it("reads a missing folder as clean", async () => {
    expect(
      await worktreeCheck(root, path.join(root, ".worktrees", "gone")),
    ).toEqual({ clean: true });
  });

  it("reads a git failure as dirty with its message", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-plain-"));
    try {
      const result = await worktreeCheck(root, plain);
      expect(result.clean).toBe(false);
      expect(!result.clean && result.reason).not.toBe("");
    } finally {
      await fs.rm(plain, { recursive: true, force: true });
    }
  });
});

async function committedFeature(): Promise<string> {
  const wt = await createWorktree(root, "1");
  git(wt, "switch", "-q", "-c", "feature/x");
  await fs.writeFile(path.join(wt, "b.txt"), "b");
  git(wt, "add", "b.txt");
  git(wt, "commit", "-m", "work");
  return wt;
}

describe("worktreeMerged", () => {
  it("is false for a fresh worktree", async () => {
    const wt = await createWorktree(root, "1");
    expect(await worktreeMerged(root, wt)).toBe(false);
  });

  it("is false on a new branch without commits", async () => {
    const wt = await createWorktree(root, "1");
    git(wt, "switch", "-q", "-c", "feature/x");
    expect(await worktreeMerged(root, wt)).toBe(false);
  });

  it("is false when the commit is not merged", async () => {
    const wt = await committedFeature();
    expect(await worktreeMerged(root, wt)).toBe(false);
  });

  it("is true once develop contains the commit", async () => {
    const wt = await committedFeature();
    git(root, "merge", "--ff-only", "feature/x");
    expect(await worktreeMerged(root, wt)).toBe(true);
  });

  it("is false when merged but an untracked source file remains", async () => {
    const wt = await committedFeature();
    git(root, "merge", "--ff-only", "feature/x");
    await fs.mkdir(path.join(wt, "src"));
    await fs.writeFile(path.join(wt, "src", "new.ts"), "x");
    expect(await worktreeMerged(root, wt)).toBe(false);
  });

  it("is true when merged with only a tool leftover untracked", async () => {
    const wt = await committedFeature();
    git(root, "merge", "--ff-only", "feature/x");
    await fs.mkdir(path.join(wt, ".playwright-mcp"));
    await fs.writeFile(path.join(wt, ".playwright-mcp", "x.log"), "x");
    expect(await worktreeMerged(root, wt)).toBe(true);
  });

  it("is false for a missing folder", async () => {
    expect(
      await worktreeMerged(root, path.join(root, ".worktrees", "gone")),
    ).toBe(false);
  });
});

describe("mergedWorktree", () => {
  it("is null when not merged or the folder is missing", async () => {
    const wt = await committedFeature();
    expect(await mergedWorktree(root, wt)).toBeNull();
    expect(
      await mergedWorktree(root, path.join(root, ".worktrees", "gone")),
    ).toBeNull();
  });

  it("reports keeps null when merged and clean", async () => {
    const wt = await committedFeature();
    git(root, "merge", "--ff-only", "feature/x");
    expect(await mergedWorktree(root, wt)).toEqual({ keeps: null });
  });

  it("reports the ignored folder that keeps a merged worktree", async () => {
    await fs.writeFile(path.join(root, ".gitignore"), "docs/\n");
    git(root, "add", ".gitignore");
    git(root, "commit", "-m", "ignore docs");
    const wt = await committedFeature();
    git(root, "merge", "--ff-only", "feature/x");
    await fs.mkdir(path.join(wt, "docs"));
    await fs.writeFile(path.join(wt, "docs", "spec.md"), "approved");
    const result = await mergedWorktree(root, wt);
    expect(result?.keeps).toContain("docs");
  });
});

describe("gitignored files in a worktree", () => {
  const ignoring = async (pattern: string) => {
    await fs.writeFile(path.join(root, ".gitignore"), `${pattern}\n`);
    git(root, "add", ".gitignore");
    git(root, "commit", "-m", "ignore");
    return createWorktree(root, "1");
  };

  it("keeps a worktree holding an ignored spec, and names it", async () => {
    const wt = await ignoring("docs/");
    await fs.mkdir(path.join(wt, "docs"));
    await fs.writeFile(path.join(wt, "docs", "spec.md"), "approved");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "gitignored files (docs/)",
    });
    const removed = await removeWorktreeIfDone(root, wt);
    expect(removed.removed).toBe(false);
    expect(await fs.readFile(path.join(wt, "docs", "spec.md"), "utf8")).toBe(
      "approved",
    );
  });

  it("is not merged while it holds an ignored file", async () => {
    const wt = await ignoring(".env");
    await fs.writeFile(path.join(wt, "a.txt"), "changed");
    git(wt, "add", "a.txt");
    git(wt, "commit", "-m", "work");
    git(root, "merge", "--ff-only", git(wt, "rev-parse", "HEAD"));
    await fs.writeFile(path.join(wt, ".env"), "KEY=1");
    expect(await worktreeMerged(root, wt)).toBe(false);
  });

  it("removes a worktree whose ignored files can be rebuilt", async () => {
    const wt = await ignoring("node_modules/\nout/\n.claude/\n.mcp.json");
    await fs.mkdir(path.join(wt, "node_modules", "x"), { recursive: true });
    await fs.writeFile(path.join(wt, "node_modules", "x", "i.js"), "x");
    await fs.mkdir(path.join(wt, "out"));
    await fs.writeFile(path.join(wt, "out", "b.js"), "x");
    await fs.mkdir(path.join(wt, ".claude"));
    await fs.writeFile(path.join(wt, ".claude", "settings.local.json"), "{}");
    await fs.writeFile(path.join(wt, ".mcp.json"), "{}");
    expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
  });
});

describe("removeWorktreeIfDone with links", () => {
  let shared: string;

  async function ignoreNodeModules(): Promise<void> {
    await fs.writeFile(path.join(root, ".gitignore"), "node_modules/\n");
    git(root, "add", ".gitignore");
    git(root, "commit", "-m", "ignore node_modules");
  }

  async function fillShared(): Promise<void> {
    await fs.mkdir(path.join(shared, "pkg"), { recursive: true });
    await fs.mkdir(path.join(shared, ".bin"), { recursive: true });
    await fs.writeFile(path.join(shared, "pkg", "a.txt"), "a");
    await fs.writeFile(path.join(shared, ".bin", "b"), "b");
  }

  async function expectSharedIntact(): Promise<void> {
    await expect(
      fs.stat(path.join(shared, "pkg", "a.txt")),
    ).resolves.toBeDefined();
    await expect(
      fs.stat(path.join(shared, ".bin", "b")),
    ).resolves.toBeDefined();
  }

  beforeEach(async () => {
    shared = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-shared-"));
    await fillShared();
    await ignoreNodeModules();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const link of [
      path.join(root, ".worktrees", "1", "node_modules"),
      path.join(root, ".worktrees", "1", "node_modules", "pkg"),
    ]) {
      const stat = await fs.lstat(link).catch(() => null);
      if (stat?.isSymbolicLink()) await fs.unlink(link);
    }
    // never rm -r a folder that still holds a link
    const sharedLink = await fs
      .lstat(path.join(shared, "pkg"))
      .catch(() => null);
    if (sharedLink?.isSymbolicLink()) await fs.unlink(path.join(shared, "pkg"));
    await fs.rm(shared, { recursive: true, force: true, maxRetries: 5 });
  });

  // off Windows the "junction" is a folder symlink, git sees it as a file, and worktreeCheck refuses the removal
  it.runIf(process.platform === "win32")(
    "removes a worktree whose node_modules is a junction and keeps the shared folder",
    async () => {
      const wt = await createWorktree(root, "1");
      await fs.symlink(shared, path.join(wt, "node_modules"), "junction");
      expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
      await expect(fs.stat(wt)).rejects.toThrow();
      await expectSharedIntact();
    },
  );

  // off Windows the "junction" is a folder symlink, git sees it as a file, and worktreeCheck refuses the removal
  it.runIf(process.platform === "win32")(
    "removes a link nested inside a real ignored folder",
    async () => {
      const wt = await createWorktree(root, "1");
      await fs.mkdir(path.join(wt, "node_modules"));
      await fs.symlink(
        shared,
        path.join(wt, "node_modules", "pkg"),
        "junction",
      );
      expect(await removeWorktreeIfDone(root, wt)).toEqual({ removed: true });
      await expect(fs.stat(wt)).rejects.toThrow();
      await expectSharedIntact();
    },
  );

  // off Windows the "junction" is a folder symlink, git sees it as a file, and worktreeCheck refuses the removal
  it.runIf(process.platform === "win32")(
    "returns damaged when a link target loses an entry during removal",
    async () => {
      const wt = await createWorktree(root, "1");
      await fs.symlink(shared, path.join(wt, "node_modules"), "junction");
      const realUnlink = fs.unlink.bind(fs);
      vi.spyOn(fs, "unlink").mockImplementation(async (target) => {
        await fs.rm(path.join(shared, "pkg"), { recursive: true });
        return realUnlink(target);
      });
      const result = await removeWorktreeIfDone(root, wt);
      vi.restoreAllMocks();
      expect(result.removed).toBe(true);
      expect("damaged" in result ? result.damaged : undefined).toContain("pkg");
    },
  );

  it("leaves the links alone when the folder is in use from the start", async () => {
    const wt = await createWorktree(root, "1");
    const link = path.join(wt, "node_modules");
    await fs.symlink(shared, link, "junction");
    const result = await removeWorktreeIfDone(root, wt, {
      isInUse: () => true,
    });
    expect(result.removed).toBe(false);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    await expectSharedIntact();
  });

  it("keeps the worktree when a link cannot be removed", async () => {
    const wt = await createWorktree(root, "1");
    await fs.symlink(shared, path.join(wt, "node_modules"), "junction");
    const denied = Object.assign(new Error("EPERM"), { code: "EPERM" });
    vi.spyOn(fs, "unlink").mockRejectedValue(denied);
    vi.spyOn(fs, "rmdir").mockRejectedValue(denied);
    const result = await removeWorktreeIfDone(root, wt);
    expect(result).toEqual({
      removed: false,
      reason: expect.stringContaining("could not remove link"),
    });
    vi.restoreAllMocks();
    await expect(fs.stat(wt)).resolves.toBeDefined();
    expect(git(root, "worktree", "list")).toContain(".worktrees");
    await expectSharedIntact();
  });
});

describe("the GitNexus counts line and cherry-picked commits", () => {
  const counts = (n: number) =>
    `This project is indexed by GitNexus as **JARVIS** (${n} symbols, ${n + 1} relationships, ${n + 2} execution flows).`;

  async function worktreeWithClaudeMd(): Promise<string> {
    await fs.writeFile(
      path.join(root, "CLAUDE.md"),
      `# Guide\n\n${counts(10)}\n\nRules\n`,
    );
    git(root, "add", "CLAUDE.md");
    git(root, "commit", "-m", "guide");
    return createWorktree(root, "1");
  }

  it("ignores a change to only the counts line of CLAUDE.md", async () => {
    const wt = await worktreeWithClaudeMd();
    await fs.writeFile(
      path.join(wt, "CLAUDE.md"),
      `# Guide\n\n${counts(99)}\n\nRules\n`,
    );
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
  });

  it("counts another changed line next to the counts line as work", async () => {
    const wt = await worktreeWithClaudeMd();
    await fs.writeFile(
      path.join(wt, "CLAUDE.md"),
      `# Guide\n\n${counts(99)}\n\nOther rules\n`,
    );
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "uncommitted changes",
    });
  });

  const tail = " Use the GitNexus MCP tools to understand code.";

  async function worktreeWithGuide(text: string): Promise<string> {
    await fs.writeFile(path.join(root, "CLAUDE.md"), text);
    git(root, "add", "CLAUDE.md");
    git(root, "commit", "-m", "guide");
    return createWorktree(root, "1");
  }

  it("counts a deleted --- rule next to a counts change as work", async () => {
    const wt = await worktreeWithGuide(
      `# Guide\n\n${counts(10)}\n\n---\n\nRules\n`,
    );
    await fs.writeFile(
      path.join(wt, "CLAUDE.md"),
      `# Guide\n\n${counts(99)}\n\n\nRules\n`,
    );
    expect((await worktreeCheck(root, wt)).clean).toBe(false);
  });

  it("counts a changed word on the counts line itself as work", async () => {
    const wt = await worktreeWithGuide(`# Guide\n\n${counts(10)}${tail}\n`);
    await fs.writeFile(
      path.join(wt, "CLAUDE.md"),
      `# Guide\n\n${counts(99)}${tail.replace("understand", "rewrite")}\n`,
    );
    expect((await worktreeCheck(root, wt)).clean).toBe(false);
  });

  it("ignores a counts-only change on a line shared with other text", async () => {
    const wt = await worktreeWithGuide(`# Guide\n\n${counts(10)}${tail}\n`);
    await fs.writeFile(
      path.join(wt, "CLAUDE.md"),
      `# Guide\n\n${counts(99)}${tail}\n`,
    );
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
  });

  it("counts a deleted counts line as work", async () => {
    const wt = await worktreeWithGuide(`# Guide\n\n${counts(10)}\n\nRules\n`);
    await fs.writeFile(path.join(wt, "CLAUDE.md"), `# Guide\n\n\nRules\n`);
    expect((await worktreeCheck(root, wt)).clean).toBe(false);
  });

  async function cherryPicked(label: string): Promise<string> {
    const wt = await createWorktree(root, label);
    await fs.writeFile(path.join(wt, `${label}.txt`), label);
    git(wt, "add", `${label}.txt`);
    git(wt, "commit", "-m", `work ${label}`);
    // develop moves first so the pick gets a new hash, not the same commit
    await fs.writeFile(path.join(root, "moved.txt"), "m");
    git(root, "add", "moved.txt");
    git(root, "commit", "-m", "moved");
    git(root, "cherry-pick", git(wt, "rev-parse", "HEAD"));
    return wt;
  }

  it("treats a cherry-picked commit as merged", async () => {
    const wt = await cherryPicked("1");
    expect(await worktreeCheck(root, wt)).toEqual({ clean: true });
    expect(await worktreeMerged(root, wt)).toBe(true);
  });

  it("keeps a worktree with one cherry-picked and one unmerged commit", async () => {
    const wt = await cherryPicked("1");
    await fs.writeFile(path.join(wt, "extra.txt"), "x");
    git(wt, "add", "extra.txt");
    git(wt, "commit", "-m", "extra");
    expect(await worktreeCheck(root, wt)).toEqual({
      clean: false,
      reason: "commits not merged into the start point",
    });
  });
});

describe("peer worktrees on a branch", () => {
  it("checks out the branch at the given commit", async () => {
    await fs.writeFile(path.join(root, "b.txt"), "b");
    git(root, "add", "b.txt");
    git(root, "commit", "-m", "second");
    const first = git(root, "rev-parse", "HEAD~1");
    const wt = await createWorktree(root, "1", {
      branch: "peer/main-x",
      startPoint: first,
    });
    expect(git(wt, "rev-parse", "HEAD")).toBe(first);
    expect(git(wt, "symbolic-ref", "--short", "HEAD")).toBe("peer/main-x");
  });

  it("refuses a start point that is not a full sha", async () => {
    await expect(
      createWorktree(root, "1", { branch: "peer/x", startPoint: "develop" }),
    ).rejects.toThrow();
    await expect(
      createWorktree(root, "1", { branch: "peer/x", startPoint: "--evil" }),
    ).rejects.toThrow();
  });

  it("refuses a branch outside peer/", async () => {
    await expect(
      createWorktree(root, "1", {
        branch: "main",
        startPoint: git(root, "rev-parse", "HEAD"),
      }),
    ).rejects.toThrow();
  });

  it("deletes a merged peer branch after its worktree is gone", async () => {
    const wt = await createWorktree(root, "1", {
      branch: "peer/main-x",
      startPoint: git(root, "rev-parse", "HEAD"),
    });
    await removeWorktreeIfDone(root, wt);
    expect(
      await deleteMergedPeerBranch(
        root,
        "peer/main-x",
        git(root, "rev-parse", "HEAD"),
      ),
    ).toBe(true);
    expect(git(root, "branch", "--list", "peer/main-x")).toBe("");
  });

  it("refuses an unmerged peer branch", async () => {
    const wt = await createWorktree(root, "1", {
      branch: "peer/main-x",
      startPoint: git(root, "rev-parse", "HEAD"),
    });
    await fs.writeFile(path.join(wt, "c.txt"), "c");
    git(wt, "add", "c.txt");
    git(wt, "commit", "-m", "peer work");
    git(root, "worktree", "remove", "--force", wt);
    expect(
      await deleteMergedPeerBranch(
        root,
        "peer/main-x",
        git(root, "rev-parse", "HEAD"),
      ),
    ).toBe(false);
    expect(git(root, "branch", "--list", "peer/main-x")).toContain(
      "peer/main-x",
    );
  });

  it("refuses a branch name outside peer/", async () => {
    expect(
      await deleteMergedPeerBranch(
        root,
        "develop",
        git(root, "rev-parse", "HEAD"),
      ),
    ).toBe(false);
    expect(git(root, "branch", "--list", "develop")).toContain("develop");
  });
});

describe("peer branches judged against the opener", () => {
  it("reads a folder's HEAD, or null outside a repo", async () => {
    expect(await headCommit(root)).toBe(git(root, "rev-parse", "HEAD"));
    const bare = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-nogit-"));
    try {
      expect(await headCommit(bare)).toBeNull();
    } finally {
      await fs.rm(bare, { recursive: true, force: true });
    }
  });

  it("picks a free branch name, adding -2, -3 when taken", async () => {
    expect(await freePeerBranch(root, "peer/main-x")).toBe("peer/main-x");
    git(root, "branch", "peer/main-x");
    expect(await freePeerBranch(root, "peer/main-x")).toBe("peer/main-x-2");
    git(root, "branch", "peer/main-x-2");
    expect(await freePeerBranch(root, "peer/main-x")).toBe("peer/main-x-3");
  });

  it("keeps a peer worktree until its commits are in the opener's HEAD, then its branch goes from the opener's folder", async () => {
    const opener = await createWorktree(root, "first");
    await fs.writeFile(path.join(opener, "o.txt"), "o");
    git(opener, "add", "o.txt");
    git(opener, "commit", "-m", "opener work");
    const peer = await createWorktree(root, "first-x", {
      branch: "peer/first-x",
      startPoint: git(opener, "rev-parse", "HEAD"),
    });
    await fs.writeFile(path.join(peer, "p.txt"), "p");
    git(peer, "add", "p.txt");
    git(peer, "commit", "-m", "peer work");
    const before = await removeWorktreeIfDone(
      root,
      peer,
      {},
      git(opener, "rev-parse", "HEAD"),
    );
    expect(before).toMatchObject({ removed: false });
    git(opener, "merge", "--ff-only", "peer/first-x");
    const after = await removeWorktreeIfDone(
      root,
      peer,
      {},
      git(opener, "rev-parse", "HEAD"),
    );
    expect(after).toEqual({ removed: true });
    expect(
      await deleteMergedPeerBranch(
        opener,
        "peer/first-x",
        git(opener, "rev-parse", "HEAD"),
      ),
    ).toBe(true);
  });

  it("an unchanged review worktree from the opener's HEAD is removed against it", async () => {
    const opener = await createWorktree(root, "first");
    await fs.writeFile(path.join(opener, "o.txt"), "o");
    git(opener, "add", "o.txt");
    git(opener, "commit", "-m", "opener work");
    const head = git(opener, "rev-parse", "HEAD");
    const peer = await createWorktree(root, "first-r", {
      branch: "peer/first-r",
      startPoint: head,
    });
    expect(await removeWorktreeIfDone(root, peer, {}, head)).toEqual({
      removed: true,
    });
    expect(await deleteMergedPeerBranch(opener, "peer/first-r", head)).toBe(
      true,
    );
  });
});

describe("dropFailedLaunchWorktree", () => {
  it("leaves no worktree and no branch for a peer that never ran, from an opener ahead of the start point", async () => {
    const opener = await createWorktree(root, "first");
    await fs.writeFile(path.join(opener, "o.txt"), "o");
    git(opener, "add", "o.txt");
    git(opener, "commit", "-m", "opener work");
    const head = git(opener, "rev-parse", "HEAD");
    const peer = await createWorktree(root, "first-x", {
      branch: "peer/first-x",
      startPoint: head,
    });
    const result = await dropFailedLaunchWorktree(
      root,
      peer,
      "peer/first-x",
      head,
    );
    expect(result).toMatchObject({ removed: true });
    await expect(fs.stat(peer)).rejects.toThrow();
    expect(git(root, "branch", "--list", "peer/first-x")).toBe("");
  });

  it("removes a plain launch's worktree against the usual start point", async () => {
    const wt = await createWorktree(root, "1");
    expect(await dropFailedLaunchWorktree(root, wt)).toMatchObject({
      removed: true,
    });
  });
});

describe("deleteMergedPeerBranch", () => {
  async function peerWithWork(): Promise<{ opener: string; peer: string }> {
    const opener = await createWorktree(root, "first");
    const peer = await createWorktree(root, "first-x", {
      branch: "peer/first-x",
      startPoint: git(opener, "rev-parse", "HEAD"),
    });
    await fs.writeFile(path.join(peer, "p.txt"), "p");
    git(peer, "add", "p.txt");
    git(peer, "commit", "-m", "peer work");
    return { opener, peer };
  }

  it("deletes a branch whose patches were cherry-picked into the opener's HEAD", async () => {
    const { opener, peer } = await peerWithWork();
    // the opener moved on, so the pick is a new commit, not the same one
    await fs.writeFile(path.join(opener, "o.txt"), "o");
    git(opener, "add", "o.txt");
    git(opener, "commit", "-m", "opener work");
    git(opener, "cherry-pick", "peer/first-x");
    git(root, "worktree", "remove", "--force", peer);
    const head = git(opener, "rev-parse", "HEAD");
    expect(await deleteMergedPeerBranch(opener, "peer/first-x", head)).toBe(
      true,
    );
    expect(git(root, "branch", "--list", "peer/first-x")).toBe("");
  });

  it("keeps a branch with work the opener's HEAD lacks", async () => {
    const { opener, peer } = await peerWithWork();
    git(root, "worktree", "remove", "--force", peer);
    const head = git(opener, "rev-parse", "HEAD");
    expect(await deleteMergedPeerBranch(opener, "peer/first-x", head)).toBe(
      false,
    );
    expect(git(root, "branch", "--list", "peer/first-x")).toContain(
      "peer/first-x",
    );
  });

  it("never touches a branch outside peer/ or a target that is not a sha", async () => {
    const head = git(root, "rev-parse", "HEAD");
    git(root, "branch", "other");
    expect(await deleteMergedPeerBranch(root, "other", head)).toBe(false);
    expect(await deleteMergedPeerBranch(root, "peer/x", "develop")).toBe(false);
    expect(git(root, "branch", "--list", "other")).toContain("other");
  });

  it("names the opener's branch when a worktree is judged against it", async () => {
    const { opener, peer } = await peerWithWork();
    const check = await worktreeCheck(
      root,
      peer,
      git(opener, "rev-parse", "HEAD"),
    );
    expect(check).toEqual({
      clean: false,
      reason: "commits not merged into the opener's branch",
    });
  });
});
