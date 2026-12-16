import { describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../src/main/sessions";
import { countedTabs } from "../../src/main/tab-limit";

const tab = (label: string, over: Partial<SessionInfo> = {}): SessionInfo => ({
  key: `d:/aero#${label}`,
  workspaceId: "d:/aero",
  label,
  cwd: "d:/aero",
  worktree: false,
  delegated: false,
  ...over,
});

const never = async () => false;

describe("countedTabs", () => {
  it("counts live tabs", async () => {
    const list = [tab("main"), tab("a"), tab("b")];
    expect(await countedTabs(list, () => true, never)).toEqual([
      "main",
      "a",
      "b",
    ]);
  });

  it("ignores sessions without a terminal", async () => {
    const list = [tab("main"), tab("a"), tab("b")];
    const result = await countedTabs(list, (k) => !k.endsWith("#b"), never);
    expect(result).toEqual(["main", "a"]);
  });

  it("never counts peers", async () => {
    const list = [tab("main"), tab("a"), tab("p", { peerOf: "a" })];
    expect(await countedTabs(list, () => true, never)).toEqual(["main", "a"]);
  });

  it("leaves out merged worktree tabs", async () => {
    const merged = vi.fn(async () => true);
    const list = [
      tab("main", { worktree: true }),
      tab("plain"),
      tab("wt", { worktree: true }),
    ];
    const result = await countedTabs(list, () => true, merged);
    expect(result).toEqual(["main", "plain"]);
    expect(merged).toHaveBeenCalledTimes(1);
    expect(merged).toHaveBeenCalledWith(list[2]);
  });
});
