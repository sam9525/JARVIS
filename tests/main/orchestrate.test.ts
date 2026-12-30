import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createOrchestrator,
  CLOSE_QUIET_MS,
  MAX_SAY,
  MODEL_CONFIRM_MS,
  OUTPUT_REFUSAL,
  QUEUE_MAX,
  QUIET_MS,
  sendPayload,
  submitPrompt,
  type TabOptions,
} from "../../src/main/orchestrate";
import { reconcileWorkspaces } from "../../src/main/workspace-reconcile";
import { freeLabel } from "../../src/shared/session-key";
import type { Finish } from "../../src/main/orchestrate";
import type { ClosedSession } from "../../src/main/closed-sessions";
import type { AskPrompt } from "../../src/main/ask-mapper";
import type { TrustWrite } from "../../src/main/agents/antigravity-trust-root";
import {
  createReadyGate,
  type ReadyState,
} from "../../src/main/agents/ready-gate";
import type {
  AgentId,
  SessionStatus,
  Workspace,
  WorkspaceStatus,
  StatusKind,
} from "../../src/shared/types";

const PASTED = (body: string) => "\x1b[200~" + body + "\x1b[201~";

const workspaces: Workspace[] = [
  {
    id: "d:/jarvis",
    name: "JARVIS",
    rootPath: "D:\\jarvis",
    kind: "code",
    sourceId: "gitnexus",
    isSelf: true,
  },
  {
    id: "d:/aero",
    name: "AeroGraph",
    rootPath: "D:\\aero",
    kind: "code",
    sourceId: "gitnexus",
  },
  {
    id: "d:/fin",
    name: "FinPulse",
    rootPath: "D:\\fin",
    kind: "code",
    sourceId: "gitnexus",
  },
  {
    id: "d:/vault",
    name: "Obsidian-vault",
    rootPath: "D:\\vault",
    kind: "vault",
    sourceId: "vault",
  },
];

// a code workspace flagged as the Scratch folder; kept out of the default list
const scratchWorkspace: Workspace = {
  ...workspaces[1],
  id: "d:/scratch",
  name: "Scratch",
  isScratch: true,
};

interface Sess {
  key: string;
  workspaceId: string;
  label: string;
  cwd: string;
  worktree: boolean;
  agent?: AgentId;
  peerOf?: string;
  model?: string;
  dangerous?: boolean;
  readOnly?: boolean;
}

const mainOf = (id: string): Sess => {
  const ws = [...workspaces, scratchWorkspace].find(
    (w) => w.id === id,
  ) as Workspace;
  return {
    key: id,
    workspaceId: id,
    label: "main",
    cwd: ws.rootPath,
    worktree: false,
  };
};

const worktreeOf = (id: string, label: string): Sess => {
  const ws = [...workspaces, scratchWorkspace].find(
    (w) => w.id === id,
  ) as Workspace;
  return {
    key: `${id}#${label}`,
    workspaceId: id,
    label,
    cwd: `${ws.rootPath}\\.worktrees\\${label}`,
    worktree: true,
  };
};

const sessionRow = (over: Partial<SessionStatus>): SessionStatus => ({
  key: "d:/aero",
  label: "main",
  kind: "idle",
  live: true,
  call: "",
  since: 0,
  worktree: false,
  ...over,
});

const status = (over: Partial<WorkspaceStatus>): WorkspaceStatus => ({
  workspaceId: "d:/aero",
  kind: "working",
  call: "Edit(vite.config.ts)",
  since: 0,
  reads: 0,
  edits: 0,
  sessions: [],
  ...over,
});

function setup(
  over: {
    statuses?: WorkspaceStatus[];
    sessions?: Sess[]; // registered sessions; live unless listed in `dead`
    dead?: string[]; // registered keys whose PTY has exited
    writeFails?: boolean; // PTY died between the probe and the write
    sayFails?: boolean; // no renderer window listening
    voiceOff?: boolean; // the renderer's mic is off
    previewFails?: boolean; // no renderer window listening
    launchFails?: boolean; // spawn threw — no claude on PATH
    launchError?: string; // the failed launch's error; "spawn ENOENT" if unset
    trusted?: boolean | null; // ~/.claude.json's answer for every folder
    exitsOnKeys?: boolean; // the session exits while JARVIS waits on it
    settles?: boolean; // waitQuiet's result; false = the deadline passed
    quiet?: () => Promise<boolean> | undefined; // overrides waitQuiet's result
    commandFinishes?: boolean | Promise<boolean>; // waitCommand's result
    outputAgoMs?: number; // msSinceOutput's answer; Infinity = no output seen
    outputAgo?: () => number; // overrides outputAgoMs
    started?: "now" | "never" | "gone" | "closed" | (() => Promise<boolean>); // waitStarted's answer; unset = "now"
    kept?: string; // the folder close leaves on disk
    damaged?: string; // the link target the removal emptied
    workspaces?: Workspace[]; // the registry; defaults to the module's list
    pendingInput?: string[]; // keys whose terminal holds text the user typed
    drafts?: string[]; // keys whose session screen input holds a draft
    closedSessions?: ClosedSession[]; // resumable closes, every workspace
    resumeMenu?: boolean; // resumeMenuLikely's answer
    readyStates?: Record<string, ReadyState>; // Codex sessions' gate states
    agentTrusted?: boolean | null; // an agent's own trust list; null = it has none
    agentTrustedFor?: (cwd: string) => boolean | null; // per-folder answer, wins over agentTrusted
    trustWrite?: TrustWrite | null; // trustRoot's answer; null = the agent keeps no list
    closeFails?: boolean; // close answers ok: false and leaves the session live
    initialQueue?: Finish[]; // finishes saved by the last run
    submits?: "never" | "now" | "afterRetry"; // waitSubmit's answer; unset = null
    statusKind?: StatusKind; // session "2"'s status in `statuses`
    maxTabs?: number; // the tab limit; unset = 10
  } = {},
) {
  const writes: Array<[string, string]> = [];
  const attempted: string[] = []; // every write, delivered or not
  const delegated: Array<[string, string]> = [];
  const said: string[] = [];
  const previewed: string[] = [];
  const nudges: Array<[string, string]> = [];
  const named: Array<[string, string]> = [];
  const namedAtWrites: number[] = [];
  const launched: Array<[string, string | undefined]> = [];
  const resumedIds: Array<string | undefined> = [];
  const launchedAgents: Array<AgentId | undefined> = [];
  const launchedTabs: Array<TabOptions | undefined> = [];
  const launchedModels: Array<string | undefined> = [];
  const launchedUnique: Array<boolean | undefined> = [];
  const closed: string[] = [];
  const closedAgainst: Array<string | undefined> = [];
  const trustChecked: string[] = [];
  const agentTrustChecked: Array<[AgentId | undefined, string]> = [];
  const agentTrustLaunches: Array<{ dangerous: boolean; readOnly: boolean }> =
    [];
  const trustRoots: Array<[AgentId | undefined, string]> = [];
  const delivered: string[] = [];
  const asked: AskPrompt[] = [];
  const saves: Finish[][] = [];
  const commandWaits: Array<[string, string]> = [];
  const startWaits: string[] = [];
  const statuses: WorkspaceStatus[] =
    over.statuses ??
    (over.statusKind
      ? [
          status({
            sessions: [
              sessionRow({
                key: "d:/aero#2",
                label: "2",
                kind: over.statusKind,
                worktree: true,
              }),
            ],
          }),
        ]
      : []);
  const crWrites = new Map<string, number>();
  const retryResolvers = new Map<string, () => void>();
  const registered: Sess[] = [...(over.sessions ?? [mainOf("d:/aero")])];
  const live = new Set(
    registered.map((s) => s.key).filter((k) => !over.dead?.includes(k)),
  );
  const orch = createOrchestrator({
    getWorkspaces: () => over.workspaces ?? workspaces,
    snapshot: () => statuses,
    sessionsOf: (id) => registered.filter((s) => s.workspaceId === id),
    hasPty: (key) => live.has(key),
    hasPendingInput: (key) => over.pendingInput?.includes(key) ?? false,
    hasDraft: (key) => over.drafts?.includes(key) ?? false,
    write: (key, data) => {
      attempted.push(data);
      if (over.writeFails) return false;
      writes.push([key, data]);
      if (data === "\r") {
        const count = (crWrites.get(key) ?? 0) + 1;
        crWrites.set(key, count);
        if (count === 2) retryResolvers.get(key)?.();
      }
      return true;
    },
    markDelegated: (key, by) => {
      delegated.push([key, by]);
    },
    nameSession: (key, word) => {
      // the write count pins that naming precedes the wait marker
      named.push([key, word]);
      namedAtWrites.push(writes.length);
    },
    say: (text: string) => {
      if (over.sayFails) return false;
      said.push(text);
      return true;
    },
    voiceOn: () => !over.voiceOff,
    previewPath: (path: string) => {
      if (over.previewFails) return false;
      previewed.push(path);
      return true;
    },
    nudgeMain: (workspace, tab) => nudges.push([workspace, tab]),
    initialQueue: over.initialQueue,
    saveQueue: (list) => saves.push(list),
    // the real launch: next free number, a worktree in a code workspace
    closedOf: (id) =>
      (over.closedSessions ?? []).filter((c) => c.workspaceId === id),
    launch: async (ws, label, resumeId, agent, tab, model, unique) => {
      launched.push([ws.id, label]);
      launchedUnique.push(unique);
      launchedModels.push(model);
      launchedTabs.push(tab);
      resumedIds.push(resumeId);
      launchedAgents.push(agent);
      if (over.launchFails)
        return { ok: false, error: over.launchError ?? "spawn ENOENT" };
      const mine = registered.filter((s) => s.workspaceId === ws.id);
      let n = 1;
      while (mine.some((s) => s.label === String(n))) n++;
      const name =
        unique && label
          ? freeLabel(
              label,
              mine.map((m) => m.label),
              [],
            )
          : (label ?? String(n));
      const s =
        label === "main"
          ? mainOf(ws.id)
          : ws.kind === "code"
            ? worktreeOf(ws.id, name)
            : {
                key: `${ws.id}#${name}`,
                workspaceId: ws.id,
                label: name,
                cwd: ws.rootPath,
                worktree: false,
              };
      registered.push(s);
      live.add(s.key);
      return {
        ok: true,
        key: s.key,
        label: s.label,
        ...(s.worktree ? { worktree: s.cwd } : {}),
      };
    },
    close: async (key, against) => {
      closed.push(key);
      closedAgainst.push(against);
      if (over.closeFails) return { ok: false };
      live.delete(key);
      const at = registered.findIndex((s) => s.key === key);
      if (at !== -1) registered.splice(at, 1);
      return {
        ok: true,
        ...(over.kept ? { kept: over.kept } : {}),
        ...(over.damaged ? { damaged: over.damaged } : {}),
      };
    },
    isTrusted: async (folder) => {
      trustChecked.push(folder);
      return over.trusted === undefined ? true : over.trusted;
    },
    agentTrusted: async (agent, cwd, launch) => {
      agentTrustChecked.push([agent, cwd]);
      agentTrustLaunches.push(launch);
      return over.agentTrustedFor?.(cwd) ?? over.agentTrusted ?? null;
    },
    trustRoot: async (agent, root) => {
      trustRoots.push([agent, root]);
      return over.trustWrite === undefined
        ? { ok: true, already: false }
        : over.trustWrite;
    },
    waitQuiet: async (key) => {
      // a marker, so tests pin where the wait starts among the writes
      writes.push([key, "<wait>"]);
      if (over.exitsOnKeys) live.delete(key);
      return over.quiet?.() ?? over.settles ?? true;
    },
    msSinceOutput: () => over.outputAgo?.() ?? over.outputAgoMs ?? Infinity,
    waitStarted: (key: string) => {
      startWaits.push(key);
      if (typeof over.started === "function") return over.started();
      if (over.started === "never")
        return new Promise<boolean>(() => undefined);
      if (over.started === "gone") return Promise.resolve(false);
      if (over.started === "closed") {
        live.delete(key);
        const at = registered.findIndex((s) => s.key === key);
        if (at !== -1) registered.splice(at, 1);
        return Promise.resolve(false);
      }
      return Promise.resolve(true);
    },
    readyState: (key) => over.readyStates?.[key],
    waitCommand: async (key, word) => {
      commandWaits.push([key, word]);
      writes.push([key, "<cmd-wait>"]);
      return over.commandFinishes ?? true;
    },
    waitSubmit: (key) => {
      if (!over.submits) return null;
      writes.push([key, "<submit-wait>"]);
      if (over.submits === "now") return Promise.resolve(true);
      if (over.submits === "never")
        return new Promise<boolean>(() => undefined);
      return new Promise<boolean>((resolve) =>
        retryResolvers.set(key, () => resolve(true)),
      );
    },
    noteDelivered: (key) => {
      delivered.push(key);
    },
    ask: (p) => {
      asked.push(p);
    },
    resumeMenuLikely: async () => over.resumeMenu ?? false,
    maxTabs: async () => over.maxTabs ?? 10,
    worktreeMerged: async () => false,
  });
  return {
    orch,
    statuses,
    live,
    writes,
    attempted,
    delegated,
    named,
    namedAtWrites,
    said,
    previewed,
    nudges,
    launched,
    resumedIds,
    launchedAgents,
    launchedTabs,
    launchedModels,
    launchedUnique,
    closed,
    closedAgainst,
    trustChecked,
    agentTrustChecked,
    agentTrustLaunches,
    trustRoots,
    delivered,
    asked,
    saves,
    commandWaits,
    startWaits,
  };
}

describe("sendPayload", () => {
  it("leaves a short single line plain", () => {
    expect(sendPayload("/clear")).toBe("/clear");
    expect(sendPayload("run the fix")).toBe("run the fix");
  });
  it("removes trailing whitespace first, so a command stays a command", () => {
    expect(sendPayload("/clear\n")).toBe("/clear");
    expect(sendPayload("a\nb\n")).toBe(PASTED("a\nb"));
  });
  it("wraps a multi-line prompt", () => {
    expect(sendPayload("a\nb")).toBe(PASTED("a\nb"));
  });
  it("measures the limit in UTF-8 bytes", () => {
    expect(sendPayload("x".repeat(1024))).toBe("x".repeat(1024));
    expect(sendPayload("x".repeat(1025))).toBe(PASTED("x".repeat(1025)));
    // 513 three-byte characters are 513 characters and 1539 bytes
    expect(sendPayload("—".repeat(513))).toBe(PASTED("—".repeat(513)));
  });
  it("turns CRLF and a lone CR into a newline", () => {
    expect(sendPayload("a\r\nb\rc")).toBe(PASTED("a\nb\nc"));
  });
  it("lets no text close or open a block", () => {
    const out = sendPayload("a\n\x1b[201~b\x1b[200~c");
    expect(out).toBe(PASTED("a\n[201~b[200~c"));
  });
  it("strips escapes before trimming, so a trailing escape leaves no newline behind", () => {
    expect(sendPayload("a\n\x1b")).toBe("a");
  });
});

describe("orchestrate.list", () => {
  it("gives a workspace with no session one row, with an empty label", () => {
    const { orch } = setup({ sessions: [] });
    const out = orch.list();
    expect(out).toHaveLength(4);
    expect(out[2]).toEqual({
      name: "FinPulse",
      session: "",
      worktree: "",
      topic: "",
      kind: "code",
      status: "none",
      call: "",
      message: "",
      live: false,
      delegatedBy: "",
      agent: "claude",
    });
  });

  it("lists and launches a workspace added to the live array after the orchestrator was built", async () => {
    const live = [...workspaces];
    // launchFails stops the mock after it records the workspace it was handed
    const { orch, launched } = setup({
      sessions: [],
      workspaces: live,
      launchFails: true,
    });
    const added: Workspace = {
      id: "d:/new",
      name: "NewRepo",
      rootPath: "D:\\new",
      kind: "code",
      sourceId: "gitnexus",
    };
    reconcileWorkspaces(live, [...live, added], () => false);
    expect(orch.list().some((row) => row.name === "NewRepo")).toBe(true);
    await orch.launch("NewRepo");
    expect(launched).toEqual([["d:/new", "main"]]);
  });

  it("shows a session's model only when the registry knows it", () => {
    const { orch } = setup({
      sessions: [
        mainOf("d:/aero"),
        { ...worktreeOf("d:/aero", "1"), model: "sonnet" },
      ],
    });
    const rows = orch.list().filter((r) => r.name === "AeroGraph");
    expect("model" in rows[0]).toBe(false);
    expect(rows[1]).toMatchObject({ model: "sonnet" });
  });

  it("gives one row per live session, with its own status and worktree", () => {
    const { orch } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      statuses: [
        status({
          workspaceId: "d:/aero",
          kind: "working",
          message: "hi",
          delegatedBy: "JARVIS",
          sessions: [
            sessionRow({ key: "d:/aero", label: "main", kind: "idle" }),
            sessionRow({
              key: "d:/aero#1",
              label: "1",
              kind: "working",
              call: "Edit(a.ts)",
              worktree: true,
            }),
          ],
        }),
      ],
    });
    const aero = orch.list().filter((r) => r.name === "AeroGraph");
    expect(aero).toEqual([
      {
        name: "AeroGraph",
        session: "main",
        worktree: "",
        topic: "",
        kind: "code",
        status: "idle",
        call: "",
        message: "hi",
        live: true,
        delegatedBy: "JARVIS",
        agent: "claude",
      },
      {
        name: "AeroGraph",
        session: "1",
        worktree: "D:\\aero\\.worktrees\\1",
        topic: "",
        kind: "code",
        status: "working",
        call: "Edit(a.ts)",
        message: "hi",
        live: true,
        delegatedBy: "JARVIS",
        agent: "claude",
      },
    ]);
  });

  it("carries how the turn ended from the session and workspace rows", () => {
    const { orch } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      statuses: [
        status({
          workspaceId: "d:/aero",
          kind: "idle",
          ended: "failed",
          error: "rate_limit",
          sessions: [
            sessionRow({ key: "d:/aero", label: "main", ended: "question" }),
            sessionRow({
              key: "d:/aero#1",
              label: "1",
              ended: "failed",
              error: "overloaded",
              worktree: true,
            }),
          ],
        }),
        status({
          workspaceId: "d:/fin",
          kind: "idle",
          ended: "finished",
        }),
      ],
    });
    const rows = orch.list();
    const aero = rows.filter((r) => r.name === "AeroGraph");
    expect(aero[0]).toMatchObject({ ended: "question" });
    expect(aero[0]).not.toHaveProperty("error");
    expect(aero[1]).toMatchObject({ ended: "failed", error: "overloaded" });
    const fin = rows.find((r) => r.name === "FinPulse");
    expect(fin).toMatchObject({ ended: "finished" });
    expect(fin).not.toHaveProperty("error");
  });

  it("omits ended and error when the snapshot has none", () => {
    const { orch } = setup({ sessions: [mainOf("d:/aero")] });
    for (const row of orch.list()) {
      expect(row).not.toHaveProperty("ended");
      expect(row).not.toHaveProperty("error");
    }
  });

  it("leaves out a session whose terminal has exited", () => {
    const { orch } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      dead: ["d:/aero#1"],
    });
    const aero = orch.list().filter((r) => r.name === "AeroGraph");
    expect(aero.map((r) => r.session)).toEqual(["main"]);
  });
});

