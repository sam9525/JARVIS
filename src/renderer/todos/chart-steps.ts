import { normalizeTaskText } from "../../shared/task-text";
import type {
  ChartLinkKind,
  ChartTask,
  ProjectChart,
  TaskSize,
  Todo,
} from "../../shared/types";

export interface TaskLink {
  kind: ChartLinkKind;
  role: "from" | "to";
  other: string;
  why: string;
}

export interface StepTask {
  key: string;
  todo: Todo;
  label: string;
  size: TaskSize | null;
  links: TaskLink[];
}

/** `on` is the key of the box waited for, `label` its name. */
export interface BoxWait {
  on: string;
  label: string;
  whys: string[];
}

/** `heading` is null for a box that holds one task with no group: its row is the heading. */
export interface StepBox {
  key: string;
  heading: string | null;
  label: string;
  reason: string | null;
  tasks: StepTask[];
  waits: BoxWait[];
}

/** Box keys: `from` is in one step, `to` in the next. */
export interface StepPair {
  from: string;
  to: string;
}

/** `gaps[i]` holds the lines between `steps[i]` and `steps[i + 1]`. */
export interface ChartSteps {
  steps: StepBox[][];
  gaps: StepPair[][];
  anyTime: StepBox[];
  fresh: StepBox | null;
}

const OWN_HEADING = "On their own";
const NEW_HEADING = "New";

interface KeptLink {
  fromNorm: string;
  toNorm: string;
  kind: ChartLinkKind;
  why: string;
}

interface BoxEntry {
  box: StepBox;
  isGroup: boolean;
}

function waitsFor(
  waitMap: Map<number, string[]>[],
  start: number,
  goal: number,
): boolean {
  const seen = new Set<number>([start]);
  const stack = [start];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === undefined) break;
    for (const next of waitMap[cur].keys()) {
      if (next === goal) return true;
      if (!seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return false;
}

function addWait(
  waitMap: Map<number, string[]>[],
  waitedBy: Set<number>[],
  waiter: number,
  target: number,
  why: string,
): void {
  const whys = waitMap[waiter].get(target);
  if (!whys) {
    waitMap[waiter].set(target, [why]);
    waitedBy[target].add(waiter);
    return;
  }
  if (!whys.includes(why)) whys.push(why);
}

function applyWaitLink(
  link: KeptLink,
  boxes: BoxEntry[],
  boxIndexByNorm: Map<string, number>,
  waitMap: Map<number, string[]>[],
  waitedBy: Set<number>[],
): void {
  const fromIdx = boxIndexByNorm.get(link.fromNorm);
  const toIdx = boxIndexByNorm.get(link.toNorm);
  if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) return;

  const fromGroup = boxes[fromIdx].isGroup;
  const toGroup = boxes[toIdx].isGroup;

  if (fromGroup && toGroup) {
    if (link.kind === "same-code") {
      // Shared code is symmetric, so the later group yields to the earlier one.
      addWait(
        waitMap,
        waitedBy,
        Math.max(fromIdx, toIdx),
        Math.min(fromIdx, toIdx),
        link.why,
      );
    } else if (fromIdx < toIdx) {
      addWait(waitMap, waitedBy, toIdx, fromIdx, link.why);
    }
    return;
  }

  if (fromGroup !== toGroup) {
    // A single task never holds back a group, so a waits link pointing the other way is dropped.
    if (link.kind === "waits" && !fromGroup) return;
    const waiter = fromGroup ? toIdx : fromIdx;
    const target = fromGroup ? fromIdx : toIdx;
    addWait(waitMap, waitedBy, waiter, target, link.why);
    return;
  }

  if (waitsFor(waitMap, fromIdx, toIdx)) return;
  addWait(waitMap, waitedBy, toIdx, fromIdx, link.why);
}

