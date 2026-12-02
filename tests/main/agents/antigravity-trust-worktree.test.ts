import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { trustAntigravityWorktree } from "../../../src/main/agents/antigravity-trust-worktree";
import { trustAntigravityRoot } from "../../../src/main/agents/antigravity-trust-root";

let home: string;
let root: string;
let settingsFile: string;

const writeSettings = async (settings: unknown) => {
  await fs.mkdir(path.dirname(settingsFile), { recursive: true });
  await fs.writeFile(settingsFile, JSON.stringify(settings));
};
const readSettings = async () =>
  JSON.parse(await fs.readFile(settingsFile, "utf8"));
const worktree = async (label: string) => {
  const dir = path.join(root, ".worktrees", label);
  await fs.mkdir(dir, { recursive: true });
  return dir;
};

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-agy-wt-"));
  root = path.join(home, "repo");
  settingsFile = path.join(home, ".gemini/antigravity-cli/settings.json");
});

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

describe("trustAntigravityWorktree", () => {
  it("adds a worktree of a trusted repo and keeps the other settings", async () => {
    const wt = await worktree("main-specag");
    await writeSettings({ colorScheme: "dark", trustedWorkspaces: [root] });
    await trustAntigravityWorktree(home, root, wt);
    expect(await readSettings()).toEqual({
      colorScheme: "dark",
      trustedWorkspaces: [root, wt],
    });
  });

  it("matches the repo with other slashes and case", async () => {
    const wt = await worktree("a");
    await writeSettings({
      trustedWorkspaces: [root.replace(/\\/g, "/").toUpperCase() + "/"],
    });
    await trustAntigravityWorktree(home, root, wt);
    expect((await readSettings()).trustedWorkspaces).toContain(wt);
  });

  it("leaves an untrusted repo's list alone", async () => {
    const wt = await worktree("a");
    await writeSettings({ trustedWorkspaces: ["C:\\other"] });
    await trustAntigravityWorktree(home, root, wt);
    expect((await readSettings()).trustedWorkspaces).toEqual(["C:\\other"]);
  });

  it("does nothing for the repo folder itself", async () => {
    await writeSettings({ trustedWorkspaces: [root] });
    const before = await fs.readFile(settingsFile, "utf8");
    await trustAntigravityWorktree(home, root, root);
    expect(await fs.readFile(settingsFile, "utf8")).toBe(before);
  });

  it("drops the repo's removed worktrees and keeps everything else", async () => {
    const live = await worktree("live");
    const wt = await worktree("new");
    const gone = path.join(root, ".worktrees", "gone");
    const elsewhere = path.join(home, "missing-but-not-ours");
    await writeSettings({ trustedWorkspaces: [root, gone, live, elsewhere] });
    await trustAntigravityWorktree(home, root, wt);
    expect((await readSettings()).trustedWorkspaces).toEqual([
      root,
      live,
      elsewhere,
      wt,
    ]);
  });

  it("keeps every entry when launches overlap", async () => {
    const a = await worktree("a");
    const b = await worktree("b");
    await writeSettings({ trustedWorkspaces: [root] });
    await Promise.all([
      trustAntigravityWorktree(home, root, a),
      trustAntigravityWorktree(home, root, b),
    ]);
    expect((await readSettings()).trustedWorkspaces).toEqual([root, a, b]);
  });

  it("keeps a root trusted while a worktree entry is written", async () => {
    const a = await worktree("a");
    const other = path.join(home, "other");
    await writeSettings({ trustedWorkspaces: [root] });
    await Promise.all([
      trustAntigravityWorktree(home, root, a),
      trustAntigravityRoot(home, other),
      trustAntigravityWorktree(home, root, a),
    ]);
    expect((await readSettings()).trustedWorkspaces).toEqual([root, a, other]);
  });

  it.each([
    ["no file", null],
    ["broken JSON", "{nope"],
  ])("writes nothing with %s", async (_label, text) => {
    const wt = await worktree("a");
    if (text !== null) {
      await fs.mkdir(path.dirname(settingsFile), { recursive: true });
      await fs.writeFile(settingsFile, text);
    }
    await trustAntigravityWorktree(home, root, wt);
    const after = await fs.readFile(settingsFile, "utf8").catch(() => null);
    expect(after).toBe(text);
  });
});
