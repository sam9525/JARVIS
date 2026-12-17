// Strict security check for whether a PowerShell command line is read-only.
// Unlike shell-reads.ts (which is a best-effort activity parser), this gate
// refuses anything it cannot prove safe. It trusts whatever `rg`, `grep`, or
// `findstr` PATH resolves to: a binary planted earlier on PATH is outside its
// reach. It refuses a `(` outside quotes (a subexpression or method call runs
// code), treats any curly quote as unjudgeable (PowerShell reads them as
// quotes, this scanner does not), accepts `.exe` only on the names it knows
// (`rg`, `grep`, `findstr`, `git`), and refuses `git grep -O` and its long
// form `--open-files-in-pager`, which run a program on the matches. A `#`
// that starts a word opens a PowerShell comment, and a quoted string can span
// lines; both hide where a command ends from this scanner, so either makes
// the line unsure.

export type CommandVerdict =
  | { verdict: "read"; commandLine: string }
  | { verdict: "unsafe" | "unsure"; reason: string };

const READ_COMMANDS = new Set(
  "get-childitem gci ls dir get-content gc cat type get-item gi select-string sls select-object select where-object where ? sort-object sort measure-object measure format-table ft format-list fl test-path resolve-path get-location pwd write-output echo rg grep findstr cd set-location sl pushd".split(
    " ",
  ),
);

const WHERE_COMMANDS = new Set(["where-object", "where", "?"]);

const GIT_SUBCOMMANDS = new Set(
  "diff log show status grep ls-files blame rev-parse merge-base".split(" "),
);

// Flags each subcommand gets so git runs no program named in its config.
const GIT_SUBCOMMAND_FLAGS: Record<string, string> = {
  diff: " --no-ext-diff --no-textconv",
  log: " --no-ext-diff --no-textconv --no-show-signature",
  show: " --no-ext-diff --no-textconv --no-show-signature",
  blame: " --no-textconv",
};

const GIT_FSMONITOR_OFF = " -c core.fsmonitor=false";

const WHERE_PROPERTY_RE = /^\$_(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const WHERE_LITERAL_RE = /^\$(?:true|false|null)$/i;
const WHERE_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const WHERE_OPERATOR_RE =
  /^-(?:[ic]?(?:match|notmatch|like|notlike|eq|ne|gt|ge|lt|le|contains|notcontains|in|notin)|and|or|not)$/i;

const MAX_PART_LENGTH = 80;

interface Word {
  raw: string;
  start: number;
  end: number;
}

interface Part {
  words: Word[];
  start: number;
  end: number;
  unsafe: boolean;
  unclosed: boolean;
  comment: boolean;
}

interface Insertion {
  at: number;
  text: string;
}

const EXE_SUFFIX_NAMES = new Set(["rg", "grep", "findstr", "git"]);

const CURLY_QUOTE_RE = /[‘-„]/;

const commandName = (word: string): string => {
  const lower = word.toLowerCase();
  const bare = lower.replace(/\.exe$/, "");
  return EXE_SUFFIX_NAMES.has(bare) ? bare : lower;
};

function formatPart(raw: string): string {
  return raw.trim().slice(0, MAX_PART_LENGTH);
}

function unsafeVerdict(part: string): CommandVerdict {
  return {
    verdict: "unsafe",
    reason: `JARVIS: this is a read-only review peer, so "${formatPart(part)}" was refused because it can change files or run a program. Use a read-only command (Select-String, Get-ChildItem, Get-Content, rg, git diff/log/show/status) or your read_file tool.`,
  };
}

function unsureVerdict(part: string): CommandVerdict {
  return {
    verdict: "unsure",
    reason: `JARVIS: this is a read-only review peer and "${formatPart(part)}" is not on its list of read-only commands. Use Select-String, Get-ChildItem, Get-Content, rg, git diff/log/show/status, or your read_file tool.`,
  };
}

function unquotePs(word: string): string {
  let out = "";
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < word.length; i++) {
    const ch = word[i];
    if (quote) {
      if (ch === quote) {
        if (word[i + 1] === quote) {
          out += ch;
          i++;
        } else {
          quote = "";
        }
      } else {
        out += ch;
      }
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else {
      out += ch;
    }
  }
  return out;
}

function scanQuoted(
  text: string,
  start: number,
): { closed: boolean; end: number; unsafe: boolean } {
  const quote = text[start];
  let unsafe = false;
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n" || ch === "\r") {
      return { closed: false, end: text.length, unsafe };
    }
    if (quote === "'") {
      if (ch === "'") {
        if (text[i + 1] === "'") {
          i++;
        } else {
          return { closed: true, end: i + 1, unsafe: false };
        }
      }
    } else {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i++;
        } else {
          return { closed: true, end: i + 1, unsafe };
        }
      } else if (
        ch === "`" ||
        (ch === "$" && (text[i + 1] === "(" || text[i + 1] === "{")) ||
        (ch === "@" && text[i + 1] === "(")
      ) {
        unsafe = true;
      }
    }
  }
  return { closed: false, end: text.length, unsafe };
}

