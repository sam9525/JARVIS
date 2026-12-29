import { describe, it, expect, vi } from "vitest";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import {
  applyOp,
  type ApplyResult,
  createTodoStore,
  fileTodoIO,
  formatLine,
  parseLine,
  parseTodos,
} from "../../src/main/todos";
import { TITLE_IN_TEXT } from "../../src/shared/task-text";

const TODAY = "2026-09-27";

describe("parseLine", () => {
  it("reads state, text, project and created date", () => {
    expect(parseLine("- [ ] Fix the ring snap @JARVIS 2026-09-27", 3)).toEqual({
      line: 3,
      raw: "- [ ] Fix the ring snap @JARVIS 2026-09-27",
      done: false,
      working: false,
      text: "Fix the ring snap",
      project: "JARVIS",
      title: null,
      created: "2026-09-27",
      checks: [],
    });
  });

  it("treats x and X as done, and a missing @ as personal", () => {
    expect(parseLine("- [x] Call the bank", 0)).toMatchObject({
      done: true,
      project: null,
      title: null,
      created: null,
    });
    expect(parseLine("- [X] Call the bank", 0)?.done).toBe(true);
  });

  it("keeps a date the user typed inside the text", () => {
    expect(parseLine("- [ ] Pay rent 2026-10-01 2026-09-27", 0)).toMatchObject({
      text: "Pay rent 2026-10-01",
      title: null,
      created: "2026-09-27",
    });
  });

  it("returns null for anything that is not a task", () => {
    for (const raw of ["# Todo", "", "- a note", "-[ ] x", "- [ ]", "- [ ] "])
      expect(parseLine(raw, 0)).toBeNull();
  });
});

describe("parseTodos", () => {
  it("keeps file line numbers and skips non-task lines", () => {
    const list = parseTodos("# Todo\n\n- [ ] a\n- [x] b @JARVIS\n");
    expect(list.todos.map((t) => [t.line, t.text])).toEqual([
      [2, "a"],
      [3, "b"],
    ]);
    expect(list.malformed).toEqual([]);
  });

  it("reports lines that start like a task but do not parse", () => {
    expect(parseTodos("-[ ] a\n* [ ] b\n- [ ]\n- note\n").malformed).toEqual([
      { line: 0, raw: "-[ ] a" },
      { line: 1, raw: "* [ ] b" },
      { line: 2, raw: "- [ ]" },
    ]);
  });

  it("reads an empty file as an empty list", () => {
    expect(parseTodos("")).toEqual({ todos: [], malformed: [] });
  });

  it("parses CRLF files without a trailing \\r on the text", () => {
    expect(parseTodos("- [ ] a\r\n- [ ] b\r\n").todos[1].text).toBe("b");
  });
});

describe("parseTodos checks", () => {
  it("attaches indented checks to the task above", () => {
    const list = parseTodos(
      "- [/] A @JARVIS 2026-12-01\n  - [ ] one\n  - [x] two\n- [ ] B",
    );
    expect(list.todos[0].checks).toEqual([
      { line: 1, raw: "  - [ ] one", done: false, text: "one" },
      { line: 2, raw: "  - [x] two", done: true, text: "two" },
    ]);
    expect(list.todos[1].checks).toEqual([]);
    expect(list.malformed).toEqual([]);
  });

  it("a check with no task above is malformed", () => {
    expect(parseTodos("  - [ ] lost\n- [ ] A").malformed).toEqual([
      { line: 0, raw: "  - [ ] lost" },
    ]);
  });

  it("a check after a blank line still belongs to the task above", () => {
    expect(parseTodos("- [ ] A\n\n  - [ ] one").todos[0].checks[0].line).toBe(
      2,
    );
  });

  it("a CRLF file gives check text without \\r", () => {
    expect(
      parseTodos("- [ ] A\r\n  - [ ] one\r\n").todos[0].checks[0].text,
    ).toBe("one");
  });

  it("an indented line that is not a valid check stays malformed", () => {
    expect(
      parseTodos("- [ ] A\n    - [/] x").malformed.map((m) => m.line),
    ).toEqual([1]);
  });
});

describe("formatLine", () => {
  it("writes the canonical line and hyphenates a spaced project", () => {
    expect(
      formatLine({
        done: false,
        text: "Ship",
        project: "my app",
        title: null,
        created: TODAY,
      }),
    ).toBe("- [ ] Ship @my-app 2026-09-27");
    expect(
      formatLine({ done: true, text: "Ship", project: null, created: null }),
    ).toBe("- [x] Ship");
  });
});

