import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { callSignature } from "../../src/shared/call-signature";
import {
  createSubagentWatch,
  readRunningSubagents,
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("readRunningSubagents", () => {
  it("lists running agents and skips finished ones", async () => {
    await writeMeta("a", { description: "first", finished: false });
    await sleep(20);
    await writeMeta("b", { description: "second" });
    await writeMeta("c", { description: "done", finished: true });
    const list = await readRunningSubagents(dir);
    expect(list.map((s) => s.description)).toEqual(["first", "second"]);
    expect(list.map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("falls back to agentType, then the id", async () => {
    await writeMeta("a", { agentType: "general-purpose" });
    await sleep(20);
    await writeMeta("b", {});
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
});

describe("createSubagentWatch", () => {
  function setup() {
    const emits: RunningSubagent[][] = [];
    let fire: () => void = () => undefined;
    let closed = 0;
    const watch = createSubagentWatch((_k, list) => emits.push(list), {
      watch: (_d, onChange) => {
        fire = onChange;
        return { close: () => void closed++ };
      },
    });
    return { watch, emits, fire: () => fire(), closed: () => closed };
  }

  it("emits the initial list and drops an agent once finished", async () => {
    await writeMeta("a", { description: "one" });
    const s = setup();
    s.watch.follow("k", dir);
    await sleep(50);
    expect(s.emits.map((l) => l.length)).toEqual([1]);
    await writeMeta("a", { description: "one", finished: true });
    s.fire();
    await sleep(700);
    expect(s.emits.at(-1)).toEqual([]);
    s.watch.stop("k");
  });

  it("throttles two quick changes into one emit", async () => {
    await writeMeta("a", { description: "one" });
    const s = setup();
    s.watch.follow("k", dir);
    await sleep(50);
    await writeMeta("b", { description: "two" });
    s.fire();
    await writeMeta("c", { description: "three" });
    s.fire();
    await sleep(700);
    expect(s.emits.map((l) => l.length)).toEqual([1, 3]);
    s.watch.stop("k");
  });

  it("follow is idempotent and stop emits [] once", async () => {
    await writeMeta("a", { description: "one" });
    const s = setup();
    s.watch.follow("k", dir);
    s.watch.follow("k", dir);
    await sleep(50);
    s.watch.stop("k");
    s.watch.stop("k");
    expect(s.emits.map((l) => l.length)).toEqual([1, 0]);
    expect(s.closed()).toBe(1);
  });
});

describe("createSubagentWatch reads", () => {
  const countingIo = (
    onRead: (file: string) => void,
    gate?: () => Promise<void>,
  ) => ({
    readdir: async (d: string) => {
      await gate?.();
      return fs.readdir(d);
    },
    stat: (f: string) => fs.stat(f),
    readFile: async (f: string) => {
      onRead(f);
      return fs.readFile(f, "utf8");
    },
    readTail: async (f: string) => {
      onRead(f);
      return fs.readFile(f, "utf8");
    },
  });

  it("does not re-read files that did not change", async () => {
    await writeMeta("a", { description: "one" });
    await fs.writeFile(path.join(dir, "agent-a.jsonl"), "{}\n");
    const reads: string[] = [];
    let fire: () => void = () => undefined;
    const w = createSubagentWatch(() => undefined, {
      io: countingIo((f) => reads.push(f)),
      watch: (_d, onChange) => {
        fire = onChange;
        return { close: () => undefined };
      },
    });
    w.follow("k", dir);
    await sleep(50);
    expect(reads).toHaveLength(2);
    await sleep(500);
    fire();
    await sleep(100);
    expect(reads).toHaveLength(2);
    w.stop("k");
  });

  it("a change during a slow read gives one more read, not a concurrent one", async () => {
    await writeMeta("a", { description: "one" });
    let release: () => void = () => undefined;
    let slow = true;
    let inFlight = 0;
    let maxInFlight = 0;
    const emits: RunningSubagent[][] = [];
    let fire: () => void = () => undefined;
    const w = createSubagentWatch((_k, l) => emits.push(l), {
      io: countingIo(
        () => undefined,
        async () => {
          inFlight++;
          maxInFlight = Math.max(maxInFlight, inFlight);
          if (slow) {
            slow = false;
            await new Promise<void>((r) => (release = r));
          }
          inFlight--;
        },
      ),
      watch: (_d, onChange) => {
        fire = onChange;
        return { close: () => undefined };
      },
    });
    w.follow("k", dir);
    await sleep(50);
    await writeMeta("b", { description: "two" });
    fire();
    fire();
    release();
    await sleep(700);
    expect(maxInFlight).toBe(1);
    expect(emits.map((l) => l.length)).toEqual([2]);
    w.stop("k");
  });

  it("stop emits nothing when the last list was empty", async () => {
    const emits: RunningSubagent[][] = [];
    const w = createSubagentWatch((_k, l) => emits.push(l), {
      watch: () => ({ close: () => undefined }),
    });
    w.follow("k", dir);
    await sleep(50);
    w.stop("k");
    expect(emits).toEqual([]);
  });
});
