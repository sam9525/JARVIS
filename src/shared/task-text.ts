// a pasted newline would split one task into two lines
export const cleanText = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

export function normalizeTaskText(text: string): string {
  return cleanText(text).toLowerCase();
}