describe("orchestrate.send", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  // the CR is a separate, later write so the TUI reads it as Enter, not paste
  it("writes the prompt, then the CR, into the only live session", async () => {
    const { orch, writes, delegated } = setup();
    const out = await orch.send("AeroGraph", "run the packaging fix", {
      followUp: true,
    });
    expect(out).toEqual({ ok: true, session: "main" });
    expect(delegated).toEqual([["d:/aero", "JARVIS"]]);
    expect(writes).toEqual([["d:/aero", "run the packaging fix"]]);
    vi.runAllTimers();
    expect(writes).toEqual([
      ["d:/aero", "run the packaging fix"],
      ["d:/aero", "\r"],
    ]);
  });

  it("writes into the session it names", async () => {
    const { orch, writes, delegated } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "2")],
    });
    const out = await orch.send("AeroGraph", "next", { session: "2" });
    expect(out).toEqual({
      ok: true,
      session: "2",
      worktree: "D:\\aero\\.worktrees\\2",
    });
    expect(delegated).toEqual([["d:/aero#2", "JARVIS"]]);
    vi.runAllTimers();
    expect(writes).toEqual([
      ["d:/aero#2", "next"],
      ["d:/aero#2", "\r"],
    ]);
  });

  it("refuses several live sessions with no session named, writing nothing", async () => {
    const { orch, attempted, delegated } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
    });
    const out = await orch.send("AeroGraph", "x");
    expect(out).toEqual({
      ok: false,
      error: "AeroGraph has several sessions — pass session: main, 1",
    });
    expect(attempted).toEqual([]);
    expect(delegated).toEqual([]);
  });

  it("refuses a named session that is not live, listing the live ones", async () => {
    const { orch, attempted } = setup();
    const out = await orch.send("AeroGraph", "x", { session: "7" });
    expect(out.ok).toBe(false);
    expect(!out.ok && out.error).toContain("main");
    expect(attempted).toEqual([]);
  });

  it("resolves the target name case-insensitively", async () => {
    const { orch, writes } = setup();
    expect((await orch.send("aerograph", "x", { followUp: true })).ok).toBe(
      true,
    );
    expect(writes).toHaveLength(1);
  });

  it("rejects an unknown workspace, listing the valid names", async () => {
    const { orch, writes, delegated } = setup();
    const out = await orch.send("NopeCorp", "x");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("AeroGraph");
    expect(writes).toEqual([]);
    expect(delegated).toEqual([]);
  });

  it("rejects a target with no live session", async () => {
    const { orch, writes, delegated } = setup({ sessions: [] });
    const out = await orch.send("AeroGraph", "x");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("no session");
    expect(writes).toEqual([]);
    expect(delegated).toEqual([]);
  });

  it("refuses a send while the user has unsent text in that session", async () => {
    const { orch, attempted } = setup({ pendingInput: ["d:/aero"] });
    const out = await orch.send("AeroGraph", "do it", { session: "main" });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("fresh: true");
    expect(attempted).toEqual([]);
  });

  it.each(["asking", "blocked"] as const)(
    "refuses a send while that session is %s: Enter would pick an option",
    async (kind) => {
      const { orch, attempted } = setup({
        statuses: [
          status({
            sessions: [sessionRow({ key: "d:/aero", label: "main", kind })],
          }),
        ],
      });
      const out = await orch.send("AeroGraph", "do it", { session: "main" });
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.error).toContain(kind);
      expect(attempted).toEqual([]);
    },
  );

  it("refuses to send to the orchestrator itself", async () => {
    const { orch, writes, delegated } = setup({
      sessions: [mainOf("d:/jarvis")],
    });
    expect((await orch.send("JARVIS", "x")).ok).toBe(false);
    expect((await orch.send("JARVIS", "x", { fresh: true })).ok).toBe(false);
    expect(writes).toEqual([]);
    expect(delegated).toEqual([]);
  });

  // the vault is an ordinary delegate now that isSelf, not kind, marks the sender
  it("sends to the vault like any other workspace", async () => {
    const { orch, writes, delegated } = setup({
      sessions: [mainOf("d:/vault")],
    });
    expect(await orch.send("Obsidian-vault", "x", { followUp: true })).toEqual({
      ok: true,
      session: "main",
    });
    expect(delegated).toEqual([["d:/vault", "JARVIS"]]);
    vi.runAllTimers();
    expect(writes).toEqual([
      ["d:/vault", "x"],
      ["d:/vault", "\r"],
    ]);
  });

  // hasPty passes, then the session dies before the write lands
  it("reports failure and marks nothing when the write is not delivered", async () => {
    const { orch, delegated } = setup({ writeFails: true });
    const out = await orch.send("AeroGraph", "x", { followUp: true });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("ended before delivery");
    expect(delegated).toEqual([]);
  });

  it("writes a multi-line prompt as one paste block, then the CR", async () => {
    const { orch, writes, delegated } = setup();
    await orch.send("AeroGraph", "a\nb", { followUp: true });
    expect(writes).toEqual([["d:/aero", PASTED("a\nb")]]);
    vi.runAllTimers();
    expect(writes[1]).toEqual(["d:/aero", "\r"]);
    expect(delegated).toHaveLength(1);
  });

  it("refuses a prompt of only whitespace and newlines", async () => {
    const { orch, writes } = setup();
    expect(await orch.send("AeroGraph", "  \n")).toEqual({
      ok: false,
      error: "empty prompt",
    });
    expect(writes).toEqual([]);
  });

  it("sends no Enter and marks nothing when the paste block fails to write", async () => {
    const { orch, writes, delegated, attempted } = setup({ writeFails: true });
    expect((await orch.send("AeroGraph", "a\nb", { followUp: true })).ok).toBe(
      false,
    );
    vi.runAllTimers();
    expect(writes).toEqual([]);
    expect(delegated).toEqual([]);
    expect(attempted).toHaveLength(1);
  });

  it("rejects an empty prompt", async () => {
    const { orch, writes, delegated } = setup();
    const out = await orch.send("AeroGraph", "   ");
    expect(out.ok).toBe(false);
    expect(writes).toEqual([]);
    expect(delegated).toEqual([]);
  });
});

describe("orchestrate.send clears the main tab", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("runs /clear and waits for it before the task", async () => {
    const { orch, writes, commandWaits } = setup();
    const out = await orch.send("AeroGraph", "run the fix");
    expect(out).toEqual({ ok: true, session: "main" });
    expect(commandWaits).toEqual([["d:/aero", "/clear"]]);
    await vi.runAllTimersAsync();
    const sent = writes.map(([, data]) => data);
    const task = sent.indexOf("run the fix");
    expect(sent.indexOf("<cmd-wait>")).toBeLessThan(sent.indexOf("/clear"));
    expect(sent.indexOf("/clear")).toBeLessThan(task);
    expect(sent.indexOf("<wait>")).toBeLessThan(task);
    expect(sent.at(-1)).toBe("\r");
    // the fake waits resolve before the 80 ms timers, so the /clear's own CR
    // lands after the task text and the task's CR is last
    expect(sent).toEqual([
      "<cmd-wait>",
      "/clear",
      "<wait>",
      "run the fix",
      "\r",
      "\r",
    ]);
  });

  it("sends a follow-up without clearing", async () => {
    const { orch, writes, commandWaits } = setup();
    await orch.send("AeroGraph", "and then this", { followUp: true });
    await vi.runAllTimersAsync();
    expect(commandWaits).toEqual([]);
    expect(writes).toEqual([
      ["d:/aero", "and then this"],
      ["d:/aero", "\r"],
    ]);
  });

  it("does not send the task when /clear has not finished", async () => {
    const { orch, attempted } = setup({ commandFinishes: false });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out).toEqual({
      ok: false,
      error:
        "/clear on AeroGraph's main tab had not finished — task not sent; check the tab",
    });
    expect(attempted).not.toContain("run the fix");
  });

  it("leaves a numbered tab alone", async () => {
    const { orch, commandWaits, writes } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "2")],
    });
    await orch.send("AeroGraph", "next", { session: "2" });
    await vi.runAllTimersAsync();
    expect(commandWaits).toEqual([]);
    expect(writes.map(([, data]) => data)).not.toContain("/clear");
  });

  it("leaves a Codex main tab alone", async () => {
    const { orch, commandWaits, writes } = setup({
      sessions: [{ ...mainOf("d:/aero"), agent: "codex" }],
    });
    await orch.send("AeroGraph", "go");
    await vi.runAllTimersAsync();
    expect(commandWaits).toEqual([]);
    expect(writes.map(([, data]) => data)).not.toContain("/clear");
  });

  it("adds no /clear to a slash command", async () => {
    const { orch, commandWaits, writes } = setup();
    await orch.send("AeroGraph", "/compact");
    await vi.runAllTimersAsync();
    expect(commandWaits).toEqual([["d:/aero", "/compact"]]);
    expect(writes.map(([, data]) => data)).not.toContain("/clear");
  });

  const mainRow = (kind: StatusKind) => [
    status({
      workspaceId: "d:/aero",
      sessions: [sessionRow({ key: "d:/aero", kind })],
    }),
  ];

  it("refuses a forced /clear into a working main tab before writing", async () => {
    const { orch, attempted } = setup({ statuses: mainRow("working") });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out).toEqual({
      ok: false,
      error:
        "AeroGraph's main tab is working — send with fresh: true, or followUp: true to queue on it",
    });
    expect(attempted).toEqual([]);
  });

  it("refuses the task when the user types during the clear wait", async () => {
    const pendingInput: string[] = [];
    const { orch, attempted } = setup({
      pendingInput,
      quiet: () => {
        pendingInput.push("d:/aero");
        return undefined;
      },
    });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out).toEqual({
      ok: false,
      error:
        'AeroGraph\'s session "main" has text the user has not sent — send with fresh: true instead (the tab was cleared; the task was not sent)',
    });
    expect(attempted).not.toContain("run the fix");
  });

  it("refuses the task when the main tab turns asking during the clear wait", async () => {
    const statuses = mainRow("idle");
    const { orch, attempted } = setup({
      statuses,
      quiet: () => {
        statuses[0].sessions[0].kind = "asking";
        return undefined;
      },
    });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out).toEqual({
      ok: false,
      error:
        'AeroGraph\'s session "main" is asking, waiting on the user — ask them to answer it, or send with fresh: true (the tab was cleared; the task was not sent)',
    });
    expect(attempted).not.toContain("run the fix");
  });

  it("refuses the task when the main tab ends during the clear wait", async () => {
    const { orch, attempted } = setup({ exitsOnKeys: true });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out).toEqual({
      ok: false,
      error:
        "AeroGraph's session ended before delivery (the tab was cleared; the task was not sent)",
    });
    expect(attempted).not.toContain("run the fix");
  });

  it("writes nothing, not even /clear, when a refusal applies", async () => {
    const { orch, attempted, commandWaits } = setup({
      pendingInput: ["d:/aero"],
    });
    const out = await orch.send("AeroGraph", "run the fix");
    await vi.runAllTimersAsync();
    expect(out.ok).toBe(false);
    expect(attempted).toEqual([]);
    expect(commandWaits).toEqual([]);
  });
});

describe("orchestrate.send with a slash command", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("waits for a slash command before returning", async () => {
    let finish!: (done: boolean) => void;
    const gate = new Promise<boolean>((resolve) => (finish = resolve));
    const { orch, writes } = setup({ commandFinishes: gate });
    let settled = false;
    const out = orch
      .send("AeroGraph", "/model claude-fable-5-2", { session: "main" })
      .then((r) => {
        settled = true;
        return r;
      });
    await vi.runAllTimersAsync();
    expect(writes.map((w) => w[1])).toContain("/model claude-fable-5-2");
    expect(settled).toBe(false);
    finish(true);
    expect(await out).toEqual({ ok: true, session: "main", finished: true });
  });

  it("opens the question panel while /model sits on its confirm", async () => {
    let finish!: (done: boolean) => void;
    const gate = new Promise<boolean>((resolve) => (finish = resolve));
    const { orch, asked } = setup({ commandFinishes: gate });
    const out = orch.send("AeroGraph", "/model claude-fable-5-2", {
      session: "main",
    });
    await vi.advanceTimersByTimeAsync(MODEL_CONFIRM_MS);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      workspaceId: "d:/aero",
      sessionKey: "d:/aero",
      source: "confirm",
      questions: [
        {
          question: "Switch model?",
          multiSelect: false,
          options: [
            { label: "Yes, switch to claude-fable-5-2" },
            { label: "No, go back" },
          ],
        },
      ],
    });
    finish(true);
    await out;
    expect(asked).toHaveLength(2);
    expect(asked[1]).toMatchObject({ sessionKey: "d:/aero", questions: [] });
  });

  it("opens no panel when /model runs at once", async () => {
    const { orch, asked } = setup({ commandFinishes: true });
    await orch.send("AeroGraph", "/model claude-fable-5-2");
    await vi.advanceTimersByTimeAsync(MODEL_CONFIRM_MS);
    expect(asked).toEqual([]);
  });

  it("opens no panel for another slash command", async () => {
    const gate = new Promise<boolean>(vi.fn());
    const { orch, asked } = setup({ commandFinishes: gate });
    void orch.send("AeroGraph", "/compact");
    await vi.advanceTimersByTimeAsync(MODEL_CONFIRM_MS);
    expect(asked).toEqual([]);
  });

  it("registers the wait before the write", async () => {
    const { orch, writes } = setup();
    await orch.send("AeroGraph", "/model claude-fable-5-2");
    expect(writes.map((w) => w[1])).toEqual([
      "<cmd-wait>",
      "/model claude-fable-5-2",
    ]);
  });

  it("returns finished false at the deadline", async () => {
    const { orch } = setup({ commandFinishes: false });
    const out = await orch.send("AeroGraph", "/compact");
    expect(out).toEqual({ ok: true, session: "main", finished: false });
  });

  it("does not wait for a plain prompt", async () => {
    const { orch, writes } = setup();
    const out = await orch.send("AeroGraph", "run the fix", { followUp: true });
    expect(writes.map((w) => w[1])).not.toContain("<cmd-wait>");
    expect(out).toEqual({ ok: true, session: "main" });
    expect("finished" in out).toBe(false);
  });

  it("waits for a slash command sent to a fresh session too", async () => {
    const { orch, writes } = setup();
    const out = orch.send("AeroGraph", "/clear", { fresh: true });
    await vi.runAllTimersAsync();
    const result = await out;
    expect(writes.map((w) => w[1])).toContain("<cmd-wait>");
    expect(result).toMatchObject({ ok: true, finished: true });
  });

  it("marks the delivery", async () => {
    const { orch, delivered } = setup();
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    expect(delivered).toEqual(["d:/aero"]);
  });
});

