import { Marked } from "marked";

// raw HTML in a question is shown as text, never parsed into the panel
const inlineMarked = new Marked({
  async: false,
  renderer: {
    html: ({ text }) =>
      text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;"),
  },
});

// inline markdown only (bold, code, links); a newline becomes a line break
export function inlineHtml(text: string): string {
  return text
    .split("\n")
    .map((line) => inlineMarked.parseInline(line) as string)
    .join("<br>");
}
