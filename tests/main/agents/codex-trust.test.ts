import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isCodexTrusted } from "../../../src/main/agents/codex-trust";

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-trust-"));
  await fs.mkdir(path.join(home, ".codex"));
});
afterEach(() => fs.rm(home, { recursive: true, force: true }));
const write = (text: string) =>
  fs.writeFile(path.join(home, ".codex", "config.toml"), text);

describe("isCodexTrusted", () => {
  it("matches a trusted table whatever the case and slash", async () => {
    await write(
      "[projects.'d:\\data\\program\\jarvis']\ntrust_level = \"trusted\"\n",
    );
    expect(await isCodexTrusted(home, "D:\\Data\\Program\\JARVIS")).toBe(true);
    await write(
      '[projects."d:\\\\data\\\\program\\\\jarvis"]\ntrust_level = "trusted"\n',
    );
    expect(await isCodexTrusted(home, "D:\\Data\\Program\\JARVIS")).toBe(true);
  });

  it("a worktree counts as its repo root", async () => {
    await write(
      "[projects.'d:\\data\\program\\jarvis']\ntrust_level = \"trusted\"\n",
    );
    expect(
      await isCodexTrusted(
        home,
        "D:\\Data\\Program\\JARVIS\\.worktrees\\first",
      ),
    ).toBe(true);
  });

  it("ignores a commented table", async () => {
    await write("# [projects.'d:\\x']\ntrust_level = \"trusted\"\n");
    expect(await isCodexTrusted(home, "d:\\x")).toBe(false);
  });

  it("an untrusted table is an answer, so Codex will not ask", async () => {
    await write("[projects.'d:\\x']\ntrust_level = \"untrusted\"\n");
    expect(await isCodexTrusted(home, "d:\\x")).toBe(true);
  });

  it("a table without a trust_level is no answer", async () => {
    await write("[projects.'d:\\x']\nmodel = \"gpt-5\"\n");
    expect(await isCodexTrusted(home, "d:\\x")).toBe(false);
  });

  it("a missing file is untrusted", async () => {
    expect(await isCodexTrusted(home, "d:\\x")).toBe(false);
  });
});
