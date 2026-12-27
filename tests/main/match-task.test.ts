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
      error:
        'no open task starts with "Paint"; if the line was rewritten, use its title',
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

  describe("title fallback", () => {
    const tasks = parseTodos(
      [
        "- [ ] **Fix ring** src/ring.ts:12 snaps on resize @JARVIS",
        "- [ ] **Header** Fix ring colour @JARVIS",
        "- [ ] **Twin** one @JARVIS",
        "- [ ] **Twin** two @JARVIS",
      ].join("\n"),
    ).todos;

    it.each(["Fix  RING", "**Fix ring**", "**Fix ring** the old words"])(
      "matches %s by title when no text starts with it",
      (start) => {
        expect(matchTask(start, [tasks[0]])).toEqual({
          ok: true,
          text: "src/ring.ts:12 snaps on resize",
        });
      },
    );

    it("prefers a text match over a title match", () => {
      expect(matchTask("Fix ring", tasks)).toEqual({
        ok: true,
        text: "Fix ring colour",
      });
    });

    it("finds a title whose task shares its text with another line", () => {
      const twins = parseTodos(
        ["- [ ] **A** x @JARVIS", "- [ ] **B** x @JARVIS"].join("\n"),
      ).todos;
      expect(matchTask("B", twins)).toEqual({ ok: true, text: "x" });
    });

    it("refuses a title two tasks share", () => {
      expect(matchTask("Twin", tasks)).toEqual({
        ok: false,
        error: '"Twin" is the title of 2 tasks; use the start of the text',
      });
    });

    it("says a rewritten line can be found by its title", () => {
      expect(matchTask("Paint", tasks)).toEqual({
        ok: false,
        error:
          'no open task starts with "Paint"; if the line was rewritten, use its title',
      });
    });

    it("ignores done tasks and counts duplicate lines once on title fallback", () => {
      const list = parseTodos(
        [
          "- [x] **Done one** already finished @JARVIS",
          "- [ ] **Fix ring** same text @JARVIS 2026-12-01",
          "- [ ] **Fix ring** same  text @JARVIS 2026-12-02",
        ].join("\n"),
      ).todos;

      expect(matchTask("Done one", list)).toEqual({
        ok: false,
        error:
          'no open task starts with "Done one"; if the line was rewritten, use its title',
      });
      expect(matchTask("Fix ring", list)).toEqual({
        ok: true,
        text: "same text",
      });
    });
  });
});
