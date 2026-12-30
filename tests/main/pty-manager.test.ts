/* eslint-disable @typescript-eslint/no-empty-function */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLAUDE_MODELS,
  claudeCommand,
  isClaudeModel,
} from "../../src/main/agents/claude";
import { MAIN_AGENT_ENV } from "../../src/main/main-agent";
import {
  KILL_WAIT_MS,
  createPtyManager,
  type PtyLike,
  type SpawnOpts,
  type SpawnFn,
} from "../../src/main/pty-manager";
import type { Workspace } from "../../src/shared/types";

const ws = (id: string): Workspace => ({
  id,
  name: id,
  rootPath: `D:\\proj\\${id}`,
  kind: "code",
  sourceId: "gitnexus",
});

function fakePty() {
  let dataCb: (d: string) => void = () => {};
  let exitCb: (e: { exitCode: number }) => void = () => {};
  const p: PtyLike & {
    emitData: (d: string) => void;
    emitExit: (c: number) => void;
  } = {
    onData: (cb) => {
      dataCb = cb;
    },
    onExit: (cb) => {
      exitCb = cb;
    },
    write: vi.fn(),
    resize: vi.fn(),
    kill: vi.fn(),
    emitData: (d) => dataCb(d),
    emitExit: (c) => exitCb({ exitCode: c }),
  };
  return p;
}

