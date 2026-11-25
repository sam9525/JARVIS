import { describe, expect, it } from "vitest";
import {
  looksLikeDiff,
  parseUnifiedDiff,
} from "../../src/renderer/git/parse-diff";

const TWO = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
@@ -10,2 +10,3 @@
 ten
+eleven
 twelve
diff --git a/b.ts b/b.ts
--- a/b.ts
+++ b/b.ts
@@ -1 +1 @@
-x
+y
\\ No newline at end of file
`;

describe("parseUnifiedDiff", () => {
  it("splits files, counts and numbers lines across hunks", () => {
    const files = parseUnifiedDiff(TWO);
    expect(files.map((f) => [f.newPath, f.added, f.removed])).toEqual([
      ["a.ts", 2, 1],
      ["b.ts", 1, 1],
    ]);
    const l = files[0].lines;
    expect(l[1]).toMatchObject({ kind: "ctx", oldNo: 1, newNo: 1 });
    expect(l[2]).toMatchObject({ kind: "del", oldNo: 2 });
    expect(l[3]).toMatchObject({ kind: "add", newNo: 2 });
    expect(l[7]).toMatchObject({ kind: "add", text: "eleven", newNo: 11 });
    expect(l[8]).toMatchObject({ kind: "ctx", oldNo: 11, newNo: 12 });
    expect(files[1].lines.at(-1)).toEqual({
      kind: "meta",
      text: "\\ No newline at end of file",
    });
  });

  it("marks binary files with no lines", () => {
    const [f] = parseUnifiedDiff(
      "diff --git a/i.png b/i.png\nindex 1..2\nBinary files a/i.png and b/i.png differ\n",
    );
    expect(f).toMatchObject({ binary: true, lines: [] });
  });

  it("reads rename paths", () => {
    const [f] = parseUnifiedDiff(
      "diff --git a/old.ts b/new.ts\nsimilarity index 90%\nrename from old.ts\nrename to new.ts\n",
    );
    expect([f.oldPath, f.newPath]).toEqual(["old.ts", "new.ts"]);
  });

  it("reads new files from /dev/null", () => {
    const [f] = parseUnifiedDiff(
      "diff --git a/n.ts b/n.ts\nnew file mode 100644\n--- /dev/null\n+++ b/n.ts\n@@ -0,0 +1,2 @@\n+a\n+b\n",
    );
    expect([f.oldPath, f.newPath, f.added]).toEqual(["/dev/null", "n.ts", 2]);
  });

  it("accepts a bare hunk as one file", () => {
    const files = parseUnifiedDiff("@@ -5,2 +5,2 @@\n a\n-b\n+c\n");
    expect(files).toHaveLength(1);
    expect(files[0].lines.map((x) => x.kind)).toEqual([
      "hunk",
      "ctx",
      "del",
      "add",
    ]);
  });

  it("starts a file at headerless --- / +++ lines", () => {
    const files = parseUnifiedDiff(
      "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-c\n+d\n",
    );
    expect(files.map((f) => f.newPath)).toEqual(["x", "y"]);
  });

  it("keeps a removed line that starts with dashes inside a hunk", () => {
    const [f] = parseUnifiedDiff("@@ -1,2 +1,1 @@\n--- note\n keep\n");
    expect(f.removed).toBe(1);
  });
});

describe("parseUnifiedDiff with wrong counts", () => {
  it("keeps every line when the counts are too small", () => {
    const [f] = parseUnifiedDiff("@@ -10 +10 @@\n a\n-b\n+c\n+d\n e\n");
    expect(f.lines).toHaveLength(6);
    expect(f.added).toBe(2);
  });

  it("adds no phantom row when the counts are too large", () => {
    const [f] = parseUnifiedDiff("@@ -1,9 +1,9 @@\n a\n+b\n");
    expect(f.lines.map((l) => l.kind)).toEqual(["hunk", "ctx", "add"]);
  });

  it("parses a removed line starting with dashes as a deletion", () => {
    const [f] = parseUnifiedDiff("@@ -1,2 +1,1 @@\n--- note\n keep\n");
    expect(f.lines[1]).toMatchObject({ kind: "del", text: "-- note" });
  });

  it("still starts a new file at a header pair inside the previous hunk", () => {
    const files = parseUnifiedDiff(
      "@@ -1 +1 @@\n-a\n+b\n--- a/y\n+++ b/y\n@@ -1 +1 @@\n-c\n+d\n",
    );
    expect(files).toHaveLength(2);
  });

  it("keeps a/ and b/ in rename paths and flags git binary patches", () => {
    const [r, b] = parseUnifiedDiff(
      "diff --git a/a/x b/b/x\nrename from a/x\nrename to b/x\ndiff --git a/i b/i\nGIT binary patch\n",
    );
    expect([r.oldPath, r.newPath]).toEqual(["a/x", "b/x"]);
    expect(b.binary).toBe(true);
  });
});

describe("looksLikeDiff", () => {
  it("detects headers and hunks only", () => {
    expect(looksLikeDiff("diff --git a/a b/a\n")).toBe(true);
    expect(looksLikeDiff("x\n@@ -1 +1 @@\n")).toBe(true);
    expect(looksLikeDiff("plain text")).toBe(false);
  });
});
