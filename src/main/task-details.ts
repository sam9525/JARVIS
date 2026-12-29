import { parseDetailsAnswer } from "./details-answer";
import { detailsPrompt } from "./details-prompt";
import { matchTask } from "./match-task";
import { cleanText, normalizeTaskText } from "../shared/task-text";
import type { ProposalChart, Todo, TurnEnd, Workspace } from "../shared/types";

export const DETAILS_TIMEOUT_MS = 10 * 60 * 1000;

const RECENT_CLOSE_MS = 60 * 1000;
const MAX_LABEL_LENGTH = 60;

export interface TaskDetailsDeps {
  /** the project's open and working tasks, read now */
  openTodos(ws: Workspace): Promise<Todo[]>;
  /** opens the tab and waits until it is ready; `reason` is plain words */
  open(
    ws: Workspace,
  ): Promise<{ ok: true; key: string } | { ok: false; reason: string }>;
  /** types the prompt and confirms the submit */
  submit(key: string, prompt: string): Promise<boolean>;
  /** resolves once the tab and its worktree are gone */
  close(key: string): Promise<void>;
  /** saves line and chart; a line the user changed meanwhile is left alone. Rejects when the line cannot be written */
  save(
    ws: Workspace,
    oldText: string,
    answer: { text: string; chart: ProposalChart },
  ): Promise<void>;
  /** key is null when no tab opened */
  failed(ws: Workspace, key: string | null, message: string): void;
  /** the app is closing with details still on the way; one call per project */
  interrupted(ws: Workspace, message: string): void;
  /** true when a session that is not a details tab now holds this key */
  reused(key: string): boolean;
  log(line: string): void;
}

type Finish = { message: string; ended: TurnEnd; error?: string };

type Outcome =
  { kind: "finish"; finish: Finish } | { kind: "gone" } | { kind: "timeout" };

type SubmitOutcome =
  | { kind: "submitted"; ok: boolean }
  | { kind: "submit-error"; err: unknown }
  | { kind: "gone" };

type Phase =
  | "lookup"
  | "opening"
  | "submitting"
  | "waiting"
  | "settling"
  | "saving"
  | "closing";

interface QueuedItem {
  ws: Workspace;
  text: string;
  title: string | null;
}

interface Running {
  ws: Workspace;
  text: string;
  title: string | null;
  phase: Phase;
  bufferedFinish: Finish | null;
  exited: boolean;
  wake: ((outcome: Outcome) => void) | null;
}

interface ProjectQueue {
  running: Running | null;
  waiting: QueuedItem[];
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isCodeProject(ws: Workspace): boolean {
  return ws.kind === "code" && !ws.isSelf && !ws.isScratch;
}

function taskLabel(task: { title: string | null; text: string }): string {
  return task.title || task.text.slice(0, MAX_LABEL_LENGTH);
}

function failureMessage(
  task: { title: string | null; text: string },
  reason: string,
): string {
  const clean = reason.trim().replace(/\.$/, "") || "unknown error";
  return `Task details failed: "${taskLabel(task)}" — ${clean}. The task keeps your words.`;
}

function interruptedMessage(
  tasks: Array<{ title: string | null; text: string }>,
): string {
  const names = tasks.map((task) => `"${taskLabel(task)}"`).join(", ");
  return `Task details failed: ${names} — JARVIS closed before the details were ready. The tasks keep your words.`;
}

function createRunning({ ws, text, title }: QueuedItem): Running {
  return {
    ws,
    text,
    title,
    phase: "lookup",
    bufferedFinish: null,
    exited: false,
    wake: null,
  };
}

/** matchTask reads text before titles, so a bare title can land on another task
 * whose text starts with the same words. */
function isAnotherTasksTitle(
  given: string,
  matchedText: string,
  todos: Todo[],
): boolean {
  const needle = normalizeTaskText(given);
  const matched = normalizeTaskText(matchedText);
  if (needle === matched || !matched.startsWith(needle)) return false;
  return todos.some(
    (t) =>
      !t.done &&
      t.title !== null &&
      normalizeTaskText(t.title) === needle &&
      normalizeTaskText(t.text) !== matched,
  );
}

export function createTaskDetails(deps: TaskDetailsDeps): {
  request(
    ws: Workspace,
    task: unknown,
  ): Promise<
    { ok: true; text: string; started: boolean } | { ok: false; error: string }
  >;
  /** the key belongs to a running details tab, or to one closed under a minute ago */
  owns(key: string): boolean;
  finished(
    key: string,
    finish: { message: string; ended: TurnEnd; error?: string },
  ): void;
  gone(key: string): void;
  /** reports every unfinished task through `interrupted`; nothing runs after it */
  stop(): void;
} {
  const queues = new Map<string, ProjectQueue>();
  const byKey = new Map<string, Running>();
  const recentlyClosed = new Map<string, number>();
  let stopped = false;

  function recordRecentlyClosed(key: string): void {
    const now = Date.now();
    for (const [oldKey, closedAt] of recentlyClosed) {
      if (now - closedAt >= RECENT_CLOSE_MS) recentlyClosed.delete(oldKey);
    }
    recentlyClosed.set(key, now);
  }

  function submitAndRaceGone(
    running: Running,
    key: string,
    prompt: string,
  ): Promise<SubmitOutcome> {
    running.phase = "submitting";
    return new Promise<SubmitOutcome>((resolve) => {
      let settled = false;
      const done = (value: SubmitOutcome): void => {
        if (settled) return;
        settled = true;
        running.wake = null;
        resolve(value);
      };
      running.wake = (outcome) => {
        if (outcome.kind === "gone") done({ kind: "gone" });
      };
      try {
        deps.submit(key, prompt).then(
          (ok) => done({ kind: "submitted", ok }),
          (err: unknown) => done({ kind: "submit-error", err }),
        );
      } catch (err) {
        done({ kind: "submit-error", err });
      }
    });
  }

  function waitForFinish(running: Running): Promise<Outcome> {
    running.phase = "waiting";
    return new Promise<Outcome>((resolve) => {
      let settled = false;
      const timer = setTimeout(
        () => done({ kind: "timeout" }),
        DETAILS_TIMEOUT_MS,
      );
      const done = (outcome: Outcome): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        running.wake = null;
        // Move out of "waiting" synchronously so a back-to-back gone or
        // duplicate finish in the same turn does nothing.
        running.phase = "settling";
        resolve(outcome);
      };
      running.wake = done;
    });
  }

