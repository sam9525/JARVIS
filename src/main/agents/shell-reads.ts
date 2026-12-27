export interface ShellActivity {
  reads: string[];
  searches: string[];
}

// ponytail: first-word parser, best effort by design; a real shell tokenizer if reads go missing in daily use
const READERS = new Set(
  "cat type get-content gc head tail sed nl less more bat".split(" "),
);
const SEARCHERS = new Set(
  "rg grep select-string sls findstr fd find get-childitem ls dir".split(" "),
);
// Searcher flags whose next word is their value, not the pattern (case matters: grep -c takes none).
const VALUE_FLAGS = new Set(
  "-g --glob --iglob -t --type -T --type-not -m --max-count -A -B -C --context".split(
    " ",
  ),
);
const SELECT_STRING = new Set(["select-string", "sls"]);
// Select-String parameters (case-insensitive) whose next word is a path, not the pattern.
const SELECT_STRING_PATH_PARAMS = new Set(
  "-path -literalpath -include -exclude -filter".split(" "),
);
const FOLDER_CHANGERS = new Set([
  "cd",
  "chdir",
  "pushd",
  "push-location",
  "set-location",
  "sl",
]);
const FOLDER_POPPERS = new Set(["popd", "pop-location"]);
const SHELLS = new Set(["powershell", "pwsh", "bash", "sh", "cmd"]);
const COMMAND_FLAGS = new Set(["-command", "-c", "-lc", "/c"]);
const REDIRECT = /^(?:[0-9*&]?>>?|<<<)/;
const FOLDER_META = /[~$*?`]/;
const READ_META = /[$*?`]/;

const commandName = (word: string) =>
  unquote(word)
    .toLowerCase()
    .replace(/\.exe$/, "");

function unquote(word: string): string {
  const first = word[0];
  const quoted =
    word.length >= 2 &&
    (first === '"' || first === "'") &&
    word.endsWith(first);
  return quoted ? word.slice(1, -1) : word;
}

const isAbsolutePath = (word: string) => /^(?:[/\\]|[a-zA-Z]:)/.test(word);
const joinFolder = (base: string, child: string) =>
  base ? `${base.replace(/[/\\]+$/, "")}/${child}` : child;

function stripRedirects(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const match = REDIRECT.exec(words[i]);
    if (!match) out.push(words[i]);
    else if (match[0].length === words[i].length) i++;
  }
  return out;
}

function nextFolder(current: string | null, args: string[]): string | null {
  const targets = args.filter((word) => word === "-" || !word.startsWith("-"));
  if (targets.length !== 1) return null;
  const target = targets[0];
  if (!target || target === "-" || FOLDER_META.test(target)) return null;
  if (isAbsolutePath(target)) return target;
  return current === null ? null : joinFolder(current, target);
}

// Splits into command parts of raw words (quotes kept); separators inside quotes do not split.
function tokenize(text: string): string[][] {
  const parts: string[][] = [[]];
  const heredocs: Array<{ end: string; stripTabs: boolean }> = [];
  let word = "";
  let quote = "";
  const endWord = () => {
    if (word) parts[parts.length - 1].push(word);
    word = "";
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      word += char;
      if (char === quote) quote = "";
    } else if (char === "#" && !word) {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++;
    } else if (char === '"' || char === "'") {
      quote = char;
      word += char;
    } else if (
      // bash continues a line with a backslash, PowerShell with a backtick
      (char === "\\" || char === "`") &&
      (text[i + 1] === "\n" || (text[i + 1] === "\r" && text[i + 2] === "\n"))
    ) {
      endWord();
      i += text[i + 1] === "\r" ? 2 : 1;
    } else if (char === "\n" || char === "\r") {
      endWord();
      parts.push([]);
      if (char === "\r" && text[i + 1] === "\n") i++;
      for (const { end, stripTabs } of heredocs.splice(0)) {
        while (i + 1 < text.length) {
          const lineStart = i + 1;
          const nl = text.indexOf("\n", lineStart);
          const lineEnd = nl === -1 ? text.length : nl;
          i = nl === -1 ? text.length - 1 : nl;
          let line = text.slice(lineStart, lineEnd);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (stripTabs) line = line.replace(/^\t+/, "");
          if (line === end) break;
        }
      }
    } else if (char === ">") {
      // The stream number stays with its sign; any other word ends here.
      if (!/^[0-9*&]$/.test(word)) endWord();
      word += char;
      if (text[i + 1] === ">") {
        word += ">";
        i++;
      }
    } else if (char === "<" && text[i + 1] === "<") {
      endWord();
      if (text[i + 2] === "<") {
        // Consume all three characters so the trailing << is not parsed as a heredoc.
        word = "<<<";
        i += 2;
      } else {
        i += 2;
        const stripTabs = text[i] === "-";
        if (stripTabs) i++;
        while (i < text.length && (text[i] === " " || text[i] === "\t")) i++;
        let delimiter = "";
        let delimQuote = "";
        while (i < text.length) {
          const c = text[i];
          if (delimQuote) {
            if (c === delimQuote) delimQuote = "";
            else delimiter += c;
          } else if (c === "'" || c === '"') {
            delimQuote = c;
          } else if (
            c === "\\" &&
            i + 1 < text.length &&
            text[i + 1] !== "\n" &&
            text[i + 1] !== "\r"
          ) {
            delimiter += text[++i];
          } else if (/[\s;|&<>]/.test(c)) {
            break;
          } else {
            delimiter += c;
          }
          i++;
        }
        if (delimiter) heredocs.push({ end: delimiter, stripTabs });
        i--;
      }
    } else if (/\s/.test(char)) {
      endWord();
    } else if (
      char === "|" ||
      char === ";" ||
      (char === "&" && text[i + 1] === "&")
    ) {
      endWord();
      parts.push([]);
      if (
        (char === "&" && text[i + 1] === "&") ||
        (char === "|" && text[i + 1] === "|")
      ) {
        i++;
      }
    } else {
      word += char;
    }
  }
  endWord();
  return parts.filter((part) => part.length > 0);
}

