import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  codexConfigPath,
  readCodexProjects,
} from "../../../src/main/agents/codex-trust";

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-trust-"));
  await fs.mkdir(path.join(home, ".codex"));
});
afterEach(() => fs.rm(home, { recursive: true, force: true }));
const write = (text: string) =>
  fs.writeFile(path.join(home, ".codex", "config.toml"), text);

describe("readCodexProjects", () => {
  const read = () => readCodexProjects(codexConfigPath(home));

  it("reads single-quoted and double-quoted table keys as the path", async () => {
    await write("[projects.'d:\\data\\jarvis']\ntrust_level = \"trusted\"\n");
    expect(await read()).toEqual([
      { key: "d:\\data\\jarvis", level: "trusted" },
    ]);
    await write('[projects."d:\\\\data\\\\jarvis"]\ntrust_level = "trusted"\n');
    expect(await read()).toEqual([
      { key: "d:\\data\\jarvis", level: "trusted" },
    ]);
  });

  it("ignores a commented header", async () => {
    await write("# [projects.'d:\\x']\ntrust_level = \"trusted\"\n");
    expect(await read()).toEqual([]);
  });

  it("reads trust_level as written, or null when missing", async () => {
    await write(
      "[projects.'d:\\a']\ntrust_level = \"trusted\"\n[projects.'d:\\b']\ntrust_level = \"untrusted\"\n[projects.'d:\\c']\nmodel = \"gpt-5\"\n",
    );
    expect(await read()).toEqual([
      { key: "d:\\a", level: "trusted" },
      { key: "d:\\b", level: "untrusted" },
      { key: "d:\\c", level: null },
    ]);
  });
});
