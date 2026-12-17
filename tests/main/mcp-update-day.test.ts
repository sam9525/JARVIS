import { describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  dailyMcpUpdate,
  readLastChecked,
  writeLastChecked,
} from "../../src/main/mcp-update-day";
import type { McpTarget } from "../../src/main/mcp-targets";
import type { UpdateResult } from "../../src/main/mcp-update";

const target: McpTarget = {
  kind: "npm",
  pkg: "gitnexus",
  dir: "C:\\npm\\node_modules\\gitnexus",
};

async function harness(opts: {
  lastChecked?: string;
  targets?: McpTarget[] | Error;
  result?: UpdateResult;
}) {
  const userData = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-day-"));
  if (opts.lastChecked) await writeLastChecked(userData, opts.lastChecked);
  const shown: (string | null)[] = [];
  let updates = 0;
  await dailyMcpUpdate({
    userData,
    today: "2026-12-10",
    resolve: async () => {
      if (opts.targets instanceof Error) throw opts.targets;
      return opts.targets ?? [target];
    },
    update: async () => {
      updates++;
      return opts.result ?? { checked: true, note: null };
    },
    show: (note) => shown.push(note),
  });
  return { shown, updates, stamp: await readLastChecked(userData) };
}

describe("dailyMcpUpdate", () => {
  it("skips when already checked today", async () => {
    const r = await harness({ lastChecked: "2026-12-10" });
    expect(r.updates).toBe(0);
    expect(r.shown).toEqual([]);
  });

  it("runs, shows the running line, then the result", async () => {
    const r = await harness({
      lastChecked: "2026-12-09",
      result: {
        checked: true,
        note: "MCP servers updated: gitnexus 1.2.0→1.3.0",
      },
    });
    expect(r.shown).toEqual([
      "Updating MCP servers…",
      "MCP servers updated: gitnexus 1.2.0→1.3.0",
    ]);
    expect(r.stamp).toBe("2026-12-10");
  });

  it("does not stamp an unchecked run", async () => {
    const r = await harness({
      lastChecked: "2026-12-09",
      result: { checked: false, note: null },
    });
    expect(r.stamp).toBe("2026-12-09");
    expect(r.shown.at(-1)).toBeNull();
  });

  it("never rejects", async () => {
    const r = await harness({ targets: new Error("boom") });
    expect(r.shown.at(-1)).toBeNull();
    expect(r.stamp).toBeNull();
  });

  it("no targets", async () => {
    const r = await harness({ targets: [] });
    expect(r.updates).toBe(0);
    expect(r.stamp).toBe("2026-12-10");
    expect(r.shown.at(-1)).toBeNull();
  });

  it("reads no stamp from a missing or broken file", async () => {
    const userData = await fs.mkdtemp(path.join(os.tmpdir(), "mcp-day-"));
    expect(await readLastChecked(userData)).toBeNull();
    await fs.writeFile(path.join(userData, "mcp-update.json"), "{oops");
    expect(await readLastChecked(userData)).toBeNull();
  });
});
