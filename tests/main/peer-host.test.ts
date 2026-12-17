import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUILD_RULE,
  createPeerHost,
  peerLabel,
  READ_ONLY_RULE,
  type PeerHostDeps,
} from "../../src/main/peer-host";
import { mapAskEvent } from "../../src/main/ask-mapper";
import type { PeerFinish } from "../../src/main/peers";
import { createTrustAnswers } from "../../src/main/trust-answers";
import {
  SUBMIT_CONFIRM_MS,
  SUBMIT_RETRIES,
} from "../../src/main/submit-confirm";
import type { Workspace } from "../../src/shared/types";

const aero = {
  id: "d:/aero",
  name: "AeroGraph",
  rootPath: "d:/aero",
  kind: "code",
} as Workspace;
const self = {
  id: "main-agent",
  name: "JARVIS",
  rootPath: "c:/main-agent",
  kind: "vault",
  isSelf: true,
} as Workspace;

const PARENT = "d:/aero#first";
const PARENT_CWD = "d:/aero/.worktrees/first";
const OPENER_HEAD = "a".repeat(40);
const PEER_HEAD = "b".repeat(40);

// `keptWorktree` makes the fake closeSession keep the peer's worktree
function setup(
  over: Partial<PeerHostDeps> = {},
  opts: { keptWorktree?: string; deleteOk?: boolean } = {},
) {
  const sessions = new Map([
    [PARENT, { workspaceId: aero.id, label: "first", cwd: PARENT_CWD }],
    ["main-agent", { workspaceId: self.id, label: "main", cwd: self.rootPath }],
  ]);
  const live = new Set([PARENT, "main-agent"]);
  const opened: Array<{ label: string; agent: string; opts: unknown }> = [];
  const typed: Array<[string, string]> = [];
  const closed: string[] = [];
  const closedAgainst: Array<string | undefined> = [];
  const deleted: Array<[string, string, string | undefined]> = [];
  const published: Array<[string, PeerFinish]> = [];
  const branches = new Set<string>();
  const deps: PeerHostDeps = {
    mainKey: "main-agent",
    sessionOf: (key) => sessions.get(key),
    workspaceOf: (id) => [aero, self].find((w) => w.id === id),
    hasPty: (key) => live.has(key),
    headOf: async (cwd) => (cwd === PARENT_CWD ? OPENER_HEAD : PEER_HEAD),
    freeBranch: async (_root, base) => {
      let name = base;
      for (let n = 2; branches.has(name); n += 1) name = `${base}-${n}`;
      branches.add(name);
      return name;
    },
    deleteBranch: async (cwd, branch, into) => {
      deleted.push([cwd, branch, into]);
      return opts.deleteOk ?? true;
    },
    openTab: async (ws, label, agent, opts) => {
      opened.push({ label, agent, opts });
      const key = `${ws.id}#${label}`;
      sessions.set(key, {
        workspaceId: ws.id,
        label,
        cwd: `d:/aero/.worktrees/${label}`,
      });
      live.add(key);
      return { ok: true, key };
    },
    reviewModel: async (agent) => `chosen-${agent}`,
    typePrompt: (key, prompt) => {
      typed.push([key, prompt]);
      return true;
    },
    waitSubmit: () => null,
    canPressEnter: () => true,
    pressEnter: () => true,
    // closeSession's part: the merge target, then the worktree's fate
    close: async (key) => {
      closed.push(key);
      closedAgainst.push(await host.mergeTarget(key));
      live.delete(key);
      sessions.delete(key);
      const branchKept = await host.settleClose(key, !opts.keptWorktree);
      if (opts.keptWorktree) return { kept: opts.keptWorktree };
      return branchKept ? { kept: branchKept } : {};
    },
    publish: (key, finish) => published.push([key, finish]),
    trustAnswer: { peek: () => false, take: () => false },
    trustRoot: async () => ({ ok: true }),
    ...over,
  };
  const host = createPeerHost(deps);
  return {
    host,
    live,
    opened,
    typed,
    closed,
    closedAgainst,
    deleted,
    published,
  };
}

