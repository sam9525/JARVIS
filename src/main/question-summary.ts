import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";

export type RunClaude = (stdin: string, timeoutMs: number) => Promise<string>;

const TIMEOUT_MS = 20_000;
const MAX_REPLY_CHARS = 8000;
const FLAGS = ["-p", "--model", "haiku", "--output-format", "json"];

/** Runs `claude -p` with the prompt on stdin only, so the reply text never
 * reaches a command line (`cmd.exe /c` would run anything after a `&`). `cwd`
 * holds no `.claude/settings.local.json`, so no JARVIS hook fires for the call. */
export function haikuRunner(cwd: string): RunClaude {
  return async (stdin, timeoutMs) => {
    await fs.mkdir(cwd, { recursive: true });
    const [file, args] =
      process.platform === "win32"
        ? ["cmd.exe", ["/c", "claude", ...FLAGS]]
        : ["claude", FLAGS];
    return new Promise<string>((resolve, reject) => {
      const child = execFile(
        file,
        args,
        {
          cwd,
          timeout: timeoutMs,
          windowsHide: true,
          maxBuffer: 4 * 1024 * 1024,
        },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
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
    const { result } = JSON.parse(out) as { result?: unknown };
    if (typeof result !== "string") return null;
    const parsed = JSON.parse(stripFence(result)) as {
      question?: unknown;
      labels?: unknown;
    };
    if (typeof parsed.question !== "string" || !parsed.question.trim())
      return null;
    if (labels.length === 0)
      return { question: parsed.question.trim(), labels: [] };
    if (
      !Array.isArray(parsed.labels) ||
      parsed.labels.length !== labels.length ||
      !parsed.labels.every((l) => typeof l === "string")
    )
      return null;
    return { question: parsed.question.trim(), labels: parsed.labels };
  } catch {
    return null;
  }
}
