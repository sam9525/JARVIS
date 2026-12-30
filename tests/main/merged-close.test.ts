import { afterEach, describe, expect, it, vi } from "vitest";
import { GIT_CHECK_LIMIT_MS } from "../../src/main/idle-close";
import { createMergedClose } from "../../src/main/merged-close";
import { OUTPUT_REFUSAL } from "../../src/main/orchestrate";
import type { SessionInfo } from "../../src/main/sessions";
import { MAIN_LABEL } from "../../src/shared/session-key";

interface Tab {
  workspaceId?: string;
  label?: string;
  worktree?: boolean;
  hasPty?: boolean;
  merged?: () => Promise<{ keeps: string | null } | null>;
  refusal?: string | null;
  close?: (turnEnded: boolean) => Promise<boolean>;
}

function setup(
  tabs: Record<string, Tab>,
  roots: Record<string, string | null> = { w: "/w", v: "/v" },
) {
  const closed: string[] = [];
  const lines: string[] = [];
  const mergedChecks: string[] = [];
  const refusalCalls: Array<[string, boolean]> = [];
  const closeCalls: Array<[string, boolean]> = [];

  const toSession = (key: string, tab: Tab): SessionInfo => {
    const [wsFromKey, labelFromKey] = key.includes("#")
      ? key.split("#")
      : [key, MAIN_LABEL];
    const workspaceId = tab.workspaceId ?? wsFromKey;
    const label = tab.label ?? labelFromKey;
    return {
      key,
      workspaceId,
      label,
      cwd: `${roots[workspaceId] ?? ""}/.worktrees/${label}`,
      worktree: tab.worktree ?? true,
    };
  };

  const sessionsOf = vi.fn((workspaceId: string): SessionInfo[] =>
    Object.entries(tabs)
      .map(([key, tab]) => toSession(key, tab))
      .filter((s) => s.workspaceId === workspaceId),
  );

  const run = createMergedClose({
    rootOf: (workspaceId) => roots[workspaceId] ?? null,
    sessionsOf,
    hasPty: (key) => tabs[key]?.hasPty ?? true,
    mergedWorktree: async (_root, cwd) => {
      const entry = Object.entries(tabs).find(
        ([key, tab]) => toSession(key, tab).cwd === cwd,
      );
      if (!entry) return null;
      const [key, tab] = entry;
      mergedChecks.push(key);
      if (tab.merged) return tab.merged();
      return { keeps: null };
    },
    refusal: (key, turnEnded) => {
      refusalCalls.push([key, turnEnded]);
      return tabs[key]?.refusal ?? null;
    },
    closeIfIdle: async (key, turnEnded) => {
      closeCalls.push([key, turnEnded]);
      const tab = tabs[key];
      if (tab?.close) return tab.close(turnEnded);
      delete tabs[key];
      closed.push(key);
      return true;
    },
    log: (line) => lines.push(line),
  });

  return {
    run,
    tabs,
    closed,
    lines,
    mergedChecks,
    refusalCalls,
    closeCalls,
    sessionsOf,
  };
}

