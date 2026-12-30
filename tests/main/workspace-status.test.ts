import { describe, it, expect } from "vitest";
import {
  createStatusStore,
  STALE_MS,
  EXPIRE_MS,
} from "../../src/main/workspace-status";
import type { StatusEvent, ToolEvent } from "../../src/shared/types";

const ev = (over: Partial<StatusEvent>): StatusEvent => ({
  workspaceId: "w1",
  sessionKey: "w1",
  sessionId: "s1",
  kind: "working",
  call: "",
  ts: 1000,
  ...over,
});

const tool = (over: Partial<ToolEvent>): ToolEvent => ({
  sessionId: "s1",
  workspaceId: "w1",
  sessionKey: "w1",
  phase: "pre",
  tool: "Read",
  nodeIds: ["a"],
  ts: 1000,
  ...over,
});

const kindOf = (s: ReturnType<typeof createStatusStore>, id = "w1") =>
  s.snapshot().find((x) => x.workspaceId === id)?.kind;

describe("status store", () => {
  it("a workspace with no events is absent from the snapshot", () => {
    expect(createStatusStore().snapshot()).toEqual([]);
  });

  it("records kind, call, and since from a status event", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", call: "Bash(npm test)", ts: 5000 }));
    expect(s.snapshot()[0]).toMatchObject({
      workspaceId: "w1",
      kind: "working",
      call: "Bash(npm test)",
      since: 5000,
    });
  });

  it("working → blocked → idle", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    expect(kindOf(s)).toBe("working");
    s.applyStatus(ev({ kind: "blocked", ts: 2000 }));
    expect(kindOf(s)).toBe("blocked");
    s.applyStatus(ev({ kind: "idle", ts: 3000 }));
    expect(kindOf(s)).toBe("idle");
  });

  it("a blocked workspace keeps the call line that caused the prompt", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", call: "Bash(npm test)" }));
    s.applyStatus(ev({ kind: "blocked", call: "", ts: 2000 }));
    // the permission notification carries no call of its own — the pending
    // PreToolUse call is what the user needs to see
    expect(s.snapshot()[0].call).toBe("Bash(npm test)");
  });

  it("reports whether anything actually changed", () => {
    const s = createStatusStore();
    expect(s.applyStatus(ev({ kind: "working", call: "Read(a.ts)" }))).toBe(
      true,
    );
    expect(s.applyStatus(ev({ kind: "working", call: "Read(a.ts)" }))).toBe(
      false,
    );
    expect(s.applyStatus(ev({ kind: "working", call: "Read(b.ts)" }))).toBe(
      true,
    );
  });

  it("reports change when session changes even if kind and call are identical", () => {
    const s = createStatusStore();
    expect(
      s.applyStatus(
        ev({ sessionId: "s1", kind: "working", call: "Read(a.ts)" }),
      ),
    ).toBe(true);
    expect(
      s.applyStatus(
        ev({ sessionId: "s1", kind: "working", call: "Read(a.ts)" }),
      ),
    ).toBe(false);
    expect(
      s.applyStatus(
        ev({ sessionId: "s2", kind: "working", call: "Read(a.ts)" }),
      ),
    ).toBe(true);
  });

  it("counts distinct read and edited files", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    s.countTool(tool({ nodeIds: ["a"] }));
    s.countTool(tool({ nodeIds: ["a"] })); // same file again — still 1
    s.countTool(tool({ nodeIds: ["b"] }));
    s.countTool(tool({ phase: "post", tool: "Edit", nodeIds: ["c"] }));
    expect(s.snapshot()[0]).toMatchObject({ reads: 2, edits: 1 });
  });

  it("a Grep match batch does not inflate the read count", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    s.countTool(
      tool({ phase: "post", tool: "Grep", nodeIds: ["x", "y", "z"] }),
    );
    expect(s.snapshot()[0].reads).toBe(0);
  });

  it("counts reset on a new prompt and on a new session", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    s.countTool(tool({ nodeIds: ["a"] }));
    s.countTool(tool({ tool: "Prompt", nodeIds: [] }));
    expect(s.snapshot()[0].reads).toBe(0);

    s.countTool(tool({ nodeIds: ["a"] }));
    s.countTool(tool({ sessionId: "s2", nodeIds: ["b"] }));
    expect(s.snapshot()[0].reads).toBe(1);
  });

  it("staleness demotes working to idle once past STALE_MS", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    expect(s.sweep(1000 + STALE_MS - 1)).toBe(false);
    expect(kindOf(s)).toBe("working");
    expect(s.sweep(1000 + STALE_MS)).toBe(true);
    expect(kindOf(s)).toBe("idle");
    expect(s.sweep(1000 + STALE_MS * 3)).toBe(false); // already demoted
  });

  it("staleness leaves working alone while the terminal still prints", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    expect(s.sweep(1000 + STALE_MS, () => 1000)).toBe(false);
    expect(kindOf(s)).toBe("working");
    expect(s.sweep(1000 + STALE_MS * 2, () => STALE_MS)).toBe(true);
    expect(kindOf(s)).toBe("idle");
  });

  it("staleness never touches blocked — that is the state the user acts on", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "blocked", ts: 1000 }));
    expect(s.sweep(1000 + STALE_MS * 10)).toBe(false);
    expect(kindOf(s)).toBe("blocked");
  });

  it("a launched pty with no events yet is idle; exit forces none", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 500);
    expect(kindOf(s)).toBe("idle");
    s.applyStatus(ev({ kind: "working", ts: 600 }));
    expect(s.ptyExited("w1", 700, 0)).toBe(true);
    expect(kindOf(s)).toBe("none");
  });

  // a `claude` run by hand in the same folder posts hooks under this
  // workspace's id; the panel would hide its launch overlay over a pty that
  // does not exist and leave the user a terminal nothing can type into
  it("keeps live to our own pty — a hook event alone never sets it", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 100 }));
    expect(s.snapshot()[0].live).toBe(false);
    s.countTool(tool({ nodeIds: ["a"] }));
    expect(s.snapshot()[0].live).toBe(false);
    s.ptyLaunched("w1", 200);
    expect(s.snapshot()[0].live).toBe(true);
  });

  // the terminal panel reads `live` to know about a session main launched
  it("reports liveness, and pushes the flip even when the kind cannot say it", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "done", since: 0 }]);
    expect(s.snapshot()[0].live).toBe(false); // restored row: idle, no terminal
    expect(s.ptyLaunched("w1", 100)).toBe(true); // idle already — only live moved
    expect(s.snapshot()[0].live).toBe(true);
    expect(s.ptyLaunched("w1", 200)).toBe(false); // already live
    s.ptyExited("w1", 300, 0);
    expect(s.snapshot()[0].live).toBe(false);
  });

  it("a status event for a dead pty revives it — the user relaunched", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.ptyExited("w1", 500, 0);
    s.applyStatus(ev({ kind: "working", ts: 900 }));
    expect(kindOf(s)).toBe("working");
  });

  it("keeps workspaces independent", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ workspaceId: "w1", kind: "blocked" }));
    s.applyStatus(ev({ workspaceId: "w2", sessionKey: "w2", kind: "working" }));
    expect(kindOf(s, "w1")).toBe("blocked");
    expect(kindOf(s, "w2")).toBe("working");
  });

  it("stamps since on every kind change, exit included", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 100);
    expect(s.snapshot()[0].since).toBe(100); // none -> idle

    s.applyStatus(ev({ kind: "working", ts: 200 }));
    expect(s.snapshot()[0].since).toBe(200); // idle -> working

    s.ptyExited("w1", 300, 0);
    expect(kindOf(s)).toBe("none");
    expect(s.snapshot()[0].since).toBe(300); // working -> none
  });

  it("stores the message from a status event and clears it on session change", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "done!" }));
    expect(s.snapshot()[0].message).toBe("done!");
    s.applyStatus(ev({ kind: "working", sessionId: "s2", ts: 2000 }));
    expect(s.snapshot()[0].message).toBe("");
  });

  // a second `claude` in the same folder resolves to the same workspace, and
  // Claude's own idle Notification arrives ~60s after a turn ends — neither is
  // work starting, so neither may blank what the last session said
  it("keeps the message when an unfamiliar session only goes idle", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "done!" }));
    s.applyStatus(ev({ kind: "idle", sessionId: "other", ts: 61000 }));
    expect(s.snapshot()[0].message).toBe("done!");

    // ...and the next real prompt in that session still clears it
    s.applyStatus(ev({ kind: "working", sessionId: "other", ts: 62000 }));
    expect(s.snapshot()[0].message).toBe("");
  });

  it("keeps the last message across a working event that carries none", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "answer me" }));
    s.applyStatus(ev({ kind: "working", ts: 2000 }));
    expect(s.snapshot()[0].message).toBe("answer me");
  });

  // "all good" twice is two answers, not one: the stamp is what lets the
  // mouth tell a repeated reply from the same reply pushed again
  it("stamps messageAt with each Stop, even when the text repeats", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "all good", ts: 1000 }));
    expect(s.snapshot()[0].messageAt).toBe(1000);
    s.applyStatus(ev({ kind: "working", ts: 2000 }));
    expect(s.snapshot()[0].messageAt).toBe(1000);
    expect(
      s.applyStatus(ev({ kind: "idle", message: "all good", ts: 3000 })),
    ).toBe(true);
    expect(s.snapshot()[0].messageAt).toBe(3000);
  });

  it("a changed message alone counts as a change", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "a" }));
    expect(s.applyStatus(ev({ kind: "idle", message: "b", ts: 2000 }))).toBe(
      true,
    );
  });

  it("markDelegated surfaces the delegator in the snapshot", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    expect(s.markDelegated("w1", "JARVIS", 2000)).toBe(true);
    expect(s.markDelegated("w1", "JARVIS", 2100)).toBe(false); // no change
    expect(s.snapshot()[0].delegatedBy).toBe("JARVIS");
  });

  it("delegatedBy survives status updates within the same session", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    s.markDelegated("w1", "JARVIS", 2000);
    s.applyStatus(ev({ kind: "blocked", ts: 3000 }));
    s.applyStatus(ev({ kind: "idle", ts: 4000, message: "done" }));
    expect(s.snapshot()[0].delegatedBy).toBe("JARVIS");
  });

  it("delegatedBy clears when a new session starts", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    s.markDelegated("w1", "JARVIS", 2000);
    // the old session acts after the mark, so the mark belongs to it
    s.applyStatus(ev({ kind: "idle", ts: 3000, message: "done" }));
    s.applyStatus(ev({ sessionId: "s2", kind: "working", ts: 5000 }));
    expect(s.snapshot()[0].delegatedBy).toBe("");
  });

  // a fresh send types /clear, which starts a new session id, then marks the
  // delegation before the delegate's first prompt arrives under that new id
  it("delegatedBy survives the session a fresh send starts", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", ts: 1000, message: "old" }));
    s.markDelegated("w1", "JARVIS", 2000);
    s.applyStatus(ev({ sessionId: "s2", kind: "working", ts: 2500 }));
    expect(s.snapshot()[0].delegatedBy).toBe("JARVIS");
    // the next session change is not the one the mark was made for
    s.applyStatus(ev({ sessionId: "s3", kind: "working", ts: 9000 }));
    expect(s.snapshot()[0].delegatedBy).toBe("");
  });
});

