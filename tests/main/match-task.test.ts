import { describe, expect, it } from "vitest";
import { parseTodos } from "../../src/main/todos";
import { matchTask } from "../../src/main/match-task";

describe("matchTask", () => {
  it("matches a unique task prefix case-insensitively and returns its full text", () => {
    const tasks = parseTodos(
      "- [ ] Fix the ring snap on resize @JARVIS 2026-12-01\n- [ ] Paint the header @JARVIS 2026-12-02\n",
    ).todos;

    expect(matchTask("  fix   the ring ", tasks)).toEqual({
      ok: true,
      text: "Fix the ring snap on resize",
    });
  });

  it("prefers an exact match over a longer prefix and reports ambiguous prefixes", () => {
    const tasks = parseTodos(
      "- [ ] Fix the ring @JARVIS 2026-12-01\n- [ ] Fix the ring snap @JARVIS 2026-12-02\n",
    ).todos;

    expect(matchTask("Fix the ring", tasks)).toEqual({
      ok: true,
      text: "Fix the ring",
    });
    expect(matchTask("Fix the", tasks)).toEqual({
      ok: false,
      error: '"Fix the" matches 2 tasks; use more of its text',
    });
  });

  it("counts two identical lines as one task", () => {
    const tasks = parseTodos(
      "- [ ] Fix the ring @JARVIS 2026-12-01\n- [ ] fix  the  ring @JARVIS 2026-12-02\n",
    ).todos;

    expect(matchTask("fix the", tasks)).toEqual({
      ok: true,
      text: "Fix the ring",
    });
  });

  it("refuses unknown prefixes and non-string or blank input", () => {
    const tasks = parseTodos("- [ ] Fix the ring @JARVIS 2026-12-01\n").todos;

    expect(matchTask("Paint", tasks)).toEqual({
      ok: false,
      error: 'no open task starts with "Paint"',
    });
    expect(matchTask("", tasks)).toEqual({
      ok: false,
      error: "task must be the start of a task's text",
    });
    expect(matchTask("   \n\t ", tasks)).toEqual({
      ok: false,
      error: "task must be the start of a task's text",
    });
    expect(matchTask(null, tasks)).toEqual({
      ok: false,
      error: "task must be the start of a task's text",
    });
    expect(matchTask(42, tasks)).toEqual({
      ok: false,
      error: "task must be the start of a task's text",
    });
  });

  it("ignores a title copied in front of the text", () => {
    const tasks = parseTodos(
      "- [ ] **Fix ring** The ring snaps @JARVIS\n",
    ).todos;

    expect(matchTask("  **Fix ring** The ring", tasks)).toEqual({
      ok: true,
      text: "The ring snaps",
    });
  });
});
