import { describe, expect, it } from "vitest";
import { patchRowsOf } from "../../src/renderer/session-screen/diff-rows";
import { patchCounts } from "../../src/renderer/session-screen/screen-state";

describe("patchRowsOf", () => {
  it("numbers an Edit hunk from its real start", () => {
    const rows = patchRowsOf(["@@ -400,2 +400,2 @@", " keep", "-a", "+b"]);
    expect(rows[1]).toMatchObject({ oldNo: 400, newNo: 400 });
    expect(rows[2]).toMatchObject({ kind: "del", oldNo: 401 });
    expect(rows[3]).toMatchObject({ kind: "add", newNo: 401 });
  });
  it("restarts the numbers at each hunk", () => {
    const rows = patchRowsOf([
      "@@ -5,1 +5,1 @@",
      "-a",
      "@@ -90,1 +92,1 @@",
      "+b",
    ]);
    expect(rows[1]).toMatchObject({ oldNo: 5 });
    expect(rows[3]).toMatchObject({ newNo: 92 });
  });
  it("counts a Write from 1", () => {
    expect(patchRowsOf(["+x", "+y"])[1]).toMatchObject({ newNo: 2 });
  });
  it("leaves the +/- counts alone", () => {
    expect(patchCounts(["@@ -1,1 +1,1 @@", "-a", "+b", "+c"])).toEqual({
      added: 2,
      removed: 1,
    });
  });
});
