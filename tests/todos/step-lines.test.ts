import { describe, expect, it } from "vitest";
import { stepLines, type Rect } from "../../src/renderer/todos/step-lines";

const rect = (left: number, top: number, height = 60): Rect => ({
  left,
  top,
  width: 280,
  height,
});

describe("stepLines", () => {
  it("draws a straight line between boxes in one row", () => {
    const [line] = stepLines(
      new Map([
        ["a", rect(20, 0)],
        ["b", rect(356, 0)],
      ]),
      [{ from: "a", to: "b" }],
    );
    expect(line).toEqual({
      from: "a",
      to: "b",
      path: "M300 30H350",
      arrow: "350,26 356,30 350,34",
    });
  });

  it("turns once in the gap for a lower box", () => {
    const [line] = stepLines(
      new Map([
        ["a", rect(20, 0)],
        ["b", rect(356, 100)],
      ]),
      [{ from: "a", to: "b" }],
    );
    expect(line.path).toBe("M300 30H328V133H350");
    expect(line.arrow).toBe("350,129 356,133 350,137");
  });

  it("gives lines that share a box their own ports and lanes", () => {
    const rects = new Map([
      ["a", rect(20, 0)],
      ["b", rect(356, 0)],
      ["c", rect(356, 100)],
    ]);
    const lines = stepLines(rects, [
      { from: "a", to: "c" },
      { from: "a", to: "b" },
    ]);
    const start = lines.map((l) => {
      const match = /^M300 ([\d.]+)H([\d.]+)/.exec(l.path);
      expect(match).not.toBeNull();
      return (match ?? []).slice(1).map(Number);
    });
    // the line to the upper box leaves from the upper port
    expect(start[1][0]).toBeLessThan(start[0][0]);
    expect(start[0][1]).not.toBe(start[1][1]);
  });

  it("leaves out a pair with an unmeasured box", () => {
    expect(
      stepLines(new Map([["a", rect(0, 0)]]), [{ from: "a", to: "b" }]),
    ).toEqual([]);
  });

  it("orders arriving ports by the leaving box top and offsets them 3 px lower", () => {
    const rects = new Map([
      ["a", rect(20, 0)],
      ["b", rect(20, 100)],
      ["c", rect(356, 100)],
    ]);
    const lines = stepLines(rects, [
      { from: "b", to: "c" },
      { from: "a", to: "c" },
    ]);
    expect(lines[1].arrow).toBe("350,119 356,123 350,127");
    expect(lines[0].arrow).toBe("350,139 356,143 350,147");
  });

  it("keeps leaving and arriving runs in the same row separated by 3 px", () => {
    const rects = new Map([
      ["a", rect(20, 0)],
      ["b", rect(356, 0)],
      ["c", rect(20, 100)],
      ["d", rect(356, 100)],
    ]);
    const [down, up] = stepLines(rects, [
      { from: "a", to: "d" },
      { from: "c", to: "b" },
    ]);
    expect(down.path).toMatch(/^M300 30H[\d.]+V133H350$/);
    expect(up.path).toMatch(/^M300 130H[\d.]+V33H350$/);
  });

  it("draws straight up to 4 px apart and turns beyond 4 px", () => {
    const [straight] = stepLines(
      new Map([
        ["a", rect(20, 0, 60)],
        ["b", rect(356, 0, 62)],
      ]),
      [{ from: "a", to: "b" }],
    );
    expect(straight.path).toBe("M300 30H350");

    const [bent] = stepLines(
      new Map([
        ["a", rect(20, 0, 60)],
        ["b", rect(356, 0, 64)],
      ]),
      [{ from: "a", to: "b" }],
    );
    expect(bent.path).toBe("M300 30H328V35H350");
  });

  it("counts lanes per gap independently across columns", () => {
    const rects = new Map([
      ["a", rect(20, 0)],
      ["b", rect(356, 100)],
      ["c", rect(692, 0)],
    ]);
    const [first, second] = stepLines(rects, [
      { from: "a", to: "b" },
      { from: "b", to: "c" },
    ]);
    expect(first.path).toBe("M300 30H328V133H350");
    expect(second.path).toBe("M636 130H664V33H686");
  });
});