function payloadOf(parts: string[][]): string | null {
  if (parts.length !== 1 || !SHELLS.has(commandName(parts[0][0]))) return null;
  const flagAt = parts[0].findIndex(
    (word, i) => i > 0 && COMMAND_FLAGS.has(word.toLowerCase()),
  );
  if (flagAt === -1) return null;
  const payload = parts[0].slice(flagAt + 1);
  return payload.length === 1 ? unquote(payload[0]) : payload.join(" ");
}

function toCommandText(
  command: unknown,
): { text: string; unwrapped: boolean } | null {
  if (typeof command === "string") return { text: command, unwrapped: false };
  if (
    !Array.isArray(command) ||
    !command.every((item) => typeof item === "string")
  )
    return null;
  const items = command as string[];
  const flagAt = items.findIndex((item) =>
    COMMAND_FLAGS.has(item.toLowerCase()),
  );
  const wrapped =
    items.length > 0 &&
    SHELLS.has(commandName(items[0])) &&
    flagAt > 0 &&
    flagAt === items.length - 2;
  return wrapped
    ? { text: items[flagAt + 1], unwrapped: true }
    : { text: items.join(" "), unwrapped: false };
}

export function parseShellCommand(command: unknown): ShellActivity {
  const reads: string[] = [];
  const searches: string[] = [];
  const source = toCommandText(command);
  if (source === null) return { reads, searches };

  const push = (list: string[], value: string) => {
    if (value && !list.includes(value)) list.push(value);
  };
  const isFlag = (word: string) => word.startsWith("-");
  const isPath = (word: string) => /[./\\]/.test(word);

  const payload = source.unwrapped ? null : payloadOf(tokenize(source.text));
  // Tracks the working folder across parts; null marks an unknown folder so relative reads are dropped.
  let folder: string | null = "";
  for (const part of tokenize(payload ?? source.text)) {
    const name = commandName(part[0]);
    const isGitGrep =
      name === "git" &&
      part[1] !== undefined &&
      commandName(part[1]) === "grep";
    const args = stripRedirects(part.slice(isGitGrep ? 2 : 1)).map(unquote);
    if (SELECT_STRING.has(name)) {
      const lower = args.map((word) => word.toLowerCase());
      const named = lower.indexOf("-pattern");
      const pattern =
        named !== -1
          ? args[named + 1]
          : args.find(
              (word, i) =>
                !isFlag(word) && !SELECT_STRING_PATH_PARAMS.has(lower[i - 1]),
            );
      if (pattern !== undefined) push(searches, pattern);
    } else if (isGitGrep || SEARCHERS.has(name)) {
      const pattern = args.find(
        (word, i) => !isFlag(word) && !VALUE_FLAGS.has(args[i - 1]),
      );
      if (pattern !== undefined) push(searches, pattern);
    } else if (FOLDER_CHANGERS.has(name)) {
      folder = nextFolder(folder, args);
    } else if (FOLDER_POPPERS.has(name)) {
      folder = null;
    } else if (READERS.has(name)) {
      const operands = args.filter((word) => !isFlag(word));
      // The first operand of sed is its script, never a file.
      for (const word of name === "sed" ? operands.slice(1) : operands) {
        if (!isPath(word) || READ_META.test(word)) continue;
        if (isAbsolutePath(word)) push(reads, word);
        else if (folder !== null) push(reads, joinFolder(folder, word));
      }
    }
  }
  return { reads, searches };
}
