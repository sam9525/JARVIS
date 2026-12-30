import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isLinkKind, isRecord, isTaskSize } from "./chart-fields";
import { projectOpenTodos } from "./project-todos";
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
    isTaskSize(value.size) &&
    (value.group === null || typeof value.group === "string")
  );
}

function isChartLink(value: unknown): value is ChartLink {
  return (
    isRecord(value) &&
    typeof value.from === "string" &&
    typeof value.to === "string" &&
    isLinkKind(value.kind) &&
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

function sameLink(
  a: Pick<ChartLink, "from" | "to" | "kind">,
  b: Pick<ChartLink, "from" | "to" | "kind">,
): boolean {
  if (a.kind !== b.kind) return false;
  const aFrom = normalizeTaskText(a.from);
  const aTo = normalizeTaskText(a.to);
  const bFrom = normalizeTaskText(b.from);
  const bTo = normalizeTaskText(b.to);
  if (aFrom === bFrom && aTo === bTo) return true;
  return a.kind === "same-code" && aFrom === bTo && aTo === bFrom;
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
  detailTask(
    project: string,
    oldText: string,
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

  function placeTask(
    project: string,
    text: string,
    info: ProposalChart,
    todos: Todo[],
    oldText?: string,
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
    const preserve = oldText !== undefined;
    const oldNorm = preserve ? normalizeTaskText(oldText) : null;
    // Another open line with the old text still owns that chart entry.
    const shouldRename =
      oldNorm !== null && oldNorm !== newNorm && !openByNorm.has(oldNorm);

    const renamedTasks = shouldRename
      ? (existing?.tasks ?? []).map((task) =>
          normalizeTaskText(task.text) === oldNorm ? { ...task, text } : task,
        )
      : (existing?.tasks ?? []);
    const renamedLinks = shouldRename
      ? (existing?.links ?? []).map((link) => ({
          ...link,
          from: normalizeTaskText(link.from) === oldNorm ? text : link.from,
          to: normalizeTaskText(link.to) === oldNorm ? text : link.to,
        }))
      : (existing?.links ?? []);

    const seenTasks = new Set<string>();
    const tasks: ChartTask[] = [];
    let keptIndex = -1;
    for (const task of renamedTasks) {
      const norm = normalizeTaskText(task.text);
      if (!openByNorm.has(norm) || seenTasks.has(norm)) continue;
      if (norm === newNorm) {
        if (!preserve || task.group === null) continue;
        keptIndex = tasks.length;
      }
      seenTasks.add(norm);
      tasks.push(task);
    }

    const activeGroupKeys = new Set(
      tasks
        .filter((t) => t.group !== null)
        .map((t) => (t.group as string).toLowerCase()),
    );
    const groups = (existing?.groups ?? []).filter((group) =>
      activeGroupKeys.has(group.label.toLowerCase()),
    );

    const links: ChartLink[] = [];
    for (const link of renamedLinks) {
      const fromNorm = normalizeTaskText(link.from);
      const toNorm = normalizeTaskText(link.to);
      if (!openByNorm.has(fromNorm) || !openByNorm.has(toNorm)) continue;
      if (fromNorm === toNorm) continue;
      if (!preserve && (fromNorm === newNorm || toNorm === newNorm)) continue;
      if (links.some((kept) => sameLink(kept, link))) continue;
      links.push(link);
    }

    const taskByNorm = new Map(
      tasks.map((task) => [normalizeTaskText(task.text), task]),
    );

    const groupRankByKey = new Map<string, number>();
    groups.forEach((group, idx) => {
      groupRankByKey.set(group.label.toLowerCase(), idx);
    });
    const rankOf = (norm: string): number => {
      const group = taskByNorm.get(norm)?.group;
      if (group === null || group === undefined) return groups.length;
      return groupRankByKey.get(group.toLowerCase()) ?? groups.length;
    };

    if (keptIndex >= 0) {
      const updated: ChartTask = {
        text,
        title: info.title,
        size: info.size,
        group: tasks[keptIndex].group,
      };
      tasks[keptIndex] = updated;
      taskByNorm.set(newNorm, updated);
    } else {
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
      // A task it waits for in a later group, or in none, would come after it.
      const targetRank = groupRankByKey.get(targetGroup?.toLowerCase() ?? "");
      if (
        targetRank !== undefined &&
        links.some(
          (link) =>
            link.kind === "waits" &&
            normalizeTaskText(link.to) === newNorm &&
            rankOf(normalizeTaskText(link.from)) > targetRank,
        )
      ) {
        targetGroup = null;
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
    }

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
        const candidate: ChartLink = {
          from: otherText,
          to: text,
          kind: "same-code",
          why: pl.why,
        };
        if (links.some((kept) => sameLink(kept, candidate))) continue;
        links.push(candidate);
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

      const candidate: ChartLink = { from, to, kind: "waits", why: pl.why };
      if (links.some((kept) => sameLink(kept, candidate))) continue;
      links.push(candidate);
      addWaitEdge(fromNorm, toNorm);
    }

    current[key] = { groups, tasks, links };
    return writeAll(current) ? { ok: true } : { ok: false, error: WRITE_ERROR };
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
      return placeTask(project, text, info, todos);
    },

    detailTask(
      project: string,
      oldText: string,
      text: string,
      info: ProposalChart,
      todos: Todo[],
    ): TodoOpResult {
      return placeTask(project, text, info, todos, oldText);
    },
  };
}
