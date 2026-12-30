import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
import { ASKS, sentencesOf } from "../shared/text-question";
import type { AskOption, AskPrompt } from "./ask-mapper";

export type RunClaude = (stdin: string, timeoutMs: number) => Promise<string>;

type ParsedQuestion = { question: string; options: AskOption[] };
export type Summary = {
  result: ParsedQuestion | null;
  summary: string | null;
  raw: string;
};

export const SUMMARY_RULES: string[] = [
  "- Write 1 to 3 sentences, about 50 words at most.",
  "- Say what the session was doing and why it asks.",
  "- Use only facts from the given text.",
  "- Plain text; inline code is allowed, no headings or lists.",
];

export const TIMEOUT_MS = 20_000;
export const MAX_REPLY_CHARS = 20_000;
const MAX_OPTIONS = 8;
const MAX_REPLY_WORD_CHARS = 40;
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

function buildPrompt(reply: string, parsed: ParsedQuestion): string {
  const lines = [
    "Rewrite the question this reply ends on so the reader can answer it without reading the reply.",
    "Rules:",
    "- Ask one question.",
    "- Name every option the reader can pick and what each does.",
    "- Ask only the question; the context goes in summary.",
    '- Never write "A or B" without saying what A and B are.',
    "- Use at most about 60 words.",
    "",
    "Summary rules:",
    ...SUMMARY_RULES,
    "",
    'Return only JSON of the form {"question": string, "summary": string, "options": [{"label": string, "reply": string}]}, with no other text.',
    "reply is the exact word or letter the reply tells the reader to type, copied from the reply.",
    "For a yes/no question, return exactly two options, with the replies yes and no.",
    "",
    "Question the parser picked:",
    parsed.question,
  ];
  if (parsed.options.length) {
    lines.push(
      "",
      "Option labels:",
      ...parsed.options.map((o, i) => `${i + 1}. ${o.label}`),
      "Ask about these options, and return exactly one entry for each, in this order.",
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

/** The reply's last blank-line-separated block, with fenced code and a
 * trailing marker line (e.g. QUESTION_END) removed. */
function lastParagraph(reply: string): string {
  const text = reply
    .replace(/\r\n/g, "\n")
    .replace(/```[\s\S]*?```/g, "")
    .trimEnd()
    .replace(/(?:^|\n)[A-Z][A-Z0-9_]{2,}$/, "")
    .trim();
  return text.split(/\n\s*\n/).pop() ?? "";
}

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Extracts the `claude -p --output-format json` envelope's `result` string
 * (with any code fence stripped) and `is_error` flag. Throws on bad JSON. */
export function cliResult(out: string): {
  text: string | null;
  isError: boolean;
} {
  const env = JSON.parse(out) as {
    result?: unknown;
    is_error?: unknown;
  } | null;
  const isObj = env !== null && typeof env === "object";
  return {
    text:
      isObj && typeof env.result === "string" ? stripFence(env.result) : null,
    isError: isObj && env.is_error === true,
  };
}

const nonEmpty = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "";

/** Returns a trimmed non-empty summary string, or null. */
export function readSummary(v: unknown): string | null {
  return nonEmpty(v) ? v.trim() : null;
}

/** Applies a Haiku summary and rewrite to a parsed text question, keeping the
 * parser's replies when options were already parsed. */
export function textQuestionPrompt(p: AskPrompt, s: Summary): AskPrompt {
  const summary = s.summary !== null ? { summary: s.summary } : {};
  const { result } = s;
  if (!result || p.questions.length === 0)
    return s.summary !== null ? { ...p, ...summary } : p;
  const [asked, ...rest] = p.questions;
  const options =
    asked.options.length > 0 && result.options.length === asked.options.length
      ? asked.options.map((o, i) => ({ ...o, label: result.options[i].label }))
      : result.options;
  return {
    ...p,
    ...summary,
    questions: [{ ...asked, question: result.question, options }, ...rest],
  };
}

const YES_NO_OPENER =
  "(?:want|shall|should|do|does|did|is|are|was|were|may|can|could|would|will|have|has)\\b";
const QUESTION_WORD = "(?:what|which|how|who|why|where|when)\\b";
// "Can you paste …" asks the user to supply something, so "yes" answers nothing.
const OPENS_YES_NO = new RegExp(
  `^(?!(?:can|could|will|would) you\\b(?! like\\b))${YES_NO_OPENER}`,
  "i",
);
const TELLS_IF = /^tell me (?:if|whether)\b/i;
const OPEN_OR_CHOICE = new RegExp(
  `(?:^|[,:;]\\s+|\\s[-–—]\\s+|\\b(?:and|or|in|for|tell me|say|know|explain|describe|confirm|check|remember|decide|clarify|specify)\\s+)${QUESTION_WORD}` +
    `|,\\s*or\\b|\\bor\\s+${YES_NO_OPENER}|,\\s*and\\s+${YES_NO_OPENER}`,
  "i",
);
const ASKS_FOR_DETAIL = new RegExp(`\\btell me ${QUESTION_WORD}`, "i");
const LEADING_LABEL = /^\*\*[^*]+\*\*\s*[-–—:]\s*/;

/** Whether the question reads as yes/no: at most one ask, opening as yes/no (or
 * a "tell me if"), with no question word opening a part of it, no "tell me
 * which" request and no ", or", ", and should" or "or should" joining a second
 * one. A plain "or" passes. */
function isYesNoQuestion(question: string): boolean {
  const sentences = question.split("\n").flatMap(sentencesOf);
  const asks = sentences.filter((s) => ASKS.test(s));
  if (asks.length > 1 || sentences.some((s) => ASKS_FOR_DETAIL.test(s)))
    return false;
  const opens = asks.length === 1 ? OPENS_YES_NO : TELLS_IF;
  return (asks.length === 1 ? asks : sentences).some((sentence) => {
    const text = sentence
      .replace(/`[^`\n]*`/g, "code")
      .replace(LEADING_LABEL, "")
      .replace(/\*\*/g, "")
      .trim();
    const lastPart = text.split(/[:;]\s+/).pop() ?? "";
    return (
      !OPEN_OR_CHOICE.test(text) && (opens.test(text) || opens.test(lastPart))
    );
  });
}

/** Haiku's options for a reply the parser found none in, or [] when any one
 * fails the check. On a yes/no question, "yes" and "no" need not appear in the
 * reply. */
function checkedOptions(
  raw: unknown,
  reply: string,
  question: string,
): AskOption[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_OPTIONS)
    return [];
  const paragraph = lastParagraph(reply);
  const yesNo = isYesNoQuestion(question);
  const out: AskOption[] = [];
  for (const item of raw as { label?: unknown; reply?: unknown }[]) {
    const typed =
      typeof item?.reply === "string"
        ? item.reply
            .trim()
            .replace(/^"([^"]*)"$/, "$1")
            .trim()
        : "";
    if (
      !nonEmpty(item?.label) ||
      !typed ||
      typed.length > MAX_REPLY_WORD_CHARS ||
      (!(yesNo && /^(?:yes|no)$/i.test(typed)) &&
        // a one-letter guess is case-sensitive so "A" does not match the article "a"
        !new RegExp(
          `(?<!\\w)${escapeRegExp(typed)}(?!\\w)`,
          typed.length === 1 ? "" : "i",
        ).test(paragraph))
    )
      return [];
    out.push({ label: item.label.trim(), description: "", reply: typed });
  }
  return out;
}

/** A short, self-contained question, its final options, and a summary of the
 * output that led to it, with the raw text for the log. `result` is null on
 * any failure; it never rejects. */
export async function summarizeQuestion(
  reply: string,
  parsed: ParsedQuestion,
  run: RunClaude,
): Promise<Summary> {
  let raw = "";
  try {
    const out = await run(buildPrompt(reply, parsed), TIMEOUT_MS);
    raw = out;
    const { text, isError } = cliResult(out);
    if (text === null) return { result: null, summary: null, raw };
    raw = text;
    if (isError) return { result: null, summary: null, raw };
    const body = JSON.parse(text) as {
      question?: unknown;
      summary?: unknown;
      options?: unknown;
    };
    const summary = readSummary(body.summary);
    if (!nonEmpty(body.question)) return { result: null, summary, raw };
    const question = body.question.trim();
    if (parsed.options.length === 0)
      return {
        result: {
          question,
          options: checkedOptions(body.options, reply, parsed.question),
        },
        summary,
        raw,
      };
    const rewritten = body.options;
    if (
      !Array.isArray(rewritten) ||
      rewritten.length !== parsed.options.length ||
      !rewritten.every((o) => nonEmpty((o as { label?: unknown })?.label))
    )
      return { result: null, summary, raw };
    return {
      result: {
        question,
        options: parsed.options.map((o, i) => ({
          ...o,
          label: (rewritten[i] as { label: string }).label.trim(),
        })),
      },
      summary,
      raw,
    };
  } catch (err) {
    return {
      result: null,
      summary: null,
      raw: raw || (err instanceof Error ? err.message : String(err)),
    };
  }
}
