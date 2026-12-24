import { describe, it, expect } from "vitest";
import {
  CARD_H,
  CARD_W,
  layoutMap,
  type MapCard,
  type MapLine,
} from "../../src/renderer/todos/map-layout";
import type { ChartLink, ProjectChart, Todo } from "../../src/shared/types";

type Point = [number, number];
type Segment = [Point, Point];

const EPS = 1e-6;

function must<T>(value: T | undefined): T {
  expect(value).toBeDefined();
  if (value === undefined) throw new Error("expected value to be defined");
  return value;
}

const todo = (
  line: number,
  text: string,
  title: string | null = null,
): Todo => ({
  line,
  raw: `- [ ] ${text} @JARVIS`,
  done: false,
  working: false,
  title,
  text,
  project: "JARVIS",
  created: null,
  checks: [],
});

function segments(line: MapLine): Segment[] {
  const result: Segment[] = [];
  for (let i = 0; i < line.points.length - 1; i += 1) {
    result.push([line.points[i], line.points[i + 1]]);
  }
  return result;
}

function overlap(a: Segment, b: Segment): boolean {
  const [[ax1, ay1], [ax2, ay2]] = a;
  const [[bx1, by1], [bx2, by2]] = b;
  const aVert = Math.abs(ax1 - ax2) < EPS;
  const bVert = Math.abs(bx1 - bx2) < EPS;
  const aHoriz = Math.abs(ay1 - ay2) < EPS;
  const bHoriz = Math.abs(by1 - by2) < EPS;

  if (aVert && bVert && Math.abs(ax1 - bx1) < EPS) {
    const lo = Math.max(Math.min(ay1, ay2), Math.min(by1, by2));
    const hi = Math.min(Math.max(ay1, ay2), Math.max(by1, by2));
    return hi - lo > EPS;
  }
  if (aHoriz && bHoriz && Math.abs(ay1 - by1) < EPS) {
    const lo = Math.max(Math.min(ax1, ax2), Math.min(bx1, bx2));
    const hi = Math.min(Math.max(ax1, ax2), Math.max(bx1, bx2));
    return hi - lo > EPS;
  }
  return false;
}

function crosses(segment: Segment, card: MapCard): boolean {
  const [[x1, y1], [x2, y2]] = segment;
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  const left = card.x;
  const right = card.x + CARD_W;
  const top = card.y;
  const bottom = card.y + CARD_H;

  if (Math.abs(y1 - y2) < EPS) {
    return (
      y1 > top + EPS &&
      y1 < bottom - EPS &&
      minX < right - EPS &&
      maxX > left + EPS
    );
  }
  if (Math.abs(x1 - x2) < EPS) {
    return (
      x1 > left + EPS &&
      x1 < right - EPS &&
      minY < bottom - EPS &&
      maxY > top + EPS
    );
  }
  return true;
}