describe("orchestrate.send with fresh", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens a new session, waits for quiet, then sends the prompt and the CR", async () => {
    const { orch, writes, delegated, launched } = setup();
    const out = orch.send("AeroGraph", "To-do task: x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "1",
      worktree: "D:\\aero\\.worktrees\\1",
    });
    // no label: the next free number, never the terminal button's main
    expect(launched).toEqual([["d:/aero", undefined]]);
    expect(delegated).toEqual([["d:/aero#1", "JARVIS"]]);
    expect(writes).toEqual([
      ["d:/aero#1", "<wait>"],
      ["d:/aero#1", "To-do task: x"],
      ["d:/aero#1", "\r"],
    ]);
  });

  it("writes a multi-line prompt to the new session as one paste block", async () => {
    const { orch, writes } = setup();
    const out = orch.send("AeroGraph", "a\nb", { fresh: true });
    await vi.runAllTimersAsync();
    await out;
    expect(writes.filter(([k]) => k === "d:/aero#1")).toEqual([
      ["d:/aero#1", "<wait>"],
      ["d:/aero#1", PASTED("a\nb")],
      ["d:/aero#1", "\r"],
    ]);
  });

  it("names the session, its folder and its tab after the cleaned label", async () => {
    const { orch, named, namedAtWrites, writes, launched, launchedUnique } =
      setup();
    const out = orch.send("AeroGraph", "x", { fresh: true, label: "Tabs now" });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({
      ok: true,
      session: "tabs",
      worktree: "D:\\aero\\.worktrees\\tabs",
    });
    expect(launched).toEqual([["d:/aero", "tabs"]]);
    expect(launchedUnique).toEqual([true]);
    expect(named).toEqual([["d:/aero#tabs", "tabs"]]);
    expect(namedAtWrites).toEqual([0]);
    expect(writes[0]).toEqual(["d:/aero#tabs", "<wait>"]);
  });

  it.each([
    ["the workspace name only", "AeroGraph"],
    ["main", "main"],
    ["blank", "  "],
  ])("names nothing for a label that is %s", async (_why, label) => {
    const { orch, named } = setup();
    const out = orch.send("AeroGraph", "x", { fresh: true, label });
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
    expect(named).toEqual([]);
  });

  it("names nothing on a plain send to the main session", async () => {
    const { orch, named } = setup();
    const out = orch.send("AeroGraph", "x", { label: "tabs" });
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
    expect(named).toEqual([]);
  });

  it("names nothing in the Scratch workspace", async () => {
    const { orch, named } = setup({
      workspaces: [...workspaces, scratchWorkspace],
      sessions: [],
    });
    const out = orch.send("Scratch", "x", { fresh: true, label: "tabs" });
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
    expect(named).toEqual([]);
  });

  it("names the tab even when the folder is untrusted", async () => {
    const { orch, named } = setup({ trusted: false });
    const out = orch.send("AeroGraph", "x", { fresh: true, label: "tabs" });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({
      ok: true,
      trustPrompt: expect.any(String),
    });
    expect(named).toEqual([["d:/aero#tabs", "tabs"]]);
  });

  it("suffixes a second fresh session with the same word", async () => {
    const { orch, named } = setup();
    for (let i = 0; i < 2; i++) {
      const out = orch.send("AeroGraph", "x", { fresh: true, label: "auth" });
      await vi.runAllTimersAsync();
      await out;
    }
    expect(named).toEqual([
      ["d:/aero#auth", "auth"],
      ["d:/aero#auth-2", "auth-2"],
    ]);
  });

  it("opens a workspace's first session too", async () => {
    const { orch, launched } = setup({ sessions: [] });
    const out = orch.send("FinPulse", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, session: "1" });
    expect(launched).toEqual([["d:/fin", undefined]]);
  });

  it("leaves a busy session alone, since the prompt goes to a new one", async () => {
    const { orch, writes } = setup({
      statuses: [
        status({
          kind: "working",
          sessions: [sessionRow({ kind: "working" })],
        }),
      ],
    });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, session: "1" });
    expect(writes.every(([key]) => key === "d:/aero#1")).toBe(true);
  });

  it("fresh send opens a fifth session", async () => {
    const { orch, launched } = setup({
      sessions: [
        mainOf("d:/aero"),
        worktreeOf("d:/aero", "1"),
        worktreeOf("d:/aero", "2"),
        worktreeOf("d:/aero", "3"),
      ],
      statuses: [
        status({
          sessions: [
            sessionRow({ key: "d:/aero", label: "main", kind: "idle" }),
            sessionRow({ key: "d:/aero#1", label: "1", kind: "working" }),
            sessionRow({ key: "d:/aero#2", label: "2", kind: "asking" }),
            sessionRow({ key: "d:/aero#3", label: "3", kind: "idle" }),
          ],
        }),
      ],
    });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true });
    expect(launched.map(([id]) => id)).toEqual(["d:/aero"]);
  });

  it("into an untrusted new worktree returns trustPrompt and writes nothing", async () => {
    const { orch, writes, delegated, trustChecked } = setup({
      trusted: false,
    });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "1",
      worktree: "D:\\aero\\.worktrees\\1",
      trustPrompt: "D:\\aero\\.worktrees\\1",
    });
    // trust is read for the session's own folder, not the workspace root
    expect(trustChecked).toEqual(["D:\\aero\\.worktrees\\1"]);
    expect(writes.filter(([, d]) => d !== "<wait>")).toEqual([]);
    expect(delegated).toEqual([]);
  });

  it("reports a spawn failure and writes nothing", async () => {
    const { orch, attempted } = setup({ launchFails: true });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({
      ok: false,
      error: expect.stringContaining("failed to start"),
    });
    expect(attempted).toEqual([]);
  });

  it("does not send the prompt when the new session never settles", async () => {
    const { orch, writes } = setup({ settles: false });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({
      ok: false,
      error: expect.stringContaining("did not settle"),
    });
    expect(writes.map(([, d]) => d)).toEqual(["<wait>"]);
  });

  it("reports a new session that exits before the prompt", async () => {
    const { orch, writes } = setup({ exitsOnKeys: true });
    const out = orch.send("AeroGraph", "x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({
      ok: false,
      error: expect.stringContaining("ended"),
    });
    expect(writes.map(([, d]) => d)).toEqual(["<wait>"]);
  });

  it("keeps send's refusals: unknown, self, empty prompt", async () => {
    const { orch, launched } = setup();
    expect((await orch.send("NopeCorp", "x", { fresh: true })).ok).toBe(false);
    expect((await orch.send("JARVIS", "x", { fresh: true })).ok).toBe(false);
    expect((await orch.send("AeroGraph", " ", { fresh: true })).ok).toBe(false);
    expect(launched).toEqual([]);
  });

  const typed = (writes: Array<[string, string]>) =>
    writes
      .filter(([k, d]) => k === "d:/aero#1" && !d.startsWith("<"))
      .map(([, d]) => d);

  it("fails with did not start when no hook comes in 20 s", async () => {
    const { orch, writes, closed } = setup({ started: "never" });
    const out = orch.send("AeroGraph", "do x", { fresh: true });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await out).toEqual({
      ok: false,
      error:
        'AeroGraph\'s new session "1" did not start: the tab ended or no hook was heard within 20 s — prompt not sent',
    });
    expect(typed(writes)).toEqual([]);
    expect(closed).toEqual([]);
  });

  it.each(["gone", "closed"] as const)(
    "fails at once when the tab ends before its hook (%s)",
    async (started) => {
      const { orch, writes, closed } = setup({ started });
      const res = await orch.send("AeroGraph", "do x", { fresh: true });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("did not start");
      expect(typed(writes)).toEqual([]);
      expect(closed).toEqual([]);
    },
  );

  it("types only after SETTLE_MS of quiet after the hook", async () => {
    let ago = 0;
    const { orch, writes } = setup({ outputAgo: () => ago });
    const out = orch.send("AeroGraph", "do x", { fresh: true });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(typed(writes)).toEqual([]);
    ago = 1_000;
    await vi.advanceTimersByTimeAsync(100);
    expect(typed(writes)).toEqual([sendPayload("do x")]);
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
  });

  it("types at the cap when output never stops after the hook", async () => {
    const { orch, writes } = setup({ outputAgo: () => 0 });
    const out = orch.send("AeroGraph", "do x", { fresh: true });
    await vi.advanceTimersByTimeAsync(19_900);
    expect(typed(writes)).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(typed(writes)).toContain(sendPayload("do x"));
    expect((await out).ok).toBe(true);
  });

  it("reports submitted after the hook", async () => {
    const { orch } = setup({ submits: "now" });
    const out = orch.send("AeroGraph", "do x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: true });
  });

  it("registers one start wait", async () => {
    const { orch, startWaits } = setup();
    const out = orch.send("AeroGraph", "do x", { fresh: true });
    await vi.runAllTimersAsync();
    await out;
    expect(startWaits).toEqual(["d:/aero#1"]);
  });

  it("never waits for a Codex or Antigravity tab", async () => {
    const codex = setup({ started: "never" });
    const a = codex.orch.send("AeroGraph", "do x", {
      fresh: true,
      agent: "codex",
    });
    await vi.runAllTimersAsync();
    expect((await a).ok).toBe(true);
    expect(codex.startWaits).toEqual([]);

    const agy = setup({ started: "never", agentTrusted: true });
    const b = agy.orch.send("AeroGraph", "do x", {
      fresh: true,
      agent: "antigravity",
    });
    await vi.runAllTimersAsync();
    expect((await b).ok).toBe(true);
    expect(agy.startWaits).toEqual([]);
  });
});

describe("orchestrate finish queue persistence", () => {
  const saved: Finish = {
    workspace: "AeroGraph",
    session: "main",
    message: "built the panel",
    ended: "finished",
  };

  it("hands a finish saved by the last run to the first watch", async () => {
    const { orch } = setup({ initialQueue: [saved] });
    await expect(orch.watch(1)).resolves.toEqual(saved);
  });

  it("saves the queue when a finish waits in it", () => {
    const { orch, saves } = setup();
    orch.publishFinish("d:/aero", "built the panel");
    expect(saves).toEqual([[saved]]);
  });

  it("saves the queue empty once watch takes the finish", async () => {
    const { orch, saves } = setup({ initialQueue: [saved] });
    await orch.watch(1);
    expect(saves).toEqual([[]]);
  });
});

describe("orchestrate.queueFinish", () => {
  it("queues a finish past a parked watcher and never nudges", async () => {
    const { orch, saves, nudges } = setup();
    const parked = orch.watch(30);

    orch.queueFinish("d:/aero", "Task details failed: x", "failed");

    expect(saves.at(-1)).toEqual([
      expect.objectContaining({
        workspace: "AeroGraph",
        message: "Task details failed: x",
        ended: "failed",
      }),
    ]);
    expect(nudges).toEqual([]);
    orch.publishFinish("d:/aero", "real");
    expect(await parked).toMatchObject({ message: "real" });
  });
});

describe("orchestrate re-nudges until the queue is read", () => {
  const first: Finish = {
    workspace: "AeroGraph",
    session: "main",
    message: "built the panel",
    ended: "finished",
  };

  it("nudges for the next finish when the main turn ends after a watch", async () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "built the panel");
    orch.publishFinish("d:/aero#1", "fixed the test");
    expect(nudges).toHaveLength(2);
    await orch.watch(1);
    orch.mainTurnEnded();
    expect(nudges).toHaveLength(3);
    expect(nudges[2]).toEqual(["AeroGraph", "1"]);
  });

  it("does not nudge again when the turn ended without a watch", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "built the panel");
    orch.publishFinish("d:/aero#1", "fixed the test");
    orch.mainTurnEnded();
    expect(nudges).toHaveLength(2);
  });

  it("counts a watch only once per turn", async () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "a");
    orch.publishFinish("d:/aero#1", "b");
    orch.publishFinish("d:/aero#2", "c");
    await orch.watch(1);
    orch.mainTurnEnded();
    orch.mainTurnEnded();
    expect(nudges).toHaveLength(4);
  });

  it("nudges nothing once the queue is empty", async () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "built the panel");
    await orch.watch(1);
    orch.mainTurnEnded();
    expect(nudges).toHaveLength(1);
  });

  it("nudges for a finish saved by the last run on nudgeIfQueued", () => {
    const { orch, nudges } = setup({ initialQueue: [first] });
    orch.nudgeIfQueued();
    expect(nudges).toEqual([["AeroGraph", "main"]]);
  });

  it("nudgeIfQueued does nothing on an empty queue", () => {
    const { orch, nudges } = setup();
    orch.nudgeIfQueued();
    expect(nudges).toEqual([]);
  });
});

describe("orchestrate.publishFinish nudges the main agent", () => {
  it("delivers every background finish and then the real one", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero", "one", "background");
    orch.publishFinish("d:/aero", "two", "background");
    orch.publishFinish("d:/aero", "done");
    const got = [await orch.watch(1), await orch.watch(1), await orch.watch(1)];
    expect(got.map((f) => (f as Finish).message)).toEqual([
      "one",
      "two",
      "done",
    ]);
  });

  it("keeps two tabs of one workspace apart, first finish first", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero", "built the panel");
    orch.publishFinish("d:/aero#1", "fixed the test");
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "main",
      message: "built the panel",
      ended: "finished",
    });
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "1",
      message: "fixed the test",
      ended: "finished",
    });
  });

  it("nudges when nobody is parked, since a queue nobody reads wakes no one", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "tests are green");
    expect(nudges).toHaveLength(1);
  });

  it("passes the workspace and the label when there is no topic", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "done");
    expect(nudges).toEqual([["AeroGraph", "main"]]);
  });

  it("does not nudge a parked watcher — one finish wakes the agent one way", async () => {
    const { orch, nudges } = setup();
    const pending = orch.watch(1);
    orch.publishFinish("d:/aero", "tests are green");
    await expect(pending).resolves.toEqual({
      workspace: "AeroGraph",
      session: "main",
      message: "tests are green",
      ended: "finished",
    });
    expect(nudges).toEqual([]);
  });

  it("defaults the ending to finished", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero", "done");
    await expect(orch.watch(1)).resolves.toMatchObject({ ended: "finished" });
  });

  it("hands a parked waiter the question ending without an error", async () => {
    const { orch } = setup();
    const pending = orch.watch(1);
    orch.publishFinish("d:/aero", "Merge it?", "question");
    const got = await pending;
    expect(got).toMatchObject({ message: "Merge it?", ended: "question" });
    expect(got).not.toHaveProperty("error");
  });

  it("carries a failure's error and still nudges when nobody is parked", async () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "Rate limited", "failed", "rate_limit");
    expect(nudges).toEqual([["AeroGraph", "main"]]);
    await expect(orch.watch(1)).resolves.toMatchObject({
      message: "Rate limited",
      ended: "failed",
      error: "rate_limit",
    });
  });

  it("carries the finishing session's label", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero#2", "merged");
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "2",
      message: "merged",
      ended: "finished",
    });
  });

  describe("topics", () => {
    const aeroSessions = [mainOf("d:/aero"), worktreeOf("d:/aero", "first")];
    const topicStatus = (topics: Record<string, string>) => [
      status({
        workspaceId: "d:/aero",
        sessions: Object.entries(topics).map(([label, topic]) =>
          sessionRow({ key: `d:/aero#${label}`, label, topic }),
        ),
      }),
    ];

    it("carries the topic on a finish", async () => {
      const { orch } = setup({
        sessions: aeroSessions,
        statuses: topicStatus({ first: "review" }),
      });
      orch.publishFinish("d:/aero#first", "done");
      await expect(orch.watch(1)).resolves.toEqual({
        workspace: "AeroGraph",
        session: "first",
        topic: "review",
        message: "done",
        ended: "finished",
      });
    });

    it("passes the topic as the tab", () => {
      const { orch, nudges } = setup({
        sessions: aeroSessions,
        statuses: topicStatus({ first: "review" }),
      });
      orch.publishFinish("d:/aero#first", "done");
      expect(nudges).toEqual([["AeroGraph", "review"]]);
    });

    it("sends to a session named by its topic", async () => {
      const { orch, writes } = setup({
        sessions: aeroSessions,
        statuses: topicStatus({ first: "review" }),
      });
      const out = await orch.send("AeroGraph", "go", { session: "Review" });
      expect(out.ok).toBe(true);
      expect(writes[0][0]).toBe("d:/aero#first");
    });

    it("refuses a topic two sessions share", async () => {
      const { orch } = setup({
        sessions: [
          worktreeOf("d:/aero", "first"),
          worktreeOf("d:/aero", "second"),
        ],
        statuses: topicStatus({ first: "review", second: "review" }),
      });
      const out = await orch.send("AeroGraph", "go", { session: "review" });
      expect(out.ok).toBe(false);
    });

    const twinSessions = [
      worktreeOf("d:/aero", "first"),
      worktreeOf("d:/aero", "second"),
    ];

    it("passes the clash name when two tabs share a topic", async () => {
      const { orch, nudges } = setup({
        sessions: twinSessions,
        statuses: topicStatus({ first: "review", second: "review" }),
      });
      orch.publishFinish("d:/aero#first", "done");
      const finish = await orch.watch(1);
      expect(finish).toMatchObject({ topic: "review first" });
      expect(nudges).toEqual([["AeroGraph", "review first"]]);
    });

    it("sends to the name a finish speaks for a shared topic", async () => {
      const { orch, writes } = setup({
        sessions: twinSessions,
        statuses: topicStatus({ first: "review", second: "review" }),
      });
      const out = await orch.send("AeroGraph", "go", {
        session: "review first",
      });
      expect(out.ok).toBe(true);
      expect(writes[0][0]).toBe("d:/aero#first");
    });

    it("closes the session its spoken name picks", async () => {
      const { orch, closed } = setup({
        sessions: twinSessions,
        statuses: topicStatus({ first: "review", second: "review" }),
      });
      const out = await orch.close("AeroGraph", "review second");
      expect(out.ok).toBe(true);
      expect(closed).toEqual(["d:/aero#second"]);
    });

    it("closes a session named by its unique topic", async () => {
      const { orch, closed } = setup({
        sessions: aeroSessions,
        statuses: topicStatus({ first: "review" }),
      });
      const out = await orch.close("AeroGraph", "review");
      expect(out.ok).toBe(true);
      expect(closed).toEqual(["d:/aero#first"]);
    });

    it("names a finish against live sessions only, as the tab does", async () => {
      const { orch } = setup({
        sessions: [worktreeOf("d:/aero", "second")],
        statuses: [
          status({
            workspaceId: "d:/aero",
            sessions: [
              sessionRow({
                key: "d:/aero#first",
                label: "first",
                topic: "review",
                live: false,
              }),
              sessionRow({
                key: "d:/aero#second",
                label: "second",
                topic: "review",
              }),
            ],
          }),
        ],
      });
      orch.publishFinish("d:/aero#second", "done");
      await expect(orch.watch(1)).resolves.toMatchObject({ topic: "review" });
    });

    it("names a session once when its label and topic are the same", async () => {
      const { orch } = setup({
        sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "tabs")],
        statuses: topicStatus({ tabs: "tabs" }),
      });
      const out = await orch.send("AeroGraph", "go", { session: "nope" });
      expect(out).toMatchObject({ ok: false });
      expect((out as { error: string }).error).toContain("tabs");
      expect((out as { error: string }).error).not.toContain("tabs (tabs)");
    });

    it("lists the topic", () => {
      const { orch } = setup({
        sessions: aeroSessions,
        statuses: topicStatus({ first: "review" }),
      });
      const rows = orch.list().filter((r) => r.name === "AeroGraph");
      expect(rows.find((r) => r.session === "first")?.topic).toBe("review");
      expect(rows.find((r) => r.session === "main")?.topic).toBe("");
    });
  });

  it("never nudges on the orchestrator's own finish", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/jarvis", "my own turn ended");
    expect(nudges).toEqual([]);
  });

  it("does not nudge on an empty message or an unknown workspace", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "   ");
    orch.publishFinish("d:/nope", "hi");
    expect(nudges).toEqual([]);
  });

  it("nudges once per finish, so two delegates produce two turns", () => {
    const { orch, nudges } = setup();
    orch.publishFinish("d:/aero", "first");
    orch.publishFinish("d:/fin", "second");
    expect(nudges).toHaveLength(2);
  });
});

