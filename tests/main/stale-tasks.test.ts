import { describe, expect, it } from "vitest";
import { staleWorking, STALE_DAYS } from "../../src/main/stale-tasks";
import type { ClosedSession } from "../../src/main/closed-sessions";
import type { Todo, Workspace } from "../../src/shared/types";

const DAY = 86_400_000;
const NOW = 100 * DAY;

const ws = (id: string, name: string): Workspace => ({
  id,
  name,
  rootPath: `/${id}`,
  kind: "code",
  sourceId: "gitnexus",
});
const todo = (
  raw: string,
  project: string | null,
  working: boolean,
  done = false,
): Todo => ({
  line: 0,
  raw,
  done,
  working,
  text: raw,
  project,
  title: null,
  created: null,
  checks: [],
});
const closed = (workspaceId: string, ageDays: number): ClosedSession => ({
  workspaceId,
  label: "a",
  sessionId: "s",
  cwd: "/x",
  topic: "",
  closedAt: NOW - ageDays * DAY,
});

describe("staleWorking", () => {
  const spaces = [ws("a", "alpha"), ws("o", "Obsidian vault")];
  const none = () => 0;

  it("uses a three-day window", () => expect(STALE_DAYS).toBe(3));

  it("lists a working task whose newest close is 4 days old", () => {
    const t = todo("- [/] x @alpha", "alpha", true);
    expect(staleWorking([t], spaces, none, [closed("a", 4)], NOW)).toEqual([
      t.raw,
    ]);
  });

  it("skips a task closed 1 day ago", () => {
    const t = todo("- [/] x @alpha", "alpha", true);
    expect(staleWorking([t], spaces, none, [closed("a", 1)], NOW)).toEqual([]);
  });

  it("skips a task with a live session", () => {
    const t = todo("- [/] x @alpha", "alpha", true);
    expect(staleWorking([t], spaces, () => 1, [], NOW)).toEqual([]);
  });

  it("lists a task with no closed records", () => {
    const t = todo("- [/] x @alpha", "alpha", true);
    expect(staleWorking([t], spaces, none, [], NOW)).toEqual([t.raw]);
  });

  it("never lists open or done tasks", () => {
    const open = todo("- [ ] x @alpha", "alpha", false);
    const done = todo("- [x] x @alpha", "alpha", false, true);
    expect(staleWorking([open, done], spaces, none, [], NOW)).toEqual([]);
  });

  it("matches a project name with a space", () => {
    const t = todo("- [/] x @Obsidian-vault", "Obsidian-vault", true);
    expect(staleWorking([t], spaces, () => 1, [], NOW)).toEqual([]);
    expect(staleWorking([t], spaces, none, [closed("o", 4)], NOW)).toEqual([
      t.raw,
    ]);
  });

  it("lists a working task whose project matches no workspace", () => {
    const t = todo("- [/] x @ghost", "ghost", true);
    expect(staleWorking([t], spaces, none, [], NOW)).toEqual([t.raw]);
  });

  it("skips a working task with an open check", () => {
    const t: Todo = {
      ...todo("- [/] x @JARVIS", "JARVIS", true),
      checks: [{ line: 1, raw: "  - [ ] x", done: false, text: "x" }],
    };
    expect(staleWorking([t], spaces, none, [], NOW)).toEqual([]);
  });

  it("a working task whose checks are all done can be stale", () => {
    const t: Todo = {
      ...todo("- [/] x @JARVIS", "JARVIS", true),
      checks: [{ line: 1, raw: "  - [x] x", done: true, text: "x" }],
    };
    expect(staleWorking([t], spaces, none, [], NOW)).toEqual([t.raw]);
  });
});