describe("status store restore", () => {
  it("brings back the last message as an idle workspace", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "answer me", since: 4000 }]);
    expect(s.snapshot()[0]).toMatchObject({
      workspaceId: "w1",
      kind: "idle",
      message: "answer me",
      messageAt: 4000,
      since: 4000,
      reads: 0,
      edits: 0,
    });
  });

  it("drops entries with no message, and survives garbage", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "" }, { message: "no id" }, 7]);
    s.restore("not an array");
    s.restore(null);
    expect(s.snapshot()).toEqual([]);
  });

  it("a live session overwrites what was restored", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "stale", since: 1 }]);
    s.applyStatus(ev({ kind: "working", call: "Bash(ls)", ts: 9000 }));
    expect(s.snapshot()[0]).toMatchObject({
      kind: "working",
      call: "Bash(ls)",
      message: "", // a new session id clears the restored message
    });
  });
});

describe("status store expiry", () => {
  // an idle workspace whose terminal has closed — the common expirable shape
  const dead = () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", message: "done", ts: 1000 }));
    s.ptyExited("w1", 1000, 0);
    return s;
  };

  it("expires a dead-pty entry once past EXPIRE_MS — the whole row goes", () => {
    const s = dead();
    expect(s.sweep(1000 + EXPIRE_MS)).toBe(true);
    expect(s.snapshot()).toEqual([]);
  });

  it("does not expire at EXPIRE_MS - 1, and a no-op sweep returns false", () => {
    const s = dead();
    expect(s.sweep(1000 + EXPIRE_MS - 1)).toBe(false);
    expect(s.snapshot()).toHaveLength(1);
    expect(s.sweep(1000 + EXPIRE_MS)).toBe(true);
  });

  it("keeps an entry with a live terminal no matter how long it is quiet", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "idle", ts: 1000 }));
    expect(s.sweep(1000 + EXPIRE_MS * 10)).toBe(false);
    expect(kindOf(s)).toBe("idle");
  });

  // the row survives the quiet; "Claude said" six hours ago does not
  it("clears a live workspace's message once past EXPIRE_MS", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "idle", message: "done", ts: 1000 }));
    s.markDelegated("w1", "orchestrator", 1000);
    expect(s.sweep(1000 + EXPIRE_MS - 1)).toBe(false);
    expect(s.snapshot()[0].message).toBe("done");

    expect(s.sweep(1000 + EXPIRE_MS)).toBe(true);
    expect(s.snapshot()[0]).toMatchObject({
      workspaceId: "w1",
      kind: "idle",
      message: "",
      delegatedBy: "",
    });
    expect(s.sweep(1000 + EXPIRE_MS * 2)).toBe(false); // already cleared
  });

  // the restored timestamp belongs to the message, not to the session about to
  // start — launching a terminal must not hand the sweep an expired clock
  it("launching a terminal restarts a restored row's expiry clock", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "answer me", since: 0 }]);
    s.ptyLaunched("w1", EXPIRE_MS);
    expect(s.sweep(EXPIRE_MS + 1000)).toBe(false);
    expect(s.snapshot()[0].message).toBe("answer me");
  });

  it("a restored row older than EXPIRE_MS is gone after one sweep", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "old news", since: 0 }]);
    expect(s.sweep(EXPIRE_MS)).toBe(true);
    expect(s.snapshot()).toEqual([]);
  });

  it("an expired workspace reappears with correct state on a later event", () => {
    const s = dead();
    s.sweep(1000 + EXPIRE_MS);
    s.applyStatus(
      ev({ kind: "working", call: "Read(a.ts)", ts: 2000 + EXPIRE_MS }),
    );
    expect(s.snapshot()[0]).toMatchObject({
      workspaceId: "w1",
      kind: "working",
      call: "Read(a.ts)",
      message: "", // forgetting, not tombstoning — the row is brand new
      reads: 0,
    });
  });
});

