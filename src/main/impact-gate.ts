import type { RawHookEvent } from "./event-mapper";
import { extractImpact } from "./impact-paths";
import type { Workspace } from "../shared/types";

export interface ImpactGateDeps {
  workspaceOf(sessionKey: string): Workspace | undefined;
  cwdOf(sessionKey: string): string | undefined;
  exists(absPath: string): boolean;
}

export interface ImpactRefusal {
  hookSpecificOutput: {
    hookEventName: "PreToolUse";
    permissionDecision: "deny";
    permissionDecisionReason: string;
  };
}

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write"]);
const CODE_EXTENSIONS =
  /\.(ts|tsx|js|jsx|mjs|cjs|py|dart|go|rs|java|kt|cs|rb|php|swift)$/;
const EXEMPT_DIRS = new Set(["tests", "test", "e2e", "docs"]);
const EXEMPT_NAME = /\.(test|spec)\.|\.md$/;

const posix = (p: string) => p.replace(/\\/g, "/");

// Repo-relative lowercase POSIX path, or null when the file lies outside cwd.
function relativeTo(cwd: string, file: string): string | null {
  const f = posix(file);
  const root = posix(cwd).replace(/\/+$/, "");
  if (!/^([a-z]:)?\//i.test(f)) return f.toLowerCase().replace(/^\.\//, "");
  if (f.toLowerCase().startsWith(`${root.toLowerCase()}/`))
    return f.slice(root.length + 1).toLowerCase();
  return null;
}

function isGatedPath(rel: string): boolean {
  if (!CODE_EXTENSIONS.test(rel)) return false;
  const parts = rel.split("/");
  if (parts.slice(0, -1).some((dir) => EXEMPT_DIRS.has(dir))) return false;
  return !EXEMPT_NAME.test(parts[parts.length - 1]);
}

export function createImpactGate(deps: ImpactGateDeps) {
  const named = new Map<string, Set<string>>();
  const warned = new Map<string, Set<string>>();
  const setFor = (map: Map<string, Set<string>>, key: string) => {
    let set = map.get(key);
    if (!set) map.set(key, (set = new Set()));
    return set;
  };

  return {
    observe(raw: RawHookEvent): void {
      if (
        !raw.jarvis_session ||
        raw.hook_event_name !== "PostToolUse" ||
        raw.tool_name !== "mcp__gitnexus__impact"
      )
        return;
      const set = setFor(named, raw.jarvis_session);
      for (const hit of extractImpact(raw.tool_response))
        if (hit.depth === 0) set.add(posix(hit.path).toLowerCase());
    },

    reply(raw: RawHookEvent): ImpactRefusal | null {
      const key = raw.jarvis_session;
      if (
        !key ||
        raw.hook_event_name !== "PreToolUse" ||
        !raw.tool_name ||
        !EDIT_TOOLS.has(raw.tool_name)
      )
        return null;
      const ws = deps.workspaceOf(key);
      if (!ws || ws.kind !== "code" || ws.sourceId !== "gitnexus") return null;
      const file = raw.tool_input?.file_path;
      const cwd = deps.cwdOf(key) ?? raw.cwd;
      if (typeof file !== "string" || !cwd) return null;
      if (raw.tool_name === "Write" && !deps.exists(file)) return null;
      const rel = relativeTo(cwd, file);
      if (rel === null || !isGatedPath(rel)) return null;
      if (named.get(key)?.has(rel) || warned.get(key)?.has(rel)) return null;
      setFor(warned, key).add(rel);
      const shown = posix(file).slice(posix(file).length - rel.length);
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: `Run GitNexus impact on the symbol you are changing in ${shown} first (pass repo). If this edit adds only new code, edit again.`,
        },
      };
    },

    forget(sessionKey: string): void {
      named.delete(sessionKey);
      warned.delete(sessionKey);
    },
  };
}