  async function runOne(running: Running): Promise<void> {
    const { ws } = running;
    let todos: Todo[];
    try {
      todos = await deps.openTodos(ws);
    } catch (err) {
      deps.log(
        `task details openTodos failed (${ws.name}): ${errMessage(err)}`,
      );
      if (stopped) return;
      deps.failed(
        ws,
        null,
        failureMessage({ title: null, text: running.text }, errMessage(err)),
      );
      return;
    }
    if (stopped) return;

    // Re-read by exact text so a task ticked, edited or started while waiting is skipped.
    const task = todos.find((t) => !t.done && t.text === running.text);
    if (!task || task.working) return;
    const others = todos.filter((t) => !t.done && t.text !== task.text);

    running.phase = "opening";
    let opened: { ok: true; key: string } | { ok: false; reason: string };
    try {
      opened = await deps.open(ws);
    } catch (err) {
      deps.log(`task details open failed (${ws.name}): ${errMessage(err)}`);
      if (stopped) return;
      deps.failed(ws, null, failureMessage(task, errMessage(err)));
      return;
    }
    if (stopped) return;
    if (!opened.ok) {
      deps.failed(ws, null, failureMessage(task, opened.reason));
      return;
    }

    const { key } = opened;
    recentlyClosed.delete(key);
    byKey.set(key, running);

    try {
      const prompt = detailsPrompt(task, others);
      const submitOutcome = await submitAndRaceGone(running, key, prompt);
      if (stopped) return;
      if (submitOutcome.kind === "gone") {
        deps.failed(
          ws,
          key,
          failureMessage(task, "the tab closed before answering"),
        );
        return;
      }
      if (submitOutcome.kind === "submit-error") {
        deps.log(
          `task details submit failed (${key}): ${errMessage(submitOutcome.err)}`,
        );
        deps.failed(
          ws,
          key,
          failureMessage(task, errMessage(submitOutcome.err)),
        );
        return;
      }
      if (!submitOutcome.ok) {
        deps.failed(
          ws,
          key,
          failureMessage(task, "the prompt could not be submitted"),
        );
        return;
      }

      let outcome: Outcome;
      if (running.bufferedFinish) {
        outcome = { kind: "finish", finish: running.bufferedFinish };
        running.phase = "settling";
      } else if (running.exited) {
        outcome = { kind: "gone" };
        running.phase = "settling";
      } else {
        outcome = await waitForFinish(running);
      }
      if (stopped) return;

      if (outcome.kind === "gone") {
        deps.failed(
          ws,
          key,
          failureMessage(task, "the tab closed before answering"),
        );
        return;
      }
      if (outcome.kind === "timeout") {
        deps.failed(
          ws,
          key,
          failureMessage(task, "timed out after 10 minutes"),
        );
        return;
      }

      const { finish } = outcome;
      if (finish.ended === "failed") {
        const reason = finish.error?.trim()
          ? `the turn failed (${finish.error.trim()})`
          : "the turn failed";
        deps.failed(ws, key, failureMessage(task, reason));
        return;
      }

      const parsed = parseDetailsAnswer(finish.message, task.title, others);
      if (!parsed.ok) {
        deps.failed(ws, key, failureMessage(task, parsed.error));
        return;
      }

      for (const reason of parsed.dropped) {
        deps.log(`task details dropped link (${taskLabel(task)}): ${reason}`);
      }

      try {
        running.phase = "saving";
        await deps.save(ws, task.text, {
          text: parsed.text,
          chart: parsed.chart,
        });
      } catch (err) {
        deps.log(
          `task details save failed (${taskLabel(task)}): ${errMessage(err)}`,
        );
        if (stopped) return;
        deps.failed(ws, key, failureMessage(task, errMessage(err)));
      }
    } finally {
      // A stopped queue leaves its tab to the quit, which ends every pty.
      if (!stopped) await closeTab(running, key);
    }
  }

