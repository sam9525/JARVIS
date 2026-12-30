import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTaskDetails,
  DETAILS_TIMEOUT_MS,
  type TaskDetailsDeps,
} from "../../src/main/task-details";
import type { ProposalChart, Todo, Workspace } from "../../src/shared/types";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeWs(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "/code/app",
    name: "App",
    rootPath: "/code/app",
    kind: "code",
    sourceId: "gitnexus",
    ...overrides,
  };
}

function makeTodo(text: string, overrides: Partial<Todo> = {}): Todo {
  return {
    line: 0,
    raw: `- [ ] ${text}`,
    done: false,
    working: false,
    title: null,
    text,
    project: "App",
    created: null,
    checks: [],
    ...overrides,
  };
}

function goodJson(
  overrides: Partial<{
    text: string;
    size: string;
    links: unknown[];
  }> = {},
): string {
  return JSON.stringify({
    text: "src/app.ts:12 handles requests. Change: add rate limit.",
    size: "mid",
    links: [],
    ...overrides,
  });
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

interface Harness {
  queue: ReturnType<typeof createTaskDetails>;
  todosByWs: Map<string, Todo[]>;
  opened: Workspace[];
  submitted: Array<{ key: string; prompt: string }>;
  closed: string[];
  saved: Array<{
    ws: Workspace;
    oldText: string;
    answer: { text: string; chart: ProposalChart };
  }>;
  failed: Array<{ ws: Workspace; key: string | null; message: string }>;
  logs: string[];
  interrupted: Array<{ ws: Workspace; message: string }>;
  reusedKeys: Set<string>;
  setOpenTodos(fn: TaskDetailsDeps["openTodos"]): void;
  setOpen(fn: TaskDetailsDeps["open"]): void;
  setSubmit(fn: TaskDetailsDeps["submit"]): void;
  setClose(fn: TaskDetailsDeps["close"]): void;
  setSave(fn: TaskDetailsDeps["save"]): void;
}

function setup(ws: Workspace, todos: Todo[]): Harness {
  const todosByWs = new Map<string, Todo[]>([[ws.id, todos]]);
  const opened: Workspace[] = [];
  const submitted: Array<{ key: string; prompt: string }> = [];
  const closed: string[] = [];
  const saved: Harness["saved"] = [];
  const failed: Harness["failed"] = [];
  const logs: string[] = [];
  const interrupted: Harness["interrupted"] = [];
  const reusedKeys = new Set<string>();
  let seq = 0;

  let openTodosImpl: TaskDetailsDeps["openTodos"] = async (target) =>
    todosByWs.get(target.id) ?? [];
  let openImpl: TaskDetailsDeps["open"] = async (target) => ({
    ok: true,
    key: `${target.name.toLowerCase()}#${++seq}`,
  });
  let submitImpl: TaskDetailsDeps["submit"] = async () => true;
  let closeImpl: TaskDetailsDeps["close"] = async () => undefined;
  let saveImpl: TaskDetailsDeps["save"] = async () => undefined;

  const queue = createTaskDetails({
    openTodos: (target) => openTodosImpl(target),
    open: async (target) => {
      opened.push(target);
      return openImpl(target);
    },
    submit: async (key, prompt) => {
      submitted.push({ key, prompt });
      return submitImpl(key, prompt);
    },
    close: async (key) => {
      closed.push(key);
      return closeImpl(key);
    },
    save: async (target, oldText, answer) => {
      saved.push({ ws: target, oldText, answer });
      return saveImpl(target, oldText, answer);
    },
    failed: (target, key, message) => {
      failed.push({ ws: target, key, message });
    },
    interrupted: (target, message) => {
      interrupted.push({ ws: target, message });
    },
    reused: (key) => reusedKeys.has(key),
    log: (line) => {
      logs.push(line);
    },
  });

  return {
    queue,
    todosByWs,
    opened,
    submitted,
    closed,
    saved,
    failed,
    logs,
    interrupted,
    reusedKeys,
    setOpenTodos: (fn) => {
      openTodosImpl = fn;
    },
    setOpen: (fn) => {
      openImpl = fn;
    },
    setSubmit: (fn) => {
      submitImpl = fn;
    },
    setClose: (fn) => {
      closeImpl = fn;
    },
    setSave: (fn) => {
      saveImpl = fn;
    },
  };
}

describe("createTaskDetails", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuses a workspace that is not a code project", async () => {
    const code = makeWs();
    const h = setup(code, [makeTodo("Fix bug")]);

    const vault = makeWs({ id: "/vault", name: "Notes", kind: "vault" });
    const selfWs = makeWs({ id: "/jarvis", name: "JARVIS", isSelf: true });
    const scratch = makeWs({
      id: "/scratch",
      name: "Scratch",
      isScratch: true,
    });

    expect(await h.queue.request(vault, "Fix")).toEqual({
      ok: false,
      error: "Notes is not a code project",
    });
    expect(await h.queue.request(selfWs, "Fix")).toEqual({
      ok: false,
      error: "JARVIS is not a code project",
    });
    expect(await h.queue.request(scratch, "Fix")).toEqual({
      ok: false,
      error: "Scratch is not a code project",
    });
    expect(h.opened).toEqual([]);
  });

  it("refuses no match, a working task and a task already on its way", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("Fix the ring", { title: "Ring" }),
      makeTodo("Build the queue", { working: true }),
      makeTodo("Add sound"),
    ]);
    const holdOpen = deferred<{ ok: true; key: string }>();
    h.setOpen(() => holdOpen.promise);

    expect(await h.queue.request(ws, "Ghost task")).toEqual({
      ok: false,
      error:
        'no open task starts with "Ghost task"; if the line was rewritten, use its title',
    });
    expect(await h.queue.request(ws, "Build the")).toEqual({
      ok: false,
      error: "that task is already being worked on",
    });

    expect(await h.queue.request(ws, "Fix")).toEqual({
      ok: true,
      text: "Fix the ring",
      started: true,
    });
    expect(await h.queue.request(ws, "Fix the")).toEqual({
      ok: false,
      error: "its details are already on the way",
    });

    expect(await h.queue.request(ws, "Add")).toEqual({
      ok: true,
      text: "Add sound",
      started: false,
    });
    expect(await h.queue.request(ws, "Add sound")).toEqual({
      ok: false,
      error: "its details are already on the way",
    });
  });

  it("refuses words that start one task and are the title of another", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("Dark mode for the settings page", {
        title: "Settings colours",
      }),
      makeTodo("Add it to the viewer", { title: "Dark mode" }),
    ]);
    expect(await h.queue.request(ws, "dark  Mode")).toEqual({
      ok: false,
      error: '"dark Mode" fits two tasks; use more of the text',
    });
    await flush();
    expect(h.opened).toEqual([]);

    expect(
      await h.queue.request(ws, "Dark mode for the settings page"),
    ).toMatchObject({ ok: true, text: "Dark mode for the settings page" });
    expect(await h.queue.request(ws, "Add it to the viewer")).toMatchObject({
      ok: true,
      text: "Add it to the viewer",
    });
  });

  it("takes a task whose own title starts its text", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("Dark mode for the settings page", { title: "Dark mode" }),
      makeTodo("Add it to the viewer", { title: "Dark mode", done: true }),
    ]);
    expect(await h.queue.request(ws, "Dark mode")).toMatchObject({
      ok: true,
      text: "Dark mode for the settings page",
    });
  });

  it("saves the answer, then closes, and tells nobody", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("Add rate limit", { title: "Rate limit" }),
      makeTodo("Fix the ring", { title: "Ring" }),
    ]);
    const events: string[] = [];
    const saveGate = deferred<void>();
    h.setSave(async () => {
      events.push("save:start");
      await saveGate.promise;
      events.push("save:end");
    });
    h.setClose(async (key) => {
      events.push("close");
      // gone during the queue's own close must do nothing
      h.queue.gone(key);
    });

    const req = await h.queue.request(ws, "Add rate");
    expect(req).toEqual({ ok: true, text: "Add rate limit", started: true });
    await flush();

    expect(h.submitted).toHaveLength(1);
    const { key, prompt } = h.submitted[0];
    expect(prompt).toContain("Title: Rate limit");
    expect(prompt).toContain("Task: Add rate limit");
    expect(prompt).toContain("- Ring: Fix the ring");
    expect(prompt).not.toContain("- Rate limit:");

    h.queue.finished(key, {
      message: goodJson({
        links: [
          {
            task: "Fix the ring",
            kind: "same-code",
            why: "both edit app.ts",
          },
          { task: "Unknown task", kind: "same-code", why: "dropped" },
        ],
      }),
      ended: "finished",
    });
    await flush();

    expect(events).toEqual(["save:start"]);
    expect(h.closed).toEqual([]);

    saveGate.resolve();
    await flush();

    expect(events).toEqual(["save:start", "save:end", "close"]);
    expect(h.saved).toEqual([
      {
        ws,
        oldText: "Add rate limit",
        answer: {
          text: "src/app.ts:12 handles requests. Change: add rate limit.",
          chart: {
            title: "Rate limit",
            size: "mid",
            links: [
              {
                text: "Fix the ring",
                kind: "same-code",
                direction: null,
                why: "both edit app.ts",
              },
            ],
          },
        },
      },
    ]);
    expect(h.closed).toEqual([key]);
    expect(h.failed).toEqual([]);
    expect(h.logs).toHaveLength(1);
  });

  it("runs one per project and starts the next only after the close", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("First task"), makeTodo("Second task")]);
    const closeGate = deferred<void>();
    let closes = 0;
    h.setClose(async () => {
      closes += 1;
      if (closes === 1) await closeGate.promise;
    });

    const r1 = await h.queue.request(ws, "First");
    const r2 = await h.queue.request(ws, "Second");
    expect(r1).toEqual({ ok: true, text: "First task", started: true });
    expect(r2).toEqual({ ok: true, text: "Second task", started: false });
    await flush();

    expect(h.opened).toHaveLength(1);
    const firstKey = h.submitted[0].key;

    h.queue.finished(firstKey, { message: goodJson(), ended: "finished" });
    await flush();

    expect(h.closed).toEqual([firstKey]);
    expect(h.opened).toHaveLength(1);

    closeGate.resolve();
    await flush();

    expect(h.opened).toHaveLength(2);
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1].prompt).toContain("Task: Second task");
  });

  it("runs two projects at once", async () => {
    const wsA = makeWs({ id: "/code/alpha", name: "Alpha" });
    const wsB = makeWs({ id: "/code/beta", name: "Beta" });
    const h = setup(wsA, [makeTodo("Alpha task")]);
    h.todosByWs.set(wsB.id, [makeTodo("Beta task", { project: "Beta" })]);

    const rA = await h.queue.request(wsA, "Alpha");
    const rB = await h.queue.request(wsB, "Beta");
    expect(rA).toEqual({ ok: true, text: "Alpha task", started: true });
    expect(rB).toEqual({ ok: true, text: "Beta task", started: true });
    await flush();

    expect(h.opened).toEqual([wsA, wsB]);
    expect(h.submitted).toHaveLength(2);
    expect(h.queue.owns(h.submitted[0].key)).toBe(true);
    expect(h.queue.owns(h.submitted[1].key)).toBe(true);
  });

  it("skips a waiting task that was ticked, edited or started meanwhile", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("First task"),
      makeTodo("Ticked task"),
      makeTodo("Edited task"),
      makeTodo("Started task"),
      makeTodo("Final task"),
    ]);

    await h.queue.request(ws, "First");
    await h.queue.request(ws, "Ticked");
    await h.queue.request(ws, "Edited");
    await h.queue.request(ws, "Started");
    await h.queue.request(ws, "Final");
    await flush();

    expect(h.opened).toHaveLength(1);
    const firstKey = h.submitted[0].key;

    h.todosByWs.set(ws.id, [
      makeTodo("First task"),
      makeTodo("Ticked task", { done: true }),
      makeTodo("Edited task with new words"),
      makeTodo("Started task", { working: true }),
      makeTodo("Final task"),
    ]);

    h.queue.finished(firstKey, { message: goodJson(), ended: "finished" });
    await flush();

    expect(h.opened).toHaveLength(2);
    expect(h.failed).toEqual([]);
    expect(h.submitted[1].prompt).toContain("Task: Final task");
  });

  it.each([
    {
      name: "open refused",
      openedTab: false,
      savedCalled: false,
      expectedReason: "too many tabs",
      prepare: (h: Harness) => {
        let count = 0;
        h.setOpen(async () => {
          count += 1;
          if (count === 1) return { ok: false, reason: "too many tabs" };
          return { ok: true, key: "app#2" };
        });
      },
      trigger: async () => undefined,
    },
    {
      name: "submit false",
      openedTab: true,
      savedCalled: false,
      expectedReason: "the prompt could not be submitted",
      prepare: (h: Harness) => {
        let count = 0;
        h.setSubmit(async () => {
          count += 1;
          return count !== 1;
        });
      },
      trigger: async () => undefined,
    },
    {
      name: "gone",
      openedTab: true,
      savedCalled: false,
      expectedReason: "the tab closed before answering",
      prepare: () => undefined,
      trigger: async (h: Harness) => {
        h.queue.gone(h.submitted[0].key);
      },
    },
    {
      name: 'ended: "failed"',
      openedTab: true,
      savedCalled: false,
      expectedReason: "rate_limit",
      prepare: () => undefined,
      trigger: async (h: Harness) => {
        h.queue.finished(h.submitted[0].key, {
          message: "",
          ended: "failed",
          error: "rate_limit",
        });
      },
    },
    {
      name: "bad JSON",
      openedTab: true,
      savedCalled: false,
      expectedReason: "the answer held no JSON object",
      prepare: () => undefined,
      trigger: async (h: Harness) => {
        h.queue.finished(h.submitted[0].key, {
          message: "sorry, no json",
          ended: "finished",
        });
      },
    },
    {
      name: "save rejects",
      openedTab: true,
      savedCalled: true,
      expectedReason: "disk full",
      prepare: (h: Harness) => {
        let count = 0;
        h.setSave(async () => {
          count += 1;
          if (count === 1) throw new Error("disk full");
        });
      },
      trigger: async (h: Harness) => {
        h.queue.finished(h.submitted[0].key, {
          message: goodJson(),
          ended: "finished",
        });
      },
    },
    {
      name: "10 minutes without a finish",
      openedTab: true,
      savedCalled: false,
      expectedReason: "timed out after 10 minutes",
      prepare: () => undefined,
      trigger: async () => {
        await vi.advanceTimersByTimeAsync(DETAILS_TIMEOUT_MS);
      },
    },
  ])(
    "reports failure, closes if opened, and moves on: $name",
    async ({ openedTab, savedCalled, expectedReason, prepare, trigger }) => {
      const ws = makeWs();
      const longText = "a".repeat(80);
      const h = setup(ws, [makeTodo(longText), makeTodo("Next task")]);
      prepare(h);

      await h.queue.request(ws, "aaa");
      await h.queue.request(ws, "Next");
      await flush();

      await trigger(h);
      await flush();

      expect(h.failed).toHaveLength(1);
      const failure = h.failed[0];
      expect(failure.ws).toBe(ws);
      expect(failure.key).toBe(openedTab ? "app#1" : null);

      const prefix = `Task details failed: "${"a".repeat(60)}" \u2014 `;
      const suffix = ". The task keeps your words.";
      expect(failure.message.startsWith(prefix)).toBe(true);
      expect(failure.message.endsWith(suffix)).toBe(true);
      const reason = failure.message.slice(prefix.length, -suffix.length);
      expect(reason).toContain(expectedReason);

      if (openedTab) {
        expect(h.closed).toEqual(["app#1"]);
      } else {
        expect(h.closed).toEqual([]);
      }
      expect(h.saved).toHaveLength(savedCalled ? 1 : 0);

      // The next task starts after the failure settles.
      expect(h.opened).toHaveLength(2);
      const lastSubmit = h.submitted[h.submitted.length - 1];
      expect(lastSubmit.prompt).toContain("Task: Next task");
    },
  );

  it("uses the task title in the failure message when present", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("Long body text", { title: "Short title" })]);
    h.setOpen(async () => ({ ok: false, reason: "no worktree" }));

    await h.queue.request(ws, "Long");
    await flush();

    expect(h.failed).toEqual([
      {
        ws,
        key: null,
        message:
          'Task details failed: "Short title" \u2014 no worktree. The task keeps your words.',
      },
    ]);
  });

  it("reads an answer that ends as a question", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("Check retries", { title: "Retries" })]);

    await h.queue.request(ws, "Check");
    await flush();

    h.queue.finished(h.submitted[0].key, {
      message: goodJson({
        text: "src/retry.ts:4 retries once. Open choice: keep 3 tries?",
      }),
      ended: "question",
    });
    await flush();

    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].answer.text).toBe(
      "src/retry.ts:4 retries once. Open choice: keep 3 tries?",
    );
    expect(h.failed).toEqual([]);
    expect(h.closed).toEqual([h.submitted[0].key]);
  });

  it("keeps a finish that arrives while the submit is being confirmed", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("First task"),
      makeTodo("Second task"),
      makeTodo("Third task"),
    ]);

    const open1 = deferred<{ ok: true; key: string }>();
    const submit2 = deferred<boolean>();
    const submit3 = deferred<boolean>();
    let openCount = 0;
    h.setOpen(() => {
      openCount += 1;
      if (openCount === 1) return open1.promise;
      return Promise.resolve({ ok: true, key: `app#${openCount}` });
    });
    let submitCount = 0;
    h.setSubmit(() => {
      submitCount += 1;
      if (submitCount === 1) return Promise.resolve(true);
      if (submitCount === 2) return submit2.promise;
      return submit3.promise;
    });

    await h.queue.request(ws, "First");
    await h.queue.request(ws, "Second");
    await h.queue.request(ws, "Third");
    await flush();

    // A finish before submit was called is ignored even once submit succeeds.
    h.queue.finished("app#1", {
      message: goodJson({ text: "stale before submit" }),
      ended: "finished",
    });

    open1.resolve({ ok: true, key: "app#1" });
    await flush();
    expect(h.submitted).toHaveLength(1);
    expect(h.saved).toEqual([]);
    expect(h.closed).toEqual([]);

    h.queue.finished("app#1", {
      message: goodJson({ text: "real answer" }),
      ended: "finished",
    });
    await flush();
    expect(h.saved).toHaveLength(1);
    expect(h.saved[0].answer.text).toBe("real answer");
    expect(h.closed).toEqual(["app#1"]);

    // Second task: finish arrives while submit is being confirmed; resolving true uses it.
    expect(h.submitted).toHaveLength(2);
    h.queue.finished("app#2", {
      message: goodJson({ text: "fresh during submit" }),
      ended: "finished",
    });
    expect(h.saved).toHaveLength(1);

    submit2.resolve(true);
    await flush();

    expect(h.saved).toHaveLength(2);
    expect(h.saved[1].answer.text).toBe("fresh during submit");
    expect(h.closed).toEqual(["app#1", "app#2"]);

    // Third task: finish arrives during submit, then submit resolves false -> dropped.
    expect(h.submitted).toHaveLength(3);
    h.queue.finished("app#3", {
      message: goodJson({ text: "should be dropped" }),
      ended: "finished",
    });
    submit3.resolve(false);
    await flush();

    expect(h.saved).toHaveLength(2);
    expect(h.failed).toHaveLength(1);
    expect(h.failed[0].key).toBe("app#3");
    expect(h.closed).toEqual(["app#1", "app#2", "app#3"]);
  });

  it.each([true, false])(
    "keeps an answer when the tab exits before the submit settles: %s",
    async (confirmed) => {
      const ws = makeWs();
      const h = setup(ws, [makeTodo("First task")]);
      const submit = deferred<boolean>();
      h.setSubmit(() => submit.promise);
      await h.queue.request(ws, "First");
      await flush();

      h.queue.finished("app#1", { message: goodJson(), ended: "finished" });
      h.queue.gone("app#1");
      submit.resolve(confirmed);
      await flush();

      expect(h.saved).toHaveLength(confirmed ? 1 : 0);
      expect(h.failed).toHaveLength(confirmed ? 0 : 1);
      expect(h.closed).toEqual(["app#1"]);
    },
  );

  it("fails at once when the tab exits during the submit with no answer", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("First task")]);
    h.setSubmit(() => new Promise(() => undefined));
    await h.queue.request(ws, "First");
    await flush();

    h.queue.gone("app#1");
    await flush();

    expect(h.failed).toHaveLength(1);
    expect(h.closed).toEqual(["app#1"]);
  });

  it("answers a request when the list cannot be read", async () => {
    const ws = makeWs();
    const logs: string[] = [];
    const queue = createTaskDetails({
      openTodos: () => Promise.reject(new Error("locked")),
      log: (line: string) => logs.push(line),
    } as unknown as TaskDetailsDeps);
    expect(await queue.request(ws, "First")).toEqual({
      ok: false,
      error: "the to-do list cannot be read",
    });
    expect(logs).toHaveLength(1);
  });

  it("swallows a late finish", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("Add logs")]);

    await h.queue.request(ws, "Add");
    await flush();

    const key = h.submitted[0].key;
    h.queue.finished(key, { message: goodJson(), ended: "finished" });
    await flush();

    expect(h.closed).toEqual([key]);
    expect(h.queue.owns(key)).toBe(true);

    h.queue.finished(key, { message: goodJson(), ended: "finished" });
    await flush();
    expect(h.saved).toHaveLength(1);
    expect(h.closed).toEqual([key]);
    expect(h.failed).toEqual([]);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(h.queue.owns(key)).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(h.queue.owns(key)).toBe(false);
  });

  it("lets go of a key another tab took", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("Add logs")]);

    await h.queue.request(ws, "Add");
    await flush();

    const key = h.submitted[0].key;
    h.queue.finished(key, { message: goodJson(), ended: "finished" });
    await flush();

    expect(h.queue.owns(key)).toBe(true);
    h.reusedKeys.add(key);
    expect(h.queue.owns(key)).toBe(false);
  });

  it("goes on when the close rejects", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("First task"), makeTodo("Second task")]);
    let closes = 0;
    h.setClose(async () => {
      closes += 1;
      if (closes === 1) throw new Error("worktree busy");
    });

    await h.queue.request(ws, "First");
    await h.queue.request(ws, "Second");
    await flush();

    h.queue.finished(h.submitted[0].key, {
      message: goodJson(),
      ended: "finished",
    });
    await flush();

    expect(h.logs.some((line) => line.includes("worktree busy"))).toBe(true);
    expect(h.failed).toEqual([]);
    expect(h.opened).toHaveLength(2);
    expect(h.submitted).toHaveLength(2);
    expect(h.submitted[1].prompt).toContain("Task: Second task");
  });

  function closingMessage(...labels: string[]): string {
    const names = labels.map((label) => `"${label}"`).join(", ");
    return `Task details failed: ${names} \u2014 JARVIS closed before the details were ready. The tasks keep your words.`;
  }

  it("names every unfinished task of a project in one message at stop", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("One"), makeTodo("Two")]);
    await h.queue.request(ws, "One");
    await h.queue.request(ws, "Two");
    await flush();

    h.queue.stop();

    expect(h.interrupted).toEqual([
      { ws, message: closingMessage("One", "Two") },
    ]);
    expect(h.failed).toEqual([]);
  });

  it("names a titled task by its title, running or waiting", async () => {
    const ws = makeWs();
    const h = setup(ws, [
      makeTodo("First long text", { title: "Alpha" }),
      makeTodo("Second long text", { title: "Beta" }),
    ]);
    await h.queue.request(ws, "First");
    await h.queue.request(ws, "Second");
    await flush();

    h.queue.stop();

    expect(h.interrupted).toEqual([
      { ws, message: closingMessage("Alpha", "Beta") },
    ]);
  });

  it("sends one message per project", async () => {
    const wsA = makeWs({ id: "/code/alpha", name: "Alpha" });
    const wsB = makeWs({ id: "/code/beta", name: "Beta" });
    const h = setup(wsA, [makeTodo("Alpha task")]);
    h.todosByWs.set(wsB.id, [makeTodo("Beta task", { project: "Beta" })]);
    await h.queue.request(wsA, "Alpha");
    await h.queue.request(wsB, "Beta");
    await flush();

    h.queue.stop();

    expect(h.interrupted).toEqual([
      { ws: wsA, message: closingMessage("Alpha task") },
      { ws: wsB, message: closingMessage("Beta task") },
    ]);
  });

  it.each([
    "lookup",
    "lookup that fails",
    "opening",
    "opening that fails",
    "submitting",
    "waiting",
  ])("does nothing more after a stop during %s", async (phase) => {
    const ws = makeWs();
    const todos = [makeTodo("First task")];
    const h = setup(ws, todos);
    const lookup = deferred<Todo[]>();
    const open = deferred<{ ok: true; key: string }>();
    const submit = deferred<boolean>();
    let reads = 0;
    if (phase.startsWith("lookup")) {
      h.setOpenTodos(async () => (++reads === 1 ? todos : lookup.promise));
    }
    if (phase.startsWith("opening")) h.setOpen(() => open.promise);
    if (phase === "submitting") h.setSubmit(() => submit.promise);

    await h.queue.request(ws, "First");
    await flush();
    const openedBefore = h.opened.length;
    const submittedBefore = h.submitted.length;

    h.queue.stop();
    if (phase === "lookup") lookup.resolve(todos);
    if (phase === "lookup that fails") lookup.reject(new Error("locked"));
    if (phase === "opening") open.resolve({ ok: true, key: "app#1" });
    if (phase === "opening that fails") open.reject(new Error("no tab"));
    if (phase === "submitting") submit.resolve(false);
    await flush();
    h.queue.gone("app#1");
    await flush();

    expect(h.opened).toHaveLength(openedBefore);
    expect(h.submitted).toHaveLength(submittedBefore);
    expect(h.saved).toEqual([]);
    expect(h.closed).toEqual([]);
    expect(h.failed).toEqual([]);
    expect(h.interrupted).toEqual([
      { ws, message: closingMessage("First task") },
    ]);
  });

  it.each([true, false])(
    "refuses a request that the stop overtakes, list read: %s",
    async (readable) => {
      const ws = makeWs();
      const h = setup(ws, [makeTodo("First task")]);
      const lookup = deferred<Todo[]>();
      h.setOpenTodos(() => lookup.promise);

      const answer = h.queue.request(ws, "First");
      h.queue.stop();
      if (readable) lookup.resolve([makeTodo("First task")]);
      else lookup.reject(new Error("locked"));

      expect(await answer).toEqual({ ok: false, error: "JARVIS is closing" });
      await flush();
      expect(h.opened).toEqual([]);
      expect(h.interrupted).toEqual([]);
    },
  );

  it("does not name a task whose tab is closing", async () => {
    const ws = makeWs();
    const h = setup(ws, [makeTodo("First task")]);
    const close = deferred<void>();
    h.setClose(() => close.promise);
    await h.queue.request(ws, "First");
    await flush();
    h.queue.finished("app#1", { message: goodJson(), ended: "finished" });
    await flush();
    expect(h.closed).toEqual(["app#1"]);

    h.queue.stop();
    close.resolve();
    await flush();

    expect(h.interrupted).toEqual([]);
    expect(h.failed).toEqual([]);
  });

  it.each([true, false])(
    "does not name a task that is being saved, save succeeds: %s",
    async (succeeds) => {
      const ws = makeWs();
      const h = setup(ws, [makeTodo("First task"), makeTodo("Second task")]);
      const save = deferred<void>();
      h.setSave(() => save.promise);
      await h.queue.request(ws, "First");
      await h.queue.request(ws, "Second");
      await flush();
      h.queue.finished("app#1", { message: goodJson(), ended: "finished" });
      await flush();
      expect(h.saved).toHaveLength(1);

      h.queue.stop();
      if (succeeds) save.resolve();
      else save.reject(new Error("disk full"));
      await flush();

      expect(h.interrupted).toEqual([
        { ws, message: closingMessage("Second task") },
      ]);
      expect(h.failed).toEqual([]);
      expect(h.closed).toEqual([]);
      expect(h.opened).toHaveLength(1);
    },
  );

  it("says nothing with no details on the way, and nothing twice", async () => {
    const ws = makeWs();
    const idle = setup(ws, [makeTodo("First task")]);
    idle.queue.stop();
    expect(idle.interrupted).toEqual([]);

    const busy = setup(ws, [makeTodo("First task")]);
    await busy.queue.request(ws, "First");
    await flush();
    busy.queue.stop();
    busy.queue.stop();
    expect(busy.interrupted).toHaveLength(1);
  });
});
