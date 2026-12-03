import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";

export type RunClaude = (stdin: string, timeoutMs: number) => Promise<string>;

const TIMEOUT_MS = 20_000;
const MAX_REPLY_CHARS = 8000;
const MAX_OUTPUT_CHARS = 4 * 1024 * 1024;
// The call needs no tools, MCP servers, settings, hooks or skills; leaving
// them out also keeps the user's whole Claude Code setup out of the prompt.
const FLAGS = [
  "-p",
  "--model",
  "haiku",
  "--output-format",
  "json",
  "--strict-mcp-config",
  "--tools",
  "",
  "--setting-sources",
  "",
  "--disable-slash-commands",
];

type Spawn = typeof spawn;

/** Ends the child and, on Windows, the claude.cmd shim's node child with it. */
function killTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid !== undefined)
    execFile(
      "taskkill",
      ["/pid", String(child.pid), "/T", "/F"],
      { windowsHide: true },
      () => undefined,
    );
  else child.kill();
}

/** Runs `claude -p` with the prompt on stdin only, so the reply text never
 * reaches a command line (`cmd.exe /c` would run anything after a `&`). `cwd`
 * holds no `.claude/settings.local.json`, so no JARVIS hook fires for the call.
 * The promise settles at the deadline from its own timer, whether or not the
 * child ever closes its pipes. */
export function haikuRunner(cwd: string, spawnChild: Spawn = spawn): RunClaude {
  return async (stdin, timeoutMs) => {
    await fs.mkdir(cwd, { recursive: true });
    const [file, args] =
      process.platform === "win32"
        ? ["cmd.exe", ["/c", "claude", ...FLAGS]]
        : ["claude", FLAGS];
    return new Promise<string>((resolve, reject) => {
      const child = spawnChild(file, args, { cwd, windowsHide: true });
      let out = "";
      let settled = false;
      const settle = (finish: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        finish();
      };
      const timer = setTimeout(() => {
        settle(() => reject(new Error("claude timed out")));
        killTree(child);
      }, timeoutMs);
      // decoded by the stream, so a character split across chunks stays whole
      child.stdout?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: Buffer | string) => {
        out += chunk;
        if (out.length > MAX_OUTPUT_CHARS) {
          settle(() => reject(new Error("claude output too large")));
          killTree(child);
        }
      });
      child.on("error", (err) => settle(() => reject(err)));
      child.on("close", (code) =>
        settle(() =>
          code === 0
            ? resolve(out)
            : reject(new Error(`claude exited ${code}`)),
        ),
      );
      child.stdin?.on("error", () => undefined);
      child.stdin?.end(stdin);
    });
  };
}

function buildPrompt(reply: string, labels: string[]): string {
  const shape = labels.length
    ? '{"question": string, "labels": string[]}'
    : '{"question": string}';
  const lines = [
    `Return only JSON of the form ${shape}, with no other text.`,
    "The question is one or two short sentences that a reader can decide on without the rest of the reply.",
  ];
  if (labels.length) {
    lines.push(
      `labels rewrites each numbered option below in order, short, with exactly ${labels.length} entries.`,
      "",
      "Option labels:",
      ...labels.map((label, i) => `${i + 1}. ${label}`),
    );
  }
  lines.push("", "Reply:", reply.slice(-MAX_REPLY_CHARS));
  return lines.join("\n");
}

const stripFence = (text: string): string =>
  text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

/** A short, self-contained question (and option labels) for a plain-text
 * question, or null on any failure: it never rejects. */
export async function summarizeQuestion(
  reply: string,
  labels: string[],
  run: RunClaude,
): Promise<{ question: string; labels: string[] } | null> {
  try {
    const out = await run(buildPrompt(reply, labels), TIMEOUT_MS);
    const { result, is_error } = JSON.parse(out) as {
      result?: unknown;
      is_error?: unknown;
    };
    if (is_error === true) return null;
    if (typeof result !== "string") return null;
    const parsed = JSON.parse(stripFence(result)) as {
      question?: unknown;
      labels?: unknown;
    };
    if (typeof parsed.question !== "string" || !parsed.question.trim())
      return null;
    const question = parsed.question.trim();
    if (labels.length === 0) return { question, labels: [] };
    if (
      !Array.isArray(parsed.labels) ||
      parsed.labels.length !== labels.length ||
      !parsed.labels.every((l) => typeof l === "string" && l.trim())
    )
      return null;
    return {
      question,
      labels: (parsed.labels as string[]).map((l) => l.trim()),
    };
  } catch {
    return null;
  }
}
