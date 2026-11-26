import { parseUnifiedDiff, type DiffLine } from "../git/parse-diff";

/** Flattens a unified diff to rows, with a file row before each file's lines. */
export function diffRowsOf(text: string): DiffLine[] {
  return parseUnifiedDiff(text).flatMap((file) => {
    const path = file.newPath || file.oldPath;
    return path
      ? [{ kind: "meta" as const, text: path }, ...file.lines]
      : file.lines;
  });
}

/** Edit/Write patch lines carry no hunk headers, so rows count from 1. */
export function patchRowsOf(patch: string[]): DiffLine[] {
  let oldNo = 1;
  let newNo = 1;
  return patch.map((line): DiffLine => {
    const text = line.slice(1);
    if (line.startsWith("+")) return { kind: "add", text, newNo: newNo++ };
    if (line.startsWith("-")) return { kind: "del", text, oldNo: oldNo++ };
    return { kind: "ctx", text, oldNo: oldNo++, newNo: newNo++ };
  });
}
