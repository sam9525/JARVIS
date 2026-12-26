export interface TextOption {
  label: string;
  description: string;
  reply: string;
}

export interface TextQuestion {
  question: string;
  options: TextOption[];
  aside?: boolean;
}

const MAX_OPTIONS = 8;
// Optional bold, a bullet / number / letter marker, optional bold, then a space.
const ITEM = /^(?:\*\*)?([-*+]|\d+[.)]|[A-Za-z][.)])(?:\*\*)?\s+(\S.*)$/;
const INDENTED = /^\s+\S/;

function toOption(lines: string[]): TextOption {
  const [first, ...rest] = lines;
  const match = ITEM.exec(first) as RegExpExecArray;
  const label = match[2].replace(/\*\*/g, "").trim();
  return {
    label,
    description: rest.map((l) => l.trim()).join(" "),
    reply: /^[-*+]$/.test(match[1]) ? label : `${match[1]} ${label}`,
  };
}

// The list that makes up the tail of a paragraph: the first item line from which
// every remaining line is an item or an indented continuation. Returns where it
// starts and its items, or null when the paragraph does not end on a 2+ item list.
function trailingList(
  lines: string[],
): { start: number; items: TextOption[] } | null {
  for (let start = 0; start < lines.length; start++) {
    if (!ITEM.test(lines[start])) continue;
    const tail = lines.slice(start);
    if (!tail.every((l) => ITEM.test(l) || INDENTED.test(l))) continue;
    const groups: string[][] = [];
    for (const line of tail) {
      if (ITEM.test(line)) groups.push([line]);
      else groups[groups.length - 1].push(line);
    }
    if (groups.length < 2) return null;
    return { start, items: groups.map(toOption) };
  }
  return null;
}

// A removed code block leaves this paragraph behind, so text that ends on a
// block never reads as ending on the question above it.
const CODE_MARKER = "[code]";
const HEADING = /^#{1,6}\s/;
const BOLD_ONLY = /^\*\*[^*]+\*\*[:\s]*$/;