export function chartSteps(
  todos: Todo[],
  chart: ProjectChart | undefined,
): ChartSteps {
  if (todos.length === 0) {
    return { steps: [], gaps: [], anyTime: [], fresh: null };
  }

  const chartTasks = new Map<string, { task: ChartTask; order: number }>();
  (chart?.tasks ?? []).forEach((task, order) => {
    const norm = normalizeTaskText(task.text);
    if (!chartTasks.has(norm)) chartTasks.set(norm, { task, order });
  });

  const groups = chart?.groups ?? [];
  const groupIndexByLabel = new Map<string, number>();
  groups.forEach((group, idx) => {
    groupIndexByLabel.set(group.label.toLowerCase(), idx);
  });

  const presentNorms = new Set(
    todos.map((todo) => normalizeTaskText(todo.text)),
  );
  const keptLinks: KeptLink[] = [];
  const linkedNorms = new Set<string>();
  for (const link of chart?.links ?? []) {
    const fromNorm = normalizeTaskText(link.from);
    const toNorm = normalizeTaskText(link.to);
    if (
      !presentNorms.has(fromNorm) ||
      !presentNorms.has(toNorm) ||
      fromNorm === toNorm
    ) {
      continue;
    }
    keptLinks.push({ fromNorm, toNorm, kind: link.kind, why: link.why });
    linkedNorms.add(fromNorm);
    linkedNorms.add(toNorm);
  }

  const groupBuckets: { task: StepTask; order: number }[][] = groups.map(
    () => [],
  );
  const singleTasks: { norm: string; task: StepTask }[] = [];
  const ownTasks: StepTask[] = [];
  const freshTasks: StepTask[] = [];
  const seenCounts = new Map<string, number>();
  const firstTaskByNorm = new Map<string, StepTask>();

  for (const todo of todos) {
    const norm = normalizeTaskText(todo.text);
    const seen = seenCounts.get(norm) ?? 0;
    seenCounts.set(norm, seen + 1);

    const match = chartTasks.get(norm);
    const task: StepTask = {
      key: `${seen}:${norm}`,
      todo,
      label: todo.title || match?.task.title || todo.text,
      size: match?.task.size ?? null,
      links: [],
    };
    if (seen === 0) firstTaskByNorm.set(norm, task);

    const groupIdx =
      match && match.task.group !== null
        ? groupIndexByLabel.get(match.task.group.toLowerCase())
        : undefined;
    if (groupIdx !== undefined && match) {
      groupBuckets[groupIdx].push({ task, order: match.order });
    } else if (linkedNorms.has(norm) && seen === 0) {
      singleTasks.push({ norm, task });
    } else if (match) {
      ownTasks.push(task);
    } else {
      freshTasks.push(task);
    }
  }

  const boxes: BoxEntry[] = [];
  const boxIndexByNorm = new Map<string, number>();
  let groupNumber = 0;

  groups.forEach((group, idx) => {
    const bucket = groupBuckets[idx];
    if (bucket.length === 0) return;
    bucket.sort((a, b) => a.order - b.order);
    groupNumber += 1;
    const boxIdx = boxes.length;
    for (const item of bucket) {
      const norm = normalizeTaskText(item.task.todo.text);
      if (!boxIndexByNorm.has(norm)) boxIndexByNorm.set(norm, boxIdx);
    }
    boxes.push({
      isGroup: true,
      box: {
        key: `group:${group.label.toLowerCase()}`,
        heading: `${groupNumber}. ${group.label}`,
        label: group.label,
        reason: group.reason || null,
        tasks: bucket.map((item) => item.task),
        waits: [],
      },
    });
  });

  for (const entry of singleTasks) {
    boxIndexByNorm.set(entry.norm, boxes.length);
    boxes.push({
      isGroup: false,
      box: {
        key: `task:${entry.norm}`,
        heading: null,
        label: entry.task.label,
        reason: null,
        tasks: [entry.task],
        waits: [],
      },
    });
  }

  for (const link of keptLinks) {
    const fromTask = firstTaskByNorm.get(link.fromNorm);
    const toTask = firstTaskByNorm.get(link.toNorm);
    if (!fromTask || !toTask) continue;
    fromTask.links.push({
      kind: link.kind,
      role: "from",
      other: toTask.label,
      why: link.why,
    });
    toTask.links.push({
      kind: link.kind,
      role: "to",
      other: fromTask.label,
      why: link.why,
    });
  }

  const waitMap: Map<number, string[]>[] = boxes.map(() => new Map());
  const waitedBy: Set<number>[] = boxes.map(() => new Set());

  // Hard ordering claims the direction before symmetric shared-code links can reverse it.
  for (const link of keptLinks) {
    if (link.kind === "waits") {
      applyWaitLink(link, boxes, boxIndexByNorm, waitMap, waitedBy);
    }
  }
  for (const link of keptLinks) {
    if (link.kind === "same-code") {
      applyWaitLink(link, boxes, boxIndexByNorm, waitMap, waitedBy);
    }
  }

  boxes.forEach((entry, idx) => {
    const targets = [...waitMap[idx].keys()].sort((a, b) => a - b);
    entry.box.waits = targets.map((target) => ({
      on: boxes[target].box.key,
      label: boxes[target].box.label,
      whys: waitMap[idx].get(target) ?? [],
    }));
  });

  const memo = new Array<number>(boxes.length).fill(-1);
  const stepOf = (idx: number): number => {
    if (memo[idx] !== -1) return memo[idx];
    let deepest = -1;
    for (const target of waitMap[idx].keys()) {
      const depth = stepOf(target);
      if (depth > deepest) deepest = depth;
    }
    memo[idx] = deepest + 1;
    return memo[idx];
  };

  const steps: StepBox[][] = [];
  const anyTime: StepBox[] = [];
  const stepByKey = new Map<string, number>();

  boxes.forEach((entry, idx) => {
    if (waitMap[idx].size === 0 && waitedBy[idx].size === 0) {
      anyTime.push(entry.box);
      return;
    }
    const step = stepOf(idx);
    while (steps.length <= step) steps.push([]);
    steps[step].push(entry.box);
    stepByKey.set(entry.box.key, step);
  });

  if (ownTasks.length > 0) {
    anyTime.push({
      key: "own",
      heading: OWN_HEADING,
      label: OWN_HEADING,
      reason: null,
      tasks: ownTasks,
      waits: [],
    });
  }

  const gaps: StepPair[][] = [];
  for (let s = 0; s < steps.length - 1; s += 1) {
    const pairs: StepPair[] = [];
    for (const box of steps[s + 1]) {
      for (const wait of box.waits) {
        if (stepByKey.get(wait.on) === s) {
          pairs.push({ from: wait.on, to: box.key });
        }
      }
    }
    gaps.push(pairs);
  }

  const fresh: StepBox | null =
    freshTasks.length > 0
      ? {
          key: "new",
          heading: NEW_HEADING,
          label: NEW_HEADING,
          reason: null,
          tasks: freshTasks,
          waits: [],
        }
      : null;

  return { steps, gaps, anyTime, fresh };
}
