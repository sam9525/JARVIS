import { usageLimitError } from "../../shared/usage-limit";

type Json = Record<string, unknown>;

const asRecord = (value: unknown): Json | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Json)
    : null;

const CODEX_RESET = /try again at ([^\r\n]+)/i;
const ANTIGRAVITY_QUOTA =
  /^(?=.*(?:RESOURCE_EXHAUSTED|ResourceExhausted)).*quota reached.*$/m;
const ANTIGRAVITY_RESET = /Resets in ((?:\d+[dhms])+)/;
// The marker sits right after agy's own log prefix, so a line that only quotes
// a quota error never matches.
const ANTIGRAVITY_LOG_ERROR =
  /^E\d{4} [\d:.]+\s+\d+ errorreport\.go:\d+\] agent executor error: /;

const UNIT_MS: Record<string, number> = {
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
};

function parseDurationMs(text: string): number | null {
  const match = ANTIGRAVITY_RESET.exec(text);
  if (!match) return null;
  let ms = 0;
  for (const [, amount, unit] of match[1].matchAll(/(\d+)([dhms])/g)) {
    ms += Number(amount) * UNIT_MS[unit];
  }
  return ms;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function formatReset(at: Date, now: Date): string {
  const options: Intl.DateTimeFormatOptions = sameDay(at, now)
    ? { hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
  // Some ICU builds insert a narrow no-break space before AM/PM.
  return at.toLocaleString("en-US", options).replace(/\u202f/g, " ");
}

/** One rollout line; `at` is the line's own timestamp in ms. */
export function codexLimit(line: string): { at: number; error: string } | null {
  // Rollouts hold thousands of lines; skip JSON parsing unless the code is present.
  if (!line.includes("usage_limit_exceeded")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  const rec = asRecord(parsed);
  if (rec?.type !== "event_msg") return null;
  const payload = asRecord(rec.payload);
  if (payload?.type !== "task_complete") return null;
  const err = asRecord(payload.error);
  if (err?.codex_error_info !== "usage_limit_exceeded") return null;

  const at =
    typeof rec.timestamp === "string" ? Date.parse(rec.timestamp) : NaN;
  const message = typeof err.message === "string" ? err.message : "";
  const reset = CODEX_RESET.exec(message)?.[1]?.trim().replace(/\.$/, "");
  return {
    at: Number.isFinite(at) ? at : 0,
    error: usageLimitError(reset),
  };
}

/** The error text of an Antigravity Stop. */
export function antigravityLimit(text: string, now: Date): string | null {
  const line = ANTIGRAVITY_QUOTA.exec(text)?.[0];
  if (line === undefined) return null;
  const durationMs = parseDurationMs(line);
  if (durationMs === null) return usageLimitError();
  return usageLimitError(
    formatReset(new Date(now.getTime() + durationMs), now),
  );
}

/** One line of agy's CLI log; needs the log's own error marker. */
export function antigravityLogLimit(line: string, now: Date): string | null {
  const match = ANTIGRAVITY_LOG_ERROR.exec(line);
  if (!match) return null;
  return antigravityLimit(line.slice(match[0].length), now);
}
