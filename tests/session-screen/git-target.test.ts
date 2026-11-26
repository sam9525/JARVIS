import { describe, expect, it } from "vitest";
import { gitTargetOf } from "../../src/renderer/session-screen/git-target";
import { splitFences } from "../../src/renderer/session-screen/split-fences";

describe("gitTargetOf", () => {
  it("maps git diff to the working tree", () => {
    expect(gitTargetOf("git diff --stat")).toEqual({ kind: "working" });
  });
  it("maps git show <hash> to that commit", () => {
    expect(gitTargetOf("git show abc1234 --stat")).toEqual({
      kind: "commit",
      hash: "abc1234",
    });
  });
  it("falls back to working without a hash", () => {
    expect(gitTargetOf("git show HEAD")).toEqual({ kind: "working" });
  });
  it("ignores other commands", () => {
    expect(gitTargetOf("git log")).toBeNull();
    expect(gitTargetOf("npm test")).toBeNull();
  });
});

describe("splitFences", () => {
  it("leaves fence-free text as one prose segment", () => {
    expect(splitFences("hello\nworld")).toEqual([
      { kind: "prose", text: "hello\nworld" },
    ]);
  });
  it("splits prose, code and prose", () => {
    expect(splitFences("a\n```ts\nx = 1\n```\nb")).toEqual([
      { kind: "prose", text: "a" },
      { kind: "code", lang: "ts", text: "x = 1" },
      { kind: "prose", text: "b" },
    ]);
  });
  it("runs an unclosed fence to the end", () => {
    expect(splitFences("```\nx\ny")).toEqual([
      { kind: "code", lang: "", text: "x\ny" },
    ]);
  });
});

describe("git prefixes and empty fences", () => {
  it("accepts -C and --no-pager before the subcommand", () => {
    expect(gitTargetOf("git -C ../repo diff")).toEqual({ kind: "working" });
    expect(gitTargetOf("git --no-pager show abc1234")).toEqual({
      kind: "commit",
      hash: "abc1234",
    });
    expect(gitTargetOf('git -C "my dir" show abc1234')).toEqual({
      kind: "commit",
      hash: "abc1234",
    });
  });
  it("keeps a non-hash ref on the working view", () => {
    expect(gitTargetOf("git show HEAD~1")).toEqual({ kind: "working" });
    expect(gitTargetOf("git show a..b")).toEqual({ kind: "working" });
  });
  it("drops a lone fence and an empty block", () => {
    expect(splitFences("text\n```")).toEqual([{ kind: "prose", text: "text" }]);
    expect(splitFences("```ts\n```")).toEqual([]);
  });
});