describe("crashed", () => {
  it("reports a clean exit as none", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 1000);
    s.ptyExited("w1", 2000, 0);
    const row = s.snapshot().find((r) => r.workspaceId === "w1");
    expect(row?.kind).toBe("none");
  });

  it("reports a non-zero exit as crashed", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 1000);
    s.ptyExited("w1", 2000, 1);
    const row = s.snapshot().find((r) => r.workspaceId === "w1");
    expect(row?.kind).toBe("crashed");
  });

  it("keeps the last message through a crash", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 1000);
    s.applyStatus({
      workspaceId: "w1",
      sessionKey: "w1",
      sessionId: "s1",
      kind: "working",
      call: "",
      ts: 1100,
    });
    s.applyStatus({
      workspaceId: "w1",
      sessionKey: "w1",
      sessionId: "s1",
      kind: "idle",
      call: "",
      message: "done",
      ts: 1200,
    });
    s.ptyExited("w1", 2000, 137);
    const row = s.snapshot().find((r) => r.workspaceId === "w1");
    expect(row?.kind).toBe("crashed");
    expect(row?.message).toBe("done");
  });

  it("a late hook from a crashed tab does not bring its row back", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1#2", 1000);
    s.ptyExited("w1#2", 2000, 1);
    const late = ev({ sessionKey: "w1#2", kind: "idle", ts: 2100 });
    expect(s.applyStatus({ ...late, fromApp: true })).toBe(false);
    s.sweep(2000 + EXPIRE_MS);
    expect(s.snapshot().flatMap((w) => w.sessions)).toEqual([]);
  });

  it("a claude started by hand still reports on the main row", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ fromApp: false }));
    expect(kindOf(s)).toBe("working");
  });

  it("never promotes a stale working session to asking", () => {
    const s = createStatusStore();
    s.applyStatus({
      workspaceId: "w1",
      sessionKey: "w1",
      sessionId: "s1",
      kind: "working",
      call: "Read(a.md)",
      ts: 1000,
    });
    s.sweep(1000 + STALE_MS);
    const row = s.snapshot().find((r) => r.workspaceId === "w1");
    expect(row?.kind).toBe("idle");
  });

  describe("sessions", () => {
    const sess = (label: string) => ({
      sessionKey: label === "main" ? "d:/r" : `d:/r#${label}`,
      workspaceId: "d:/r",
    });

    it("one row per workspace: the most urgent session sets the row", () => {
      const s = createStatusStore();
      s.applyStatus(
        ev({ ...sess("main"), kind: "asking", call: "Ask(x)", ts: 2000 }),
      );
      s.markDelegated("d:/r", "orch", 2500);
      s.applyStatus(
        ev({ ...sess("1"), kind: "working", call: "Bash(y)", ts: 3000 }),
      );
      const rows = s.snapshot();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        workspaceId: "d:/r",
        kind: "asking",
        call: "Ask(x)",
        delegatedBy: "orch",
        since: 2000,
      });
      expect(rows[0].sessions.map((x) => [x.key, x.label, x.kind])).toEqual([
        ["d:/r", "main", "asking"],
        ["d:/r#1", "1", "working"],
      ]);
    });

    it("a later session can be the more urgent one", () => {
      const s = createStatusStore();
      s.applyStatus(ev({ ...sess("main"), kind: "working", ts: 1000 }));
      s.applyStatus(
        ev({ ...sess("1"), kind: "asking", call: "Ask(z)", ts: 2000 }),
      );
      s.markDelegated("d:/r#1", "orch", 2500);
      expect(s.snapshot()[0]).toMatchObject({
        kind: "asking",
        call: "Ask(z)",
        delegatedBy: "orch",
        since: 2000,
      });
    });

    it("blocked outranks working", () => {
      const s = createStatusStore();
      s.applyStatus(ev({ ...sess("main"), kind: "working", ts: 1000 }));
      s.applyStatus(
        ev({ ...sess("2"), kind: "blocked", call: "Bash(rm)", ts: 2000 }),
      );
      expect(s.snapshot()[0]).toMatchObject({
        kind: "blocked",
        call: "Bash(rm)",
        since: 2000,
      });
    });

    it("a workspace id holding # keeps its own id from a bare key", () => {
      const s = createStatusStore(() => ["d:/c#proj"]);
      s.ptyLaunched("d:/c#proj", 1000);
      const row = s.snapshot()[0];
      expect(row.workspaceId).toBe("d:/c#proj");
      expect(row.sessions[0].label).toBe("main");
    });

    it("an event's owner corrects an entry made from a bare key", () => {
      const s = createStatusStore();
      s.ptyLaunched("d:/c#proj", 1000);
      s.applyStatus(
        ev({ workspaceId: "d:/c#proj", sessionKey: "d:/c#proj", ts: 2000 }),
      );
      expect(s.snapshot().map((r) => r.workspaceId)).toEqual(["d:/c#proj"]);
    });

    it("the message comes from the session that spoke last", () => {
      const s = createStatusStore();
      s.applyStatus(
        ev({ ...sess("1"), kind: "idle", message: "new", ts: 2000 }),
      );
      s.applyStatus(
        ev({ ...sess("main"), kind: "idle", message: "old", ts: 1000 }),
      );
      expect(s.snapshot()[0]).toMatchObject({
        message: "new",
        messageAt: 2000,
      });
    });

    it("sums counts, and is live if any session is", () => {
      const s = createStatusStore();
      s.countTool(tool({ ...sess("main"), nodeIds: ["a"] }));
      s.countTool(tool({ ...sess("1"), nodeIds: ["b", "c"] }));
      s.ptyLaunched("d:/r#1", 1000);
      const row = s.snapshot()[0];
      expect(row.reads).toBe(3);
      expect(row.live).toBe(true);
      expect(row.sessions.find((x) => x.label === "main")?.live).toBe(false);
    });

    it("sessionOpened records the worktree flag", () => {
      const s = createStatusStore();
      s.ptyLaunched("d:/r#2", 1000);
      expect(s.sessionOpened("d:/r#2", true, 1000)).toBe(true);
      expect(s.snapshot()[0].sessions[0]).toMatchObject({
        label: "2",
        worktree: true,
      });
    });

    it("sessionOpened records the opener's key on a peer's row", () => {
      const s = createStatusStore(() => ["w"]);
      expect(
        s.sessionOpened("w#main-review-codex", true, 1, "codex", "w"),
      ).toBe(true);
      const row = s
        .snapshot()[0]
        .sessions.find((x) => x.key === "w#main-review-codex");
      expect(row?.peerOf).toBe("w");
    });

    it("leaves peerOf off a session that is not a peer", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#first", true, 1);
      expect(
        s.snapshot()[0].sessions.find((x) => x.key === "w#first"),
      ).not.toHaveProperty("peerOf");
    });

    it("reopening a label without an opener clears peerOf", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#x", true, 1, undefined, "w");
      expect(s.sessionOpened("w#x", true, 2)).toBe(true);
      expect(s.snapshot()[0].sessions[0]).not.toHaveProperty("peerOf");
    });

    it("sessionId is per session", () => {
      const s = createStatusStore();
      s.applyStatus(ev({ ...sess("main"), sessionId: "a" }));
      s.applyStatus(ev({ ...sess("1"), sessionId: "b" }));
      expect(s.sessionId("d:/r")).toBe("a");
      expect(s.sessionId("d:/r#1")).toBe("b");
    });

    it("shows a set topic on the session row", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#first", true, 1);
      expect(s.setTopic("w#first", "review")).toBe(true);
      expect(s.snapshot()[0].sessions[0].topic).toBe("review");
      expect(s.setTopic("w#first", "review")).toBe(false);
    });

    it("a pinned topic outlives a later unpinned one", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#first", true, 1);
      expect(s.setTopic("w#first", "tabs", true)).toBe(true);
      expect(s.setTopic("w#first", "review")).toBe(false);
      expect(s.snapshot()[0].sessions[0].topic).toBe("tabs");
    });

    it("reopening the label drops the pin with the topic", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#first", true, 1);
      s.setTopic("w#first", "tabs", true);
      s.sessionOpened("w#first", true, 2);
      expect(s.setTopic("w#first", "review")).toBe(true);
      expect(s.snapshot()[0].sessions[0].topic).toBe("review");
    });

    it("forgets the topic when the label is opened again", () => {
      const s = createStatusStore(() => ["w"]);
      s.sessionOpened("w#first", true, 1);
      s.setTopic("w#first", "review");
      s.sessionOpened("w#first", true, 2);
      expect(s.snapshot()[0].sessions[0]).not.toHaveProperty("topic");
    });

    it("restore puts a saved row on the workspace's main session", () => {
      const s = createStatusStore();
      s.restore([{ workspaceId: "d:/r", message: "hi", since: 500 }]);
      const row = s.snapshot()[0];
      expect(row).toMatchObject({ workspaceId: "d:/r", message: "hi" });
      expect(row.sessions.map((x) => x.key)).toEqual(["d:/r"]);
    });
  });
});

