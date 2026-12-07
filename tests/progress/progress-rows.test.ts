import { describe, it, expect } from "vitest";
import {
  isGate,
  progressRows,
  progressTabs,
} from "../../src/renderer/progress/progress-rows";
import type { SessionTab } from "../../src/renderer/terminal/session-tabs";
import type {
  Pipeline,
  SessionStatus,
  Workspace,
  WorkspaceStatus,
} from "../../src/shared/types";

const tab = (key: string, label: string): SessionTab => ({
  key,
  label,
  kind: "idle",
  workspaceId: "w",
});

const pipeline = (
  over: Partial<Pipeline> & { sessionKey: string },
): Pipeline => ({
  workspaceId: "w",
  sessionId: "s",
  step: "spec",
  from: "spec",
  ts: 1,
  ...over,
});

describe("progressRows", () => {
  it("follows the order and labels of the tabs", () => {
    const rows = progressRows([tab("a", "main"), tab("b", "fix")], []);
    expect(rows.map((r) => [r.key, r.label])).toEqual([
      ["a", "main"],
      ["b", "fix"],
    ]);
  });

  it("makes no row for a pipeline whose key has no tab", () => {
    const rows = progressRows(
      [tab("a", "main")],
      [pipeline({ sessionKey: "z" })],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].steps).toBeNull();
  });

  it("gives a tab without a pipeline null steps", () => {
    expect(progressRows([tab("a", "main")], [])[0].steps).toBeNull();
  });

  it("marks unknown before from, done to the current step, later after", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [pipeline({ sessionKey: "a", from: "plan-gate", step: "build" })],
    );
    expect(row.steps?.map((s) => s.state)).toEqual([
      "unknown",
      "unknown",
      "unknown",
      "unknown",
      "unknown",
      "done",
      "current",
      "later",
      "later",
    ]);
    expect(row.steps?.[6].step).toBe("build");
  });

  it("copies build while the step is at or past build", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "manual-check",
          build: { done: 3, total: 7 },
        }),
      ],
    );
    expect(row.build).toEqual({ done: 3, total: 7 });
  });

  it("drops build while the step is plan", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "plan",
          build: { done: 3, total: 7 },
        }),
      ],
    );
    expect(row.build).toBeUndefined();
  });

  it("puts the task on a build row", () => {
    const task = { text: "Task 2: B", guess: false };
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "build",
          build: { done: 1, total: 3, task },
        }),
      ],
    );
    expect(row.task).toEqual(task);
    expect(row.build).toEqual({ done: 1, total: 3 });
    expect("task" in (row.build as object)).toBe(false);
  });

  it("drops the task past build", () => {
    const [row] = progressRows(
      [tab("a", "main")],
      [
        pipeline({
          sessionKey: "a",
          step: "manual-check",
          build: {
            done: 1,
            total: 3,
            task: { text: "Task 2: B", guess: false },
          },
        }),
      ],
    );
    expect(row.build).toEqual({ done: 1, total: 3 });
    expect("task" in row).toBe(false);
  });

  it("copies the tab's kind and call onto the row", () => {
    const t = {
      ...tab("a", "main"),
      kind: "working" as const,
      call: "Grep(foo)",
    };
    const [noPipe] = progressRows([t], []);
    expect(noPipe).toMatchObject({
      steps: null,
      kind: "working",
      call: "Grep(foo)",
    });

    const [withPipe] = progressRows(
      [t],
      [pipeline({ sessionKey: "a", step: "build" })],
    );
    expect(withPipe).toMatchObject({
      kind: "working",
      call: "Grep(foo)",
    });
    expect(withPipe.steps).not.toBeNull();
  });

  it("adds no call for an empty one", () => {
    const t = { ...tab("a", "main"), call: "" };
    const [noPipe] = progressRows([t], []);
    expect("call" in noPipe).toBe(false);

    const [withPipe] = progressRows(
      [t],
      [pipeline({ sessionKey: "a", step: "build" })],
    );
    expect("call" in withPipe).toBe(false);
  });
});

