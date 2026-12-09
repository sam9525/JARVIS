import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import {
  haikuRunner,
  summarizeQuestion,
} from "../../src/main/question-summary";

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

  it("returns null result when the option count differs, raw still set", async () => {
    const text = JSON.stringify({
      question: "Q?",
      options: [{ label: "Add it", reply: "A" }],
    });
    const run = vi.fn().mockResolvedValue(JSON.stringify({ result: text }));
    expect(await summarizeQuestion("long", parsedAB, run)).toEqual({
      result: null,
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

describe("summarizeQuestion failures and prompt", () => {
  it("returns the error message as raw when run rejects", async () => {
    const run = vi.fn().mockRejectedValue(new Error("claude timed out"));
    expect(await summarizeQuestion("r", noOptions, run)).toEqual({
      result: null,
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
    ).toEqual({ result: null, raw: "nope" });
    const bad = JSON.stringify({ result: "{x" });
    expect(
      await summarizeQuestion("r", noOptions, vi.fn().mockResolvedValue(bad)),
    ).toEqual({ result: null, raw: "{x" });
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

  it("passes a 20000 ms timeout", async () => {
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion("r", noOptions, run);
    expect(run.mock.calls[0][1]).toBe(20000);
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