describe("createMergedClose", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("closes a merged tab and logs it", async () => {
    const { run, closed, lines } = setup({ "w#a": {} });
    await run("w", "w#a");
    expect(closed).toEqual(["w#a"]);
    expect(lines).toEqual(["w#a merged, closed"]);
  });

  it("passes turnEnded only for the stopped tab", async () => {
    const { run, refusalCalls, closeCalls } = setup({
      "w#a": {},
      "w#b": {},
    });
    await run("w", "w#a");
    expect(refusalCalls).toEqual([
      ["w#a", true],
      ["w#b", false],
    ]);
    expect(closeCalls).toEqual([
      ["w#a", true],
      ["w#b", false],
    ]);
  });

  it("logs why a merged tab stays, once", async () => {
    let keeps: string | null = "gitignored files (docs/)";
    const { run, tabs, lines, closeCalls } = setup({
      "w#a": { merged: async () => ({ keeps }) },
    });
    await run("w", "w#a");
    await run("w", "w#a");
    expect(lines).toEqual(["w#a merged, kept: gitignored files (docs/)"]);

    keeps = "uncommitted changes";
    await run("w", "w#a");
    expect(lines).toEqual([
      "w#a merged, kept: gitignored files (docs/)",
      "w#a merged, kept: uncommitted changes",
    ]);

    keeps = null;
    tabs["w#a"].refusal = "holding unsent text";
    await run("w", "w#a");
    await run("w", "w#a");
    expect(lines).toEqual([
      "w#a merged, kept: gitignored files (docs/)",
      "w#a merged, kept: uncommitted changes",
      "w#a merged, kept: holding unsent text",
    ]);

    tabs["w#a"].refusal = "waiting on background work";
    await run("w", "w#a");
    expect(lines).toEqual([
      "w#a merged, kept: gitignored files (docs/)",
      "w#a merged, kept: uncommitted changes",
      "w#a merged, kept: holding unsent text",
      "w#a merged, kept: waiting on background work",
    ]);
    expect(closeCalls).toEqual([]);
  });

  it("a check of another project keeps the memory", async () => {
    const { run, lines } = setup({
      "w#a": { merged: async () => ({ keeps: "gitignored files (docs/)" }) },
      "v#a": { merged: async () => null },
    });
    await run("w", "w#a");
    await run("v", "v#a");
    await run("w", "w#a");
    expect(lines).toEqual(["w#a merged, kept: gitignored files (docs/)"]);
  });

  it("does not log recent output", async () => {
    const { run, closed, lines } = setup({
      "w#a": { refusal: OUTPUT_REFUSAL },
    });
    await run("w", "w#a");
    expect(lines).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("logs a close that failed", async () => {
    const { run, lines } = setup({
      "w#a": { close: async () => false },
    });
    await run("w", "w#a");
    expect(lines).toEqual(["w#a merged, kept: close failed"]);
  });

  it("runs two checks one after the other", async () => {
    let releaseClose: () => void = () => undefined;
    let notifyCloseStarted: () => void = () => undefined;
    const closeStarted = new Promise<void>((resolve) => {
      notifyCloseStarted = resolve;
    });
    const { run, tabs, lines, mergedChecks } = setup({
      "w#a": {
        close: () => {
          notifyCloseStarted();
          return new Promise<boolean>((resolve) => {
            releaseClose = () => {
              delete tabs["w#a"];
              resolve(true);
            };
          });
        },
      },
    });
    const first = run("w", "w#a");
    const second = run("w", "w#a");
    await closeStarted;
    expect(mergedChecks).toEqual(["w#a"]);
    releaseClose();
    await Promise.all([first, second]);
    expect(mergedChecks).toEqual(["w#a"]);
    expect(lines).toEqual(["w#a merged, closed"]);
  });

  it("stays silent when the tab goes away", async () => {
    const { run, tabs, lines, closeCalls } = setup({
      "w#a": {
        merged: async () => {
          delete tabs["w#a"];
          return { keeps: "gitignored files (docs/)" };
        },
      },
    });
    await run("w", "w#a");
    expect(lines).toEqual([]);
    expect(closeCalls).toEqual([]);
  });

  it("a reopened label logs again", async () => {
    const tab: Tab = {
      merged: async () => ({ keeps: "gitignored files (docs/)" }),
    };
    const { run, tabs, lines } = setup({ "w#a": tab });
    await run("w", "w#a");
    delete tabs["w#a"];
    await run("w", "w#a");
    tabs["w#a"] = tab;
    await run("w", "w#a");
    expect(lines).toEqual([
      "w#a merged, kept: gitignored files (docs/)",
      "w#a merged, kept: gitignored files (docs/)",
    ]);
  });

  it("a git check that hangs fails that tab only", async () => {
    vi.useFakeTimers();
    const { run, closed, lines } = setup({
      "w#a": { merged: () => new Promise(() => undefined) },
      "w#b": {},
    });
    const done = run("w", "w#a");
    await vi.advanceTimersByTimeAsync(GIT_CHECK_LIMIT_MS - 1);
    expect(lines).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(lines).toEqual([
      "w#a merged check failed: git check timed out",
      "w#b merged, closed",
    ]);
    expect(closed).toEqual(["w#b"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a close that hangs does not stop the checks after it", async () => {
    vi.useFakeTimers();
    const { run, closed } = setup({
      "w#a": { close: () => new Promise(() => undefined) },
      "v#b": {},
    });
    const first = run("w", "w#a");
    const second = run("v", "v#b");
    await vi.advanceTimersByTimeAsync(GIT_CHECK_LIMIT_MS);
    await Promise.all([first, second]);
    expect(closed).toContain("v#b");
  });

  it("skips the main tab, crashed tabs, tabs without a worktree and unmerged tabs", async () => {
    const { run, closed, lines, mergedChecks } = setup({
      w: { label: MAIN_LABEL, worktree: true, hasPty: true },
      "w#crashed": { worktree: true, hasPty: false },
      "w#plain": { worktree: false, hasPty: true },
      "w#unmerged": {
        worktree: true,
        hasPty: true,
        merged: async () => null,
      },
    });
    await run("w", "w#unmerged");
    expect(mergedChecks).toEqual(["w#unmerged"]);
    expect(lines).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("does nothing without a root", async () => {
    const { run, sessionsOf } = setup({}, {});
    await run("unknown", "unknown#a");
    expect(sessionsOf).not.toHaveBeenCalled();
  });

  it("one failing tab does not stop the others", async () => {
    const { run, closed, lines } = setup({
      "w#a": {
        merged: async () => {
          throw new Error("git gone");
        },
      },
      "w#b": {},
    });
    await run("w", "w#a");
    expect(closed).toEqual(["w#b"]);
    expect(lines).toEqual([
      "w#a merged check failed: git gone",
      "w#b merged, closed",
    ]);
  });
});
