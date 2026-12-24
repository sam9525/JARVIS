import { describe, it, expect } from "vitest";
import { layoutChart } from "../../src/renderer/todos/chart-layout";
import type { ProjectChart, Todo } from "../../src/shared/types";

const todo = (line: number, text: string, working = false): Todo => ({
  line,
  raw: `- [${working ? "/" : " "}] ${text} @JARVIS`,
  done: false,
  working,
  text,
  project: "JARVIS",
  title: null,
  created: null,
  checks: [],
});

describe("layoutChart", () => {
  it("orders chart groups with numbers, then On their own, then New, omitting empty heads", () => {
    const todos = [
      todo(1, "New task"),
      todo(2, "Solo task"),
      todo(3, "Second in group one"),
      todo(4, "First in group one"),
      todo(5, "In group three"),
    ];
    const chart: ProjectChart = {
      groups: [
        { label: "first", reason: "Bug fix first" },
        { label: "empty", reason: "All done now" },
        { label: "third", reason: "After first" },
      ],
      tasks: [
        {
          text: "First in group one",
          title: "One A",
          size: "low",
          group: "first",
        },
        {
          text: "Second in group one",
          title: "One B",
          size: "mid",
          group: "first",
        },
        {
          text: "In group three",
          title: "Three A",
          size: "hard",
          group: "third",
        },
        {
          text: "Solo task",
          title: "Solo",
          size: "low",
          group: null,
        },
      ],
      links: [],
    };

    const result = layoutChart(todos, chart);

    expect(
      result.rows.map((r) =>
        r.kind === "head"
          ? [r.kind, r.number, r.label, r.reason, r.y, r.height]
          : [r.kind, r.title, r.size, r.y, r.height],
      ),
    ).toEqual([
      ["head", 1, "first", "Bug fix first", 0, 42],
      ["task", "One A", "low", 42, 26],
      ["task", "One B", "mid", 68, 26],
      ["head", 2, "third", "After first", 94, 42],
      ["task", "Three A", "hard", 136, 26],
      ["head", null, "On their own", "No group; any order", 162, 42],
      ["task", "Solo", "low", 204, 26],
      ["head", null, "New", "Added after the last sizing", 230, 42],
      ["task", "New task", null, 272, 26],
    ]);
    expect(result.height).toBe(298);
    expect(result.lines).toEqual([]);
    expect(result.lanes).toBe(0);
  });

  it("places unmatched tasks under New and matches text ignoring case and extra spaces", () => {
    const todos = [todo(1, "  fix   THE   ring  "), todo(2, "Brand new work")];
    const chart: ProjectChart = {
      groups: [{ label: "ring", reason: "Ring fixes" }],
      tasks: [
        {
          text: "Fix the ring",
          title: "Ring snap",
          size: "mid",
          group: "ring",
        },
      ],
      links: [],
    };

    const result = layoutChart(todos, chart);
    const taskRows = result.rows.filter((r) => r.kind === "task");
    expect(taskRows.map((r) => [r.title, r.size])).toEqual([
      ["Ring snap", "mid"],
      ["Brand new work", null],
    ]);

    const heads = result.rows.filter((r) => r.kind === "head");
    expect(heads.map((h) => [h.number, h.label, h.reason])).toEqual([
      [1, "ring", "Ring fixes"],
      [null, "New", "Added after the last sizing"],
    ]);
  });

  it("handles an undefined chart by putting all tasks under New, or empty for no tasks", () => {
    expect(layoutChart([], undefined)).toEqual({
      rows: [],
      lines: [],
      height: 0,
      lanes: 0,
    });

    const result = layoutChart([todo(1, "Untracked")], undefined);
    expect(
      result.rows.map((r) =>
        r.kind === "head"
          ? [r.kind, r.number, r.label, r.y, r.height]
          : [r.kind, r.title, r.size, r.y, r.height],
      ),
    ).toEqual([
      ["head", null, "New", 0, 42],
      ["task", "Untracked", null, 42, 26],
    ]);
    expect(result.height).toBe(68);
  });

  it("gives two identical task lines different keys and links to the first row", () => {
    const todos = [
      todo(1, "Repeat me"),
      todo(2, "Repeat me"),
      todo(3, "Follow up"),
    ];
    const chart: ProjectChart = {
      groups: [{ label: "g", reason: "Together" }],
      tasks: [
        { text: "Repeat me", title: "Repeat", size: "low", group: "g" },
        { text: "Follow up", title: "Follow", size: "mid", group: "g" },
      ],
      links: [
        {
          from: "Repeat me",
          to: "Follow up",
          kind: "waits",
          why: "Follow waits for repeat",
        },
      ],
    };

    const result = layoutChart(todos, chart);
    const taskRows = result.rows.filter((r) => r.kind === "task");
    expect(taskRows).toHaveLength(3);
    expect(taskRows[0].key).not.toBe(taskRows[1].key);
    expect(result.lines).toEqual([
      {
        from: 1,
        to: 3,
        kind: "waits",
        why: "Follow waits for repeat",
        lane: 0,
      },
    ]);
    expect(result.lanes).toBe(1);
  });

  it("drops links whose task is missing from todos while keeping the other rows", () => {
    const todos = [todo(1, "Present A"), todo(2, "Present B")];
    const chart: ProjectChart = {
      groups: [{ label: "g", reason: "Shared" }],
      tasks: [
        { text: "Present A", title: "A", size: "low", group: "g" },
        { text: "Gone task", title: "Gone", size: "mid", group: "g" },
        { text: "Present B", title: "B", size: "hard", group: "g" },
      ],
      links: [
        {
          from: "Present A",
          to: "Gone task",
          kind: "waits",
          why: "Missing target",
        },
        {
          from: "Gone task",
          to: "Present B",
          kind: "same-code",
          why: "Missing source",
        },
      ],
    };

    const result = layoutChart(todos, chart);
    expect(
      result.rows.filter((r) => r.kind === "task").map((r) => r.title),
    ).toEqual(["A", "B"]);
    expect(result.lines).toEqual([]);
    expect(result.lanes).toBe(0);
  });

  it("keeps a row's key when a task above it goes", () => {
    const lastKey = (todos: Todo[]) =>
      layoutChart(todos, undefined).rows.at(-1)?.key;
    expect(lastKey([todo(0, "Stays")])).toBe(
      lastKey([todo(0, "Goes"), todo(1, "Stays")]),
    );
  });

  it("assigns lanes so touching or overlapping lines differ, separate ones share lane 0, and shorter lines get lower lanes", () => {
    const todos = [
      todo(1, "T0"),
      todo(2, "T1"),
      todo(3, "T2"),
      todo(4, "T3"),
      todo(5, "T4"),
      todo(6, "T5"),
    ];
    const chart: ProjectChart = {
      groups: [{ label: "g", reason: "All" }],
      tasks: todos.map((t) => ({
        text: t.text,
        title: t.text,
        size: "low" as const,
        group: "g",
      })),
      // Row indexes: head=0, T0=1, T1=2, T2=3, T3=4, T4=5, T5=6
      links: [
        // Long span [1..4] overlaps [2..3] and touches [4..5]
        { from: "T0", to: "T3", kind: "waits", why: "long" },
        // Shorter inner span [2..3] -> gets lane 0
        { from: "T1", to: "T2", kind: "same-code", why: "short-inner" },
        // [4..5] touches [1..4] and is separate from [2..3]
        { from: "T3", to: "T4", kind: "same-code", why: "touch-end" },
        // [5..6] touches [4..5] and is separate from [1..4]
        { from: "T4", to: "T5", kind: "waits", why: "touch-last" },
      ],
    };

    const result = layoutChart(todos, chart);
    const byWhy = new Map(result.lines.map((l) => [l.why, l]));

    // Shorter [2..3] gets lane 0; longer [1..4] gets lane 1
    expect(byWhy.get("short-inner")?.lane).toBe(0);
    expect(byWhy.get("long")?.lane).toBe(1);
    // [4..5] is separate from [2..3] so shares lane 0, and touches [1..4] (lane 1) so differs from it
    expect(byWhy.get("touch-end")?.lane).toBe(0);
    // [5..6] touches [4..5] (lane 0), so gets lane 1
    expect(byWhy.get("touch-last")?.lane).toBe(1);
    expect(result.lanes).toBe(2);
  });
});
