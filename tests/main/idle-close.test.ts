import { afterEach, describe, it, expect, vi } from "vitest";
import {
  createIdleClose,
  GIT_CHECK_LIMIT_MS,
  idleCloseKeys,
  openPeersOf,
  WAKE_GAP_MS,
} from "../../src/main/idle-close";
import { OUTPUT_REFUSAL } from "../../src/main/orchestrate";
import type { SessionInfo } from "../../src/main/sessions";
import type { Workspace } from "../../src/shared/types";

const MIN = 60 * 1000;

interface Tab {
  idleMs: number;
  unconfirmed?: boolean;
  refusal?: string | null;
  keepsWork?: () => Promise<string | null>;
  closeWorks?: boolean;
  peerOf?: string;
}

function setup(tabs: Record<string, Tab>) {
  const closed: string[] = [];
  const lines: string[] = [];
  const gitChecked: string[] = [];
  const clock = { now: 0 };
  const resumed = vi.fn();
  const run = createIdleClose(
    {
      keys: () => Object.keys(tabs),
      peersOf: (k) => Object.keys(tabs).filter((p) => tabs[p].peerOf === k),
      msSinceActivity: (k) => tabs[k].idleMs,
      unconfirmed: (k) => tabs[k].unconfirmed ?? false,
      refusal: (k) => tabs[k].refusal ?? null,
      keepsWork: async (k) => {
        gitChecked.push(k);
        return (await tabs[k].keepsWork?.()) ?? null;
      },
      closeIfIdle: async (k) => {
        if (tabs[k].closeWorks === false) return false;
        closed.push(k);
        return true;
      },
      log: (line) => lines.push(line),
      resumed,
    },
    60 * MIN,
    () => clock.now,
  );
  return { run, tabs, closed, lines, gitChecked, clock, resumed };
}

