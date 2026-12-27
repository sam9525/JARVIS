import { describe, expect, it } from "vitest";
import { checkTaskText } from "../../src/main/task-text-check";
import { TITLE_IN_TEXT } from "../../src/shared/task-text";

describe("checkTaskText", () => {
  it("cleans whitespace and accepts text up to 1000 characters", () => {
    expect(checkTaskText("  a \n b ")).toEqual({ ok: true, value: "a b" });
    const exact = "x".repeat(1000);
    expect(checkTaskText(exact)).toEqual({ ok: true, value: exact });
  });

  it("refuses non-string, empty, over-long, titled, and trailing project or date text", () => {
    expect(checkTaskText(5)).toEqual({
      ok: false,
      error: "text must be a string",
    });
    expect(checkTaskText("  ")).toEqual({
      ok: false,
      error: "empty task",
    });
    expect(checkTaskText("x".repeat(1001))).toEqual({
      ok: false,
      error: "task text is over 1000 characters",
    });
    expect(checkTaskText("**T** x")).toEqual({
      ok: false,
      error: TITLE_IN_TEXT,
    });
    expect(checkTaskText("x @me")).toEqual({
      ok: false,
      error: "leave out the @project and the date; the app adds them",
    });
    expect(checkTaskText("x 2026-12-01")).toEqual({
      ok: false,
      error: "leave out the @project and the date; the app adds them",
    });
  });
});
