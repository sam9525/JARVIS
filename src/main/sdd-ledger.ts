const PLAN_PATH_RE = /plan:\s*(\S+\.md)/i;
const PLAN_TASK_RE = /^#{2,4}\s+Task\s+(\d+[\w-]*)\s*:/;
const LOG_SECTION_RE = /^##\s+(Log|Progress)\b/i;
const LOG_TASK_RE = /^(?:- )?Task\s+(\d+[\w-]*)\s*:\s*(.+)$/;
const COMPLETE_RE = /^complete\b/i;
const LETTER_START_RE = /^[a-zA-Z]/;

export function ledgerPlan(ledgerText: string): string | undefined {
  const firstLine = ledgerText.split(/\r?\n/, 1)[0] ?? "";
  return PLAN_PATH_RE.exec(firstLine)?.[1];
}

export function countBuild(
  ledgerText: string,
  planText: string,
): { done: number; total: number } | undefined {
  const planIds = new Set<string>();
  for (const line of planText.split(/\r?\n/)) {
    const match = PLAN_TASK_RE.exec(line);
    if (match) planIds.add(match[1]);
  }
  if (planIds.size === 0) return undefined;

  const lines = ledgerText.split(/\r?\n/);
  const sectionIdx = lines.findIndex((line) => LOG_SECTION_RE.test(line));
  const start = sectionIdx === -1 ? 0 : sectionIdx + 1;

  const notes = new Map<string, string>();
  for (let i = start; i < lines.length; i++) {
    const match = LOG_TASK_RE.exec(lines[i]);
    if (match) notes.set(match[1], match[2]);
  }

  let done = 0;
  for (const id of planIds) {
    const own = notes.get(id);
    if (own !== undefined) {
      if (COMPLETE_RE.test(own)) done++;
      continue;
    }

    let splitCount = 0;
    let allComplete = true;
    for (const [logId, note] of notes) {
      if (
        logId.startsWith(id) &&
        LETTER_START_RE.test(logId.slice(id.length))
      ) {
        splitCount++;
        if (!COMPLETE_RE.test(note)) {
          allComplete = false;
          break;
        }
      }
    }
    if (splitCount > 0 && allComplete) done++;
  }

  return { done, total: planIds.size };
}
