import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callSignature } from "../../src/shared/call-signature";
import {
  createSubagentWatch,
  readRunningSubagents,
  SUBAGENT_PUSH_MS,
  type RunningSubagent,
} from "../../src/main/subagent-watch";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "subagents-"));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const writeMeta = (id: string, meta: Record<string, unknown>) =>
  fs.writeFile(path.join(dir, `agent-${id}.meta.json`), JSON.stringify(meta));
// the list is ordered by meta mtime, so each test sets it rather than waiting
const writeMetaAt = async (
  id: string,
  meta: Record<string, unknown>,
  seconds: number,
) => {
  await writeMeta(id, meta);
  const file = path.join(dir, `agent-${id}.meta.json`);
  await fs.utimes(file, seconds, seconds);
};
const toJsonl = (lines: unknown[]) =>
  lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") +
  "\n";
const writeLines = (id: string, lines: unknown[]) =>
  fs.writeFile(path.join(dir, `agent-${id}.jsonl`), toJsonl(lines));
const said = (stop_reason: string, extra = {}) => ({
  type: "assistant",
  message: { content: [{ type: "text", text: "Done." }], stop_reason },
  ...extra,
});
const told = (content: unknown) => ({ type: "user", message: { content } });
const INTERRUPTED = "[Request interrupted by user for tool use]";

