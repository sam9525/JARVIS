import { promises as fs } from "node:fs";
import path from "node:path";

export type TrustWrite =
  { ok: true; already: boolean } | { ok: false; error: string };

const comparable = (p: string) =>
  p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();

// Answers can overlap, and each one rewrites the whole file.
let queue: Promise<unknown> = Promise.resolve();

/** Adds a repo root to agy's trusted folders. A file that cannot be parsed or
 * replaced is left as it was, and the error says so. */
export function trustAntigravityRoot(
  home: string,
  root: string,
): Promise<TrustWrite> {
  const run = queue.then(() => addRoot(home, root));
  queue = run;
  return run;
}

async function addRoot(home: string, root: string): Promise<TrustWrite> {
  const file = path.join(home, ".gemini", "antigravity-cli", "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    const text = await fs.readFile(file, "utf8");
    try {
      const parsed: unknown = JSON.parse(text);
      if (
        parsed === null ||
        typeof parsed !== "object" ||
        Array.isArray(parsed)
      )
        throw new Error("not an object");
      settings = parsed as Record<string, unknown>;
    } catch {
      return { ok: false, error: `${file} is not valid JSON` };
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT")
      return { ok: false, error: `${file} could not be read` };
  }
  const list = Array.isArray(settings.trustedWorkspaces)
    ? settings.trustedWorkspaces
    : [];
  if (
    list.some(
      (e) => typeof e === "string" && comparable(e) === comparable(root),
    )
  )
    return { ok: true, already: true };
  settings.trustedWorkspaces = [...list, root];
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(temp, JSON.stringify(settings, null, 2), "utf8");
    await fs.rename(temp, file);
  } catch (err) {
    await fs.rm(temp, { force: true });
    return { ok: false, error: `${file}: ${(err as Error).message}` };
  }
  return { ok: true, already: false };
}
