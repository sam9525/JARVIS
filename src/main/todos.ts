import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import {
  projectKey,
  type Todo,
  type TodoCheck,
  type TodoList,
  type TodoOp,
  type TodoOpResult,
} from "../shared/types";
import {
  cleanText,
  normalizeTaskText,
  splitTitle,
  TITLE_IN_TEXT,
} from "../shared/task-text";
import { checkTitle, type Checked } from "./chart-fields";
import { checkTaskText } from "./task-text-check";

const TASK = /^- \[([ xX/])\] (.*)$/;
const CHECK = /^ {2}- \[([ xX])\] (.*)$/;
const DATE = /\s(\d{4}-\d{2}-\d{2})$/;
const PROJECT = /\s@(\S+)$/;
// "-[ ] a", "* [ ] a", "- []": the agent meant a task and missed the shape
const LOOKS_LIKE_TASK = /^\s*[-*+]?\s*\[[ xX/]?\]/;
// Windows refuses a rename while another process holds the target open
const RENAME_REFUSALS = new Set(["EPERM", "EBUSY", "EACCES"]);
const RENAME_TRIES = 5;
const RENAME_WAIT_MS = 50;

export type ApplyResult =
  { ok: true; file: string } | { ok: false; error: string };

export type RewriteResult =
  | {
      status: "saved";
      title: string | null;
      line: number;
      raw: string;
      newRaw: string;
    }
  | { status: "gone" }
  | { status: "refused"; error: string };

export interface TodoIO {
  read(): Promise<string>;
  write(file: string): Promise<void>;
}

// Only ENOENT reads as empty — a locked or unreadable file must fail the op,
// or an add would overwrite the list with one line.
export function fileTodoIO(
  todosPath: string,
  rename: (from: string, to: string) => Promise<void> = fs.rename,
): TodoIO {
  async function replaceList(tmp: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await rename(tmp, todosPath);
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code ?? "";
        if (attempt === RENAME_TRIES || !RENAME_REFUSALS.has(code)) throw err;
        await sleep(RENAME_WAIT_MS);
      }
    }
  }

  return {
    read: () =>
      fs.readFile(todosPath, "utf8").catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return "";
        throw err;
      }),
    // a crash part way through a write must not leave the list empty
    write: async (file) => {
      const tmp = `${todosPath}.${randomUUID()}.tmp`;
      try {
        await fs.writeFile(tmp, file, { encoding: "utf8", flush: true });
        await replaceList(tmp);
      } catch (err) {
        await fs.rm(tmp, { force: true }).catch(() => undefined);
        throw err;
      }
    },
  };
}

// The date is stripped before the project, and only the last token of each:
// a date the user typed inside the text stays text, because the created date
// is always appended after it.
export function parseLine(raw: string, line: number): Todo | null {
  const m = TASK.exec(raw.trimEnd());
  if (!m) return null;
  let rest = " " + m[2].trim();
  let created: string | null = null;
  const d = DATE.exec(rest);
  if (d) {
    created = d[1];
    rest = rest.slice(0, d.index);
  }
  let project: string | null = null;
  const p = PROJECT.exec(rest);
  if (p) {
    project = p[1];
    rest = rest.slice(0, p.index);
  }
  if (!rest.trim()) return null;
  const { title, text } = splitTitle(rest.trim());
  const working = m[1] === "/";
  return {
    line,
    raw,
    done: m[1] !== " " && !working,
    working,
    title,
    text,
    project,
    created,
    checks: [],
  };
}

export function parseCheck(raw: string, line: number): TodoCheck | null {
  const m = CHECK.exec(raw.trimEnd());
  if (!m) return null;
  const text = m[2].trim();
  if (!text) return null;
  return { line, raw, done: m[1] !== " ", text };
}

// A BOM would glue itself to the first line and hide that task. The panel's
// next write drops it, which every editor still reads as UTF-8.
function splitLines(file: string): { eol: string; lines: string[] } {
  if (file.charCodeAt(0) === 0xfeff) file = file.slice(1);
  const eol = file.includes("\r\n") ? "\r\n" : "\n";
  return { eol, lines: file === "" ? [] : file.split(/\r?\n/) };
}

export function parseTodos(file: string): TodoList {
  const todos: Todo[] = [];
  const malformed: TodoList["malformed"] = [];
  splitLines(file).lines.forEach((raw, line) => {
    const todo = parseLine(raw, line);
    if (todo) {
      todos.push(todo);
      return;
    }
    const check = parseCheck(raw, line);
    const owner = todos[todos.length - 1];
    if (check && owner) owner.checks.push(check);
    else if (check) malformed.push({ line, raw });
    else if (LOOKS_LIKE_TASK.test(raw) || TASK.test(raw.trimEnd()))
      malformed.push({ line, raw });
  });
  return { todos, malformed };
}

