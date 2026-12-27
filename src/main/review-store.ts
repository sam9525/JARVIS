import { toNode, type RawHookEvent } from "./event-mapper";
import { gateQuestion, type PipelineSignal } from "./pipeline-mapper";
import { MANUAL_CHECK_GATE } from "./pipeline-gates";
import { STAGE_BY_SKILL } from "./status-mapper";
import { parseShellCommand } from "./agents/shell-reads";
import type { Workspace } from "../shared/types";

export interface SavedReview {
  reads: string[];
  checks: string;
}

export interface ReviewRecord {
  sessionId: string;
  reads: ReadonlySet<string>;
  checks: string;
}

export interface ReviewStoreDeps {
  /** the build tab a session's reads belong to, or null */
  ownerOf(key: string): string | null;
  workspaceOf(id: string): Workspace | undefined;
  platform?: NodeJS.Platform; // default process.platform
}

interface MutableReviewRecord {
  sessionId: string;
  reads: Set<string>;
  checks: string;
}

const GIT_BASH_DRIVE = /^\/([a-z])\//i;

function isNewTaskSkill(raw: RawHookEvent): boolean {
  if (raw.hook_event_name !== "PreToolUse" || raw.tool_name !== "Skill")
    return false;
  const skill = raw.tool_input?.skill;
  if (typeof skill !== "string") return false;
  const name = skill.split(":").pop() ?? "";
  return Object.hasOwn(STAGE_BY_SKILL, name) && STAGE_BY_SKILL[name] === "Spec";
}

function readPaths(raw: RawHookEvent): string[] {
  const input = raw.tool_input ?? {};
  if (raw.tool_name === "Read") {
    return typeof input.file_path === "string" ? [input.file_path] : [];
  }
  if (raw.tool_name === "Bash" || raw.tool_name === "PowerShell") {
    return parseShellCommand(input.command).reads;
  }
  return [];
}

export function createReviewStore(deps: ReviewStoreDeps): {
  apply(s: PipelineSignal): void;
  get(key: string): ReviewRecord | undefined;
  /** what to save for `sessionId`; undefined when the record is another session's */
  saved(key: string, sessionId: string): SavedReview | undefined;
  /** a record the tab already has with reads wins */
  restore(key: string, sessionId: string, saved: SavedReview): void;
  forget(key: string): void;
} {
  const records = new Map<string, MutableReviewRecord>();
  const platform = deps.platform ?? process.platform;

  // Git Bash emits `/d/x` paths that Node's Windows `path` treats as root-relative.
  const normalizePath = (p: string): string =>
    platform === "win32"
      ? p.replace(
          GIT_BASH_DRIVE,
          (_, drive: string) => `${drive.toUpperCase()}:/`,
        )
      : p;

  const ensureRecord = (
    owner: string,
    sessionId: string,
  ): MutableReviewRecord => {
    let rec = records.get(owner);
    if (!rec) {
      rec = { sessionId, reads: new Set(), checks: "" };
      records.set(owner, rec);
    }
    return rec;
  };

  return {
    apply(s) {
      if (!s.tagged) return;
      const owner = deps.ownerOf(s.key);
      if (!owner) return;
      const ws = deps.workspaceOf(s.workspaceId);
      if (!ws || ws.kind !== "code") return;

      const { raw } = s;
      const isPeer = owner !== s.key;
      const isHelper = Boolean(raw.agent_id);
      const sessionId = raw.session_id ?? "";

      if (raw.hook_event_name === "SessionStart") {
        if (isPeer || isHelper) return;
        const prev = records.get(owner);
        if (!prev) return;
        if (
          raw.source !== "compact" &&
          prev.sessionId &&
          sessionId !== prev.sessionId
        ) {
          records.delete(owner);
        } else if (!prev.sessionId && sessionId) {
          prev.sessionId = sessionId;
        }
        return;
      }

      if (!isPeer && !isHelper && isNewTaskSkill(raw)) {
        records.delete(owner);
        return;
      }

      const existing = records.get(owner);
      if (!isPeer && existing && !existing.sessionId && sessionId) {
        existing.sessionId = sessionId;
      }

      if (raw.hook_event_name !== "PreToolUse") return;

      if (!isPeer && !isHelper && raw.tool_name === "AskUserQuestion") {
        const q = gateQuestion(raw);
        if (q?.header === MANUAL_CHECK_GATE) {
          const rec = ensureRecord(owner, sessionId);
          rec.checks = q.question;
        }
        return;
      }

      const paths = readPaths(raw);
      if (paths.length === 0 || !raw.cwd) return;
      const cwd = normalizePath(raw.cwd);
      for (const rawPath of paths) {
        const node = toNode(ws, cwd, normalizePath(rawPath));
        if (!node) continue;
        const rec = ensureRecord(owner, isPeer ? "" : sessionId);
        rec.reads.add(node);
      }
    },
    get(key) {
      return records.get(key);
    },
    saved(key, sessionId) {
      const rec = records.get(key);
      if (!rec || !sessionId || rec.sessionId !== sessionId) return undefined;
      if (rec.reads.size === 0 && !rec.checks) return undefined;
      return { reads: [...rec.reads], checks: rec.checks };
    },
    restore(key, sessionId, saved) {
      if (records.get(key)?.reads.size) return;
      if (saved.reads.length === 0 && !saved.checks) return;
      records.set(key, {
        sessionId,
        reads: new Set(saved.reads),
        checks: saved.checks,
      });
    },
    forget(key) {
      records.delete(key);
    },
  };
}
