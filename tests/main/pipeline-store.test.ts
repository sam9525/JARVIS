import { describe, expect, it } from "vitest";
import { createPipelineStore } from "../../src/main/pipeline-store";
import type { PipelineSignal } from "../../src/main/pipeline-mapper";

function specSkill(key: string, tagged: boolean): PipelineSignal {
  return {
    key,
    workspaceId: "w1",
    tagged,
    raw: {
      session_id: "s1",
      cwd: "D:\\app",
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill: "superpowers:brainstorming" },
    },
  };
}

describe("createPipelineStore", () => {
  it("drops an untagged signal", () => {
    const store = createPipelineStore(() => true);
    expect(store.apply(specSkill("w1#1", false), 1)).toBe(false);
    expect(store.snapshot()).toEqual([]);
  });

  it("drops a tagged signal from a key it does not own", () => {
    const store = createPipelineStore(() => false);
    expect(store.apply(specSkill("w1#1", true), 1)).toBe(false);
    expect(store.snapshot()).toEqual([]);
  });

  it("creates a row for a tagged owned Spec skill", () => {
    const store = createPipelineStore((key) => key === "w1#1");
    expect(store.apply(specSkill("w1#1", true), 5)).toBe(true);
    expect(store.snapshot()).toMatchObject([
      { sessionKey: "w1#1", step: "spec", ts: 5 },
    ]);
  });

  it("reports no change when a signal leaves the row alone", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    const noise: PipelineSignal = {
      ...specSkill("w1#1", true),
      raw: { session_id: "s1", cwd: "D:\\app", hook_event_name: "Stop" },
    };
    expect(store.apply(noise, 2)).toBe(false);
  });

  it("moves spec to spec-review when a peer opens", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    expect(store.peerOpened("w1#1", 9)).toBe(true);
    expect(store.snapshot()[0]).toMatchObject({ step: "spec-review", ts: 9 });
  });

  it("ignores a peer opening for a key with no row", () => {
    const store = createPipelineStore(() => true);
    expect(store.peerOpened("w1#1", 9)).toBe(false);
  });

  it("forgets a row", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    expect(store.forget("w1#1")).toBe(true);
    expect(store.snapshot()).toEqual([]);
    expect(store.forget("w1#1")).toBe(false);
  });
});
