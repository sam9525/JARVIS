import { normalizeTaskText } from "../../shared/task-text";
import type {
  ChartLinkKind,
  ChartTask,
  ProjectChart,
  TaskSize,
  Todo,
} from "../../shared/types";

const HEAD_HEIGHT = 42;
const TASK_HEIGHT = 26;
const OWN_LABEL = "On their own";
const OWN_REASON = "No group; any order";
const NEW_LABEL = "New";
const NEW_REASON = "Added after the last sizing";

export type ChartRow =
  | {
      kind: "head";
      key: string;
      number: number | null;
      label: string;
      reason: string;
      y: number;
      height: number;
    }
  | {
      kind: "task";
      key: string;
      todo: Todo;
      title: string;
      size: TaskSize | null;
      y: number;
      height: number;
    };

export interface ChartLine {
  from: number;
  to: number;
  kind: ChartLinkKind;
  why: string;
  lane: number;
}

interface MatchedTodo {
  todo: Todo;
  task: ChartTask;
  order: number;
}

export function layoutChart(
  todos: Todo[],
  chart: ProjectChart | undefined,
): { rows: ChartRow[]; lines: ChartLine[]; height: number; lanes: number } {
  const chartTasks = new Map<string, { task: ChartTask; order: number }>();
  (chart?.tasks ?? []).forEach((task, order) => {
    const norm = normalizeTaskText(task.text);
    if (!chartTasks.has(norm)) chartTasks.set(norm, { task, order });
  });

  const groups = chart?.groups ?? [];
  const groupIndexByKey = new Map<string, number>();
  groups.forEach((group, idx) => {
    groupIndexByKey.set(group.label.toLowerCase(), idx);
  });

  const groupBuckets: MatchedTodo[][] = groups.map(() => []);
  const ownBucket: MatchedTodo[] = [];
  const newBucket: Todo[] = [];

  for (const todo of todos) {
    const match = chartTasks.get(normalizeTaskText(todo.text));
    if (!match) {
      newBucket.push(todo);
      continue;
    }
    const groupIdx =
      match.task.group !== null
        ? groupIndexByKey.get(match.task.group.toLowerCase())
        : undefined;
    if (groupIdx !== undefined) {
      groupBuckets[groupIdx].push({ todo, ...match });
    } else {
      ownBucket.push({ todo, ...match });
    }
  }

  const rows: ChartRow[] = [];
  const firstRowByNorm = new Map<string, number>();
  const seenTexts = new Map<string, number>();
  let y = 0;

  const pushHead = (
    key: string,
    number: number | null,
    label: string,
    reason: string,
  ): void => {
    rows.push({
      kind: "head",
      key,
      number,
      label,
      reason,
      y,
      height: HEAD_HEIGHT,
    });
    y += HEAD_HEIGHT;
  };

  const pushTask = (todo: Todo, title: string, size: TaskSize | null): void => {
    const norm = normalizeTaskText(todo.text);
    const seen = seenTexts.get(norm) ?? 0;
    seenTexts.set(norm, seen + 1);
    // Links attach to the first matching row when identical task lines exist.
    if (!firstRowByNorm.has(norm)) firstRowByNorm.set(norm, rows.length);
    rows.push({
      kind: "task",
      // The line number shifts when a task above goes, so the text is the key.
      key: `task:${seen}:${norm}`,
      todo,
      title,
      size,
      y,
      height: TASK_HEIGHT,
    });
    y += TASK_HEIGHT;
  };

  let groupNumber = 0;
  groups.forEach((group, idx) => {
    const bucket = groupBuckets[idx];
    if (bucket.length === 0) return;
    bucket.sort((a, b) => a.order - b.order);
    groupNumber += 1;
    pushHead(
      `head:group:${group.label.toLowerCase()}`,
      groupNumber,
      group.label,
      group.reason,
    );
    for (const item of bucket) {
      pushTask(item.todo, item.task.title, item.task.size);
    }
  });

  if (ownBucket.length > 0) {
    ownBucket.sort((a, b) => a.order - b.order);
    pushHead("head:own", null, OWN_LABEL, OWN_REASON);
    for (const item of ownBucket) {
      pushTask(item.todo, item.task.title, item.task.size);
    }
  }

  if (newBucket.length > 0) {
    pushHead("head:new", null, NEW_LABEL, NEW_REASON);
    for (const todo of newBucket) {
      pushTask(todo, todo.text, null);
    }
  }

  const lines: ChartLine[] = [];
  for (const link of chart?.links ?? []) {
    const from = firstRowByNorm.get(normalizeTaskText(link.from));
    const to = firstRowByNorm.get(normalizeTaskText(link.to));
    if (from === undefined || to === undefined || from === to) continue;
    lines.push({ from, to, kind: link.kind, why: link.why, lane: 0 });
  }

  // Shorter spans take inner lanes first so longer lines wrap cleanly outside them.
  const ordered = lines
    .map((line, index) => ({
      line,
      lo: Math.min(line.from, line.to),
      hi: Math.max(line.from, line.to),
      index,
    }))
    .sort(
      (a, b) => a.hi - a.lo - (b.hi - b.lo) || a.lo - b.lo || a.index - b.index,
    );

  const occupied: Array<Array<[number, number]>> = [];
  for (const item of ordered) {
    let lane = occupied.findIndex((ranges) =>
      ranges.every(([a, b]) => item.hi < a || b < item.lo),
    );
    if (lane === -1) {
      lane = occupied.length;
      occupied.push([]);
    }
    occupied[lane].push([item.lo, item.hi]);
    item.line.lane = lane;
  }

  return { rows, lines, height: y, lanes: occupied.length };
}
