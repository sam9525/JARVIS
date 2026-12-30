import type { AskQuestion } from "../../main/ask-mapper";

const INTRO =
  "JARVIS restarted before you got my answers to your last question. Continue with these answers:";
const MAX_QUESTION_CHARS = 200;

// single-line bullets keep the typed prompt compact and free of CR/LF breaks
const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

// long questions are capped so the prompt stays scannable; answers stay uncut
// so user input is never lost
function formatQuestion(raw: string): string {
  // code points, so the cut never splits an emoji
  const clean = [...oneLine(raw)];
  return clean.length > MAX_QUESTION_CHARS
    ? `${clean.slice(0, MAX_QUESTION_CHARS).join("")}…`
    : clean.join("");
}

/** Formats answers collected for a restored tool question into one typed prompt. */
export function restoredReply(
  questions: AskQuestion[],
  answers: string[],
): string {
  const lines = questions.map((q, i) => {
    const header = oneLine(q.header);
    const prefix = header ? `[${header}] ` : "";
    const text = formatQuestion(q.question);
    const answer = oneLine(answers[i] ?? "");
    return `- ${prefix}"${text}" → ${answer}`;
  });
  return [INTRO, ...lines].join("\n");
}
