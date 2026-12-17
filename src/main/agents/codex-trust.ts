import { promises as fs } from "node:fs";
import path from "node:path";

export type CodexProject = { key: string; level: string | null };

export const codexConfigPath = (home: string) =>
  path.join(home, ".codex", "config.toml");

export const comparable = (p: string) =>
  p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();

/** Every `[projects.'<path>']` table in the file with its `trust_level`; a
 * missing file has none. */
export async function readCodexProjects(file: string): Promise<CodexProject[]> {
  let text: string;
  try {
    text = await fs.readFile(file, "utf8");
  } catch {
    return [];
  }
  const lines = text.split(/\r?\n/);
  const projects: CodexProject[] = [];
  for (let i = 0; i < lines.length; i++) {
    const header = /^\[projects\.(['"])(.+?)\1\]\s*$/.exec(lines[i]);
    if (!header) continue;
    const key =
      header[1] === '"' ? header[2].replace(/\\\\/g, "\\") : header[2];
    let level: string | null = null;
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j].trim();
      if (line === "") continue;
      if (line.startsWith("[")) break;
      const found = /^trust_level\s*=\s*"([^"]*)"/.exec(line);
      if (found) {
        level = found[1];
        break;
      }
      if (line.startsWith("#")) continue;
    }
    projects.push({ key, level });
  }
  return projects;
}
