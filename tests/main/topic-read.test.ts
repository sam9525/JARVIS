import { describe, expect, it } from "vitest";
import { readsTopic } from "../../src/main/topic-read";
import type { Workspace } from "../../src/shared/types";

const ws: Workspace = {
  id: "d:/x",
  name: "Xray",
  rootPath: "D:/x",
  kind: "code",
  sourceId: "gitnexus",
};
const turn = {
  ws,
  label: "2",
  agent: "claude" as const,
  transcriptPath: "C:/t.jsonl",
};

describe("readsTopic", () => {
  it("reads a Claude worktree tab's transcript", () => {
    expect(readsTopic(turn)).toBe(true);
  });

  it("treats a session with no agent as Claude", () => {
    expect(readsTopic({ ...turn, agent: undefined })).toBe(true);
  });

  it("never reads a Codex or Antigravity transcript path", () => {
    expect(readsTopic({ ...turn, agent: "codex" })).toBe(false);
    expect(readsTopic({ ...turn, agent: "antigravity" })).toBe(false);
  });

  it("skips the main tab, the main agent, Scratch and a missing path", () => {
    expect(readsTopic({ ...turn, label: "main" })).toBe(false);
    expect(readsTopic({ ...turn, ws: { ...ws, isSelf: true } })).toBe(false);
    expect(readsTopic({ ...turn, ws: { ...ws, isScratch: true } })).toBe(false);
    expect(readsTopic({ ...turn, ws: undefined })).toBe(false);
    expect(readsTopic({ ...turn, transcriptPath: undefined })).toBe(false);
  });
});
