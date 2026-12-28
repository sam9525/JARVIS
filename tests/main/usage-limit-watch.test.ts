import { describe, expect, it, vi } from "vitest";
import {
  FIRST_READ_BYTES,
  createUsageLimitWatch,
  inTurn,
  type UsageLimitHit,
} from "../../src/main/usage-limit-watch";

const CODEX_HIT =
  "You’ve hit your usage limit. Upgrade to Plus to continue using Codex (https://chatgpt.com/explore/plus), or try again at ";

const codexLine = (at: number, reset = "4:32 PM.") =>
  JSON.stringify({
    timestamp: new Date(at).toISOString(),
    type: "event_msg",
    payload: {
      type: "task_complete",
      last_agent_message: null,
      error: {
        message: `${CODEX_HIT}${reset}`,
        codex_error_info: "usage_limit_exceeded",
      },
    },
  });

const antigravityLine = (reset = "1h32m27s") =>
  `E1223 02:22:07.176132   27092 errorreport.go:271] agent executor error: generating and executing: transport error (ResourceExhausted, HTTP 429): Individual quota reached. Please upgrade your subscription to increase your limits. Resets in ${reset}.`;

const NOON = new Date(2026, 11, 28, 12, 0, 0).getTime();

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHarness(
  overrides: Partial<Parameters<typeof createUsageLimitWatch>[0]> = {},
) {
  const files = new Map<string, Buffer>();
  const rollouts = new Map<string, string>();
  const report = vi.fn<(hit: UsageLimitHit) => void>();

  const write = (path: string, text: string) => {
    files.set(path, Buffer.from(text, "utf8"));
  };

  const append = (path: string, text: string) => {
    const prev = files.get(path) ?? Buffer.alloc(0);
    files.set(path, Buffer.concat([prev, Buffer.from(text, "utf8")]));
  };

  const defaultRolloutOf = vi.fn(
    async (sessionId: string) => rollouts.get(sessionId) ?? null,
  );
  const defaultLogOf = vi.fn((key: string) => `/logs/${key}.log`);
  const defaultSize = vi.fn(async (path: string) => {
    const buf = files.get(path);
    if (!buf) throw new Error(`ENOENT: ${path}`);
    return buf.length;
  });
  const defaultReadFrom = vi.fn(async (path: string, offset: number) => {
    const buf = files.get(path);
    if (!buf) throw new Error(`ENOENT: ${path}`);
    return Buffer.from(buf.subarray(offset));
  });

  const deps: Parameters<typeof createUsageLimitWatch>[0] = {
    rolloutOf: defaultRolloutOf,
    logOf: defaultLogOf,
    size: defaultSize,
    readFrom: defaultReadFrom,
    working: () => true,
    now: () => NOON,
    report,
    ...overrides,
  };

  const watch = createUsageLimitWatch(deps);
  return {
    watch,
    files,
    rollouts,
    report,
    deps,
    write,
    append,
    defaultRolloutOf,
    defaultSize,
    defaultReadFrom,
  };
}

describe("inTurn", () => {
  it.each([
    [{ kind: "working" as const }, true],
    [{ kind: "idle" as const }, true],
    [{ kind: "idle" as const, ended: "finished" as const }, false],
    [{ kind: "idle" as const, ended: "failed" as const }, false],
    [{ kind: "asking" as const }, false],
    [{ kind: "blocked" as const }, false],
    [undefined, false],
  ])("reads %o as %s", (row, expected) => {
    expect(inTurn(row)).toBe(expected);
  });
});

