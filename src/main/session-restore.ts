import { existsSync, promises as fs, writeFileSync } from "node:fs";
import path from "node:path";
import { isSessionId } from "./pty-manager";
import { MAIN_LABEL } from "../shared/session-key";
import {
  PIPELINE_STEPS,
  type AgentId,
  type Pipeline,
  type PipelineStep,
} from "../shared/types";
import { agentById } from "./agents";
import { isClaudeModel } from "./agents/claude";
import type { SessionInfo } from "./sessions";
import type { ReadyState } from "./agents/ready-gate";
import type { SavedReview } from "./review-store";
import { LAUNCH_SETTLE_DEADLINE_MS } from "./main-agent";

/** A reopen this soon after the last close continues every project session
 * that was live; any later and they start fresh, as a first launch does. */
export const RESUME_WINDOW_MS = 60 * 60 * 1000;

/** How stale `closedAt` can be after a crash or a kill, which skip
 * before-quit and leave only the last heartbeat on disk. */
export const HEARTBEAT_MS = 60 * 1000;

/** A file of its own for the same reason as jarvis-briefing.json: the
 * renderer writes the whole settings object back and would clobber it. */
export const sessionsPath = (userData: string): string =>
  path.join(userData, "jarvis-sessions.json");

/** The part of a tab's pipeline row that cannot be read again from disk. */
export type SavedPipeline = Pick<
  Pipeline,
  "step" | "from" | "ts" | "buildStartedAt" | "plan" | "planLocked"
>;

/** What one live session needs to come back: the agent's id to resume, the
 * label to relaunch it under, the folder its transcript is filed by, the agent
 * that ran it (absent means Claude), the Claude model it ran on (absent in
 * older records), and its pipeline row and review record when it has them. */
export interface SavedSession {
  sessionId: string;
  label: string;
  cwd: string;
  agent?: AgentId;
  model?: string;
  pipeline?: SavedPipeline;
  review?: SavedReview;
}

const isStep = (v: unknown): v is PipelineStep =>
  (PIPELINE_STEPS as readonly unknown[]).includes(v);

/** The saved fields of `raw`, or undefined unless every one has its type. */
function toSavedPipeline(raw: unknown): SavedPipeline | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { step, from, ts, buildStartedAt, plan, planLocked } =
    raw as Partial<Pipeline>;
  if (
    !isStep(step) ||
    !isStep(from) ||
    typeof ts !== "number" ||
    !Number.isFinite(ts) ||
    (buildStartedAt !== undefined && !Number.isFinite(buildStartedAt)) ||
    (plan !== undefined && typeof plan !== "string") ||
    (planLocked !== undefined && typeof planLocked !== "boolean")
  )
    return undefined;
  return {
    step,
    from,
    ts,
    ...(buildStartedAt !== undefined ? { buildStartedAt } : {}),
    ...(plan !== undefined ? { plan } : {}),
    ...(planLocked !== undefined ? { planLocked } : {}),
  };
}

/** `raw` as a review record, or undefined unless every field has its type. */
function toSavedReview(raw: unknown): SavedReview | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { reads, checks } = raw as Record<string, unknown>;
  if (
    !Array.isArray(reads) ||
    !reads.every((r): r is string => typeof r === "string") ||
    typeof checks !== "string"
  )
    return undefined;
  return { reads, checks };
}

/** The entry `info` saves under, or null when it is not restorable. A
 * read-only review peer is never restored, because a relaunch would lose its
 * read-only mode. */
export function savedSessionOf(
  info: SessionInfo | undefined,
  sessionId: string | undefined,
  row?: Pipeline,
  review?: SavedReview,
): SavedSession | null {
  if (!info || !sessionId || info.readOnly) return null;
  const pipeline =
    row?.sessionId === sessionId ? toSavedPipeline(row) : undefined;
  return {
    sessionId,
    label: info.label,
    cwd: info.cwd,
    ...(info.agent ? { agent: info.agent } : {}),
    ...(info.model ? { model: info.model } : {}),
    ...(pipeline ? { pipeline } : {}),
    ...(review ? { review } : {}),
  };
}

/** The file format written now. A file without it cannot tell a review peer
 * from a tab, so its Codex and Antigravity rows are dropped (a Claude row
 * relaunches without bypass). */
export const SESSIONS_VERSION = 2;