export function formatLine(t: {
  done: boolean;
  working?: boolean;
  title?: string | null;
  text: string;
  project: string | null;
  created: string | null;
}): string {
  return (
    "- [" +
    (t.done ? "x" : t.working ? "/" : " ") +
    "] " +
    (t.title ? "**" + t.title + "** " : "") +
    t.text +
    (t.project ? " @" + projectKey(t.project) : "") +
    (t.created ? " " + t.created : "")
  );
}

const sameProject = (a: string | null, b: string | null): boolean =>
  a === null || b === null
    ? a === b
    : projectKey(a).toLowerCase() === projectKey(b).toLowerCase();

const UNREADABLE = "text cannot end in @word or a date";

// A trailing @word or date in the text would parse back as the project or
// the created date, and a leading bold run as the title, so the panel would
// write a task it then reads differently.
function readsBack(row: string, title: string | null, text: string): boolean {
  const task = parseLine(row, 0);
  return task?.title === title && task.text === text;
}

const unreadable = (title: string | null, text: string): ApplyResult => ({
  ok: false,
  error: !title && splitTitle(text).title ? TITLE_IN_TEXT : UNREADABLE,
});

function cleanTitle(value: string | null | undefined): Checked<string | null> {
  const title = cleanText(value ?? "");
  return title ? checkTitle(title) : { ok: true, value: null };
}

// Index after the last check line directly below the task line.
function blockEnd(lines: string[], taskLine: number): number {
  let end = taskLine + 1;
  while (end < lines.length && parseCheck(lines[end], end)) end++;
  return end;
}

function applyCheck(
  lines: string[],
  op: { line: number; raw: string },
): string | null {
  const check = lines[op.line] === op.raw ? parseCheck(op.raw, op.line) : null;
  if (!check) return "stale";
  let taskLine = op.line - 1;
  while (taskLine >= 0 && !parseLine(lines[taskLine], taskLine)) taskLine--;
  const task = taskLine >= 0 ? parseLine(lines[taskLine], taskLine) : null;
  if (!task || blockEnd(lines, taskLine) <= op.line) return "stale";

  lines[op.line] = "  - [" + (check.done ? " " : "x") + "] " + check.text;
  const allDone = lines
    .slice(taskLine + 1, blockEnd(lines, taskLine))
    .every((raw) => parseCheck(raw, 0)?.done);
  if (allDone && !task.done)
    lines[taskLine] = formatLine({ ...task, done: true, working: false });
  else if (check.done && task.done)
    lines[taskLine] = formatLine({ ...task, done: false, working: true });
  return null;
}

export function applyOp(file: string, op: TodoOp, today: string): ApplyResult {
  const { eol, lines } = splitLines(file);
  const done = (): ApplyResult => ({ ok: true, file: lines.join(eol) });

  if (op.kind === "add") {
    const text = cleanText(op.text);
    if (!text) return { ok: false, error: "empty task" };
    const title = cleanTitle(op.title);
    if (!title.ok) return title;
    const row = formatLine({
      done: false,
      title: title.value,
      text,
      project: op.project,
      created: today,
    });
    if (!readsBack(row, title.value, text))
      return unreadable(title.value, text);
    if (op.unique) {
      const want = normalizeTaskText(text);
      const duplicate = lines.some((raw, i) => {
        const task = parseLine(raw, i);
        return (
          task !== null &&
          !task.done &&
          normalizeTaskText(task.text) === want &&
          sameProject(task.project, op.project)
        );
      });
      if (duplicate) return { ok: false, error: "duplicate" };
    }
    if (lines.length === 0) lines.push(row, "");
    else if (lines[lines.length - 1] === "")
      lines.splice(lines.length - 1, 0, row);
    else lines.push(row);
    return done();
  }

  if (op.kind === "check") {
    const error = applyCheck(lines, op);
    return error ? { ok: false, error } : done();
  }

  const current = lines[op.line] === op.raw ? parseLine(op.raw, op.line) : null;
  if (!current) return { ok: false, error: "stale" };

  if (op.kind === "toggle") {
    lines[op.line] = formatLine({
      ...current,
      done: !current.done,
      working: false,
    });
  } else if (op.kind === "work") {
    if (current.done) return { ok: false, error: "done task" };
    lines[op.line] = formatLine({ ...current, working: !current.working });
  } else if (op.kind === "delete") {
    lines.splice(op.line, blockEnd(lines, op.line) - op.line);
  } else if (op.kind === "edit") {
    const text = cleanText(op.text);
    if (!text) return { ok: false, error: "empty task" };
    // A title read from the file may break the writing rule; it is kept as is.
    const title: Checked<string | null> =
      op.title === undefined
        ? { ok: true, value: current.title }
        : cleanTitle(op.title);
    if (!title.ok) return title;
    const row = formatLine({
      ...current,
      title: title.value,
      text,
      project: op.project,
    });
    if (!readsBack(row, title.value, text))
      return unreadable(title.value, text);
    lines[op.line] = row;
  } else {
    if (lines[op.toLine] !== op.toRaw) return { ok: false, error: "stale" };
    // The block lands after the target's block when moving down and before the
    // target when moving up.
    const movingDown = op.toLine > op.line;
    const insertAt = movingDown ? blockEnd(lines, op.toLine) : op.toLine;
    const block = lines.splice(op.line, blockEnd(lines, op.line) - op.line);
    lines.splice(movingDown ? insertAt - block.length : insertAt, 0, ...block);
  }
  return done();
}