// Fenced blocks and quoted lines are content, not the assistant's own question.
function withoutCodeAndQuotes(text: string): string {
  const kept: string[] = [];
  let fence: string | null = null;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const marker = /^\s*(```|~~~)/.exec(line)?.[1] ?? null;
    if (fence) {
      if (marker === fence) fence = null;
    } else if (marker) {
      fence = marker;
      kept.push("", CODE_MARKER, "");
    } else if (!/^\s*>/.test(line)) {
      kept.push(line);
    }
  }
  return kept.join("\n");
}

const endsWith = (text: string, tail: RegExp): boolean =>
  text.replace(tail, "").endsWith("?");

const isListLine = (l: string): boolean => ITEM.test(l) || INDENTED.test(l);

// Blank lines between items split one list into paragraphs; this glues an
// all-item paragraph onto the item paragraph, or the list tail, before it.
function joinLooseLists(paragraphs: string[][]): string[][] {
  const joined: string[][] = [];
  for (const lines of paragraphs) {
    const prev = joined[joined.length - 1];
    if (
      prev &&
      lines.every(isListLine) &&
      (prev.every(isListLine) || trailingList(prev))
    ) {
      prev.push(...lines);
    } else {
      joined.push([...lines]);
    }
  }
  return joined;
}

// A tail that opens with a follow-up phrase belongs to the question, however long.
// "My suggestion" offers an alternative to the question. The "Or", example and
// condition openers also follow explanatory "?" sentences, so they count only when
// the question speaks to the reader.
// ponytail: fixed follow-up phrases from real replies; add one when a real miss shows a new opener.
const OFFER_TAIL = /^my suggestion/i;
const OR_TAIL = /^or\b/i;
const ELABORATION_TAIL = /^(for example|for instance|if so|if not)/i;
const ADDRESSES_READER = /\b(you|your|I|we|me)\b/;

// "?" ends the text, or one short sentence on the same line follows the last
// "?". A sentence-ending "?" touches a word and is followed by a space, a closer
// or the end, so "a ? b" and "a?b=1" are not one.
function endsOnQuestion(text: string): boolean {
  if (endsWith(text, /[*_`\s]+$/)) return true;
  const mark = [...text.matchAll(/\S\?(?=[\s)\]"'*_`]|$)/g)].pop();
  if (!mark) return false;
  const tail = text.slice(mark.index + 2).trimEnd();
  if (/^[^\S\n]*\S[^?\n]{0,79}$/.test(tail)) return true;
  const opener = tail.replace(/^[*_`)\]"'\s]+/, "");
  if (OFFER_TAIL.test(opener)) return true;
  const askedLine =
    text
      .slice(0, mark.index + 2)
      .split("\n")
      .pop() ?? "";
  const question = sentencesOf(askedLine).at(-1) ?? "";
  return (
    (OR_TAIL.test(opener) || ELABORATION_TAIL.test(opener)) &&
    ADDRESSES_READER.test(question)
  );
}

const BOLD_LABEL = /^\*\*[^*]+\*\*\s*[-–—:]\s*|^\*\*[^*]+:\*\*\s+/;
const QUOTED_CHOICE =
  /\breply\b[^.?!\n]*?("[^"\n]+"(?:\s*,\s*"[^"\n]+")*\s+or\s+"[^"\n]+")/i;
const REPLY_QUOTED =
  /(?:^|[,;]\s*|\b(?:then|just|please)\s+)reply\s+(?:with\s+)?"[^"\n]+"/i;

// ponytail: a statement naming "A or B" reads as a question; tighten to a request verb if that shows up live.
function isChoiceRequest(line: string): boolean {
  const request = line.replace(BOLD_LABEL, "").replace(/^Or\s+/, "");
  return (
    /^(reply with|tell me|let me know which|pick|choose)\b/i.test(request) ||
    REPLY_QUOTED.test(request) ||
    QUOTED_CHOICE.test(request) ||
    /\b[A-Z] or [A-Z]\b/.test(request)
  );
}

// Quoted words offered as a choice after the last "reply" in the line.
function quotedOptions(line: string): TextOption[] {
  const lastReply = [...line.matchAll(/\breply\b/gi)].pop();
  if (!lastReply) return [];
  const group = QUOTED_CHOICE.exec(line.slice(lastReply.index))?.[1];
  if (!group) return [];
  return capOptions(
    [...group.matchAll(/"([^"\n]+)"/g)].map((m) => ({
      label: m[1],
      description: "",
      reply: m[1],
    })),
  );
}

// "Option A, ..." lines in the paragraph, one option per letter.
function letterOptions(lines: string[]): TextOption[] {
  const byLetter = new Map<string, TextOption>();
  for (const line of lines) {
    const match = /\bOption ([A-Z])\b[,:.]?\s*(.*)/.exec(line);
    if (match && !byLetter.has(match[1])) {
      byLetter.set(match[1], {
        label: `Option ${match[1]}`,
        description: match[2].replace(/\*\*/g, "").trim(),
        reply: match[1],
      });
    }
  }
  return capOptions([...byLetter.values()]);
}

function capOptions(items: TextOption[]): TextOption[] {
  return items.length > MAX_OPTIONS ? [] : items;
}

// Same ceiling as the short tail endsOnQuestion accepts after the last "?".
const MAX_TAIL = 80;
const LINE_MARKER =
  /^\s*(?:#{1,6}\s+|(?:\*\*)?(?:[-*+]|\d+[.)]|[A-Za-z][.)])(?:\*\*)?\s+)/;
const SENTENCE_BREAK = /(?<=[.!?][*_`)]*)\s+/;
const ABBREVIATION_END = /\b(?:e\.g|i\.e|vs)\.$/;
export const ASKS = /\?[*_`)\]"']*$/;

// Private-use characters never occur in prose, so a span's slot cannot be
// mistaken for the text itself.
const SPAN_OPEN = "\uE000";
const SPAN_CLOSE = "\uE001";
const SPAN_SLOT = /(\d+)/g;

// Splits one line at ". ", "! " and "? ". A "?" inside an inline code span and an
// abbreviation such as "e.g." never end a sentence.
export function sentencesOf(line: string): string[] {
  const spans: string[] = [];
  const masked = line.replace(
    /`[^`\n]*`/g,
    (span) => `${SPAN_OPEN}${spans.push(span) - 1}${SPAN_CLOSE}`,
  );
  const sentences: string[] = [];
  for (const piece of masked.split(SENTENCE_BREAK)) {
    const prev = sentences[sentences.length - 1];
    if (prev !== undefined && ABBREVIATION_END.test(prev)) {
      sentences[sentences.length - 1] = `${prev} ${piece}`;
    } else {
      sentences.push(piece);
    }
  }
  return sentences.map((s) => s.replace(SPAN_SLOT, (_, i) => spans[Number(i)]));
}

// The part of a question block that asks: the sentences ending in "?", plus the
// short tail after the last one. Each source line stays its own line, and list and
// heading markers are dropped. A block with no "?" sentence (a "tell me" request)
// keeps its last line.
function askingText(asking: string): string {
  const lines = asking
    .split("\n")
    .map((line) => line.replace(LINE_MARKER, "").trim())
    .filter((line) => line !== "")
    .map(sentencesOf);
  const kept = lines
    .map((sentences, i) => {
      const lastAsk = sentences.findLastIndex((s) => ASKS.test(s));
      const asks = sentences.filter((s) => ASKS.test(s));
      const tail = sentences.slice(lastAsk + 1);
      const isLastLine = i === lines.length - 1;
      if (isLastLine && lastAsk >= 0 && tail.join(" ").length <= MAX_TAIL) {
        asks.push(...tail);
      }
      return asks.join(" ");
    })
    .filter((line) => line !== "");
  return kept.length > 0
    ? kept.join("\n")
    : (lines.at(-1) ?? []).join(" ").replace(BOLD_LABEL, "");
}

// The "?" sentence closes the last line, with at most the sentence that
// introduces the list (such as "You have three options:") after it.
// A rhetorical "?" followed by "Here's what I found:" is a report, so the intro
// counts only when it offers the reader choices.
const OFFERS_CHOICES = /\b(you|your|options?|choices|ways)\b/i;
const asksBeforeColon = (text: string): boolean => {
  const sentences = sentencesOf(text.split("\n").pop() ?? "");
  const lastAsk = sentences.findLastIndex((s) => ASKS.test(s));
  if (lastAsk < 0) return false;
  const trailing = sentences.length - 1 - lastAsk;
  return (
    trailing === 0 ||
    (trailing === 1 && OFFERS_CHOICES.test(sentences[lastAsk + 1]))
  );
};

// An item that opens by asking the reader something, as in "Should I commit
// this?", rather than a question-and-answer line such as "Why X? Because Y."
const asksReaderFirst = (item: TextOption): boolean => {
  const first = sentencesOf(`${item.label} ${item.description}`)[0] ?? "";
  return ASKS.test(first) && ADDRESSES_READER.test(first);
};

// A closing marker such as INGEST_COMPLETE is machine output, not part of the reply.
const TRAILING_MARKER = /\n\s*[A-Z][A-Z0-9_]{2,}\s*$/;

const CHOOSING =
  /\b(which|one of|pick|choose|these|those)\b|\bonly\b[^?]*\bor\b/i;

// The question sits at the end of the turn, so only its last stretch is parsed;
// this bounds the regex passes on pathological input.
const MAX_PARSE_CHARS = 8000;
function lastParagraphsOf(text: string): string {
  if (text.length <= MAX_PARSE_CHARS) return text;
  const window = text.slice(-MAX_PARSE_CHARS);
  const gap = /\n\s*\n/.exec(window);
  return gap ? window.slice(gap.index + gap[0].length) : window;
}

// A turn that stops on a plain-text question either ends its last paragraph with
// "?", or ends on a list introduced by a "?" line. Options come from the list
// after the question, else from a list directly before the question paragraph.
export function parseTextQuestion(text: string): TextQuestion | null {
  const full = lastParagraphsOf(text)
    .replace(/\r\n/g, "\n")
    .replace(TRAILING_MARKER, "")
    .trimEnd();
  const lastBreak = full.lastIndexOf("\n");
  const lastLine = lastBreak >= 0 ? full.slice(lastBreak + 1) : full;
  if (/^(?:\*\*)?Separately:(?:\*\*)?/.test(lastLine)) {
    const above = lastBreak >= 0 ? full.slice(0, lastBreak) : "";
    const main = above ? parseOne(above) : null;
    if (main) return main;
    const aside = parseOne(full);
    return aside ? { ...aside, aside: true } : null;
  }
  return parseOne(full);
}

function parseOne(text: string): TextQuestion | null {
  const paragraphs = joinLooseLists(
    withoutCodeAndQuotes(text)
      .split(/\n\s*\n/)
      .map((p) => p.split("\n").filter((l) => l.trim() !== ""))
      .filter((lines) => lines.length > 0),
  );
  const last = paragraphs[paragraphs.length - 1];
  if (!last) return null;

  const list = trailingList(last);
  if (list) {
    const above =
      list.start > 0
        ? last.slice(0, list.start).join("\n")
        : (paragraphs[paragraphs.length - 2] ?? []).join("\n");
    const question = above.trim();
    const questionLine = question.split("\n").pop() ?? "";
    const introducesList =
      endsWith(question, /[:*_\s]+$/) ||
      (/:[*_\s]*$/.test(question) && asksBeforeColon(question));
    if (
      !HEADING.test(questionLine) &&
      !BOLD_ONLY.test(questionLine) &&
      introducesList
    ) {
      return {
        question: askingText(question),
        options: capOptions(list.items),
      };
    }
    // A list whose items each open by asking the reader is the question, under any label.
    if (list.items.every(asksReaderFirst)) {
      return {
        question: askingText(last.slice(list.start).join("\n")),
        options: [],
      };
    }
  }

  const lastText = last.join("\n").trim();
  if (HEADING.test(last[last.length - 1])) return null;
  // A "?" or "A or B" inside an inline code span is code, not the assistant asking.
  const prose = lastText.replace(/`[^`\n]*`/g, "");
  const proseLastLine = last[last.length - 1].replace(/`[^`\n]*`/g, "");
  if (!endsOnQuestion(prose) && !isChoiceRequest(proseLastLine)) {
    return null;
  }
  const before = paragraphs[paragraphs.length - 2];
  const listBefore = before ? trailingList(before) : null;
  const question = askingText(lastText);
  const letters = letterOptions(last);
  // A list above is the reply's choices only when the question points back at it;
  // otherwise it is a recap of what came before.
  return {
    question,
    options:
      listBefore && CHOOSING.test(question)
        ? capOptions(listBefore.items)
        : letters.length > 0
          ? letters
          : quotedOptions(proseLastLine),
  };
}
