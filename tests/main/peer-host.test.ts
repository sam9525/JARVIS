import { describe, expect, it } from "vitest";
import {
  createPeerHost,
  peerLabel,
  READ_ONLY_RULE,
  type PeerHostDeps,
} from "../../src/main/peer-host";
import type { PeerFinish } from "../../src/main/peers";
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

function setup(over: Partial<PeerHostDeps> = {}) {
  const sessions = new Map([
    [
      PARENT,
      { workspaceId: aero.id, label: "first", cwd: "d:/aero/.worktrees/first" },
    ],
    ["main-agent", { workspaceId: self.id, label: "main", cwd: self.rootPath }],
  ]);
  const live = new Set([PARENT, "main-agent"]);
  const opened: Array<{ label: string; agent: string; opts: unknown }> = [];
  const typed: Array<[string, string]> = [];
  const closed: string[] = [];
  const published: Array<[string, PeerFinish]> = [];
  const deps: PeerHostDeps = {
    mainKey: "main-agent",
    sessionOf: (key) => sessions.get(key),
    workspaceOf: (id) => [aero, self].find((w) => w.id === id),
    hasPty: (key) => live.has(key),
    openTab: async (ws, label, agent, opts) => {
      opened.push({ label, agent, opts });
      const key = `${ws.id}#${label}`;
      sessions.set(key, { workspaceId: ws.id, label, cwd: opts.cwd });
      live.add(key);
      return { ok: true, key };
    },
    typePrompt: (key, prompt) => {
      typed.push([key, prompt]);
      return true;
    },
    close: async (key) => {
      closed.push(key);
      live.delete(key);
    },
    publish: (key, finish) => published.push([key, finish]),
    ...over,
  };
  return {
    host: createPeerHost(deps),
    live,
    opened,
    typed,
    closed,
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
  it("opens a claude review on Sonnet, read-only, in the parent's folder", async () => {
    const { host, opened, typed } = setup();
    const out = await host.open(PARENT, "claude", "", "Review the diff.");
    expect(out).toEqual({ ok: true, peer: "d:/aero#first-review-claude" });
    expect(opened).toEqual([
      {
        label: "first-review-claude",
        agent: "claude",
        opts: {
          cwd: "d:/aero/.worktrees/first",
          model: "sonnet",
          readOnly: true,
          peerOf: "first",
        },
      },
    ]);
    expect(typed[0][1]).toBe(`Review the diff.\n\n${READ_ONLY_RULE}`);
  });

  it("opens antigravity with no model", async () => {
    const { host, opened } = setup();
    await host.open(PARENT, "antigravity", "", "Review.");
    expect(opened[0].opts).toEqual({
      cwd: "d:/aero/.worktrees/first",
      readOnly: true,
      peerOf: "first",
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
      openTab: async () => ({ ok: false, error: "AeroGraph has 4 sessions" }),
    });
    expect(await host.open(PARENT, "claude", "", "a")).toEqual({
      ok: false,
      error: "AeroGraph has 4 sessions",
    });
  });
});

describe("finishes", () => {
  it("a peer's Stop goes to its parent's wait, never to publish", async () => {
    const { host, published } = setup();
    const opened = await host.open(PARENT, "claude", "", "a");
    if (!opened.ok) throw new Error("open failed");
    const waiting = host.wait(PARENT, opened.peer, 600);
    host.finish(opened.peer, { message: "LGTM", ended: "finished" });
    expect(await waiting).toEqual({ message: "LGTM", ended: "finished" });
    expect(published).toEqual([]);
  });

  it("any other session's Stop is published", () => {
    const { host, published } = setup();
    host.finish(PARENT, { message: "done", ended: "finished" });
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
    host.finish(opened.peer, { message: "late", ended: "finished" });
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
    host.finish(out.peer, { message: "LGTM", ended: "finished" });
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