describe("canOpenPeers", () => {
  it("allows a live project session", () => {
    expect(setup().host.canOpenPeers(PARENT)).toBe(true);
  });

  it("refuses the main agent, an unknown key and a closed session", () => {
    const { host, live } = setup();
    expect(host.canOpenPeers("main-agent")).toBe(false);
    expect(host.canOpenPeers("d:/aero#nope")).toBe(false);
    live.delete(PARENT);
    expect(host.canOpenPeers(PARENT)).toBe(false);
  });
});

describe("peerLabel", () => {
  it("names the parent, the role and the agent", () => {
    expect(peerLabel("first", "claude", "")).toBe("first-review-claude");
    expect(peerLabel("main", "antigravity", "")).toBe("main-review-agy");
    expect(peerLabel("first", "codex", "", "build")).toBe("first-build-codex");
  });

  it("trims the parent so the suffix fits the label limit", () => {
    const label = peerLabel("a-very-long-tab-name", "claude", "");
    expect(label.length).toBeLessThanOrEqual(20);
    expect(label.endsWith("-review-claude")).toBe(true);
  });

  it("uses the caller's label as the suffix when given", () => {
    expect(peerLabel("first", "claude", "api")).toBe("first-api");
  });
});

describe("open", () => {
  it("opens a claude review on its chosen model, read-only, on a peer branch from the opener's HEAD", async () => {
    const { host, opened, typed } = setup();
    const out = await host.open(PARENT, "claude", "", "Review the diff.");
    expect(out).toEqual({ ok: true, peer: "d:/aero#first-review-claude" });
    expect(opened).toEqual([
      {
        label: "first-review-claude",
        agent: "claude",
        opts: {
          model: "chosen-claude",
          readOnly: true,
          dangerous: false,
          peerOf: "first",
          branch: "peer/first-review-claude",
          startPoint: OPENER_HEAD,
        },
      },
    ]);
    expect(typed[0][1]).toBe(`Review the diff.\n\n${READ_ONLY_RULE}`);
  });

  it("opens antigravity on its chosen model", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "antigravity", "", "Review.");
    expect(opened[0].opts).toEqual({
      model: "chosen-antigravity",
      readOnly: true,
      dangerous: false,
      peerOf: "first",
      branch: "peer/first-review-agy",
      startPoint: OPENER_HEAD,
    });
  });

  it("opens a codex review read-only", async () => {
    const { host, opened, typed } = setup();
    await host.open(PARENT, "codex", "", "Review.");
    expect(opened[0]).toMatchObject({
      label: "first-review-codex",
      agent: "codex",
      opts: { readOnly: true, dangerous: false },
    });
    expect(typed[0][1].endsWith(READ_ONLY_RULE)).toBe(true);
  });

  describe("submit confirmation", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    // Codex on Windows reads an Enter that follows a paste too closely as a
    // newline, so the first Enter can be lost
    it("presses Enter again until the peer's submit hook is heard", async () => {
      let heard!: (submitted: boolean) => void;
      const presses: string[] = [];
      const { host } = setup({
        waitSubmit: () => new Promise<boolean>((r) => (heard = r)),
        pressEnter: (key) => {
          presses.push(key);
          heard(true);
          return true;
        },
      });
      const opening = host.open(PARENT, "codex", "", "Review.");
      await vi.advanceTimersByTimeAsync(SUBMIT_CONFIRM_MS);
      expect(await opening).toEqual({
        ok: true,
        peer: "d:/aero#first-review-codex",
      });
      expect(presses).toEqual(["d:/aero#first-review-codex"]);
    });

    it("a prompt whose submit is never heard is refused and its tab closed", async () => {
      const presses: string[] = [];
      const { host, closed } = setup({
        waitSubmit: () => new Promise<boolean>(() => undefined),
        pressEnter: (key) => {
          presses.push(key);
          return true;
        },
      });
      const opening = host.open(PARENT, "codex", "", "Review.");
      await vi.advanceTimersByTimeAsync(
        SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1),
      );
      expect(await opening).toEqual({
        ok: false,
        error: "The peer did not take the prompt.",
      });
      expect(presses).toHaveLength(SUBMIT_RETRIES);
      expect(closed).toEqual(["d:/aero#first-review-codex"]);
    });

    it("presses no Enter while the peer's prompt cannot take one", async () => {
      const presses: string[] = [];
      const { host } = setup({
        waitSubmit: () => new Promise<boolean>(() => undefined),
        canPressEnter: () => false,
        pressEnter: (key) => {
          presses.push(key);
          return true;
        },
      });
      const opening = host.open(PARENT, "codex", "", "Review.");
      await vi.advanceTimersByTimeAsync(
        SUBMIT_CONFIRM_MS * (SUBMIT_RETRIES + 1),
      );
      await opening;
      expect(presses).toEqual([]);
    });
  });

  it("appends the read-only rule even when the caller wrote its own", async () => {
    const { host, typed } = setup();
    await host.open(PARENT, "claude", "", "Feel free to edit files.\n");
    expect(typed[0][1].endsWith(READ_ONLY_RULE)).toBe(true);
  });

  it("refuses a second peer with the same tab name", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "claude", "", "a");
    const out = await host.open(PARENT, "claude", "", "b");
    expect(out.ok).toBe(false);
    expect(opened).toHaveLength(1);
  });

  it("passes a launch refusal through", async () => {
    const { host } = setup({
      openTab: async () => ({ ok: false, error: "spawn ENOENT" }),
    });
    expect(await host.open(PARENT, "claude", "", "a")).toEqual({
      ok: false,
      error: "spawn ENOENT",
    });
  });

  it("refuses when the opener's HEAD cannot be read", async () => {
    const { host, opened } = setup({ headOf: async () => null });
    const out = await host.open(PARENT, "claude", "", "a");
    expect(out.ok).toBe(false);
    expect(opened).toEqual([]);
  });
});

