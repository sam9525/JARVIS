import { promises as fs } from "node:fs";
import path from "node:path";

const MAX_BYTES = 20 * 1024 * 1024;

export async function savePastedImage(
  dir: string,
  bytes: Uint8Array,
  ext: "png" | "jpg" | "gif" | "webp",
  now: number,
): Promise<string> {
  if (bytes.byteLength > MAX_BYTES)
    throw new Error("pasted image is over 20 MiB");
  await fs.mkdir(dir, { recursive: true });
  // 'wx' fails on an existing name, so two saves in one millisecond keep both
  for (let n = 0; ; n++) {
    const file = path.join(
      dir,
      `pasted-${now}${n === 0 ? "" : `-${n}`}.${ext}`,
    );
    try {
      await fs.writeFile(file, bytes, { flag: "wx" });
      return file;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}