describe("layoutMap", () => {
  it("puts linked groups in columns and the rest four per row under No lines", () => {
    const todos = [
      todo(1, "A linked"),
      todo(2, "A unlinked"),
      todo(3, "B solo"),
      todo(4, "C linked"),
      todo(5, "Ungrouped one"),
      todo(6, "Brand new", "Local title"),
    ];
    const chart: ProjectChart = {
      groups: [
        { label: "a", reason: "First" },
        { label: "b", reason: "Second" },
        { label: "c", reason: "Third" },
      ],
      tasks: [
        { text: "A linked", title: "A1", size: "low", group: "a" },
        { text: "A unlinked", title: "A2", size: "mid", group: "a" },
        { text: "B solo", title: "B1", size: "low", group: "b" },
        { text: "C linked", title: "C1", size: "hard", group: "c" },
        { text: "Ungrouped one", title: "U1", size: "mid", group: null },
      ],
      links: [
        { from: "A linked", to: "C linked", kind: "waits", why: "c waits" },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.heads.map((h) => h.text)).toEqual([
      "1. a",
      "3. c",
      "No lines",
    ]);

    const byText = new Map(layout.cards.map((c) => [c.todo.text, c]));
    const a1 = must(byText.get("A linked"));
    const a2 = must(byText.get("A unlinked"));
    const c1 = must(byText.get("C linked"));
    const b1 = must(byText.get("B solo"));
    const u1 = must(byText.get("Ungrouped one"));
    const n1 = must(byText.get("Brand new"));

    expect(a2.x).toBe(a1.x);
    expect(a1.tag).toBeNull();
    expect(a2.tag).toBeNull();
    expect(c1.tag).toBeNull();
    expect(c1.x).toBeGreaterThan(a1.x);

    expect([b1.tag, u1.tag, n1.tag]).toEqual(["2. b", "On their own", "New"]);
    expect(n1.chartTitle).toBeNull();
    expect(a1.chartTitle).toBe("A1");

    const noLinesHead = layout.heads[2];
    expect(b1.y).toBe(noLinesHead.y + 24);
    expect(u1.y).toBe(b1.y);
    expect(n1.y).toBe(b1.y);
    expect(u1.x).toBe(b1.x + CARD_W + 16);
    expect(n1.x).toBe(u1.x + CARD_W + 16);
  });

  it("numbers groups that have a task to show, skipping empty ones", () => {
    const todos = [todo(1, "In two"), todo(2, "In four"), todo(3, "In five")];
    const chart: ProjectChart = {
      groups: [
        { label: "empty-one", reason: "Gone" },
        { label: "second", reason: "Here" },
        { label: "empty-three", reason: "Gone" },
        { label: "fourth", reason: "Here" },
        { label: "fifth", reason: "Unlinked" },
      ],
      tasks: [
        { text: "In two", title: "Two", size: "low", group: "second" },
        { text: "In four", title: "Four", size: "mid", group: "fourth" },
        { text: "In five", title: "Five", size: "hard", group: "fifth" },
      ],
      links: [
        { from: "In two", to: "In four", kind: "same-code", why: "shared" },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.heads.map((h) => h.text)).toEqual([
      "1. second",
      "2. fourth",
      "No lines",
    ]);
    const five = must(layout.cards.find((c) => c.todo.text === "In five"));
    expect(five.tag).toBe("3. fifth");
  });

  it("shows only the wrapped cards and no heading when nothing is linked", () => {
    const todos = [
      todo(1, "One"),
      todo(2, "Two"),
      todo(3, "Three"),
      todo(4, "Four"),
      todo(5, "Five"),
    ];

    const layout = layoutMap(todos, undefined);

    expect(layout.heads).toEqual([]);
    expect(layout.lines).toEqual([]);
    expect(layout.cards).toHaveLength(5);
    expect(layout.cards[0].y).toBe(12);
    expect(layout.cards[1].y).toBe(12);
    expect(layout.cards[2].y).toBe(12);
    expect(layout.cards[3].y).toBe(12);
    expect(layout.cards[4].y).toBe(12 + CARD_H + 12);
    expect(layout.cards[4].x).toBe(layout.cards[0].x);
  });

  it("gives a last column to linked tasks with no group", () => {
    const todos = [
      todo(1, "Grouped"),
      todo(2, "Own linked"),
      todo(3, "Own unlinked"),
      todo(4, "New linked"),
      todo(5, "New unlinked"),
    ];
    const chart: ProjectChart = {
      groups: [{ label: "rules", reason: "Core" }],
      tasks: [
        { text: "Grouped", title: "G", size: "low", group: "rules" },
        { text: "Own linked", title: "OL", size: "mid", group: null },
        { text: "Own unlinked", title: "OU", size: "low", group: null },
      ],
      links: [
        { from: "Grouped", to: "Own linked", kind: "waits", why: "depends" },
        { from: "Grouped", to: "New linked", kind: "same-code", why: "same" },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.heads.map((h) => h.text)).toEqual([
      "1. rules",
      "On their own",
      "No lines",
    ]);

    const byText = new Map(layout.cards.map((c) => [c.todo.text, c]));
    const ownHead = layout.heads[1];
    const ownLinked = must(byText.get("Own linked"));
    const ownUnlinked = must(byText.get("Own unlinked"));
    const newLinked = must(byText.get("New linked"));
    expect(ownLinked.x).toBe(ownHead.x);
    expect(ownUnlinked.x).toBe(ownHead.x);
    expect(newLinked.x).toBe(ownHead.x);
    expect(ownLinked.tag).toBeNull();
    expect(ownUnlinked.tag).toBeNull();
    expect(newLinked.tag).toBeNull();
    expect(newLinked.chartTitle).toBeNull();
    expect(newLinked.size).toBeNull();

    const newUnlinked = must(byText.get("New unlinked"));
    expect(newUnlinked.tag).toBe("New");
    expect(newUnlinked.y).toBe(layout.heads[2].y + 24);
  });

  it("drops a link whose task is done or missing, and then its group is no column", () => {
    const todos = [todo(1, "Still open A"), todo(2, "Still open B")];
    const chart: ProjectChart = {
      groups: [
        { label: "alpha", reason: "First" },
        { label: "beta", reason: "Second" },
      ],
      tasks: [
        { text: "Still open A", title: "A", size: "low", group: "alpha" },
        { text: "Done task", title: "Done", size: "mid", group: "alpha" },
        { text: "Still open B", title: "B", size: "hard", group: "beta" },
      ],
      links: [
        { from: "Still open A", to: "Done task", kind: "waits", why: "done" },
        {
          from: "Missing task",
          to: "Still open B",
          kind: "same-code",
          why: "missing",
        },
        {
          from: "Still open A",
          to: "Still open A",
          kind: "waits",
          why: "self",
        },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.lines).toEqual([]);
    expect(layout.heads).toEqual([]);
    expect(layout.cards.map((c) => [c.todo.text, c.tag, c.y])).toEqual([
      ["Still open A", "1. alpha", 12],
      ["Still open B", "2. beta", 12],
    ]);
  });

  it("links identical lines from the first card and gives them different keys", () => {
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
        { from: "Repeat me", to: "Follow up", kind: "waits", why: "after" },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.cards).toHaveLength(3);
    expect(layout.cards[0].key).toBe("task:0:repeat me");
    expect(layout.cards[1].key).toBe("task:1:repeat me");
    expect(layout.cards[0].key).not.toBe(layout.cards[1].key);
    expect(layout.lines).toHaveLength(1);
    expect(layout.lines[0].from).toBe(0);
    expect(layout.lines[0].to).toBe(2);
    expect(layout.lines[0].arrow).toBe("right");
  });

  it("returns an empty layout for no todos", () => {
    const chart: ProjectChart = {
      groups: [{ label: "g", reason: "Empty" }],
      tasks: [{ text: "Gone", title: "G", size: "low", group: "g" }],
      links: [],
    };
    expect(layoutMap([], undefined)).toEqual({
      cards: [],
      heads: [],
      lines: [],
      width: 0,
      height: 0,
    });
    expect(layoutMap([], chart)).toEqual({
      cards: [],
      heads: [],
      lines: [],
      width: 0,
      height: 0,
    });
  });

  it("draws neighbours in a column straight, side by side for two links", () => {
    const todos = [todo(1, "Top"), todo(2, "Bottom")];
    const chart: ProjectChart = {
      groups: [{ label: "stack", reason: "In order" }],
      tasks: [
        { text: "Top", title: "Top", size: "low", group: "stack" },
        { text: "Bottom", title: "Bottom", size: "mid", group: "stack" },
      ],
      links: [
        { from: "Top", to: "Bottom", kind: "waits", why: "first" },
        { from: "Top", to: "Bottom", kind: "same-code", why: "second" },
      ],
    };

    const layout = layoutMap(todos, chart);

    expect(layout.lines).toHaveLength(2);
    for (const line of layout.lines) {
      expect(line.points).toHaveLength(2);
      expect(line.points[0][0]).toBe(line.points[1][0]);
      expect(line.points[0][1]).toBe(layout.cards[0].y + CARD_H);
      expect(line.points[1][1]).toBe(layout.cards[1].y);
      expect(line.arrow).toBe("down");
    }
    expect(
      Math.abs(layout.lines[0].points[0][0] - layout.lines[1].points[0][0]),
    ).toBe(12);
  });

  it("points the arrow at the waiting card from either side", () => {
    const todos = [
      todo(1, "Col1 Top"),
      todo(2, "Col1 Bot"),
      todo(3, "Col2 Top"),
    ];
    const chart: ProjectChart = {
      groups: [
        { label: "first", reason: "Col 1" },
        { label: "second", reason: "Col 2" },
      ],
      tasks: [
        { text: "Col1 Top", title: "C1T", size: "low", group: "first" },
        { text: "Col1 Bot", title: "C1B", size: "low", group: "first" },
        { text: "Col2 Top", title: "C2T", size: "low", group: "second" },
      ],
      links: [
        { from: "Col1 Top", to: "Col2 Top", kind: "waits", why: "to-later" },
        { from: "Col2 Top", to: "Col1 Bot", kind: "waits", why: "to-earlier" },
        { from: "Col1 Bot", to: "Col1 Top", kind: "waits", why: "to-above" },
      ],
    };

    const layout = layoutMap(todos, chart);
    const byWhy = new Map(layout.lines.map((l) => [l.why, l]));

    const toLater = must(byWhy.get("to-later"));
    expect(toLater.arrow).toBe("right");
    expect(must(toLater.points.at(-1))[0]).toBe(layout.cards[toLater.to].x);

    const toEarlier = must(byWhy.get("to-earlier"));
    expect(toEarlier.arrow).toBe("left");
    expect(must(toEarlier.points.at(-1))[0]).toBe(
      layout.cards[toEarlier.to].x + CARD_W,
    );

    const toAbove = must(byWhy.get("to-above"));
    expect(toAbove.arrow).toBe("up");
    expect(toAbove.points).toHaveLength(2);
    expect(must(toAbove.points.at(-1))[1]).toBe(
      layout.cards[toAbove.to].y + CARD_H,
    );
  });

  it("keeps every card and line inside width and height", () => {
    const todos = [
      todo(1, "A1"),
      todo(2, "A2"),
      todo(3, "A3"),
      todo(4, "B1"),
      todo(5, "C1"),
    ];
    const chart: ProjectChart = {
      groups: [
        { label: "a", reason: "A" },
        { label: "b", reason: "B" },
        { label: "c", reason: "C" },
      ],
      tasks: [
        { text: "A1", title: "A1", size: "low", group: "a" },
        { text: "A2", title: "A2", size: "low", group: "a" },
        { text: "A3", title: "A3", size: "low", group: "a" },
        { text: "B1", title: "B1", size: "low", group: "b" },
        { text: "C1", title: "C1", size: "low", group: "c" },
      ],
      links: [
        { from: "A1", to: "A3", kind: "waits", why: "gap-0" },
        { from: "A1", to: "B1", kind: "waits", why: "adj" },
        { from: "A2", to: "C1", kind: "same-code", why: "far" },
      ],
    };

    const layout = layoutMap(todos, chart);

    for (const card of layout.cards) {
      expect(card.x).toBeGreaterThanOrEqual(0);
      expect(card.y).toBeGreaterThanOrEqual(0);
      expect(card.x + CARD_W).toBeLessThanOrEqual(layout.width);
      expect(card.y + CARD_H).toBeLessThanOrEqual(layout.height);
    }
    for (const line of layout.lines) {
      for (const [x, y] of line.points) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(layout.width);
        expect(y).toBeLessThanOrEqual(layout.height);
      }
    }
  });

  it("ends all 14 lines of a hub task on its card", () => {
    const spokeCount = 14;
    const todos = [
      todo(0, "Hub"),
      ...Array.from({ length: spokeCount }, (_, i) =>
        todo(i + 1, `Spoke ${i}`),
      ),
    ];
    const chart: ProjectChart = {
      groups: [
        { label: "hub", reason: "Centre" },
        { label: "spokes", reason: "Around" },
      ],
      tasks: [
        { text: "Hub", title: "Hub", size: "hard", group: "hub" },
        ...Array.from({ length: spokeCount }, (_, i) => ({
          text: `Spoke ${i}`,
          title: `S${i}`,
          size: "low" as const,
          group: "spokes",
        })),
      ],
      links: Array.from({ length: spokeCount }, (_, i) => ({
        from: i % 2 === 0 ? "Hub" : `Spoke ${i}`,
        to: i % 2 === 0 ? `Spoke ${i}` : "Hub",
        kind: i % 2 === 0 ? ("waits" as const) : ("same-code" as const),
        why: `link-${i}`,
      })),
    };

    const layout = layoutMap(todos, chart);
    const hubIdx = layout.cards.findIndex((c) => c.todo.text === "Hub");
    const hub = layout.cards[hubIdx];

    expect(layout.lines).toHaveLength(spokeCount);
    for (const line of layout.lines) {
      const end =
        line.from === hubIdx ? line.points[0] : must(line.points.at(-1));
      expect(end[1]).toBeGreaterThan(hub.y);
      expect(end[1]).toBeLessThan(hub.y + CARD_H);
    }
  });

  it("never overlaps two lines and never crosses a card", () => {
    const groupCount = 6;
    const perGroup = 3;
    const groupedCount = groupCount * perGroup;
    const todos: Todo[] = [];
    const groups = Array.from({ length: groupCount }, (_, g) => ({
      label: `g${g}`,
      reason: `Group ${g}`,
    }));
    const tasks: ProjectChart["tasks"] = [];

    for (let i = 0; i < groupedCount; i += 1) {
      const text = `Task ${i}`;
      todos.push(todo(i + 1, text));
      tasks.push({
        text,
        title: `T${i}`,
        size: (["low", "mid", "hard"] as const)[i % 3],
        group: `g${Math.floor(i / perGroup)}`,
      });
    }
    for (let u = 0; u < 5; u += 1) {
      todos.push(todo(groupedCount + u + 1, `Unlinked ${u}`));
    }

    const links: ChartLink[] = [];
    let kindIdx = 0;
    for (let i = 0; i < groupedCount; i += 1) {
      for (const delta of [1, 2, 3, 4, 7]) {
        if (i + delta >= groupedCount) continue;
        // every other link runs backwards, for right-to-left routes
        const [a, b] = kindIdx % 2 === 0 ? [i, i + delta] : [i + delta, i];
        links.push({
          from: `Task ${a}`,
          to: `Task ${b}`,
          kind: kindIdx % 3 === 0 ? "waits" : "same-code",
          why: `${a}->${b}`,
        });
        kindIdx += 1;
      }
    }

    const layout = layoutMap(todos, { groups, tasks, links });

    expect(layout.lines.length).toBe(links.length);

    // above 9 lines on a card side the ports are closer and lines can touch
    const perSide = new Map<string, number>();
    for (const line of layout.lines) {
      for (const [index, end, next] of [
        [line.from, line.points[0], line.points[1]],
        [line.to, line.points.at(-1)!, line.points.at(-2)!],
      ] as const) {
        if (end[1] !== next[1]) continue;
        const side = `${index}:${end[0] === layout.cards[index].x ? "l" : "r"}`;
        perSide.set(side, (perSide.get(side) ?? 0) + 1);
      }
    }
    expect(Math.max(...perSide.values())).toBeLessThanOrEqual(9);

    const allSegments = layout.lines.map((line) => segments(line));
    for (let i = 0; i < allSegments.length; i += 1) {
      for (let j = i + 1; j < allSegments.length; j += 1) {
        for (const a of allSegments[i]) {
          for (const b of allSegments[j]) {
            expect(overlap(a, b)).toBe(false);
          }
        }
      }
    }

    for (const segs of allSegments) {
      for (const seg of segs) {
        for (const card of layout.cards) {
          expect(crosses(seg, card)).toBe(false);
        }
      }
    }
  });
});
