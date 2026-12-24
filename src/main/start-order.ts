import { normalizeTaskText } from "../shared/task-text";
import type { ProjectChart, Todo } from "../shared/types";

const LEFT_OUT_MAX = 80;

function clipTask(text: string): string {
  return text.length <= LEFT_OUT_MAX
    ? text
    : `${text.slice(0, LEFT_OUT_MAX - 1)}…`;
}

export function startOrder(
  chart: ProjectChart,
  freeTabs: number,
  open: Todo[],
): string {
  const groupIndexByLabel = new Map<string, number>();
  chart.groups.forEach((group, idx) => {
    groupIndexByLabel.set(group.label.toLowerCase(), idx);
  });

  const taskGroupIndex = new Map<string, number>();
  const inChart = new Set<string>();
  for (const task of chart.tasks) {
    const norm = normalizeTaskText(task.text);
    inChart.add(norm);
    if (task.group !== null) {
      const idx = groupIndexByLabel.get(task.group.toLowerCase());
      if (idx !== undefined) taskGroupIndex.set(norm, idx);
    }
  }

  const blockersByGroup: Set<number>[] = chart.groups.map(() => new Set());
  for (const link of chart.links) {
    const fromIdx = taskGroupIndex.get(normalizeTaskText(link.from));
    const toIdx = taskGroupIndex.get(normalizeTaskText(link.to));
    if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) {
      continue;
    }
    if (link.kind === "same-code") {
      // Shared code is symmetric, so the later group waits for the earlier one.
      blockersByGroup[Math.max(fromIdx, toIdx)].add(Math.min(fromIdx, toIdx));
    } else if (fromIdx < toIdx) {
      blockersByGroup[toIdx].add(fromIdx);
    }
  }

  // The caller already occupies one tab; freeTabs counts additional parallel tabs.
  const slots = 1 + Math.max(0, freeTabs);
  let started = 0;
  const lines: string[] = [];

  chart.groups.forEach((group, idx) => {
    const blockers = [...blockersByGroup[idx]].sort((a, b) => a - b);
    if (blockers.length > 0) {
      const names = blockers.map((b) => chart.groups[b].label).join(", ");
      lines.push(`${idx + 1} ${group.label}: waits for ${names}`);
    } else if (started < slots) {
      started += 1;
      lines.push(`${idx + 1} ${group.label}: starts now`);
    } else {
      lines.push(`${idx + 1} ${group.label}: waits for a free tab`);
    }
  });

  const leftOut = new Map<string, string>();
  for (const task of open) {
    const norm = normalizeTaskText(task.text);
    if (task.done || task.working || inChart.has(norm)) continue;
    if (!leftOut.has(norm)) leftOut.set(norm, clipTask(task.text));
  }
  if (leftOut.size > 0) {
    lines.push(`Left out: ${[...leftOut.values()].join("; ")}`);
  }

  return lines.join("\n");
}
