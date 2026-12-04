import {
  cleanLabel,
  freeLabel,
  nextLabel,
  sessionKey,
} from "../shared/session-key";
import type { createSessionRegistry } from "./sessions";

export function claimSession(
  sessions: ReturnType<typeof createSessionRegistry>,
  workspaceId: string,
  opts: { label?: string; unique?: boolean },
  folders: string[],
): { key: string; label: string; launching: boolean } {
  const reserved = sessions.reserved(workspaceId);
  const registered = sessions.forWorkspace(workspaceId);
  const taken = [...registered, ...reserved].map((s) => s.label);
  const cleaned = cleanLabel(opts.label ?? "");
  const label =
    opts.unique && cleaned
      ? freeLabel(cleaned, taken, folders)
      : cleaned || nextLabel(taken, folders);
  const key = sessionKey(workspaceId, label);
  // a key already launching is the same no-op as relaunching a live one
  if (reserved.some((r) => r.key === key))
    return { key, label, launching: true };
  sessions.reserve({ key, workspaceId, label });
  return { key, label, launching: false };
}
