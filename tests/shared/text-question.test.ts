import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { parseTextQuestion } from "../../src/shared/text-question";

const isQuestion = (text: string) => parseTextQuestion(text) !== null;

describe("parseTextQuestion", () => {
  it("reads the last paragraph only", () => {
    expect(isQuestion("Done.\n\nShould I merge it?")).toBe(true);
    expect(isQuestion("Should I?\n\nLet me know if you want changes.")).toBe(
      false,
    );
  });

  it("ignores emphasis marks around the question mark", () => {
    expect(isQuestion("**Next** - is a fresh session fine?**")).toBe(true);
  });

  it("normalises CRLF paragraph breaks", () => {
    expect(isQuestion("Ok?\r\n\r\nAll set.")).toBe(false);
    expect(isQuestion("Ready.\r\n\r\nShip it?")).toBe(true);
  });

  it("is not a question when the last paragraph is a code fence", () => {
    expect(isQuestion("Is this right?\n\n```\nx?\n```")).toBe(false);
  });

  it("is not a question for empty text", () => {
    expect(isQuestion("")).toBe(false);
  });

  it("takes options from the list after the question", () => {
    expect(parseTextQuestion("Which one?\n\n1. Fast\n2. Safe")).toEqual({
      question: "Which one?",
      options: [
        { label: "Fast", description: "", reply: "1. Fast" },
        { label: "Safe", description: "", reply: "2. Safe" },
      ],
    });
  });

  it("a bullet option replies with its label alone", () => {
    const replies = (text: string) =>
      parseTextQuestion(text)?.options.map((o) => o.reply);
    expect(replies("Pick one?\n- Fast\n- Safe")).toEqual(["Fast", "Safe"]);
    expect(replies("Pick one?\n1. Fast\n2. Safe")).toEqual([
      "1. Fast",
      "2. Safe",
    ]);
  });

  it("is not a question when the text before the list has no question mark", () => {
    expect(parseTextQuestion("Pick one:\n- **Keep** it\n- Drop it")).toBeNull();
  });

  it("finds a list directly under the question in the same paragraph", () => {
    const q = parseTextQuestion("Which approach?\n- Keep it\n- Drop it");
    expect(q?.question).toBe("Which approach?");
    expect(q?.options).toHaveLength(2);
  });

  it("takes options from a list before the question paragraph", () => {
    const q = parseTextQuestion(
      "**A.** Cache\n**B.** Rewrite\n\nWhich do you want?",
    );
    expect(q?.question).toBe("Which do you want?");
    expect(q?.options.map((o) => o.label)).toEqual(["Cache", "Rewrite"]);
    expect(q?.options.map((o) => o.reply)).toEqual(["A. Cache", "B. Rewrite"]);
  });

  it("a recap list under a question heading opens nothing", () => {
    expect(
      parseTextQuestion(
        "## What changed?\n\n- Fixed the parser\n- Added tests",
      ),
    ).toBeNull();
    expect(
      parseTextQuestion("**What changed?**\n- Fixed the parser\n- Added tests"),
    ).toBeNull();
  });

  it("a list above a question that says only, with no alternative, is not the options", () => {
    const q = parseTextQuestion(
      "- Fixed the parser\n- Added tests\n\nDid the change only touch the parser?",
    );
    expect(q?.options).toEqual([]);
  });

  it("joins indented continuation lines into the description", () => {
    const q = parseTextQuestion(
      "Which?\n\n1. Fast\n   uses more memory\n2. Safe",
    );
    expect(q?.options[0].description).toBe("uses more memory");
    expect(q?.options[1].description).toBe("");
  });

  it("is not a question when a list follows a statement", () => {
    expect(parseTextQuestion("Done. Changed:\n\n- a\n- b")).toBeNull();
  });

  it("returns no options for more than eight items", () => {
    const items = Array.from({ length: 9 }, (_, i) => `${i + 1}. item ${i}`);
    const q = parseTextQuestion(`Which?\n\n${items.join("\n")}`);
    expect(q?.question).toBe("Which?");
    expect(q?.options).toEqual([]);
  });

  it("ignores a question mark inside an inline code span", () => {
    expect(parseTextQuestion("Use `a?b` here.\n\nDone.")).toBeNull();
  });

  it("returns a question without options for a lone question", () => {
    expect(parseTextQuestion("Should I merge?")).toEqual({
      question: "Should I merge?",
      options: [],
    });
  });
});