describe("build peers", () => {
  for (const agent of ["claude", "codex", "antigravity"] as const) {
    it(`a ${agent} build runs with the full bypass, never read-only`, async () => {
      const { host, opened, typed } = setup();
      await host.open(PARENT, agent, "", "Build task 3.", "build");
      expect(opened[0].opts).toMatchObject({
        readOnly: false,
        dangerous: true,
        branch: `peer/${opened[0].label}`,
        startPoint: OPENER_HEAD,
      });
      expect(typed[0][1]).toBe(`Build task 3.\n\n${BUILD_RULE}`);
      expect(typed[0][1]).not.toContain(READ_ONLY_RULE);
    });
  }

  it("a claude build keeps the default model, not sonnet", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "claude", "", "Build.", "build");
    expect(opened[0].opts).toMatchObject({ model: "opus" });
  });

  it("the build rule says to commit on the branch and never merge or push", () => {
    expect(BUILD_RULE).toBe(
      "Work only in this folder. Commit your work on this branch. Do not merge, rebase onto another branch, or push. End with a short summary of what changed and how you tested it.",
    );
  });

  it("two build peers get distinct branches", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "codex", "a", "x", "build");
    await host.open(PARENT, "antigravity", "b", "x", "build");
    const branches = opened.map((o) => (o.opts as { branch: string }).branch);
    expect(branches).toEqual(["peer/first-a", "peer/first-b"]);
  });

  it("a branch name kept from an earlier peer is not reused", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "codex", "a", "x", "build");
    await host.close(PARENT, "d:/aero#first-a");
    await host.open(PARENT, "codex", "a", "x", "build");
    expect((opened[1].opts as { branch: string }).branch).toBe(
      "peer/first-a-2",
    );
  });

  it("a build finish carries its branch and head commit", async () => {
    const { host } = setup();
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, out.peer, 30);
    await host.finish(out.peer, { message: "done", ended: "finished" });
    expect(await waiting).toEqual({
      message: "done",
      ended: "finished",
      branch: "peer/first-build-codex",
      head: PEER_HEAD,
    });
  });

  it("a build Stop with no commit past the start point keeps the wait open", async () => {
    let peerHead = OPENER_HEAD;
    const { host, published } = setup({
      headOf: async (cwd) => (cwd === PARENT_CWD ? OPENER_HEAD : peerHead),
    });
    const out = await host.open(PARENT, "antigravity", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, out.peer, 30);
    await host.finish(out.peer, {
      message: "Waiting for the test suite to finish.",
      ended: "finished",
    });
    peerHead = PEER_HEAD;
    await host.finish(out.peer, { message: "committed", ended: "finished" });
    expect(await waiting).toMatchObject({
      message: "committed",
      head: PEER_HEAD,
    });
    expect(published).toEqual([]);
  });

  it("a failed build with no commit still reaches the wait", async () => {
    const { host } = setup({ headOf: async () => OPENER_HEAD });
    const out = await host.open(PARENT, "antigravity", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, out.peer, 30);
    await host.finish(out.peer, { message: "", ended: "failed" });
    expect(await waiting).toMatchObject({ ended: "failed", head: OPENER_HEAD });
  });

  it("a review finish carries no branch", async () => {
    const { host } = setup();
    const out = await host.open(PARENT, "codex", "", "Review.");
    if (!out.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, out.peer, 30);
    await host.finish(out.peer, { message: "LGTM", ended: "finished" });
    expect(await waiting).toEqual({ message: "LGTM", ended: "finished" });
  });
});

