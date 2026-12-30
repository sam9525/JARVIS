import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  antigravityModels,
  claudeModels,
  codexModels,
  peerModelEntry,
  reviewModelFor,
} from "../../src/main/peer-model-lists";

async function homeWithCache(content: string): Promise<string> {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "codex-"));
  await fs.mkdir(path.join(home, ".codex"));
  await fs.writeFile(path.join(home, ".codex", "models_cache.json"), content);
  return home;
}

describe("model lists", () => {
  it("capitalises the claude aliases", () => {
    expect(claudeModels()).toContainEqual({ id: "sonnet", label: "Sonnet" });
  });

  it("keeps the listed codex models only", async () => {
    const home = await homeWithCache(
      JSON.stringify({
        models: [
          { slug: "a", display_name: "A", visibility: "list" },
          { slug: "b", display_name: "B", visibility: "hide" },
          { slug: "c", display_name: "C", visibility: "list" },
        ],
      }),
    );
    expect(await codexModels(home)).toEqual([
      { id: "a", label: "A" },
      { id: "c", label: "C" },
    ]);
  });

  it("returns [] for malformed or missing codex cache", async () => {
    expect(await codexModels(await homeWithCache("{nope"))).toEqual([]);
    expect(await codexModels(os.tmpdir() + "/no-such-home-x")).toEqual([]);
  });

  it("parses agy output lines with a tab", async () => {
    const out =
      "Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\n";
    expect(await antigravityModels(async () => out)).toEqual([
      { id: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
    ]);
    expect(await antigravityModels(async () => "")).toEqual([]);
  });
});

describe("reviewModelFor antigravity", () => {
  it("antigravity falls back when the saved model left the list", async () => {
    expect(
      await reviewModelFor("antigravity", "gemini-0-gone-high", async () => [
        { id: "gemini-4-neon-high", label: "x" },
      ]),
    ).toBe("gemini-4-hydrogen-high");
  });

  it("antigravity keeps a listed saved model", async () => {
    expect(
      await reviewModelFor("antigravity", "gemini-4-neon-high", async () => [
        { id: "gemini-4-neon-high", label: "x" },
      ]),
    ).toBe("gemini-4-neon-high");
  });

  it("antigravity keeps a safe saved name when the list is empty", async () => {
    expect(
      await reviewModelFor("antigravity", "gemini-4-neon-high", async () => []),
    ).toBe("gemini-4-neon-high");
  });
});

describe("peerModelEntry", () => {
  const list = [{ id: "a", label: "A" }];

  it("keeps a listed choice", () => {
    expect(peerModelEntry("codex", "a", list)).toEqual({ list, chosen: "a" });
  });

  it("names a choice that left the list", () => {
    expect(peerModelEntry("codex", "b", list)).toEqual({
      list,
      chosen: "gpt-6.2-sol",
      gone: "b",
    });
  });

  it("reports nothing gone without a choice", () => {
    expect(peerModelEntry("codex", undefined, list)).toEqual({
      list,
      chosen: "gpt-6.2-sol",
    });
  });

  it("names a saved default that left the list", () => {
    expect(peerModelEntry("codex", "gpt-6.2-sol", list)).toEqual({
      list,
      chosen: "gpt-6.2-sol",
      gone: "gpt-6.2-sol",
    });
  });

  it("reports nothing gone while the list is empty", () => {
    expect(peerModelEntry("codex", "--x", [])).toEqual({
      list: [],
      chosen: "gpt-6.2-sol",
    });
  });

  it("keeps the choice while the list is empty", () => {
    expect(peerModelEntry("codex", "b", [])).toEqual({ list: [], chosen: "b" });
  });
});
