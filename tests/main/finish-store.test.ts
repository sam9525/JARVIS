import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  finishesPath,
  readFinishes,
  writeFinishes,
} from "../../src/main/finish-store";
import type { Finish } from "../../src/main/orchestrate";

const finish = (over: Partial<Finish> = {}): Finish => ({
  workspace: "AeroGraph",
  session: "main",
  message: "built the panel",
  ended: "finished",
  ...over,
});

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "finish-store-"));

describe("finish store", () => {
  it("round-trips finishes", () => {
    const dir = tmp();
    const list = [
      finish(),
      finish({ session: "1", topic: "review", ended: "quiet", error: "x" }),
      finish({ ended: "background" }),
    ];
    writeFinishes(dir, list);
    expect(readFinishes(dir)).toEqual(list);
  });

  it("reads a missing file as empty", () => {
    expect(readFinishes(tmp())).toEqual([]);
  });

  it("reads a corrupt file as empty", () => {
    const dir = tmp();
    writeFileSync(finishesPath(dir), "{not json", "utf8");
    expect(readFinishes(dir)).toEqual([]);
  });

  it("drops entries that are not finishes", () => {
    const dir = tmp();
    const good = finish();
    writeFileSync(
      finishesPath(dir),
      JSON.stringify([
        { workspace: 1 },
        { ...good, ended: "bogus" },
        { ...good, message: undefined },
        good,
      ]),
      "utf8",
    );
    expect(readFinishes(dir)).toEqual([good]);
  });
});
