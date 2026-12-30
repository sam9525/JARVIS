import { describe, expect, it, vi } from "vitest";
import { suggestTitle } from "../../src/main/todo-title";

const TASK =
  "Inbox message detail panel: its height should follow its content instead of always taking the full height";
const reply = (result: unknown, is_error = false) =>
  vi.fn().mockResolvedValue(JSON.stringify({ result, is_error }));

describe("suggestTitle", () => {
  it("sends the task on stdin with a 20 second limit", async () => {
    const run = reply("Inbox panel fits its content");
    expect(await suggestTitle(TASK, run)).toBe("Inbox panel fits its content");
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toContain(TASK);
    expect(run.mock.calls[0][1]).toBe(20_000);
  });

  it("makes no call for a text of 60 characters or less", async () => {
    const run = reply("Title");
    expect(await suggestTitle("a".repeat(60), run)).toBeNull();
    expect(await suggestTitle(`  ${"a".repeat(60)}  `, run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect(await suggestTitle("a".repeat(61), run)).toBe("Title");
  });

  it.each([
    ['"Fix the ring."', "Fix the ring"],
    ["\u201cFix the ring\u201d", "Fix the ring"],
    ['"Fix the ring".', "Fix the ring"],
    ['"Add" and "Edit"', '"Add" and "Edit"'],
    ["Fix the ring.", "Fix the ring"],
    ["Fix the ring\n", "Fix the ring"],
    ["```\nFix the ring\n```", "Fix the ring"],
  ])("cleans %j", async (raw, title) => {
    expect(await suggestTitle(TASK, reply(raw))).toBe(title);
  });

  it.each([["a".repeat(61)], ["**Fix** ring"], ["One\nTwo"], [""], [7]])(
    "refuses %j",
    async (raw) => {
      expect(await suggestTitle(TASK, reply(raw))).toBeNull();
    },
  );

  it("is null, and logs why, when the call fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await suggestTitle(TASK, reply("Limit reached", true))).toBeNull();
    expect(
      await suggestTitle(TASK, vi.fn().mockResolvedValue("not json")),
    ).toBeNull();
    expect(
      await suggestTitle(TASK, vi.fn().mockRejectedValue(new Error("x"))),
    ).toBeNull();
    expect(log).toHaveBeenCalledTimes(3);
    log.mockRestore();
  });
});