describe("applyOp", () => {
  const file = "# Todo\n- [ ] a @JARVIS 2026-09-20\n- [ ] b 2026-09-21\n";

  it("add appends before the trailing newline and stamps today", () => {
    const r = applyOp(
      file,
      { kind: "add", text: " c ", project: "JARVIS" },
      TODAY,
    );
    expect(r).toEqual({
      ok: true,
      file: file + "- [ ] c @JARVIS 2026-09-27\n",
    });
  });

  it("add creates the first line of an empty file", () => {
    expect(
      applyOp("", { kind: "add", text: "a", project: null }, TODAY),
    ).toEqual({ ok: true, file: "- [ ] a 2026-09-27\n" });
  });

  it("add and edit collapse pasted newlines and refuse empty text", () => {
    const r = applyOp("", { kind: "add", text: "a\nb", project: null }, TODAY);
    expect(r.ok && r.file).toBe("- [ ] a b 2026-09-27\n");
    expect(
      applyOp("", { kind: "add", text: "  ", project: null }, TODAY),
    ).toEqual({ ok: false, error: "empty task" });

    const edited = applyOp(
      "- [ ] old\n",
      { kind: "edit", line: 0, raw: "- [ ] old", text: "a\nb", project: null },
      TODAY,
    );
    expect(edited.ok && edited.file).toBe("- [ ] a b\n");
    expect(
      applyOp(
        "- [ ] old\n",
        { kind: "edit", line: 0, raw: "- [ ] old", text: "  ", project: null },
        TODAY,
      ),
    ).toEqual({ ok: false, error: "empty task" });
  });

  it("add and edit refuse text that would read back as a project or date", () => {
    const refused = { ok: false, error: "text cannot end in @word or a date" };
    expect(
      applyOp("", { kind: "add", text: "ping @alice", project: null }, TODAY),
    ).toEqual(refused);
    expect(
      applyOp("", { kind: "add", text: "@home", project: null }, TODAY),
    ).toEqual(refused);
    expect(
      applyOp(
        "- [ ] old\n",
        {
          kind: "edit",
          line: 0,
          raw: "- [ ] old",
          text: "renew passport 2026-12-01",
          project: null,
        },
        TODAY,
      ),
    ).toEqual(refused);
    // a project after the text keeps an @word inside the text
    const r = applyOp(
      "",
      { kind: "add", text: "ping @alice", project: "JARVIS" },
      TODAY,
    );
    expect(r.ok && r.file).toBe("- [ ] ping @alice @JARVIS 2026-09-27\n");
  });

  it("toggle flips done and keeps project and date", () => {
    const r = applyOp(
      file,
      { kind: "toggle", line: 1, raw: "- [ ] a @JARVIS 2026-09-20" },
      TODAY,
    );
    expect(r.ok && r.file.split("\n")[1]).toBe("- [x] a @JARVIS 2026-09-20");
  });

  it("edit rewrites text and project and keeps the created date", () => {
    const r = applyOp(
      file,
      {
        kind: "edit",
        line: 2,
        raw: "- [ ] b 2026-09-21",
        text: "bee",
        project: "AeroGraph",
      },
      TODAY,
    );
    expect(r.ok && r.file.split("\n")[2]).toBe(
      "- [ ] bee @AeroGraph 2026-09-21",
    );
  });

  it("delete removes only that line", () => {
    const r = applyOp(
      file,
      { kind: "delete", line: 2, raw: "- [ ] b 2026-09-21" },
      TODAY,
    );
    expect(r).toEqual({
      ok: true,
      file: "# Todo\n- [ ] a @JARVIS 2026-09-20\n",
    });
  });

  it("move takes the target's place, in both directions", () => {
    const f = "- [ ] a\n- [ ] b\n- [ ] c\n";
    const down = applyOp(
      f,
      { kind: "move", line: 0, raw: "- [ ] a", toLine: 2, toRaw: "- [ ] c" },
      TODAY,
    );
    expect(down.ok && down.file).toBe("- [ ] b\n- [ ] c\n- [ ] a\n");
    const up = applyOp(
      f,
      { kind: "move", line: 2, raw: "- [ ] c", toLine: 0, toRaw: "- [ ] a" },
      TODAY,
    );
    expect(up.ok && up.file).toBe("- [ ] c\n- [ ] a\n- [ ] b\n");
  });

  it("refuses an op whose line text changed", () => {
    expect(
      applyOp(file, { kind: "toggle", line: 1, raw: "- [ ] old" }, TODAY),
    ).toEqual({ ok: false, error: "stale" });
    expect(
      applyOp(
        file,
        {
          kind: "move",
          line: 1,
          raw: "- [ ] a @JARVIS 2026-09-20",
          toLine: 2,
          toRaw: "- [ ] gone",
        },
        TODAY,
      ),
    ).toEqual({ ok: false, error: "stale" });
  });

  it("refuses an op that points at a non-task line", () => {
    expect(
      applyOp(file, { kind: "delete", line: 0, raw: "# Todo" }, TODAY),
    ).toEqual({ ok: false, error: "stale" });
  });

  it("keeps CRLF endings", () => {
    const crlf = "- [ ] a\r\n- [ ] b\r\n";
    const r = applyOp(crlf, { kind: "toggle", line: 1, raw: "- [ ] b" }, TODAY);
    expect(r.ok && r.file).toBe("- [ ] a\r\n- [x] b\r\n");
  });
});

