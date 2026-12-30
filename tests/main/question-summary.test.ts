import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import {
  cliResult,
  haikuRunner,
  readSummary,
  SUMMARY_RULES,
  summarizeQuestion,
  textQuestionPrompt,
} from "../../src/main/question-summary";
import type { AskPrompt } from "../../src/main/ask-mapper";

const body = (obj: unknown) => JSON.stringify({ result: JSON.stringify(obj) });
const parsedAB = {
  question: "Which one?",
  options: [
    { label: "Option A", description: "d", reply: "A" },
    { label: "Option B", description: "", reply: "B" },
  ],
};
const noOptions = { question: "Parsed Q?", options: [] };

describe("summarizeQuestion with parsed options", () => {
  it("keeps the parser's replies and descriptions, takes Haiku's text", async () => {
    const run = vi.fn().mockResolvedValue(
      body({
        question: "Q?",
        options: [
          { label: "Add it", reply: "A" },
          { label: "Skip", reply: "B" },
        ],
      }),
    );
    const { result } = await summarizeQuestion("long", parsedAB, run);
    expect(result).toEqual({
      question: "Q?",
      options: [
        { label: "Add it", description: "d", reply: "A" },
        { label: "Skip", description: "", reply: "B" },
      ],
    });
  });

  it("returns Haiku's summary with the rewrite", async () => {
    const run = vi.fn().mockResolvedValue(
      body({
        question: "Q?",
        summary: "Did X.",
        options: [
          { label: "Add it", reply: "A" },
          { label: "Skip", reply: "B" },
        ],
      }),
    );
    const out = await summarizeQuestion("long", parsedAB, run);
    expect(out.summary).toBe("Did X.");
    expect(out.result).toEqual({
      question: "Q?",
      options: [
        { label: "Add it", description: "d", reply: "A" },
        { label: "Skip", description: "", reply: "B" },
      ],
    });
  });

  it("keeps the summary when the option count differs", async () => {
    const text = JSON.stringify({
      question: "Q?",
      summary: "Did X.",
      options: [{ label: "Add it", reply: "A" }],
    });
    const run = vi.fn().mockResolvedValue(JSON.stringify({ result: text }));
    expect(await summarizeQuestion("long", parsedAB, run)).toEqual({
      result: null,
      summary: "Did X.",
      raw: text,
    });
  });

  it("summary is null when blank or missing", async () => {
    const blankRun = vi
      .fn()
      .mockResolvedValue(body({ question: "Q?", summary: "  ", options: [] }));
    expect(
      (await summarizeQuestion("r", noOptions, blankRun)).summary,
    ).toBeNull();
    const missingRun = vi
      .fn()
      .mockResolvedValue(body({ question: "Q?", options: [] }));
    expect(
      (await summarizeQuestion("r", noOptions, missingRun)).summary,
    ).toBeNull();
  });

  it("summary survives a blank question", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(body({ question: "  ", summary: "S.", options: [] }));
    const out = await summarizeQuestion("r", noOptions, run);
    expect(out.result).toBeNull();
    expect(out.summary).toBe("S.");
  });

  it("returns null result when the option count differs, raw still set", async () => {
    const text = JSON.stringify({
      question: "Q?",
      options: [{ label: "Add it", reply: "A" }],
    });
    const run = vi.fn().mockResolvedValue(JSON.stringify({ result: text }));
    expect(await summarizeQuestion("long", parsedAB, run)).toEqual({
      result: null,
      summary: null,
      raw: text,
    });
  });
});

