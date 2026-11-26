import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { transcriptStart } from "../../src/main/transcript-start";

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-ts-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe("transcriptStart", () => {
  it("reads the first timestamp in the transcript", async () => {
    const file = path.join(dir, "s.jsonl");
    await fs.writeFile(
      file,
      [
        JSON.stringify({ type: "summary" }),
        JSON.stringify({ type: "user", timestamp: "2026-11-20T10:00:00.000Z" }),
        JSON.stringify({ type: "user", timestamp: "2026-11-21T10:00:00.000Z" }),
      ].join("\n") + "\n",
    );
    expect(await transcriptStart(file)).toBe(
      Date.parse("2026-11-20T10:00:00.000Z"),
    );
  });

  it("is undefined for a missing file or one with no timestamp", async () => {
    expect(await transcriptStart(path.join(dir, "none.jsonl"))).toBeUndefined();
    const file = path.join(dir, "bare.jsonl");
    await fs.writeFile(file, "not json\n{}\n");
    expect(await transcriptStart(file)).toBeUndefined();
  });
});