describe("createTodoStore", () => {
  const memory = (initial: string) => {
    let file = initial;
    return {
      read: async () => file,
      write: async (next: string) => {
        await new Promise((r) => setTimeout(r, 5)); // widen the race window
        file = next;
      },
      get: () => file,
    };
  };

  it("runs concurrent ops one after another so neither write is lost", async () => {
    const io = memory("- [ ] a\n- [ ] b\n");
    const store = createTodoStore(io, () => TODAY);
    const [r1, r2] = await Promise.all([
      store.apply({ kind: "toggle", line: 0, raw: "- [ ] a" }),
      store.apply({ kind: "toggle", line: 1, raw: "- [ ] b" }),
    ]);
    expect([r1, r2]).toEqual([{ ok: true }, { ok: true }]);
    expect(io.get()).toBe("- [x] a\n- [x] b\n");
  });

  it("returns a refusal without writing", async () => {
    const io = memory("- [ ] a\n");
    const store = createTodoStore(io, () => TODAY);
    expect(
      await store.apply({ kind: "delete", line: 0, raw: "- [ ] z" }),
    ).toEqual({
      ok: false,
      error: "stale",
    });
    expect(io.get()).toBe("- [ ] a\n");
  });

  it("fails an add when the read fails, and never writes", async () => {
    let wrote = false;
    const store = createTodoStore(
      {
        read: () =>
          Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" })),
        write: async () => {
          wrote = true;
        },
      },
      () => TODAY,
    );
    await expect(
      store.apply({ kind: "add", text: "a", project: null }),
    ).rejects.toThrow("busy");
    expect(wrote).toBe(false);
  });

  it("keeps serving ops after one fails", async () => {
    let fail = true;
    const io = memory("- [ ] a\n");
    const store = createTodoStore(
      {
        read: () => (fail ? Promise.reject(new Error("busy")) : io.read()),
        write: io.write,
      },
      () => TODAY,
    );
    await expect(
      store.apply({ kind: "toggle", line: 0, raw: "- [ ] a" }),
    ).rejects.toThrow("busy");
    fail = false;
    expect(
      await store.apply({ kind: "toggle", line: 0, raw: "- [ ] a" }),
    ).toEqual({ ok: true });
  });

  it("list parses the current file", async () => {
    const store = createTodoStore(memory("- [ ] a\n"), () => TODAY);
    expect((await store.list()).todos).toHaveLength(1);
  });
});

describe("BOM", () => {
  it("reads the first task of a file saved with a byte order mark", () => {
    const list = parseTodos(
      String.fromCharCode(0xfeff) + "- [ ] a 2026-09-20\n",
    );
    expect(list.todos.map((t) => t.text)).toEqual(["a"]);
    expect(list.malformed).toEqual([]);
  });
});

