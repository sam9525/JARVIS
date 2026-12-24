import { describe, expect, it } from "vitest";
import { parseTodos } from "../../src/main/todos";
import { startOrder } from "../../src/main/start-order";
import type { ProjectChart } from "../../src/shared/types";

function makeChart(links: ProjectChart["links"]): ProjectChart {
  return {
    groups: [
      { label: "a", reason: "Group a" },
      { label: "b", reason: "Group b" },
      { label: "c", reason: "Group c" },
      { label: "d", reason: "Group d" },
    ],
    tasks: [
      { text: "Task A", title: "A", size: "low", group: "a" },
      { text: "Task B", title: "B", size: "low", group: "b" },
      { text: "Task C", title: "C", size: "low", group: "c" },
      { text: "Task D", title: "D", size: "low", group: "d" },
    ],
    links,
  };
}

const FOUR_OPEN = parseTodos(
  [
    "- [ ] Task A @JARVIS 2026-12-01",
    "- [ ] Task B @JARVIS 2026-12-01",
    "- [ ] Task C @JARVIS 2026-12-01",
    "- [ ] Task D @JARVIS 2026-12-01",
  ].join("\n"),
).todos;

describe("startOrder", () => {
  it("lists starts now, waits for earlier linked group, and waits for a free tab", () => {
    const chart = makeChart([
      { from: "Task B", to: "Task A", kind: "same-code", why: "shared file" },
    ]);

    expect(startOrder(chart, 1, FOUR_OPEN)).toBe(
      [
        "1 a: starts now",
        "2 b: waits for a",
        "3 c: starts now",
        "4 d: waits for a free tab",
      ].join("\n"),
    );
  });

  it("still starts the first group when freeTabs is 0 or negative", () => {
    const chart = makeChart([
      { from: "Task A", to: "Task B", kind: "same-code", why: "shared file" },
    ]);
    const expected = [
      "1 a: starts now",
      "2 b: waits for a",
      "3 c: waits for a free tab",
      "4 d: waits for a free tab",
    ].join("\n");

    expect(startOrder(chart, 0, FOUR_OPEN)).toBe(expected);
    expect(startOrder(chart, -2, FOUR_OPEN)).toBe(expected);
  });

  it("lists all earlier groups a group waits for in group order", () => {
    const chart = makeChart([
      { from: "Task A", to: "Task B", kind: "same-code", why: "shared" },
      { from: "Task C", to: "Task B", kind: "same-code", why: "shared" },
      { from: "Task A", to: "Task C", kind: "waits", why: "needs A" },
    ]);

    expect(startOrder(chart, 1, FOUR_OPEN)).toBe(
      [
        "1 a: starts now",
        "2 b: waits for a",
        "3 c: waits for a, b",
        "4 d: starts now",
      ].join("\n"),
    );
  });

  it("appends open tasks left out of the chart, once each, truncated to 80 chars, skipping working tasks", () => {
    const chart = makeChart([
      { from: "Task A", to: "Task B", kind: "same-code", why: "shared" },
    ]);
    const longTask = "L".repeat(95);
    const open = parseTodos(
      [
        "- [ ] Task A @JARVIS 2026-12-01",
        "- [ ] Task B @JARVIS 2026-12-01",
        "- [ ] Task C @JARVIS 2026-12-01",
        "- [ ] Task D @JARVIS 2026-12-01",
        "- [ ] Short extra task @JARVIS 2026-12-02",
        "- [ ] short  extra task @JARVIS 2026-12-03",
        `- [ ] ${longTask} @JARVIS 2026-12-02`,
        "- [/] Currently working task @JARVIS 2026-12-02",
      ].join("\n"),
    ).todos;

    expect(startOrder(chart, 1, open)).toBe(
      [
        "1 a: starts now",
        "2 b: waits for a",
        "3 c: starts now",
        "4 d: waits for a free tab",
        `Left out: Short extra task; ${"L".repeat(79)}…`,
      ].join("\n"),
    );
  });
});
