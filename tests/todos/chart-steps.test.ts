import { describe, expect, it } from "vitest";
import { startOrder } from "../../src/main/start-order";
import { parseTodos } from "../../src/main/todos";
import {
  chartSteps,
  type ChartSteps,
} from "../../src/renderer/todos/chart-steps";
import type { ChartLink, ProjectChart } from "../../src/shared/types";

const todosOf = (...texts: string[]) =>
  parseTodos(texts.map((t) => `- [ ] ${t} @JARVIS\n`).join("")).todos;
const same = (from: string, to: string, why = "why"): ChartLink => ({
  from,
  to,
  kind: "same-code",
  why,
});
const waits = (from: string, to: string, why = "why"): ChartLink => ({
  from,
  to,
  kind: "waits",
  why,
});
/** `own` lists sized tasks with no group. Titles equal the texts. */
const chartOf = (
  groups: Record<string, string[]>,
  links: ChartLink[] = [],
  own: string[] = [],
): ProjectChart => {
  const task = (text: string, group: string | null) => ({
    text,
    title: text,
    size: "low" as const,
    group,
  });
  return {
    groups: Object.keys(groups).map((label) => ({
      label,
      reason: `why ${label}`,
    })),
    tasks: [
      ...Object.entries(groups).flatMap(([label, texts]) =>
        texts.map((t) => task(t, label)),
      ),
      ...own.map((t) => task(t, null)),
    ],
    links,
  };
};
const run = (
  groups: Record<string, string[]>,
  links: ChartLink[] = [],
  own: string[] = [],
) =>
  chartSteps(
    todosOf(...Object.values(groups).flat(), ...own),
    chartOf(groups, links, own),
  );
const at = (r: ChartSteps) =>
  r.steps.map((step) => step.map((box) => box.label));

