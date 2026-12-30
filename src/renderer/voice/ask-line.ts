import type { AskQuestion } from "../../main/ask-mapper";
import { spokenOptions } from "../../shared/spoken-options";
import { SUMMARY_MAX, spokenSummary } from "./speak";

/** Builds the spoken line for a question from its whole text and options,
 * keeping the closing paragraph and options intact within `SUMMARY_MAX`
 * and falling back to labels only when descriptions do not fit. */
export function askLine(
  wsName: string,
  q: Pick<AskQuestion, "question" | "header" | "options">,
  saidThisTurn: boolean,
): string {
  const paragraphs = q.question
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const last = paragraphs.pop() ?? q.question;
  const tailFor = (options: string) =>
    options ? `${last}. Options: ${options}` : last;
  const head = `${wsName} asks: `;
  let tail = tailFor(spokenOptions(q));
  if (head.length + tail.length > SUMMARY_MAX) {
    tail = tailFor(
      spokenOptions({
        header: q.header,
        options: q.options.map((o) => ({ label: o.label, description: "" })),
      }),
    );
  }
  if (saidThisTurn || paragraphs.length === 0) {
    return (head + tail).slice(0, SUMMARY_MAX);
  }
  const room = SUMMARY_MAX - head.length - tail.length - 1;
  const candidate =
    room > 0 ? spokenSummary(paragraphs.join("\n\n"), room) : "";
  // spokenSummary returns exactly room chars when it cuts a sentence mid-way
  const summary = candidate.length < room ? candidate : "";
  return (summary ? `${head}${summary} ${tail}` : head + tail).slice(
    0,
    SUMMARY_MAX,
  );
}
