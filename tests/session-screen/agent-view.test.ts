import { describe, expect, it } from "vitest";
import { noteAgentStatuses } from "../../src/renderer/session-screen/agent-view";
import {
  clearViewMode,
  getViewMode,
  setViewMode,
} from "../../src/renderer/session-screen/view-mode";
import type {
  AgentId,
  StatusKind,
  WorkspaceStatus,
} from "../../src/shared/types";

const statuses = (
  sessions: { key: string; kind: StatusKind; agent?: AgentId }[],
): WorkspaceStatus[] => [
  {
    workspaceId: "w",
    kind: "idle",
    call: "",
    sessions: sessions.map((s) => ({
      label: s.key,
      live: true,
      call: "",
      since: 0,
      worktree: false,
      ...s,
    })),
  } as WorkspaceStatus,
];
const note = (key: string, kind: StatusKind, agent: AgentId = "codex") =>
  noteAgentStatuses(statuses([{ key, kind, agent }]));

describe("agent view", () => {
  it("shows a Codex tab's terminal until its first hook, then the screen", () => {
    note("av-1", "idle");
    expect(getViewMode("av-1")).toBe("raw");
    note("av-1", "working");
    expect(getViewMode("av-1")).toBe("screen");
    note("av-1", "idle");
    expect(getViewMode("av-1")).toBe("screen");
  });

  it("keeps the user's own choice before the first hook", () => {
    note("av-2", "idle");
    setViewMode("av-2", "screen");
    note("av-2", "idle");
    expect(getViewMode("av-2")).toBe("screen");
  });

  it("switches to raw when a prompt opens and respects a switch back until the next", () => {
    note("av-3", "working");
    setViewMode("av-3", "screen");
    note("av-3", "blocked");
    expect(getViewMode("av-3")).toBe("raw");
    setViewMode("av-3", "screen");
    note("av-3", "blocked");
    expect(getViewMode("av-3")).toBe("screen");
    note("av-3", "working");
    note("av-3", "asking");
    expect(getViewMode("av-3")).toBe("raw");
  });

  it("leaves Claude tabs alone", () => {
    note("av-4", "idle", "claude");
    note("av-4", "blocked", "claude");
    expect(getViewMode("av-4")).toBe("screen");
  });

  it("gives an Antigravity tab the screen after its first hook and raw on a permission prompt", () => {
    note("av-5", "idle", "antigravity");
    expect(getViewMode("av-5")).toBe("raw");
    note("av-5", "working", "antigravity");
    expect(getViewMode("av-5")).toBe("screen");
    // agy's "needs" notification code maps to a permission_prompt, read as blocked
    note("av-5", "blocked", "antigravity");
    expect(getViewMode("av-5")).toBe("raw");
  });

  it("a key that closes and comes back starts unheard again", () => {
    note("av-6", "working");
    noteAgentStatuses(statuses([]));
    clearViewMode("av-6");
    note("av-6", "idle");
    expect(getViewMode("av-6")).toBe("raw");
  });
});
