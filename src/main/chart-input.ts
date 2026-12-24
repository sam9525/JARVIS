import {
  checkKind,
  checkReason,
  checkSize,
  checkTitle,
  isRecord,
} from "./chart-fields";
import { matchTask } from "./match-task";
import { cleanText, normalizeTaskText } from "../shared/task-text";
import type {
  ChartGroup,
  ChartLink,
  ChartTask,
  ProjectChart,
  Todo,
} from "../shared/types";

const LABEL_PATTERN = /^[A-Za-z0-9-]{1,20}$/;

export type ChartInput =
  { ok: true; chart: ProjectChart } | { ok: false; error: string };

export function parseChartInput(raw: unknown, tasks: Todo[]): ChartInput {
  if (!isRecord(raw) || !Array.isArray(raw.groups) || raw.groups.length === 0) {
    return {
      ok: false,
      error: "groups must be a list with at least one group",
    };
  }
  if (raw.links !== undefined && !Array.isArray(raw.links)) {
    return { ok: false, error: "links must be a list" };
  }

  const groups: ChartGroup[] = [];
  const chartTasks: ChartTask[] = [];
  const seenLabels = new Map<string, string>();
  const seenTasks = new Set<string>();
  const titleToInfo = new Map<string, { text: string; index: number }>();

  for (const rawGroup of raw.groups) {
    if (!isRecord(rawGroup)) {
      return { ok: false, error: "each group must be an object" };
    }
    const label =
      typeof rawGroup.label === "string" ? rawGroup.label.trim() : "";
    if (!LABEL_PATTERN.test(label)) {
      return {
        ok: false,
        error: `label "${label}" must be one word of letters, digits and hyphens, at most 20 characters`,
      };
    }
    const labelKey = label.toLowerCase();
    const existingLabel = seenLabels.get(labelKey);
    if (existingLabel !== undefined) {
      return { ok: false, error: `label "${existingLabel}" is used twice` };
    }
    seenLabels.set(labelKey, label);

    const reason = checkReason(rawGroup.reason, `the reason of "${label}"`);
    if (!reason.ok) return reason;

    if (!Array.isArray(rawGroup.tasks) || rawGroup.tasks.length === 0) {
      return { ok: false, error: `group "${label}" has no tasks` };
    }

    groups.push({ label, reason: reason.value });

    for (const rawTask of rawGroup.tasks) {
      if (!isRecord(rawTask)) {
        return { ok: false, error: "each task must be an object" };
      }

      const checkedTitle = checkTitle(rawTask.title);
      if (!checkedTitle.ok) return checkedTitle;
      const title = checkedTitle.value;
      if (titleToInfo.has(title)) {
        return { ok: false, error: `title "${title}" is used twice` };
      }

      const size = checkSize(rawTask.size, title);
      if (!size.ok) return size;

      const matched = matchTask(rawTask.task, tasks);
      if (!matched.ok) return matched;

      const norm = normalizeTaskText(matched.text);
      if (seenTasks.has(norm)) {
        return { ok: false, error: `task "${matched.text}" is named twice` };
      }
      seenTasks.add(norm);

      titleToInfo.set(title, { text: matched.text, index: chartTasks.length });
      chartTasks.push({
        text: matched.text,
        title,
        size: size.value,
        group: label,
      });
    }
  }

  const links: ChartLink[] = [];
  for (const rawLink of raw.links ?? []) {
    if (!isRecord(rawLink)) {
      return { ok: false, error: "each link must be an object" };
    }

    const fromTitle =
      typeof rawLink.from === "string" ? cleanText(rawLink.from) : "";
    const fromInfo = titleToInfo.get(fromTitle);
    if (!fromInfo) {
      return {
        ok: false,
        error: `no task in this call has the title "${fromTitle}"`,
      };
    }

    const toTitle = typeof rawLink.to === "string" ? cleanText(rawLink.to) : "";
    const toInfo = titleToInfo.get(toTitle);
    if (!toInfo) {
      return {
        ok: false,
        error: `no task in this call has the title "${toTitle}"`,
      };
    }

    if (fromInfo.index === toInfo.index) {
      return { ok: false, error: `"${fromTitle}" is linked to itself` };
    }

    const kind = checkKind(rawLink.kind);
    if (!kind.ok) return kind;

    const why = checkReason(rawLink.why, "the why of a link");
    if (!why.ok) return why;

    // Order is group by group then task by task, so a waits link must point forward.
    if (kind.value === "waits" && toInfo.index < fromInfo.index) {
      return {
        ok: false,
        error: `"${toTitle}" waits for "${fromTitle}", so it must come after it`,
      };
    }

    links.push({
      from: fromInfo.text,
      to: toInfo.text,
      kind: kind.value,
      why: why.value,
    });
  }

  return { ok: true, chart: { groups, tasks: chartTasks, links } };
}
