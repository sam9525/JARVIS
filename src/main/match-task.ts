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
  // Two open lines can share a text under different titles, so every open task
  // is searched, not one per text.
  const byTitle = new Map<string, string>();
  for (const task of tasks) {
    if (task.done || !task.title || !titleNeedle) continue;
    if (normalizeTaskText(task.title) !== titleNeedle) continue;
    const norm = normalizeTaskText(task.text);
    if (!byTitle.has(norm)) byTitle.set(norm, task.text);
  }
  const titleMatches = [...byTitle.values()];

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