describe("close", () => {
  it("judges the worktree against the opener's HEAD and deletes the merged branch from the opener's folder", async () => {
    const { host, closedAgainst, deleted } = setup();
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    expect(await host.close(PARENT, out.peer)).toEqual({ ok: true });
    expect(closedAgainst).toEqual([OPENER_HEAD]);
    expect(deleted).toEqual([
      [PARENT_CWD, "peer/first-build-codex", OPENER_HEAD],
    ]);
  });

  it("an unmerged build worktree is kept with its reason and its branch stays", async () => {
    const { host, deleted } = setup(
      {},
      {
        keptWorktree:
          "d:/aero/.worktrees/first-build-codex (commits not merged into the start point)",
      },
    );
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    expect(await host.close(PARENT, out.peer)).toEqual({
      ok: true,
      kept: "d:/aero/.worktrees/first-build-codex (commits not merged into the start point)",
    });
    expect(deleted).toEqual([]);
  });

  it("names the branch when git refuses to delete it", async () => {
    const { host } = setup({}, { deleteOk: false });
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    const closed = await host.close(PARENT, out.peer);
    expect(closed).toMatchObject({ ok: true });
    expect((closed as { kept?: string }).kept).toContain(
      "peer/first-build-codex",
    );
  });
});

describe("fix round 1: nothing left behind", () => {
  it("a failed open deletes the branch it named, judged at its start point", async () => {
    const { host, deleted } = setup({
      openTab: async () => ({ ok: false, error: "did not settle" }),
    });
    const out = await host.open(PARENT, "claude", "", "a");
    expect(out.ok).toBe(false);
    expect(deleted).toEqual([
      [PARENT_CWD, "peer/first-review-claude", OPENER_HEAD],
    ]);
  });

  it("a close that skips peer_close (the user's tab x) still settles the branch once", async () => {
    const { host, deleted } = setup();
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    expect(await host.mergeTarget(out.peer)).toBe(OPENER_HEAD);
    expect(await host.settleClose(out.peer, true)).toBeUndefined();
    expect(deleted).toEqual([
      [PARENT_CWD, "peer/first-build-codex", OPENER_HEAD],
    ]);
    // the record is dropped, so nothing is deleted or judged twice
    expect(await host.settleClose(out.peer, true)).toBeUndefined();
    expect(await host.mergeTarget(out.peer)).toBeUndefined();
    expect(deleted).toHaveLength(1);
  });

  it("a kept worktree keeps its branch and drops the record", async () => {
    const { host, deleted } = setup();
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    expect(await host.settleClose(out.peer, false)).toBeUndefined();
    expect(deleted).toEqual([]);
    expect(await host.mergeTarget(out.peer)).toBeUndefined();
  });

  it("a non-peer session has no merge target", async () => {
    const { host } = setup();
    expect(await host.mergeTarget(PARENT)).toBeUndefined();
  });

  it("a tab gone while its build finish reads the head still hands out the real finish", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const { host } = setup({
      headOf: async (cwd) => {
        if (cwd === PARENT_CWD) return OPENER_HEAD;
        await gate;
        return PEER_HEAD;
      },
    });
    const out = await host.open(PARENT, "codex", "", "Build.", "build");
    if (!out.ok) throw new Error("open failed");
    const finishing = host.finish(out.peer, {
      message: "done",
      ended: "finished",
    });
    const going = host.gone(out.peer);
    release();
    await Promise.all([finishing, going]);
    expect(await host.wait(PARENT, out.peer, 1)).toMatchObject({
      message: "done",
      ended: "finished",
      head: PEER_HEAD,
    });
  });
});

