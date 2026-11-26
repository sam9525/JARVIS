export type FenceSegment =
  | { kind: "prose"; text: string }
  | { kind: "code"; lang: string; text: string };

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/;

/** Splits markdown at fenced code blocks; an unclosed fence runs to the end. */
export function splitFences(markdown: string): FenceSegment[] {
  const segments: FenceSegment[] = [];
  let prose: string[] = [];
  let code: string[] | null = null;
  let fence = "";
  let lang = "";

  const flushProse = () => {
    if (prose.length > 0) {
      segments.push({ kind: "prose", text: prose.join("\n") });
      prose = [];
    }
  };

  for (const line of markdown.split("\n")) {
    if (code === null) {
      const open = OPEN.exec(line);
      if (open) {
        flushProse();
        fence = open[1];
        lang = open[2].toLowerCase();
        code = [];
      } else {
        prose.push(line);
      }
      continue;
    }
    const trimmed = line.trim();
    if (
      trimmed.length >= fence.length &&
      trimmed === fence[0].repeat(trimmed.length)
    ) {
      if (code.length > 0)
        segments.push({ kind: "code", lang, text: code.join("\n") });
      code = null;
    } else {
      code.push(line);
    }
  }
  if (code !== null && code.length > 0)
    segments.push({ kind: "code", lang, text: code.join("\n") });
  flushProse();
  return segments;
}