describe("readRunningSubagents", () => {
  it("lists running agents and skips finished ones", async () => {
    await writeMetaAt("a", { description: "first", finished: false }, 1000);
    await writeMetaAt("b", { description: "second" }, 2000);
    await writeMetaAt("c", { description: "done", finished: true }, 3000);
    const list = await readRunningSubagents(dir);
    expect(list.map((s) => s.description)).toEqual(["first", "second"]);
    expect(list.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("orders by meta mtime, not by name", async () => {
    await writeMetaAt("a", { description: "later" }, 2000);
    await writeMetaAt("b", { description: "earlier" }, 1000);
    const list = await readRunningSubagents(dir);
    expect(list.map((s) => s.id)).toEqual(["b", "a"]);
  });

  it("falls back to agentType, then the id", async () => {
    await writeMetaAt("a", { agentType: "general-purpose" }, 1000);
    await writeMetaAt("b", {}, 2000);
    const list = await readRunningSubagents(dir);
    expect(list.map((s) => s.description)).toEqual(["general-purpose", "b"]);
  });

  it("reads the last tool_use of the transcript as activity", async () => {
    await writeMeta("a", { description: "x" });
    const line = (name: string, input: object) =>
      JSON.stringify({
        type: "assistant",
        message: { content: [{ type: "tool_use", name, input }] },
      });
    await fs.writeFile(
      path.join(dir, "agent-a.jsonl"),
      [
        line("Grep", { pattern: "x" }),
        line("Read", { file_path: "/p/src/a.ts" }),
        JSON.stringify({ type: "user", message: { content: "ok" } }),
      ].join("\n") + "\n",
    );
    const [only] = await readRunningSubagents(dir);
    expect(only.activity).toBe(
      callSignature("Read", { file_path: "/p/src/a.ts" }),
    );
  });

  it("gives an empty activity without a transcript", async () => {
    await writeMeta("a", { description: "x" });
    expect((await readRunningSubagents(dir))[0].activity).toBe("");
  });

  it("returns [] for a missing folder", async () => {
    expect(await readRunningSubagents(path.join(dir, "nope"))).toEqual([]);
  });

  it("skips corrupt meta", async () => {
    await fs.writeFile(path.join(dir, "agent-a.meta.json"), "{nope");
    await writeMeta("b", { description: "ok" });
    expect((await readRunningSubagents(dir)).map((s) => s.id)).toEqual(["b"]);
  });

  it.each([
    ["a finished turn", [told("go"), said("end_turn")]],
    [
      "an API error",
      [told("go"), said("stop_sequence", { isApiErrorMessage: true })],
    ],
    ["an interrupt as text", [told("go"), told(INTERRUPTED)]],
    [
      "an interrupt as blocks",
      [told("go"), told([{ type: "text", text: INTERRUPTED }])],
    ],
    [
      "a finished turn before other line types",
      [said("end_turn"), { type: "attachment" }, { type: "api-request" }],
    ],
    [
      "a finished turn before a half-written line",
      [said("end_turn"), '{"type":"us'],
    ],
  ])(
    "leaves out a subagent whose transcript ends in %s",
    async (_name, lines) => {
      await writeMeta("a", {
        description: "x",
        taskKind: "in_process_teammate",
      });
      await writeLines("a", lines);
      expect(await readRunningSubagents(dir)).toEqual([]);
    },
  );

  it.each([
    ["a tool call", [told("go"), said("tool_use")]],
    [
      "a new message after a finished turn",
      [said("end_turn"), told("one more thing")],
    ],
    ["only its first prompt", [told("go")]],
    ["no user or assistant line", [{ type: "attachment" }]],
  ])("lists a subagent whose transcript ends in %s", async (_name, lines) => {
    await writeMeta("a", { description: "x" });
    await writeLines("a", lines);
    expect((await readRunningSubagents(dir)).map((s) => s.id)).toEqual(["a"]);
  });
});

// The watch tests run on fake timers against an in-memory folder, so the
// throttle is stepped exactly and no assertion waits on the disk.
const MEM = path.join(path.sep, "mem", "subagents");

function memoryFolder(gate?: () => Promise<void>) {
  const files = new Map<string, { text: string; mtimeMs: number }>();
  let clock = 0;
  const reads: string[] = [];
  let listings = 0;
  const missing = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  const get = (file: string) => {
    const entry = files.get(file);
    if (!entry) throw missing();
    return entry;
  };
  const write = (name: string, text: string) =>
    files.set(path.join(MEM, name), { text, mtimeMs: ++clock });
  const remove = (name: string) => files.delete(path.join(MEM, name));
  return {
    io: {
      readdir: async (d: string) => {
        await gate?.();
        listings++;
        if (d !== MEM) throw missing();
        return [...files.keys()].map((f) => path.basename(f));
      },
      stat: async (f: string) => {
        const entry = get(f);
        return { mtimeMs: entry.mtimeMs, size: entry.text.length };
      },
      readFile: async (f: string) => {
        reads.push(f);
        return get(f).text;
      },
      readTail: async (f: string) => {
        reads.push(f);
        return get(f).text;
      },
    },
    write,
    remove,
    writeMeta: (id: string, meta: Record<string, unknown>) =>
      write(`agent-${id}.meta.json`, JSON.stringify(meta)),
    reads,
    listings: () => listings,
  };
}

function setup(folder = memoryFolder()) {
  const emits: RunningSubagent[][] = [];
  let fire: () => void = () => undefined;
  let closed = 0;
  const watch = createSubagentWatch((_k, list) => emits.push(list), {
    io: folder.io,
    now: () => Date.now(),
    watch: (_d, onChange) => {
      fire = onChange;
      return { close: () => void closed++ };
    },
  });
  return { watch, emits, fire: () => fire(), closed: () => closed, folder };
}

const settle = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

describe("createSubagentWatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("emits the initial list and drops an agent once finished", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    await settle();
    expect(s.emits.map((l) => l.length)).toEqual([1]);
    s.folder.writeMeta("a", { description: "one", finished: true });
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits.at(-1)).toEqual([]);
    s.watch.stop("k");
  });

  it("throttles two quick changes into one emit", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    await settle();
    s.folder.writeMeta("b", { description: "two" });
    s.fire();
    s.folder.writeMeta("c", { description: "three" });
    s.fire();
    await settle(SUBAGENT_PUSH_MS - 1);
    expect(s.emits.map((l) => l.length)).toEqual([1]);
    await settle(1);
    expect(s.emits.map((l) => l.length)).toEqual([1, 3]);
    expect(s.folder.listings()).toBe(2);
    s.watch.stop("k");
  });

  it("follow is idempotent and stop emits [] once", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    s.watch.follow("k", MEM);
    await settle();
    s.watch.stop("k");
    s.watch.stop("k");
    expect(s.emits.map((l) => l.length)).toEqual([1, 0]);
    expect(s.closed()).toBe(1);
  });

  it("does not re-read files that did not change", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.folder.write("agent-a.jsonl", "{}\n");
    s.watch.follow("k", MEM);
    await settle();
    expect(s.folder.reads).toHaveLength(2);
    await settle(SUBAGENT_PUSH_MS);
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    // the folder was listed again, but neither file was read again
    expect(s.folder.listings()).toBe(2);
    expect(s.folder.reads).toHaveLength(2);
    s.watch.stop("k");
  });

  it("a change during a slow read gives one more read, not a concurrent one", async () => {
    let release: () => void = () => undefined;
    let slow = true;
    let inFlight = 0;
    let maxInFlight = 0;
    const folder = memoryFolder(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      if (slow) {
        slow = false;
        await new Promise<void>((r) => (release = r));
      }
      inFlight--;
    });
    const s = setup(folder);
    folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    await settle();
    folder.writeMeta("b", { description: "two" });
    s.fire();
    s.fire();
    release();
    await settle(SUBAGENT_PUSH_MS * 2);
    expect(maxInFlight).toBe(1);
    expect(folder.listings()).toBe(2);
    expect(s.emits.map((l) => l.length)).toEqual([2]);
    s.watch.stop("k");
  });

  it("stop emits nothing when the last list was empty", async () => {
    const s = setup();
    s.watch.follow("k", MEM);
    await settle();
    expect(s.folder.listings()).toBe(1);
    s.watch.stop("k");
    expect(s.emits).toEqual([]);
  });

  it("brings a row back when an ended subagent gets a new message", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.folder.write("agent-a.jsonl", toJsonl([told("go"), said("end_turn")]));
    s.watch.follow("k", MEM);
    await settle();
    expect(s.emits).toEqual([]);
    s.folder.write(
      "agent-a.jsonl",
      toJsonl([told("go"), said("end_turn"), told("one more thing")]),
    );
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits.at(-1)).toHaveLength(1);
    s.watch.stop("k");
  });

  it("keeps an ended row away when only its meta file changes", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    await settle();
    expect(s.emits.map((l) => l.length)).toEqual([1]);
    s.folder.write("agent-a.jsonl", toJsonl([told("go"), said("end_turn")]));
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits.at(-1)).toEqual([]);
    const before = s.emits.length;
    s.folder.writeMeta("a", { description: "two" });
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits).toHaveLength(before);
    s.watch.stop("k");
  });

  it("lists the subagent again when its transcript disappears", async () => {
    const s = setup();
    s.folder.writeMeta("a", { description: "one" });
    s.watch.follow("k", MEM);
    await settle();
    expect(s.emits.map((l) => l.length)).toEqual([1]);
    s.folder.write("agent-a.jsonl", toJsonl([told("go"), said("end_turn")]));
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits.at(-1)).toEqual([]);
    s.folder.remove("agent-a.jsonl");
    s.fire();
    await settle(SUBAGENT_PUSH_MS);
    expect(s.emits.at(-1)).toHaveLength(1);
    expect(s.emits.at(-1)?.[0].activity).toBe("");
    s.watch.stop("k");
  });
});