describe("fileTodoIO", () => {
  it("reads a missing file as empty, and reads back what it wrote", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "todos-"));
    const io = fileTodoIO(path.join(dir, "TODO.md"));
    expect(await io.read()).toBe("");
    await io.write("- [ ] a\n");
    expect(await io.read()).toBe("- [ ] a\n");
    await fs.rm(dir, { recursive: true });
  });

  it("throws any other read error, so an add cannot overwrite the list", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "todos-"));
    // a directory named TODO.md: EISDIR, not ENOENT
    await fs.mkdir(path.join(dir, "TODO.md"));
    await expect(
      fileTodoIO(path.join(dir, "TODO.md")).read(),
    ).rejects.toThrow();
    await fs.rm(dir, { recursive: true });
  });

  async function withList(
    run: (dir: string, todosPath: string) => Promise<void>,
  ): Promise<void> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "todos-"));
    const todosPath = path.join(dir, "TODO.md");
    try {
      await run(dir, todosPath);
    } finally {
      await fs.rm(dir, { recursive: true });
    }
  }

  const refusal = (code: string) => Object.assign(new Error("busy"), { code });

  it("leaves no temp file after a write", () =>
    withList(async (dir, todosPath) => {
      const io = fileTodoIO(todosPath);
      await io.write("- [ ] a\n");
      await io.write("- [ ] b\n");
      expect(await fs.readdir(dir)).toEqual(["TODO.md"]);
      expect(await io.read()).toBe("- [ ] b\n");
    }));

  it("writes beside the list and renames over it", () =>
    withList(async (dir, todosPath) => {
      await fs.writeFile(todosPath, "old\n");
      let atRename = "";
      const rename = vi.fn(async (from: string, to: string) => {
        atRename = await fs.readFile(to, "utf8");
        await fs.rename(from, to);
      });
      await fileTodoIO(todosPath, rename).write("new\n");
      expect(rename).toHaveBeenCalledTimes(1);
      const [from, to] = rename.mock.calls[0];
      expect(from).toMatch(/TODO\.md\..+\.tmp$/);
      expect(path.dirname(from)).toBe(dir);
      expect(to).toBe(todosPath);
      expect(atRename).toBe("old\n");
    }));

  it.each(["EPERM", "EBUSY", "EACCES"])(
    "tries again when Windows refuses the rename with %s",
    (code) =>
      withList(async (_dir, todosPath) => {
        const rename = vi.fn(fs.rename).mockRejectedValueOnce(refusal(code));
        await fileTodoIO(todosPath, rename).write("new\n");
        expect(rename).toHaveBeenCalledTimes(2);
        expect(await fs.readFile(todosPath, "utf8")).toBe("new\n");
      }),
  );

  it("keeps the old list when the rename keeps failing", () =>
    withList(async (dir, todosPath) => {
      await fs.writeFile(todosPath, "old\n");
      const rename = vi.fn().mockRejectedValue(refusal("EPERM"));
      await expect(
        fileTodoIO(todosPath, rename).write("new\n"),
      ).rejects.toThrow("busy");
      expect(rename).toHaveBeenCalledTimes(5);
      expect(await fs.readFile(todosPath, "utf8")).toBe("old\n");
      expect(await fs.readdir(dir)).toEqual(["TODO.md"]);
    }));

  it("does not retry another error", () =>
    withList(async (dir, todosPath) => {
      const rename = vi.fn().mockRejectedValue(refusal("ENOSPC"));
      await expect(
        fileTodoIO(todosPath, rename).write("new\n"),
      ).rejects.toThrow("busy");
      expect(rename).toHaveBeenCalledTimes(1);
      expect(await fs.readdir(dir)).toEqual([]);
    }));

  it("keeps the write error when the temp file cannot be removed", () =>
    withList(async (_dir, todosPath) => {
      const rename = vi.fn().mockRejectedValue(refusal("ENOSPC"));
      const rm = vi.spyOn(fs, "rm").mockRejectedValueOnce(new Error("rm"));
      await expect(
        fileTodoIO(todosPath, rename).write("new\n"),
      ).rejects.toThrow("busy");
      rm.mockRestore();
    }));
});

describe("working mark", () => {
  it("reads [/] as working, and old marks as not working", () => {
    expect(parseLine("- [/] Add tab @JARVIS 2026-10-24", 0)).toMatchObject({
      done: false,
      working: true,
      text: "Add tab",
    });
    expect(parseLine("- [ ] a", 0)).toMatchObject({
      done: false,
      working: false,
    });
    expect(parseLine("- [x] a", 0)).toMatchObject({
      done: true,
      working: false,
    });
  });

  it("never lists a well-formed working line as malformed", () => {
    expect(parseTodos("- [/] a @JARVIS 2026-10-24\n").malformed).toEqual([]);
  });

  it("writes a working task as [/]", () => {
    expect(
      formatLine({
        done: false,
        working: true,
        text: "a",
        project: "JARVIS",
        title: null,
        created: "2026-10-24",
      }),
    ).toBe("- [/] a @JARVIS 2026-10-24");
  });

  it("work flips open to working and back", () => {
    const file = "- [ ] a @JARVIS 2026-09-20\n";
    const r1 = applyOp(
      file,
      { kind: "work", line: 0, raw: "- [ ] a @JARVIS 2026-09-20" },
      TODAY,
    );
    expect(r1.ok && r1.file).toBe("- [/] a @JARVIS 2026-09-20\n");
    const r2 = applyOp(
      r1.ok ? r1.file : "",
      { kind: "work", line: 0, raw: "- [/] a @JARVIS 2026-09-20" },
      TODAY,
    );
    expect(r2.ok && r2.file).toBe(file);
  });

  it("edit keeps the working mark", () => {
    const r = applyOp(
      "- [/] a @JARVIS 2026-09-20\n",
      {
        kind: "edit",
        line: 0,
        raw: "- [/] a @JARVIS 2026-09-20",
        text: "bee",
        project: "JARVIS",
      },
      TODAY,
    );
    expect(r.ok && r.file).toBe("- [/] bee @JARVIS 2026-09-20\n");
  });

  it("work refuses a done task and a stale line", () => {
    expect(
      applyOp("- [x] a\n", { kind: "work", line: 0, raw: "- [x] a" }, TODAY),
    ).toEqual({ ok: false, error: "done task" });
    expect(
      applyOp("- [ ] b\n", { kind: "work", line: 0, raw: "- [ ] a" }, TODAY),
    ).toEqual({ ok: false, error: "stale" });
  });

  it("toggle makes a working task done, and a done task open", () => {
    const r = applyOp(
      "- [/] a\n",
      { kind: "toggle", line: 0, raw: "- [/] a" },
      TODAY,
    );
    expect(r.ok && r.file).toBe("- [x] a\n");
    const back = applyOp(
      "- [x] a\n",
      { kind: "toggle", line: 0, raw: "- [x] a" },
      TODAY,
    );
    expect(back.ok && back.file).toBe("- [ ] a\n");
  });
});

