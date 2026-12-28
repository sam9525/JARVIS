export type TaskLabel = "Today" | "Change" | "Decided" | "Open choice";

export interface PointGroup {
  label: TaskLabel | null;
  points: string[];
}

const LABEL = /^(Today|Change|Decided|Open choice)(:\s*(?=\S)|,?\s+(?=\S))/;
const CHANGE = /^Change:\s*\S/;
const ABBREVIATION = /\b(e\.g|i\.e|vs)\.$/i;
const SENTENCE_NEXT = /^\s+[A-Z"`]/;

// Cuts only outside (), "" and `code`, so an unclosed one means fewer cuts.
function cut(text: string, endsAt: (index: number) => boolean): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let code = false;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "`") code = !code;
    else if (code) continue;
    else if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    if (depth || quoted || code || !endsAt(i)) continue;
    parts.push(text.slice(from, i + 1));
    from = i + 1;
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function splitSentences(text: string): string[] {
  return cut(text, (i) => {
    const c = text[i];
    return (
      (c === "." || c === "!" || c === "?") &&
      SENTENCE_NEXT.test(text.slice(i + 1)) &&
      !ABBREVIATION.test(text.slice(0, i + 1))
    );
  });
}

function splitClauses(sentence: string): string[] {
  const parts = cut(
    sentence,
    (i) => sentence[i] === ";" && sentence[i + 1] === " ",
  );
  return parts.map((part, index) =>
    index < parts.length - 1 ? part.replace(/;$/, "") : part,
  );
}

function extractLabel(
  sentence: string,
  index: number,
  lastChange: number,
): { label: TaskLabel; body: string } | null {
  const match = LABEL.exec(sentence);
  if (!match) return null;
  const label = match[1] as TaskLabel;
  const separator = match[2];
  if (label === "Today" ? index >= lastChange : !separator?.startsWith(":")) {
    return null;
  }
  return { label, body: sentence.slice(match[0].length) };
}

export function taskPoints(text: string): PointGroup[] {
  const sentences = splitSentences(text);
  let lastChange = -1;
  for (let i = sentences.length - 1; i >= 0; i--) {
    const sentence = sentences[i];
    if (sentence !== undefined && CHANGE.test(sentence)) {
      lastChange = i;
      break;
    }
  }

  const groups: PointGroup[] = [];
  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    if (sentence === undefined) continue;
    const matched = extractLabel(sentence, i, lastChange);
    const last = groups.at(-1);
    const label: TaskLabel | null = matched
      ? matched.label
      : last && last.label !== "Open choice"
        ? last.label
        : null;
    const body = matched ? matched.body : sentence;
    const points = label === "Open choice" ? [body] : splitClauses(body);

    if (last && last.label === label) {
      last.points.push(...points);
    } else {
      groups.push({ label, points });
    }
  }

  return groups;
}