describe("summarizeQuestion with no parsed options", () => {
  const ask = async (replyText: string, options: unknown[]) => {
    const run = vi.fn().mockResolvedValue(body({ question: "Q?", options }));
    return (await summarizeQuestion(replyText, noOptions, run)).result;
  };

  it("keeps Haiku's options found in the last paragraph", async () => {
    const text =
      'Intro.\n\nReply "A" and I will add the line, or do option B yourself.';
    expect(
      await ask(text, [
        { label: "Add it", reply: "A" },
        { label: "Do it myself", reply: "option B" },
      ]),
    ).toEqual({
      question: "Q?",
      options: [
        { label: "Add it", description: "", reply: "A" },
        { label: "Do it myself", description: "", reply: "option B" },
      ],
    });
  });

  it("drops all options when a reply is missing from the last paragraph", async () => {
    const text = "Option B is the other way.\n\nReply A to continue.";
    expect(await ask(text, [{ label: "Other", reply: "B" }])).toEqual({
      question: "Q?",
      options: [],
    });
  });

  it("does not match a one-letter reply against the article a", async () => {
    expect(
      await ask("Intro.\n\ndo a check, or reply B", [
        { label: "First", reply: "A" },
        { label: "Second", reply: "B" },
      ]),
    ).toEqual({ question: "Q?", options: [] });
  });

  it("keeps one-letter replies that appear as capitals", async () => {
    expect(
      (
        await ask('Intro.\n\nReply "A" or "B"', [
          { label: "First", reply: "A" },
          { label: "Second", reply: "B" },
        ])
      )?.options.map((o) => o.reply),
    ).toEqual(["A", "B"]);
  });

  it("strips one pair of surrounding quotes from a reply", async () => {
    expect(
      (
        await ask('Intro.\n\nReply "A" or "B"', [
          { label: "First", reply: '"A"' },
          { label: "Second", reply: '"B"' },
        ])
      )?.options.map((o) => o.reply),
    ).toEqual(["A", "B"]);
  });

  it("matches case-insensitively", async () => {
    expect(
      await ask("Intro.\r\n\r\ndo Option b yourself", [
        { label: "Mine", reply: "option B" },
      ]),
    ).toEqual({
      question: "Q?",
      options: [{ label: "Mine", description: "", reply: "option B" }],
    });
  });

  it("ignores fenced blocks and a trailing marker line", async () => {
    const text = "Pick.\n\nReply A to go.\n\n```\nB\n```\n\nQUESTION_END";
    expect(await ask(text, [{ label: "Go", reply: "A" }])).toMatchObject({
      options: [{ reply: "A" }],
    });
  });

  it("drops options for a reply over 40 characters", async () => {
    const long = "A".repeat(41);
    expect(await ask(long, [{ label: "L", reply: long }])).toEqual({
      question: "Q?",
      options: [],
    });
  });

  it("drops options when there are more than 8", async () => {
    const many = Array.from({ length: 9 }, () => ({ label: "L", reply: "A" }));
    expect(await ask("Reply A", many)).toEqual({
      question: "Q?",
      options: [],
    });
  });
});

describe("summarizeQuestion yes/no buttons", () => {
  const YES_NO = [
    { label: "Do it", reply: "yes" },
    { label: "Leave it", reply: "no" },
  ];
  const replies = async (
    question: string,
    options: unknown[] = YES_NO,
    rewrite = "Q?",
  ) => {
    const run = vi.fn().mockResolvedValue(body({ question: rewrite, options }));
    const parsed = { question, options: [] };
    const { result } = await summarizeQuestion(
      `Intro.\n\n${question}`,
      parsed,
      run,
    );
    return result?.options.map((o) => o.reply);
  };

  it.each([
    "Do you want this next?",
    "Separately: line 44 holds a stray `s`; do you want this checked next?",
    "**Next** - Do you want this?",
    "Tell me whether you want me to propose a change. I will wait.",
    "Does this match what you meant?",
    "Does `a, or b` work?",
    "Should I start with both changes: the wait, and the daily report?",
    "Would you like me to push?",
    "Can I push?",
  ])("keeps yes and no for %s", async (question) => {
    expect(await replies(question)).toEqual(["yes", "no"]);
  });

  it("accepts any case and one pair of quotes", async () => {
    expect(
      await replies("Do you want this next?", [
        { label: "Do it", reply: '"Yes"' },
        { label: "Leave it", reply: "NO" },
      ]),
    ).toEqual(["Yes", "NO"]);
  });

  it.each([
    "What bothers you, is it the size?",
    "One more thing: what bothers you?",
    "Before I start, what should the default be: is 60s right?",
    "Did the build pass? Should I merge?",
    "Did the build pass?\nShould I merge?",
    "Do you want this? (And what bothers you?)",
    "Do you want to add it, or start it?",
    "Should I do X or should I do Y?",
    "Does it fit, and which way should I build it?",
    "Tell me whether to keep it, or delete it.",
    "Can you tell me which port it uses?",
    "Do you know what broke it?",
    "Do you want this, and should I push?",
    "Do you want this - which one is it?",
    "Can you paste the error output?",
    "Could you tell me the port?",
    "Can you confirm which port it uses?",
    "Do you remember which one failed?",
    "Can you tell me in which file it lives?",
    "Do you want this? Also tell me what name to use.",
    "Tell me if you want A. Tell me which port to use.",
  ])("drops yes and no for %s", async (question) => {
    expect(await replies(question)).toEqual([]);
  });

  it("judges the session's question, not Haiku's rewrite", async () => {
    expect(
      await replies("What bothers you?", YES_NO, "Do you want this?"),
    ).toEqual([]);
  });

  it("still checks every other word in a mixed set", async () => {
    const mixed = [
      { label: "Approve", reply: "approve" },
      { label: "Not yet", reply: "no" },
    ];
    expect(await replies("Do you approve this design?", mixed)).toEqual([
      "approve",
      "no",
    ]);
    expect(await replies("Do you want this next?", mixed)).toEqual([]);
  });
});

