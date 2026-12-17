export interface DiffLine {
  kind: "add" | "del" | "ctx" | "hunk" | "meta";
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  binary: boolean;
  added: number;
  removed: number;
  lines: DiffLine[];
}

export const MAX_DIFF_ROWS = 2000;

const NULL_PATH = "/dev/null";

/** A file's path: the /dev/null side of an added or deleted file never names it. */
export function filePathOf(file: DiffFile): string {
  return [file.newPath, file.oldPath].find((p) => p && p !== NULL_PATH) ?? "";
}

/** The path as shown, marked when the diff deletes the file. */
export function fileLabelOf(file: DiffFile): string {
  const path = filePathOf(file);
  return file.newPath === NULL_PATH ? `${path} (deleted)` : path;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function looksLikeDiff(text: string): boolean {
  return (
    /^diff --git /m.test(text) ||
    /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(text)
  );
}

function cleanPath(raw: string, stripPrefix = true): string {
  let p = raw.split("\t")[0].trim();
  if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
  if (p === "/dev/null") return p;
  return stripPrefix ? p.replace(/^[ab]\//, "") : p;
}

function newFile(oldPath = "", newPath = ""): DiffFile {
  return { oldPath, newPath, binary: false, added: 0, removed: 0, lines: [] };
}

export function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let cur: DiffFile | null = null;
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0;
  let newLeft = 0;

  const all = text.replace(/\r\n/g, "\n").split("\n");
  if (all[all.length - 1] === "") all.pop();
  let inHunk = false;

  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (line.startsWith("diff --git ")) {
      inHunk = false;
      const m = /^diff --git (.+?) (b\/.+|"b\/.+")$/.exec(line);
      cur = newFile(m ? cleanPath(m[1]) : "", m ? cleanPath(m[2]) : "");
      files.push(cur);
      oldLeft = newLeft = 0;
      continue;
    }
    const hunk = HUNK.exec(line);
    if (hunk) {
      if (!cur) {
        cur = newFile();
        files.push(cur);
      }
      inHunk = true;
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[3]);
      oldLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      newLeft = hunk[4] === undefined ? 1 : Number(hunk[4]);
      cur.lines.push({ kind: "hunk", text: line });
      continue;
    }
    if (line.startsWith("\\")) {
      if (cur && cur.lines.length > 0)
        cur.lines.push({ kind: "meta", text: line });
      continue;
    }
    // LLM-written fences often have wrong counts, so a hunk body runs until a
    // real header; the counts only decide whether a blank line is context
    const isHeaderPair =
      line.startsWith("--- ") &&
      all[i + 1]?.startsWith("+++ ") &&
      HUNK.test(all[i + 2] ?? "");
    if (cur && inHunk && !isHeaderPair) {
      const mark = line[0];
      const body = line.slice(1);
      if (mark === "+") {
        cur.lines.push({ kind: "add", text: body, newNo: newNo++ });
        cur.added++;
        newLeft--;
        continue;
      }
      if (mark === "-") {
        cur.lines.push({ kind: "del", text: body, oldNo: oldNo++ });
        cur.removed++;
        oldLeft--;
        continue;
      }
      if (mark === " " || (line === "" && (oldLeft > 0 || newLeft > 0))) {
        cur.lines.push({
          kind: "ctx",
          text: body,
          oldNo: oldNo++,
          newNo: newNo++,
        });
        oldLeft--;
        newLeft--;
        continue;
      }
    }
    if (line.startsWith("--- ")) {
      inHunk = false;
      if (!cur || cur.lines.length > 0) {
        cur = newFile();
        files.push(cur);
      }
      cur.oldPath = cleanPath(line.slice(4));
    } else if (line.startsWith("+++ ") && cur) {
      cur.newPath = cleanPath(line.slice(4));
    } else if (cur && line.startsWith("rename from ")) {
      cur.oldPath = cleanPath(line.slice(12), false);
    } else if (cur && line.startsWith("rename to ")) {
      cur.newPath = cleanPath(line.slice(10), false);
    } else if (cur && line === "GIT binary patch") {
      cur.binary = true;
    } else if (cur && /^Binary files .* differ$/.test(line)) {
      cur.binary = true;
    }
  }
  return files;
}
