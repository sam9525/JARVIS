import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ScreenEntry } from "../../shared/screen-types";
import { isSessionId } from "../../shared/session-id";

const RESULT_TEXT_LIMIT = 4000;
const PATCH_LINE_LIMIT = 200;

type Json = Record<string, unknown>;

const asRecord = (value: unknown): Json | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;

const textOf = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map((part) => {
          const rec = asRecord(part);
          if (typeof rec?.text === "string") return rec.text;
          return rec?.type === "local_image" || rec?.type === "image"
            ? "[image]"
            : "";
        })
        .filter((part) => part !== "")
        .join("\n")
    : "";

const finished = (id: string, isError = false, text = ""): ScreenEntry => ({
  kind: "result",
  toolUseId: id,
  isError,
  text: text.slice(0, RESULT_TEXT_LIMIT),
});

function commandOf(command: unknown): string {
  // [shell, ...flags, script]: the script is what the agent wrote
  if (Array.isArray(command)) return String(command[command.length - 1] ?? "");
  return typeof command === "string" ? command : "";
}

function patchOf(change: Json): string[] | undefined {
  if (change.type === "add" && typeof change.content === "string") {
    const lines = change.content.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    return lines.slice(0, PATCH_LINE_LIMIT).map((line) => `+${line}`);
  }
  if (typeof change.unified_diff !== "string") return undefined;
  const lines = change.unified_diff
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("@@"));
  return lines.length === 0 ? undefined : lines.slice(0, PATCH_LINE_LIMIT);
}

function fileChanges(item: Json, id: string): ScreenEntry[] {
  const changes = asRecord(item.changes) ?? {};
  const isError = item.status !== "completed";
  return Object.entries(changes).flatMap(([path, value], index) => {
    const change = asRecord(value) ?? {};
    const callId = `${id}#${index}`;
    const patch = patchOf(change);
    const result: ScreenEntry = {
      kind: "result",
      toolUseId: callId,
      isError,
      text: "",
      ...(patch ? { patch } : {}),
    };
    return [
      {
        kind: "tool" as const,
        id: callId,
        name: change.type === "add" ? "Write" : "Edit",
        input: { file_path: path },
      },
      result,
    ];
  });
}

// Codex writes each step twice: a model-facing `response_item` and a UI-facing
// `event_msg` item. Only the UI copy is read, so nothing shows twice and the
// injected environment and developer messages never show at all.
function parseItem(item: Json): ScreenEntry[] {
  const id = String(item.id ?? "");
  switch (item.type) {
    case "UserMessage":
      return [{ kind: "prompt", id, text: textOf(item.content) }];
    case "AgentMessage":
      return [{ kind: "text", id, markdown: textOf(item.content) }];
    case "Plan":
      return [{ kind: "text", id, markdown: String(item.text ?? "") }];
    case "Reasoning":
      return [{ kind: "thinking", id }];
    case "CommandExecution":
      return [
        {
          kind: "tool",
          id,
          name: "Bash",
          input: { command: commandOf(item.command) },
        },
        finished(
          id,
          item.status !== "completed" ||
            (typeof item.exit_code === "number" && item.exit_code !== 0),
          String(item.aggregated_output ?? ""),
        ),
      ];
    case "McpToolCall": {
      const result = asRecord(item.result);
      return [
        {
          kind: "tool",
          id,
          name: `mcp__${String(item.server ?? "")}__${String(item.tool ?? "")}`,
          input: asRecord(item.arguments) ?? {},
        },
        finished(
          id,
          item.status !== "completed" || result?.isError === true,
          textOf(result?.content),
        ),
      ];
    }
    case "FileChange":
      return fileChanges(item, id);
    case "ImageView":
      return [
        { kind: "tool", id, name: "Read", input: { file_path: item.path } },
        finished(id),
      ];
    case "ContextCompaction":
      return [{ kind: "notice", id, text: "Conversation compacted" }];
    default:
      return [];
  }
}

/** Turns one Codex rollout line into screen entries; unknown and broken lines yield none. */
export function parseCodexLine(line: string): ScreenEntry[] {
  let parsed: Json | null;
  try {
    parsed = asRecord(JSON.parse(line));
  } catch {
    return [];
  }
  if (parsed?.type !== "event_msg") return [];
  const payload = asRecord(parsed.payload);
  if (payload?.type === "item_completed") {
    const item = asRecord(payload.item);
    return item ? parseItem(item) : [];
  }
  if (payload?.type === "turn_aborted")
    return [
      {
        kind: "notice",
        id: `${String(payload.turn_id ?? "")}:aborted`,
        text: "Interrupted",
      },
    ];
  return [];
}

const byNameDesc = async (dir: string): Promise<string[]> => {
  try {
    return (await readdir(dir))
      .filter((name) => /^\d+$/.test(name))
      .sort((a, b) => Number(b) - Number(a));
  } catch {
    return [];
  }
};

async function rolloutIn(dir: string, suffix: string): Promise<string | null> {
  const names = await readdir(dir).catch(() => [] as string[]);
  const hit = names.find(
    (name) => name.startsWith("rollout-") && name.endsWith(suffix),
  );
  return hit ? join(dir, hit) : null;
}

const pad = (n: number): string => String(n).padStart(2, "0");
const dayParts = (d: Date): string[] => [
  String(d.getFullYear()),
  pad(d.getMonth() + 1),
  pad(d.getDate()),
];

/** The live rollout of a Codex session under `~/.codex/sessions/YYYY/MM/DD`.
 * Today's and yesterday's folders (local time, as Codex names them) are tried
 * first, since each hook asks until a new session's file exists; then every day
 * folder, newest first. A rollout Codex has compressed to `.zst` is not followed. */
export async function findCodexRollout(
  home: string,
  sessionId: string,
  now: Date = new Date(),
): Promise<string | null> {
  if (!isSessionId(sessionId)) return null;
  const root = join(home, ".codex", "sessions");
  const suffix = `-${sessionId}.jsonl`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  for (const day of [now, yesterday]) {
    const hit = await rolloutIn(join(root, ...dayParts(day)), suffix);
    if (hit) return hit;
  }
  for (const year of await byNameDesc(root))
    for (const month of await byNameDesc(join(root, year)))
      for (const day of await byNameDesc(join(root, year, month))) {
        const hit = await rolloutIn(join(root, year, month, day), suffix);
        if (hit) return hit;
      }
  return null;
}
