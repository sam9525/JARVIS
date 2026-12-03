import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  isSafeModel,
  readPeerModels,
  writePeerModel,
} from "../../src/main/peer-models-store";
import { chooseModel, reviewModelFor } from "../../src/main/peer-model-lists";

describe("peer models store", () => {
  it("returns {} when the file is missing", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-"));
    expect(await readPeerModels(dir)).toEqual({});
  });

  it("round-trips per company", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-"));
    await writePeerModel(dir, "codex", "gpt-x");
    await writePeerModel(dir, "claude", "opus");
    expect(await readPeerModels(dir)).toEqual({
      codex: "gpt-x",
      claude: "opus",
    });
  });

  it("reads {} from malformed JSON", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-"));
    await fs.writeFile(path.join(dir, "jarvis-peer-models.json"), "{nope");
    expect(await readPeerModels(dir)).toEqual({});
  });

  it("accepts safe names and refuses flag-like ones", () => {
    expect(isSafeModel("--x")).toBe(false);
    expect(isSafeModel("gpt-6.2-sol")).toBe(true);
  });
});

describe("chooseModel", () => {
  const list = [{ id: "a", label: "A" }];
  it("keeps a saved model that is in the list", () => {
    expect(chooseModel("codex", "a", list)).toBe("a");
  });
  it("falls back to the default when saved is not in the list", () => {
    expect(chooseModel("codex", "b", list)).toBe("gpt-6.2-sol");
  });
  it("keeps a safe saved model when the list is empty", () => {
    expect(chooseModel("codex", "b", [])).toBe("b");
  });
  it("defaults on an unsafe saved model with an empty list", () => {
    expect(chooseModel("claude", "--x", [])).toBe("sonnet");
  });
});

describe("reviewModelFor", () => {
  const lists = {
    claude: [{ id: "sonnet", label: "Sonnet" }],
    codex: [{ id: "gpt-a", label: "A" }],
    antigravity: [],
  };
  const load = async (c: "claude" | "codex" | "antigravity") => lists[c];

  it("falls back for a claude model the list lacks", async () => {
    expect(await reviewModelFor("claude", "claude-sonnet-4-6", load)).toBe(
      "sonnet",
    );
  });
  it("falls back for a codex model missing from the cache list", async () => {
    expect(await reviewModelFor("codex", "gpt-gone", load)).toBe("gpt-6.2-sol");
  });
  it("keeps a safe antigravity model and never loads its list", async () => {
    const spy = vi.fn(load);
    expect(await reviewModelFor("antigravity", "gem-x", spy)).toBe("gem-x");
    expect(spy).not.toHaveBeenCalled();
  });
});
