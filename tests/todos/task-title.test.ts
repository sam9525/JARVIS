import { describe, it, expect } from "vitest";
import { parseTodos } from "../../src/main/todos";
import { taskTitle } from "../../src/renderer/todos/task-title";
import type { TodoChart } from "../../src/shared/types";

const chart: TodoChart = {
  "my-app": {
    groups: [],
    tasks: [
      {
        text: "Fix the ring snap",
        title: "Ring snap",
        size: "low",
        group: null,
      },
    ],
    links: [],
  },
};
const todo = (line: string) => parseTodos(`${line}\n`).todos[0];

describe("taskTitle", () => {
  it("prefers the line's own title to the chart's", () => {
    expect(
      taskTitle(todo("- [ ] **Own** Fix the ring snap @My-App"), chart),
    ).toBe("Own");
  });

  it("takes the chart title for an untitled line, ignoring case and spaces", () => {
    expect(taskTitle(todo("- [ ] fix  the Ring snap @My-App"), chart)).toBe(
      "Ring snap",
    );
  });

  it("is null for a Personal task and for a text the chart lacks", () => {
    expect(taskTitle(todo("- [ ] Fix the ring snap"), chart)).toBeNull();
    expect(taskTitle(todo("- [ ] Fix the bezel @My-App"), chart)).toBeNull();
    expect(taskTitle(todo("- [ ] Fix the ring snap @Other"), chart)).toBeNull();
  });
});