type WherePrev = "none" | "open" | "not" | "op" | "value";

function scanWhereBlock(
  text: string,
  openBrace: number,
): { closed: boolean; unclosedQuote: boolean; unsafe: boolean; end: number } {
  let unsafe = false;
  let depth = 1;
  let prev: WherePrev = "none";
  let i = openBrace + 1;

  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"') {
      const q = scanQuoted(text, i);
      if (!q.closed) {
        return {
          closed: false,
          unclosedQuote: true,
          unsafe: unsafe || q.unsafe,
          end: q.end,
        };
      }
      if (q.unsafe) unsafe = true;
      prev = "value";
      i = q.end;
      continue;
    }
    if (ch === "{") {
      unsafe = true;
      depth++;
      i++;
      continue;
    }
    if (ch === "}") {
      depth--;
      i++;
      if (depth === 0) {
        return { closed: true, unclosedQuote: false, unsafe, end: i };
      }
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "(") {
      // Disallow `(` directly after a value (e.g. `$_.Delete()`).
      if (prev === "value") unsafe = true;
      prev = "open";
      i++;
      continue;
    }
    if (ch === ")") {
      prev = "value";
      i++;
      continue;
    }
    if (ch === "!") {
      prev = "not";
      i++;
      continue;
    }

    const tokenStart = i;
    while (i < text.length && !/[\s'"()!{}]/.test(text[i])) {
      i++;
    }
    const token = text.slice(tokenStart, i);
    if (
      WHERE_PROPERTY_RE.test(token) ||
      WHERE_LITERAL_RE.test(token) ||
      WHERE_NUMBER_RE.test(token)
    ) {
      prev = "value";
    } else if (WHERE_OPERATOR_RE.test(token)) {
      prev = "op";
    } else {
      unsafe = true;
      prev = "value";
    }
  }

  return {
    closed: false,
    unclosedQuote: false,
    unsafe: true,
    end: text.length,
  };
}

function tokenize(text: string): Part[] {
  const parts: Part[] = [
    {
      words: [],
      start: 0,
      end: 0,
      unsafe: false,
      unclosed: false,
      comment: false,
    },
  ];
  let wordStart = -1;

  const current = () => parts[parts.length - 1];

  const endWord = (pos: number) => {
    if (wordStart !== -1) {
      current().words.push({
        raw: text.slice(wordStart, pos),
        start: wordStart,
        end: pos,
      });
      wordStart = -1;
    }
  };

  const endPart = (sepStart: number, nextStart: number) => {
    endWord(sepStart);
    current().end = sepStart;
    parts.push({
      words: [],
      start: nextStart,
      end: nextStart,
      unsafe: false,
      unclosed: false,
      comment: false,
    });
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (ch === "'" || ch === '"') {
      if (wordStart === -1) wordStart = i;
      const q = scanQuoted(text, i);
      if (q.unsafe) current().unsafe = true;
      if (!q.closed) {
        current().unclosed = true;
        i = q.end - 1;
        break;
      }
      i = q.end - 1;
      continue;
    }

    if (ch === ";") {
      endPart(i, i + 1);
      continue;
    }
    if (ch === "|") {
      if (text[i + 1] === "|") {
        endPart(i, i + 2);
        i++;
      } else {
        endPart(i, i + 1);
      }
      continue;
    }
    if (ch === "&") {
      if (text[i + 1] === "&") {
        endPart(i, i + 2);
        i++;
      } else {
        current().unsafe = true;
        if (wordStart === -1) wordStart = i;
      }
      continue;
    }
    if (ch === "\r") {
      if (text[i + 1] === "\n") {
        endPart(i, i + 2);
        i++;
      } else {
        endPart(i, i + 1);
      }
      continue;
    }
    if (ch === "\n") {
      endPart(i, i + 1);
      continue;
    }

    if (/\s/.test(ch)) {
      endWord(i);
      continue;
    }

    if (ch === "#" && wordStart === -1) {
      current().comment = true;
      break;
    }

    if (ch === ">" || ch === "<" || ch === "`") {
      current().unsafe = true;
      if (wordStart === -1) wordStart = i;
      continue;
    }
    if ((ch === "$" || ch === "@") && text[i + 1] === "(") {
      current().unsafe = true;
      if (wordStart === -1) wordStart = i;
      i++;
      continue;
    }

    if (ch === "(") {
      current().unsafe = true;
      if (wordStart === -1) wordStart = i;
      continue;
    }

    if (ch === "{") {
      if (
        wordStart !== -1 &&
        current().words.length === 0 &&
        WHERE_COMMANDS.has(commandName(text.slice(wordStart, i)))
      ) {
        endWord(i);
      }
      if (
        wordStart === -1 &&
        current().words.length === 1 &&
        WHERE_COMMANDS.has(commandName(current().words[0].raw))
      ) {
        const block = scanWhereBlock(text, i);
        if (block.unsafe) current().unsafe = true;
        if (block.unclosedQuote) {
          current().unclosed = true;
          i = block.end - 1;
          break;
        }
        if (!block.closed) {
          current().unsafe = true;
          i = block.end - 1;
          break;
        }
        current().words.push({
          raw: text.slice(i, block.end),
          start: i,
          end: block.end,
        });
        i = block.end - 1;
        continue;
      }
      current().unsafe = true;
      if (wordStart === -1) wordStart = i;
      continue;
    }

    if (wordStart === -1) wordStart = i;
  }

  endWord(text.length);
  current().end = text.length;
  return parts;
}

