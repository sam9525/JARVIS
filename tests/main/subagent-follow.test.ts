import { describe, expect, it } from "vitest";
import { followsSubagents } from "../../src/main/subagent-follow";
import type { Workspace } from "../../src/shared/types";

const ws: Workspace = {
  id: "d:/x",
  name: "Xray",
  rootPath: "D:/x",
  kind: "code",
  sourceId: "gitnexus",
};

describe("followsSubagents", () => {
  it("follows a Claude session in a project, with or without a named agent", () => {
    expect(followsSubagents({ ws, agent: "claude" })).toBe(true);
    expect(followsSubagents({ ws, agent: undefined })).toBe(true);
  });

  it("skips the main agent, whose card never shows", () => {
    expect(
      followsSubagents({ ws: { ...ws, isSelf: true }, agent: "claude" }),
    ).toBe(false);
  });

  it("skips Codex and Antigravity sessions", () => {
    expect(followsSubagents({ ws, agent: "codex" })).toBe(false);
    expect(followsSubagents({ ws, agent: "antigravity" })).toBe(false);
  });
});
