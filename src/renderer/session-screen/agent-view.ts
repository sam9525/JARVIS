import type { StatusKind, WorkspaceStatus } from "../../shared/types";
import { hasSessionView } from "../../shared/session-view";
import { setDefaultViewMode, setViewMode } from "./view-mode";

const OPEN_PROMPT: StatusKind[] = ["blocked", "asking"];
const HOOK_KINDS: StatusKind[] = ["working", ...OPEN_PROMPT];

let lastKind = new Map<string, StatusKind>();
const heard = new Set<string>();

/** For each non-Claude tab with a session screen: the terminal is the default
 * view until the session's first hook, because startup prompts (folder trust,
 * first run) draw only there and no hook reports them. A permission prompt or
 * question opening also switches the tab to raw, since its screen has no card
 * to answer with; switching back is the user's choice until the next one. */
export function noteAgentStatuses(list: WorkspaceStatus[]): void {
  const next = new Map<string, StatusKind>();
  for (const s of list.flatMap((w) => w.sessions)) {
    if (!s.agent || s.agent === "claude" || !hasSessionView(s.agent)) continue;
    const prev = lastKind.get(s.key);
    next.set(s.key, s.kind);
    if (HOOK_KINDS.includes(s.kind)) heard.add(s.key);
    setDefaultViewMode(s.key, heard.has(s.key) ? "screen" : "raw");
    if (OPEN_PROMPT.includes(s.kind) && prev !== s.kind)
      setViewMode(s.key, "raw");
  }
  // a closed tab's key can come back as a new session, which starts unheard
  for (const key of heard) if (!next.has(key)) heard.delete(key);
  lastKind = next;
}
