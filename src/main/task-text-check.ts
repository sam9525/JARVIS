import { cleanText, splitTitle, TITLE_IN_TEXT } from "../shared/task-text";
import type { Checked } from "./chart-fields";

const MAX_TEXT_LENGTH = 1000;
const TRAILING_PROJECT = /\s@\S+$/;
const TRAILING_DATE = /\s\d{4}-\d{2}-\d{2}$/;

// Refuses text that would parse back as a title, @project, or date on a TODO.md line.
export function checkTaskText(value: unknown): Checked<string> {
  if (typeof value !== "string") {
    return { ok: false, error: "text must be a string" };
  }
  const clean = cleanText(value);
  if (!clean) {
    return { ok: false, error: "empty task" };
  }
  if (clean.length > MAX_TEXT_LENGTH) {
    return {
      ok: false,
      error: `task text is over ${MAX_TEXT_LENGTH} characters`,
    };
  }
  if (splitTitle(clean).title !== null) {
    return { ok: false, error: TITLE_IN_TEXT };
  }
  const padded = " " + clean;
  if (TRAILING_PROJECT.test(padded) || TRAILING_DATE.test(padded)) {
    return {
      ok: false,
      error: "leave out the @project and the date; the app adds them",
    };
  }
  return { ok: true, value: clean };
}
