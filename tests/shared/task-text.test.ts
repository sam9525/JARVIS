import { describe, it, expect } from "vitest";
import {
  cleanText,
  normalizeTaskText,
  splitTitle,
} from "../../src/shared/task-text";

describe("task text", () => {
  it("joins whitespace, and ignores case only when it compares", () => {
    expect(cleanText("  Fix \n the\tDrag  ")).toBe("Fix the Drag");
    expect(normalizeTaskText("  Fix \n the\tDrag  ")).toBe("fix the drag");
  });
});

describe("splitTitle", () => {
  it("splits a leading bold title from the text", () => {
    expect(splitTitle("**Fix ring** The ring snaps")).toEqual({
      title: "Fix ring",
      text: "The ring snaps",
    });
  });
  it.each([
    "Fix **this** now",
    "**Only a title**",
    "**   ** Do it",
    "**a*b** Do it",
    "**Fix**now",
  ])("leaves %s as text", (t) =>
    expect(splitTitle(t)).toEqual({ title: null, text: t }),
  );
  it("sets no length limit on reading", () => {
    expect(splitTitle(`**${"x".repeat(80)}** y`).title).toHaveLength(80);
  });
});
