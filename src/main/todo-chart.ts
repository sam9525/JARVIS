import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ProposalStoreFs } from "./todo-proposals";
import { normalizeTaskText } from "../shared/task-text";
import {
  projectKey,
  type ChartGroup,
  type ChartLink,
  type ChartTask,
  type ProjectChart,
  type ProposalChart,
  type Todo,
  type TodoChart,
  type TodoOpResult,
} from "../shared/types";

const READ_ERROR = "the chart file cannot be read now; try again";
const WRITE_ERROR = "could not save the chart file";

export const chartPath = (userData: string): string =>
  path.join(userData, "jarvis-todo-chart.json");

const defaultFs: ProposalStoreFs = {
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isChartGroup(value: unknown): value is ChartGroup {
  return (
    isRecord(value) &&
    typeof value.label === "string" &&
    typeof value.reason === "string"
  );
}

function isChartTask(value: unknown): value is ChartTask {
  return (
    isRecord(value) &&
    typeof value.text === "string" &&
    typeof value.title === "string" &&
    (value.size === "low" || value.size === "mid" || value.size === "hard") &&
    (value.group === null || typeof value.group === "string")
  );
}

function isChartLink(value: unknown): value is ChartLink {
  return (
    isRecord(value) &&
    typeof value.from === "string" &&
    typeof value.to === "string" &&
    (value.kind === "same-code" || value.kind === "waits") &&
    typeof value.why === "string"
  );
}

function isProjectChart(value: unknown): value is ProjectChart {
  return (
    isRecord(value) &&
    Array.isArray(value.groups) &&
    value.groups.every(isChartGroup) &&
    Array.isArray(value.tasks) &&
    value.tasks.every(isChartTask) &&
    Array.isArray(value.links) &&
    value.links.every(isChartLink)
  );
}

function projectOpenTodos(project: string, todos: Todo[]): Todo[] {
  const key = projectKey(project).toLowerCase();
  return todos.filter(
    (todo) =>
      !todo.done &&
      todo.project !== null &&
      projectKey(todo.project).toLowerCase() === key,
  );
}

function canReach(
  adj: Map<string, Set<string>>,
  start: string,
  target: string,
): boolean {
  const seen = new Set<string>([start]);
  const stack = [start];
  while (stack.length > 0) {
    const current = stack.pop();
    if (current === undefined) break;
    if (current === target) return true;
    const nexts = adj.get(current);
    if (!nexts) continue;
    for (const next of nexts) {
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

export function createChartStore(
  file: string,
  fsImpl: ProposalStoreFs = defaultFs,
): {
  /** Throws when the file exists and cannot be read. */
  all(): TodoChart;
  save(project: string, chart: ProjectChart, todos: Todo[]): TodoOpResult;
  addTask(
    project: string,
    text: string,
    info: ProposalChart,
    todos: Todo[],
  ): TodoOpResult;
} {
  // Read from disk on every call so a transient lock never caches an empty chart.
  function readAll(): TodoChart {
    let raw: string;
    try {
      raw = fsImpl.readFileSync(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return {};
      throw err;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }

    if (!isRecord(parsed)) return {};
    const valid: TodoChart = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (isProjectChart(entry)) valid[key] = entry;
    }
    return valid;
  }

  function writeAll(next: TodoChart): boolean {
    const tmp = `${file}.${randomUUID()}.tmp`;
    const payload = JSON.stringify(next, null, 2) + "\n";
    try {
      fsImpl.writeFileSync(tmp, payload, "utf8");
      fsImpl.renameSync(tmp, file);
    } catch {
      try {
        fsImpl.rmSync(tmp, { force: true });
      } catch {
        // best-effort temp cleanup
      }
      return false;
    }
    return true;
  }

  return {
    all(): TodoChart {
      return readAll();
    },

    save(project: string, chart: ProjectChart, todos: Todo[]): TodoOpResult {
      let current: TodoChart;
      try {
        current = readAll();
      } catch {
        return { ok: false, error: READ_ERROR };
      }

      const key = projectKey(project).toLowerCase();
      const openTodos = projectOpenTodos(project, todos);
      const openSet = new Set(openTodos.map((t) => normalizeTaskText(t.text)));
      const workingSet = new Set(
        openTodos
          .filter((t) => t.working)
          .map((t) => normalizeTaskText(t.text)),
      );

      const namedNorms = new Set(
        chart.tasks.map((t) => normalizeTaskText(t.text)),
      );
      const existing = current[key];

      const keptTasks = (existing?.tasks ?? []).filter((task) => {
        const norm = normalizeTaskText(task.text);
        return openSet.has(norm) && !namedNorms.has(norm);
      });

      const keptGroupKeys = new Set(
        keptTasks
          .filter((t) => t.group !== null)
          .map((t) => (t.group as string).toLowerCase()),
      );
      const keptGroups = (existing?.groups ?? []).filter((group) =>
        keptGroupKeys.has(group.label.toLowerCase()),
      );

      const keptGroupByKey = new Map(
        keptGroups.map((group) => [group.label.toLowerCase(), group]),
      );
      for (const incomingGroup of chart.groups) {
        const clash = keptGroupByKey.get(incomingGroup.label.toLowerCase());
        if (clash) {
          return {
            ok: false,
            error: `the chart already has a group "${clash.label}" with other tasks; use another label`,
          };
        }
      }

      const workingGroupKeys = new Set(
        keptTasks
          .filter(
            (t) =>
              t.group !== null && workingSet.has(normalizeTaskText(t.text)),
          )
          .map((t) => (t.group as string).toLowerCase()),
      );
      const workingKeptGroups = keptGroups.filter((group) =>
        workingGroupKeys.has(group.label.toLowerCase()),
      );
      const otherKeptGroups = keptGroups.filter(
        (group) => !workingGroupKeys.has(group.label.toLowerCase()),
      );

      const incomingTasks = chart.tasks.filter((task) =>
        openSet.has(normalizeTaskText(task.text)),
      );
      const incomingGroupKeys = new Set(
        incomingTasks
          .filter((t) => t.group !== null)
          .map((t) => (t.group as string).toLowerCase()),
      );
      const incomingGroups = chart.groups.filter((group) =>
        incomingGroupKeys.has(group.label.toLowerCase()),
      );

      const mergedGroups: ChartGroup[] = [
        ...workingKeptGroups,
        ...incomingGroups,
        ...otherKeptGroups,
      ];

      const tasksByGroup = new Map<string, ChartTask[]>();
      const ungroupedTasks: ChartTask[] = [];
      for (const task of [...keptTasks, ...incomingTasks]) {
        if (task.group === null) {
          ungroupedTasks.push(task);
          continue;
        }
        const gKey = task.group.toLowerCase();
        const bucket = tasksByGroup.get(gKey);
        if (bucket) bucket.push(task);
        else tasksByGroup.set(gKey, [task]);
      }

      const mergedTasks: ChartTask[] = [];
      for (const group of mergedGroups) {
        const bucket = tasksByGroup.get(group.label.toLowerCase());
        if (bucket) mergedTasks.push(...bucket);
      }
      mergedTasks.push(...ungroupedTasks);

      const keptLinks = (existing?.links ?? []).filter((link) => {
        const fromNorm = normalizeTaskText(link.from);
        const toNorm = normalizeTaskText(link.to);
        return (
          openSet.has(fromNorm) &&
          openSet.has(toNorm) &&
          !namedNorms.has(fromNorm) &&
          !namedNorms.has(toNorm)
        );
      });
      const incomingLinks = chart.links.filter(
        (link) =>
          openSet.has(normalizeTaskText(link.from)) &&
          openSet.has(normalizeTaskText(link.to)),
      );

      current[key] = {
        groups: mergedGroups,
        tasks: mergedTasks,
        links: [...keptLinks, ...incomingLinks],
      };

      return writeAll(current)
        ? { ok: true }
        : { ok: false, error: WRITE_ERROR };
    },

    addTask(
      project: string,
      text: string,
      info: ProposalChart,
      todos: Todo[],
    ): TodoOpResult {
      let current: TodoChart;
      try {
        current = readAll();
      } catch {
        return { ok: false, error: READ_ERROR };
      }

      const key = projectKey(project).toLowerCase();
      const openTodos = projectOpenTodos(project, todos);
      const openByNorm = new Map<string, string>();
      for (const todo of openTodos) {
        const norm = normalizeTaskText(todo.text);
        if (!openByNorm.has(norm)) openByNorm.set(norm, todo.text);
      }

      const newNorm = normalizeTaskText(text);
      const existing = current[key];

      const tasks = (existing?.tasks ?? []).filter((task) => {
        const norm = normalizeTaskText(task.text);
        return openByNorm.has(norm) && norm !== newNorm;
      });
      const activeGroupKeys = new Set(
        tasks
          .filter((t) => t.group !== null)
          .map((t) => (t.group as string).toLowerCase()),
      );
      const groups = (existing?.groups ?? []).filter((group) =>
        activeGroupKeys.has(group.label.toLowerCase()),
      );
      const links = (existing?.links ?? []).filter((link) => {
        const fromNorm = normalizeTaskText(link.from);
        const toNorm = normalizeTaskText(link.to);
        return (
          openByNorm.has(fromNorm) &&
          openByNorm.has(toNorm) &&
          fromNorm !== newNorm &&
          toNorm !== newNorm
        );
      });

      const taskByNorm = new Map(
        tasks.map((task) => [normalizeTaskText(task.text), task]),
      );

      let targetGroup: string | null = null;
      for (const pl of info.links) {
        if (pl.kind !== "same-code") continue;
        const otherNorm = normalizeTaskText(pl.text);
        if (!openByNorm.has(otherNorm) || otherNorm === newNorm) continue;
        const target = taskByNorm.get(otherNorm);
        if (target && target.group !== null) {
          targetGroup = target.group;
          break;
        }
      }

      const newTask: ChartTask = {
        text,
        title: info.title,
        size: info.size,
        group: targetGroup,
      };
      if (targetGroup !== null) {
        let insertAt = -1;
        const targetKey = targetGroup.toLowerCase();
        for (let i = 0; i < tasks.length; i++) {
          if (tasks[i].group?.toLowerCase() === targetKey) insertAt = i;
        }
        if (insertAt >= 0) tasks.splice(insertAt + 1, 0, newTask);
        else tasks.push(newTask);
      } else {
        tasks.push(newTask);
      }
      taskByNorm.set(newNorm, newTask);

      const groupRankByKey = new Map<string, number>();
      groups.forEach((group, idx) => {
        groupRankByKey.set(group.label.toLowerCase(), idx);
      });
      const rankOf = (norm: string): number => {
        const group = taskByNorm.get(norm)?.group;
        if (group === null || group === undefined) return groups.length;
        return groupRankByKey.get(group.toLowerCase()) ?? groups.length;
      };

      const waitsAdj = new Map<string, Set<string>>();
      const addWaitEdge = (fromNorm: string, toNorm: string): void => {
        const set = waitsAdj.get(fromNorm);
        if (set) set.add(toNorm);
        else waitsAdj.set(fromNorm, new Set([toNorm]));
      };
      for (const link of links) {
        if (link.kind === "waits") {
          addWaitEdge(normalizeTaskText(link.from), normalizeTaskText(link.to));
        }
      }

      for (const pl of info.links) {
        const otherNorm = normalizeTaskText(pl.text);
        const otherText = openByNorm.get(otherNorm);
        if (otherText === undefined || otherNorm === newNorm) continue;

        if (pl.kind === "same-code") {
          links.push({
            from: otherText,
            to: text,
            kind: "same-code",
            why: pl.why,
          });
          continue;
        }

        if (pl.direction !== "after" && pl.direction !== "before") continue;
        const from = pl.direction === "after" ? otherText : text;
        const to = pl.direction === "after" ? text : otherText;
        const fromNorm = normalizeTaskText(from);
        const toNorm = normalizeTaskText(to);

        // No group counts as last; a waits link cannot point backwards across groups or close a cycle.
        if (rankOf(fromNorm) > rankOf(toNorm)) continue;
        if (canReach(waitsAdj, toNorm, fromNorm)) continue;

        links.push({ from, to, kind: "waits", why: pl.why });
        addWaitEdge(fromNorm, toNorm);
      }

      current[key] = { groups, tasks, links };
      return writeAll(current)
        ? { ok: true }
        : { ok: false, error: WRITE_ERROR };
    },
  };
}
