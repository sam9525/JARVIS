import { describe, expect, it } from "vitest";
import { createReviewStore } from "../../src/main/review-store";
import type { PipelineSignal } from "../../src/main/pipeline-mapper";
import type { RawHookEvent } from "../../src/main/event-mapper";
import type { Workspace } from "../../src/shared/types";

const CODE_WS: Workspace = {
  id: "w1",
  name: "app",
  rootPath: "D:\\app",
  kind: "code",
  sourceId: "gitnexus",
};

const VAULT_WS: Workspace = {
  id: "v1",
  name: "vault",
  rootPath: "D:\\vault",
  kind: "vault",
  sourceId: "vault",
};

const OWNERS: Record<string, string | null> = {
  "w1#b": "w1#b",
  "w1#b-build": "w1#b",
  "w1#b-codex": null,
  "v1#b": "v1#b",
};

const makeStore = (platform: NodeJS.Platform = "win32") =>
  createReviewStore({
    ownerOf: (key) => (Object.hasOwn(OWNERS, key) ? OWNERS[key] : null),
    workspaceOf: (id) =>
      id === CODE_WS.id ? CODE_WS : id === VAULT_WS.id ? VAULT_WS : undefined,
    platform,
  });

function sig(
  raw: Partial<RawHookEvent>,
  opts: { key?: string; workspaceId?: string; tagged?: boolean } = {},
): PipelineSignal {
  return {
    key: opts.key ?? "w1#b",
    workspaceId: opts.workspaceId ?? CODE_WS.id,
    tagged: opts.tagged ?? true,
    raw: {
      session_id: "s1",
      cwd: "D:\\app\\.worktrees\\b",
      ...raw,
    },
  };
}

const readSig = (
  filePath: string,
  extraRaw: Partial<RawHookEvent> = {},
  opts: { key?: string; workspaceId?: string; tagged?: boolean } = {},
) =>
  sig(
    {
      hook_event_name: "PreToolUse",
      tool_name: "Read",
      tool_input: { file_path: filePath },
      ...extraRaw,
    },
    opts,
  );

const shellSig = (
  tool: "Bash" | "PowerShell",
  command: string,
  extraRaw: Partial<RawHookEvent> = {},
  opts: { key?: string; workspaceId?: string; tagged?: boolean } = {},
) =>
  sig(
    {
      hook_event_name: "PreToolUse",
      tool_name: tool,
      tool_input: { command },
      ...extraRaw,
    },
    opts,
  );

const skillSig = (
  skill: string,
  extraRaw: Partial<RawHookEvent> = {},
  opts: { key?: string } = {},
) =>
  sig(
    {
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill },
      ...extraRaw,
    },
    opts,
  );

const manualCheckSig = (
  question: string,
  extraRaw: Partial<RawHookEvent> = {},
  opts: { key?: string } = {},
) =>
  sig(
    {
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
      tool_input: {
        questions: [
          {
            question: "Unrelated question",
            header: "Other",
            multiSelect: false,
            options: [{ label: "Yes", description: "" }],
          },
          {
            question,
            header: "Manual check",
            multiSelect: false,
            options: [
              { label: "Checked, merge", description: "" },
              { label: "Merge, check later", description: "" },
            ],
          },
        ],
      },
      ...extraRaw,
    },
    opts,
  );

const winIt = it.runIf(process.platform === "win32");