describe("applyOp checks", () => {
  const A = "- [/] A @JARVIS 2026-12-01";
  const F = A + "\n  - [ ] one\n  - [x] two\n- [ ] B 2026-12-01\n  - [ ] b1\n";
  const linesOf = (r: ReturnType<typeof applyOp>) =>
    r.ok ? r.file.split("\n") : [];

  it("check ticks one check", () => {
    const r = applyOp(F, { kind: "check", line: 1, raw: "  - [ ] one" }, TODAY);
    expect(linesOf(r)[1]).toBe("  - [x] one");
  });

  it("ticking the last open check closes the task", () => {
    const r = applyOp(F, { kind: "check", line: 1, raw: "  - [ ] one" }, TODAY);
    expect(linesOf(r)[0]).toBe("- [x] A @JARVIS 2026-12-01");
  });

  it("unticking a check of a done task makes it working", () => {
    const done = "- [x] A @JARVIS 2026-12-01\n  - [x] one\n  - [x] two\n";
    const r = applyOp(
      done,
      { kind: "check", line: 2, raw: "  - [x] two" },
      TODAY,
    );
    expect(linesOf(r)[0]).toBe(A);
    expect(linesOf(r)[2]).toBe("  - [ ] two");
  });

  it("check on a changed line is stale", () => {
    expect(
      applyOp(F, { kind: "check", line: 1, raw: "  - [ ] other" }, TODAY),
    ).toEqual({ ok: false, error: "stale" });
  });

  it("check on a task line is stale", () => {
    expect(applyOp(F, { kind: "check", line: 0, raw: A }, TODAY)).toEqual({
      ok: false,
      error: "stale",
    });
  });

  it("delete removes the task's checks", () => {
    const r = applyOp(F, { kind: "delete", line: 0, raw: A }, TODAY);
    expect(r.ok && r.file).toBe("- [ ] B 2026-12-01\n  - [ ] b1\n");
  });

  it("move down lands after the target's whole block", () => {
    const r = applyOp(
      F,
      { kind: "move", line: 0, raw: A, toLine: 3, toRaw: "- [ ] B 2026-12-01" },
      TODAY,
    );
    expect(linesOf(r).slice(0, 5)).toEqual([
      "- [ ] B 2026-12-01",
      "  - [ ] b1",
      A,
      "  - [ ] one",
      "  - [x] two",
    ]);
  });

  it("move up lands before the target", () => {
    const r = applyOp(
      F,
      { kind: "move", line: 3, raw: "- [ ] B 2026-12-01", toLine: 0, toRaw: A },
      TODAY,
    );
    expect(linesOf(r).slice(0, 5)).toEqual([
      "- [ ] B 2026-12-01",
      "  - [ ] b1",
      A,
      "  - [ ] one",
      "  - [x] two",
    ]);
  });

  it("toggle closes a task with open checks", () => {
    const r = applyOp(F, { kind: "toggle", line: 0, raw: A }, TODAY);
    expect(linesOf(r).slice(0, 3)).toEqual([
      "- [x] A @JARVIS 2026-12-01",
      "  - [ ] one",
      "  - [x] two",
    ]);
  });
});