describe("orchestrate.watch", () => {
  it("returns a finish that is already queued", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero", "tests are green");
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "main",
      message: "tests are green",
      ended: "finished",
    });
  });

  it("returns the oldest first, and each entry only once", async () => {
    const { orch } = setup();
    orch.publishFinish("d:/aero", "first");
    orch.publishFinish("d:/fin", "second");
    expect(await orch.watch(1)).toMatchObject({
      workspace: "AeroGraph",
      message: "first",
    });
    expect(await orch.watch(1)).toMatchObject({
      workspace: "FinPulse",
      message: "second",
    });
  });

  it("parks until the next finish arrives", async () => {
    const { orch } = setup();
    const pending = orch.watch(5);
    orch.publishFinish("d:/fin", "done");
    await expect(pending).resolves.toMatchObject({
      workspace: "FinPulse",
      message: "done",
    });
  });

  it("times out and forgets the waiter, so a later finish still queues", async () => {
    vi.useFakeTimers();
    const { orch } = setup();
    const pending = orch.watch(1);
    await vi.advanceTimersByTimeAsync(1100);
    await expect(pending).resolves.toEqual({ timeout: true });
    vi.useRealTimers();
    orch.publishFinish("d:/aero", "late");
    await expect(orch.watch(1)).resolves.toMatchObject({ message: "late" });
  });

  it("an aborted watch forgets the waiter, so a later finish still queues", async () => {
    const { orch } = setup();
    const ctl = new AbortController();
    const pending = orch.watch(5, ctl.signal);
    ctl.abort();
    await expect(pending).resolves.toEqual({ timeout: true });
    orch.publishFinish("d:/aero", "late");
    await expect(orch.watch(5)).resolves.toMatchObject({ message: "late" });
  });

  it("parks for nothing when the signal is already aborted", async () => {
    const { orch } = setup();
    const ctl = new AbortController();
    ctl.abort();
    await expect(orch.watch(5, ctl.signal)).resolves.toEqual({ timeout: true });
    orch.publishFinish("d:/aero", "late");
    await expect(orch.watch(5)).resolves.toMatchObject({ message: "late" });
  });

  it("never queues the orchestrator's own finishes", async () => {
    vi.useFakeTimers();
    const { orch } = setup();
    orch.publishFinish("d:/jarvis", "my own turn ended");
    const pending = orch.watch(1);
    await vi.advanceTimersByTimeAsync(1100);
    await expect(pending).resolves.toEqual({ timeout: true });
    vi.useRealTimers();
  });

  it("ignores an empty message and an unknown workspace", async () => {
    vi.useFakeTimers();
    const { orch } = setup();
    orch.publishFinish("d:/aero", "   ");
    orch.publishFinish("d:/nope", "hi");
    const pending = orch.watch(1);
    await vi.advanceTimersByTimeAsync(1100);
    await expect(pending).resolves.toEqual({ timeout: true });
    vi.useRealTimers();
  });

  it("drops the oldest past the cap", async () => {
    const { orch } = setup();
    for (let i = 0; i < QUEUE_MAX + 1; i++)
      orch.publishFinish("d:/aero", `m${i}`);
    expect(await orch.watch(1)).toMatchObject({ message: "m1" });
  });
});

const ask = (
  sessionKey: string,
  extra: Partial<AskPrompt> = {},
): AskPrompt => ({
  workspaceId: sessionKey.split("#")[0],
  sessionKey,
  sessionId: "s1",
  ts: 1,
  fromApp: true,
  questions: [
    {
      question: "Approve the spec?",
      header: "Spec",
      multiSelect: false,
      options: [
        { label: "Approve", description: "" },
        { label: "Review in browser", description: "" },
      ],
    },
  ],
  ...extra,
});

describe("orchestrate.publishQuestion tells the main agent a question is open", () => {
  it("nudges with a question finish holding summary, question and options", async () => {
    const { orch, nudges } = setup();
    orch.publishQuestion(ask("d:/aero#2", { summary: "It wrote the spec." }));
    expect(nudges).toEqual([["AeroGraph", "2"]]);
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "2",
      ended: "question",
      message:
        "It wrote the spec.\n\nApprove the spec?\nOptions: Approve, Review in browser.",
    });
  });

  it("leaves the summary out when Haiku gave none", async () => {
    const { orch } = setup();
    orch.publishQuestion(ask("d:/aero"));
    await expect(orch.watch(1)).resolves.toMatchObject({
      message: "Approve the spec?\nOptions: Approve, Review in browser.",
    });
  });

  it("publishes nothing for the main agent's own question", () => {
    const { orch, nudges } = setup();
    orch.publishQuestion(ask("d:/jarvis"));
    expect(nudges).toEqual([]);
  });

  it("still delivers the tab's real finish afterwards", async () => {
    const { orch } = setup();
    orch.publishQuestion(ask("d:/aero"));
    orch.publishFinish("d:/aero", "built it");
    await expect(orch.watch(1)).resolves.toMatchObject({ ended: "question" });
    await expect(orch.watch(1)).resolves.toMatchObject({
      message: "built it",
      ended: "finished",
    });
  });

  it("says what each option does, and titles only for review findings", async () => {
    const { orch } = setup();
    const options = [
      { label: "Approve", description: "Goes on to the plan. Then stops." },
      { label: "Not now", description: "" },
    ];
    orch.publishQuestion(
      ask("d:/aero", {
        questions: [
          { question: "Approve?", header: "Spec", multiSelect: false, options },
          {
            question: "Which to fix?",
            header: "Review findings",
            multiSelect: true,
            options,
          },
          {
            question: "What next?",
            header: "",
            multiSelect: false,
            options: [],
          },
        ],
      }),
    );
    await expect(orch.watch(1)).resolves.toMatchObject({
      message:
        "Approve?\nOptions: Approve: Goes on to the plan. Not now.\n\n" +
        "Which to fix?\nOptions: Approve, Not now.\n\nWhat next?",
    });
  });
});

describe("orchestrate.say", () => {
  it("speaks the text", () => {
    const { orch, said } = setup();
    expect(orch.say("build is green")).toEqual({ ok: true, muted: false });
    expect(said).toEqual(["build is green"]);
  });

  it("reports muted when voice is off, still handing the text to the window", () => {
    const { orch, said } = setup({ voiceOff: true });
    expect(orch.say("build is green")).toEqual({ ok: true, muted: true });
    expect(said).toEqual(["build is green"]);
  });

  it("refuses empty text", () => {
    const { orch, said } = setup();
    expect(orch.say("  ")).toEqual({ ok: false, error: "empty text" });
    expect(said).toEqual([]);
  });

  it("refuses past the cap, naming it — only a summary is spoken", () => {
    const { orch, said } = setup();
    const out = orch.say("x".repeat(MAX_SAY + 1));
    expect(out.ok).toBe(false);
    expect(!out.ok && out.error).toContain(String(MAX_SAY));
    expect(said).toEqual([]);
  });

  it("errors rather than going silent when no renderer is listening", () => {
    const { orch } = setup({ sayFails: true });
    expect(orch.say("hello").ok).toBe(false);
  });
});

describe("orchestrate.preview", () => {
  it("refuses a relative path without asking the window", async () => {
    const { orch, previewed } = setup();
    expect(await orch.preview("rel.md")).toEqual({
      ok: false,
      error: "not absolute",
    });
    expect(previewed).toEqual([]);
  });

  it("sends an existing file's path to the window", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jarvis-preview-"));
    const file = join(dir, "note.md");
    writeFileSync(file, "# hi");
    const { orch, previewed } = setup();
    expect(await orch.preview(file)).toEqual({ ok: true });
    expect(previewed).toEqual([file]);
    rmSync(dir, { recursive: true });
  });

  it("errors rather than going silent when no renderer is listening", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jarvis-preview-"));
    const file = join(dir, "note.md");
    writeFileSync(file, "# hi");
    const { orch } = setup({ previewFails: true });
    expect(await orch.preview(file)).toEqual({
      ok: false,
      error: "no JARVIS window is listening",
    });
    rmSync(dir, { recursive: true });
  });
});

describe("orchestrate.launch", () => {
  it("opens main when a code workspace has no session", async () => {
    const { orch, launched, writes } = setup({ sessions: [] });
    expect(await orch.launch("finpulse")).toEqual({
      ok: true,
      session: "main",
    });
    expect(launched).toEqual([["d:/fin", "main"]]);
    expect(writes).toEqual([["d:/fin", "<wait>"]]);
  });

  it("opens main for the vault when it has no session", async () => {
    const { orch, launched } = setup({ sessions: [] });
    expect(await orch.launch("Obsidian-vault")).toEqual({
      ok: true,
      session: "main",
    });
    expect(launched).toEqual([["d:/vault", "main"]]);
  });

  it("reopens main when its session has exited", async () => {
    const { orch, launched } = setup({
      sessions: [mainOf("d:/fin")],
      dead: ["d:/fin"],
    });
    expect((await orch.launch("FinPulse")).ok).toBe(true);
    expect(launched).toEqual([["d:/fin", "main"]]);
  });

  it.each(["", "  "])("treats label %j as no label", async (label) => {
    const { orch, launched } = setup({ sessions: [] });
    expect((await orch.launch("FinPulse", label)).ok).toBe(true);
    expect(launched).toEqual([["d:/fin", "main"]]);
  });

  it.each(["working", "asking", "blocked"] as const)(
    "opens a side tab while main is %s",
    async (kind) => {
      const { orch, launched } = setup({
        sessions: [mainOf("d:/fin")],
        statuses: [
          status({
            workspaceId: "d:/fin",
            sessions: [sessionRow({ key: "d:/fin", kind })],
          }),
        ],
      });
      const out = await orch.launch("FinPulse");
      expect(out).toMatchObject({ ok: true, worktree: expect.any(String) });
      expect(launched).toEqual([["d:/fin", undefined]]);
    },
  );

  it("opens a side tab with no worktree in the vault while main is working", async () => {
    const { orch, launched } = setup({
      sessions: [mainOf("d:/vault")],
      statuses: [
        status({
          workspaceId: "d:/vault",
          sessions: [sessionRow({ key: "d:/vault", kind: "working" })],
        }),
      ],
    });
    const out = await orch.launch("Obsidian-vault");
    expect(out.ok && "worktree" in out).toBe(false);
    expect(launched).toEqual([["d:/vault", undefined]]);
  });

  it.each(["idle", "none"] as const)(
    "refuses while main is live and %s",
    async (kind) => {
      const { orch, launched } = setup({
        sessions: [mainOf("d:/fin")],
        statuses: [
          status({
            workspaceId: "d:/fin",
            sessions: [sessionRow({ key: "d:/fin", kind })],
          }),
        ],
      });
      const out = await orch.launch("FinPulse");
      expect(out).toEqual({
        ok: false,
        error: 'FinPulse already has a live session "main" — jarvis_send to it',
      });
      expect(launched).toEqual([]);
    },
  );

  it("passes a label through", async () => {
    const { orch, launched } = setup({ sessions: [mainOf("d:/vault")] });
    expect(await orch.launch("Obsidian-vault", "AeroGraph")).toEqual({
      ok: true,
      session: "AeroGraph",
    });
    expect(launched).toEqual([["d:/vault", "AeroGraph"]]);
  });

  it.each(["main", "MAIN", "Main"])(
    "launches the main-folder session for label %s in a code workspace",
    async (label) => {
      const { orch, launched } = setup({ sessions: [] });
      expect((await orch.launch("FinPulse", label)).ok).toBe(true);
      expect(launched).toEqual([["d:/fin", "main"]]);
    },
  );

  it("refuses main when the main tab is already live", async () => {
    const { orch, launched } = setup({ sessions: [mainOf("d:/aero")] });
    const out = await orch.launch("AeroGraph", "MAIN");
    expect(!out.ok && out.error).toContain("jarvis_send to it");
    expect(launched).toEqual([]);
  });

  it("passes the main label through for a vault workspace", async () => {
    const { orch, launched } = setup({ sessions: [] });
    expect((await orch.launch("Obsidian-vault", "main")).ok).toBe(true);
    expect(launched).toEqual([["d:/vault", "main"]]);
  });

  it("refuses a label whose session is already live", async () => {
    const { orch, launched } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "docs")],
    });
    const out = await orch.launch("AeroGraph", "docs");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("already has a live session");
    expect(launched).toEqual([]);
  });

  it("opens another session beside a busy main", async () => {
    const { orch, launched } = setup({
      statuses: [
        status({ sessions: [sessionRow({ key: "d:/aero", kind: "working" })] }),
      ],
    });
    expect(await orch.launch("AeroGraph")).toMatchObject({
      ok: true,
      session: "1",
    });
    expect(launched).toEqual([["d:/aero", undefined]]);
  });

  it("names the rail's workspaces when the target is unknown", async () => {
    const { orch, launched } = setup({ sessions: [] });
    const out = await orch.launch("Nope");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("AeroGraph");
    expect(launched).toEqual([]);
  });

  it("refuses the orchestrator itself", async () => {
    const { orch, launched } = setup({ sessions: [] });
    expect((await orch.launch("JARVIS")).ok).toBe(false);
    expect(launched).toEqual([]);
  });

  it("reports a spawn failure", async () => {
    const { orch } = setup({ sessions: [], launchFails: true });
    const out = await orch.launch("FinPulse");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("failed to start");
  });

  it("names the session's own folder when it asks to be trusted", async () => {
    const { orch, trustChecked } = setup({ sessions: [], trusted: false });
    const out = await orch.launch("FinPulse");
    expect(out).toEqual({
      ok: true,
      session: "main",
      trustPrompt: "D:\\fin",
    });
    expect(trustChecked).toEqual(["D:\\fin"]);
  });
});

