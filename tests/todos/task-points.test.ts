import { describe, expect, it } from "vitest";
import { taskPoints } from "../../src/renderer/todos/task-points";

const plain = (...points: string[]) => [{ label: null, points }];

describe("taskPoints", () => {
  it("keeps one sentence as one unlabelled point", () => {
    expect(taskPoints("Fix the ring snap")).toEqual(plain("Fix the ring snap"));
  });

  it("cuts at sentence ends and at semicolons", () => {
    expect(taskPoints("Save the list; keep it. Say so! `x` runs.")).toEqual(
      plain("Save the list", "keep it.", "Say so!", "`x` runs."),
    );
  });

  it("keeps a list number with its own step", () => {
    expect(
      taskPoints("Do three things: 1. Fix the ring. 2. Fix the head. 3. Ship."),
    ).toEqual(
      plain(
        "Do three things: 1. Fix the ring.",
        "2. Fix the head.",
        "3. Ship.",
      ),
    );
    expect(taskPoints("1. Fix the ring; 2. Fix the head.")).toEqual(
      plain("1. Fix the ring", "2. Fix the head."),
    );
  });

  it("cuts after a number that ends a sentence", () => {
    expect(taskPoints("Cap it at 3. Then go.")).toEqual(
      plain("Cap it at 3.", "Then go."),
    );
  });

  it("shows no empty point for a stray semicolon", () => {
    expect(taskPoints("Change: a; ; b")).toEqual([
      { label: "Change", points: ["a", "b"] },
    ]);
  });

  it("does not cut before a lowercase letter", () => {
    expect(taskPoints("Read it. then go")).toEqual(plain("Read it. then go"));
  });

  it("keeps a label word without its colon as text", () => {
    expect(taskPoints("Decided we wait.")).toEqual(plain("Decided we wait."));
  });

  it("does not cut inside parentheses, quotes or code", () => {
    for (const text of [
      "Read it (a; b. Then c) now",
      'Say "Stop. Go; now" twice',
      "Run `a; b. C` once",
    ])
      expect(taskPoints(text)).toEqual(plain(text));
  });

  it("does not cut after an abbreviation", () => {
    const text =
      "Run a workflow, e.g. YouTube, i.e. Video, vs. Audio, E.g. Text";
    expect(taskPoints(text)).toEqual(plain(text));
  });

  it("keeps all the text after an unclosed quote, parenthesis or backtick", () => {
    for (const text of [
      'Say "stop. Then go; now',
      "Read (it. Then go; now",
      "Run `it. Then go; now",
    ])
      expect(taskPoints(text)).toEqual(plain(text));
  });

  it("ignores parentheses inside quotes", () => {
    expect(taskPoints('Drop the "(" sign. Keep the rest; all of it.')).toEqual(
      plain('Drop the "(" sign.', "Keep the rest", "all of it."),
    );
  });

  it("loses no word", () => {
    const text =
      'Fix `a; b` (see x.ts:1; y). Today it says "no; stop". Change: go; stay. Decided: ok. Open choice: a; b? Done;';
    const bare = (value: string) =>
      value.replace(/Today|Change:|Decided:|Open choice:|[;\s]/g, "");
    const shown = taskPoints(text).flatMap((group) => group.points);
    expect(bare(shown.join(" "))).toBe(bare(text));
    expect(shown.at(-1)).toBe("Done;");
  });

  it("groups the sentences under their labels", () => {
    expect(
      taskPoints(
        "Today, it waits. It is slow. Change: go now; say so. Decided: no cap. Open choice: a; or b? Open choice: c.",
      ),
    ).toEqual([
      { label: "Today", points: ["it waits.", "It is slow."] },
      { label: "Change", points: ["go now", "say so."] },
      { label: "Decided", points: ["no cap."] },
      { label: "Open choice", points: ["a; or b?", "c."] },
    ]);
  });

  it("reads Today with a colon or a space as a label before a Change", () => {
    for (const start of ["Today: it", "Today it"])
      expect(taskPoints(`${start} waits. Change: go.`)[0]).toEqual({
        label: "Today",
        points: ["it waits."],
      });
  });

  it("keeps Today as a word without a later Change", () => {
    expect(taskPoints("Today it waits. Make it go.")).toEqual(
      plain("Today it waits.", "Make it go."),
    );
    expect(taskPoints("Change: go. Today it waits.")).toEqual([
      { label: "Change", points: ["go.", "Today it waits."] },
    ]);
  });

  it("starts an unlabelled group after an open choice", () => {
    expect(taskPoints("Open choice: a or b? Keep the guard.")).toEqual([
      { label: "Open choice", points: ["a or b?"] },
      { label: null, points: ["Keep the guard."] },
    ]);
  });

  it("keeps an empty label at the end as text", () => {
    expect(taskPoints("Fix it. Change:")).toEqual(plain("Fix it.", "Change:"));
  });
});
