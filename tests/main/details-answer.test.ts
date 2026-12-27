import { describe, expect, it } from "vitest";
import { parseDetailsAnswer } from "../../src/main/details-answer";
import { parseTodos } from "../../src/main/todos";

const others = parseTodos("- [ ] **Ring** Fix the ring @JARVIS").todos;

const good = {
  text: "src/a.ts:3 does X. Change: Y.",
  size: "mid",
  links: [{ task: "Fix the ring", kind: "same-code", why: "both edit a.ts" }],
};

describe("parseDetailsAnswer", () => {
  it.each([
    ["bare", JSON.stringify(good)],
    ["fenced", "```json\n" + JSON.stringify(good, null, 2) + "\n```"],
    [
      "with prose",
      `Here it is, for { ok }:\n${JSON.stringify(good)}\nDone { now }.`,
    ],
  ])("reads a %s answer", (_name, message) => {
    expect(parseDetailsAnswer(message, "T", others)).toEqual({
      ok: true,
      text: good.text,
      chart: {
        title: "T",
        size: "mid",
        links: [
          {
            text: "Fix the ring",
            kind: "same-code",
            direction: null,
            why: "both edit a.ts",
          },
        ],
      },
      dropped: [],
    });
  });

  it("drops an unknown task link while keeping valid links", () => {
    const unknownOnly = parseDetailsAnswer(
      JSON.stringify({
        text: good.text,
        size: "low",
        links: [{ task: "Ghost task", kind: "same-code", why: "same file" }],
      }),
      "T",
      others,
    );
    expect(unknownOnly.ok).toBe(true);
    if (!unknownOnly.ok) return;
    expect(unknownOnly.chart.links).toEqual([]);
    expect(unknownOnly.dropped).toHaveLength(1);

    const mixed = parseDetailsAnswer(
      JSON.stringify({
        text: good.text,
        size: "low",
        links: [
          { task: "Ghost task", kind: "same-code", why: "same file" },
          good.links[0],
        ],
      }),
      "T",
      others,
    );
    expect(mixed.ok).toBe(true);
    if (!mixed.ok) return;
    expect(mixed.chart.links).toEqual([
      {
        text: "Fix the ring",
        kind: "same-code",
        direction: null,
        why: "both edit a.ts",
      },
    ]);
    expect(mixed.dropped).toHaveLength(1);
  });

  it("accepts missing links and drops non-list links", () => {
    const missing = parseDetailsAnswer(
      JSON.stringify({ text: good.text, size: "hard" }),
      "T",
      others,
    );
    expect(missing).toEqual({
      ok: true,
      text: good.text,
      chart: { title: "T", size: "hard", links: [] },
      dropped: [],
    });

    const notAList = parseDetailsAnswer(
      JSON.stringify({ text: good.text, size: "hard", links: "x" }),
      "T",
      others,
    );
    expect(notAList.ok).toBe(true);
    if (!notAList.ok) return;
    expect(notAList.chart.links).toEqual([]);
    expect(notAList.dropped).toHaveLength(1);
  });

  it("refuses answers with no JSON, bad or missing size, over-long text, or trailing @project", () => {
    expect(parseDetailsAnswer("no json here { nope }", "T", others)).toEqual({
      ok: false,
      error: "the answer held no JSON object",
    });
    expect(
      parseDetailsAnswer(JSON.stringify({ size: "low" }), "T", others),
    ).toEqual({
      ok: false,
      error: "the answer held no JSON object",
    });
    expect(
      parseDetailsAnswer(
        JSON.stringify({ text: good.text, size: "big" }),
        "T",
        others,
      ).ok,
    ).toBe(false);
    expect(
      parseDetailsAnswer(JSON.stringify({ text: good.text }), "T", others).ok,
    ).toBe(false);
    expect(
      parseDetailsAnswer(
        JSON.stringify({ text: "x".repeat(1001), size: "low" }),
        "T",
        others,
      ).ok,
    ).toBe(false);
    expect(
      parseDetailsAnswer(
        JSON.stringify({ text: "Fix bug @me", size: "low" }),
        "T",
        others,
      ).ok,
    ).toBe(false);
  });

  it("derives and cleans the chart title from the text or line title", () => {
    const fromText = parseDetailsAnswer(
      JSON.stringify({
        text: "Fix *ring* " + "a".repeat(70),
        size: "low",
      }),
      null,
      others,
    );
    expect(fromText.ok).toBe(true);
    if (fromText.ok) {
      expect(fromText.chart.title).toBe(
        ("Fix ring " + "a".repeat(70)).slice(0, 60),
      );
      expect(fromText.chart.title).not.toContain("*");
      expect(fromText.chart.title.length).toBeLessThanOrEqual(60);
    }

    const fromLongStarredTitle = parseDetailsAnswer(
      JSON.stringify({ text: good.text, size: "low" }),
      "My *title* " + "z".repeat(70),
      others,
    );
    expect(fromLongStarredTitle.ok).toBe(true);
    if (fromLongStarredTitle.ok) {
      expect(fromLongStarredTitle.chart.title).toBe(
        ("My title " + "z".repeat(70)).slice(0, 60),
      );
      expect(fromLongStarredTitle.chart.title).not.toContain("*");
      expect(fromLongStarredTitle.chart.title.length).toBeLessThanOrEqual(60);
    }
  });

  it("reads past a long stretch of quoted code quickly", () => {
    const message = "if (a) { b(); } ".repeat(1500) + JSON.stringify(good);
    const started = performance.now();
    expect(parseDetailsAnswer(message, "T", others).ok).toBe(true);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