describe("unique add", () => {
  const file =
    "- [ ] Fix  the Drag @JARVIS 2026-12-01\n- [x] Old thing @JARVIS 2026-11-01\n";

  it("refuses a same-project open duplicate", () => {
    const r = applyOp(
      file,
      { kind: "add", text: "fix the drag", project: "jarvis", unique: true },
      "2026-12-07",
    );
    expect(r).toEqual({ ok: false, error: "duplicate" });
  });

  it("refuses a same-project working duplicate", () => {
    const r = applyOp(
      "- [/] Fix the drag @JARVIS 2026-12-01\n",
      { kind: "add", text: "Fix the drag", project: "JARVIS", unique: true },
      "2026-12-07",
    );
    expect(r).toEqual({ ok: false, error: "duplicate" });
  });

  it("matches null project only against null project and normalizes spaced projects", () => {
    const personal =
      "- [ ] Buy milk 2026-12-01\n- [ ] Ship @my-app 2026-12-01\n";
    expect(
      applyOp(
        personal,
        { kind: "add", text: "buy milk", project: null, unique: true },
        "2026-12-07",
      ),
    ).toEqual({ ok: false, error: "duplicate" });
    expect(
      applyOp(
        personal,
        { kind: "add", text: "buy milk", project: "JARVIS", unique: true },
        "2026-12-07",
      ).ok,
    ).toBe(true);
    expect(
      applyOp(
        personal,
        { kind: "add", text: "ship", project: "My App", unique: true },
        "2026-12-07",
      ),
    ).toEqual({ ok: false, error: "duplicate" });
  });

  it("allows a done duplicate and another project's", () => {
    expect(
      applyOp(
        file,
        { kind: "add", text: "Old thing", project: "JARVIS", unique: true },
        "2026-12-07",
      ).ok,
    ).toBe(true);
    expect(
      applyOp(
        file,
        { kind: "add", text: "Fix the drag", project: "Other", unique: true },
        "2026-12-07",
      ).ok,
    ).toBe(true);
  });

  it("without unique a duplicate is still added", () => {
    expect(
      applyOp(
        file,
        { kind: "add", text: "Fix the drag", project: "JARVIS" },
        "2026-12-07",
      ).ok,
    ).toBe(true);
  });

  it("the added line parses back as one task", () => {
    const r = applyOp(
      file,
      { kind: "add", text: "New task", project: "JARVIS", unique: true },
      "2026-12-07",
    );
    if (!r.ok) throw new Error(r.error);
    expect(parseTodos(r.file).todos.at(-1)).toMatchObject({
      text: "New task",
      project: "JARVIS",
      title: null,
      created: "2026-12-07",
    });
  });
});

describe("store.read", () => {
  it("runs after a queued apply and sees its write", async () => {
    let file = "";
    const store = createTodoStore(
      {
        read: async () => file,
        write: async (next: string) => {
          await new Promise((r) => setTimeout(r, 10));
          file = next;
        },
      },
      () => TODAY,
    );
    const applied = store.apply({
      kind: "add",
      text: "First task",
      project: "JARVIS",
    });
    const count = await store.read((list) => list.todos.length);
    expect(count).toBe(1);
    expect(await applied).toEqual({ ok: true });
  });

  it("a read error rejects without breaking the queue", async () => {
    let file = "";
    let fail = true;
    const store = createTodoStore(
      {
        read: async () => {
          if (fail) {
            fail = false;
            throw new Error("disk busy");
          }
          return file;
        },
        write: async (next: string) => {
          file = next;
        },
      },
      () => TODAY,
    );
    await expect(store.read((list) => list.todos.length)).rejects.toThrow(
      "disk busy",
    );
    expect(
      await store.apply({ kind: "add", text: "After error", project: null }),
    ).toEqual({ ok: true });
    expect(await store.read((list) => list.todos.length)).toBe(1);
  });
});

