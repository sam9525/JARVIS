import { describe, expect, it } from "vitest";
import { combineSubagents } from "../../src/renderer/home/subagent-lists";

const row = (id: string) => ({ id, description: id, activity: "" });
const workspaceOf = (key: string) => key.split("#")[0];

describe("combineSubagents", () => {
  it("concatenates the sessions of one workspace", () => {
    const out = combineSubagents(
      { "a#1": [row("x")], "a#2": [row("y")] },
      workspaceOf,
    );
    expect(out.a.map((r) => r.id)).toEqual(["x", "y"]);
  });

  it("keeps another workspace apart", () => {
    const out = combineSubagents(
      { "a#1": [row("x")], "b#1": [row("z")] },
      workspaceOf,
    );
    expect(out.a.map((r) => r.id)).toEqual(["x"]);
    expect(out.b.map((r) => r.id)).toEqual(["z"]);
  });

  it("drops a session whose list is empty", () => {
    const out = combineSubagents({ "a#1": [], "a#2": [row("y")] }, workspaceOf);
    expect(out.a.map((r) => r.id)).toEqual(["y"]);
    expect(combineSubagents({ "b#1": [] }, workspaceOf)).toEqual({});
  });

  it("skips a key that belongs to no workspace", () => {
    expect(combineSubagents({ q: [row("x")] }, () => undefined)).toEqual({});
  });
});