describe("summarizeQuestion failures and prompt", () => {
  it("returns the error message as raw when run rejects", async () => {
    const run = vi.fn().mockRejectedValue(new Error("claude timed out"));
    expect(await summarizeQuestion("r", noOptions, run)).toEqual({
      result: null,
      summary: null,
      raw: "claude timed out",
    });
  });

  it("returns result null and the text as raw on bad JSON", async () => {
    expect(
      await summarizeQuestion(
        "r",
        noOptions,
        vi.fn().mockResolvedValue("nope"),
      ),
    ).toEqual({ result: null, summary: null, raw: "nope" });
    const bad = JSON.stringify({ result: "{x" });
    expect(
      await summarizeQuestion("r", noOptions, vi.fn().mockResolvedValue(bad)),
    ).toEqual({ result: null, summary: null, raw: "{x" });
  });

  it("accepts the JSON inside a code fence", async () => {
    const run = vi.fn().mockResolvedValue(
      JSON.stringify({
        result: '```json\n{"question":"Ship it?","options":[]}\n```',
      }),
    );
    expect((await summarizeQuestion("r", noOptions, run)).result).toEqual({
      question: "Ship it?",
      options: [],
    });
  });

  it("returns null when the CLI reports is_error", async () => {
    const run = vi.fn().mockResolvedValue(
      JSON.stringify({
        result: '{"question":"x","options":[]}',
        is_error: true,
      }),
    );
    expect((await summarizeQuestion("r", noOptions, run)).result).toBeNull();
  });

  it("returns null on a blank question", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(body({ question: "  ", options: [] }));
    expect((await summarizeQuestion("r", noOptions, run)).result).toBeNull();
  });

  it("sends the parsed question, the Reply: line and only the last 20000 characters", async () => {
    const text = "H".repeat(10_000) + "M".repeat(20_000);
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion(text, parsedAB, run);
    const stdin: string = run.mock.calls[0][0];
    expect(stdin).toContain("Which one?");
    expect(stdin).toMatch(/^Reply:$/m);
    expect(stdin).toContain("M".repeat(20_000));
    expect(stdin).not.toContain("H");
  });

  it("the prompt asks for a summary and only the question", async () => {
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion("r", parsedAB, run);
    const stdin: string = run.mock.calls[0][0];
    expect(SUMMARY_RULES.length).toBeGreaterThan(0);
    for (const rule of SUMMARY_RULES) expect(stdin).toContain(rule);
    expect(stdin).toContain('"summary"');
    expect(stdin).toContain("Summary rules:");
    expect(stdin).not.toContain("Include the facts needed to choose.");
  });

  it("the prompt asks for yes and no, and one entry per parsed option", async () => {
    const YES_NO_LINE =
      "For a yes/no question, return exactly two options, with the replies yes and no.";
    const PER_OPTION_LINE =
      "Ask about these options, and return exactly one entry for each, in this order.";
    const promptFor = async (parsed: typeof parsedAB | typeof noOptions) => {
      const run = vi.fn().mockResolvedValue("x");
      await summarizeQuestion("r", parsed, run);
      return run.mock.calls[0][0] as string;
    };
    const withOptions = await promptFor(parsedAB);
    const without = await promptFor(noOptions);
    expect(withOptions).toContain(YES_NO_LINE);
    expect(without).toContain(YES_NO_LINE);
    expect(withOptions).toContain(PER_OPTION_LINE);
    expect(without).not.toContain(PER_OPTION_LINE);
  });

  it("passes a 20000 ms timeout", async () => {
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion("r", noOptions, run);
    expect(run.mock.calls[0][1]).toBe(20000);
  });
});

