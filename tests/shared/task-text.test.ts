import { describe, it, expect } from "vitest";
import { cleanText, normalizeTaskText } from "../../src/shared/task-text";

describe("task text", () => {
  it("exports cleanText and normalizeTaskText", () => {
    expect(cleanText("  Fix \n the\tDrag  ")).toBe("Fix the Drag");
    expect(normalizeTaskText("  Fix \n the\tDrag  ")).toBe("fix the drag");
  });
});
