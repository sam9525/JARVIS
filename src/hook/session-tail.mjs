// Reads the capped tail of a Claude Code session transcript (.jsonl) for
// briefing summaries. Keeps the last KEEP user/assistant text messages plus
// any unanswered trailing AskUserQuestion prompt.
import { realpathSync } from "node:fs";
import { open, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TAIL_BYTES = 2 * 1024 * 1024;
export const KEEP = 8;
export const HEAD_CHARS = 250;
export const TAIL_CHARS = 350;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SKIP_USER_PREFIXES = [
  "<task-notification>",
  "<local-command-",
  "<command-name>",
  "<command-message>",
  "[Request interrupted",
  "<bash-input>",
  "<bash-stdout>",
  "<bash-stderr>",
];

const isRecord = (v) =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const collapse = (text) => text.replace(/\s+/g, " ").trim();

function cut(text) {
  if (text.length <= HEAD_CHARS + TAIL_CHARS) return text;
  return `${text.slice(0, HEAD_CHARS)} \u2026 ${text.slice(-TAIL_CHARS)}`;
}

async function readTail(filePath) {
  let handle;
  try {
    handle = await open(filePath, "r");
  } catch {
    return null;
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return null;
    if (stats.size === 0) return "";
    const start = Math.max(0, stats.size - TAIL_BYTES);
    const length = stats.size - start;
    const buf = Buffer.allocUnsafe(length);
    let filled = 0;
    while (filled < length) {
      const { bytesRead } = await handle.read(
        buf,
        filled,
        length - filled,
        start + filled,
      );
      if (bytesRead === 0) break;
      filled += bytesRead;
    }
    let text = buf.subarray(0, filled).toString("utf8");
    if (start > 0) {
      const nl = text.indexOf("\n");
      if (nl === -1) return "";
      text = text.slice(nl + 1);
    }
    return text;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

async function findTranscriptTail(home, normalizedId) {
  const projectsDir = path.join(home, ".claude", "projects");
  let entries;
  try {
    entries = await readdir(projectsDir, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(
      projectsDir,
      entry.name,
      `${normalizedId}.jsonl`,
    );
    const text = await readTail(candidate);
    if (text !== null) return text;
  }
  return null;
}

export async function sessionTail(home, id) {
  const normalized = typeof id === "string" ? id.trim().toLowerCase() : "";
  if (!UUID_RE.test(normalized)) return "invalid session id";

  const raw = await findTranscriptTail(home, normalized);
  if (raw === null) return "missing";
  if (raw === "") return "empty";

  const kept = [];
  let lastTool = null;
  // An AskUserQuestion can share a message with other tools, so it is tracked
  // apart from lastTool and cleared only by its own tool_result.
  let pendingQuestion = null;

  for (const rawLine of raw.split(/\r?\n/)) {
    if (rawLine.trim() === "") continue;
    let line;
    try {
      line = JSON.parse(rawLine);
    } catch {
      continue;
    }
    if (!isRecord(line)) continue;
    if (
      line.isMeta === true ||
      line.isSidechain === true ||
      line.isCompactSummary === true
    ) {
      continue;
    }

    const content = isRecord(line.message) ? line.message.content : undefined;

    if (line.type === "user") {
      if (typeof content === "string") {
        const clean = collapse(content);
        if (
          clean !== "" &&
          !SKIP_USER_PREFIXES.some((prefix) => clean.startsWith(prefix))
        ) {
          kept.push(`user: ${cut(clean)}`);
        }
      } else if (Array.isArray(content)) {
        const hasToolResult = content.some(
          (block) => isRecord(block) && block.type === "tool_result",
        );
        if (hasToolResult) {
          for (const block of content) {
            if (
              isRecord(block) &&
              block.type === "tool_result" &&
              typeof block.tool_use_id === "string" &&
              lastTool !== null &&
              lastTool.id !== "" &&
              block.tool_use_id === lastTool.id
            ) {
              lastTool.answered = true;
            }
            if (
              isRecord(block) &&
              block.type === "tool_result" &&
              pendingQuestion !== null &&
              block.tool_use_id === pendingQuestion.id
            ) {
              pendingQuestion = null;
            }
          }
        } else {
          const joined = content
            .filter(
              (block) =>
                isRecord(block) &&
                block.type === "text" &&
                typeof block.text === "string",
            )
            .map((block) => block.text)
            .join(" ");
          const clean = collapse(joined);
          if (
            clean !== "" &&
            !SKIP_USER_PREFIXES.some((prefix) => clean.startsWith(prefix))
          ) {
            kept.push(`user: ${cut(clean)}`);
          }
        }
      }
    } else if (line.type === "assistant" && Array.isArray(content)) {
      const texts = [];
      for (const block of content) {
        if (!isRecord(block)) continue;
        if (block.type === "text" && typeof block.text === "string") {
          const clean = collapse(block.text);
          if (clean !== "") texts.push(clean);
        } else if (block.type === "tool_use") {
          const name = typeof block.name === "string" ? block.name : "";
          const toolId = typeof block.id === "string" ? block.id : "";
          const questions =
            name === "AskUserQuestion" &&
            isRecord(block.input) &&
            Array.isArray(block.input.questions)
              ? block.input.questions
              : null;
          const firstQuestion =
            questions &&
            isRecord(questions[0]) &&
            typeof questions[0].question === "string"
              ? collapse(questions[0].question)
              : "";
          lastTool = { id: toolId, answered: false };
          if (name === "AskUserQuestion" && firstQuestion !== "") {
            pendingQuestion = { id: toolId, question: firstQuestion };
          }
        }
      }
      if (texts.length > 0) {
        kept.push(`assistant: ${cut(texts.join(" "))}`);
      }
    }
  }

  const out = kept.slice(-KEEP);
  if (pendingQuestion !== null) {
    out.push(`waiting: ${cut(pendingQuestion.question)}`);
  }

  return out.length === 0 ? "empty" : out.join("\n");
}

// realpath on both sides, so a junction, a symlink or a drive-letter case
// difference does not make the entry check fail silently.
function isEntryScript() {
  try {
    return (
      realpathSync(process.argv[1] ?? "") ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isEntryScript()) {
  for (const id of process.argv.slice(2)) {
    console.log(`== ${id}`);
    console.log(await sessionTail(os.homedir(), id));
  }
}
