import type { AskPrompt, AskQuestion } from "./ask-mapper";
import {
  cliResult,
  readSummary,
  SUMMARY_RULES,
  type RunClaude,
} from "./question-summary";
import type { ScreenEntry } from "../shared/screen-types";

const TIMEOUT_MS = 20_000;
const MAX_REPLY_CHARS = 20_000;

/** Assistant markdown after the last user prompt, joined with blank lines,
 * trimmed, and truncated to the last 20000 characters. */
export function recentAssistantText(entries: ScreenEntry[]): string {
  let start = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].kind === "prompt") {
      start = i + 1;
      break;
    }
  }
  const parts: string[] = [];
  for (let i = start; i < entries.length; i++) {
    const entry = entries[i];
    if (entry.kind === "text") parts.push(entry.markdown);
  }
  return parts.join("\n\n").trim().slice(-MAX_REPLY_CHARS);
}

function buildPrompt(questions: AskQuestion[], recent: string): string {
  const lines = [
    "Summarize the session output that led to these questions, for a reader who hasn't read it.",
    "",
    "Summary rules:",
    ...SUMMARY_RULES,
    "",
    'Return only JSON of the form {"summary": string}, with no other text.',
  ];
  questions.forEach((q, i) => {
    lines.push("", `Question ${i + 1}: ${q.question}`);
    for (const o of q.options) lines.push(`- ${o.label}`);
  });
  lines.push("", "Session output:", recent);
  return lines.join("\n");
}

/** Attaches Haiku's summary of the current turn's output to an AskUserQuestion
 * prompt, or returns `p` unchanged on empty output, failure, or missing
 * summary. Never rejects. */
export async function askPromptWithSummary(
  p: AskPrompt,
  entries: ScreenEntry[],
  run: RunClaude,
): Promise<AskPrompt> {
  const recent = recentAssistantText(entries);
  if (!recent) return p;
  try {
    const out = await run(buildPrompt(p.questions, recent), TIMEOUT_MS);
    const { text, isError } = cliResult(out);
    if (text === null || isError) return p;
    const body = JSON.parse(text) as { summary?: unknown } | null;
    const summary =
      body !== null && typeof body === "object"
        ? readSummary(body.summary)
        : null;
    return summary !== null ? { ...p, summary } : p;
  } catch {
    return p;
  }
}
