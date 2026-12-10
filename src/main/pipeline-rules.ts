import { promises as fs } from "node:fs";
import path from "node:path";

// Resolves the user-level Claude Code rules path for the JARVIS pipeline rules.
export function pipelineRulesTarget(home: string): string {
  return path.join(home, ".claude", "rules", "jarvis-pipeline.md");
}

// Copies the pipeline rules file into target when it is missing or out of date.
export async function installPipelineRules(
  source: string,
  target: string,
): Promise<boolean> {
  try {
    const content = await fs.readFile(source, "utf8");
    const existing = await fs.readFile(target, "utf8").catch(() => null);
    if (existing === content) return false;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
    return true;
  } catch (err) {
    console.warn("[jarvis] pipeline rules install failed:", err);
    return false;
  }
}
