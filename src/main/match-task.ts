import { cleanText, normalizeTaskText, splitTitle } from "../shared/task-text";
import type { Todo } from "../shared/types";

export function matchTask(
  start: unknown,
  tasks: Todo[],
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof start !== "string") {
    return { ok: false, error: "task must be the start of a task's text" };
  }
  // A caller may copy a whole line's title along with the start of its text.
  const label = splitTitle(cleanText(start)).text;
  const needle = normalizeTaskText(label);
  if (!needle) {
    return { ok: false, error: "task must be the start of a task's text" };
  }

  // Deduplicate by normalised text so repeated identical lines count as one task.
  const byNorm = new Map<string, string>();
  for (const task of tasks) {
    if (task.done) continue;
    const norm = normalizeTaskText(task.text);
    if (!byNorm.has(norm)) byNorm.set(norm, task.text);
  }

  const exact = byNorm.get(needle);
  if (exact !== undefined) {
    return { ok: true, text: exact };
  }

  const matches: string[] = [];
  for (const [norm, text] of byNorm) {
    if (norm.startsWith(needle)) matches.push(text);
  }

  if (matches.length === 0) {
    return { ok: false, error: `no open task starts with "${label}"` };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: `"${label}" matches ${matches.length} tasks; use more of its text`,
    };
  }
  return { ok: true, text: matches[0] };
}