// Every op re-reads the file inside the queue, so two fast panel clicks can't
// both read the same old file and have the second write erase the first.
export function createTodoStore(io: TodoIO, today: () => string) {
  let queue: Promise<unknown> = Promise.resolve();
  return {
    async list(): Promise<TodoList> {
      return parseTodos(await io.read());
    },
    read<T>(fn: (list: TodoList) => T): Promise<T> {
      const run = queue
        .then(() => io.read())
        .then((file) => fn(parseTodos(file)));
      queue = run.catch(() => undefined);
      return run;
    },
    apply(op: TodoOp): Promise<TodoOpResult> {
      const run = queue.then(async (): Promise<TodoOpResult> => {
        const r = applyOp(await io.read(), op, today());
        if (!r.ok) return r;
        await io.write(r.file);
        return { ok: true };
      });
      queue = run.catch(() => undefined);
      return run;
    },
    // Finds and writes in one queue slot, so no op can move the line in between.
    giveTitle(want: {
      text: string;
      project: string | null;
      title: string;
    }): Promise<{ line: number; raw: string; titledRaw: string } | null> {
      const run = queue.then(async () => {
        const file = await io.read();
        const text = cleanText(want.text);
        // The last match is the newest, because an add appends.
        const found = parseTodos(file)
          .todos.filter(
            (t) =>
              t.title === null &&
              t.text === text &&
              sameProject(t.project, want.project),
          )
          .pop();
        if (!found) return null;
        const { line, raw, project } = found;
        const r = applyOp(
          file,
          {
            kind: "edit",
            line,
            raw,
            text: found.text,
            project,
            title: want.title,
          },
          today(),
        );
        if (!r.ok) return null;
        await io.write(r.file);
        const titled = parseTodos(r.file).todos.find((t) => t.line === line);
        return titled ? { line, raw, titledRaw: titled.raw } : null;
      });
      queue = run.catch(() => undefined);
      return run;
    },
    // Runs the lookup, write and follow-up in one queue slot so nothing can slip between them.
    rewriteText(
      want: { project: string; oldText: string; text: string },
      after?: (list: TodoList, title: string | null) => void,
    ): Promise<RewriteResult> {
      const checked = checkTaskText(want.text);
      if (!checked.ok) {
        return Promise.resolve({ status: "refused", error: checked.error });
      }
      const run = queue.then(async (): Promise<RewriteResult> => {
        const file = await io.read();
        // The last match is the newest, because an add appends.
        const found = parseTodos(file)
          .todos.filter(
            (t) =>
              !t.done &&
              !t.working &&
              sameProject(t.project, want.project) &&
              t.text === want.oldText,
          )
          .pop();
        if (!found) return { status: "gone" };
        const { line, raw, title } = found;
        const r = applyOp(
          file,
          {
            kind: "edit",
            line,
            raw,
            text: checked.value,
            project: found.project,
          },
          today(),
        );
        if (!r.ok) return { status: "refused", error: r.error };
        await io.write(r.file);
        const list = parseTodos(r.file);
        if (after) {
          try {
            after(list, title);
          } catch (err) {
            console.error("todo rewrite after failed:", err);
          }
        }
        const newRaw = list.todos.find((t) => t.line === line)?.raw ?? raw;
        return { status: "saved", title, line, raw, newRaw };
      });
      queue = run.catch(() => undefined);
      return run;
    },
  };
}