describe("launch with prompt", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const SID = "0b5e6c1a-7f3d-4e2b-9a8c-1d2e3f4a5b6c";
  const closedMain: ClosedSession = {
    workspaceId: "d:/fin",
    label: "main",
    sessionId: SID,
    cwd: "D:\\fin",
    topic: "",
    closedAt: 0,
  };
  const typed = (writes: Array<[string, string]>) =>
    writes
      .filter(([k, d]) => k === "d:/fin" && !d.startsWith("<"))
      .map(([, d]) => d);

  // a resume whose menu is likely: the prompt is held until the user answers
  const held = async (over: Parameters<typeof setup>[0] = {}) => {
    const t = setup({
      sessions: [],
      closedSessions: [closedMain],
      resumeMenu: true,
      ...over,
    });
    const out = await t.orch.launch(
      "FinPulse",
      "main",
      true,
      undefined,
      "do x",
    );
    expect(out).toEqual({ ok: true, session: "main", held: true });
    expect(typed(t.writes)).toEqual([]);
    return t;
  };

  it("delivers the prompt to a settled fresh session", async () => {
    const { orch, writes } = setup({ sessions: [] });
    const out = await orch.launch(
      "FinPulse",
      undefined,
      false,
      undefined,
      "do x",
    );
    expect(out).toEqual({ ok: true, session: "main" });
    expect(typed(writes)).toEqual([sendPayload("do x")]);
    await vi.advanceTimersByTimeAsync(80);
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it("refuses a session that did not settle", async () => {
    const { orch, writes } = setup({ sessions: [], settles: false });
    expect(
      await orch.launch("FinPulse", undefined, false, undefined, "do x"),
    ).toEqual({
      ok: false,
      error: `FinPulse's session "main" did not settle — prompt not sent`,
    });
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
  });

  it("refuses an unsettled session without a prompt as not ready", async () => {
    const { orch } = setup({ sessions: [], settles: false });
    expect(await orch.launch("FinPulse")).toEqual({
      ok: false,
      error: `FinPulse's session "main" did not settle — not ready`,
    });
  });

  it("holds the prompt while the resume menu may be open", async () => {
    const { orch, writes } = await held();
    orch.resumeMenuKeyed("d:/fin", "\x1b[A");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.advanceTimersByTimeAsync(0);
    expect(writes.filter(([k]) => k === "d:/fin").slice(-2)).toEqual([
      ["d:/fin", "<wait>"],
      ["d:/fin", sendPayload("do x")],
    ]);
    await vi.advanceTimersByTimeAsync(80);
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it.each(["\x1b[I", "\x1b[O", "\x1b[<0;1;1M"])(
    "keeps the prompt held on the terminal report %j",
    async (report) => {
      const { orch, writes } = await held();
      orch.resumeMenuKeyed("d:/fin", report);
      await vi.runAllTimersAsync();
      expect(typed(writes)).toEqual([]);
    },
  );

  it("drops a held prompt when the session ends", async () => {
    // the PTY stays live here, so only the dropped prompt keeps the key silent
    const { orch, writes } = await held();
    orch.resumeMenuEnded("d:/fin");
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
  });

  it("drops a release whose session ends while it waits for quiet", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let hold = false;
    let resolveQuiet: (settled: boolean) => void = () => undefined;
    const { orch, writes } = await held({
      quiet: () =>
        hold
          ? new Promise<boolean>((r) => {
              resolveQuiet = r;
            })
          : undefined,
    });
    hold = true;
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    orch.resumeMenuEnded("d:/fin");
    // a new session's open() on the same key ends the old wait with false,
    // and the key has a live PTY again
    resolveQuiet(false);
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
    err.mockRestore();
  });

  it("releases a held prompt when the quiet misses its deadline", async () => {
    let hold = false;
    const { orch, writes } = await held({
      quiet: () => (hold ? Promise.resolve(false) : undefined),
    });
    hold = true;
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it("does not deliver a held prompt over typed text", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { orch, writes } = await held({ pendingInput: ["d:/fin"] });
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("refuses a send while a prompt is held", async () => {
    const { orch, writes } = await held();
    const out = await orch.send("FinPulse", "y", {
      session: "main",
      followUp: true,
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("resume menu");
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it("reports the resume menu open until a key answers it", async () => {
    const { orch } = await held();
    expect(orch.resumeMenuOpen("d:/fin")).toBe(true);
    orch.resumeMenuKeyed("d:/fin", "\x1b[B");
    expect(orch.resumeMenuOpen("d:/fin")).toBe(true);
    orch.resumeMenuKeyed("d:/fin", "1");
    expect(orch.resumeMenuOpen("d:/fin")).toBe(false);
    await vi.runAllTimersAsync();
  });

  it("leaves a session waiting on its resume menu open on an idle close", async () => {
    const { orch, closed, writes } = await held();
    expect(await orch.closeIfIdle("d:/fin")).toBe(false);
    expect(closed).toEqual([]);
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it.each(["asking", "blocked"] as const)(
    "does not deliver a held prompt to a session that is %s",
    async (kind) => {
      const err = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const { orch, writes } = await held({
        statuses: [
          status({
            workspaceId: "d:/fin",
            kind,
            sessions: [sessionRow({ key: "d:/fin", label: "main", kind })],
          }),
        ],
      });
      orch.resumeMenuKeyed("d:/fin", "\x1b");
      await vi.runAllTimersAsync();
      expect(typed(writes)).toEqual([]);
      expect(err).toHaveBeenCalled();
      err.mockRestore();
    },
  );

  it("holds the prompt of a menu-likely launch that did not settle", async () => {
    const { orch, writes } = await held({ settles: false });
    orch.resumeMenuKeyed("d:/fin", "\x1b");
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([sendPayload("do x"), "\r"]);
  });

  it("does not write into a trust question", async () => {
    const { orch, writes } = setup({ sessions: [], trusted: false });
    expect(
      await orch.launch("FinPulse", undefined, false, undefined, "do x"),
    ).toEqual({
      ok: true,
      session: "main",
      trustPrompt: "D:\\fin",
      sent: false,
    });
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
  });

  it("waits for a slash command", async () => {
    const { orch, writes, commandWaits } = setup({
      sessions: [],
      commandFinishes: false,
    });
    const out = orch.launch("FinPulse", undefined, false, undefined, "/clear");
    await vi.runAllTimersAsync();
    expect(await out).toEqual({ ok: true, session: "main", finished: false });
    expect(commandWaits).toEqual([["d:/fin", "/clear"]]);
    expect(typed(writes)).toEqual([sendPayload("/clear"), "\r"]);
  });

  it("launch without prompt is unchanged", async () => {
    const { orch, writes } = setup({ sessions: [] });
    expect(await orch.launch("FinPulse")).toEqual({
      ok: true,
      session: "main",
    });
    await vi.runAllTimersAsync();
    expect(typed(writes)).toEqual([]);
  });

  it("fails with did not start when no hook comes in 20 s", async () => {
    const { orch, writes, closed } = setup({ sessions: [], started: "never" });
    const out = orch.launch("FinPulse", undefined, false, undefined, "do x");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await out).toEqual({
      ok: false,
      error:
        'FinPulse\'s session "main" did not start: the tab ended or no hook was heard within 20 s — prompt not sent',
    });
    expect(typed(writes)).toEqual([]);
    expect(closed).toEqual([]);
  });

  it.each(["gone", "closed"] as const)(
    "fails at once when the tab ends before its hook (%s)",
    async (started) => {
      const { orch, writes, closed } = setup({ sessions: [], started });
      const res = await orch.launch(
        "FinPulse",
        undefined,
        false,
        undefined,
        "do x",
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("did not start");
      expect(typed(writes)).toEqual([]);
      expect(closed).toEqual([]);
    },
  );

  it("types only after SETTLE_MS of quiet after the hook", async () => {
    let ago = 0;
    const { orch, writes } = setup({ sessions: [], outputAgo: () => ago });
    const out = orch.launch("FinPulse", undefined, false, undefined, "do x");
    await vi.advanceTimersByTimeAsync(2_000);
    expect(typed(writes)).toEqual([]);
    ago = 1_000;
    await vi.advanceTimersByTimeAsync(100);
    expect(typed(writes)).toEqual([sendPayload("do x")]);
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
  });

  it("types at the cap when output never stops after the hook", async () => {
    const { orch, writes } = setup({ sessions: [], outputAgo: () => 0 });
    const out = orch.launch("FinPulse", undefined, false, undefined, "do x");
    await vi.advanceTimersByTimeAsync(19_900);
    expect(typed(writes)).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(typed(writes)).toContain(sendPayload("do x"));
    expect((await out).ok).toBe(true);
  });

  it("reports submitted after the hook", async () => {
    const { orch } = setup({ sessions: [], submits: "now" });
    const out = orch.launch("FinPulse", undefined, false, undefined, "do x");
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: true });
  });

  it("registers one start wait", async () => {
    const { orch, startWaits } = setup({ sessions: [] });
    const out = orch.launch("FinPulse", undefined, false, undefined, "do x");
    await vi.runAllTimersAsync();
    await out;
    expect(startWaits).toEqual(["d:/fin"]);
  });

  it("waits for the hook on a resume without a menu", async () => {
    const { orch } = setup({
      sessions: [],
      closedSessions: [closedMain],
      resumeMenu: false,
      started: "never",
    });
    const out = orch.launch("FinPulse", "main", true, undefined, "do x");
    await vi.advanceTimersByTimeAsync(20_000);
    const res = await out;
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("did not start");
  });

  it("no task: no start wait", async () => {
    const { orch, startWaits } = setup({ sessions: [], started: "never" });
    expect(await orch.launch("FinPulse")).toEqual({
      ok: true,
      session: "main",
    });
    expect(startWaits).toEqual([]);
  });

  it("returns at once when nothing will be typed", async () => {
    const untrusted = setup({
      sessions: [],
      trusted: false,
      started: "never",
    });
    const a = await untrusted.orch.launch(
      "FinPulse",
      undefined,
      false,
      undefined,
      "do x",
    );
    expect(a).toMatchObject({
      ok: true,
      trustPrompt: "D:\\fin",
      sent: false,
    });

    const unsettled = setup({
      sessions: [],
      settles: false,
      started: "never",
    });
    const b = await unsettled.orch.launch(
      "FinPulse",
      undefined,
      false,
      undefined,
      "do x",
    );
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.error).toContain("did not settle");

    await held({ started: "never" });
  });
});

describe("orchestrate.close", () => {
  it("closes the named session and passes on the kept folder", async () => {
    const { orch, closed } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      kept: "D:\\aero\\.worktrees\\1 (uncommitted changes)",
    });
    expect(await orch.close("AeroGraph", "1")).toEqual({
      ok: true,
      kept: "D:\\aero\\.worktrees\\1 (uncommitted changes)",
    });
    expect(closed).toEqual(["d:/aero#1"]);
  });

  it("passes on a damaged link target", async () => {
    const { orch } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      damaged: "D:/app/node_modules lost 2 entries (.bin, vitest)",
    });
    expect(await orch.close("AeroGraph", "1")).toEqual({
      ok: true,
      damaged: "D:/app/node_modules lost 2 entries (.bin, vitest)",
    });
  });

  it("answers ok alone when nothing stays on disk", async () => {
    const { orch, closed } = setup();
    expect(await orch.close("AeroGraph", "main")).toEqual({ ok: true });
    expect(closed).toEqual(["d:/aero"]);
  });

  it.each(["working", "asking", "blocked"] as const)(
    "refuses a %s session and closes nothing",
    async (kind) => {
      const { orch, closed } = setup({
        sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
        statuses: [
          status({
            sessions: [
              sessionRow({ key: "d:/aero", label: "main", kind: "idle" }),
              sessionRow({ key: "d:/aero#1", label: "1", kind }),
            ],
          }),
        ],
      });
      const out = await orch.close("AeroGraph", "1");
      expect(out.ok).toBe(false);
      if (!out.ok) expect(out.error).toContain(`busy (${kind})`);
      expect(closed).toEqual([]);
    },
  );

  // a long Bash call sends no hook, so staleness can read it idle while it runs
  it("refuses a terminal that printed output within the quiet window", async () => {
    const { orch, closed } = setup({ outputAgoMs: CLOSE_QUIET_MS - 1 });
    const out = await orch.close("AeroGraph", "main");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("output in the last 2 s");
    expect(closed).toEqual([]);
  });

  it("closes an exited session regardless of its last output", async () => {
    const { orch, closed } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      dead: ["d:/aero#1"],
      outputAgoMs: 0,
    });
    expect((await orch.close("AeroGraph", "1")).ok).toBe(true);
    expect(closed).toEqual(["d:/aero#1"]);
  });

  it("refuses the orchestrator itself", async () => {
    const { orch, closed } = setup({ sessions: [mainOf("d:/jarvis")] });
    expect((await orch.close("JARVIS", "main")).ok).toBe(false);
    expect(closed).toEqual([]);
  });

  it("refuses an unknown session, listing the open ones", async () => {
    const { orch, closed } = setup();
    const out = await orch.close("AeroGraph", "9");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("main");
    expect(closed).toEqual([]);
  });

  it("refuses an unknown workspace", async () => {
    const { orch, closed } = setup();
    expect((await orch.close("Nope", "main")).ok).toBe(false);
    expect(closed).toEqual([]);
  });
});

describe("orchestrate.closeIfIdle", () => {
  const withWorktree = (over: Parameters<typeof setup>[0] = {}) =>
    setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1")],
      ...over,
    });

  it("leaves a working session open", async () => {
    const { orch, closed } = withWorktree({
      statuses: [
        status({
          sessions: [
            sessionRow({ key: "d:/aero#1", label: "1", kind: "working" }),
          ],
        }),
      ],
    });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
    expect(closed).toEqual([]);
  });

  it("leaves a session open that printed 500 ms ago", async () => {
    const { orch, closed } = withWorktree({ outputAgoMs: 500 });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
    expect(closed).toEqual([]);
  });

  it("leaves a session open that holds unsent text", async () => {
    const { orch, closed } = withWorktree({
      outputAgoMs: CLOSE_QUIET_MS + 1,
      pendingInput: ["d:/aero#1"],
    });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
    expect(closed).toEqual([]);
  });

  it("leaves a session open that holds a draft", async () => {
    const { orch, closed } = withWorktree({
      outputAgoMs: CLOSE_QUIET_MS + 1,
      drafts: ["d:/aero#1"],
    });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
    expect(closed).toEqual([]);
  });

  it("closes an idle, quiet session once", async () => {
    const { orch, closed } = withWorktree({
      outputAgoMs: CLOSE_QUIET_MS + 1,
    });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(true);
    expect(closed).toEqual(["d:/aero#1"]);
  });

  it("closes the session whose own turn just ended, though it printed 500 ms ago", async () => {
    const { orch, closed } = withWorktree({ outputAgoMs: 500 });
    expect(await orch.closeIfIdle("d:/aero#1", true)).toBe(true);
    expect(closed).toEqual(["d:/aero#1"]);
  });

  describe("a turn that ended on a question", () => {
    const endedOn = (ended: "question" | "finished") =>
      withWorktree({
        outputAgoMs: CLOSE_QUIET_MS + 1,
        statuses: [
          status({
            sessions: [
              sessionRow({
                key: "d:/aero#1",
                label: "1",
                kind: "idle",
                ended,
              }),
            ],
          }),
        ],
      });

    it("stays open, with or without turnEnded", async () => {
      const { orch, closed } = endedOn("question");
      expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
      expect(await orch.closeIfIdle("d:/aero#1", true)).toBe(false);
      expect(closed).toEqual([]);
    });

    it("closes once the turn ended as finished", async () => {
      const { orch, closed } = endedOn("finished");
      expect(await orch.closeIfIdle("d:/aero#1")).toBe(true);
      expect(closed).toEqual(["d:/aero#1"]);
    });
  });

  it("leaves an unknown key alone", async () => {
    const { orch, closed } = withWorktree();
    expect(await orch.closeIfIdle("d:/aero#9")).toBe(false);
    expect(closed).toEqual([]);
  });

  describe("a tab with work outside its own turn", () => {
    const rows = (...sessions: ReturnType<typeof sessionRow>[]) =>
      withWorktree({
        outputAgoMs: CLOSE_QUIET_MS + 1,
        sessions: [
          mainOf("d:/aero"),
          worktreeOf("d:/aero", "1"),
          worktreeOf("d:/aero", "1-spec"),
        ],
        statuses: [status({ sessions })],
      });
    const own = { key: "d:/aero#1", label: "1", kind: "idle" as const };
    const peer = {
      key: "d:/aero#1-spec",
      label: "1-spec",
      peerOf: "d:/aero#1",
    };

    it("stays open while it waits on background work", async () => {
      const { orch, closed } = rows(
        sessionRow({ ...own, awaitingBackground: true }),
      );
      expect(orch.idleCloseRefusal("d:/aero#1")).toBe(
        "waiting on background work",
      );
      expect(await orch.closeIfIdle("d:/aero#1", true)).toBe(false);
      expect(closed).toEqual([]);
    });

    it.each([
      { kind: "working" as const },
      { kind: "asking" as const },
      { kind: "blocked" as const },
      { kind: "idle" as const, awaitingBackground: true },
      { kind: "idle" as const, ended: "question" as const },
    ])("stays open while its peer must stay: %o", async (busy) => {
      const { orch, closed } = rows(
        sessionRow(own),
        sessionRow({ ...peer, ...busy }),
      );
      expect(orch.idleCloseRefusal("d:/aero#1")).toContain(
        'its helper tab "1-spec" is ',
      );
      expect(await orch.closeIfIdle("d:/aero#1", true)).toBe(false);
      expect(closed).toEqual([]);
    });

    it("stays open while its peer holds a draft", () => {
      const { orch } = withWorktree({
        outputAgoMs: CLOSE_QUIET_MS + 1,
        sessions: [
          mainOf("d:/aero"),
          worktreeOf("d:/aero", "1"),
          worktreeOf("d:/aero", "1-spec"),
        ],
        statuses: [
          status({
            sessions: [sessionRow(own), sessionRow({ ...peer, kind: "idle" })],
          }),
        ],
        drafts: ["d:/aero#1-spec"],
      });
      expect(orch.idleCloseRefusal("d:/aero#1")).toBe(
        'its helper tab "1-spec" is holding unsent text',
      );
    });

    it("a peer's recent output neither holds the parent nor hides its draft", async () => {
      const withPeer = (drafts: string[]) =>
        withWorktree({
          outputAgoMs: 500,
          sessions: [
            mainOf("d:/aero"),
            worktreeOf("d:/aero", "1"),
            worktreeOf("d:/aero", "1-spec"),
          ],
          statuses: [
            status({
              sessions: [
                sessionRow(own),
                sessionRow({ ...peer, kind: "idle" }),
              ],
            }),
          ],
          drafts,
        }).orch;
      expect(
        await withPeer(["d:/aero#1-spec"]).closeIfIdle("d:/aero#1", true),
      ).toBe(false);
      expect(await withPeer([]).closeIfIdle("d:/aero#1", true)).toBe(true);
    });

    it("ignores the row of a peer that has already closed", () => {
      const { orch } = withWorktree({
        outputAgoMs: CLOSE_QUIET_MS + 1,
        statuses: [
          status({
            sessions: [sessionRow(own), sessionRow({ ...peer, kind: "none" })],
          }),
        ],
      });
      expect(orch.idleCloseRefusal("d:/aero#1")).toBeNull();
    });

    it("closes once its peer is idle", async () => {
      const { orch } = rows(
        sessionRow(own),
        sessionRow({ ...peer, kind: "idle" }),
      );
      expect(orch.idleCloseRefusal("d:/aero#1")).toBeNull();
      expect(await orch.closeIfIdle("d:/aero#1")).toBe(true);
    });
  });

  it("reports a close that did not work as false", async () => {
    const { orch } = withWorktree({
      outputAgoMs: CLOSE_QUIET_MS + 1,
      closeFails: true,
    });
    expect(await orch.closeIfIdle("d:/aero#1")).toBe(false);
  });

  it("names recent output with OUTPUT_REFUSAL", () => {
    const { orch } = withWorktree({ outputAgoMs: 500 });
    expect(orch.idleCloseRefusal("d:/aero#1")).toBe(OUTPUT_REFUSAL);
  });
});