describe("parseTextQuestion: not a question", () => {
  it("P1 ignores a question inside a code block with a blank line", () => {
    expect(
      isQuestion(
        "Snippet:\n\n```ts\nconst a = 1;\n\nconst ok = x ? y : z; // why?\n```",
      ),
    ).toBe(false);
    expect(isQuestion('Run:\n\n~~~\nread -p "Go?"\n\necho "done?"\n~~~')).toBe(
      false,
    );
  });

  it("P1 treats an unclosed fence as running to the end", () => {
    expect(isQuestion("Done.\n\n```\nwhy?")).toBe(false);
  });

  it("P2 ignores a heading or bold label over a list of statements", () => {
    expect(
      isQuestion(
        "## Why did it fail?\n\n- The cache was stale\n- The key was wrong",
      ),
    ).toBe(false);
    expect(
      isQuestion("**What changed?**\n\n- Fixed the parser\n- Added tests"),
    ).toBe(false);
    expect(isQuestion("Summary.\n\n### Next steps?")).toBe(false);
  });

  it("P3 ignores a quoted question", () => {
    expect(isQuestion("You asked:\n\n> Can you check the logs?")).toBe(false);
  });

  it("still reads a plain question line over a list", () => {
    expect(
      parseTextQuestion("Which approach?\n\n1. A\n2. B")?.options.map(
        (o) => o.label,
      ),
    ).toEqual(["A", "B"]);
  });
});

