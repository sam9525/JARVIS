import { SUMMARY_MAX, spokenSummary } from "./speak";

/** Builds the spoken line for a question from its whole text, keeping the
 * closing paragraph and option labels intact within `SUMMARY_MAX`. */
export function askLine(
  wsName: string,
  question: string,
  optionLabels: string[],
  saidThisTurn: boolean,
): string {
  const paragraphs = question
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const last = paragraphs.pop() ?? question;
  const tail = `${last}. Options: ${optionLabels.join(", ")}.`;
  const head = `${wsName} asks: `;
  if (saidThisTurn || paragraphs.length === 0) {
    return (head + tail).slice(0, SUMMARY_MAX);
  }
  const room = SUMMARY_MAX - head.length - tail.length - 1;
  const summary = room > 0 ? spokenSummary(paragraphs.join("\n\n"), room) : "";
  return (summary ? `${head}${summary} ${tail}` : head + tail).slice(
    0,
    SUMMARY_MAX,
  );
}