describe("titles", () => {
  const LINE = "- [ ] **Fix ring** The ring snaps @JARVIS 2026-12-24";
  const FILE = LINE + "\n- [ ] other @JARVIS 2026-12-24\n";
  const line0 = (r: ApplyResult) => (r.ok ? r.file.split("\n")[0] : r.error);

  it("reads the title apart from the text", () => {
    expect(parseLine(LINE, 0)).toMatchObject({
      title: "Fix ring",
      text: "The ring snaps",
      project: "JARVIS",
    });
  });

  it("reads a line without a title as before", () => {
    expect(parseLine("- [ ] Plain @JARVIS", 0)).toMatchObject({
      title: null,
      text: "Plain",
    });
  });

  it("toggle, work and move keep the title", () => {
    const at = { line: 0, raw: LINE };
    expect(line0(applyOp(FILE, { kind: "toggle", ...at }, "2026-12-24"))).toBe(
      LINE.replace("[ ]", "[x]"),
    );
    expect(line0(applyOp(FILE, { kind: "work", ...at }, "2026-12-24"))).toBe(
      LINE.replace("[ ]", "[/]"),
    );
    const moved = applyOp(
      FILE,
      {
        kind: "move",
        ...at,
        toLine: 1,
        toRaw: "- [ ] other @JARVIS 2026-12-24",
      },
      "2026-12-24",
    );
    expect(moved.ok && moved.file.split("\n")[1]).toBe(LINE);
  });

  it("add writes a title, cleaned", () => {
    const added = applyOp(
      "",
      {
        kind: "add",
        title: " Fix  ring ",
        text: "The ring snaps",
        project: "JARVIS",
      },
      "2026-12-24",
    );
    expect(line0(added)).toBe(LINE);
  });

  it("edit without a title keeps it, null or blank removes it, a new one replaces it", () => {
    const edit = (title?: string | null) =>
      line0(
        applyOp(
          FILE,
          {
            kind: "edit",
            line: 0,
            raw: LINE,
            text: "New text",
            project: "JARVIS",
            ...(title === undefined ? {} : { title }),
          },
          "2026-12-24",
        ),
      );
    expect(edit()).toBe("- [ ] **Fix ring** New text @JARVIS 2026-12-24");
    expect(edit(null)).toBe("- [ ] New text @JARVIS 2026-12-24");
    expect(edit("  ")).toBe("- [ ] New text @JARVIS 2026-12-24");
    expect(edit("Ring")).toBe("- [ ] **Ring** New text @JARVIS 2026-12-24");
  });

  it("an edit of the text keeps a title over 60 characters", () => {
    const raw = `- [ ] **${"x".repeat(80)}** a @JARVIS`;
    const edited = applyOp(
      raw + "\n",
      { kind: "edit", line: 0, raw, text: "b", project: "JARVIS" },
      "2026-12-24",
    );
    expect(line0(edited)).toBe(`- [ ] **${"x".repeat(80)}** b @JARVIS`);
  });

  it("refuses a bad title and a title inside the text", () => {
    const add = (title: string | null, text: string) =>
      applyOp("", { kind: "add", title, text, project: null }, "2026-12-24");
    expect(add("x".repeat(61), "a")).toEqual({
      ok: false,
      error: "a title must be 1 to 60 characters",
    });
    expect(add("a*b", "a")).toEqual({
      ok: false,
      error: "a title cannot contain *",
    });
    expect(add(null, "**T** a")).toEqual({ ok: false, error: TITLE_IN_TEXT });
  });

  it("a duplicate is found by text alone", () => {
    const added = applyOp(
      FILE,
      {
        kind: "add",
        title: "Other",
        text: "the ring snaps",
        project: "JARVIS",
        unique: true,
      },
      "2026-12-24",
    );
    expect(added).toEqual({ ok: false, error: "duplicate" });
  });

  it("reads a title in a CRLF file with a byte order mark", () => {
    expect(parseTodos("\uFEFF" + LINE + "\r\n").todos[0].title).toBe(
      "Fix ring",
    );
  });
});

describe("store.giveTitle", () => {
  const memory = (file: string) => {
    const io = {
      file,
      read: async () => io.file,
      write: async (next: string) => {
        await new Promise((r) => setTimeout(r, 5));
        io.file = next;
      },
    };
    return { io, store: createTodoStore(io, () => TODAY) };
  };

  it("titles the last untitled match and says which line changed", async () => {
    const line = "- [/] Fix the ring @My-App 2026-09-27";
    const { io, store } = memory(`${line}\n${line}\n- [ ] Other\n`);
    const titled = "- [/] **Ring** Fix the ring @My-App 2026-09-27";
    expect(
      await store.giveTitle({
        text: " Fix  the ring ",
        project: "My App",
        title: "Ring",
      }),
    ).toEqual({ line: 1, raw: line, titledRaw: titled });
    expect(io.file).toBe(`${line}\n${titled}\n- [ ] Other\n`);
  });

  it("titles a Personal task and keeps Windows line endings", async () => {
    const { io, store } = memory("- [ ] Buy milk\r\n- [ ] Other\r\n");
    await store.giveTitle({ text: "Buy milk", project: null, title: "Milk" });
    expect(io.file).toBe("- [ ] **Milk** Buy milk\r\n- [ ] Other\r\n");
  });

  it("writes nothing without a match or with a bad title", async () => {
    const file = "- [ ] **Own** Fix the ring @JARVIS\n- [ ] Buy milk\n";
    const { io, store } = memory(file);
    const give = (text: string, project: string | null, title: string) =>
      store.giveTitle({ text, project, title });
    expect(await give("Fix the ring", "JARVIS", "New")).toBeNull();
    expect(await give("Buy milk", "JARVIS", "Milk")).toBeNull();
    expect(await give("Buy milk", null, "Mi*lk")).toBeNull();
    expect(io.file).toBe(file);
  });

  it("keeps an op sent at the same moment", async () => {
    const { io, store } = memory("- [ ] Buy milk\n");
    await Promise.all([
      store.apply({ kind: "add", text: "Second", project: null }),
      store.giveTitle({ text: "Buy milk", project: null, title: "Milk" }),
    ]);
    expect(io.file).toBe(`- [ ] **Milk** Buy milk\n- [ ] Second ${TODAY}\n`);
  });
});