describe("parseTextQuestion: real questions", () => {
  it("N1 reads a loose list after the question", () => {
    const q = parseTextQuestion(
      "Which approach?\n\n1. **A** — fast\n\n2. **B** — safe",
    );
    expect(q?.options.map((o) => o.reply)).toEqual([
      "1. A — fast",
      "2. B — safe",
    ]);
    expect(
      parseTextQuestion("Which one?\n\n- A\n\n- B\n\n- C")?.options,
    ).toHaveLength(3);
  });

  it("ignores a ? inside inline code but keeps a real question around code", () => {
    expect(isQuestion("Made `timeout?` optional in the config.")).toBe(false);
    expect(isQuestion("Should I rename `foo` to `bar`?")).toBe(true);
  });

  it("N3 reads a bold label whose colon is inside the bold", () => {
    expect(isQuestion("**Next:** Tell me which one you want.")).toBe(true);
  });

  it("N2 reads a question followed by a short tail", () => {
    expect(isQuestion("Want me to open a PR? Let me know.")).toBe(true);
    expect(isQuestion("Should I also update the docs? (It is optional.)")).toBe(
      true,
    );
    expect(isQuestion("Is it done? " + "x".repeat(81) + ".")).toBe(false);
  });

  it("N2 ignores a tail on another line and a ? that ends no sentence", () => {
    expect(isQuestion("Did the build pass?\nYes, it is green.")).toBe(false);
    expect(isQuestion("Updated the URL to https://x.com/a?b=1.")).toBe(false);
    expect(isQuestion("I used a ? b : c in the helper.")).toBe(false);
  });

  it("N3 reads a request to choose with no question mark", () => {
    expect(
      isQuestion(
        "Options above.\n\n**Next** - Reply with A or B, or correct anything above.",
      ),
    ).toBe(true);
    expect(
      isQuestion("Which one?\n\n1. A\n2. B\n\nOr tell me something else."),
    ).toBe(true);
    expect(isQuestion("Pick one of the two.")).toBe(true);
    expect(isQuestion("Choose the branch name.")).toBe(true);
    expect(isQuestion("All tests pass. The build is green.")).toBe(false);
  });

  it("N3 reads the real missed message and its Option lines", () => {
    const text = readFileSync(
      join(__dirname, "../fixtures/text-question/choice-request.md"),
      "utf8",
    );
    const q = parseTextQuestion(text);
    expect(q).not.toBeNull();
    expect(q?.options.map((o) => o.reply)).toEqual(["A", "B"]);
  });

  it("a follow-up tail never makes a code-only question count", () => {
    expect(
      parseTextQuestion(
        "Run `which node?` first. For example, in a new shell.",
      ),
    ).toBeNull();
    expect(
      parseTextQuestion("```\nok?\n```\n\nFor example, run it twice."),
    ).toBeNull();
  });

  it("a question-and-answer list is a report, not a question", () => {
    expect(
      parseTextQuestion(
        "**What I found**\n- Why does it fail? Because the cache is stale.\n- Does it retry? Yes, twice, and each retry waits longer than the one before it did, up to a limit.",
      ),
    ).toBeNull();
  });

  it("a rhetorical question before a colon and a file list stays closed", () => {
    expect(
      parseTextQuestion(
        "Does the build work? Yes. Files changed:\n- a.ts\n- b.ts",
      ),
    ).toBeNull();
  });

  it("an explanatory question followed by an example stays closed", () => {
    expect(
      parseTextQuestion(
        "Why does this matter? For example, when the cache fills, every read falls back to disk and the page slows down for everyone.",
      ),
    ).toBeNull();
  });

  it("keeps a literal {{1}} in the question", () => {
    expect(
      parseTextQuestion("Should the template render {{1}} here?")?.question,
    ).toBe("Should the template render {{1}} here?");
  });

  it("an Or tail that explains instead of offering an alternative stays closed", () => {
    expect(
      parseTextQuestion(
        "The fix is in.\n\nWhy did it break? Or rather, why did it ever work: the old loader read the file twice, and the second read masked the first.",
      ),
    ).toBeNull();
  });

  it("parses a huge input of closing parentheses quickly", () => {
    const started = performance.now();
    parseTextQuestion(")".repeat(100_000));
    parseTextQuestion(`${"\n".repeat(100_000)}x`);
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('reads Reply "A" or "B" as a choice with quoted buttons', () => {
    const q = parseTextQuestion(
      'Plan is above.\n\n**Next** - Reply "A" or "B", or correct anything above.',
    );
    expect(q?.options.map((o) => [o.label, o.reply])).toEqual([
      ["A", "A"],
      ["B", "B"],
    ]);
    expect(q?.question.startsWith("**Next**")).toBe(false);
  });

  it("takes three quoted words", () => {
    expect(
      parseTextQuestion('Done.\n\nReply "A", "B" or "C".')?.options.map(
        (o) => o.reply,
      ),
    ).toEqual(["A", "B", "C"]);
  });

  it("takes only the quoted words after the last reply", () => {
    expect(
      parseTextQuestion(
        'Done.\n\nReply to "check" with "A" or "B".',
      )?.options.map((o) => o.reply),
    ).toEqual(["A", "B"]);
  });

  it('reads Reply "A" and ... as a question with no buttons', () => {
    const q = parseTextQuestion(
      'Done.\n\n**Next** - Reply "A" and I will add the line, or do option B yourself.',
    );
    expect(q?.question).toContain('Reply "A"');
    expect(q?.options).toEqual([]);
  });

  it("does not read 'Reply is below' as a question", () => {
    expect(
      parseTextQuestion("Here is the summary.\n\nReply is below."),
    ).toBeNull();
  });

  it("a statement quoting a server reply is not a question", () => {
    expect(
      parseTextQuestion(
        'Fixed the webhook.\n\nThe server reply "200 OK" confirms the fix.',
      ),
    ).toBeNull();
  });

  it("marks a bold Separately line as aside", () => {
    const q = parseTextQuestion(
      "Done.\n\n**Separately:** the sign-in ends Friday. Do you want this next?",
    );
    expect(q?.aside).toBe(true);
  });

  it("reply earlier in the text is not a choice request", () => {
    expect(
      parseTextQuestion(
        'Reply "A" or "B" was the old prompt.\n\nThe build passed and is merged.',
      ),
    ).toBeNull();
  });

  it("reads the question above a closing Separately line", () => {
    const q = parseTextQuestion(
      '**Next** - Reply "A" or "B".\n\nSeparately: the sign-in ends Friday. Do you want this next?',
    );
    expect(q?.aside).toBeUndefined();
    expect(q?.options.map((o) => o.reply)).toEqual(["A", "B"]);
  });

  it("marks a question that only the Separately line asks as aside", () => {
    const q = parseTextQuestion(
      "The page is live.\n\nSeparately: the sign-in ends Friday. Do you want this next?",
    );
    expect(q?.aside).toBe(true);
    expect(q?.question).toContain("Do you want this next?");
  });

  it("strips a trailing marker before looking for Separately", () => {
    expect(
      parseTextQuestion(
        "The page is live.\n\nSeparately: Do you want this next?\n\nINGEST_COMPLETE",
      )?.aside,
    ).toBe(true);
  });

  it("finds the closing question of a long reply under a Separately line", () => {
    const filler = Array.from(
      { length: 60 },
      (_, i) => `Paragraph ${i} explains a step of the work in plain words.`,
    ).join("\n\n");
    const q = parseTextQuestion(
      `${filler}\n\n**Next** - Reply "A" or "B".\n\nSeparately: the sign-in ends Friday. Do you want this next?`,
    );
    expect(q?.options.map((o) => o.reply)).toEqual(["A", "B"]);
    expect(q?.aside).toBeUndefined();
  });

  it("reads a text that is only a Separately line as aside", () => {
    expect(parseTextQuestion("Separately: Do you want this next?")?.aside).toBe(
      true,
    );
  });
});

type RealCase = {
  name: string;
  source: string;
  message: string;
  expect: null | { question: string; options: string[] };
};
const realCases: RealCase[] = JSON.parse(
  readFileSync(
    join(__dirname, "../fixtures/text-question/real-cases.json"),
    "utf8",
  ),
);

describe("parseTextQuestion on real replies", () => {
  it.each(realCases)("$name", ({ message, expect: want }) => {
    const got = parseTextQuestion(message);
    if (want === null) return expect(got).toBeNull();
    expect(got?.question).toBe(want.question);
    expect(got?.options.map((o) => o.label)).toEqual(want.options);
  });
});
