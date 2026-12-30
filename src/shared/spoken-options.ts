import { isReviewHeader } from "./review-header";
import { sentencesOf } from "./text-question";

const MARKUP = /`|\*\*|__/g;
const SENTENCE_END = /[.!?]$/;

function firstSentence(description: string): string {
  const collapsed = description.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const first = sentencesOf(collapsed)[0] ?? "";
  return first.replace(MARKUP, "").trim();
}

export function spokenOptions(q: {
  header: string;
  options: { label: string; description: string }[];
}): string {
  const titlesOnly = isReviewHeader(q.header);
  const items = q.options
    .map((option) => ({
      label: option.label.trim(),
      description: titlesOnly ? "" : firstSentence(option.description),
    }))
    .filter((option) => option.label !== "");
  if (items.length === 0) return "";
  if (items.every((option) => option.description === "")) {
    return `${items.map((option) => option.label).join(", ")}.`;
  }
  return items
    .map((option) => {
      const entry = option.description
        ? `${option.label}: ${option.description}`
        : option.label;
      return SENTENCE_END.test(entry) ? entry : `${entry}.`;
    })
    .join(" ");
}