function checkGitPart(
  partText: string,
  words: Word[],
  insertions: Insertion[],
): CommandVerdict | null {
  let noPagerEnd = -1;
  let subcommandIndex = -1;

  for (let i = 1; i < words.length; i++) {
    const arg = unquotePs(words[i].raw);
    if (arg === "--no-pager") {
      noPagerEnd = words[i].end;
      continue;
    }
    if (arg === "-C") {
      if (i + 1 >= words.length) return unsureVerdict(partText);
      i++;
      continue;
    }
    if (arg.startsWith("-")) {
      return unsafeVerdict(partText);
    }
    subcommandIndex = i;
    break;
  }

  for (let i = 1; i < words.length; i++) {
    const arg = unquotePs(words[i].raw);
    if (
      arg === "--ext-diff" ||
      arg === "--textconv" ||
      arg === "--output" ||
      arg.startsWith("--output=")
    ) {
      return unsafeVerdict(partText);
    }
  }

  if (subcommandIndex === -1) return unsureVerdict(partText);

  const subcommand = unquotePs(words[subcommandIndex].raw);
  if (!GIT_SUBCOMMANDS.has(subcommand)) {
    return unsureVerdict(partText);
  }

  if (subcommand === "grep") {
    for (let i = subcommandIndex + 1; i < words.length; i++) {
      const arg = unquotePs(words[i].raw);
      if (
        /^-[^-]*O/.test(arg) ||
        arg.startsWith("--op") ||
        /^--textc/.test(arg)
      ) {
        return unsafeVerdict(partText);
      }
    }
  }

  if (noPagerEnd === -1) {
    insertions.push({
      at: words[0].end,
      text: ` --no-pager${GIT_FSMONITOR_OFF}`,
    });
  } else {
    insertions.push({ at: noPagerEnd, text: GIT_FSMONITOR_OFF });
  }
  const subcommandFlags = GIT_SUBCOMMAND_FLAGS[subcommand];
  if (subcommandFlags) {
    insertions.push({ at: words[subcommandIndex].end, text: subcommandFlags });
  }
  return null;
}

function checkRgPart(partText: string, words: Word[]): CommandVerdict | null {
  for (let i = 1; i < words.length; i++) {
    const arg = unquotePs(words[i].raw);
    if (
      arg === "--pre" ||
      arg.startsWith("--pre=") ||
      arg === "--pre-glob" ||
      arg.startsWith("--pre-glob=") ||
      arg === "--hostname-bin" ||
      arg.startsWith("--hostname-bin=") ||
      arg === "--hyperlink-format" ||
      arg.startsWith("--hyperlink-format=")
    ) {
      return unsafeVerdict(partText);
    }
  }
  return null;
}

function applyInsertions(text: string, insertions: Insertion[]): string {
  if (insertions.length === 0) return text;
  let result = text;
  const sorted = [...insertions].sort((a, b) => b.at - a.at);
  for (const { at, text: added } of sorted) {
    result = result.slice(0, at) + added + result.slice(at);
  }
  return result;
}

export function readOnlyCommandDecision(commandLine: unknown): CommandVerdict {
  if (typeof commandLine !== "string" || commandLine.trim().length === 0) {
    return unsureVerdict(typeof commandLine === "string" ? commandLine : "");
  }

  if (CURLY_QUOTE_RE.test(commandLine)) return unsureVerdict(commandLine);

  const parts = tokenize(commandLine);
  const insertions: Insertion[] = [];

  for (const part of parts) {
    const partText = commandLine.slice(part.start, part.end);
    if (part.unsafe) return unsafeVerdict(partText);
    if (part.unclosed || part.comment || part.words.length === 0) {
      return unsureVerdict(partText);
    }

    const name = commandName(part.words[0].raw);
    if (name === "git") {
      const verdict = checkGitPart(partText, part.words, insertions);
      if (verdict) return verdict;
      continue;
    }
    if (!READ_COMMANDS.has(name)) {
      return unsureVerdict(partText);
    }
    if (name === "rg") {
      const verdict = checkRgPart(partText, part.words);
      if (verdict) return verdict;
    }
  }

  return {
    verdict: "read",
    commandLine: applyInsertions(commandLine, insertions),
  };
}