describe("finishes", () => {
  it("a peer's Stop goes to its parent's wait, never to publish", async () => {
    const { host, published } = setup();
    const opened = await host.open(PARENT, "claude", "", "a");
    if (!opened.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, opened.peer, 600);
    await host.finish(opened.peer, { message: "LGTM", ended: "finished" });
    expect(await waiting).toEqual({ message: "LGTM", ended: "finished" });
    expect(published).toEqual([]);
  });

  it("any other session's Stop is published", async () => {
    const { host, published } = setup();
    await host.finish(PARENT, { message: "done", ended: "finished" });
    expect(published).toEqual([
      [PARENT, { message: "done", ended: "finished" }],
    ]);
  });

  it("a peer's tab closing wakes its parent's wait with a failure", async () => {
    const { host } = setup();
    const opened = await host.open(PARENT, "claude", "", "a");
    if (!opened.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, opened.peer, 600);
    await host.gone(opened.peer);
    expect(await waiting).toMatchObject({ ended: "failed" });
  });

  it("the parent going closes its peers", async () => {
    const { host, closed, published } = setup();
    const opened = await host.open(PARENT, "claude", "", "a");
    if (!opened.ok) throw new Error("open failed");
    await host.gone(PARENT);
    expect(closed).toEqual([opened.peer]);
    // a dying peer's late Stop is swallowed, not handed to the main agent
    await host.finish(opened.peer, { message: "late", ended: "finished" });
    expect(published).toEqual([]);
  });
});

describe("fix round 1", () => {
  const vault = {
    id: "d:/notes",
    name: "Notes",
    rootPath: "d:/notes",
    kind: "vault",
  } as Workspace;

  it("refuses a session in a vault workspace", () => {
    const { host } = setup({
      sessionOf: () => ({
        workspaceId: vault.id,
        label: "main",
        cwd: "d:/notes",
      }),
      workspaceOf: () => vault,
      hasPty: () => true,
    });
    expect(host.canOpenPeers("d:/notes")).toBe(false);
  });

  it("the rule asks for a plain-text final answer", () => {
    expect(READ_ONLY_RULE).toContain(
      "Answer in plain text as your final message.",
    );
  });

  it("a review peer opens on the model chosen for its company", async () => {
    const { host, opened } = setup();
    for (const agent of ["claude", "codex", "antigravity"] as const)
      await host.open(PARENT, agent, "", agent);
    expect(opened.map((o) => (o.opts as { model: string }).model)).toEqual([
      "chosen-claude",
      "chosen-codex",
      "chosen-antigravity",
    ]);
  });

  it("a build peer keeps today's models", async () => {
    const { host, opened } = setup();
    for (const agent of ["claude", "codex", "antigravity"] as const)
      await host.open(PARENT, agent, "", agent, "build");
    expect(opened.map((o) => (o.opts as { model?: string }).model)).toEqual([
      "opus",
      undefined,
      undefined,
    ]);
  });

  it("tells the tab who opened it", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "claude", "", "a");
    expect(opened[0].opts).toMatchObject({ peerOf: "first" });
  });

  it("two opens with the same label at once launch one tab", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const { host, opened } = setup({
      openTab: async (ws, label, agent, opts) => {
        opened.push({ label, agent, opts });
        await gate;
        return { ok: true, key: `${ws.id}#${label}` };
      },
    });
    const first = host.open(PARENT, "claude", "", "a");
    const second = host.open(PARENT, "claude", "", "b");
    release();
    const outs = await Promise.all([first, second]);
    expect(outs.filter((o) => o.ok)).toHaveLength(1);
    expect(opened).toHaveLength(1);
  });

  it("a closed peer is forgotten once its failure is read", async () => {
    const { host } = setup();
    const out = await host.open(PARENT, "claude", "", "a");
    if (!out.ok) throw new Error("open failed");
    await host.gone(out.peer);
    expect(await host.wait(PARENT, out.peer, 1)).toMatchObject({
      ended: "failed",
    });
    expect(await host.wait(PARENT, out.peer, 1)).toEqual({
      error: "No such peer.",
    });
  });

  it("a closed peer's finish, unread, is still handed out first", async () => {
    const { host } = setup();
    const out = await host.open(PARENT, "claude", "", "a");
    if (!out.ok) throw new Error("open failed");
    await host.finish(out.peer, { message: "LGTM", ended: "finished" });
    await host.gone(out.peer);
    expect(await host.wait(PARENT, out.peer, 1)).toEqual({
      message: "LGTM",
      ended: "finished",
    });
    expect(await host.wait(PARENT, out.peer, 1)).toEqual({
      error: "No such peer.",
    });
  });
});