describe("chartSteps", () => {
  it("puts a group one step after the highest group it waits for", () => {
    const r = run({ a: ["A"], b: ["B"], c: ["C"] }, [
      same("A", "B"),
      same("B", "C"),
      same("A", "C"),
    ]);
    expect(at(r)).toEqual([["a"], ["b"], ["c"]]);
    expect(r.steps[2][0].waits.map((w) => w.label)).toEqual(["a", "b"]);
    // the wait two steps back has no line
    expect(r.gaps).toEqual([
      [{ from: "group:a", to: "group:b" }],
      [{ from: "group:b", to: "group:c" }],
    ]);
  });

  it("makes the later group wait for shared code whichever way the link is written", () => {
    expect(at(run({ a: ["A"], b: ["B"] }, [same("B", "A")]))).toEqual([
      ["a"],
      ["b"],
    ]);
  });

  it("ignores a waits link that points to an earlier group", () => {
    const r = run({ a: ["A"], b: ["B"] }, [waits("B", "A")]);
    expect(r.steps).toEqual([]);
    expect(r.anyTime.map((b) => b.label)).toEqual(["a", "b"]);
    expect(r.anyTime[0].tasks[0].links).toEqual([
      { kind: "waits", role: "to", other: "B", why: "why" },
    ]);
  });

  it("keeps four steps", () => {
    expect(
      at(
        run({ a: ["A"], b: ["B"], c: ["C"], d: ["D"] }, [
          same("A", "B"),
          same("B", "C"),
          same("C", "D"),
        ]),
      ),
    ).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });

  it("joins the reasons of one pair without repeats", () => {
    const r = run({ a: ["A", "A2"], b: ["B"] }, [
      same("A", "B", "x"),
      same("A2", "B", "y"),
      same("A", "B", "x"),
    ]);
    expect(r.steps[1][0].waits).toEqual([
      { on: "group:a", label: "a", whys: ["x", "y"] },
    ]);
  });

  it("frees a group when the task it waited for is ticked", () => {
    // the chart still names A, the todos no longer do
    const r = chartSteps(
      todosOf("B"),
      chartOf({ a: ["A"], b: ["B"] }, [same("A", "B")]),
    );
    expect(r.steps).toEqual([]);
    expect(r.anyTime[0]).toMatchObject({ heading: "1. b", waits: [] });
    expect(r.anyTime[0].tasks[0].links).toEqual([]);
  });

  it("keeps a link inside one group in the tooltip only", () => {
    const r = run({ a: ["A1", "A2"] }, [waits("A1", "A2", "first")]);
    expect(r.steps).toEqual([]);
    expect(r.gaps).toEqual([]);
    expect(r.anyTime).toHaveLength(1);
    expect(r.anyTime[0].waits).toEqual([]);
    expect(r.anyTime[0].tasks[0].links).toEqual([
      { kind: "waits", role: "from", other: "A2", why: "first" },
    ]);
    expect(r.anyTime[0].tasks[1].links).toEqual([
      { kind: "waits", role: "to", other: "A1", why: "first" },
    ]);
  });

  it("numbers only the groups that show", () => {
    const r = chartSteps(
      todosOf("B", "C"),
      chartOf({ a: ["A"], b: ["B"], c: ["C"] }),
    );
    expect(r.anyTime.map((b) => b.heading)).toEqual(["1. b", "2. c"]);
  });

  it("follows chart order inside a group and matches text without case and extra spaces", () => {
    const chart: ProjectChart = {
      groups: [{ label: "Rules", reason: "shared rules" }],
      tasks: [
        { text: "first  task", title: "First", size: "low", group: "rules" },
        { text: "second task", title: "Second", size: "mid", group: "RULES" },
      ],
      links: [],
    };
    const r = chartSteps(todosOf("SECOND  TASK", "First task"), chart);
    expect(r.anyTime).toHaveLength(1);
    expect(r.anyTime[0]).toMatchObject({
      key: "group:rules",
      heading: "1. Rules",
      label: "Rules",
      reason: "shared rules",
    });
    expect(r.anyTime[0].tasks.map((t) => t.label)).toEqual(["First", "Second"]);
    expect(r.anyTime[0].tasks.map((t) => t.key)).toEqual([
      "0:first task",
      "0:second task",
    ]);
  });

  it("gives a linked task with no group a box after the groups, waiting for the group", () => {
    const r = run(
      { a: ["A"], b: ["B"] },
      [same("A", "B"), same("Solo", "A", "touches A")],
      ["Solo"],
    );
    expect(at(r)).toEqual([["a"], ["b", "Solo"]]);
    const solo = r.steps[1][1];
    expect(solo).toMatchObject({
      key: "task:solo",
      heading: null,
      label: "Solo",
      reason: null,
      waits: [{ on: "group:a", label: "a", whys: ["touches A"] }],
    });
    expect(r.gaps).toEqual([
      [
        { from: "group:a", to: "group:b" },
        { from: "group:a", to: "task:solo" },
      ],
    ]);
  });

  it("skips a waits link from a single task to a group", () => {
    const r = run({ a: ["A"] }, [waits("Solo", "A", "before")], ["Solo"]);
    expect(r.steps).toEqual([]);
    expect(r.anyTime.map((b) => b.key)).toEqual(["group:a", "task:solo"]);
    expect(r.anyTime[1]).toMatchObject({
      heading: null,
      label: "Solo",
      waits: [],
    });
    expect(r.anyTime[0].tasks[0].links).toEqual([
      { kind: "waits", role: "to", other: "Solo", why: "before" },
    ]);
    expect(r.anyTime[1].tasks[0].links).toEqual([
      { kind: "waits", role: "from", other: "A", why: "before" },
    ]);
  });

  it("makes the newer of two single tasks wait on shared code", () => {
    const r = chartSteps(
      todosOf("New", "Old"),
      chartOf({}, [same("Old", "New")], ["New", "Old"]),
    );
    expect(at(r)).toEqual([["Old"], ["New"]]);
    expect(r.steps[1][0].waits).toEqual([
      { on: "task:old", label: "Old", whys: ["why"] },
    ]);
  });

  it("skips a link that would close a circle of three", () => {
    const r = run(
      {},
      [waits("X", "Y"), waits("Y", "Z"), same("Z", "X")],
      ["X", "Y", "Z"],
    );
    expect(at(r)).toEqual([["X"], ["Y"], ["Z"]]);
    expect(r.steps[0][0].waits).toEqual([]);
  });

  it("makes a single task wait for a group on a waits link", () => {
    const r = run({ a: ["A"] }, [waits("A", "Solo", "needs it")], ["Solo"]);
    expect(at(r)).toEqual([["a"], ["Solo"]]);
    expect(r.steps[1][0].waits).toEqual([
      { on: "group:a", label: "a", whys: ["needs it"] },
    ]);
  });

  it("skips a link that would close a circle", () => {
    const r = run(
      {},
      [waits("X", "Y", "first"), same("Y", "X", "shared")],
      ["X", "Y"],
    );
    expect(at(r)).toEqual([["X"], ["Y"]]);
    expect(r.steps[0][0].waits).toEqual([]);
    expect(r.steps[1][0].waits).toEqual([
      { on: "task:x", label: "X", whys: ["first"] },
    ]);
    expect(r.steps[0][0].tasks[0].links).toEqual([
      { kind: "waits", role: "from", other: "Y", why: "first" },
      { kind: "same-code", role: "to", other: "Y", why: "shared" },
    ]);
    expect(r.steps[1][0].tasks[0].links).toEqual([
      { kind: "waits", role: "to", other: "X", why: "first" },
      { kind: "same-code", role: "from", other: "X", why: "shared" },
    ]);

    // waits still wins over same-code even when same-code is saved earlier
    const reversed = run(
      {},
      [same("Y", "X", "shared"), waits("X", "Y", "first")],
      ["X", "Y"],
    );
    expect(at(reversed)).toEqual([["X"], ["Y"]]);
  });

  it("puts sized tasks with no group and no link in own, unsized ones in fresh", () => {
    const chart: ProjectChart = {
      groups: [{ label: "a", reason: "why a" }],
      tasks: [
        { text: "A", title: "A", size: "low", group: "a" },
        { text: "Sized", title: "Sized", size: "mid", group: null },
        { text: "Orphan", title: "Orphan", size: "hard", group: "missing" },
      ],
      links: [],
    };
    const r = chartSteps(todosOf("A", "Sized", "Orphan", "Brand new"), chart);
    expect(r.steps).toEqual([]);
    expect(r.anyTime.map((b) => b.key)).toEqual(["group:a", "own"]);
    expect(r.anyTime[1]).toMatchObject({
      key: "own",
      heading: "On their own",
      label: "On their own",
      reason: null,
      waits: [],
    });
    expect(r.anyTime[1].tasks.map((t) => [t.label, t.size])).toEqual([
      ["Sized", "mid"],
      ["Orphan", "hard"],
    ]);
    expect(r.fresh).toMatchObject({
      key: "new",
      heading: "New",
      label: "New",
      reason: null,
      waits: [],
    });
    expect(r.fresh?.tasks.map((t) => [t.label, t.size])).toEqual([
      ["Brand new", null],
    ]);
  });

  it("gives identical texts one set of links", () => {
    const chart = chartOf(
      { a: ["A"] },
      [same("A", "S", "s"), same("A", "U", "u")],
      ["S"],
    );
    const r = chartSteps(todosOf("A", "A", "S", "S", "U", "U"), chart);
    expect(at(r)).toEqual([["a"], ["S", "U"]]);

    const groupTasks = r.steps[0][0].tasks;
    expect(groupTasks.map((t) => t.key)).toEqual(["0:a", "1:a"]);
    expect(groupTasks[0].links).toHaveLength(2);
    expect(groupTasks[1].links).toEqual([]);

    expect(r.steps[1][0].tasks[0]).toMatchObject({
      key: "0:s",
      links: [{ kind: "same-code", role: "to", other: "A", why: "s" }],
    });
    expect(r.steps[1][1].tasks[0]).toMatchObject({
      key: "0:u",
      size: null,
      links: [{ kind: "same-code", role: "to", other: "A", why: "u" }],
    });

    expect(r.anyTime).toHaveLength(1);
    expect(r.anyTime[0].key).toBe("own");
    expect(r.anyTime[0].tasks).toHaveLength(1);
    expect(r.anyTime[0].tasks[0]).toMatchObject({ key: "1:s", links: [] });

    expect(r.fresh?.key).toBe("new");
    expect(r.fresh?.tasks).toHaveLength(1);
    expect(r.fresh?.tasks[0]).toMatchObject({
      key: "1:u",
      size: null,
      links: [],
    });
  });

  it("ignores a link from a task to itself", () => {
    const grouped = run({ a: ["A"] }, [waits("A", "A")]);
    expect(grouped.steps).toEqual([]);
    expect(grouped.anyTime[0].waits).toEqual([]);
    expect(grouped.anyTime[0].tasks[0].links).toEqual([]);

    const single = run({}, [same("Solo", "Solo")], ["Solo"]);
    expect(single.steps).toEqual([]);
    expect(single.anyTime).toHaveLength(1);
    expect(single.anyTime[0].key).toBe("own");
    expect(single.anyTime[0].waits).toEqual([]);
    expect(single.anyTime[0].tasks[0].links).toEqual([]);
  });

  it("lists links in saved order", () => {
    const r = run({ a: ["A"], b: ["B"], c: ["C"] }, [
      same("A", "B", "code"),
      waits("A", "C", "order"),
    ]);
    expect(r.steps[0][0].tasks[0].links).toEqual([
      { kind: "same-code", role: "from", other: "B", why: "code" },
      { kind: "waits", role: "from", other: "C", why: "order" },
    ]);
  });

  it("falls back to the text for an empty title", () => {
    const todos = parseTodos(
      "- [ ] **Todo Title** first task @JARVIS\n- [ ] second task @JARVIS\n",
    ).todos;
    todos[1].title = "";
    const chart: ProjectChart = {
      groups: [{ label: "a", reason: "why a" }],
      tasks: [
        { text: "first task", title: "Chart Title", size: "low", group: "a" },
        { text: "second task", title: "", size: "low", group: "a" },
      ],
      links: [same("first task", "second task", "pair")],
    };
    const r = chartSteps(todos, chart);
    expect(r.anyTime[0].tasks.map((t) => t.label)).toEqual([
      "Todo Title",
      "second task",
    ]);
    expect(r.anyTime[0].tasks[0].links[0].other).toBe("second task");
    expect(r.anyTime[0].tasks[1].links[0].other).toBe("Todo Title");
  });

  it("has only fresh without a chart", () => {
    const r = chartSteps(todosOf("Alpha", "Beta"), undefined);
    expect(r.steps).toEqual([]);
    expect(r.gaps).toEqual([]);
    expect(r.anyTime).toEqual([]);
    expect(r.fresh).toMatchObject({
      key: "new",
      heading: "New",
      label: "New",
      reason: null,
      waits: [],
    });
    expect(r.fresh?.tasks.map((t) => [t.key, t.label, t.size])).toEqual([
      ["0:alpha", "Alpha", null],
      ["0:beta", "Beta", null],
    ]);
  });

  it("is empty without todos", () => {
    expect(chartSteps([], chartOf({ a: ["A"] }))).toEqual({
      steps: [],
      gaps: [],
      anyTime: [],
      fresh: null,
    });
  });

  it("agrees with startOrder on who waits", () => {
    const chart = chartOf(
      {
        a: ["A"],
        b: ["B"],
        c: ["C"],
        d: ["D"],
        e: ["E"],
        f: ["F"],
      },
      [same("A", "B"), waits("B", "C"), same("E", "D"), waits("F", "A")],
    );
    const todos = todosOf("A", "B", "C", "D", "E", "F");
    const orderLines = startOrder(chart, 0, todos).split("\n");
    const waitingInOrder = orderLines
      .filter((line) => /: waits for (?!a free tab$)/.test(line))
      .map((line) => line.replace(/^\d+ ([^:]+):.*$/, "$1"));
    const waitingInSteps = chartSteps(todos, chart)
      .steps.slice(1)
      .flat()
      .map((box) => box.label);
    expect([...waitingInSteps].sort()).toEqual([...waitingInOrder].sort());
  });
});
