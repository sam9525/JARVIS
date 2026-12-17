import { promises as fs } from "node:fs";
import path from "node:path";

export const MAX_PREVIEW_BYTES = 1 << 20;

export type ReadFileResult =
  | { ok: true; text: string }
  | {
      ok: false;
      error: "not absolute" | "not found" | "not a file" | "too large";
    };

export async function readTextFile(file: string): Promise<ReadFileResult> {
  if (!path.isAbsolute(file)) return { ok: false, error: "not absolute" };
  const info = await fs.stat(file).catch(() => null);
  if (!info) return { ok: false, error: "not found" };
  if (!info.isFile()) return { ok: false, error: "not a file" };
  if (info.size > MAX_PREVIEW_BYTES) return { ok: false, error: "too large" };
  const text = await fs.readFile(file, "utf8").catch(() => null);
  return text === null ? { ok: false, error: "not found" } : { ok: true, text };
}
