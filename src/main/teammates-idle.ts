import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { turnEnded } from "./subagent-turn";
import { SUBAGENT_TAIL_BYTES } from "./subagent-watch";

const META = /^agent-(.+)\.meta\.json$/;

function readTailSync(file: string): string {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - SUBAGENT_TAIL_BYTES);
    const length = size - start;
    if (length === 0) return "";
    const buffer = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buffer, 0, length, start);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    fs.closeSync(fd);
  }
}

// A Stop payload lists an idle teammate as running, so only the teammate's own
// transcript tells whether it works. The path comes from the open /event endpoint and must
// stay under Claude's projects folder.
export function teammatesIdle(
  transcriptPath: string,
  descriptions: string[],
  home: string = os.homedir(),
): boolean {
  try {
    const resolved = path.resolve(transcriptPath);
    const rel = path.relative(path.join(home, ".claude", "projects"), resolved);
    if (
      !rel ||
      rel.startsWith("..") ||
      path.isAbsolute(rel) ||
      !rel.endsWith(".jsonl")
    ) {
      return false;
    }

    const dir = path.join(resolved.slice(0, -".jsonl".length), "subagents");
    const names = fs.readdirSync(dir);
    const byDescription = new Map<string, string[]>();
    for (const name of names) {
      const id = META.exec(name)?.[1];
      if (!id) continue;
      const meta = JSON.parse(
        fs.readFileSync(path.join(dir, name), "utf8"),
      ) as Record<string, unknown> | null;
      if (
        typeof meta !== "object" ||
        meta === null ||
        meta.taskKind !== "in_process_teammate" ||
        meta.finished === true ||
        typeof meta.description !== "string"
      ) {
        continue;
      }
      const list = byDescription.get(meta.description);
      if (list) list.push(id);
      else byDescription.set(meta.description, [id]);
    }

    const counts = new Map<string, number>();
    for (const d of descriptions) {
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }

    for (const [desc, n] of counts) {
      const ids = byDescription.get(desc);
      if (!ids || ids.length < n) return false;
      const transcripts = ids.map((id) => {
        const file = path.join(dir, `agent-${id}.jsonl`);
        return { file, mtimeMs: fs.statSync(file).mtimeMs };
      });
      transcripts.sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (const { file } of transcripts.slice(0, n)) {
        const tail = readTailSync(file);
        if (!tail.endsWith("\n") || !turnEnded(tail)) return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}
