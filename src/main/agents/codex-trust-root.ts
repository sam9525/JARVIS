import { promises as fs } from "node:fs";
import path from "node:path";
import type { TrustWrite } from "./antigravity-trust-root";
import { codexConfigPath, comparable, readCodexProjects } from "./codex-trust";

// Answers can overlap, and each one rewrites the whole file.
let queue: Promise<unknown> = Promise.resolve();

/** Appends a trusted table for a repo root to Codex's config. Existing text is
 * kept byte for byte, and an untrusted table for the root is not overridden. */
export function trustCodexRoot(
  home: string,
  root: string,
): Promise<TrustWrite> {
  const run = queue.then(() => addRoot(home, root));
  queue = run.catch(() => undefined);
  return run;
}

async function addRoot(home: string, root: string): Promise<TrustWrite> {
  const file = codexConfigPath(home);
  if (root.includes("'") || /[\r\n]/.test(root))
    return { ok: false, error: `${root} cannot be written as a TOML key` };
  let text = "";
  try {
    text = await fs.readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT")
      return { ok: false, error: `${file} could not be read` };
  }
  const existing = (await readCodexProjects(file)).find(
    (p) => comparable(p.key) === comparable(root),
  );
  if (existing?.level === "trusted") return { ok: true, already: true };
  if (existing)
    return {
      ok: false,
      error: `${root} is marked untrusted in ${file}; change it there`,
    };
  const lead = text === "" ? "" : text.endsWith("\n") ? "\n" : "\n\n";
  // Codex keys its own Windows entries by the lower-cased path
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const next = `${text}${lead}[projects.'${key}']\ntrust_level = "trusted"\n`;
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(temp, next, "utf8");
    await fs.rename(temp, file);
  } catch (err) {
    await fs.rm(temp, { force: true });
    return { ok: false, error: `${file}: ${(err as Error).message}` };
  }
  return { ok: true, already: false };
}
