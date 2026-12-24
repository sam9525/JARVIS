import { describe, it, expect } from "vitest";
import { cleanText, normalizeTaskText } from "../../src/shared/task-text";

describe("task text", () => {
  it("joins whitespace, and ignores case only when it compares", () => {
    expect(cleanText("  Fix \n the\tDrag  ")).toBe("Fix the Drag");
    expect(normalizeTaskText("  Fix \n the\tDrag  ")).toBe("fix the drag");
  });
});
