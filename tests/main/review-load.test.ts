import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadReview, type ReviewLoadDeps } from "../../src/main/review-load";
import type { VaultGraph } from "../../src/shared/types";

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

const sampleGraph: VaultGraph = {
  nodes: [
    { id: "src/a.ts", type: "note" },
    { id: "src/b.ts", type: "note" },
  ],
  edges: [{ source: "src/b.ts", target: "src/a.ts" }],
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rl-"));
  git(root, "init", "-b", "develop");
  await fs.mkdir(path.join(root, "src"), { recursive: true });
  await fs.writeFile(path.join(root, "src", "a.ts"), "export const a = 1;\n");
  commit(root, "init");
  git(root, "switch", "-c", "feat/review");
  await fs.writeFile(path.join(root, "src", "a.ts"), "export const a = 2;\n");
  commit(root, "change a");
});

afterEach(async () => {
  for (const dir of extras.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
});

function makeDeps(overrides: Partial<ReviewLoadDeps> = {}): ReviewLoadDeps {
  return {
    tab: (key) =>
      key === "tab-1"
        ? {
            cwd: root,
            root,
            workspaceId: "ws-1",
            sourceId: "gitnexus",
            label: "Build 1",
          }
        : null,
    graphFor: async () => sampleGraph,
    record: () => ({ reads: new Set<string>(), checks: "- check A" }),
    ...overrides,
  };
}

describe("loadReview", () => {
  it("fails for an unknown key", async () => {
    const res = await loadReview("missing", makeDeps());
    expect(res).toEqual({ ok: false, error: "This tab has ended." });
  });

  it.each(["graphify", "vault"])(
    "marks noIndex for a %s graph",
    async (sourceId) => {
      const graphFor = vi.fn(async () => sampleGraph);
      const res = await loadReview(
        "tab-1",
        makeDeps({
          tab: () => ({
            cwd: root,
            root,
            workspaceId: "ws-1",
            sourceId,
            label: "Build 1",
          }),
          graphFor,
        }),
      );
      expect(res.ok && res.review.noIndex).toBe(true);
      expect(graphFor).not.toHaveBeenCalled();
    },
  );

  it("answers with the error when the graph cannot load", async () => {
    const res = await loadReview(
      "tab-1",
      makeDeps({ graphFor: () => Promise.reject(new Error("no graph")) }),
    );
    expect(res).toEqual({ ok: false, error: "no graph" });
  });

  it("marks noIndex for a failed graph and an empty graph", async () => {
    const failed = await loadReview(
      "tab-1",
      makeDeps({
        graphFor: async () => ({ nodes: [], edges: [], failed: "no index" }),
      }),
    );
    expect(failed.ok && failed.review.noIndex).toBe(true);

    const empty = await loadReview(
      "tab-1",
      makeDeps({
        graphFor: async () => ({ nodes: [], edges: [] }),
      }),
    );
    expect(empty.ok && empty.review.noIndex).toBe(true);
  });

  it("uses the tab label as branch on a detached commit", async () => {
    git(root, "switch", "--detach", "HEAD");
    const res = await loadReview("tab-1", makeDeps());
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.review.branch).toBe("Build 1");
  });

  it("returns git's message as error when git fails", async () => {
    const plain = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rl-plain-"));
    extras.push(plain);
    const res = await loadReview(
      "tab-1",
      makeDeps({
        tab: () => ({
          cwd: plain,
          root: plain,
          workspaceId: "ws-1",
          sourceId: "gitnexus",
          label: "Build 1",
        }),
      }),
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("not a git repository");
  });

  it("passes checks through", async () => {
    const res = await loadReview(
      "tab-1",
      makeDeps({
        record: () => ({
          reads: new Set(["src/b.ts"]),
          checks: "1. Run app\n2. Verify",
        }),
      }),
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.review.checks).toBe("1. Run app\n2. Verify");
      expect(res.review.branch).toBe("feat/review");
      expect(res.review.unreadTotal).toBe(0);
    }
  });

  it("strips the subfolder prefix from recorded reads", async () => {
    const repo = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-rl-sub-"));
    extras.push(repo);
    git(repo, "init", "-b", "develop");
    const appDir = path.join(repo, "packages", "app");
    await fs.mkdir(path.join(appDir, "src"), { recursive: true });
    await fs.writeFile(
      path.join(appDir, "src", "a.ts"),
      "export const a = 1;\n",
    );
    commit(repo, "init");
    git(repo, "switch", "-c", "feat/sub");
    await fs.writeFile(
      path.join(appDir, "src", "a.ts"),
      "export const a = 2;\n",
    );
    commit(repo, "change a");

    const res = await loadReview(
      "tab-1",
      makeDeps({
        tab: () => ({
          cwd: appDir,
          root: appDir,
          workspaceId: "ws-sub",
          sourceId: "gitnexus",
          label: "Sub",
        }),
        record: () => ({
          reads: new Set(["packages/app/src/b.ts"]),
          checks: "",
        }),
      }),
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.review.affectedTotal).toBe(1);
      expect(res.review.unreadTotal).toBe(0);
      expect(res.review.unread).toEqual([]);
      expect(res.review.noReads).toBe(false);
    }
  });
});