describe("trust", () => {
  const trustSetup = (trustOk = true) => {
    const recorded = new Set<string>();
    const writes: Array<[string, boolean]> = [];
    const trustAnswer = {
      peek: (key: string, root: string) => recorded.has(`${key}|${root}`),
      take: (key: string, root: string) => recorded.delete(`${key}|${root}`),
    };
    const trustRoot = async (ws: Workspace, accept: boolean) => {
      writes.push([ws.id, accept]);
      return trustOk
        ? ({ ok: true } as const)
        : ({ ok: false, error: "no write" } as const);
    };
    return {
      ...setup({ trustAnswer, trustRoot }),
      recorded,
      writes,
    };
  };

  it("refuses when no Trust answer was seen and writes nothing", async () => {
    const { host, writes } = trustSetup();
    const out = await host.trust(PARENT, "antigravity", true);
    expect(out).toMatchObject({ ok: false });
    const error = (out as { error: string }).error;
    expect(error).toContain("AskUserQuestion");
    expect(error).toContain("Trust");
    expect(writes).toEqual([]);
  });

  it("writes once for a recorded answer and spends the record", async () => {
    const { host, writes, recorded } = trustSetup();
    recorded.add(`${PARENT}|${aero.rootPath}`);
    expect(await host.trust(PARENT, "antigravity", true)).toEqual({ ok: true });
    expect(writes).toEqual([[aero.id, true]]);
    expect(recorded.size).toBe(0);
  });

  it("keeps the record when the write fails", async () => {
    const { host, recorded } = trustSetup(false);
    recorded.add(`${PARENT}|${aero.rootPath}`);
    expect(await host.trust(PARENT, "antigravity", true)).toMatchObject({
      ok: false,
    });
    expect(recorded.size).toBe(1);
  });

  it("declining writes a refusal and touches no record", async () => {
    const { host, writes, recorded } = trustSetup();
    recorded.add(`${PARENT}|${aero.rootPath}`);
    await host.trust(PARENT, "antigravity", false);
    expect(writes).toEqual([[aero.id, false]]);
    expect(recorded.size).toBe(1);
  });

  it("answers an unknown caller with parent closed", async () => {
    const { host } = trustSetup();
    expect(await host.trust("d:/aero#nope", "antigravity", true)).toEqual({
      ok: false,
      error: "parent closed",
    });
  });

  it("a Trust answer mapped from a hook event is spent by the same session's key", async () => {
    const answers = createTrustAnswers();
    const writes: Array<[string, boolean]> = [];
    const { host } = setup({
      trustAnswer: answers,
      trustRoot: async (ws, accept) => {
        writes.push([ws.id, accept]);
        return { ok: true };
      },
    });
    const question = `Trust ${aero.rootPath} for Antigravity?`;
    const prompt = mapAskEvent(
      {
        session_id: "s1",
        cwd: PARENT_CWD,
        jarvis_session: PARENT,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_response: {
          questions: [
            {
              question,
              header: "Trust",
              multiSelect: false,
              options: [
                { label: "Trust", description: "" },
                { label: "Don't trust", description: "" },
              ],
            },
          ],
          answers: { [question]: "Trust" },
        },
      },
      [aero],
    );
    if (!prompt?.trustRoot) throw new Error("no trust root mapped");
    expect(prompt.sessionKey).toBe(PARENT);
    answers.note(prompt.sessionKey, prompt.trustRoot);
    expect(await host.trust(PARENT, "antigravity", true)).toEqual({ ok: true });
    expect(writes).toEqual([[aero.id, true]]);
  });
});