describe("createUsageLimitWatch", () => {
  it("reports a Codex limit written after the prompt", async () => {
    const { watch, rollouts, report, write } = makeHarness();
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(2000)}\n`);

    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 4:32 PM",
    });
  });

  it("ignores a Codex limit older than the prompt", async () => {
    const { watch, rollouts, report, write } = makeHarness();
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(1000)}\n`);

    watch.prompted("k", "codex", "s", 2000);
    await watch.tick();

    expect(report).not.toHaveBeenCalled();
  });

  it("finds a rollout that appears after the first tick", async () => {
    const { watch, rollouts, report, write } = makeHarness();
    watch.prompted("k", "codex", "s", 1000);

    await watch.tick();
    expect(report).not.toHaveBeenCalled();

    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(2000)}\n`);

    await watch.tick();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 4:32 PM",
    });
  });

  it("joins a line split across two reads", async () => {
    const { watch, rollouts, report, write, append } = makeHarness();
    const line = codexLine(2000);
    const mid = Math.floor(line.length / 2);

    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", line.slice(0, mid));

    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();
    expect(report).not.toHaveBeenCalled();

    append("/rollouts/s.jsonl", `${line.slice(mid)}\n`);
    await watch.tick();

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 4:32 PM",
    });
  });

  it("reads at most FIRST_READ_BYTES of a large rollout", async () => {
    const { watch, rollouts, report, files, defaultReadFrom } = makeHarness();
    const path = "/rollouts/big.jsonl";
    rollouts.set("s", path);

    const fillerLine = `${JSON.stringify({ type: "event_msg", payload: { pad: "x".repeat(100) } })}\n`;
    const repeats = Math.ceil(
      (3 * 1024 * 1024) / Buffer.byteLength(fillerLine),
    );
    const tail = `${codexLine(2000)}\n`;
    const content = Buffer.from(fillerLine.repeat(repeats) + tail, "utf8");
    files.set(path, content);

    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();

    expect(defaultReadFrom).toHaveBeenCalled();
    expect(defaultReadFrom.mock.calls[0]?.[1]).toBe(
      content.length - FIRST_READ_BYTES,
    );
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 4:32 PM",
    });
  });

  it("starts an Antigravity turn at the log's current size", async () => {
    const { watch, report, write, append } = makeHarness();
    const logPath = "/logs/k.log";
    write(logPath, `${antigravityLine("1h32m27s")}\n`);

    watch.prompted("k", "antigravity", "ag-1", NOON);
    await watch.tick();
    expect(report).not.toHaveBeenCalled();

    append(logPath, `${antigravityLine("2h0m0s")}\n`);
    await watch.tick();

    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith({
      key: "k",
      agent: "antigravity",
      sessionId: "ag-1",
      error: "usage_limit: 2:00 PM",
    });
  });

  it("does not report an idle or closed tab", async () => {
    const { watch, rollouts, report, write } = makeHarness({
      working: () => false,
    });
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(2000)}\n`);

    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();

    expect(report).not.toHaveBeenCalled();
  });

  it("does not report when the turn ended during the read", async () => {
    let isWorking = true;
    const started = deferred();
    const release = deferred();

    const files = new Map<string, Buffer>();
    const path = "/rollouts/s.jsonl";
    files.set(path, Buffer.from(`${codexLine(2000)}\n`, "utf8"));
    const report = vi.fn();

    const watch = createUsageLimitWatch({
      rolloutOf: async () => path,
      logOf: (key) => `/logs/${key}.log`,
      size: async (p) => (files.get(p) ?? Buffer.alloc(0)).length,
      readFrom: async (p, offset) => {
        started.resolve();
        await release.promise;
        return Buffer.from((files.get(p) ?? Buffer.alloc(0)).subarray(offset));
      },
      working: () => isWorking,
      now: () => NOON,
      report,
    });

    watch.prompted("k", "codex", "s", 1000);
    const pendingTick = watch.tick();

    await started.promise;
    isWorking = false;
    release.resolve();
    await pendingTick;

    expect(report).not.toHaveBeenCalled();
  });

  it("does not end a new turn with the old turn's limit", async () => {
    const started = deferred();
    const release = deferred();
    const files = new Map<string, Buffer>();
    const logPath = "/logs/k.log";
    files.set(logPath, Buffer.alloc(0));
    const report = vi.fn();
    let reads = 0;

    const watch = createUsageLimitWatch({
      rolloutOf: async () => null,
      logOf: (key) => `/logs/${key}.log`,
      size: async (p) => files.get(p)?.length ?? 0,
      readFrom: async (p, offset) => {
        reads += 1;
        const snapshot = Buffer.from(
          (files.get(p) ?? Buffer.alloc(0)).subarray(offset),
        );
        if (reads === 1) {
          started.resolve();
          await release.promise;
        }
        return snapshot;
      },
      working: () => true,
      now: () => NOON,
      report,
    });

    watch.prompted("k", "antigravity", "ag-1", NOON);
    files.set(logPath, Buffer.from(`${antigravityLine("1h32m27s")}\n`, "utf8"));

    const firstTick = watch.tick();
    await started.promise;

    watch.prompted("k", "antigravity", "ag-2", NOON + 1000);
    release.resolve();
    await firstTick;
    await watch.tick();

    expect(report).not.toHaveBeenCalled();
  });

  it("check returns the limit and tick then stays silent once admitted", async () => {
    const { watch, rollouts, report, write } = makeHarness();
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(2000)}\n`);

    watch.prompted("k", "codex", "s", 1000);

    const error = await watch.check("k");
    expect(error).toBe("usage_limit: 4:32 PM");
    expect(await watch.check("k")).toBe("usage_limit: 4:32 PM");
    expect(watch.admitEnd("k", error ?? undefined)).toBe(true);

    await watch.tick();
    expect(report).not.toHaveBeenCalled();
  });

  it("drops later turn ends until the next prompt", () => {
    const { watch } = makeHarness();
    watch.prompted("k", "codex", "s", 1000);

    expect(watch.admitEnd("k", "usage_limit: 4:32 PM")).toBe(true);
    expect(watch.admitEnd("k", undefined)).toBe(false);
    expect(watch.admitEnd("k", "usage_limit: 4:32 PM")).toBe(false);

    watch.prompted("k", "codex", "s", 2000);
    expect(watch.admitEnd("k", undefined)).toBe(true);
  });

  it("reports a new limit on the next prompt", async () => {
    const { watch, rollouts, report, write, append, defaultRolloutOf } =
      makeHarness();
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", `${codexLine(1500, "4:32 PM.")}\n`);

    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();
    expect(watch.admitEnd("k", "usage_limit: 4:32 PM")).toBe(true);

    watch.prompted("k", "codex", "s", 2000);
    append("/rollouts/s.jsonl", `${codexLine(2500, "5:15 PM.")}\n`);
    await watch.tick();

    expect(defaultRolloutOf).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenNthCalledWith(1, {
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 4:32 PM",
    });
    expect(report).toHaveBeenNthCalledWith(2, {
      key: "k",
      agent: "codex",
      sessionId: "s",
      error: "usage_limit: 5:15 PM",
    });
  });

  it("a forgotten key admits every turn end again", () => {
    const { watch } = makeHarness();
    watch.prompted("k", "codex", "s", 1000);

    expect(watch.admitEnd("k", "usage_limit")).toBe(true);
    watch.forget("k");
    expect(watch.admitEnd("k", undefined)).toBe(true);
  });

  it("one failing tab does not stop the others", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {
      // suppress expected error log in test output
    });
    try {
      const files = new Map<string, Buffer>();
      files.set(
        "/rollouts/a.jsonl",
        Buffer.from(`${codexLine(2000)}\n`, "utf8"),
      );
      files.set(
        "/rollouts/b.jsonl",
        Buffer.from(`${codexLine(2000)}\n`, "utf8"),
      );
      const report = vi.fn();

      const watch = createUsageLimitWatch({
        rolloutOf: async (id) => `/rollouts/${id}.jsonl`,
        logOf: (key) => `/logs/${key}.log`,
        size: async (p) => (files.get(p) ?? Buffer.alloc(0)).length,
        readFrom: async (p, offset) => {
          if (p === "/rollouts/a.jsonl") throw new Error("EIO");
          return Buffer.from(
            (files.get(p) ?? Buffer.alloc(0)).subarray(offset),
          );
        },
        working: () => true,
        now: () => NOON,
        report,
      });

      watch.prompted("a", "codex", "a", 1000);
      watch.prompted("b", "codex", "b", 1000);
      await watch.tick();

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledTimes(1);
      expect(report).toHaveBeenCalledWith({
        key: "b",
        agent: "codex",
        sessionId: "b",
        error: "usage_limit: 4:32 PM",
      });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("skips no bytes when check overlaps a tick's pending read", async () => {
    const line = `${antigravityLine()}\n`;
    const half = Math.floor(line.length / 2);
    const started = deferred();
    const gate = deferred();
    const offsets: number[] = [];
    let text = "";
    const { watch, report } = makeHarness({
      size: async () => 0,
      readFrom: async (_path, offset) => {
        offsets.push(offset);
        const chunk = Buffer.from(text).subarray(offset);
        if (offsets.length === 1) {
          started.resolve();
          await gate.promise;
        }
        return chunk;
      },
    });
    watch.prompted("k", "antigravity", "s", NOON);
    text = line.slice(0, half);

    const ticking = watch.tick();
    await started.promise;
    text = line;
    const checking = watch.check("k");
    gate.resolve();
    await ticking;

    expect(await checking).toMatch(/^usage_limit: /);
    expect(offsets).toEqual([0, half]);
    expect(report).not.toHaveBeenCalled();
  });

  it("finds a limit line split by a second prompt of the same Codex session", async () => {
    const { watch, rollouts, report, write, append } = makeHarness();
    const line = `${codexLine(3000)}\n`;
    rollouts.set("s", "/rollouts/s.jsonl");
    write("/rollouts/s.jsonl", line.slice(0, 40));
    watch.prompted("k", "codex", "s", 1000);
    await watch.tick();
    expect(report).not.toHaveBeenCalled();

    watch.prompted("k", "codex", "s", 2000);
    append("/rollouts/s.jsonl", line.slice(40));
    await watch.tick();

    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0][0].error).toBe("usage_limit: 4:32 PM");
  });

  it("reports on the next tick after a failed read", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {
      // suppress expected error log in test output
    });
    try {
      const { watch, rollouts, report, write, defaultReadFrom } = makeHarness();
      rollouts.set("s", "/rollouts/s.jsonl");
      write("/rollouts/s.jsonl", `${codexLine(2000)}\n`);
      defaultReadFrom.mockRejectedValueOnce(new Error("EBUSY"));
      watch.prompted("k", "codex", "s", 1000);

      await watch.tick();
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(report).not.toHaveBeenCalled();

      await watch.tick();
      expect(report).toHaveBeenCalledTimes(1);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
