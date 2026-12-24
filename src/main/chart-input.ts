import { matchTask } from "./match-task";
import { cleanText, normalizeTaskText } from "../shared/task-text";
import type {
  ChartGroup,
  ChartLink,
  ChartLinkKind,
  ChartTask,
  ProjectChart,
  TaskSize,
  Todo,
} from "../shared/types";

const LABEL_PATTERN = /^[A-Za-z0-9-]{1,20}$/;
const MAX_REASON_LENGTH = 160;
const MAX_TITLE_LENGTH = 60;

export type ChartInput =
  { ok: true; chart: ProjectChart } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTaskSize(value: unknown): value is TaskSize {
  return value === "low" || value === "mid" || value === "hard";
}

function isLinkKind(value: unknown): value is ChartLinkKind {
  return value === "same-code" || value === "waits";
}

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

    const reason =
      typeof rawGroup.reason === "string" ? cleanText(rawGroup.reason) : "";
    if (reason.length < 1 || reason.length > MAX_REASON_LENGTH) {
      return {
        ok: false,
        error: `the reason of "${label}" must be 1 to ${MAX_REASON_LENGTH} characters`,
      };
    }

    if (!Array.isArray(rawGroup.tasks) || rawGroup.tasks.length === 0) {
      return { ok: false, error: `group "${label}" has no tasks` };
    }

    groups.push({ label, reason });

    for (const rawTask of rawGroup.tasks) {
      if (!isRecord(rawTask)) {
        return { ok: false, error: "each task must be an object" };
      }

      const title =
        typeof rawTask.title === "string" ? cleanText(rawTask.title) : "";
      if (title.length < 1 || title.length > MAX_TITLE_LENGTH) {
        return {
          ok: false,
          error: `a title must be 1 to ${MAX_TITLE_LENGTH} characters`,
        };
      }
      if (titleToInfo.has(title)) {
        return { ok: false, error: `title "${title}" is used twice` };
      }

      if (!isTaskSize(rawTask.size)) {
        return {
          ok: false,
          error: `size of "${title}" must be low, mid or hard`,
        };
      }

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
        size: rawTask.size,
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

    if (!isLinkKind(rawLink.kind)) {
      return { ok: false, error: "link kind must be same-code or waits" };
    }

    const why = typeof rawLink.why === "string" ? cleanText(rawLink.why) : "";
    if (why.length < 1 || why.length > MAX_REASON_LENGTH) {
      return {
        ok: false,
        error: `the why of a link must be 1 to ${MAX_REASON_LENGTH} characters`,
      };
    }

    // Order is group by group then task by task, so a waits link must point forward.
    if (rawLink.kind === "waits" && toInfo.index < fromInfo.index) {
      return {
        ok: false,
        error: `"${toTitle}" waits for "${fromTitle}", so it must come after it`,
      };
    }

    links.push({
      from: fromInfo.text,
      to: toInfo.text,
      kind: rawLink.kind,
      why,
    });
  }

  return { ok: true, chart: { groups, tasks: chartTasks, links } };
}
