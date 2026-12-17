import { promises as fs } from "node:fs";
import path from "node:path";

// Resolves the user-level Claude Code rules path for the JARVIS pipeline rules.
export function pipelineRulesTarget(home: string): string {
  return path.join(home, ".claude", "rules", "jarvis-pipeline.md");
}

// Reads the version from the comment line that opens a rules file.
export function rulesVersion(text: string): number | null {
  const match = /^<!-- jarvis-rules-version: (\d+) -->[ \t]*\r?$/m.exec(text);
  return match ? Number(match[1]) : null;
}

// Copies the pipeline rules file into target when it is missing, has no
// version, or has a lower one.
export async function installPipelineRules(
  source: string,
  target: string,
): Promise<boolean> {
  try {
    const content = await fs.readFile(source, "utf8");
    const existing = await fs.readFile(target, "utf8").catch(() => null);
    if (existing === content) return false;
    const onDisk = existing === null ? null : rulesVersion(existing);
    if (onDisk !== null && (rulesVersion(content) ?? 0) <= onDisk) return false;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
    return true;
  } catch (err) {
    console.warn("[jarvis] pipeline rules install failed:", err);
    return false;
  }
}