describe("step and stage", () => {
  const stepOf = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0].step;
  const stageOf = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0].stage;

  it("keeps the step through a call with no description", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ step: "A" }));
    s.applyStatus(ev({ call: "Read(x)" }));
    expect(stepOf(s)).toBe("A");
  });

  it("clears the step on a prompt, on Stop and on a new session", () => {
    const clearers: Partial<StatusEvent>[] = [
      { step: "" },
      { kind: "idle", step: "" },
      { sessionId: "s2" },
    ];
    for (const c of clearers) {
      const s = createStatusStore();
      s.applyStatus(ev({ step: "A" }));
      s.applyStatus(ev(c));
      expect(stepOf(s)).toBeUndefined();
    }
  });

  it("keeps step and stage through a permission prompt", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ call: "Bash(ls)", step: "A", stage: "Build" }));
    s.applyStatus(ev({ kind: "blocked", call: "" }));
    expect(stepOf(s)).toBe("A");
    expect(stageOf(s)).toBe("Build");
  });

  it("keeps the stage across Stop and a new prompt", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ stage: "Plan" }));
    s.applyStatus(ev({ kind: "idle", step: "" }));
    s.applyStatus(ev({ step: "" }));
    expect(stageOf(s)).toBe("Plan");
  });

  it("clears the stage on a new session and on sessionOpened", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ stage: "Plan" }));
    s.applyStatus(ev({ sessionId: "s2" }));
    expect(stageOf(s)).toBeUndefined();
    s.applyStatus(ev({ stage: "Spec" }));
    expect(s.sessionOpened("w1", false, 2000)).toBe(true);
    expect(stageOf(s)).toBeUndefined();
  });

  it("takes step and stage from the most urgent session", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", stage: "Build" }));
    s.applyStatus(
      ev({ sessionKey: "w1#1", kind: "asking", stage: "Plan", step: "B" }),
    );
    expect(stageOf(s)).toBe("Plan");
    expect(stepOf(s)).toBe("B");
  });

  it("clears the step when the session exits, clean or crashed", () => {
    for (const code of [0, 1]) {
      const s = createStatusStore();
      s.ptyLaunched("w1", 0);
      s.applyStatus(ev({ step: "A" }));
      s.ptyExited("w1", 2000, code);
      expect(stepOf(s)).toBeUndefined();
    }
  });

  it("clears the step when staleness demotes working to idle", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ step: "A" }));
    s.sweep(1000 + STALE_MS);
    expect(kindOf(s)).toBe("idle");
    expect(stepOf(s)).toBeUndefined();
  });

  it("keeps the step a new session's first event carries", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ step: "A" }));
    s.applyStatus(ev({ sessionId: "s2", step: "B" }));
    expect(stepOf(s)).toBe("B");
  });

  it("counts a step change as a change", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ call: "Bash(ls)", step: "A" }));
    expect(s.applyStatus(ev({ call: "Bash(ls)", step: "B" }))).toBe(true);
  });
});

