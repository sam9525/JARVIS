import { describe, it, expect } from "vitest";
import { askLine } from "../../src/renderer/voice/ask-line";

const q = (
  question: string,
  options: (string | [string, string])[],
  header = "",
) => ({
  question,
  header,
  options: options.map((o) =>
    typeof o === "string"
      ? { label: o, description: "" }
      : { label: o[0], description: o[1] },
  ),
});

describe("askLine", () => {
  it("keeps today's form for one paragraph", () => {
    expect(
      askLine("Self", q("Approve?", ["Approve", "Review in browser"]), false),
    ).toBe("Self asks: Approve?. Options: Approve, Review in browser.");
  });
  it("speaks the summary paragraphs before the question", () => {
    expect(
      askLine(
        "Self",
        q("Built the panel. Tests pass.\n\nMerge it?", ["Yes"]),
        false,
      ),
    ).toBe("Self asks: Built the panel. Tests pass. Merge it?. Options: Yes.");
  });
  it("keeps every sentence of the last paragraph", () => {
    expect(
      askLine(
        "Self",
        q("Summary.\n\nI'll merge into develop. Approve?", ["Yes"]),
        false,
      ),
    ).toBe(
      "Self asks: Summary. I'll merge into develop. Approve?. Options: Yes.",
    );
  });
  it("trims a long summary and keeps the options whole", () => {
    const body = Array.from(
      { length: 40 },
      (_, i) => `Point ${i} is done.`,
    ).join("\n\n");
    const labels = Array.from({ length: 8 }, (_, i) => `option ${i}`);
    const line = askLine("Self", q(`${body}\n\nShip it?`, labels), false);
    expect(line.length).toBeLessThanOrEqual(500);
    expect(line.endsWith(`Ship it?. Options: ${labels.join(", ")}.`)).toBe(
      true,
    );
    expect(line.startsWith("Self asks: Point 0 is done.")).toBe(true);
  });
  it("says only the last paragraph after a jarvis_say this turn", () => {
    expect(askLine("Self", q("Summary.\n\nShip it?", ["Yes"]), true)).toBe(
      "Self asks: Ship it?. Options: Yes.",
    );
  });
  it("says what each option does", () => {
    expect(
      askLine(
        "Self",
        q("Ship it?", [
          ["Yes", "Merges it. Then stops."],
          ["No", "Stops here"],
        ]),
        false,
      ),
    ).toBe("Self asks: Ship it?. Options: Yes: Merges it. No: Stops here.");
  });
  it("falls back to labels when the descriptions do not fit", () => {
    const long = "a".repeat(240);
    expect(
      askLine(
        "Self",
        q("Ship it?", [
          ["Yes", long],
          ["No", long],
        ]),
        false,
      ),
    ).toBe("Self asks: Ship it?. Options: Yes, No.");
  });
  it("gives titles only for review findings", () => {
    expect(
      askLine(
        "Self",
        q("Fix?", [["One", "Now: x."]], "Review findings"),
        false,
      ),
    ).toBe("Self asks: Fix?. Options: One.");
  });
  it("leaves out a summary that would be cut mid-sentence", () => {
    expect(
      askLine(
        "Self",
        q(`${"w".repeat(480)}.\n\nShip it?`, [["Yes", "Merges it."]]),
        false,
      ),
    ).toBe("Self asks: Ship it?. Options: Yes: Merges it.");
  });
  it("says no options when there are none", () => {
    expect(askLine("Self", q("What next?", []), false)).toBe(
      "Self asks: What next?",
    );
  });
});
