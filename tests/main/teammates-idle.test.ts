import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { teammatesIdle } from "../../src/main/teammates-idle";

const ended =
  JSON.stringify({
    type: "assistant",
    message: { stop_reason: "end_turn", content: [] },
  }) + "\n";
const working =
  JSON.stringify({ type: "user", message: { content: "go" } }) + "\n";

let home: string;
let transcript: string;
let subagents: string;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "teammates-idle-"));
  const project = path.join(home, ".claude", "projects", "p");
  fs.mkdirSync(project, { recursive: true });
  transcript = path.join(project, "s1.jsonl");
  fs.writeFileSync(transcript, "");
  subagents = path.join(project, "s1", "subagents");
});

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

function writeHelper(
  id: string,
  description: string,
  content: string | null,
  options: {
    dir?: string;
    mtime?: number;
    extra?: Record<string, unknown>;
  } = {},
) {
  const dir = options.dir ?? subagents;
  fs.mkdirSync(dir, { recursive: true });
  const meta = {
    taskKind: "in_process_teammate",
    description,
    ...options.extra,
  };
  fs.writeFileSync(
    path.join(dir, `agent-${id}.meta.json`),
    JSON.stringify(meta),
  );
  if (content !== null) {
    const file = path.join(dir, `agent-${id}.jsonl`);
    fs.writeFileSync(file, content);
    if (options.mtime !== undefined) {
      fs.utimesSync(file, options.mtime, options.mtime);
    }
  }
}

describe("teammatesIdle", () => {
  it("an ended helper is idle", () => {
    writeHelper("1", "A", ended);
    expect(teammatesIdle(transcript, ["A"], home)).toBe(true);
  });

  it("a helper with a new turn is working", () => {
    writeHelper("1", "A", ended + working);
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("one working helper is enough", () => {
    writeHelper("1", "A", ended);
    writeHelper("2", "B", working);
    expect(teammatesIdle(transcript, ["A", "B"], home)).toBe(false);
  });

  it("a newer helper marked finished does not hide a working one", () => {
    writeHelper("1", "A", working, { mtime: 1000 });
    writeHelper("2", "A", ended, { mtime: 2000, extra: { finished: true } });
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("a helper without a transcript is working", () => {
    writeHelper("1", "A", null);
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("an older dead helper with the same description does not count", () => {
    writeHelper("1", "A", working, { mtime: 1000 });
    writeHelper("2", "A", ended, { mtime: 2000 });
    expect(teammatesIdle(transcript, ["A"], home)).toBe(true);
  });

  it("two listed helpers with one description both count", () => {
    writeHelper("1", "A", working, { mtime: 1000 });
    writeHelper("2", "A", ended, { mtime: 2000 });
    expect(teammatesIdle(transcript, ["A", "A"], home)).toBe(false);
  });

  it("a half-written last line is working", () => {
    writeHelper("1", "A", ended + '{"type":"us');
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("only the end of a long transcript is read", () => {
    const padding = working.repeat(Math.ceil((100 * 1024) / working.length));
    writeHelper("1", "A", padding + ended);
    expect(teammatesIdle(transcript, ["A"], home)).toBe(true);
  });

  it("an unknown description is not idle", () => {
    writeHelper("1", "A", ended);
    expect(teammatesIdle(transcript, ["Z"], home)).toBe(false);
  });

  it("a meta of another task kind does not count", () => {
    writeHelper("1", "A", ended, { extra: { taskKind: "local_agent" } });
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("a missing folder is not idle", () => {
    expect(teammatesIdle(transcript, ["A"], home)).toBe(false);
  });

  it("a path outside the projects folder is never read", () => {
    const otherProject = path.join(home, "other", "p");
    fs.mkdirSync(otherProject, { recursive: true });
    const otherTranscript = path.join(otherProject, "s1.jsonl");
    fs.writeFileSync(otherTranscript, "");
    writeHelper("1", "A", ended, {
      dir: path.join(otherProject, "s1", "subagents"),
    });
    expect(teammatesIdle(otherTranscript, ["A"], home)).toBe(false);
  });
});