describe("rewriteText", () => {
  const memory = (file: string) => {
    const io = {
      file,
      writes: 0,
      read: async () => io.file,
      write: async (next: string) => {
        await new Promise((r) => setTimeout(r, 5));
        io.writes += 1;
        io.file = next;
      },
    };
    return { io, store: createTodoStore(io, () => TODAY) };
  };

  it("keeps the title, project, date, checks and CRLF", async () => {
    const { io, store } = memory(
      "- [ ] **T** old @JARVIS 2026-12-01\r\n  - [ ] check\r\n",
    );
    const res = await store.rewriteText({
      project: "JARVIS",
      oldText: "old",
      text: "new",
    });
    expect(res).toEqual({
      status: "saved",
      title: "T",
      line: 0,
      raw: "- [ ] **T** old @JARVIS 2026-12-01",
      newRaw: "- [ ] **T** new @JARVIS 2026-12-01",
    });
    expect(io.file).toBe(
      "- [ ] **T** new @JARVIS 2026-12-01\r\n  - [ ] check\r\n",
    );
  });

  it("changes only the newest of two identical lines", async () => {
    const line = "- [ ] old @JARVIS 2026-12-01";
    const { io, store } = memory(`${line}\n${line}\n`);
    const res = await store.rewriteText({
      project: "JARVIS",
      oldText: "old",
      text: "new",
    });
    expect(res).toMatchObject({ status: "saved", title: null, line: 1 });
    expect(io.file).toBe(`${line}\n- [ ] new @JARVIS 2026-12-01\n`);
  });

  it("leaves a line that is gone, edited, done or working", async () => {
    const cases = [
      "- [ ] other @JARVIS 2026-12-01\n",
      "- [ ] old edited @JARVIS 2026-12-01\n",
      "- [x] old @JARVIS 2026-12-01\n",
      "- [/] old @JARVIS 2026-12-01\n",
    ];
    for (const file of cases) {
      const { io, store } = memory(file);
      expect(
        await store.rewriteText({
          project: "JARVIS",
          oldText: "old",
          text: "new",
        }),
      ).toEqual({ status: "gone" });
      expect(io.writes).toBe(0);
      expect(io.file).toBe(file);
    }
  });

  it("refuses a text the line cannot hold", async () => {
    const file = "- [ ] old @JARVIS 2026-12-01\n";
    const { io, store } = memory(file);
    const res = await store.rewriteText({
      project: "JARVIS",
      oldText: "old",
      text: "x @me",
    });
    expect(res).toMatchObject({ status: "refused" });
    expect(io.writes).toBe(0);
    expect(io.file).toBe(file);
  });

  it("runs after in the same slot", async () => {
    const order: string[] = [];
    let file = "- [ ] **T** old @JARVIS 2026-12-01\n";
    const store = createTodoStore(
      {
        read: async () => file,
        write: async (next: string) => {
          await new Promise((r) => setTimeout(r, 5));
          order.push("write");
          file = next;
        },
      },
      () => TODAY,
    );

    const p1 = store.rewriteText(
      { project: "JARVIS", oldText: "old", text: "new" },
      (list, title) => {
        order.push("after-start");
        expect(title).toBe("T");
        expect(list.todos[0].text).toBe("new");
        order.push("after-end");
      },
    );
    const p2 = store.read((list) => {
      order.push("next");
      return list.todos[0].text;
    });

    expect(await p1).toMatchObject({ status: "saved", title: "T" });
    expect(await p2).toBe("new");
    expect(order).toEqual(["write", "after-start", "after-end", "next"]);

    const errSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const throwing = await store.rewriteText(
      { project: "JARVIS", oldText: "new", text: "newer" },
      () => {
        throw new Error("boom");
      },
    );
    expect(throwing).toMatchObject({ status: "saved", title: "T" });
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it("finds a project whose name has a space", async () => {
    const { io, store } = memory("- [ ] old @My-App 2026-12-01\n");
    const res = await store.rewriteText({
      project: "My App",
      oldText: "old",
      text: "new",
    });
    expect(res).toMatchObject({ status: "saved", title: null });
    expect(io.file).toBe("- [ ] new @My-App 2026-12-01\n");
  });
});
