import { cleanText } from "../shared/task-text";
import type { ChartLinkKind, TaskSize } from "../shared/types";

const MAX_REASON_LENGTH = 160;
const MAX_TITLE_LENGTH = 60;

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isTaskSize(value: unknown): value is TaskSize {
  return value === "low" || value === "mid" || value === "hard";
}

export function isLinkKind(value: unknown): value is ChartLinkKind {
  return value === "same-code" || value === "waits";
}

function checkText(value: unknown, what: string, max: number): Checked<string> {
  const clean = typeof value === "string" ? cleanText(value) : "";
  return clean.length >= 1 && clean.length <= max
    ? { ok: true, value: clean }
    : { ok: false, error: `${what} must be 1 to ${max} characters` };
}

// A `*` would end the bold marks a TODO.md line keeps its title in.
export function checkTitle(value: unknown): Checked<string> {
  const checked = checkText(value, "a title", MAX_TITLE_LENGTH);
  return checked.ok && checked.value.includes("*")
    ? { ok: false, error: "a title cannot contain *" }
    : checked;
}

export const checkReason = (value: unknown, what: string): Checked<string> =>
  checkText(value, what, MAX_REASON_LENGTH);

export const checkSize = (value: unknown, title: string): Checked<TaskSize> =>
  isTaskSize(value)
    ? { ok: true, value }
    : { ok: false, error: `size of "${title}" must be low, mid or hard` };

export const checkKind = (value: unknown): Checked<ChartLinkKind> =>
  isLinkKind(value)
    ? { ok: true, value }
    : { ok: false, error: "link kind must be same-code or waits" };