describe("orchestrate.trust", () => {
  it("selects Yes with Down then Enter, as two writes", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", true)).toEqual({ ok: true });
    expect(writes).toEqual([
      ["d:/fin", "<wait>"],
      ["d:/fin", "\x1b[B"],
      ["d:/fin", "\r"],
    ]);
  });

  it("answers the named session, reading trust for its own folder", async () => {
    const { orch, writes, trustChecked } = setup({
      sessions: [mainOf("d:/fin"), worktreeOf("d:/fin", "1")],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", false, "1")).toEqual({ ok: true });
    expect(trustChecked).toEqual(["D:\\fin\\.worktrees\\1"]);
    expect(writes).toEqual([["d:/fin#1", "\r"]]);
  });

  it("refuses several live sessions with none named", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/fin"), worktreeOf("d:/fin", "1")],
      trusted: false,
    });
    const out = await orch.trust("FinPulse", true);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("several sessions");
    expect(writes).toEqual([]);
  });

  it("declines with Enter alone, on the highlighted No", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", false)).toEqual({ ok: true });
    expect(writes).toEqual([["d:/fin", "\r"]]);
  });

  it("sends no keys to a folder that is already trusted", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: true,
    });
    const out = await orch.trust("FinPulse", true);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("already trusted");
    expect(writes).toEqual([]);
  });

  it("sends no keys when the trust record cannot be read", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: null,
    });
    expect((await orch.trust("FinPulse", true)).ok).toBe(false);
    expect(writes).toEqual([]);
  });

  it("needs a live session", async () => {
    const { orch } = setup({ sessions: [], trusted: false });
    const out = await orch.trust("FinPulse", true);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("launch it first");
  });

  it("sends no keys to a session whose terminal has exited", async () => {
    const { orch, attempted } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: false,
      dead: ["d:/fin"],
    });
    const out = await orch.trust("FinPulse", false);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("has no session");
    expect(attempted).toEqual([]);
  });

  it("reports a session that exited instead of continuing", async () => {
    const { orch } = setup({
      sessions: [mainOf("d:/fin")],
      trusted: false,
      exitsOnKeys: true,
    });
    const out = await orch.trust("FinPulse", true);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("exited");
  });
});

describe("closed sessions", () => {
  const SID = "0b5e6c1a-7f3d-4e2b-9a8c-1d2e3f4a5b6c";
  const closedMain: ClosedSession = {
    workspaceId: "d:/fin",
    label: "main",
    sessionId: SID,
    cwd: "D:\fin",
    topic: "codex",
    closedAt: Date.UTC(2026, 10, 12, 4, 0),
  };

  it("lists a closed session as its own row, beside a live one", () => {
    const { orch } = setup({
      sessions: [mainOf("d:/fin")],
      closedSessions: [closedMain],
    });
    const rows = orch.list().filter((r) => r.name === "FinPulse");
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({
      session: "main",
      topic: "codex",
      live: false,
      status: "none",
      closed: true,
      closedAt: "2026-11-12T04:00:00.000Z",
    });
  });

  it("resumes a closed label in a new session", async () => {
    const { orch, launched, resumedIds } = setup({
      sessions: [],
      closedSessions: [closedMain],
    });
    expect(await orch.launch("FinPulse", "main", true)).toEqual({
      ok: true,
      session: "main",
    });
    expect(launched).toEqual([["d:/fin", "main"]]);
    expect(resumedIds).toEqual([SID]);
  });

  it("a launch without resume starts empty", async () => {
    const { orch, resumedIds } = setup({
      sessions: [],
      closedSessions: [closedMain],
    });
    expect((await orch.launch("FinPulse", "main")).ok).toBe(true);
    expect(resumedIds).toEqual([undefined]);
  });

  it("refuses a resume with no closed session of that label", async () => {
    const { orch, launched } = setup({ sessions: [] });
    const out = await orch.launch("FinPulse", "main", true);
    expect(out.ok).toBe(false);
    expect(launched).toEqual([]);
  });

  it("closes an idle live session of that label, then resumes", async () => {
    const { orch, closed, resumedIds } = setup({
      sessions: [mainOf("d:/fin")],
      closedSessions: [closedMain],
    });
    expect((await orch.launch("FinPulse", "main", true)).ok).toBe(true);
    expect(closed).toEqual(["d:/fin"]);
    expect(resumedIds).toEqual([SID]);
  });

  it("refuses to replace a busy live session of that label", async () => {
    const { orch, closed, launched } = setup({
      sessions: [mainOf("d:/fin")],
      closedSessions: [closedMain],
      statuses: [
        status({
          workspaceId: "d:/fin",
          sessions: [sessionRow({ key: "d:/fin", kind: "working" })],
        }),
      ],
    });
    const out = await orch.launch("FinPulse", "main", true);
    expect(out.ok).toBe(false);
    expect(closed).toEqual([]);
    expect(launched).toEqual([]);
  });

  const autoHolder = (): Sess => ({
    key: "d:/fin#auto",
    workspaceId: "d:/fin",
    label: "auto",
    cwd: "D:\\fin",
    worktree: false,
  });
  const closedAuto: ClosedSession = { ...closedMain, label: "Auto" };

  it("a resume replaces a holder whose label differs in case", async () => {
    const { orch, closed, resumedIds } = setup({
      sessions: [autoHolder()],
      closedSessions: [closedAuto],
    });
    expect((await orch.launch("FinPulse", "Auto", true)).ok).toBe(true);
    expect(closed).toEqual(["d:/fin#auto"]);
    expect(resumedIds).toEqual([SID]);
  });

  it("a refused resume names a pending question", async () => {
    const { orch } = setup({
      sessions: [autoHolder()],
      closedSessions: [closedAuto],
      statuses: [
        status({
          workspaceId: "d:/fin",
          kind: "idle",
          sessions: [
            sessionRow({
              key: "d:/fin#auto",
              label: "auto",
              ended: "question",
            }),
          ],
        }),
      ],
    });
    expect(await orch.launch("FinPulse", "Auto", true)).toEqual({
      ok: false,
      error: `FinPulse's live session "auto" is waiting on your answer to its question — it was not replaced`,
    });
  });

  it("a refused resume names background work", async () => {
    const { orch, closed } = setup({
      sessions: [autoHolder()],
      closedSessions: [closedAuto],
      statuses: [
        status({
          workspaceId: "d:/fin",
          kind: "idle",
          sessions: [
            sessionRow({
              key: "d:/fin#auto",
              label: "auto",
              awaitingBackground: true,
            }),
          ],
        }),
      ],
    });
    const out = await orch.launch("FinPulse", "Auto", true);
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("waiting on background work");
    expect(closed).toEqual([]);
  });

  it("closeIfIdle leaves a key no workspace owns", async () => {
    const { orch, closed } = setup({ sessions: [] });
    expect(await orch.closeIfIdle("d:/nowhere#9")).toBe(false);
    expect(closed).toEqual([]);
  });

  it("a refused resume names unsent text", async () => {
    const { orch } = setup({
      sessions: [autoHolder()],
      closedSessions: [closedAuto],
      drafts: ["d:/fin#auto"],
    });
    expect(await orch.launch("FinPulse", "Auto", true)).toEqual({
      ok: false,
      error: `FinPulse's live session "auto" is holding unsent text — it was not replaced`,
    });
  });

  describe("askResumeMenu", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const raised = () => {
      const t = setup({ sessions: [] });
      const done = vi.fn();
      void t.orch.askResumeMenu("d:/fin", "d:/fin").then(done);
      return { ...t, done };
    };
    const settle = () => vi.advanceTimersByTimeAsync(0);

    it("raises the confirm and stays pending past an arrow key", async () => {
      const { orch, asked, done } = raised();
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatchObject({
        sessionKey: "d:/fin",
        source: "confirm",
      });
      orch.resumeMenuKeyed("d:/fin", "\x1b[B");
      await settle();
      expect(done).not.toHaveBeenCalled();
      expect(orch.resumeMenuOpen("d:/fin")).toBe(true);
      orch.resumeMenuKeyed("d:/fin", "\x1b");
      await settle();
      expect(done).toHaveBeenCalledTimes(1);
      expect(orch.resumeMenuOpen("d:/fin")).toBe(false);
    });

    it.each(["\x1b[I", "\x1b[O", "\x1b[<0;1;1M"])(
      "ignores the terminal report %j",
      async (report) => {
        const { orch, done } = raised();
        orch.resumeMenuKeyed("d:/fin", report);
        await settle();
        expect(done).not.toHaveBeenCalled();
        expect(orch.resumeMenuOpen("d:/fin")).toBe(true);
      },
    );

    it("resolves when the session ends", async () => {
      const { orch, done } = raised();
      orch.resumeMenuEnded("d:/fin");
      await settle();
      expect(done).toHaveBeenCalledTimes(1);
    });

    it("resolves every caller of a key already open", async () => {
      const { orch, done } = raised();
      const second = vi.fn();
      void orch.askResumeMenu("d:/fin", "d:/fin").then(second);
      orch.resumeMenuKeyed("d:/fin", "\x1b");
      await settle();
      expect(done).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
    });
  });

  describe("resume menu", () => {
    const resumed = async (resumeMenu: boolean) => {
      const t = setup({
        sessions: [],
        closedSessions: [closedMain],
        resumeMenu,
      });
      expect((await t.orch.launch("FinPulse", "main", true)).ok).toBe(true);
      return t;
    };

    it("raises an Esc-only panel when the menu is likely", async () => {
      const { asked } = await resumed(true);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatchObject({
        sessionKey: "d:/fin",
        source: "confirm",
        questions: [{ options: [{ label: "Resume as-is", keys: "\x1b" }] }],
      });
    });

    it("raises nothing when the menu is unlikely", async () => {
      const { orch, asked } = await resumed(false);
      expect(asked).toEqual([]);
      expect((await orch.send("FinPulse", "hi", { followUp: true })).ok).toBe(
        true,
      );
    });

    it("raises nothing for a launch without resume", async () => {
      const t = setup({ sessions: [], resumeMenu: true });
      expect((await t.orch.launch("FinPulse", "main")).ok).toBe(true);
      expect(t.asked).toEqual([]);
    });

    it("refuses a send while the menu may be open", async () => {
      const { orch, attempted } = await resumed(true);
      const out = await orch.send("FinPulse", "hi");
      expect(out.ok).toBe(false);
      expect(attempted).toEqual([]);
    });

    it("an arrow key leaves the gate shut", async () => {
      const { orch, asked } = await resumed(true);
      orch.resumeMenuKeyed("d:/fin", "\x1b[B");
      expect(asked).toHaveLength(1);
      expect((await orch.send("FinPulse", "hi")).ok).toBe(false);
    });

    it("any other key closes the panel and opens the gate", async () => {
      const { orch, asked } = await resumed(true);
      orch.resumeMenuKeyed("d:/fin", "\x1b");
      expect(asked[1]).toMatchObject({ sessionKey: "d:/fin", questions: [] });
      expect((await orch.send("FinPulse", "hi", { followUp: true })).ok).toBe(
        true,
      );
    });

    it("a key in another session changes nothing", async () => {
      const { orch, asked } = await resumed(true);
      orch.resumeMenuKeyed("d:/aero", "\r");
      expect(asked).toHaveLength(1);
    });

    it("the session's exit opens the gate", async () => {
      const { orch } = await resumed(true);
      orch.resumeMenuEnded("d:/fin");
      expect((await orch.send("FinPulse", "hi", { followUp: true })).ok).toBe(
        true,
      );
    });
  });
});

describe("sendPayload control characters", () => {
  it("sendPayload drops C0 controls but keeps tabs and newlines", () => {
    expect(sendPayload("a\x07b\tc")).toBe("ab\tc");
    const out = sendPayload("x\x00\ny\x7f");
    expect(out).toContain("x\ny");
    expect(out).not.toContain("\x00");
    expect(out).not.toContain("\x7f");
  });
});

describe("orchestrate with a Codex session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const UNFINISHED =
    'AeroGraph\'s Codex session "main" has not ended its turn — wait for its finish, or send with fresh: true';

  const liveCodex = (
    state: ReadyState | undefined,
    row: Partial<SessionStatus>,
  ) =>
    setup({
      sessions: [{ ...mainOf("d:/aero"), agent: "codex" }],
      readyStates: state === undefined ? {} : { "d:/aero": state },
      statuses: [
        status({
          workspaceId: "d:/aero",
          sessions: [sessionRow({ key: "d:/aero", label: "main", ...row })],
        }),
      ],
    });

  it("a fresh send launches Codex, skips the trust check and writes the prompt", async () => {
    const { orch, writes, launchedAgents, trustChecked } = setup({
      trusted: false,
    });
    const out = orch.send("AeroGraph", "To-do task: x", {
      fresh: true,
      agent: "codex",
    });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "1",
      worktree: "D:\\aero\\.worktrees\\1",
    });
    expect(launchedAgents).toEqual(["codex"]);
    expect(trustChecked).toEqual([]);
    expect(writes).toEqual([
      ["d:/aero#1", "<wait>"],
      ["d:/aero#1", "To-do task: x"],
      ["d:/aero#1", "\r"],
    ]);
  });

  it.each(["starting", "ready"] as const)(
    "delivers to a live session that is %s",
    async (state) => {
      const { orch, writes } = liveCodex(state, { kind: "working" });
      expect(await orch.send("AeroGraph", "go")).toEqual({
        ok: true,
        session: "main",
      });
      expect(writes).toEqual([["d:/aero", "go"]]);
    },
  );

  it("refuses a used session that is still working", async () => {
    const { orch, writes } = liveCodex("used", { kind: "working" });
    const out = await orch.send("AeroGraph", "go");
    expect(out).toEqual({ ok: false, error: UNFINISHED });
    expect(out.ok === false && out.error).toContain("fresh: true");
    expect(writes).toEqual([]);
  });

  it("refuses a used session that is idle without an ending", async () => {
    const { orch, writes } = liveCodex("used", { kind: "idle" });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: false,
      error: UNFINISHED,
    });
    expect(writes).toEqual([]);
  });

  it("delivers to a used session whose turn finished", async () => {
    const { orch, writes } = liveCodex("used", {
      kind: "idle",
      ended: "finished",
    });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: true,
      session: "main",
    });
    expect(writes).toEqual([["d:/aero", "go"]]);
  });

  it("keeps the asking refusal first", async () => {
    const { orch } = liveCodex("used", { kind: "asking" });
    const out = await orch.send("AeroGraph", "go");
    expect(out.ok === false && out.error).toContain("is asking");
  });

  it("sends to a working Claude session as before", async () => {
    const { orch, writes } = liveCodex(undefined, { kind: "working" });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: true,
      session: "main",
    });
    expect(writes).toEqual([["d:/aero", "go"]]);
  });

  it("lists each session's agent, Claude when none is recorded", () => {
    const { orch } = setup({
      sessions: [
        mainOf("d:/aero"),
        { ...worktreeOf("d:/aero", "1"), agent: "codex" },
      ],
    });
    const aero = orch.list().filter((r) => r.name === "AeroGraph");
    expect(aero.map((r) => [r.session, r.agent])).toEqual([
      ["main", "claude"],
      ["1", "codex"],
    ]);
  });

  it("launches Codex, and a resume ignores the agent", async () => {
    const fresh = setup({ sessions: [], trusted: false });
    const out = fresh.orch.launch("FinPulse", undefined, false, "codex");
    await vi.runAllTimersAsync();
    expect(await out).toEqual({ ok: true, session: "main" });
    expect(fresh.launchedAgents).toEqual(["codex"]);
    expect(fresh.trustChecked).toEqual([]);

    const resumed = setup({
      sessions: [],
      closedSessions: [
        {
          workspaceId: "d:/fin",
          label: "main",
          sessionId: "0c6f0e4e-6b8c-4a43-9d39-0f1d6b2c3a10",
          cwd: "D:\\fin",
          topic: "",
          closedAt: 0,
        },
      ],
    });
    const back = resumed.orch.launch("FinPulse", "main", true, "codex");
    await vi.runAllTimersAsync();
    expect((await back).ok).toBe(true);
    expect(resumed.launchedAgents).toEqual([undefined]);
  });
});

describe("orchestrate after the final Codex fixes", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("delivers to a Codex session interrupted mid-turn, idle without an ending", async () => {
    const gate = createReadyGate();
    gate.open("d:/aero");
    gate.note("d:/aero", "UserPromptSubmit");
    gate.note("d:/aero", "Interrupt");
    const state = gate.state("d:/aero");
    const { orch, writes } = setup({
      sessions: [{ ...mainOf("d:/aero"), agent: "codex" }],
      readyStates: state === undefined ? {} : { "d:/aero": state },
      statuses: [
        status({
          workspaceId: "d:/aero",
          sessions: [sessionRow({ key: "d:/aero", kind: "idle" })],
        }),
      ],
    });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: true,
      session: "main",
    });
    expect(writes).toEqual([["d:/aero", "go"]]);
  });

  it("trust types nothing into a Codex session", async () => {
    const { orch, writes, trustChecked } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "codex" }],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", true)).toEqual({
      ok: false,
      error:
        'FinPulse\'s session "main" runs Codex — ask the user whether they trust D:\\fin for Codex, then call jarvis_trust with agent: "codex" and accept',
    });
    expect(writes).toEqual([]);
    expect(trustChecked).toEqual([]);
  });

  it("trust answers a Claude session as before", async () => {
    const { orch, writes } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "claude" }],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", false)).toEqual({ ok: true });
    expect(writes).toEqual([["d:/fin", "\r"]]);
  });

  it("points a failed Codex launch at the Codex app or codex.exe", async () => {
    const { orch } = setup({
      sessions: [],
      launchFails: true,
      launchError: "Codex not found",
    });
    expect(await orch.launch("FinPulse", undefined, false, "codex")).toEqual({
      ok: false,
      error:
        "FinPulse's session failed to start — Codex not found: install the Codex app or put codex.exe on PATH",
    });
  });

  it("keeps the claude CLI advice for every other launch failure", async () => {
    const { orch } = setup({ sessions: [], launchFails: true });
    expect(await orch.launch("FinPulse")).toEqual({
      ok: false,
      error:
        "FinPulse's session failed to start — is the claude CLI on PATH? (spawn ENOENT)",
    });
  });
});