describe("createIdleClose", () => {
  it("closes at 60 minutes, not at 59", async () => {
    const { run, closed, lines } = setup({
      old: { idleMs: 60 * MIN },
      fresh: { idleMs: 59 * MIN },
    });
    await run();
    expect(closed).toEqual(["old"]);
    expect(lines).toEqual(["old closed"]);
  });

  it("keeps a tab whose sent prompt has not run", async () => {
    const { run, closed, lines } = setup({
      k: { idleMs: 60 * MIN, unconfirmed: true },
    });
    await run();
    expect(lines).toEqual(["k kept: a sent prompt has not run yet"]);
    expect(closed).toEqual([]);
  });

  it("runs no git check for a refused tab", async () => {
    const { run, closed, lines, gitChecked } = setup({
      k: { idleMs: 60 * MIN, refusal: "holding unsent text" },
    });
    await run();
    expect(lines).toEqual(["k kept: holding unsent text"]);
    expect(gitChecked).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("logs the worktree reason", async () => {
    const { run, closed, lines } = setup({
      k: { idleMs: 60 * MIN, keepsWork: async () => "uncommitted changes" },
    });
    await run();
    expect(lines).toEqual(["k kept: uncommitted changes"]);
    expect(closed).toEqual([]);
  });

  it("logs a reason once, and again when it changes", async () => {
    const { run, tabs, lines } = setup({
      k: { idleMs: 60 * MIN, refusal: "holding unsent text" },
    });
    await run();
    await run();
    tabs.k.refusal = "waiting on background work";
    await run();
    expect(lines).toEqual([
      "k kept: holding unsent text",
      "k kept: waiting on background work",
    ]);
  });

  it("logs the same reason again after the tab was active", async () => {
    const { run, tabs, lines } = setup({
      k: { idleMs: 60 * MIN, refusal: "holding unsent text" },
    });
    await run();
    tabs.k.idleMs = 0;
    await run();
    tabs.k.idleMs = 60 * MIN;
    await run();
    expect(lines).toEqual([
      "k kept: holding unsent text",
      "k kept: holding unsent text",
    ]);
  });

  it("logs the same reason again for a key that was gone and came back", async () => {
    const { run, tabs, lines } = setup({
      k: { idleMs: 60 * MIN, refusal: "holding unsent text" },
    });
    await run();
    const tab = tabs.k;
    delete tabs.k;
    await run();
    tabs.k = tab;
    await run();
    expect(lines).toHaveLength(2);
  });

  it("does not log recent output and keeps the remembered reason", async () => {
    const { run, tabs, closed, lines } = setup({
      k: { idleMs: 60 * MIN, refusal: "holding unsent text" },
    });
    await run();
    tabs.k.refusal = OUTPUT_REFUSAL;
    await run();
    tabs.k.refusal = "holding unsent text";
    await run();
    expect(lines).toEqual(["k kept: holding unsent text"]);
    expect(closed).toEqual([]);
  });

  it("does not log a close that did not work", async () => {
    const { run, lines } = setup({
      k: { idleMs: 60 * MIN, closeWorks: false },
    });
    await run();
    expect(lines).toEqual([]);
  });

  it("keeps a tab that becomes active during the git check", async () => {
    const { run, tabs, closed, lines } = setup({ k: { idleMs: 60 * MIN } });
    tabs.k.keepsWork = async () => {
      tabs.k.idleMs = 0;
      return null;
    };
    await run();
    expect(closed).toEqual([]);
    expect(lines).toEqual([]);
  });

  it("keeps a tab that was sent a prompt during the git check", async () => {
    const { run, tabs, closed, lines } = setup({ k: { idleMs: 60 * MIN } });
    tabs.k.keepsWork = async () => {
      tabs.k.unconfirmed = true;
      return null;
    };
    await run();
    expect(lines).toEqual(["k kept: a sent prompt has not run yet"]);
    expect(closed).toEqual([]);
  });

  it("closes nothing in the first check after a sleep", async () => {
    const { run, tabs, closed, clock, resumed } = setup({
      k: { idleMs: 0 },
    });
    await run();
    clock.now += WAKE_GAP_MS;
    await run();
    expect(resumed).not.toHaveBeenCalled();
    tabs.k.idleMs = 60 * MIN;
    clock.now += WAKE_GAP_MS + 1;
    await run();
    expect(resumed).toHaveBeenCalledTimes(1);
    expect(closed).toEqual([]);
  });

  it("never overlaps two checks, and a slow one does not read as sleep", async () => {
    let finishGit: () => void = () => undefined;
    const { run, closed, gitChecked, clock, resumed } = setup({
      k: {
        idleMs: 60 * MIN,
        keepsWork: () =>
          new Promise((resolve) => (finishGit = () => resolve(null))),
      },
    });
    const first = run();
    clock.now += WAKE_GAP_MS;
    await run();
    expect(gitChecked).toEqual(["k"]);
    finishGit();
    await first;
    expect(closed).toEqual(["k"]);
    clock.now += WAKE_GAP_MS;
    const third = run();
    finishGit();
    await third;
    expect(gitChecked).toEqual(["k", "k"]);
    expect(resumed).not.toHaveBeenCalled();
  });

  it("goes on to the other tabs when one check fails", async () => {
    const { run, lines } = setup({
      a: {
        idleMs: 60 * MIN,
        keepsWork: async () => {
          throw new Error("git gone");
        },
      },
      b: { idleMs: 60 * MIN },
    });
    await run();
    expect(lines).toEqual(["a kept: check failed: git gone", "b closed"]);
  });
});

describe("createIdleClose with a helper tab", () => {
  // the helper's own check runs too, so assertions look at the parent
  const withPeer = (peer: Partial<Tab>) =>
    setup({
      k: { idleMs: 60 * MIN },
      p: { idleMs: 60 * MIN, peerOf: "k", ...peer },
    });

  it("keeps the parent of a helper used 2 minutes ago, with no git check", async () => {
    const { run, closed, lines, gitChecked } = withPeer({ idleMs: 2 * MIN });
    await run();
    expect(lines).toEqual(["k kept: its helper tab p is still in use"]);
    expect(gitChecked).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("keeps the parent of a helper whose prompt has not run", async () => {
    const { run, closed, lines, gitChecked } = withPeer({ unconfirmed: true });
    await run();
    expect(lines).toContain(
      "k kept: its helper tab p: a sent prompt has not run yet",
    );
    expect(gitChecked).toEqual([]);
    expect(closed).toEqual([]);
  });

  it("keeps the parent of a helper that holds work", async () => {
    const { run, closed, lines } = withPeer({
      keepsWork: async () => "uncommitted changes",
    });
    await run();
    expect(lines).toContain("k kept: its helper tab p: uncommitted changes");
    expect(closed).toEqual([]);
  });

  it("keeps the parent of a helper used during the git check", async () => {
    const { run, tabs, closed, lines } = withPeer({});
    tabs.p.keepsWork = async () => {
      tabs.p.idleMs = 0;
      return null;
    };
    await run();
    expect(lines).toEqual(["k kept: its helper tab p is still in use"]);
    expect(closed).toEqual([]);
  });

  it("closes the parent of an idle, clean helper", async () => {
    const { run, closed } = withPeer({});
    await run();
    expect(closed).toContain("k");
  });
});

describe("createIdleClose and slow git", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up on a hung git check and goes on to the next tab", async () => {
    vi.useFakeTimers();
    const { run, closed, lines } = setup({
      a: { idleMs: 60 * MIN, keepsWork: () => new Promise(() => undefined) },
      b: { idleMs: 60 * MIN },
    });
    const done = run();
    await vi.advanceTimersByTimeAsync(GIT_CHECK_LIMIT_MS - 1);
    expect(lines).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(lines).toEqual([
      "a kept: check failed: git check timed out",
      "b closed",
    ]);
    expect(closed).toEqual(["b"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["finds nothing", async () => null],
    ["finds work", async () => "uncommitted changes"],
    [
      "fails",
      async () => {
        throw new Error("git gone");
      },
    ],
  ])(
    "ends the round when the PC slept during a git check that %s",
    async (_name, result) => {
      const { run, tabs, closed, lines, gitChecked, clock, resumed } = setup({
        a: { idleMs: 60 * MIN },
        b: { idleMs: 60 * MIN },
      });
      tabs.a.keepsWork = async () => {
        clock.now += WAKE_GAP_MS + 1;
        return result();
      };
      await run();
      expect(gitChecked).toEqual(["a"]);
      expect(closed).toEqual([]);
      expect(lines).toEqual([]);
      await run();
      expect(resumed).toHaveBeenCalledTimes(1);
      expect(closed).toEqual([]);
    },
  );
});

describe("IDLE_CLOSE_MS", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("defaults to 60 minutes", async () => {
    vi.stubEnv("JARVIS_IDLE_CLOSE_MS", "");
    vi.resetModules();
    const { IDLE_CLOSE_MS } = await import("../../src/main/idle-close");
    expect(IDLE_CLOSE_MS).toBe(3_600_000);
  });
});

function session(key: string): SessionInfo {
  return { key, workspaceId: "w", label: key, cwd: "/w", worktree: false };
}

function workspace(isSelf: boolean): Workspace {
  return { id: "w", isSelf } as Workspace;
}

describe("idleCloseKeys", () => {
  it("offers every session of a project workspace", () => {
    expect(
      idleCloseKeys(
        [workspace(false)],
        () => [session("a"), session("b")],
        () => true,
      ),
    ).toEqual(["a", "b"]);
  });

  it("skips a session with no terminal", () => {
    expect(
      idleCloseKeys(
        [workspace(false)],
        () => [session("a"), session("b")],
        (key) => key === "b",
      ),
    ).toEqual(["b"]);
  });

  it("never offers the main agent's sessions", () => {
    expect(
      idleCloseKeys(
        [workspace(true)],
        () => [session("a")],
        () => true,
      ),
    ).toEqual([]);
  });
});

describe("openPeersOf", () => {
  it("matches the opener's label and skips a peer with no terminal", () => {
    const opener = { ...session("w#1"), label: "1" };
    const peers = [
      { ...session("w#1-spec"), peerOf: "1" },
      { ...session("w#1-crashed"), peerOf: "1" },
      { ...session("w#2-spec"), peerOf: "2" },
    ];
    expect(
      openPeersOf(
        opener,
        () => [opener, ...peers],
        (key) => key !== "w#1-crashed",
      ),
    ).toEqual(["w#1-spec"]);
  });
});