  async function closeTab(running: Running, key: string): Promise<void> {
    // Mark closing before close() so the tab's exit event does nothing.
    running.phase = "closing";
    running.wake = null;
    try {
      await deps.close(key);
    } catch (err) {
      deps.log(`task details close failed (${key}): ${errMessage(err)}`);
    } finally {
      byKey.delete(key);
      recordRecentlyClosed(key);
    }
  }

  async function pump(wsId: string, queue: ProjectQueue): Promise<void> {
    while (queue.running) {
      const current = queue.running;
      try {
        await runOne(current);
      } catch (err) {
        deps.log(
          `task details unexpected error (${current.ws.name}): ${errMessage(err)}`,
        );
      }
      const next = queue.waiting.shift();
      queue.running = next ? createRunning(next) : null;
    }
    queues.delete(wsId);
  }

  return {
    async request(ws, task) {
      if (!isCodeProject(ws)) {
        return { ok: false, error: `${ws.name} is not a code project` };
      }

      let todos: Todo[];
      try {
        todos = await deps.openTodos(ws);
      } catch (err) {
        deps.log(
          `task details openTodos failed (${ws.name}): ${errMessage(err)}`,
        );
        return {
          ok: false,
          error: stopped
            ? "JARVIS is closing"
            : "the to-do list cannot be read",
        };
      }
      if (stopped) return { ok: false, error: "JARVIS is closing" };
      const matched = matchTask(task, todos);
      if (!matched.ok) return matched;
      const given = cleanText(String(task));
      if (isAnotherTasksTitle(given, matched.text, todos)) {
        return {
          ok: false,
          error: `"${given}" fits two tasks; use more of the text`,
        };
      }

      const found = todos.find((t) => !t.done && t.text === matched.text);
      if (found?.working) {
        return { ok: false, error: "that task is already being worked on" };
      }

      let queue = queues.get(ws.id);
      if (!queue) {
        queue = { running: null, waiting: [] };
        queues.set(ws.id, queue);
      }

      if (
        queue.running?.text === matched.text ||
        queue.waiting.some((item) => item.text === matched.text)
      ) {
        return { ok: false, error: "its details are already on the way" };
      }

      const item = { ws, text: matched.text, title: found?.title ?? null };
      if (queue.running) {
        queue.waiting.push(item);
        return { ok: true, text: matched.text, started: false };
      }

      queue.running = createRunning(item);
      void pump(ws.id, queue);
      return { ok: true, text: matched.text, started: true };
    },

    owns(key) {
      if (deps.reused(key)) {
        recentlyClosed.delete(key);
        return false;
      }
      if (byKey.has(key)) return true;
      const closedAt = recentlyClosed.get(key);
      if (closedAt === undefined) return false;
      if (Date.now() - closedAt < RECENT_CLOSE_MS) return true;
      recentlyClosed.delete(key);
      return false;
    },

    finished(key, finish) {
      const running = byKey.get(key);
      if (!running) return;
      if (running.phase === "submitting") {
        // Hold the finish until submit confirms whether this prompt actually ran.
        if (!running.bufferedFinish) running.bufferedFinish = finish;
        return;
      }
      if (running.phase === "waiting") {
        running.wake?.({ kind: "finish", finish });
      }
    },

    gone(key) {
      const running = byKey.get(key);
      if (!running) return;
      if (running.phase === "submitting" || running.phase === "waiting") {
        running.exited = true;
        // An answer already held counts once the submit is confirmed.
        if (!running.bufferedFinish) running.wake?.({ kind: "gone" });
      }
    },

    stop() {
      if (stopped) return;
      stopped = true;
      for (const queue of queues.values()) {
        const { running, waiting } = queue;
        // A save under way may change the words; a closing task is already settled.
        const unfinished =
          running && running.phase !== "saving" && running.phase !== "closing"
            ? [running, ...waiting]
            : waiting;
        queue.waiting = [];
        if (unfinished.length) {
          deps.interrupted(unfinished[0].ws, interruptedMessage(unfinished));
        }
      }
    },
  };
}
