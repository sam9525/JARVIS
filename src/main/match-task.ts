import { cleanText, normalizeTaskText, splitTitle } from "../shared/task-text";
import type { Todo } from "../shared/types";

export function matchTask(
  start: unknown,
  tasks: Todo[],
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof start !== "string") {
    return { ok: false, error: "task must be the start of a task's text" };
  }
  const cleaned = cleanText(start);
  // A caller may copy a whole line's title along with the start of its text.
  const { title: givenTitle, text: label } = splitTitle(cleaned);
  const needle = normalizeTaskText(label);
  if (!needle) {
    return { ok: false, error: "task must be the start of a task's text" };
  }

  // Deduplicate by normalised text so repeated identical lines count as one task.
  const byNorm = new Map<string, Todo>();
  for (const task of tasks) {
    if (task.done) continue;
    const norm = normalizeTaskText(task.text);
    if (!byNorm.has(norm)) byNorm.set(norm, task);
  }

  const exact = byNorm.get(needle);
  if (exact !== undefined) {
    return { ok: true, text: exact.text };
  }

  const matches: string[] = [];
  for (const [norm, task] of byNorm) {
    if (norm.startsWith(needle)) matches.push(task.text);
  }

  if (matches.length === 1) {
    return { ok: true, text: matches[0] };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: `"${label}" matches ${matches.length} tasks; use more of its text`,
    };
  }

  // Rewriting a task's text keeps its title, so fall back to title matching
  // only when no open task's text starts with the given input.
  const wantedTitle =
    givenTitle ?? cleaned.replace(/^\*\*(.*)\*\*$/, "$1").trim();
  const titleNeedle = normalizeTaskText(wantedTitle);
  const titleMatches: string[] = [];
  if (titleNeedle) {
    for (const task of byNorm.values()) {
      if (task.title && normalizeTaskText(task.title) === titleNeedle) {
        titleMatches.push(task.text);
      }
    }
  }

  if (titleMatches.length === 1) {
    return { ok: true, text: titleMatches[0] };
  }
  if (titleMatches.length > 1) {
    return {
      ok: false,
      error: `"${wantedTitle}" is the title of ${titleMatches.length} tasks; use the start of the text`,
    };
  }
  return {
    ok: false,
    error: `no open task starts with "${label}"; if the line was rewritten, use its title`,
  };
}
