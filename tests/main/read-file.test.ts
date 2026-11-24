import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_PREVIEW_BYTES, readTextFile } from "../../src/main/read-file";

let dir: string;

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "read-file-"));
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("readTextFile", () => {
  it("refuses a relative path", async () => {
    expect(await readTextFile("rel/a.md")).toEqual({
      ok: false,
      error: "not absolute",
    });
  });

  it("reports a missing file", async () => {
    expect(await readTextFile(path.join(dir, "missing.md"))).toEqual({
      ok: false,
      error: "not found",
    });
  });

  it("refuses a directory", async () => {
    expect(await readTextFile(dir)).toEqual({
      ok: false,
      error: "not a file",
    });
  });

  it("refuses a file over the size cap", async () => {
    const big = path.join(dir, "big.txt");
    await fs.writeFile(big, Buffer.alloc(MAX_PREVIEW_BYTES + 1, "a"));
    expect(await readTextFile(big)).toEqual({ ok: false, error: "too large" });
  });

  it("reads a text file", async () => {
    const file = path.join(dir, "a.md");
    await fs.writeFile(file, "# hi");
    expect(await readTextFile(file)).toEqual({ ok: true, text: "# hi" });
  });

  it("reads a path written with backslashes", async () => {
    const file = path.join(dir, "b.md");
    await fs.writeFile(file, "# hi");
    const mixed = file.replace(/\//g, "\\");
    expect(await readTextFile(mixed)).toEqual({ ok: true, text: "# hi" });
  });
});
