import { describe, expect, it } from "vitest";
import { gitProjectOf } from "../../src/renderer/git/git-project";
import type { Workspace } from "../../src/shared/types";

const ws = (over: Partial<Workspace> = {}): Workspace => ({
  id: "p",
  name: "proj",
  rootPath: "/p",
  kind: "code",
  sourceId: "gitnexus",
  ...over,
});

describe("gitProjectOf", () => {
  it("is the shown project in its workspace view", () => {
    const p = ws();
    expect(gitProjectOf(p, false)).toBe(p);
  });
  it("is nothing on the command centre", () => {
    expect(gitProjectOf(ws(), true)).toBeNull();
    expect(gitProjectOf(null, false)).toBeNull();
  });
  it("is never the main agent or Scratch", () => {
    expect(gitProjectOf(ws({ isSelf: true }), false)).toBeNull();
    expect(gitProjectOf(ws({ isScratch: true }), false)).toBeNull();
  });
});
