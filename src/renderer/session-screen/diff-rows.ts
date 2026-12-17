import {
  fileLabelOf,
  parseUnifiedDiff,
  type DiffLine,
} from "../git/parse-diff";

/** Flattens a unified diff to rows, with a file row before each file's lines. */
export function diffRowsOf(text: string): DiffLine[] {
  return parseUnifiedDiff(text).flatMap((file) => {
    const label = fileLabelOf(file);
    return label
      ? [{ kind: "meta" as const, text: label }, ...file.lines]
      : file.lines;
  });
}

const HUNK_START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** Edit patches carry `@@` headers that seed the numbers; a Write has none and counts from 1. */
export function patchRowsOf(patch: string[]): DiffLine[] {
  let oldNo = 1;
  let newNo = 1;
  return patch.map((line): DiffLine => {
    const hunk = HUNK_START.exec(line);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      return { kind: "hunk", text: line };
    }
    // `\ No newline at end of file` describes the line before it
    if (line.startsWith("\\")) return { kind: "meta", text: line };
    const text = line.slice(1);
    if (line.startsWith("+")) return { kind: "add", text, newNo: newNo++ };
    if (line.startsWith("-")) return { kind: "del", text, oldNo: oldNo++ };
    return { kind: "ctx", text, oldNo: oldNo++, newNo: newNo++ };
  });
}
