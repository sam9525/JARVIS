// a pasted newline would split one task into two lines
export const cleanText = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

export function normalizeTaskText(text: string): string {
  return cleanText(text).toLowerCase();
}

export const TITLE_IN_TEXT =
  "text cannot start with a **title**; give the title apart";

const TITLED = /^\*\*([^*]+)\*\* +(.+)$/s;

export function splitTitle(text: string): {
  title: string | null;
  text: string;
} {
  const m = TITLED.exec(text);
  const title = m?.[1].trim();
  return m && title ? { title, text: m[2] } : { title: null, text };
}
