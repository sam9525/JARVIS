import type { BuildProgress, BuildTask } from "../shared/types";

const PLAN_PATH_RE = /plan:\s*(\S+\.md)/i;
const PLAN_TASK_RE = /^#{2,4}\s+Task\s+(\d+[\w-]*)\s*:\s*(.*)$/;
const LOG_SECTION_RE = /^##\s+(Log|Progress)\b/i;
const LOG_TASK_RE = /^(?:- )?Task\s+(\d+[\w-]*)\s*:\s*(.+)$/;
const COMPLETE_RE = /^complete\b/i;
const WAITING_RE = /\b(blocked|waiting|waits|denied)\b/i;
const LETTER_START_RE = /^[a-zA-Z]/;

const isPartOf = (logId: string, planId: string): boolean =>
  logId.startsWith(planId) && LETTER_START_RE.test(logId.slice(planId.length));

function resolvePlanId(
  logId: string,
  planTitles: Map<string, string>,
): string | undefined {
  if (planTitles.has(logId)) return logId;
  let best: string | undefined;
  for (const id of planTitles.keys()) {
    if (
      isPartOf(logId, id) &&
      (best === undefined || id.length > best.length)
    ) {
      best = id;
    }
  }
  return best;
}

export function ledgerPlan(ledgerText: string): string | undefined {
  const firstLine = ledgerText.split(/\r?\n/, 1)[0] ?? "";
  return PLAN_PATH_RE.exec(firstLine)?.[1];
}

export function countBuild(
  ledgerText: string,
  planText: string,
): BuildProgress | undefined {
  const planTitles = new Map<string, string>();
  for (const line of planText.split(/\r?\n/)) {
    const match = PLAN_TASK_RE.exec(line);
    if (match && !planTitles.has(match[1])) {
      const title = match[2].replaceAll("`", "").trim();
      planTitles.set(
        match[1],
        title ? `Task ${match[1]}: ${title}` : `Task ${match[1]}`,
      );
    }
  }
  if (planTitles.size === 0) return undefined;

  const lines = ledgerText.split(/\r?\n/);
  const sectionIdx = lines.findIndex((line) => LOG_SECTION_RE.test(line));
  const start = sectionIdx === -1 ? 0 : sectionIdx + 1;

  const notes = new Map<string, string>();
  let lastLog: { id: string; note: string } | undefined;
  for (let i = start; i < lines.length; i++) {
    const match = LOG_TASK_RE.exec(lines[i]);
    if (match) {
      notes.set(match[1], match[2]);
      lastLog = { id: match[1], note: match[2] };
    }
  }

  let done = 0;
  const doneIds = new Set<string>();
  for (const id of planTitles.keys()) {
    const own = notes.get(id);
    if (own !== undefined) {
      if (COMPLETE_RE.test(own)) {
        done++;
        doneIds.add(id);
      }
      continue;
    }

    let splitCount = 0;
    let allComplete = true;
    for (const [logId, note] of notes) {
      if (isPartOf(logId, id)) {
        splitCount++;
        if (!COMPLETE_RE.test(note)) {
          allComplete = false;
          break;
        }
      }
    }
    if (splitCount > 0 && allComplete) {
      done++;
      doneIds.add(id);
    }
  }

  let task: BuildTask | undefined;
  if (lastLog && !WAITING_RE.test(lastLog.note)) {
    const planId = resolvePlanId(lastLog.id, planTitles);
    if (planId !== undefined && !doneIds.has(planId)) {
      const text = planTitles.get(planId);
      if (text !== undefined) task = { text, guess: false };
    }
  }
  if (!task) {
    for (const [id, text] of planTitles) {
      if (notes.has(id)) continue;
      let hasPart = false;
      for (const logId of notes.keys()) {
        if (isPartOf(logId, id)) {
          hasPart = true;
          break;
        }
      }
      if (!hasPart) {
        task = { text, guess: true };
        break;
      }
    }
  }

  return task
    ? { done, total: planTitles.size, task }
    : { done, total: planTitles.size };
}
