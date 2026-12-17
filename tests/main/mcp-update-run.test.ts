import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { runProgram } from "../../src/main/mcp-update";

const node = process.execPath;

describe("runProgram", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the exit code and logs the command with it", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await runProgram(node, ["-e", "process.exit(3)"], 10_000);
    expect(result.code).toBe(3);
    expect(log.mock.calls.flat().join(" ")).toMatch(/exit 3/);
  });

  it("logs what a failing program wrote to stderr", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await runProgram(
      node,
      ["-e", "console.error('boom here'); process.exit(1)"],
      10_000,
    );
    expect(error.mock.calls.flat().join(" ")).toMatch(/boom here/);
  });

  it.runIf(process.platform === "win32")(
    "a .cmd found on PATH still sees its own folder (npm.cmd needs it)",
    async () => {
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-path-"));
      await fs.writeFile(path.join(dir, "probe.cmd"), "@echo %~dp0\r\n");
      const saved = process.env.PATH;
      process.env.PATH = `${dir};${saved}`;
      try {
        const { stdout } = await runProgram("probe.cmd", [], 10_000);
        expect(stdout.trim().toLowerCase()).toBe(`${dir}\\`.toLowerCase());
      } finally {
        process.env.PATH = saved;
      }
    },
  );

  it.runIf(process.platform === "win32")(
    "a timeout stops the whole process tree, not just the shell",
    async () => {
      vi.spyOn(console, "log").mockImplementation(() => undefined);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-run-"));
      const marker = path.join(dir, "late.txt").replace(/\\/g, "/");
      const cmd = path.join(dir, "slow.cmd");
      await fs.writeFile(
        cmd,
        `@"${node}" -e "setTimeout(()=>require('fs').writeFileSync('${marker}','x'),6000)"\r\n`,
      );
      // killed at 2 s, so node is surely running; it would write at about 6 s
      const result = await runProgram(cmd, [], 2_000);
      expect(result.code).toBeNull();
      await new Promise((r) => setTimeout(r, 6_000));
      expect(existsSync(marker)).toBe(false);
    },
    20_000,
  );
});