describe("createReviewStore", () => {
  winIt("records a Read under its repo id", () => {
    const store = makeStore();
    store.apply(readSig("D:\\app\\.worktrees\\b\\src\\a.ts"));
    const rec = store.get("w1#b");
    expect(rec?.sessionId).toBe("s1");
    expect([...(rec?.reads ?? [])]).toEqual(["src/a.ts"]);
    expect(rec?.checks).toBe("");
  });

  winIt("records shell reads of Bash and PowerShell", () => {
    const store = makeStore();
    store.apply(shellSig("Bash", "cat src/a.ts"));
    store.apply(shellSig("PowerShell", "cat src/b.ts"));
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual([
      "src/a.ts",
      "src/b.ts",
    ]);
  });

  winIt("reads a Git Bash path", () => {
    const store = makeStore();
    store.apply(shellSig("Bash", "cd /d/app/.worktrees/b && cat src/a.ts"));
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
  });

  winIt("counts a helper's read", () => {
    const store = makeStore();
    store.apply(
      readSig("D:\\app\\.worktrees\\b\\src\\a.ts", { agent_id: "x" }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
  });

  winIt("files a build peer's read under its opener", () => {
    const store = makeStore();
    store.apply(
      readSig("D:\\app\\.worktrees\\b\\src\\a.ts", {}, { key: "w1#b-build" }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
  });

  winIt("ignores a review peer", () => {
    const store = makeStore();
    store.apply(
      readSig("D:\\app\\.worktrees\\b\\src\\a.ts", {}, { key: "w1#b-codex" }),
    );
    expect(store.get("w1#b")).toBeUndefined();
    expect(store.get("w1#b-codex")).toBeUndefined();
  });

  winIt(
    "ignores an untagged signal, a search, a path outside the repo and the project folder itself (cat .)",
    () => {
      const store = makeStore();
      store.apply(
        readSig("D:\\app\\.worktrees\\b\\src\\a.ts", {}, { tagged: false }),
      );
      store.apply(
        sig({
          hook_event_name: "PreToolUse",
          tool_name: "Grep",
          tool_input: { pattern: "foo" },
        }),
      );
      store.apply(shellSig("Bash", "rg foo src/a.ts"));
      store.apply(readSig("C:\\elsewhere\\x.ts"));
      store.apply(shellSig("Bash", "cat ."));
      store.apply(shellSig("Bash", "cat .", { cwd: "D:\\app" }));
      expect([...(store.get("w1#b")?.reads ?? [])]).toEqual([]);
    },
  );

  winIt("ignores a vault workspace", () => {
    const store = makeStore();
    store.apply(
      readSig(
        "D:\\vault\\note.md",
        { cwd: "D:\\vault" },
        { key: "v1#b", workspaceId: VAULT_WS.id },
      ),
    );
    expect(store.get("v1#b")).toBeUndefined();
  });

  it("keeps the Manual check question's own text", () => {
    const store = makeStore();
    store.apply(manualCheckSig("Check the new panel opens"));
    expect(store.get("w1#b")?.checks).toBe("Check the new panel opens");
    store.apply(manualCheckSig("A helper's check", { agent_id: "x" }));
    expect(store.get("w1#b")?.checks).toBe("Check the new panel opens");
  });

  winIt("a peer sets neither checks nor the session id", () => {
    const store = makeStore();
    store.apply(
      readSig(
        "D:\\app\\.worktrees\\b\\src\\a.ts",
        { session_id: "peer-1" },
        { key: "w1#b-build" },
      ),
    );
    store.apply(
      manualCheckSig(
        "Peer check",
        { session_id: "peer-1" },
        { key: "w1#b-build" },
      ),
    );
    expect(store.get("w1#b")?.sessionId).toBe("");
    expect(store.get("w1#b")?.checks).toBe("");
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);

    store.apply(sig({ hook_event_name: "Stop", session_id: "s1" }));
    expect(store.get("w1#b")?.sessionId).toBe("s1");
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
  });

  winIt("starts over when a new task starts", () => {
    const store = makeStore();
    store.apply(readSig("D:\\app\\.worktrees\\b\\src\\a.ts"));
    store.apply(manualCheckSig("Check X"));
    store.apply(skillSig("superpowers:brainstorming"));
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual([]);
    expect(store.get("w1#b")?.checks ?? "").toBe("");
  });

  winIt("a helper's or peer's skill call keeps the record", () => {
    const store = makeStore();
    store.apply(readSig("D:\\app\\.worktrees\\b\\src\\a.ts"));
    store.apply(skillSig("superpowers:brainstorming", { agent_id: "x" }));
    store.apply(
      skillSig(
        "superpowers:brainstorming",
        { session_id: "peer-1" },
        { key: "w1#b-build" },
      ),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
  });

  winIt("starts over on another session", () => {
    const store = makeStore();
    store.apply(readSig("D:\\app\\.worktrees\\b\\src\\a.ts"));
    store.apply(manualCheckSig("Check X"));

    store.apply(
      sig({
        hook_event_name: "SessionStart",
        source: "compact",
        session_id: "s2",
      }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);

    store.apply(
      sig({
        hook_event_name: "SessionStart",
        source: "clear",
        session_id: "s1",
      }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);

    store.apply(
      sig(
        {
          hook_event_name: "SessionStart",
          source: "clear",
          session_id: "peer-2",
        },
        { key: "w1#b-build" },
      ),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);

    store.apply(
      sig({
        hook_event_name: "SessionStart",
        source: "clear",
        session_id: "s2",
      }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual([]);
    expect(store.get("w1#b")?.checks ?? "").toBe("");
  });

  winIt("saves only the record's own session", () => {
    const store = makeStore();
    store.apply(readSig("D:\\app\\.worktrees\\b\\src\\a.ts"));
    store.apply(manualCheckSig("Check X"));
    expect(store.saved("w1#b", "s1")).toEqual({
      reads: ["src/a.ts"],
      checks: "Check X",
    });
    expect(store.saved("w1#b", "other")).toBeUndefined();
  });

  it("restores for a session", () => {
    const store = makeStore();
    store.restore("w1#b", "s1", { reads: ["src/a.ts"], checks: "Check X" });
    store.apply(
      sig({
        hook_event_name: "SessionStart",
        source: "resume",
        session_id: "s1",
      }),
    );
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);
    expect(store.get("w1#b")?.checks).toBe("Check X");

    // a record the tab already has with reads wins
    store.restore("w1#b", "s1", { reads: ["src/old.ts"], checks: "Old" });
    expect([...(store.get("w1#b")?.reads ?? [])]).toEqual(["src/a.ts"]);

    store.forget("w1#b");
    expect(store.get("w1#b")).toBeUndefined();
  });

  it("drops a restored record when another session starts", () => {
    const store = makeStore();
    store.restore("w1#b", "s1", { reads: ["src/a.ts"], checks: "Check X" });
    store.apply(
      sig({
        hook_event_name: "SessionStart",
        source: "startup",
        session_id: "s2",
      }),
    );
    expect(store.get("w1#b")).toBeUndefined();
  });
});
