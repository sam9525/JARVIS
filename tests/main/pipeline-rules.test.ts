import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  installPipelineRules,
  pipelineRulesTarget,
  rulesVersion,
} from "../../src/main/pipeline-rules";

const RULES_CONTENT =
  "<!-- jarvis-rules-version: 2 -->\n# JARVIS Pipeline Rules\n\nFollow the pipeline.\n";

let tmpRoot: string;
let homeDir: string;
let sourceFile: string;

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-pipeline-rules-"));
  homeDir = path.join(tmpRoot, "home");
  await fs.mkdir(homeDir);
  sourceFile = path.join(tmpRoot, "source.md");
  await fs.writeFile(sourceFile, RULES_CONTENT, "utf8");
});

async function writeTarget(text: string): Promise<string> {
  const target = pipelineRulesTarget(homeDir);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, text, "utf8");
  return target;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

describe("pipelineRulesTarget", () => {
  it("resolves the rules file inside ~/.claude/rules", () => {
    expect(pipelineRulesTarget("/h")).toBe(
      path.join("/h", ".claude", "rules", "jarvis-pipeline.md"),
    );
  });
});

describe("rulesVersion", () => {
  it("reads the comment line", () =>
    expect(rulesVersion("<!-- jarvis-rules-version: 7 -->\n# x")).toBe(7));
  it("reads a version from a CRLF file", () =>
    expect(rulesVersion("<!-- jarvis-rules-version: 7 -->\r\n# x")).toBe(7));
  it("ignores the marker in prose", () =>
    expect(rulesVersion("see jarvis-rules-version: 9 here")).toBeNull());
});

describe("installPipelineRules", () => {
  it("creates the rules folder", async () => {
    const target = pipelineRulesTarget(homeDir);

    const wrote = await installPipelineRules(sourceFile, target);

    expect(wrote).toBe(true);
    expect(await fs.readFile(target, "utf8")).toBe(RULES_CONTENT);
  });

  it("writes over a target without a version", async () => {
    const target = await writeTarget("old");

    const wrote = await installPipelineRules(sourceFile, target);

    expect(wrote).toBe(true);
    expect(await fs.readFile(target, "utf8")).toBe(RULES_CONTENT);
  });

  it("writes over a lower version", async () => {
    const target = await writeTarget("<!-- jarvis-rules-version: 1 -->\nold");

    expect(await installPipelineRules(sourceFile, target)).toBe(true);
    expect(await fs.readFile(target, "utf8")).toBe(RULES_CONTENT);
  });

  it("skips the same version with other content", async () => {
    const text = "<!-- jarvis-rules-version: 2 -->\nother";
    const target = await writeTarget(text);

    expect(await installPipelineRules(sourceFile, target)).toBe(false);
    expect(await fs.readFile(target, "utf8")).toBe(text);
  });

  it("skips a higher version", async () => {
    const text = "<!-- jarvis-rules-version: 3 -->\nnewer";
    const target = await writeTarget(text);

    expect(await installPipelineRules(sourceFile, target)).toBe(false);
    expect(await fs.readFile(target, "utf8")).toBe(text);
  });

  it("a source without a version loses to a versioned target", async () => {
    await fs.writeFile(sourceFile, "plain", "utf8");
    const target = await writeTarget("<!-- jarvis-rules-version: 1 -->\nx");

    expect(await installPipelineRules(sourceFile, target)).toBe(false);
  });

  it("leaves an identical file alone", async () => {
    const target = pipelineRulesTarget(homeDir);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, RULES_CONTENT, "utf8");
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(target, past, past);
    const before = (await fs.stat(target)).mtimeMs;

    const wrote = await installPipelineRules(sourceFile, target);
    const after = (await fs.stat(target)).mtimeMs;

    expect(wrote).toBe(false);
    expect(after).toBe(before);
  });

  it("logs and resolves false on a write error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const target = pipelineRulesTarget(homeDir);
    const claudeDir = path.join(homeDir, ".claude");
    await fs.mkdir(claudeDir, { recursive: true });
    // Places a regular file where the rules directory belongs to force a write error.
    await fs.writeFile(path.dirname(target), "not a folder", "utf8");

    const wrote = await installPipelineRules(sourceFile, target);

    expect(wrote).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it("logs and resolves false when the source is missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const missingSource = path.join(tmpRoot, "missing.md");
    const target = pipelineRulesTarget(homeDir);

    const wrote = await installPipelineRules(missingSource, target);

    expect(wrote).toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
