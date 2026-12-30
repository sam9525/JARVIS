import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

/** Where the session's `agy` writes its CLI log. Hashed, because a session key
 * holds a path and a tab label. */
export function antigravityLogPath(
  userData: string,
  sessionKey: string,
): string {
  const name = createHash("sha256")
    .update(sessionKey)
    .digest("hex")
    .slice(0, 16);
  return path.join(userData, "antigravity-logs", `${name}.log`);
}

/** Creates the folder and truncates the log. Returns false when it cannot. */
export async function emptyAntigravityLog(file: string): Promise<boolean> {
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, "");
  } catch {
    return false;
  }
  return true;
}
