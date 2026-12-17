import type { ScreenEntry } from "../../shared/screen-types";

const RESULT_TEXT_LIMIT = 4000;

type Json = Record<string, unknown>;

const asRecord = (value: unknown): Json | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

// agy wraps the typed text in tags and appends metadata the user never wrote
function requestOf(content: string): string {
  const match = /<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/.exec(content);
  return match ? match[1] : content;
}

// A result opens with "Created At:" / "Completed At:" lines about the step itself
function resultBody(content: string): string {
  const lines = content.split("\n");
  let start = 0;
  while (start < lines.length && /^(Created|Completed) At: /.test(lines[start]))
    start++;
  return lines.slice(start).join("\n");
}

function toolOf(call: Json): { name: string; input: Json } {
  const name = text(call.name);
  const args = asRecord(call.args) ?? {};
  switch (name) {
    case "read_file":
      return { name: "Read", input: { file_path: args.Path } };
    case "edit_file":
      return { name: "Edit", input: { file_path: args.Path } };
    case "write_file":
      return { name: "Write", input: { file_path: args.Path } };
    case "run_command":
      return { name: "Bash", input: { command: args.CommandLine } };
    case "call_mcp_tool":
      return {
        name: `mcp__${text(args.ServerName)}__${text(args.ToolName)}`,
        input: asRecord(args.Arguments) ?? {},
      };
    default:
      return { name, input: args };
  }
}

// The calls carry no id. agy runs a planner step's calls in order, and each
// result is its own GENERIC line on the next step, so call i of step N is
// answered at step N + 1 + i and both sides key on that step.
function plannerEntries(step: number, entry: Json): ScreenEntry[] {
  const out: ScreenEntry[] = [];
  if (text(entry.thinking) !== "")
    out.push({ kind: "thinking", id: `${step}:thinking` });
  if (text(entry.content) !== "")
    out.push({
      kind: "text",
      id: `${step}:text`,
      markdown: text(entry.content),
    });
  const calls = Array.isArray(entry.tool_calls) ? entry.tool_calls : [];
  calls.forEach((value, i) => {
    const call = asRecord(value);
    if (!call) return;
    out.push({ kind: "tool", id: `${step + 1 + i}:tool`, ...toolOf(call) });
  });
  return out;
}

function resultEntry(step: number, entry: Json): ScreenEntry {
  const body = resultBody(text(entry.content));
  const exit = /^Command exited with code (-?\d+)\./m.exec(body);
  const failed = entry.status === "ERROR" || text(entry.error) !== "";
  return {
    kind: "result",
    toolUseId: `${step}:tool`,
    isError: failed || (exit !== null && exit[1] !== "0"),
    text: (failed && text(entry.error) !== "" ? text(entry.error) : body).slice(
      0,
      RESULT_TEXT_LIMIT,
    ),
  };
}

/** Turns one line of an Antigravity `transcript_full.jsonl` into screen
 * entries; unknown and broken lines yield none. */
export function parseAntigravityLine(line: string): ScreenEntry[] {
  let entry: Json | null;
  try {
    entry = asRecord(JSON.parse(line));
  } catch {
    return [];
  }
  if (!entry || typeof entry.step_index !== "number") return [];
  const step = entry.step_index;
  switch (entry.type) {
    case "USER_INPUT":
      return [
        {
          kind: "prompt",
          id: `${step}:prompt`,
          text: requestOf(text(entry.content)),
        },
      ];
    case "PLANNER_RESPONSE":
      return plannerEntries(step, entry);
    case "GENERIC":
      return [resultEntry(step, entry)];
    default:
      return [];
  }
}