describe("pty-manager", () => {
  it("passes --dangerously-skip-permissions only when asked", () => {
    const calls: string[][] = [];
    const spawn: SpawnFn = (_file, args) => {
      calls.push(args);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: () => {}, onExit: () => {} });
    mgr.launch("a", ws("a").rootPath, 80, 24);
    mgr.launch("b", ws("b").rootPath, 80, 24, true);
    expect(calls[0]).not.toContain("--dangerously-skip-permissions");
    expect(calls[1]).toContain("--dangerously-skip-permissions");
  });

  it("spawns once per workspace and forwards data/exit with the workspace id", () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const spawn: SpawnFn = () => {
      const p = fakePty();
      spawned.push(p);
      return p;
    };
    const onData = vi.fn();
    const onExit = vi.fn();
    const mgr = createPtyManager(spawn, { onData, onExit });

    mgr.launch("a", ws("a").rootPath, 80, 24);
    mgr.launch("a", ws("a").rootPath, 80, 24); // second launch while running = no-op
    expect(spawned).toHaveLength(1);

    spawned[0].emitData("hello");
    expect(onData).toHaveBeenCalledWith("a", "hello");

    spawned[0].emitExit(0);
    expect(onExit).toHaveBeenCalledWith("a", 0);

    mgr.launch("a", ws("a").rootPath, 80, 24); // relaunch after exit spawns again
    expect(spawned).toHaveLength(2);
  });

  it("routes write/resize to the right pty and ignores unknown ids", () => {
    const ptys: Record<string, ReturnType<typeof fakePty>> = {};
    const spawn: SpawnFn = (_f, _a, opts) => {
      const p = fakePty();
      ptys[opts.cwd] = p;
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("a", ws("a").rootPath, 80, 24);
    mgr.launch("b", ws("b").rootPath, 80, 24);

    mgr.write("a", "ls\r");
    expect(ptys["D:\\proj\\a"].write).toHaveBeenCalledWith("ls\r");
    expect(ptys["D:\\proj\\b"].write).not.toHaveBeenCalled();

    mgr.resize("b", 100, 30);
    expect(ptys["D:\\proj\\b"].resize).toHaveBeenCalledWith(100, 30);

    mgr.write("nope", "x"); // no throw
    mgr.resize("nope", 1, 1); // no throw
  });

  it("killAll kills every running pty", () => {
    const ptys: ReturnType<typeof fakePty>[] = [];
    const spawn: SpawnFn = () => {
      const p = fakePty();
      ptys.push(p);
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("a", ws("a").rootPath, 80, 24);
    mgr.launch("b", ws("b").rootPath, 80, 24);
    mgr.killAll();
    expect(ptys[0].kill).toHaveBeenCalled();
    expect(ptys[1].kill).toHaveBeenCalled();
  });

  it("write reports whether a pty actually received the data", () => {
    const mgr = createPtyManager(() => fakePty(), {
      onData: vi.fn(),
      onExit: vi.fn(),
    });
    mgr.launch("a", ws("a").rootPath, 80, 24);
    expect(mgr.write("a", "hi")).toBe(true);
    // regression guard: this used to be a silent no-op
    expect(mgr.write("nope", "hi")).toBe(false);
  });

  it("has() tracks launch and exit", () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const spawn: SpawnFn = () => {
      const p = fakePty();
      spawned.push(p);
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    expect(mgr.has("a")).toBe(false);
    mgr.launch("a", ws("a").rootPath, 80, 24);
    expect(mgr.has("a")).toBe(true);
    spawned[0].emitExit(0);
    expect(mgr.has("a")).toBe(false);
  });

  it("launches a session key in its own cwd with JARVIS_SESSION set", () => {
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("d:/r#2", "d:/r/.worktrees/2", 80, 24);
    expect(opts[0].cwd).toBe("d:/r/.worktrees/2");
    expect(opts[0].env.JARVIS_SESSION).toBe("d:/r#2");
    mgr.launch("d:/r#2", "d:/r/.worktrees/2", 80, 24);
    expect(opts).toHaveLength(1);
    expect(mgr.keys()).toEqual(["d:/r#2"]);
  });

  it("passes JARVIS_STATUSLINE to the spawn env", () => {
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("a", "D:\\r", 80, 24, false, undefined, false, "my-line");
    expect(opts[0].env.JARVIS_STATUSLINE).toBe("my-line");
  });

  it("omits JARVIS_STATUSLINE when not given", () => {
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("a", "D:\\r", 80, 24);
    expect(opts[0].env).not.toHaveProperty("JARVIS_STATUSLINE");
  });

  it("kill ends one session and forgets it", async () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const spawn: SpawnFn = () => {
      const p = fakePty();
      spawned.push(p);
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("d:/r", "d:/r", 80, 24);
    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    const killed = mgr.kill("d:/r#1");
    expect(spawned[1].kill).toHaveBeenCalled();
    expect(spawned[0].kill).not.toHaveBeenCalled();
    expect(mgr.has("d:/r#1")).toBe(false);
    spawned[1].emitExit(0);
    await expect(killed).resolves.toBe(true);
    await expect(mgr.kill("d:/r#1")).resolves.toBe(false);
  });

  it("kill resolves only once the pty's own exit fires, and stays silent", async () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const onExit = vi.fn();
    const mgr = createPtyManager(
      () => {
        const p = fakePty();
        spawned.push(p);
        return p;
      },
      { onData: vi.fn(), onExit },
    );
    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    let settled = false;
    const killed = mgr.kill("d:/r#1").then((v) => {
      settled = true;
      return v;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    spawned[0].emitExit(0);
    await expect(killed).resolves.toBe(true);
    expect(onExit).not.toHaveBeenCalled();
  });

  it("kill resolves at the deadline when no exit comes", async () => {
    vi.useFakeTimers();
    try {
      const mgr = createPtyManager(() => fakePty(), {
        onData: vi.fn(),
        onExit: vi.fn(),
      });
      mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
      let settled = false;
      const killed = mgr.kill("d:/r#1").then((v) => {
        settled = true;
        return v;
      });
      await vi.advanceTimersByTimeAsync(KILL_WAIT_MS - 1);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(killed).resolves.toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a killed pty's late exit does not disturb a relaunch of the key", () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const onExit = vi.fn();
    const mgr = createPtyManager(
      () => {
        const p = fakePty();
        spawned.push(p);
        return p;
      },
      { onData: vi.fn(), onExit },
    );
    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    mgr.kill("d:/r#1");
    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    spawned[0].emitExit(0);
    expect(mgr.has("d:/r#1")).toBe(true);
    expect(onExit).not.toHaveBeenCalled();
    spawned[1].emitExit(0);
    expect(onExit).toHaveBeenCalledWith("d:/r#1", 0);
  });

  it("onExit reports the session key", () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const onExit = vi.fn();
    const mgr = createPtyManager(
      () => {
        const p = fakePty();
        spawned.push(p);
        return p;
      },
      { onData: vi.fn(), onExit },
    );
    mgr.launch("d:/r#2", "d:/r/.worktrees/2", 80, 24);
    spawned[0].emitExit(1);
    expect(onExit).toHaveBeenCalledWith("d:/r#2", 1);
  });

  it("forwards the resume flag to the command line", () => {
    const calls: string[][] = [];
    const spawn: SpawnFn = (_file, args) => {
      calls.push(args);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch("a", ws("a").rootPath, 80, 24, false, "sonnet");
    mgr.launch("b", ws("b").rootPath, 80, 24, false, "sonnet", true);
    expect(calls[0]).not.toContain("--continue");
    expect(calls[1]).toContain("--continue");
  });

  it("issues a fresh JARVIS_TOKEN per launch and clears it on exit or kill", async () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      const p = fakePty();
      spawned.push(p);
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });

    mgr.launch("a", ws("a").rootPath, 80, 24);
    mgr.launch("b", ws("b").rootPath, 80, 24);
    const tokenA = opts[0].env.JARVIS_TOKEN ?? "";
    const tokenB = opts[1].env.JARVIS_TOKEN ?? "";
    expect(tokenA).toBeTruthy();
    expect(tokenB).toBeTruthy();
    expect(tokenB).not.toBe(tokenA);
    expect(mgr.keyOfToken(tokenA)).toBe("a");
    expect(mgr.keyOfToken(tokenB)).toBe("b");
    expect(mgr.keyOfToken("unknown")).toBeUndefined();

    // natural exit clears only that pty's token
    spawned[0].emitExit(0);
    expect(mgr.keyOfToken(tokenA)).toBeUndefined();
    expect(mgr.keyOfToken(tokenB)).toBe("b");

    // kill clears that pty's token immediately
    const killed = mgr.kill("b");
    expect(mgr.keyOfToken(tokenB)).toBeUndefined();
    spawned[1].emitExit(0);
    await killed;
  });

  it("a relaunch's token survives the old pty's late exit", () => {
    const spawned: ReturnType<typeof fakePty>[] = [];
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      const p = fakePty();
      spawned.push(p);
      return p;
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });

    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    const firstToken = opts[0].env.JARVIS_TOKEN ?? "";
    expect(firstToken).toBeTruthy();
    void mgr.kill("d:/r#1");
    mgr.launch("d:/r#1", "d:/r/.worktrees/1", 80, 24);
    const secondToken = opts[1].env.JARVIS_TOKEN ?? "";
    expect(secondToken).toBeTruthy();
    expect(secondToken).not.toBe(firstToken);
    expect(mgr.keyOfToken(firstToken)).toBeUndefined();
    expect(mgr.keyOfToken(secondToken)).toBe("d:/r#1");

    // old pty exits late — must not wipe the relaunch's token
    spawned[0].emitExit(0);
    expect(mgr.keyOfToken(secondToken)).toBe("d:/r#1");

    spawned[1].emitExit(0);
    expect(mgr.keyOfToken(secondToken)).toBeUndefined();
  });
});