describe("orchestrate with an Antigravity session", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const TRUST = (ws: string, label: string, root: string) =>
    `${ws}'s Antigravity session "${label}" shows its trust question — ask the user in the question panel whether they trust ${root} for Antigravity, then call jarvis_trust with agent: "antigravity", session: "${label}" and accept`;

  const liveAgy = (
    over: {
      state?: ReadyState;
      row?: Partial<SessionStatus>;
      agentTrusted?: boolean | null;
    } = {},
  ) =>
    setup({
      sessions: [{ ...mainOf("d:/aero"), agent: "antigravity" }],
      readyStates: over.state === undefined ? {} : { "d:/aero": over.state },
      agentTrusted: over.agentTrusted,
      statuses: [
        status({
          workspaceId: "d:/aero",
          sessions: [
            sessionRow({ key: "d:/aero", label: "main", ...over.row }),
          ],
        }),
      ],
    });

  it("a launch into an untrusted folder opens the tab and writes nothing", async () => {
    const { orch, attempted, launchedAgents, agentTrustChecked } = setup({
      sessions: [],
      agentTrusted: false,
    });
    const out = orch.launch("FinPulse", undefined, false, "antigravity");
    await vi.runAllTimersAsync();
    const res = await out;
    expect(res).toEqual({
      ok: false,
      error: TRUST("FinPulse", "main", "D:\\fin"),
      session: "main",
    });
    expect(res).not.toHaveProperty("trustPrompt");
    expect(launchedAgents).toEqual(["antigravity"]);
    expect(agentTrustChecked).toEqual([["antigravity", "D:\\fin"]]);
    expect(attempted).toEqual([]);
  });

  it("a fresh send into an untrusted folder does not type the prompt", async () => {
    const { orch, attempted, launched, agentTrustChecked } = setup({
      agentTrusted: false,
    });
    const out = orch.send("AeroGraph", "To-do task: x", {
      fresh: true,
      agent: "antigravity",
    });
    await vi.runAllTimersAsync();
    const res = await out;
    expect(res).toEqual({
      ok: false,
      error: TRUST("AeroGraph", "1", "D:\\aero"),
      session: "1",
      worktree: "D:\\aero\\.worktrees\\1",
    });
    expect(res).not.toHaveProperty("trustPrompt");
    expect(launched).toEqual([["d:/aero", undefined]]);
    expect(agentTrustChecked).toEqual([
      ["antigravity", "D:\\aero\\.worktrees\\1"],
    ]);
    expect(attempted).toEqual([]);
  });

  it("a launch into a trusted folder succeeds as today", async () => {
    const { orch, trustChecked } = setup({
      sessions: [],
      agentTrusted: true,
    });
    const out = orch.launch("FinPulse", undefined, false, "antigravity");
    await vi.runAllTimersAsync();
    expect(await out).toEqual({ ok: true, session: "main" });
    expect(trustChecked).toEqual([]);
  });

  it("a fresh send into a trusted folder types the prompt", async () => {
    const { orch, writes } = setup({ agentTrusted: true });
    const out = orch.send("AeroGraph", "go", {
      fresh: true,
      agent: "antigravity",
    });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "1",
      worktree: "D:\\aero\\.worktrees\\1",
    });
    expect(writes).toEqual([
      ["d:/aero#1", "<wait>"],
      ["d:/aero#1", "go"],
      ["d:/aero#1", "\r"],
    ]);
  });

  it("a Claude launch reads Claude Code's trust record, not an agent list", async () => {
    const { orch, trustChecked, agentTrustChecked } = setup({
      sessions: [],
      trusted: false,
      agentTrusted: false,
    });
    const out = orch.launch("FinPulse");
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "main",
      trustPrompt: "D:\\fin",
    });
    expect(trustChecked).toEqual(["D:\\fin"]);
    expect(agentTrustChecked).toEqual([]);
  });

  it("refuses a send to an open session still showing its trust question", async () => {
    const { orch, attempted } = liveAgy({
      agentTrusted: false,
      row: { kind: "asking" },
    });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: false,
      error: TRUST("AeroGraph", "main", "D:\\aero"),
    });
    expect(attempted).toEqual([]);
  });

  it("reads a send's trust with the flags its session was launched with", async () => {
    const { orch, agentTrustLaunches } = setup({
      sessions: [{ ...mainOf("d:/aero"), agent: "codex", dangerous: true }],
      agentTrusted: true,
      readyStates: { "d:/aero": "used" },
      statuses: [
        status({
          workspaceId: "d:/aero",
          sessions: [
            sessionRow({ key: "d:/aero", kind: "idle", ended: "finished" }),
          ],
        }),
      ],
    });
    await orch.send("AeroGraph", "go");
    expect(agentTrustLaunches).toEqual([{ dangerous: true, readOnly: false }]);
  });

  it("delivers to a trusted open session whose turn ended", async () => {
    const { orch, writes } = liveAgy({
      agentTrusted: true,
      state: "used",
      row: { kind: "idle", ended: "finished" },
    });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: true,
      session: "main",
    });
    expect(writes).toEqual([["d:/aero", "go"]]);
  });

  it("refuses a used session that has not ended its turn, naming Antigravity", async () => {
    const { orch, attempted } = liveAgy({
      agentTrusted: true,
      state: "used",
      row: { kind: "working" },
    });
    expect(await orch.send("AeroGraph", "go")).toEqual({
      ok: false,
      error:
        'AeroGraph\'s Antigravity session "main" has not ended its turn — wait for its finish, or send with fresh: true',
    });
    expect(attempted).toEqual([]);
  });

  it("trust types nothing into an Antigravity session", async () => {
    const { orch, attempted, trustChecked } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "antigravity" }],
      trusted: false,
    });
    expect(await orch.trust("FinPulse", true)).toEqual({
      ok: false,
      error:
        'FinPulse\'s session "main" runs Antigravity — ask the user whether they trust D:\\fin for Antigravity, then call jarvis_trust with agent: "antigravity" and accept',
    });
    expect(attempted).toEqual([]);
    expect(trustChecked).toEqual([]);
  });

  it("points a failed launch at the Antigravity CLI", async () => {
    const { orch } = setup({
      sessions: [],
      launchFails: true,
      launchError: "Antigravity not found",
    });
    expect(
      await orch.launch("FinPulse", undefined, false, "antigravity"),
    ).toEqual({
      ok: false,
      error:
        "FinPulse's session failed to start — Antigravity not found: install the Antigravity CLI (agy)",
    });
  });
});

describe("orchestrate.checkQuiet", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const T0 = 1_000_000;
  const rows = (kind: SessionStatus["kind"]) => [
    status({ sessions: [sessionRow({ key: "d:/aero", kind })] }),
  ];

  it("queues one quiet finish once an idle session stays silent for QUIET_MS", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    orch.checkQuiet(T0 + QUIET_MS * 2);
    expect(nudges).toEqual([["AeroGraph", "main"]]);
    await expect(orch.watch(1)).resolves.toEqual({
      workspace: "AeroGraph",
      session: "main",
      ended: "quiet",
      message: "No finish 10 minutes after the last send; the session is idle.",
    });
  });

  it("queues nothing when the session finished in between", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    orch.checkQuiet(T0);
    orch.publishFinish("d:/aero", "done");
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toHaveLength(1);
  });

  it("does not track a slash command", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "/clear");
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toEqual([]);
  });

  it("restarts the clock when the session was asking", async () => {
    const statuses = rows("idle");
    const { orch, nudges } = setup({ statuses });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    statuses[0].sessions[0].kind = "asking";
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toEqual([]);
    statuses[0].sessions[0].kind = "idle";
    orch.checkQuiet(T0 + QUIET_MS + 1);
    orch.checkQuiet(T0 + QUIET_MS * 2);
    expect(nudges).toEqual([]);
    orch.checkQuiet(T0 + QUIET_MS + 1 + QUIET_MS);
    expect(nudges).toHaveLength(1);
  });

  it("reports one finish for two sends to the same session", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "first", { followUp: true });
    await orch.send("AeroGraph", "second", { followUp: true });
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    orch.checkQuiet(T0 + QUIET_MS * 2);
    expect(nudges).toHaveLength(1);
  });

  it("says the session has closed when its PTY died without a close", async () => {
    const crashed = setup({ statuses: rows("idle") });
    await crashed.orch.send("AeroGraph", "run the fix", { followUp: true });
    crashed.live.delete("d:/aero");
    crashed.orch.checkQuiet(T0);
    crashed.orch.checkQuiet(T0 + QUIET_MS);
    await expect(crashed.orch.watch(1)).resolves.toMatchObject({
      ended: "quiet",
      message:
        "No finish 10 minutes after the last send; the session has closed.",
    });
  });

  it("reports nothing for a session closed through close", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    await orch.close("AeroGraph", "main");
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toEqual([]);
  });

  it("reports nothing for a session closed through closeIfIdle", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    expect(await orch.closeIfIdle("d:/aero")).toBe(true);
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toEqual([]);
  });

  it("reports nothing for a send forgotten by a close from the UI", async () => {
    const { orch, nudges } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    orch.forgetSend("d:/aero");
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    expect(nudges).toEqual([]);
  });

  it("never reports a session waiting on background work", async () => {
    const statuses = rows("idle");
    statuses[0].sessions[0].awaitingBackground = true;
    const { orch, nudges } = setup({ statuses });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    orch.checkQuiet(T0 + QUIET_MS * 2);
    expect(nudges).toEqual([]);
  });

  it("a background finish keeps the quiet watch", async () => {
    const { orch } = setup({ statuses: rows("idle") });
    await orch.send("AeroGraph", "run the fix", { followUp: true });
    orch.publishFinish("d:/aero", "tests run", "background");
    await expect(orch.watch(1)).resolves.toMatchObject({
      ended: "background",
      message: "tests run",
    });
    orch.checkQuiet(T0);
    orch.checkQuiet(T0 + QUIET_MS);
    await expect(orch.watch(1)).resolves.toMatchObject({ ended: "quiet" });
  });
});

describe("orchestrate auto-approved gates", () => {
  it("attaches the noted gates to the next finish only", async () => {
    const { orch } = setup();
    orch.noteAutoApproved("d:/aero", ["spec"]);
    orch.noteAutoApproved("d:/aero", ["plan", "spec"]);
    orch.publishFinish("d:/aero", "done");
    orch.publishFinish("d:/aero", "again");
    const first = (await orch.watch(1)) as Finish;
    const second = (await orch.watch(1)) as Finish;
    expect(first.autoApproved).toEqual(["spec", "plan"]);
    expect(second.autoApproved).toBeUndefined();
  });

  it("carries an auto-answered review on the next finish", async () => {
    const { orch } = setup();
    orch.noteAutoApproved("d:/aero", ["review", "spec"]);
    orch.publishFinish("d:/aero", "done");
    expect(((await orch.watch(1)) as Finish).autoApproved).toEqual([
      "review",
      "spec",
    ]);
  });

  it("keeps the gates when the finish is empty", async () => {
    const { orch } = setup();
    orch.noteAutoApproved("d:/aero", ["release"]);
    orch.publishFinish("d:/aero", "  ");
    orch.publishFinish("d:/aero", "done");
    expect(((await orch.watch(1)) as Finish).autoApproved).toEqual(["release"]);
  });

  it("drops the noted gates when the session closes", async () => {
    const { orch } = setup();
    orch.noteAutoApproved("d:/aero", ["spec"]);
    orch.forgetSend("d:/aero");
    orch.publishFinish("d:/aero", "done");
    expect(((await orch.watch(1)) as Finish).autoApproved).toBeUndefined();
  });
});