/** A saved entry in either shape. A bare string is the older one-session
 * format, keyed by workspace id, so it reads as that workspace's main
 * session in the root `rootOf` names. */
function readEntry(
  key: string,
  raw: unknown,
  rootOf: (workspaceId: string) => string | undefined,
): Partial<SavedSession> {
  if (typeof raw === "string")
    return { sessionId: raw, label: MAIN_LABEL, cwd: rootOf(key) };
  if (typeof raw !== "object" || raw === null) return {};
  const r = raw as Record<string, unknown>;
  return {
    sessionId: typeof r.sessionId === "string" ? r.sessionId : undefined,
    label: typeof r.label === "string" ? r.label : undefined,
    cwd: typeof r.cwd === "string" ? r.cwd : undefined,
    agent: agentById(r.agent).id === r.agent ? (r.agent as AgentId) : undefined,
    model: isClaudeModel(r.model) ? r.model : undefined,
    pipeline: toSavedPipeline(r.pipeline),
    review: toSavedReview(r.review),
  };
}

/** Whether `saved` was closed within RESUME_WINDOW_MS of `now`. */
export function closedRecently(saved: unknown, now: number): boolean {
  const closedAt = (saved as { closedAt?: unknown } | null | undefined)
    ?.closedAt;
  if (typeof closedAt !== "number") return false;
  const age = now - closedAt;
  // a clock set back reads as a negative age; nothing proves that is recent
  return age >= 0 && age <= RESUME_WINDOW_MS;
}

/** session key → session to resume, from what `saved` recorded, or nothing
 * when it is missing, malformed or older than the window. A session whose
 * folder is gone (a removed worktree) is dropped. */
export function sessionsToResume(
  saved: unknown,
  now: number,
  rootOf: (workspaceId: string) => string | undefined,
): Record<string, SavedSession> {
  const p = (typeof saved === "object" && saved !== null ? saved : {}) as {
    version?: unknown;
    sessions?: unknown;
  };
  if (!closedRecently(saved, now)) return {};
  const out: Record<string, SavedSession> = {};
  if (typeof p.sessions !== "object" || p.sessions === null) return out;
  for (const [key, raw] of Object.entries(p.sessions)) {
    const { sessionId, label, cwd, agent, model, pipeline, review } = readEntry(
      key,
      raw,
      rootOf,
    );
    // the id becomes a path segment and a command-line argument
    if (!sessionId || !isSessionId(sessionId)) continue;
    if (!label || !cwd || !existsSync(cwd)) continue;
    if (
      p.version !== SESSIONS_VERSION &&
      (agent === "codex" || agent === "antigravity")
    )
      continue;
    out[key] = {
      sessionId,
      label,
      cwd,
      ...(agent ? { agent } : {}),
      ...(model ? { model } : {}),
      ...(pipeline ? { pipeline } : {}),
      ...(review ? { review } : {}),
    };
  }
  return out;
}

export async function readSavedSessions(userData: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(sessionsPath(userData), "utf8"));
  } catch {
    return null; // missing or corrupt → nothing to resume
  }
}

/** Sync because before-quit is the last chance to write, and an async write
 * there races the process exit. */
export function writeSavedSessions(
  userData: string,
  sessions: Record<string, SavedSession>,
  now: number,
): void {
  try {
    writeFileSync(
      sessionsPath(userData),
      JSON.stringify(
        { version: SESSIONS_VERSION, closedAt: now, sessions },
        null,
        2,
      ) + "\n",
      "utf8",
    );
  } catch (err) {
    console.error("session save failed:", err);
  }
}

/** Whether Claude Code still has the transcript `--resume <id>` would read. */
export async function hasSessionTranscript(
  dir: string,
  sessionId: string,
): Promise<boolean> {
  try {
    await fs.access(path.join(dir, `${sessionId}.jsonl`));
    return true;
  } catch {
    return false;
  }
}

/** Whether a resumed session that just exited never got going: no hook was
 * heard, the exit was not clean, and it came inside the settle window. */
export function isFailedResume(
  state: ReadyState | undefined,
  exitCode: number,
  msSinceLaunch: number,
): boolean {
  return (
    state === "starting" &&
    exitCode !== 0 &&
    msSinceLaunch < LAUNCH_SETTLE_DEADLINE_MS
  );
}