describe("cliResult, readSummary and textQuestionPrompt", () => {
  const basePrompt: AskPrompt = {
    workspaceId: "ws-1",
    sessionKey: "ws-1:s1",
    sessionId: "s1",
    source: "text",
    ts: 1000,
    questions: [
      {
        question: "Which one?",
        header: "",
        multiSelect: false,
        options: [
          { label: "Option A", description: "d", reply: "A" },
          { label: "Option B", description: "", reply: "B" },
        ],
      },
    ],
  };

  it("cliResult strips fences, flags is_error, returns null text for non-string result, throws on bad JSON", () => {
    expect(
      cliResult(
        JSON.stringify({ result: '```json\n{"a":1}\n```', is_error: false }),
      ),
    ).toEqual({ text: '{"a":1}', isError: false });
    expect(
      cliResult(JSON.stringify({ result: "oops", is_error: true })),
    ).toEqual({ text: "oops", isError: true });
    expect(cliResult(JSON.stringify({ result: 42 }))).toEqual({
      text: null,
      isError: false,
    });
    expect(() => cliResult("not json")).toThrow();
  });

  it("readSummary trims non-empty strings and returns null otherwise", () => {
    expect(readSummary("  Did X.  ")).toBe("Did X.");
    expect(readSummary("   ")).toBeNull();
    expect(readSummary("")).toBeNull();
    expect(readSummary(null)).toBeNull();
    expect(readSummary(123)).toBeNull();
  });

  it("textQuestionPrompt applies labels, keeps replies, sets summary", () => {
    const out = textQuestionPrompt(basePrompt, {
      result: {
        question: "Pick A or B?",
        options: [
          { label: "Add it", description: "", reply: "X" },
          { label: "Skip", description: "", reply: "Y" },
        ],
      },
      summary: "Did X.",
      raw: "",
    });
    expect(out).toEqual({
      ...basePrompt,
      summary: "Did X.",
      questions: [
        {
          question: "Pick A or B?",
          header: "",
          multiSelect: false,
          options: [
            { label: "Add it", description: "d", reply: "A" },
            { label: "Skip", description: "", reply: "B" },
          ],
        },
      ],
    });
  });

  it("textQuestionPrompt keeps the parsed question when result is null but sets summary", () => {
    expect(
      textQuestionPrompt(basePrompt, {
        result: null,
        summary: "Did X.",
        raw: "",
      }),
    ).toEqual({
      ...basePrompt,
      summary: "Did X.",
    });
    expect(
      textQuestionPrompt(basePrompt, {
        result: null,
        summary: null,
        raw: "",
      }),
    ).toEqual(basePrompt);
  });
});

describe("haikuRunner", () => {
  it("rejects at the deadline even when the child never closes", async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
      stdin: { on: vi.fn(), end: vi.fn() },
      pid: undefined,
      kill: vi.fn(),
    });
    const spawnFake = vi.fn().mockReturnValue(child);
    const run = haikuRunner(
      join(tmpdir(), "question-summary-test"),
      spawnFake as never,
    );
    const outcome = run("hello", 50).then(
      () => "resolved",
      (e: Error) => e.message,
    );
    expect(await outcome).toBe("claude timed out");
    expect(child.stdin.end).toHaveBeenCalledWith("hello");
  });

  it("isolates the call and keeps the prompt off the command line", async () => {
    const child = Object.assign(new EventEmitter(), {
      stdout: Object.assign(new EventEmitter(), { setEncoding: vi.fn() }),
      stdin: { on: vi.fn(), end: vi.fn() },
      pid: undefined,
      kill: vi.fn(),
    });
    const spawnFake = vi.fn().mockReturnValue(child);
    const run = haikuRunner(
      join(tmpdir(), "question-summary-test"),
      spawnFake as never,
    );
    const outcome = run("secret & prompt", 5000);
    await vi.waitFor(() => expect(spawnFake).toHaveBeenCalled());
    const argv = (spawnFake.mock.calls[0][1] as string[]).join(" ");
    expect(argv).toContain("--strict-mcp-config");
    expect(argv).toContain(
      "--tools  --setting-sources  --disable-slash-commands",
    );
    expect(argv).not.toContain("secret");
    expect(child.stdout.setEncoding).toHaveBeenCalledWith("utf8");
    expect(child.stdin.end).toHaveBeenCalledWith("secret & prompt");
    child.emit("close", 0);
    await outcome;
  });
});