describe("session change in the listener's order", () => {
  const session = (s: ReturnType<typeof createStatusStore>, e: StatusEvent) => {
    s.countTool(tool({ sessionId: e.sessionId, tool: "Prompt", nodeIds: [] }));
    s.applyStatus(e);
  };

  it("a new session drops the old stage and message", () => {
    const s = createStatusStore();
    session(s, ev({ sessionId: "a", stage: "Build" }));
    s.applyStatus(ev({ sessionId: "a", kind: "idle", message: "old message" }));
    session(s, ev({ sessionId: "b" }));
    expect(s.snapshot()[0]).toMatchObject({ message: "" });
    expect(s.snapshot()[0].stage).toBeUndefined();
  });

  it("keeps the read that announced the new session", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ sessionId: "a" }));
    s.countTool(tool({ sessionId: "b", nodeIds: ["first"] }));
    s.applyStatus(ev({ sessionId: "b" }));
    expect(s.snapshot()[0].reads).toBe(1);
  });
});

describe("keys that answer a prompt", () => {
  const waiting = (kind: "blocked" | "asking") => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", call: "Bash(x)" }));
    s.applyStatus(ev({ kind }));
    return s;
  };

  it.each(["\r", "1"])("%j on a permission prompt resumes the turn", (key) => {
    const s = waiting("blocked");
    expect(s.promptKeyed("w1", key, 2000)).toBe(true);
    expect(s.snapshot()[0]).toMatchObject({
      kind: "working",
      call: "Bash(x)",
      since: 2000,
    });
  });

  it("Esc on a permission prompt ends the turn", () => {
    const s = waiting("blocked");
    expect(s.promptKeyed("w1", "\x1b", 2000)).toBe(true);
    expect(s.snapshot()[0]).toMatchObject({ kind: "idle", call: "" });
  });

  it("an arrow key moves through the prompt without answering it", () => {
    const s = waiting("blocked");
    expect(s.promptKeyed("w1", "\x1b[B", 2000)).toBe(false);
    expect(kindOf(s)).toBe("blocked");
  });

  it("a question stays open on Enter, which can step to its next page", () => {
    const s = waiting("asking");
    expect(s.promptKeyed("w1", "\r", 2000)).toBe(false);
    expect(kindOf(s)).toBe("asking");
  });

  it("Esc dismisses a question", () => {
    const s = waiting("asking");
    expect(s.promptKeyed("w1", "\x1b", 2000)).toBe(true);
    expect(kindOf(s)).toBe("idle");
  });

  it("keys on a working session change nothing", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    expect(s.promptKeyed("w1", "\r", 2000)).toBe(false);
    expect(kindOf(s)).toBe("working");
  });
});

