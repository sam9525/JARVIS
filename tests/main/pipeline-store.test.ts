import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPipelineStore,
  type BuildFs,
  type PipelineStore,
} from "../../src/main/pipeline-store";
import {
  GATE_OPTIONS,
  MANUAL_CHECK_GATE,
  PLAN_GATE,
} from "../../src/shared/pipeline-gates";
import type { PipelineSignal } from "../../src/main/pipeline-mapper";
import type { Pipeline } from "../../src/shared/types";

function specSkill(key: string, tagged: boolean): PipelineSignal {
  return {
    key,
    workspaceId: "w1",
    tagged,
    raw: {
      session_id: "s1",
      cwd: "D:\\app",
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill: "superpowers:brainstorming" },
    },
  };
}

describe("createPipelineStore", () => {
  it("drops an untagged signal", () => {
    const store = createPipelineStore(() => true);
    expect(store.apply(specSkill("w1#1", false), 1)).toBe(false);
    expect(store.snapshot()).toEqual([]);
  });

  it("drops a tagged signal from a key it does not own", () => {
    const store = createPipelineStore(() => false);
    expect(store.apply(specSkill("w1#1", true), 1)).toBe(false);
    expect(store.snapshot()).toEqual([]);
  });

  it("creates a row for a tagged owned Spec skill", () => {
    const store = createPipelineStore((key) => key === "w1#1");
    expect(store.apply(specSkill("w1#1", true), 5)).toBe(true);
    expect(store.snapshot()).toMatchObject([
      { sessionKey: "w1#1", step: "spec", ts: 5 },
    ]);
  });

  it("reports no change when a signal leaves the row alone", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    const noise: PipelineSignal = {
      ...specSkill("w1#1", true),
      raw: { session_id: "s1", cwd: "D:\\app", hook_event_name: "Stop" },
    };
    expect(store.apply(noise, 2)).toBe(false);
  });

  it("moves spec to spec-review when a peer opens", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    expect(store.peerOpened("w1#1", 9)).toBe(true);
    expect(store.snapshot()[0]).toMatchObject({ step: "spec-review", ts: 9 });
  });

  it("ignores a peer opening for a key with no row", () => {
    const store = createPipelineStore(() => true);
    expect(store.peerOpened("w1#1", 9)).toBe(false);
  });

  it("forgets a row", () => {
    const store = createPipelineStore(() => true);
    store.apply(specSkill("w1#1", true), 1);
    expect(store.forget("w1#1")).toBe(true);
    expect(store.snapshot()).toEqual([]);
    expect(store.forget("w1#1")).toBe(false);
  });
});

const T0 = Date.now() - 60_000;

function hook(
  key: string,
  raw: Partial<PipelineSignal["raw"]>,
  sessionId = "s1",
): PipelineSignal {
  return {
    key,
    workspaceId: "w1",
    tagged: true,
    raw: { session_id: sessionId, cwd: "D:\\app", ...raw },
  };
}

const skill = (key: string, name: string, sessionId?: string) =>
  hook(
    key,
    {
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill: `superpowers:${name}` },
    },
    sessionId,
  );

const readPlan = (key: string, plan: string, sessionId?: string) =>
  hook(
    key,
    {
      hook_event_name: "PreToolUse",
      tool_name: "Read",
      tool_input: { file_path: `D:\\app\\docs\\superpowers\\plans\\${plan}` },
    },
    sessionId,
  );

const stop = (key: string, sessionId?: string) =>
  hook(key, { hook_event_name: "Stop" }, sessionId);

const gateQuestion = (key: string, header: string) =>
  hook(key, {
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [
        {
          header,
          question: "Check it?",
          options: GATE_OPTIONS[header].map((label) => ({ label })),
        },
      ],
    },
  });

const manualCheck = (key: string) => gateQuestion(key, MANUAL_CHECK_GATE);
const planGate = (key: string) => gateQuestion(key, PLAN_GATE);

const PLAN_A = "### Task 1: One\n\n### Task 2: Two\n";

async function writeLog(
  folder: string,
  name: string,
  plan: string,
  body: string,
  mtime?: number,
): Promise<string> {
  const dir = path.join(folder, ".superpowers", "sdd", name);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, "progress.md");
  await fs.writeFile(file, `# SDD ledger — plan: ${plan}\n\n## Log\n${body}`);
  if (mtime !== undefined) await fs.utimes(file, mtime / 1000, mtime / 1000);
  return file;
}

async function writePlan(folder: string, name: string, text = PLAN_A) {
  const dir = path.join(folder, "docs", "superpowers", "plans");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), text);
}