describe("openPeer", () => {
  const aero = workspaces.find((w) => w.id === "d:/aero") as Workspace;
  const tab: TabOptions = {
    model: "sonnet",
    readOnly: true,
    dangerous: false,
    peerOf: "first",
    branch: "peer/first-review-claude",
    startPoint: "a".repeat(40),
  };

  it("launches with the tab options, waits for quiet and types nothing", async () => {
    const {
      orch,
      launchedTabs,
      launchedAgents,
      writes,
      delegated,
      startWaits,
    } = setup();
    const out = await orch.openPeer(aero, "first-review-claude", "claude", tab);
    expect(out).toEqual({ ok: true, key: "d:/aero#first-review-claude" });
    expect(launchedTabs).toEqual([tab]);
    expect(launchedAgents).toEqual(["claude"]);
    expect(writes).toEqual([["d:/aero#first-review-claude", "<wait>"]]);
    expect(delegated).toEqual([]);
    expect(startWaits).toEqual(["d:/aero#first-review-claude"]);
  });

  describe("a tab without a branch of its own", () => {
    const detailsTab: TabOptions = {
      readOnly: true,
      dangerous: false,
      peerOf: "main",
      model: "sonnet",
    };

    it("takes the next free label when it must be unique", async () => {
      const { orch, launchedUnique, launchedTabs } = setup({
        sessions: [worktreeOf("d:/aero", "details")],
      });
      const out = await orch.openPeer(
        aero,
        "details",
        "claude",
        detailsTab,
        true,
      );
      expect(out).toEqual({ ok: true, key: "d:/aero#details-2" });
      expect(launchedUnique).toEqual([true]);
      expect(launchedTabs).toEqual([detailsTab]);
    });

    it("keeps the label as given when unique is not asked for", async () => {
      const { orch, launchedUnique } = setup();
      await orch.openPeer(aero, "details", "claude", detailsTab);
      expect(launchedUnique).toEqual([false]);
    });

    it("closes an unsettled tab against the usual start point", async () => {
      const { orch, closed, closedAgainst } = setup({ settles: false });
      const out = await orch.openPeer(
        aero,
        "details",
        "claude",
        detailsTab,
        true,
      );
      expect(out.ok).toBe(false);
      expect(closed).toEqual(["d:/aero#details"]);
      expect(closedAgainst).toEqual([undefined]);
    });
  });

  it("closes a tab that did not settle against its start point and refuses", async () => {
    const { orch, closed, closedAgainst } = setup({ settles: false });
    const out = await orch.openPeer(aero, "first-review-claude", "claude", tab);
    expect(out.ok).toBe(false);
    expect(closed).toEqual(["d:/aero#first-review-claude"]);
    expect(closedAgainst).toEqual([tab.startPoint]);
  });

  it("refuses an untrusted Antigravity repo before launching", async () => {
    const {
      orch,
      launchedAgents,
      closed,
      agentTrustChecked,
      agentTrustLaunches,
    } = setup({ agentTrusted: false });
    const out = await orch.openPeer(aero, "first-review-agy", "antigravity", {
      readOnly: true,
      dangerous: false,
      peerOf: "first",
      branch: "peer/first-review-agy",
      startPoint: "a".repeat(40),
    });
    expect(out.ok).toBe(false);
    expect(launchedAgents).toEqual([]);
    expect(closed).toEqual([]);
    expect(agentTrustChecked).toEqual([["antigravity", aero.rootPath]]);
    expect(agentTrustLaunches).toEqual([{ dangerous: false, readOnly: true }]);
    const error = (out as { error: string }).error;
    expect(error).toContain("peer_trust");
    expect(error).toContain('header "Trust"');
    expect(error).toContain(`Trust ${aero.rootPath} for Antigravity?`);
    expect(error).toContain(`"Don't trust"`);
    expect(error).toContain("call peer_open again");
    expect(error).not.toContain("jarvis_trust");
  });

  it("reads the agent's trust for the peer's worktree and closes a tab left on it", async () => {
    const { orch, closed, closedAgainst, agentTrustChecked } = setup({
      agentTrustedFor: (cwd) => cwd === aero.rootPath,
    });
    const out = await orch.openPeer(aero, "first-review-agy", "antigravity", {
      readOnly: true,
      dangerous: false,
      peerOf: "first",
      branch: "peer/first-review-agy",
      startPoint: "a".repeat(40),
    });
    const folder = "D:\\aero\\.worktrees\\first-review-agy";
    expect(out.ok).toBe(false);
    expect(agentTrustChecked).toEqual([
      ["antigravity", aero.rootPath],
      ["antigravity", folder],
    ]);
    const error = (out as { error: string }).error;
    expect(error).toContain("peer_trust");
    expect(error).not.toContain("jarvis_trust");
    expect(closed).toEqual(["d:/aero#first-review-agy"]);
    expect(closedAgainst).toEqual(["a".repeat(40)]);
  });

  it("refuses a Claude peer that sends no hook within 20 s and closes it", async () => {
    vi.useFakeTimers();
    try {
      const { orch, closed, closedAgainst } = setup({ started: "never" });
      const out = orch.openPeer(aero, "first-review-claude", "claude", tab);
      await vi.advanceTimersByTimeAsync(20_000);
      const res = await out;
      expect(res.ok).toBe(false);
      expect((res as { error: string }).error).toContain("did not start");
      expect((res as { error: string }).error).toContain(
        "no hook was heard within 20 s",
      );
      expect(closed).toEqual(["d:/aero#first-review-claude"]);
      expect(closedAgainst).toEqual([tab.startPoint]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses at once when the tab ends before its first hook", async () => {
    const { orch, closed } = setup({ started: "gone" });
    const res = await orch.openPeer(aero, "first-review-claude", "claude", tab);
    expect((res as { error: string }).error).toContain(
      "the tab ended or no hook",
    );
    expect(closed).toEqual(["d:/aero#first-review-claude"]);
  });

  it("does not close a second time a tab the user closed during the wait", async () => {
    const { orch, closed } = setup({ started: "closed" });
    const res = await orch.openPeer(aero, "first-review-claude", "claude", tab);
    expect((res as { error: string }).error).toContain("did not start");
    expect(closed).toEqual([]);
  });

  it("waits for SETTLE_MS of quiet after the first hook", async () => {
    vi.useFakeTimers();
    try {
      let ago = 0; // output still arriving
      const { orch } = setup({ outputAgo: () => ago });
      let done = false;
      const out = orch
        .openPeer(aero, "first-review-claude", "claude", tab)
        .then((r) => ((done = true), r));
      await vi.advanceTimersByTimeAsync(2_000);
      expect(done).toBe(false);
      ago = 1_000;
      await vi.advanceTimersByTimeAsync(500);
      expect(await out).toEqual({
        ok: true,
        key: "d:/aero#first-review-claude",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns ok at the budget when output never stops after the hook", async () => {
    vi.useFakeTimers();
    try {
      const { orch } = setup({ outputAgo: () => 0 });
      const out = orch.openPeer(aero, "first-review-claude", "claude", tab);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(await out).toEqual({
        ok: true,
        key: "d:/aero#first-review-claude",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps today's refusal for an unsettled or untrusted Claude peer", async () => {
    // no fake timers: awaiting the never-settling `started` would hang here
    const unsettled = setup({ settles: false, started: "never" });
    const a = await unsettled.orch.openPeer(
      aero,
      "first-review-claude",
      "claude",
      tab,
    );
    expect((a as { error: string }).error).toContain("did not settle");
    const untrusted = setup({ trusted: false, started: "never" });
    const b = await untrusted.orch.openPeer(
      aero,
      "first-review-claude",
      "claude",
      tab,
    );
    expect((b as { error: string }).error).toContain("trust question");
  });

  it("never waits for a hook on a Codex or Antigravity peer", async () => {
    const codex = setup({ started: "never" });
    await codex.orch.openPeer(aero, "first-review-codex", "codex", {
      ...tab,
      model: undefined,
    });
    expect(codex.startWaits).toEqual([]);
    const agy = setup({ started: "never", agentTrusted: true });
    await agy.orch.openPeer(aero, "first-review-agy", "antigravity", {
      ...tab,
      model: undefined,
    });
    expect(agy.startWaits).toEqual([]);
  });

  it("a hook heard late still gets up to 3 s to go quiet", async () => {
    vi.useFakeTimers();
    try {
      const start = Date.now();
      const { orch } = setup({
        started: () =>
          new Promise<boolean>((r) => setTimeout(() => r(true), 19_500)),
        outputAgo: () => (Date.now() - start < 21_000 ? 0 : 1_000),
      });
      let done = false;
      const out = orch
        .openPeer(aero, "first-review-claude", "claude", tab)
        .then((r) => ((done = true), r));
      await vi.advanceTimersByTimeAsync(20_900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(300);
      expect(await out).toEqual({
        ok: true,
        key: "d:/aero#first-review-claude",
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("workspaceFor", () => {
  it("answers the named workspace, and refuses an unknown one and the orchestrator", () => {
    const { orch } = setup();
    expect(orch.workspaceFor("aerograph")).toMatchObject({ id: "d:/aero" });
    expect(orch.workspaceFor("nope")).toMatchObject({ ok: false });
    expect(orch.workspaceFor("JARVIS")).toMatchObject({ ok: false });
  });
});

describe("submitPrompt", () => {
  it("writes the prompt, then Enter as its own write", async () => {
    vi.useFakeTimers();
    try {
      const writes: string[] = [];
      const write = (_k: string, d: string) => (writes.push(d), true);
      expect(submitPrompt(write, "k", "a\nb")).toBe(true);
      expect(writes).toEqual([sendPayload("a\nb")]);
      vi.advanceTimersByTime(100);
      expect(writes).toEqual([sendPayload("a\nb"), "\r"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a session with no terminal", () => {
    expect(submitPrompt(() => false, "k", "a")).toBe(false);
  });
});

describe("review peers in the fleet", () => {
  const peer: Sess = {
    ...worktreeOf("d:/aero", "first-review-claude"),
    worktree: false,
    peerOf: "first",
  };

  it("jarvis_send refuses a review peer", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/aero"), peer],
    });
    expect(
      await orch.send("AeroGraph", "hi", { session: "first-review-claude" }),
    ).toEqual({
      ok: false,
      error:
        "first-review-claude is a review peer of first; it answers only its opener",
    });
    expect(writes).toEqual([]);
  });

  it("a send with no session named skips the peer beside main", async () => {
    const { orch, writes } = setup({
      sessions: [mainOf("d:/aero"), peer],
    });
    const out = await orch.send("AeroGraph", "hi", { followUp: true });
    expect(out.ok).toBe(true);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every(([key]) => key === "d:/aero")).toBe(true);
  });

  it("names only the sessions a send can reach when several are live", async () => {
    const { orch } = setup({
      sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "1"), peer],
    });
    expect(await orch.send("AeroGraph", "hi")).toEqual({
      ok: false,
      error: "AeroGraph has several sessions — pass session: main, 1",
    });
  });

  it("refuses a send with none named when only peers are live", async () => {
    const { orch, writes } = setup({ sessions: [peer] });
    expect(await orch.send("AeroGraph", "hi")).toEqual({
      ok: false,
      error: "AeroGraph has only helper tabs open — launch a session first",
    });
    expect(writes).toEqual([]);
  });

  it("jarvis_list marks a peer's row with its opener", () => {
    const { orch } = setup({ sessions: [mainOf("d:/aero"), peer] });
    const rows = orch.list().filter((r) => r.name === "AeroGraph");
    expect(rows.find((r) => r.session === "first-review-claude")).toMatchObject(
      { peerOf: "first" },
    );
    expect(rows.find((r) => r.session === "main")).not.toHaveProperty("peerOf");
  });
});

describe("the model of a new session", () => {
  const MODEL_LIST = "model must be one of fable, opus, sonnet, haiku";

  it("launch passes the chosen model to the launch dependency", async () => {
    const { orch, launchedModels } = setup();
    const out = await orch.launch(
      "AeroGraph",
      "side",
      false,
      undefined,
      undefined,
      "sonnet",
    );
    expect(out.ok).toBe(true);
    expect(launchedModels).toEqual(["sonnet"]);
  });

  it("launch without a model leaves the choice to the launch dependency", async () => {
    const { orch, launchedModels } = setup();
    await orch.launch("AeroGraph", "side");
    expect(launchedModels).toEqual([undefined]);
  });

  it("launch refuses an unknown model and opens nothing", async () => {
    const { orch, launched } = setup();
    const out = await orch.launch(
      "AeroGraph",
      "side",
      false,
      undefined,
      undefined,
      "gpt",
    );
    expect(out).toEqual({ ok: false, error: MODEL_LIST });
    expect(launched).toEqual([]);
  });

  it("launch refuses a model for a non-Claude agent and opens nothing", async () => {
    const { orch, launched } = setup();
    const out = await orch.launch(
      "AeroGraph",
      "side",
      false,
      "codex",
      undefined,
      "sonnet",
    );
    expect(out).toEqual({
      ok: false,
      error: "model applies to Claude sessions only",
    });
    expect(launched).toEqual([]);
  });

  it("a resume honours the model along with the resume id", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const { orch, launchedModels, resumedIds } = setup({
      sessions: [],
      closedSessions: [
        {
          workspaceId: "d:/aero",
          label: "main",
          sessionId: id,
          cwd: "D:\\aero",
          topic: "",
          closedAt: 0,
        },
      ],
    });
    const out = await orch.launch(
      "AeroGraph",
      "main",
      true,
      undefined,
      undefined,
      "haiku",
    );
    expect(out.ok).toBe(true);
    expect(resumedIds).toEqual([id]);
    expect(launchedModels).toEqual(["haiku"]);
  });

  it("send with fresh passes the model to the new session", async () => {
    const { orch, launchedModels } = setup();
    const out = await orch.send("AeroGraph", "x", {
      fresh: true,
      model: "fable",
    });
    expect(out.ok).toBe(true);
    expect(launchedModels).toEqual(["fable"]);
  });

  it("send refuses an unknown model and opens nothing", async () => {
    const { orch, launched, attempted } = setup();
    const out = await orch.send("AeroGraph", "x", {
      fresh: true,
      model: "gpt",
    });
    expect(out).toEqual({ ok: false, error: MODEL_LIST });
    expect(launched).toEqual([]);
    expect(attempted).toEqual([]);
  });

  it("send refuses a model for a non-Claude agent", async () => {
    const { orch, launched } = setup();
    const out = await orch.send("AeroGraph", "x", {
      fresh: true,
      agent: "codex",
      model: "opus",
    });
    expect(out).toEqual({
      ok: false,
      error: "model applies to Claude sessions only",
    });
    expect(launched).toEqual([]);
  });

  it("send without fresh refuses a model and writes nothing", async () => {
    const { orch, attempted } = setup();
    const out = await orch.send("AeroGraph", "x", { model: "sonnet" });
    expect(out).toEqual({
      ok: false,
      error:
        "model applies only to a new session (fresh: true or jarvis_launch)",
    });
    expect(attempted).toEqual([]);
  });

  it("list shows each live Claude session's model only when known", () => {
    const { orch } = setup({
      sessions: [
        mainOf("d:/aero"),
        { ...worktreeOf("d:/aero", "2"), model: "sonnet" },
        { ...worktreeOf("d:/aero", "3"), agent: "codex" },
      ],
    });
    const rows = orch.list().filter((r) => r.name === "AeroGraph");
    expect(rows.map((r) => [r.session, r.model])).toEqual([
      ["main", undefined],
      ["2", "sonnet"],
      ["3", undefined],
    ]);
  });
});

describe("trust for Antigravity and Codex", () => {
  it("agent without a session writes the root and replies launch again", async () => {
    const { orch, trustRoots, closed, attempted } = setup({ sessions: [] });
    const out = await orch.trust("AeroGraph", true, undefined, "antigravity");
    expect(trustRoots).toEqual([["antigravity", "D:\\aero"]]);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.note).toContain("launch again");
    expect(closed).toEqual([]);
    expect(attempted).toEqual([]);
  });

  it("a session stuck on its question is closed on yes", async () => {
    const { orch, trustRoots, closed, attempted } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "codex" }],
      agentTrusted: false,
    });
    const out = await orch.trust("FinPulse", true, "main");
    expect(out.ok).toBe(true);
    expect(trustRoots).toEqual([["codex", "D:\\fin"]]);
    expect(closed).toEqual(["d:/fin"]);
    expect(attempted).toEqual([]);
  });

  it("a session stuck on its question is closed on no, with no write", async () => {
    const { orch, trustRoots, closed, attempted } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "codex" }],
      agentTrusted: false,
    });
    expect((await orch.trust("FinPulse", false, "main")).ok).toBe(true);
    expect(trustRoots).toEqual([]);
    expect(closed).toEqual(["d:/fin"]);
    expect(attempted).toEqual([]);
  });

  it("a session whose folder is trusted is not closed", async () => {
    const { orch, closed } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "antigravity" }],
      agentTrusted: true,
      trustWrite: { ok: true, already: true },
    });
    const out = await orch.trust("FinPulse", true, "main");
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.note).toContain("already trusted");
    expect(closed).toEqual([]);
  });

  it("a working session is never closed, even when its folder is untrusted", async () => {
    const { orch, trustRoots, closed } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "codex" }],
      agentTrusted: false,
      statuses: [
        status({
          workspaceId: "d:/fin",
          sessions: [sessionRow({ key: "d:/fin", kind: "working" })],
        }),
      ],
    });
    const out = await orch.trust("FinPulse", true, "main");
    expect(trustRoots).toEqual([["codex", "D:\\fin"]]);
    expect(closed).toEqual([]);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.note).toContain("nothing was closed");
  });

  it("a failed close is reported, not claimed", async () => {
    const { orch, closed } = setup({
      sessions: [{ ...mainOf("d:/fin"), agent: "codex" }],
      agentTrusted: false,
      closeFails: true,
    });
    const out = await orch.trust("FinPulse", true, "main");
    expect(closed).toEqual(["d:/fin"]);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.note).toContain("could not be closed");
      expect(out.note).not.toContain("was closed");
    }
  });

  it("a failed write is reported", async () => {
    const { orch } = setup({
      sessions: [],
      trustWrite: { ok: false, error: "x" },
    });
    const out = await orch.trust("FinPulse", true, undefined, "codex");
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.error).toContain("x");
  });

  it("agent claude, or none and no session, is refused", async () => {
    const { orch, trustRoots } = setup({ sessions: [], trusted: false });
    expect((await orch.trust("FinPulse", true, undefined, "claude")).ok).toBe(
      false,
    );
    expect((await orch.trust("FinPulse", true)).ok).toBe(false);
    expect(trustRoots).toEqual([]);
  });
});

describe("orchestrate.send confirms the submit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const crs = (writes: Array<[string, string]>) =>
    writes.filter(([, data]) => data === "\r").length;
  const two = { sessions: [mainOf("d:/aero"), worktreeOf("d:/aero", "2")] };

  it("presses Enter twice more when no submit arrives, then reports submitted: false", async () => {
    const { orch, writes } = setup({ ...two, submits: "never" });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "2",
      worktree: "D:\\aero\\.worktrees\\2",
      submitted: false,
    });
    expect(crs(writes)).toBe(3);
  });

  it("writes one Enter when the submit arrives at once", async () => {
    const { orch, writes } = setup({ ...two, submits: "now" });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: true });
    expect(crs(writes)).toBe(1);
  });

  it("writes two Enters when the submit follows the first retry", async () => {
    const { orch, writes } = setup({ ...two, submits: "afterRetry" });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: true });
    expect(crs(writes)).toBe(2);
  });

  it("does not press Enter once the session turns asking", async () => {
    const { orch, writes, statuses } = setup({
      ...two,
      submits: "never",
      statusKind: "idle",
    });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.advanceTimersByTimeAsync(100);
    statuses[0].sessions[0].kind = "asking";
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: false });
    expect(crs(writes)).toBe(1);
  });

  it("does not press Enter when the user types into the tab during the wait", async () => {
    const pendingInput: string[] = [];
    const { orch, writes } = setup({ ...two, submits: "never", pendingInput });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.advanceTimersByTimeAsync(100);
    pendingInput.push("d:/aero#2");
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true });
    expect(crs(writes)).toBe(1);
  });

  it("treats a send into a working session as queued, not unsent", async () => {
    const { orch, writes } = setup({
      ...two,
      submits: "never",
      statusKind: "working",
    });
    const out = orch.send("AeroGraph", "next", { session: "2" });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "2",
      worktree: "D:\\aero\\.worktrees\\2",
    });
    expect(crs(writes)).toBe(1);
    expect(writes.map((w) => w[1])).not.toContain("<submit-wait>");
  });

  it("does not wait on a slash command", async () => {
    const { orch, writes } = setup({ ...two, submits: "never" });
    const out = orch.send("AeroGraph", "/compact", { session: "2" });
    await vi.runAllTimersAsync();
    expect(await out).toEqual({
      ok: true,
      session: "2",
      worktree: "D:\\aero\\.worktrees\\2",
      finished: true,
    });
    expect(writes.map((w) => w[1])).not.toContain("<submit-wait>");
  });

  it("reports submitted for a fresh send", async () => {
    const { orch } = setup({ submits: "now" });
    const out = orch.send("AeroGraph", "To-do task: x", { fresh: true });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true, submitted: true });
  });
});

describe("tab limit", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const two = () => [worktreeOf("d:/aero", "a"), worktreeOf("d:/aero", "b")];

  it("fresh send at the limit is refused", async () => {
    const { orch, launched } = setup({ sessions: two(), maxTabs: 2 });
    const out = await orch.send("AeroGraph", "x", {
      fresh: true,
      label: "c",
    });
    expect(out).toMatchObject({
      ok: false,
      atLimit: true,
      limit: 2,
      labels: ["a", "b"],
    });
    expect((out as { error: string }).error).toMatch(/^at the tab limit/);
    expect(launched).toEqual([]);
  });

  it("fresh send under the limit opens", async () => {
    const { orch, launched } = setup({
      sessions: [mainOf("d:/aero")],
      maxTabs: 1,
    });
    const out = orch.send("AeroGraph", "x", { fresh: true, label: "c" });
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
    expect(launched).toHaveLength(1);
  });

  it("send to an existing tab is never refused", async () => {
    const { orch, launched } = setup({ sessions: two(), maxTabs: 2 });
    const out = orch.send("AeroGraph", "x", { session: "a" });
    await vi.runAllTimersAsync();
    expect(await out).toMatchObject({ ok: true });
    expect(launched).toEqual([]);
  });

  it("new launch at the limit is refused", async () => {
    const { orch, launched } = setup({ sessions: two(), maxTabs: 2 });
    const out = await orch.launch("AeroGraph", "c");
    expect(out).toMatchObject({
      ok: false,
      atLimit: true,
      limit: 2,
      labels: ["a", "b"],
    });
    expect((out as { error: string }).error).toMatch(/^at the tab limit/);
    expect(launched).toEqual([]);
  });

  it("launches main at the limit", async () => {
    const { orch, launched } = setup({ sessions: two(), maxTabs: 2 });
    expect(await orch.launch("AeroGraph", "main")).toMatchObject({ ok: true });
    expect(launched).toEqual([["d:/aero", "main"]]);
  });

  it("resume is never refused", async () => {
    const { orch, launched } = setup({
      sessions: two(),
      maxTabs: 2,
      closedSessions: [
        {
          workspaceId: "d:/aero",
          label: "z",
          sessionId: "abc",
        } as ClosedSession,
      ],
    });
    const out = await orch.launch("AeroGraph", "z", true);
    expect(out).toMatchObject({ ok: true });
    expect(launched).toEqual([["d:/aero", "z"]]);
  });

  it("never counts or refuses peers", async () => {
    const peers = [
      { ...worktreeOf("d:/aero", "p1"), peerOf: "a" },
      { ...worktreeOf("d:/aero", "p2"), peerOf: "a" },
    ];
    const { orch, launched } = setup({ sessions: peers, maxTabs: 2 });
    const out = orch.send("AeroGraph", "x", { fresh: true, label: "c" });
    await vi.runAllTimersAsync();
    expect((await out).ok).toBe(true);
    const aero = workspaces.find((w) => w.id === "d:/aero") as Workspace;
    const tab: TabOptions = {
      readOnly: true,
      dangerous: false,
      peerOf: "c",
      branch: "peer/c",
      startPoint: "a".repeat(40),
    };
    const opened = await orch.openPeer(aero, "c-review", "claude", tab);
    expect(opened.ok).toBe(true);
    expect(launched).toHaveLength(2);
  });
});