describe("ended", () => {
  const fin = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0]?.ended;
  const stopped = () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.applyStatus(ev({ kind: "idle", ended: "finished", ts: 5000 }));
    return s;
  };

  it("Stop sets ended finished, with since at the Stop", () => {
    const s = stopped();
    expect(fin(s)).toBe("finished");
    expect(s.snapshot()[0]?.since).toBe(5000);
  });

  it("idle_prompt after Stop keeps ended", () => {
    const s = stopped();
    s.applyStatus(ev({ kind: "idle", ts: 65000 }));
    expect(fin(s)).toBe("finished");
    expect(s.snapshot()[0]?.since).toBe(5000);
  });

  it("a new prompt or tool clears ended", () => {
    const s = stopped();
    s.applyStatus(ev({ kind: "working", call: "Bash(ls)", ts: 6000 }));
    expect(fin(s)).toBeUndefined();
  });

  it("asking and blocked clear ended", () => {
    for (const kind of ["asking", "blocked"] as const) {
      const s = stopped();
      s.applyStatus(ev({ kind, ts: 6000 }));
      expect(fin(s)).toBeUndefined();
    }
  });

  it("the staleness sweep never sets ended", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.sweep(1000 + STALE_MS);
    expect(kindOf(s)).toBe("idle");
    expect(fin(s)).toBeUndefined();
  });

  it("a crash clears ended for the relaunch", () => {
    const s = stopped();
    s.ptyExited("w1", 7000, 1);
    s.ptyLaunched("w1", 8000);
    s.applyStatus(ev({ kind: "idle", ts: 9000 }));
    expect(kindOf(s)).toBe("idle");
    expect(fin(s)).toBeUndefined();
  });

  it("a Stop from another session id does not set ended", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", sessionId: "s1", ts: 1000 }));
    s.applyStatus(
      ev({ kind: "idle", ended: "finished", sessionId: "s2", ts: 2000 }),
    );
    expect(fin(s)).toBeUndefined();
    s.applyStatus(
      ev({ kind: "idle", ended: "finished", sessionId: "s1", ts: 3000 }),
    );
    expect(fin(s)).toBe("finished");
  });

  it("a first-ever event that is a Stop adopts its id and finishes", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "idle", ended: "finished", ts: 1000 }));
    expect(fin(s)).toBe("finished");
  });

  it("a question ending shows beside a working main", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.applyStatus(
      ev({ sessionKey: "w1#1", kind: "idle", ended: "question", ts: 2000 }),
    );
    const row = s.snapshot()[0];
    expect(row?.kind).toBe("idle");
    expect(row?.ended).toBe("question");
    expect(row?.sessions.find((x) => x.key === "w1#1")?.ended).toBe("question");
  });

  describe("skipQuestion", () => {
    const asked = () => {
      const s = createStatusStore();
      s.applyStatus(
        ev({ sessionKey: "w1#1", kind: "idle", ended: "question", ts: 2000 }),
      );
      return s;
    };

    it("turns a question ending into finished, once", () => {
      const s = asked();
      expect(s.skipQuestion("w1#1")).toBe(true);
      const row = s.snapshot()[0];
      expect(row?.ended).toBe("finished");
      expect(row?.sessions.find((x) => x.key === "w1#1")?.ended).toBe(
        "finished",
      );
      expect(s.skipQuestion("w1#1")).toBe(false);
    });

    it("refuses a finished or unended session and an unknown key", () => {
      const s = createStatusStore();
      s.applyStatus(
        ev({ sessionKey: "w1#1", kind: "idle", ended: "finished", ts: 1000 }),
      );
      s.applyStatus(ev({ sessionKey: "w1#2", kind: "working", ts: 1000 }));
      expect(s.skipQuestion("w1#1")).toBe(false);
      expect(s.skipQuestion("w1#2")).toBe(false);
      expect(s.skipQuestion("nope")).toBe(false);
    });
  });

  it("a failed ending is outranked by a working session", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.applyStatus(
      ev({
        sessionKey: "w1#1",
        kind: "idle",
        ended: "failed",
        error: "rate_limit",
        ts: 2000,
      }),
    );
    const row = s.snapshot()[0];
    expect(row?.kind).toBe("working");
    expect(row?.ended).toBeUndefined();
  });

  it("a failed ending carries its error to the workspace", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.applyStatus(ev({ kind: "idle", ended: "finished", ts: 1500 }));
    s.applyStatus(
      ev({
        sessionKey: "w1#1",
        kind: "idle",
        ended: "failed",
        error: "rate_limit",
        ts: 2000,
      }),
    );
    const row = s.snapshot()[0];
    expect(row?.kind).toBe("idle");
    expect(row?.ended).toBe("failed");
    expect(row?.error).toBe("rate_limit");
    expect(row?.sessions.find((x) => x.key === "w1#1")?.error).toBe(
      "rate_limit",
    );
  });

  it("a question is not vetoed by a swept-to-idle sibling", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.sweep(1000 + STALE_MS);
    s.applyStatus(
      ev({
        sessionKey: "w1#1",
        kind: "idle",
        ended: "question",
        ts: 1000 + STALE_MS,
      }),
    );
    expect(s.snapshot()[0]?.ended).toBe("question");
  });

  it("finished is vetoed by a swept-to-idle sibling", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", ts: 1000 }));
    s.sweep(1000 + STALE_MS);
    s.applyStatus(
      ev({
        sessionKey: "w1#1",
        kind: "idle",
        ended: "finished",
        ts: 1000 + STALE_MS,
      }),
    );
    expect(s.snapshot()[0]?.ended).toBeUndefined();
  });

  it("a Stop from another session id does not overwrite a failure", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", sessionId: "s1", ts: 1000 }));
    s.applyStatus(
      ev({
        kind: "idle",
        ended: "failed",
        error: "overloaded",
        sessionId: "s1",
        ts: 2000,
      }),
    );
    s.applyStatus(
      ev({ kind: "idle", ended: "finished", sessionId: "s2", ts: 3000 }),
    );
    const row = s.snapshot()[0];
    expect(row?.ended).toBe("failed");
    expect(row?.error).toBe("overloaded");
  });

  it("a finished main does not hide a second session demoted to idle", () => {
    const s = createStatusStore();
    const ws = { workspaceId: "d:/r" };
    s.applyStatus(ev({ ...ws, sessionKey: "d:/r", kind: "working", ts: 1000 }));
    s.applyStatus(
      ev({
        ...ws,
        sessionKey: "d:/r",
        kind: "idle",
        ended: "finished",
        ts: 2000,
      }),
    );
    s.applyStatus(
      ev({ ...ws, sessionKey: "d:/r#2", kind: "working", ts: 3000 }),
    );
    s.sweep(3000 + STALE_MS);
    const row = s.snapshot()[0];
    expect(row?.kind).toBe("idle");
    expect(row?.ended).toBeUndefined();
  });

  it("the urgent session decides", () => {
    const s = createStatusStore();
    s.applyStatus(
      ev({
        workspaceId: "d:/r",
        sessionKey: "d:/r",
        kind: "idle",
        ended: "finished",
        ts: 2000,
      }),
    );
    s.applyStatus(
      ev({
        workspaceId: "d:/r",
        sessionKey: "d:/r#2",
        kind: "working",
        call: "Bash(npm test)",
        ts: 3000,
      }),
    );
    const row = s.snapshot()[0];
    expect(row?.kind).toBe("working");
    expect(row?.call).toBe("Bash(npm test)");
    expect(row?.ended).toBeUndefined();
  });
});

