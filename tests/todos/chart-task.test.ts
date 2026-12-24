import { describe, it, expect } from "vitest";
import { parseTodos } from "../../src/main/todos";
import { chartTask } from "../../src/renderer/todos/chart-task";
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

describe("chartTask", () => {
  it("finds the project's task, ignoring case and spaces", () => {
    expect(
      chartTask(todo("- [ ] fix  the Ring snap @My-App"), chart)?.size,
    ).toBe("low");
  });

  it("is undefined for a Personal task and another project", () => {
    expect(chartTask(todo("- [ ] Fix the ring snap"), chart)).toBeUndefined();
    expect(
      chartTask(todo("- [ ] Fix the ring snap @Other"), chart),
    ).toBeUndefined();
  });
});
