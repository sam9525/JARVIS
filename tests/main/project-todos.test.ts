import { describe, expect, it } from "vitest";
import { projectOpenTodos } from "../../src/main/project-todos";
import { parseTodos } from "../../src/main/todos";

describe("projectOpenTodos", () => {
  it("keeps only the undone tasks of a workspace, spaces and case aside", () => {
    const { todos } = parseTodos(
      [
        "- [ ] Mine @my-app 2026-12-01",
        "- [x] Done @My-App 2026-12-01",
        "- [ ] Theirs @Other 2026-12-01",
        "- [ ] Personal 2026-12-01",
        "",
      ].join("\n"),
    );
    expect(projectOpenTodos("My App", todos).map((t) => t.text)).toEqual([
      "Mine",
    ]);
  });
});
