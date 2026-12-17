import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[][] = [];
let numstatTimesOut = false;

vi.mock("node:child_process", () => ({
  execFile: (
    _cmd: string,
    args: string[],
    _opts: unknown,
    cb: (err: unknown, stdout: string, stderr: string) => void,
  ) => {
    calls.push(args);
    if (args.includes("rev-parse") && args.includes("--verify"))
      return cb(null, "abc\n", "");
    if (args.includes("rev-parse")) return cb(null, "main\n", "");
    if (args.includes("--numstat") && numstatTimesOut)
      return cb({ killed: true, message: "timeout" }, "", "");
    const record = `\x1e${"a".repeat(40)}\x1faaaaaaa\x1fT\x1f1700000000\x1f\x1fsubject`;
    return cb(
      null,
      args.includes("--numstat") ? `${record}\n\n3\t1\tf.txt\n` : `${record}\n`,
      "",
    );
  },
}));

const { gitLog } = await import("../../src/main/git-history");

beforeEach(() => {
  calls.length = 0;
  numstatTimesOut = false;
});

const logCalls = () => calls.filter((a) => a.includes("log"));

describe("gitLog on a large repo", () => {
  it("reads counts with no rename detection or external diff tools", async () => {
    const r = await gitLog("/repo", { limit: 5 });
    expect(r.value.commits[0]).toMatchObject({ added: 3, removed: 1 });
    const [args] = logCalls();
    expect(args).toEqual(
      expect.arrayContaining([
        "--numstat",
        "--no-renames",
        "--no-ext-diff",
        "--no-textconv",
      ]),
    );
  });

  it("retries once without counts when the counted log times out", async () => {
    numstatTimesOut = true;
    const r = await gitLog("/repo", { limit: 5 });
    expect(r.ok).toBe(true);
    expect(logCalls()).toHaveLength(2);
    expect(logCalls()[1]).not.toContain("--numstat");
    const [c] = r.value.commits;
    expect(c.subject).toBe("subject");
    expect(c.added).toBeUndefined();
    expect(c.removed).toBeUndefined();
  });
});
