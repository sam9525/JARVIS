import fs from "node:fs/promises";

// the first timestamped line sits near the top; a transcript can run to many MB
const HEAD_BYTES = 64 * 1024;

/** When a transcript's conversation began: its first line's timestamp, in ms
 * epoch. Undefined for a missing file or a head with no timestamp. */
export async function transcriptStart(
  file: string,
): Promise<number | undefined> {
  let head: string;
  try {
    const handle = await fs.open(file, "r");
    try {
      const buf = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buf, 0, HEAD_BYTES, 0);
      head = buf.toString("utf8", 0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
  for (const line of head.split("\n")) {
    try {
      const at = Date.parse(
        (JSON.parse(line) as { timestamp?: string }).timestamp ?? "",
      );
      if (Number.isFinite(at)) return at;
    } catch {
      // the last line may be cut mid-record, and some lines are not JSON
    }
  }
  return undefined;
}
