import { describe, expect, it } from "vitest";
import { graphInput } from "../../src/renderer/review/review-graph-input";
import type { Review } from "../../src/shared/review";

const review: Review = {
  branch: "feature/x",
  folder: "D:/app/.worktrees/x",
  changed: [
    { id: "src/main/orchestrate.ts", status: "modified" },
    { id: "src/main/added.ts", status: "added" },
  ],
  changedTests: 1,
  affectedTotal: 2,
  unreadTotal: 1,
  unread: [
    { id: "src/main/idle-close.ts", imports: ["src/main/orchestrate.ts"] },
  ],
  hubs: [],
  edges: [
    { source: "src/main/idle-close.ts", target: "src/main/orchestrate.ts" },
  ],
  checks: "",
  noReads: false,
  noIndex: false,
};

describe("graphInput", () => {
  it("builds note nodes, passes edges through, and sets modified and impacted highlights", () => {
    const first = graphInput(review);

    expect(first.graph.nodes).toEqual([
      { id: "src/main/orchestrate.ts", type: "note" },
      { id: "src/main/added.ts", type: "note" },
      { id: "src/main/idle-close.ts", type: "note" },
    ]);
    expect(first.graph.edges).toEqual([
      { source: "src/main/idle-close.ts", target: "src/main/orchestrate.ts" },
    ]);
    expect(first.state.nodes).toEqual(
      new Map([
        ["src/main/orchestrate.ts", { kind: "modified", read: false }],
        ["src/main/added.ts", { kind: "modified", read: false }],
      ]),
    );
    expect(first.state.impacted).toEqual(
      new Map([["src/main/idle-close.ts", 0]]),
    );

    const second = graphInput(review);
    expect(second).toEqual(first);
  });
});