/** Moves `key` to build at `at`, bound to `plan`. */
function toBuild(
  store: PipelineStore,
  key: string,
  plan: string,
  at: number,
  sessionId?: string,
) {
  store.apply(skill(key, "writing-plans", sessionId), at - 2);
  store.apply(readPlan(key, plan, sessionId), at - 1);
  store.apply(skill(key, "subagent-driven-development", sessionId), at);
}

/** Moves `key` to build at `at` without binding a plan. */
function toBuildUnbound(
  store: PipelineStore,
  key: string,
  at: number,
  sessionId?: string,
) {
  store.apply(skill(key, "writing-plans", sessionId), at - 2);
  store.apply(skill(key, "subagent-driven-development", sessionId), at);
}

function countingFs(overrides: Partial<BuildFs> = {}) {
  const calls: string[] = [];
  const fsx: BuildFs = {
    readdir: (p) => fs.readdir(p),
    stat: (p) => fs.stat(p),
    realpath: (p) => fs.realpath(p),
    readFile: (p, enc) => {
      calls.push(p);
      return fs.readFile(p, enc);
    },
    ...overrides,
  };
  return { fsx, calls };
}

const rowOf = (store: PipelineStore, key: string) =>
  store.snapshot().find((p) => p.sessionKey === key);

describe("createPipelineStore build count", () => {
  let base: string;
  let main: string;
  let worktree: string;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-build-"));
    main = path.join(base, "repo", "main");
    worktree = path.join(base, "repo", "wt");
    await fs.mkdir(main, { recursive: true });
    await fs.mkdir(worktree, { recursive: true });
    await writePlan(main, "a.md");
    await writePlan(worktree, "a.md");
  });

  afterEach(async () => {
    await fs.rm(base, { recursive: true, force: true });
  });

  function makeStore(fsx?: BuildFs, folders = () => [worktree, main]) {
    const onChange = vi.fn();
    const store = createPipelineStore(() => true, { folders, fsx, onChange });
    return { store, onChange };
  }

  it("counts a fresh log against its plan", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store, onChange } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Two", guess: true },
    });
    expect(onChange).toHaveBeenCalled();
  });

  it("ignores a log written before build started", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\nTask 2: complete\n",
      T0 - 10_000,
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("ignores a log naming another plan", async () => {
    await writePlan(main, "b.md");
    await writeLog(
      main,
      "b",
      "docs/superpowers/plans/b.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("shows no count when two tabs build the same plan", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0, "s1");
    toBuild(store, "w1#2", "a.md", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
    expect(rowOf(store, "w1#2")?.build).toBeUndefined();
  });

  it("finds a worktree tab's log in the main folder", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Two", guess: true },
    });
  });

  it("shows no count while a sibling tab past build shares the plan", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0, "s1");
    await store.idle();
    store.apply(manualCheck("w1#1"), T0 + 100);
    toBuild(store, "w1#2", "a.md", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#1")?.step).toBe("manual-check");
    expect(rowOf(store, "w1#2")?.build).toBeUndefined();
  });

  it("reads at most once per 2 s", async () => {
    const log = await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { fsx, calls } = countingFs();
    const { store } = makeStore(fsx);
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    const once = calls.length;
    expect(once).toBe(2);
    await fs.appendFile(log, "Task 2: complete\n");
    const later = Date.now() / 1000 + 5;
    await fs.utimes(log, later, later);
    store.apply(stop("w1#1"), T0 + 500);
    await store.idle();
    expect(calls.length).toBe(once);
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Two", guess: true },
    });
  });

  it("reads once more when build gives way to the manual check", async () => {
    const log = await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Two", guess: true },
    });
    await fs.appendFile(log, "Task 2: complete\n");
    const later = Date.now() / 1000 + 5;
    await fs.utimes(log, later, later);
    store.apply(stop("w1#1"), T0 + 500);
    store.apply(manualCheck("w1#1"), T0 + 600);
    await store.idle();
    expect(rowOf(store, "w1#1")).toMatchObject({
      step: "manual-check",
      build: { done: 2, total: 2 },
    });
  });

  it("refuses a plan path outside the folders", async () => {
    await writePlan(path.join(base, "x"), "a.md");
    await fs.rm(path.join(main, "docs"), { recursive: true });
    await fs.rm(path.join(worktree, "docs"), { recursive: true });
    await writeLog(
      main,
      "a",
      "../../x/docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("drops a result whose key was forgotten mid-read", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { fsx } = countingFs({
      readFile: async (p, enc) => {
        await gate;
        return fs.readFile(p, enc);
      },
    });
    const { store, onChange } = makeStore(fsx);
    toBuild(store, "w1#1", "a.md", T0);
    store.forget("w1#1");
    release();
    await store.idle();
    expect(rowOf(store, "w1#1")).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("retries a plan read that failed", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    let failPlan = true;
    const { fsx } = countingFs({
      readFile: (p, enc) => {
        if (failPlan && p.endsWith("a.md") && p.includes("plans")) {
          failPlan = false;
          return Promise.reject(new Error("EBUSY"));
        }
        return fs.readFile(p, enc);
      },
    });
    const { store } = makeStore(fsx);
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
    store.apply(stop("w1#1"), T0 + 3000);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 2,
      task: { text: "Task 2: Two", guess: true },
    });
  });

  it("pushes a task change when the count stays", async () => {
    const plan3 = "### Task 1: One\n\n### Task 2: Two\n\n### Task 3: Three\n";
    await writePlan(main, "a.md", plan3);
    await writePlan(worktree, "a.md", plan3);
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\nTask 2: implementer DONE\n",
    );
    const { store, onChange } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 3,
      task: { text: "Task 2: Two", guess: false },
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\nTask 2: blocked\nTask 3: implementer DONE\n",
      Date.now() + 5000,
    );
    store.apply(stop("w1#1"), T0 + 3000);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 3,
      task: { text: "Task 3: Three", guess: false },
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("pushes a guess flag change when the count stays", async () => {
    const plan3 = "### Task 1: One\n\n### Task 2: Two\n\n### Task 3: Three\n";
    await writePlan(main, "a.md", plan3);
    await writePlan(worktree, "a.md", plan3);
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store, onChange } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 3,
      task: { text: "Task 2: Two", guess: true },
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\nTask 2: implementer DONE\n",
      Date.now() + 5000,
    );
    store.apply(stop("w1#1"), T0 + 3000);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({
      done: 1,
      total: 3,
      task: { text: "Task 2: Two", guess: false },
    });
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  const SHOWN = {
    done: 1,
    total: 2,
    task: { text: "Task 2: Two", guess: true },
  };

  it("counts a tab's own log when no plan is bound", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
  });

  it("takes the newest of two logs in a worktree", async () => {
    await writePlan(worktree, "b.md");
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
      T0 + 1000,
    );
    await writeLog(
      worktree,
      "b",
      "docs/superpowers/plans/b.md",
      "Task 1: complete\nTask 2: complete\n",
      T0 + 5000,
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual({ done: 2, total: 2 });
  });

  it("shows nothing for two new logs in the main folder", async () => {
    await writePlan(main, "b.md");
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    await writeLog(
      main,
      "b",
      "docs/superpowers/plans/b.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore(undefined, () => [main]);
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("ignores the main folder's log for a worktree tab", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("ignores a log from before the build", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
      T0 - 10_000,
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("skips a log another tab is bound to", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore(undefined, () => [main]);
    toBuild(store, "w1#1", "a.md", T0, "s1");
    toBuildUnbound(store, "w1#2", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
    expect(rowOf(store, "w1#2")?.build).toBeUndefined();
  });

  it("gives up a cached guess once another tab binds it", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store, onChange } = makeStore();
    toBuildUnbound(store, "w1#2", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#2")?.build).toEqual(SHOWN);

    toBuild(store, "w1#1", "a.md", T0, "s1");
    await store.idle();
    const before = onChange.mock.calls.length;
    store.apply(stop("w1#2", "s2"), T0 + 3000);
    await store.idle();
    expect(onChange.mock.calls.length).toBeGreaterThan(before);
    expect(rowOf(store, "w1#2")?.build).toBeUndefined();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
  });

  it("drops a guess read before its key was forgotten and reused", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { fsx } = countingFs({
      readFile: async (p, enc) => {
        await gate;
        return fs.readFile(p, enc);
      },
    });
    const { store, onChange } = makeStore(fsx);
    toBuildUnbound(store, "w1#1", T0);
    store.forget("w1#1");
    // the same build again, inside the throttle, so no second read fills it in
    toBuildUnbound(store, "w1#1", T0);
    release();
    await store.idle();
    expect(rowOf(store, "w1#1")).toMatchObject({ step: "build" });
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("reports a new guess when the count stays", async () => {
    const line = "Task 1: complete\n";
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      line,
      T0 + 1e3,
    );
    const { store, onChange } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    const before = onChange.mock.calls.length;
    await writePlan(worktree, "b.md");
    await writeLog(
      worktree,
      "b",
      "docs/superpowers/plans/b.md",
      line,
      T0 + 2e3,
    );
    store.apply(stop("w1#1"), T0 + 3000);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
    expect(onChange.mock.calls.length).toBe(before + 1);
  });

  it("hides a count left over from an earlier build", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    store.apply(planGate("w1#1"), T0 + 3000);
    store.apply(manualCheck("w1#1"), T0 + 6000);
    await store.idle();
    expect(rowOf(store, "w1#1")).toMatchObject({ step: "manual-check" });
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("hides two guesses on one plan", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore(undefined, () => [main]);
    toBuildUnbound(store, "w1#1", T0, "s1");
    toBuildUnbound(store, "w1#2", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
    expect(rowOf(store, "w1#2")?.build).toBeUndefined();
  });

  it("ignores a plan outside the plans folder", async () => {
    const otherDir = path.join(worktree, "docs", "other");
    await fs.mkdir(otherDir, { recursive: true });
    await fs.writeFile(path.join(otherDir, "a.md"), PLAN_A);
    await writeLog(worktree, "a", "docs/other/a.md", "Task 1: complete\n");
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
  });

  it("waits for a log whose first line is empty", async () => {
    const dir = path.join(worktree, ".superpowers", "sdd", "a");
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, "progress.md"), "");
    const { store } = makeStore();
    toBuildUnbound(store, "w1#1", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();

    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
      Date.now() + 5000,
    );
    store.apply(stop("w1#1"), T0 + 3000);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
  });

  it("keeps a guessed number while another tab only plans", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store } = makeStore();
    toBuildUnbound(store, "w1#2", T0, "s2");
    await store.idle();
    store.apply(skill("w1#1", "writing-plans", "s1"), T0 + 10);
    store.apply(readPlan("w1#1", "a.md", "s1"), T0 + 20);
    await store.idle();
    expect(rowOf(store, "w1#2")?.build).toEqual(SHOWN);
  });

  it("drops the guess when planning starts again", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
      T0 + 100,
    );
    const { store } = makeStore(undefined, () => [main]);
    toBuildUnbound(store, "w1#1", T0, "s1");
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);

    store.apply(skill("w1#1", "writing-plans", "s1"), T0 + 200);
    store.apply(skill("w1#1", "subagent-driven-development", "s1"), T0 + 500);
    await store.idle();

    toBuildUnbound(store, "w1#2", T0, "s2");
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toBeUndefined();
    expect(rowOf(store, "w1#2")?.build).toEqual(SHOWN);
  });

  it("counts a log that names its plan by absolute path", async () => {
    const absPlan = path
      .join(main, "docs", "superpowers", "plans", "a.md")
      .replaceAll("\\", "/");
    await writeLog(main, "a", absPlan, "Task 1: complete\n");
    const { store } = makeStore();
    toBuild(store, "w1#1", "a.md", T0);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
  });

  const savedRow = (over: Partial<Pipeline> = {}): Pipeline => ({
    sessionKey: "w1#1",
    workspaceId: "w1",
    sessionId: "s1",
    step: "build",
    from: "spec",
    ts: T0,
    buildStartedAt: T0,
    plan: "docs/superpowers/plans/a.md",
    planLocked: true,
    ...over,
  });

  it("restores a row before build", () => {
    const { store } = makeStore();
    const row = savedRow({ step: "plan" });
    expect(store.restore(row, Date.now())).toBe(true);
    expect(store.snapshot()).toEqual([row]);
  });

  it("restores a build row with its count", async () => {
    await writeLog(
      main,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store, onChange } = makeStore();
    expect(store.restore(savedRow(), Date.now())).toBe(true);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
    expect(onChange).toHaveBeenCalled();
  });

  it("restores an unbound build row with its count", async () => {
    await writeLog(
      worktree,
      "a",
      "docs/superpowers/plans/a.md",
      "Task 1: complete\n",
    );
    const { store, onChange } = makeStore();
    const row = savedRow();
    delete row.plan;
    expect(store.restore(row, Date.now())).toBe(true);
    await store.idle();
    expect(rowOf(store, "w1#1")?.build).toEqual(SHOWN);
    expect(onChange).toHaveBeenCalled();
  });

  it("leaves a newer row alone", () => {
    const { store } = makeStore();
    store.apply(specSkill("w1#1", true), 1);
    expect(store.restore(savedRow(), Date.now())).toBe(false);
    expect(rowOf(store, "w1#1")?.step).toBe("spec");
  });

  it("refuses a key it does not own", () => {
    const store = createPipelineStore(() => false);
    expect(store.restore(savedRow(), Date.now())).toBe(false);
    expect(store.snapshot()).toEqual([]);
  });

  it("keeps a restored row on the resume's SessionStart", () => {
    const { store } = makeStore();
    const row = savedRow({ step: "plan" });
    store.restore(row, Date.now());
    store.apply(
      hook("w1#1", { hook_event_name: "SessionStart", source: "resume" }),
      Date.now(),
    );
    expect(store.snapshot()).toEqual([row]);
  });
});
