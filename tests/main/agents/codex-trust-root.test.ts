import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trustCodexRoot } from "../../../src/main/agents/codex-trust-root";

let home: string;
let file: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-root-"));
  await fs.mkdir(path.join(home, ".codex"));
  file = path.join(home, ".codex", "config.toml");
});
afterEach(() => fs.rm(home, { recursive: true, force: true }));

const ROOT = "d:\\data\\program\\jarvis";

describe("trustCodexRoot", () => {
  it("appends a table and keeps the file", async () => {
    await fs.writeFile(file, 'model = "gpt-5"');
    expect(await trustCodexRoot(home, ROOT)).toEqual({
      ok: true,
      already: false,
    });
    expect(await fs.readFile(file, "utf8")).toBe(
      `model = "gpt-5"\n\n[projects.'${ROOT}']\ntrust_level = "trusted"\n`,
    );
  });

  it("creates the file when missing", async () => {
    expect(await trustCodexRoot(home, ROOT)).toEqual({
      ok: true,
      already: false,
    });
    expect(await fs.readFile(file, "utf8")).toBe(
      `[projects.'${ROOT}']\ntrust_level = "trusted"\n`,
    );
  });

  it("already trusted", async () => {
    const text = `[projects.'${ROOT}']\ntrust_level = "trusted"\n`;
    await fs.writeFile(file, text);
    expect(await trustCodexRoot(home, ROOT)).toEqual({
      ok: true,
      already: true,
    });
    expect(await fs.readFile(file, "utf8")).toBe(text);
  });

  it("leaves an untrusted table alone", async () => {
    const text = `[projects.'${ROOT}']\ntrust_level = "untrusted"\n`;
    await fs.writeFile(file, text);
    const result = await trustCodexRoot(home, ROOT);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("untrusted");
    expect(await fs.readFile(file, "utf8")).toBe(text);
  });

  it("refuses a root with a single quote", async () => {
    expect((await trustCodexRoot(home, "d:\\it's")).ok).toBe(false);
  });

  it("writes the key lower-cased on Windows only, as Codex does", async () => {
    const root = "D:\\Data\\Program\\JARVIS";
    await trustCodexRoot(home, root);
    const key = process.platform === "win32" ? root.toLowerCase() : root;
    expect(await fs.readFile(file, "utf8")).toBe(
      `[projects.'${key}']\ntrust_level = "trusted"\n`,
    );
  });

  it("a write that throws does not block the next one", async () => {
    // a failed write whose temp-file cleanup also fails rejects
    const mkdir = vi.spyOn(fs, "mkdir").mockRejectedValueOnce(new Error("x"));
    const rm = vi.spyOn(fs, "rm").mockRejectedValueOnce(new Error("boom"));
    await expect(trustCodexRoot(home, ROOT)).rejects.toThrow("boom");
    mkdir.mockRestore();
    rm.mockRestore();
    expect(await trustCodexRoot(home, ROOT)).toEqual({
      ok: true,
      already: false,
    });
  });
});
