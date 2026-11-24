import { describe, it, expect, vi } from "vitest";
import { briefThenNudge } from "../../src/main/brief-then-nudge";

describe("briefThenNudge", () => {
  it("nudges after the briefing", async () => {
    const order: string[] = [];
    await briefThenNudge(
      async () => {
        order.push("brief");
      },
      () => order.push("nudge"),
    );
    expect(order).toEqual(["brief", "nudge"]);
  });

  it("still nudges, and logs, when the briefing fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const nudge = vi.fn();
    await expect(
      briefThenNudge(() => Promise.reject(new Error("no notes")), nudge),
    ).resolves.toBeUndefined();
    expect(nudge).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
