import { describe, it, expect } from "vitest";
import { proposalLine } from "../../src/renderer/todos/proposal-line";
import type { TodoProposal } from "../../src/shared/types";

const p = (id: string, workspace: string): TodoProposal => ({
  id,
  workspaceId: `ws-${workspace}`,
  workspace,
  tab: "main",
  text: `task ${id}`,
  proposedAt: 0,
});

describe("proposalLine", () => {
  it("says nothing for no proposals", () => {
    expect(proposalLine([])).toBeNull();
  });

  it("names the workspace for one proposal", () => {
    expect(proposalLine([p("a", "JARVIS")])).toBe("JARVIS proposes a to-do.");
  });

  it("counts several proposals", () => {
    expect(proposalLine([p("a", "JARVIS"), p("b", "AeroGraph")])).toBe(
      "2 new to-do proposals.",
    );
  });
});
