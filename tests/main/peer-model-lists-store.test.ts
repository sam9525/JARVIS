import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  peerModelListsPath,
  readPeerModelLists,
  writePeerModelLists,
} from "../../src/main/peer-model-lists-store";

describe("peer model lists store", () => {
  it("returns {} when the file is missing", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-lists-"));
    expect(await readPeerModelLists(dir)).toEqual({});
  });

  it("reads {} from malformed JSON", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-lists-"));
    await fs.writeFile(
      path.join(dir, "jarvis-peer-model-lists.json"),
      "{nope",
      "utf8",
    );
    expect(await readPeerModelLists(dir)).toEqual({});
  });

  it("round-trips the lists", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-lists-"));
    const lists = {
      codex: [{ id: "a", label: "A" }],
      claude: [{ id: "opus", label: "Opus" }],
    };
    await writePeerModelLists(dir, lists);
    expect(await readPeerModelLists(dir)).toEqual(lists);
  });

  it("drops unknown companies and bad entries", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "peer-lists-"));
    await fs.writeFile(
      peerModelListsPath(dir),
      JSON.stringify({
        other: [{ id: "x", label: "X" }],
        claude: "opus",
        codex: [
          { label: "A", id: "a", extra: 1 },
          { id: "", label: "B" },
          { id: "c" },
          null,
        ],
      }),
      "utf8",
    );
    const result = await readPeerModelLists(dir);
    expect(result).toEqual({ codex: [{ id: "a", label: "A" }] });
    expect(JSON.stringify(result.codex)).toBe('[{"id":"a","label":"A"}]');
  });
});
