import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trustAntigravityRoot } from "../../../src/main/agents/antigravity-trust-root";

let home: string;
let root: string;
let settingsFile: string;

const writeRaw = async (text: string) => {
  await fs.mkdir(path.dirname(settingsFile), { recursive: true });
  await fs.writeFile(settingsFile, text);
};
const writeSettings = (settings: unknown) => writeRaw(JSON.stringify(settings));
const readRaw = () => fs.readFile(settingsFile, "utf8");

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-agy-root-"));
  root = path.join(home, "repo");
  settingsFile = path.join(home, ".gemini/antigravity-cli/settings.json");
});

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

describe("trustAntigravityRoot", () => {
  it("adds the root and keeps other keys", async () => {
    await writeSettings({ colorScheme: "dark", trustedWorkspaces: ["C:\\x"] });
    expect(await trustAntigravityRoot(home, root)).toEqual({
      ok: true,
      already: false,
    });
    expect(JSON.parse(await readRaw())).toEqual({
      colorScheme: "dark",
      trustedWorkspaces: ["C:\\x", root],
    });
  });

  it("does not add a root listed with other case or slashes", async () => {
    await writeSettings({
      trustedWorkspaces: [root.replace(/\\/g, "/").toUpperCase()],
    });
    const before = await readRaw();
    expect(await trustAntigravityRoot(home, root)).toEqual({
      ok: true,
      already: true,
    });
    expect(await readRaw()).toBe(before);
  });

  it("creates the list when the file has none", async () => {
    await writeSettings({ colorScheme: "dark" });
    await trustAntigravityRoot(home, root);
    expect(JSON.parse(await readRaw())).toEqual({
      colorScheme: "dark",
      trustedWorkspaces: [root],
    });
  });

  it("creates the file when it is missing", async () => {
    expect(await trustAntigravityRoot(home, root)).toEqual({
      ok: true,
      already: false,
    });
    expect(JSON.parse(await readRaw())).toEqual({ trustedWorkspaces: [root] });
  });

  it("leaves an unparsable file alone", async () => {
    await writeRaw("{oops");
    const result = await trustAntigravityRoot(home, root);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("settings.json");
    expect(await readRaw()).toBe("{oops");
  });

  it("a write that throws does not block the next one", async () => {
    // a failed write whose temp-file cleanup also fails rejects
    const mkdir = vi.spyOn(fs, "mkdir").mockRejectedValueOnce(new Error("x"));
    const rm = vi.spyOn(fs, "rm").mockRejectedValueOnce(new Error("boom"));
    await expect(trustAntigravityRoot(home, root)).rejects.toThrow("boom");
    mkdir.mockRestore();
    rm.mockRestore();
    expect(await trustAntigravityRoot(home, root)).toEqual({
      ok: true,
      already: false,
    });
  });

  it("leaves no temp file behind", async () => {
    await writeSettings({ trustedWorkspaces: [] });
    await trustAntigravityRoot(home, root);
    expect(await fs.readdir(path.dirname(settingsFile))).toEqual([
      "settings.json",
    ]);
  });
});