describe("isGate", () => {
  it("is true for the three gates only", () => {
    expect(isGate("spec-gate")).toBe(true);
    expect(isGate("plan-gate")).toBe(true);
    expect(isGate("manual-check")).toBe(true);
    expect(isGate("build")).toBe(false);
    expect(isGate("spec-review")).toBe(false);
  });
});

const REPO: Workspace = {
  id: "repo",
  name: "Repo",
  rootPath: "/r",
  kind: "code",
  sourceId: "gitnexus",
};

const session = (
  key: string,
  label: string,
  extra: Partial<SessionStatus> = {},
): SessionStatus => ({
  key,
  label,
  kind: "idle",
  live: true,
  call: "",
  since: 0,
  worktree: false,
  ...extra,
});

const statusOf = (sessions: SessionStatus[]): WorkspaceStatus => ({
  workspaceId: "repo",
  kind: "idle",
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions,
});

describe("progressTabs", () => {
  it("keeps the order and labels of the non-peer tabs", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo", "main"),
        session("repo#1", "1"),
        session("repo#2", "2"),
      ]),
    ]);
    expect(tabs.map((t) => [t.key, t.label])).toEqual([
      ["repo", "main"],
      ["repo#1", "1"],
      ["repo#2", "2"],
    ]);
  });

  it("makes no row for a peer", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo", "main"),
        session("repo#1", "1"),
        session("repo#2", "peer", { peerOf: "repo#1" }),
      ]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["repo", "repo#1"]);
  });

  it("makes no row for a peer promoted to top level", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo", "main"),
        session("repo#1", "peer", { peerOf: "repo#9" }),
        session("repo#2", "2"),
      ]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["repo", "repo#2"]);
  });

  it("carries the call of a working session", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo#1", "1", { kind: "working", call: "Edit(a.ts)" }),
      ]),
    ]);
    expect(tabs.find((t) => t.key === "repo#1")?.call).toBe("Edit(a.ts)");
  });

  it("carries the call of an asking or blocked session", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo#1", "1", { kind: "asking", call: "Spec" }),
        session("repo#2", "2", { kind: "blocked", call: "Bash(npm test)" }),
      ]),
    ]);
    expect(tabs.find((t) => t.key === "repo#1")?.call).toBe("Spec");
    expect(tabs.find((t) => t.key === "repo#2")?.call).toBe("Bash(npm test)");
  });

  it("keeps each session's own call", () => {
    const tabs = progressTabs(REPO, [
      {
        ...statusOf([
          session("repo#1", "1", { kind: "working", call: "Read(a.ts)" }),
          session("repo#2", "2", { kind: "working", call: "Read(b.ts)" }),
        ]),
        call: "Grep(x)",
      },
    ]);
    expect(tabs.find((t) => t.key === "repo#1")?.call).toBe("Read(a.ts)");
    expect(tabs.find((t) => t.key === "repo#2")?.call).toBe("Read(b.ts)");
  });

  it("drops the stale call of an idle session", () => {
    const tabs = progressTabs(REPO, [
      statusOf([session("repo#1", "1", { kind: "idle", call: "Read(x.ts)" })]),
    ]);
    expect(tabs.find((t) => t.key === "repo#1")?.call).toBeUndefined();
  });

  it("drops the call of a plain-text question", () => {
    const tabs = progressTabs(REPO, [
      statusOf([
        session("repo#1", "1", {
          kind: "idle",
          ended: "question",
          call: "Read(x.ts)",
        }),
      ]),
    ]);
    const tab = tabs.find((t) => t.key === "repo#1");
    expect(tab?.kind).toBe("asking");
    expect(tab?.call).toBeUndefined();
  });

  it("gives no call for an empty call", () => {
    const tabs = progressTabs(REPO, [
      statusOf([session("repo#1", "1", { kind: "working", call: "" })]),
    ]);
    expect(tabs.find((t) => t.key === "repo#1")?.call).toBeUndefined();
  });
});
