import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  antigravityLogPath,
  emptyAntigravityLog,
} from "../../../src/main/agents/antigravity-log";

describe("antigravityLogPath", () => {
  it("gives equal labels in two projects different logs", () => {
    const a = antigravityLogPath("U", "d:/a#review");
    const b = antigravityLogPath("U", "d:/b#review");
    expect(a).not.toBe(b);
    expect(path.dirname(a)).toBe(path.join("U", "antigravity-logs"));
    expect(path.basename(a)).toMatch(/^[0-9a-f]{16}\.log$/);
  });
});

describe("emptyAntigravityLog", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-agy-log-"));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("creates the folder and an empty log", async () => {
    const file = antigravityLogPath(dir, "d:/a#2");
    expect(await emptyAntigravityLog(file)).toBe(true);
    expect(await fs.readFile(file, "utf8")).toBe("");
  });

  it("empties an existing log", async () => {
    const file = path.join(dir, "a.log");
    await fs.writeFile(file, "old");
    expect(await emptyAntigravityLog(file)).toBe(true);
    expect(await fs.readFile(file, "utf8")).toBe("");
  });

  it("is false when the folder cannot be made", async () => {
    const userData = path.join(dir, "blocker");
    await fs.writeFile(userData, "");
    expect(
      await emptyAntigravityLog(antigravityLogPath(userData, "d:/a#2")),
    ).toBe(false);
  });
});