describe("claudeCommand model flag", () => {
  it("passes no --model when none is chosen", () => {
    expect(claudeCommand().args).not.toContain("--model");
  });

  it("appends --model for each valid alias", () => {
    for (const m of CLAUDE_MODELS) {
      const { args } = claudeCommand(false, m);
      expect(args.slice(-2)).toEqual(["--model", m]);
    }
  });

  it("drops an unrecognised model, so a renderer bug cannot reach the command line", () => {
    expect(claudeCommand(false, "; rm -rf /").args).not.toContain("--model");
    expect(claudeCommand(false, "").args).not.toContain("--model");
  });

  it("keeps the dangerous flag alongside the model", () => {
    const { args } = claudeCommand(true, "opus");
    expect(args).toContain("--dangerously-skip-permissions");
    expect(args.slice(-2)).toEqual(["--model", "opus"]);
  });

  it("passes --continue only when asked", () => {
    expect(claudeCommand().args).not.toContain("--continue");
    expect(claudeCommand(false, undefined, true).args).toContain("--continue");
  });

  it("keeps --continue alongside the model and the dangerous flag", () => {
    const { args } = claudeCommand(true, "sonnet", true);
    expect(args).toContain("--dangerously-skip-permissions");
    expect(args).toContain("--continue");
    expect(args).toContain("--model");
    expect(args).toContain("sonnet");
  });

  it("still drops an unrecognised model when resuming", () => {
    expect(claudeCommand(false, "; rm -rf /", true).args).not.toContain(
      "--model",
    );
  });

  it("resumes a session id, and refuses one that is not a UUID", () => {
    const sid = "0b5e6c1a-7f3d-4e2b-9a8c-1d2e3f4a5b6c";
    const { args } = claudeCommand(false, undefined, sid);
    expect(args.slice(-2)).toEqual(["--resume", sid]);
    expect(args).not.toContain("--continue");
    expect(claudeCommand(false, undefined, "x & calc").args).not.toContain(
      "--resume",
    );
  });
});