describe("awaiting background work", () => {
  const waiting = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0]?.sessions[0]?.awaitingBackground;

  it("survives the staleness sweep and clears on the next Stop", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", awaitingBackground: true, ts: 1000 }));
    s.sweep(1000 + STALE_MS);
    expect(kindOf(s)).toBe("idle");
    expect(waiting(s)).toBe(true);
    s.applyStatus(
      ev({
        kind: "idle",
        ended: "finished",
        message: "done",
        awaitingBackground: false,
        ts: 2000 + STALE_MS,
      }),
    );
    expect(waiting(s)).toBeUndefined();
  });

  it("an event that does not say keeps the flag", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", awaitingBackground: true, ts: 1000 }));
    s.applyStatus(ev({ kind: "idle", ts: 2000 }));
    expect(waiting(s)).toBe(true);
  });

  it("a pty exit clears the flag, so a reused key starts without it", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 0);
    s.applyStatus(ev({ kind: "working", awaitingBackground: true, ts: 1000 }));
    s.ptyExited("w1", 2000, 0);
    s.ptyLaunched("w1", 3000);
    expect(waiting(s)).toBeUndefined();
  });

  it("a waiting turn saves its message and drops its call until the next one", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ call: "Bash(npm test)", ts: 500 }));
    s.applyStatus(
      ev({ awaitingBackground: true, message: "Tests run.", ts: 1000 }),
    );
    expect(s.snapshot()[0]).toMatchObject({
      kind: "working",
      call: "",
      message: "Tests run.",
      messageAt: 1000,
    });
    s.applyStatus(ev({ call: "Read(a.ts)", ts: 2000 }));
    expect(s.snapshot()[0].call).toBe("Read(a.ts)");
  });

  it("a waiting tab's row shows its own message, not a newer sibling's", () => {
    const s = createStatusStore(() => ["w1"]);
    s.applyStatus(
      ev({ awaitingBackground: true, message: "Tests run.", ts: 1000 }),
    );
    s.applyStatus(
      ev({
        sessionKey: "w1#two",
        sessionId: "s2",
        kind: "idle",
        ended: "finished",
        message: "Other.",
        ts: 2000,
      }),
    );
    expect(s.snapshot()[0].message).toBe("Tests run.");
  });

  it("a waiting tab that went idle yields to a newer reply", () => {
    const s = createStatusStore(() => ["w1"]);
    s.applyStatus(
      ev({ awaitingBackground: true, message: "Tests run.", ts: 1000 }),
    );
    s.applyStatus(
      ev({
        sessionKey: "w1#two",
        sessionId: "s2",
        kind: "idle",
        ended: "finished",
        message: "Other.",
        ts: 2000,
      }),
    );
    s.sweep(2000 + STALE_MS);
    expect(s.snapshot()[0].message).toBe("Other.");
  });

  it("a waiting peer keeps its call", () => {
    const s = createStatusStore(() => ["w1"]);
    s.sessionOpened("w1#rev", false, 0, "claude", "w1");
    s.applyStatus(ev({ sessionKey: "w1#rev", call: "Bash(x)", ts: 500 }));
    s.applyStatus(
      ev({
        sessionKey: "w1#rev",
        awaitingBackground: true,
        message: "m",
        ts: 1000,
      }),
    );
    expect(s.snapshot()[0].call).toBe("Bash(x)");
  });
});

describe("session start", () => {
  const sessionOf = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0].sessions[0];

  it("stamps the start when the pty spawns and clears it on exit", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 500);
    expect(sessionOf(s).startedAt).toBe(500);
    s.applyStatus(ev({ kind: "working", ts: 600 }));
    expect(sessionOf(s).startedAt).toBe(500);
    s.ptyExited("w1", 700, 0);
    expect(sessionOf(s).startedAt).toBeUndefined();
  });

  it("clears the start on a crash too, and a reused key gets a new one", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 500);
    s.ptyExited("w1", 700, 1);
    expect(sessionOf(s).startedAt).toBeUndefined();
    s.ptyLaunched("w1", 900);
    expect(sessionOf(s).startedAt).toBe(900);
  });

  it("takes a resumed session's own start when given", () => {
    const s = createStatusStore();
    s.ptyLaunched("w1", 500, 100);
    expect(sessionOf(s).startedAt).toBe(100);
  });

  it("a hook event alone sets no start", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working", ts: 100 }));
    expect(sessionOf(s).startedAt).toBeUndefined();
  });
});

describe("peer messages", () => {
  const withPeer = () => {
    const s = createStatusStore(() => ["w1"]);
    s.sessionOpened("w1#rev", false, 0, "codex", "w1");
    s.applyStatus(
      ev({
        sessionKey: "w1#rev",
        sessionId: "p",
        kind: "idle",
        ended: "finished",
        message: "No findings.",
        ts: 9000,
      }),
    );
    return s;
  };

  it("the row keeps its own tab's message when a peer speaks last", () => {
    const s = withPeer();
    s.applyStatus(
      ev({
        kind: "idle",
        ended: "finished",
        message: "Plan ready.",
        ts: 5000,
      }),
    );
    expect(s.snapshot()[0]).toMatchObject({
      message: "Plan ready.",
      messageAt: 5000,
    });
  });

  it("a row with only a peer has no message, but lists the peer", () => {
    const row = withPeer().snapshot()[0];
    expect(row).toMatchObject({ message: "", messageAt: 0 });
    expect(row.sessions.map((x) => x.label)).toEqual(["rev"]);
  });

  it("a waiting peer that sets the row does not give it its message", () => {
    const s = createStatusStore(() => ["w1"]);
    s.applyStatus(
      ev({
        kind: "idle",
        ended: "finished",
        message: "Plan ready.",
        ts: 5000,
      }),
    );
    s.sessionOpened("w1#rev", false, 0, "codex", "w1");
    s.applyStatus(
      ev({
        sessionKey: "w1#rev",
        sessionId: "p",
        awaitingBackground: true,
        message: "Reading the diff.",
        ts: 9000,
      }),
    );
    expect(s.snapshot()[0]).toMatchObject({
      kind: "working",
      message: "Plan ready.",
      messageAt: 5000,
    });
  });
});

describe("a closed peer", () => {
  it("is still listed as a peer when its waiting Stop arrives", () => {
    const s = createStatusStore(() => ["w1"]);
    s.ptyLaunched("w1#rev", 0);
    s.sessionOpened("w1#rev", false, 0, "codex", "w1");
    s.ptyExited("w1#rev", 1000, 0);
    s.applyStatus(
      ev({
        sessionKey: "w1#rev",
        sessionId: "p",
        fromApp: true,
        awaitingBackground: true,
        message: "Reading the diff.",
        ts: 2000,
      }),
    );
    expect(s.snapshot()[0].sessions).toMatchObject([
      { key: "w1#rev", peerOf: "w1" },
    ]);
  });
});

