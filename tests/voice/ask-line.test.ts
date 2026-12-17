import { describe, it, expect } from "vitest";
import { askLine } from "../../src/renderer/voice/ask-line";

describe("askLine", () => {
  it("keeps today's form for one paragraph", () => {
    expect(
      askLine("Self", "Approve?", ["Approve", "Review in browser"], false),
    ).toBe("Self asks: Approve?. Options: Approve, Review in browser.");
  });
  it("speaks the summary paragraphs before the question", () => {
    expect(
      askLine(
        "Self",
        "Built the panel. Tests pass.\n\nMerge it?",
        ["Yes"],
        false,
      ),
    ).toBe("Self asks: Built the panel. Tests pass. Merge it?. Options: Yes.");
  });
  it("keeps every sentence of the last paragraph", () => {
    expect(
      askLine(
        "Self",
        "Summary.\n\nI'll merge into develop. Approve?",
        ["Yes"],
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
    const line = askLine("Self", `${body}\n\nShip it?`, labels, false);
    expect(line.length).toBeLessThanOrEqual(500);
    expect(line.endsWith(`Ship it?. Options: ${labels.join(", ")}.`)).toBe(
      true,
    );
    expect(line.startsWith("Self asks: Point 0 is done.")).toBe(true);
  });
  it("says only the last paragraph after a jarvis_say this turn", () => {
    expect(askLine("Self", "Summary.\n\nShip it?", ["Yes"], true)).toBe(
      "Self asks: Ship it?. Options: Yes.",
    );
  });
});
