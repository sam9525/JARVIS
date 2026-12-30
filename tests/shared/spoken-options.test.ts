import { describe, it, expect } from "vitest";
import { spokenOptions } from "../../src/shared/spoken-options";

const say = (options: [string, string][], header = "") =>
  spokenOptions({
    header,
    options: options.map(([label, description]) => ({ label, description })),
  });

describe("spokenOptions", () => {
  it("joins bare labels with commas", () => {
    expect(
      say([
        ["Approve", ""],
        ["Review in browser", ""],
      ]),
    ).toBe("Approve, Review in browser.");
  });
  it("gives the first sentence of each description, and a bare label alone", () => {
    expect(
      say([
        ["Approve", "Goes on to the plan. Nothing is built yet."],
        ["Review in browser", "Opens the page"],
        ["None", ""],
      ]),
    ).toBe(
      "Approve: Goes on to the plan. Review in browser: Opens the page. None.",
    );
  });
  it("adds no full stop after ! or ?", () => {
    expect(
      say([
        ["A", "Ready?"],
        ["B", "Go!"],
      ]),
    ).toBe("A: Ready? B: Go!");
  });
  it("does not end a sentence at e.g.", () => {
    expect(say([["A", "Moves files, e.g. notes, too. Then stops."]])).toBe(
      "A: Moves files, e.g. notes, too.",
    );
  });
  it("removes markup and line breaks", () => {
    expect(
      say([["A", " Runs `npm test`\n  on **all** __files__. More."]]),
    ).toBe("A: Runs npm test on all files.");
  });
  it("counts a blank or markup-only description as none", () => {
    expect(
      say([
        ["A", " \n "],
        ["B", "** **"],
      ]),
    ).toBe("A, B.");
  });
  it("gives titles only for a review findings question", () => {
    expect(
      say(
        [
          ["Fix it (Recommended)", "Now: x."],
          ["Fix none", "y"],
        ],
        "Review findings",
      ),
    ).toBe("Fix it (Recommended), Fix none.");
  });
  it("trims labels and skips empty ones", () => {
    expect(
      say([
        [" A ", ""],
        ["  ", "lost"],
      ]),
    ).toBe("A.");
  });
  it("is empty with no usable option", () => {
    expect(say([])).toBe("");
    expect(say([[" ", "x"]])).toBe("");
  });
});