describe("a dismissed row", () => {
  const closed = () => {
    const s = createStatusStore(() => ["w1"]);
    s.ptyLaunched("w1", 0);
    s.applyStatus(
      ev({ kind: "idle", ended: "finished", message: "done", ts: 1000 }),
    );
    expect(s.dismiss("w1")).toBe(true);
    return s;
  };
  const hidden = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0]?.dismissed === true;

  it("keeps its message and is dismissed once", () => {
    const s = closed();
    expect(s.snapshot()[0]).toMatchObject({ dismissed: true, message: "done" });
    expect(s.dismiss("w1")).toBe(false);
  });

  it("stays hidden through the idle timer, a sweep and a launch", () => {
    const s = closed();
    s.applyStatus(ev({ kind: "idle", ts: 61000 }));
    s.sweep(61000 + STALE_MS);
    s.ptyLaunched("w1", 200000);
    expect(hidden(s)).toBe(true);
  });

  it.each([
    ["work", { kind: "working" as const }],
    [
      "a finish",
      {
        kind: "idle" as const,
        ended: "finished" as const,
        message: "done",
      },
    ],
    [
      "a peer's work",
      { kind: "working" as const, sessionKey: "w1#rev", sessionId: "p" },
    ],
  ])("comes back on %s, and says it changed", (_n, over) => {
    const s = closed();
    expect(s.applyStatus(ev({ ts: 2000, ...over }))).toBe(true);
    expect(hidden(s)).toBe(false);
  });

  it("comes back on a crash but not on a clean exit", () => {
    const crash = closed();
    crash.ptyExited("w1", 2000, 1);
    expect(hidden(crash)).toBe(false);
    const clean = closed();
    clean.ptyExited("w1", 2000, 0);
    expect(hidden(clean)).toBe(true);
  });

  it("stays hidden on a late hook from a closed tab", () => {
    const s = closed();
    s.ptyExited("w1", 2000, 0);
    expect(s.applyStatus(ev({ fromApp: true, ts: 3000 }))).toBe(false);
    expect(hidden(s)).toBe(true);
  });

  it("stays hidden after save, restore and relaunch, with or without a message", () => {
    for (const message of ["done", ""]) {
      const s = createStatusStore(() => ["w1"]);
      s.restore([
        {
          workspaceId: "w1",
          kind: "idle",
          message,
          since: 0,
          dismissed: true,
        },
      ]);
      s.ptyLaunched("w1", 5000);
      expect(hidden(s)).toBe(true);
    }
  });

  it("a file with no mark restores a visible row", () => {
    const s = createStatusStore();
    s.restore([{ workspaceId: "w1", message: "done", since: 0 }]);
    expect(s.snapshot()).toHaveLength(1);
    expect(hidden(s)).toBe(false);
  });
});

describe("the open question", () => {
  const asking = (over: Partial<StatusEvent> = {}) =>
    ev({ kind: "asking", question: "Which store?", ts: 1000, ...over });
  const q = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0].question;

  it("shows while asking and through a permission prompt", () => {
    const s = createStatusStore();
    expect(s.applyStatus(asking())).toBe(true);
    s.applyStatus(ev({ kind: "blocked", ts: 2000 }));
    expect(q(s)).toBe("Which store?");
  });
  it("says it changed when only the question differs", () => {
    const s = createStatusStore();
    s.applyStatus(asking());
    expect(s.applyStatus(asking({ question: "Which name?" }))).toBe(true);
    expect(q(s)).toBe("Which name?");
  });
  it.each(["working", "idle"] as const)("ends on %s", (kind) => {
    const s = createStatusStore();
    s.applyStatus(asking());
    s.applyStatus(ev({ kind, ts: 2000 }));
    expect(s.snapshot()[0]).not.toHaveProperty("question");
  });
  it("ends on Esc and on exit, and outlives an Enter until the next event", () => {
    const esc = createStatusStore();
    esc.applyStatus(asking());
    esc.promptKeyed("w1", "\x1b", 2000);
    expect(q(esc)).toBeUndefined();
    const enter = createStatusStore();
    enter.applyStatus(asking());
    enter.applyStatus(ev({ kind: "blocked", ts: 2000 }));
    enter.promptKeyed("w1", "\r", 3000);
    expect(q(enter)).toBe("Which store?");
    enter.applyStatus(ev({ kind: "working", ts: 4000 }));
    expect(q(enter)).toBeUndefined();
    const exit = createStatusStore();
    exit.applyStatus(asking());
    exit.ptyExited("w1", 2000, 1);
    expect(q(exit)).toBeUndefined();
  });
  const pageTwo = () => {
    const s = createStatusStore();
    s.applyStatus(asking());
    s.applyStatus(ev({ kind: "blocked", ts: 2000 }));
    s.promptKeyed("w1", "\r", 3000);
    return s;
  };
  it("ends on Esc from its second page", () => {
    const s = pageTwo();
    expect(s.promptKeyed("w1", "\x1b", 4000)).toBe(true);
    expect(s.snapshot()[0]).toMatchObject({ kind: "idle", call: "" });
    expect(q(s)).toBeUndefined();
  });
  it("outlives a quiet second page until Esc", () => {
    const s = pageTwo();
    s.sweep(3000 + STALE_MS);
    expect(q(s)).toBe("Which store?");
    expect(s.promptKeyed("w1", "\x1b", 4000 + STALE_MS)).toBe(true);
    expect(q(s)).toBeUndefined();
  });
  it("leaves a working session with no question to its Esc", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ call: "Bash(npm test)" }));
    const before = s.snapshot();
    expect(s.promptKeyed("w1", "\x1b", 2000)).toBe(false);
    expect(s.snapshot()).toEqual(before);
  });
  it("finds another tab's question behind a blocked main tab", () => {
    const s = createStatusStore(() => ["w1"]);
    s.applyStatus(ev({ kind: "blocked" }));
    s.applyStatus(asking({ sessionKey: "w1#rev", sessionId: "p" }));
    expect(q(s)).toBe("Which store?");
  });
});

describe("restoreQuestion", () => {
  const restored = () => {
    const s = createStatusStore(() => ["w1"]);
    s.ptyLaunched("w1#1", 1000);
    expect(s.restoreQuestion("w1#1")).toBe(true);
    return s;
  };
  const row = (s: ReturnType<typeof createStatusStore>) =>
    s.snapshot()[0].sessions[0];
  const from = (over: Partial<StatusEvent>) =>
    ev({ sessionKey: "w1#1", ts: 2000, ...over });

  it("marks an idle session as waiting on its question, once", () => {
    const s = restored();
    expect(row(s)).toMatchObject({ kind: "idle", ended: "question" });
    expect(s.restoreQuestion("w1#1")).toBe(false);
  });

  it("survives an idle event that carries no ending", () => {
    const s = restored();
    s.applyStatus(from({ kind: "idle" }));
    expect(row(s).ended).toBe("question");
  });

  it("is cleared by work", () => {
    const s = restored();
    s.applyStatus(from({ kind: "working" }));
    expect(row(s).ended).toBeUndefined();
  });

  it("turns finished when the question is skipped", () => {
    const s = restored();
    expect(s.skipQuestion("w1#1")).toBe(true);
    expect(row(s).ended).toBe("finished");
  });

  it("refuses a working session and an unknown key", () => {
    const s = createStatusStore();
    s.applyStatus(ev({ kind: "working" }));
    expect(s.restoreQuestion("w1")).toBe(false);
    expect(s.restoreQuestion("nope")).toBe(false);
  });
});