describe("launch with an agent", () => {
  it("spawns the given file and args and sets JARVIS_AGENT", () => {
    const calls: { file: string; args: string[]; opts: SpawnOpts }[] = [];
    const spawn: SpawnFn = (file, args, opts) => {
      calls.push({ file, args, opts });
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: () => {}, onExit: () => {} });
    mgr.launch(
      "a",
      ws("a").rootPath,
      80,
      24,
      false,
      undefined,
      false,
      undefined,
      {
        id: "codex",
        file: "codex.exe",
        args: ["-c", "x"],
      },
    );
    expect(calls[0].file).toBe("codex.exe");
    expect(calls[0].args).toEqual(["-c", "x"]);
    expect(calls[0].opts.env.JARVIS_AGENT).toBe("codex");
  });

  it("sets no JARVIS_AGENT without an agent", () => {
    const calls: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, opts) => {
      calls.push(opts);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: () => {}, onExit: () => {} });
    mgr.launch("a", ws("a").rootPath, 80, 24);
    expect("JARVIS_AGENT" in calls[0].env).toBe(false);
  });
});

describe("isClaudeModel", () => {
  it("accepts only a listed alias", () => {
    for (const m of CLAUDE_MODELS) expect(isClaudeModel(m)).toBe(true);
    expect(isClaudeModel(undefined)).toBe(false);
    expect(isClaudeModel("gpt")).toBe(false);
  });
});

describe("extra environment", () => {
  afterEach(() => vi.unstubAllEnvs());

  const envOf = (extraEnv?: Record<string, string>) => {
    const opts: SpawnOpts[] = [];
    const spawn: SpawnFn = (_f, _a, o) => {
      opts.push(o);
      return fakePty();
    };
    const mgr = createPtyManager(spawn, { onData: vi.fn(), onExit: vi.fn() });
    mgr.launch(
      "a",
      "D:\\r",
      80,
      24,
      false,
      undefined,
      false,
      undefined,
      undefined,
      extraEnv,
    );
    return opts[0].env;
  };
  const inherit = (session: string | undefined) => {
    vi.stubEnv("JARVIS_SESSION", session);
    vi.stubEnv("CLAUDE_CODE_AUTO_COMPACT_WINDOW", "200000");
    vi.stubEnv("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE", "70");
  };

  it("wins over inherited values", () => {
    inherit(undefined);
    expect(envOf(MAIN_AGENT_ENV)).toMatchObject(MAIN_AGENT_ENV);
  });

  it("cannot replace the session's own key", () => {
    expect(envOf({ JARVIS_SESSION: "other" }).JARVIS_SESSION).toBe("a");
  });

  it("drops compaction values inherited from a JARVIS terminal", () => {
    inherit("d:/main-agent");
    const env = envOf();
    expect(env).not.toHaveProperty("CLAUDE_CODE_AUTO_COMPACT_WINDOW");
    expect(env).not.toHaveProperty("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE");
  });

  it("keeps the user's own compaction values", () => {
    inherit(undefined);
    const env = envOf();
    expect(env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe("200000");
    expect(env.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE).toBe("70");
  });

  it("still applies when JARVIS runs inside a JARVIS terminal", () => {
    inherit("d:/main-agent");
    expect(envOf(MAIN_AGENT_ENV)).toMatchObject(MAIN_AGENT_ENV);
  });
});
