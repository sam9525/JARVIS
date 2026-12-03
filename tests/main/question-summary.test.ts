import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import {
  haikuRunner,
  summarizeQuestion,
} from "../../src/main/question-summary";

const reply = (obj: unknown) => JSON.stringify({ result: obj });

describe("summarizeQuestion", () => {
  it("returns the short question and labels from Haiku's JSON", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(
        reply('{"question":"Ship it?","labels":["Yes","No"]}'),
      );
    expect(await summarizeQuestion("long", ["Yes, ship", "No"], run)).toEqual({
      question: "Ship it?",
      labels: ["Yes", "No"],
    });
  });

  it("accepts the JSON inside a code fence", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(
        reply('```json\n{"question":"Ship it?","labels":["Yes"]}\n```'),
      );
    expect(await summarizeQuestion("long", ["Yes, ship"], run)).toEqual({
      question: "Ship it?",
      labels: ["Yes"],
    });
  });

  it("returns null when the label count differs from the parsed options", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(reply('{"question":"Ship it?","labels":["Yes"]}'));
    expect(await summarizeQuestion("long", ["A", "B"], run)).toBeNull();
  });

  it("returns null on bad JSON", async () => {
    expect(
      await summarizeQuestion("r", [], vi.fn().mockResolvedValue("nope")),
    ).toBeNull();
    expect(
      await summarizeQuestion("r", [], vi.fn().mockResolvedValue(reply("{x"))),
    ).toBeNull();
  });

  it("returns null on an empty question", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(reply('{"question":"  ","labels":[]}'));
    expect(await summarizeQuestion("r", [], run)).toBeNull();
  });

  it("returns null when run rejects", async () => {
    const run = vi.fn().mockRejectedValue(new Error("spawn claude ENOENT"));
    expect(await summarizeQuestion("r", [], run)).toBeNull();
  });

  it("returns null when run rejects with a timeout", async () => {
    const run = vi.fn().mockRejectedValue(new Error("timed out"));
    expect(await summarizeQuestion("r", ["A"], run)).toBeNull();
  });

  it("sends the reply on stdin unchanged", async () => {
    const text = 'Run a & b | c "quoted"\nnext line?';
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion(text, [], run);
    expect(run.mock.calls[0][0]).toContain(text);
  });

  it("sends only the last 8000 characters of a long reply", async () => {
    const text = "H".repeat(5000) + "M".repeat(8000);
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion(text, [], run);
    const stdin: string = run.mock.calls[0][0];
    expect(stdin).toContain("M".repeat(8000));
    expect(stdin).not.toContain("H");
  });

  it("passes a 20000 ms timeout", async () => {
    const run = vi.fn().mockResolvedValue("x");
    await summarizeQuestion("r", [], run);
    expect(run.mock.calls[0][1]).toBe(20000);
  });

  it("with no labels it asks for the question only and returns labels []", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(reply('{"question":"Ship it?","labels":[]}'));
    expect(await summarizeQuestion("r", [], run)).toEqual({
      question: "Ship it?",
      labels: [],
    });
    expect(run.mock.calls[0][0]).not.toMatch(/Option labels/);
  });
});

describe("summarizeQuestion error and blank results", () => {
  it("returns null when the CLI reports is_error", async () => {
    const run = vi.fn().mockResolvedValue(
      JSON.stringify({
        result: '{"question":"x","labels":[]}',
        is_error: true,
      }),
    );
    expect(await summarizeQuestion("r", [], run)).toBeNull();
  });

  it("returns null for blank labels", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(reply('{"question":"Q?","labels":["",""]}'));
    expect(await summarizeQuestion("r", ["A", "B"], run)).toBeNull();
  });

  it("trims the question and labels", async () => {
    const run = vi
      .fn()
      .mockResolvedValue(reply('{"question":" Q? ","labels":[" Yes "]}'));
    expect(await summarizeQuestion("r", ["A"], run)).toEqual({
      question: "Q?",
      labels: ["Yes"],
    });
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
