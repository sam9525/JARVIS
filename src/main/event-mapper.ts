import path from "node:path";
import type { ToolEvent, Workspace } from "../shared/types";
import { resolveWorkspace } from "./workspaces";
import { extractPaths } from "./response-paths";
import { extractImpact } from "./impact-paths";
import { parseSessionKey } from "../shared/session-key";

export interface RawHookEvent {
  session_id?: string;
  agent_id?: string; // set on a helper's (subagent's) tool events
  cwd?: string;
  jarvis_session?: string; // set by forward.mjs from the PTY's JARVIS_SESSION
  jarvis_agent?: string; // set by forward.mjs from the PTY's JARVIS_AGENT
  jarvis_sent_at?: number; // epoch ms, set by forward.mjs beside jarvis_session
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_response?: unknown; // PostToolUse only; read for Grep/Glob matches, gitnexus impact hits and AskUserQuestion answers
  notification_type?: string; // Notification only; read by status-mapper.ts
  error?: unknown; // StopFailure only: the API error type
  last_assistant_message?: string; // Stop only; the final assistant text of the turn
  background_tasks?: unknown; // Stop only; tasks still running when the turn ends. Read by status-mapper.ts
  source?: string; // SessionStart only: startup | resume | clear | compact
  prompt?: string; // UserPromptSubmit only; read by status-mapper.ts
  transcript_path?: string; // Stop only; read by status-mapper.ts for the topic
}

// A broad search can match hundreds of files; past this the graph is a white
// screen, not a signal. First-N in response order (≈ relevance order for Grep).
export const MATCH_CAP = 40;

// A key naming another workspace is not trusted: the cwd decided the workspace.
export function resolveSessionKey(raw: RawHookEvent, ws: Workspace): string {
  const claimed = raw.jarvis_session;
  return typeof claimed === "string" &&
    parseSessionKey(claimed, [ws.id]).workspaceId === ws.id
    ? claimed
    : ws.id;
}

// Emits exactly the combos the graph reacts to; everything else → null.
// Events route to the workspace whose root is the longest prefix of cwd.
export function mapHookEvent(
  raw: RawHookEvent,
  workspaces: Workspace[],
): ToolEvent | null {
  if (!raw.session_id || !raw.cwd) return null;
  const ws = resolveWorkspace(workspaces, raw.cwd);
  if (!ws) return null; // Claude running somewhere we don't track
  const common = {
    sessionId: raw.session_id,
    workspaceId: ws.id,
    sessionKey: resolveSessionKey(raw, ws),
    ts: Date.now(),
  };

  if (raw.hook_event_name === "UserPromptSubmit") {
    // new question — the renderer resets that workspace's highlights/trail
    return { ...common, phase: "pre", tool: "Prompt", nodeIds: [] };
  }
  const phase =
    raw.hook_event_name === "PreToolUse"
      ? ("pre" as const)
      : raw.hook_event_name === "PostToolUse"
        ? ("post" as const)
        : null;
  if (!phase) return null;
  const input = raw.tool_input ?? {};

  if (
    phase === "pre" &&
    (raw.tool_name === "Grep" || raw.tool_name === "Glob")
  ) {
    return {
      ...common,
      phase,
      tool: raw.tool_name,
      nodeIds: [],
      pattern: String(input.pattern ?? ""),
    };
  }
  if (
    phase === "post" &&
    (raw.tool_name === "Grep" || raw.tool_name === "Glob")
  ) {
    const nodeIds: string[] = [];
    const seen = new Set<string>();
    for (const p of extractPaths(raw.tool_response)) {
      const nodeId = toNode(ws, raw.cwd, p);
      if (!nodeId || seen.has(nodeId)) continue;
      seen.add(nodeId);
      nodeIds.push(nodeId);
      if (nodeIds.length === MATCH_CAP) break;
    }
    return nodeIds.length
      ? {
          ...common,
          phase,
          tool: raw.tool_name,
          nodeIds,
          pattern: String(input.pattern ?? ""),
        }
      : null;
  }
  if (phase === "pre" && raw.tool_name === "Read") {
    const nodeId = toNode(ws, raw.cwd, input.file_path);
    return nodeId
      ? { ...common, phase, tool: "Read", nodeIds: [nodeId] }
      : null;
  }
  if (
    phase === "post" &&
    (raw.tool_name === "Edit" || raw.tool_name === "Write")
  ) {
    const nodeId = toNode(ws, raw.cwd, input.file_path);
    return nodeId
      ? { ...common, phase, tool: raw.tool_name, nodeIds: [nodeId] }
      : null;
  }
  if (phase === "post" && raw.tool_name === "mcp__gitnexus__impact") {
    const nodeIds: string[] = [];
    const depths: number[] = [];
    const seen = new Set<string>();
    // already ascending by depth, so the workspace filter cannot reorder it
    for (const hit of extractImpact(raw.tool_response)) {
      const nodeId = toNode(ws, raw.cwd, hit.path);
      if (!nodeId || seen.has(nodeId)) continue;
      seen.add(nodeId);
      nodeIds.push(nodeId);
      depths.push(hit.depth);
    }
    return nodeIds.length
      ? { ...common, phase, tool: "Impact", nodeIds, depths }
      : null;
  }
  return null;
}

// vault: node id = root-relative POSIX path without .md (non-.md → drop).
// code: node id = root-relative POSIX path, extension kept.
export function toNode(
  ws: Workspace,
  cwd: string,
  filePath: unknown,
): string | null {
  if (typeof filePath !== "string") return null;
  const absPath = path.isAbsolute(filePath)
    ? filePath
    : path.resolve(cwd, filePath);
  const rel = path.relative(ws.rootPath, absPath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null; // outside workspace
  // a session worktree is a copy of the main folder; its files are the main folder's nodes
  const posix = rel
    .split(path.sep)
    .join("/")
    .replace(/^\.worktrees\/[^/]+(?:\/|$)/, "");
  if (!posix) return null;
  if (ws.kind === "vault") {
    return /\.md$/i.test(posix) ? posix.replace(/\.md$/i, "") : null;
  }
  return posix;
}
