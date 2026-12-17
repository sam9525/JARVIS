import { promises as fs } from "node:fs";
import path from "node:path";
import { mergeHooks, stripHooks } from "../hook/merge.mjs";
import { withStatusLine } from "./status-line";

// v1 installed hooks into .claude/settings.json — Claude Code's shared,
// version-controlled file. Code workspaces come from the gitnexus registry and
// commonly track it, so we write the auto-gitignored settings.local.json
// instead and clean our entry out of the shared file if v1 left one there.
async function removeLegacyHooks(sharedPath: string): Promise<void> {
  const raw = await fs.readFile(sharedPath, "utf8").catch(() => null);
  if (raw === null) return;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return; // someone else's broken file — not ours to fix
  }
  const stripped = stripHooks(parsed);
  if (!stripped) return; // nothing of ours: leave it byte-identical
  await fs
    .writeFile(sharedPath, JSON.stringify(stripped, null, 2) + "\n")
    .catch(() => undefined);
}

export const sessionTailPath = (hookDir: string): string =>
  `${hookDir}/session-tail.mjs`.replaceAll("\\", "/");

// A trailing " *" is Claude Code's prefix form: it matches the command with any arguments.
export const sessionTailRule = (forwardPath: string): string =>
  `Bash(node "${sessionTailPath(path.dirname(forwardPath))}" *)`;

function withAllow(
  settings: Record<string, unknown>,
  allow: string[],
): Record<string, unknown> {
  const permissions =
    typeof settings.permissions === "object" &&
    settings.permissions !== null &&
    !Array.isArray(settings.permissions)
      ? (settings.permissions as Record<string, unknown>)
      : null;
  const current = Array.isArray(permissions?.allow)
    ? (permissions.allow as unknown[])
    : null;
  const kept = (current ?? []).filter(
    (rule) => !(typeof rule === "string" && rule.includes("session-tail.mjs")),
  );
  const stale = current !== null && kept.length !== current.length;
  if (allow.length === 0 && !stale) return settings;
  const next = [...kept];
  for (const rule of allow) if (!next.includes(rule)) next.push(rule);
  return { ...settings, permissions: { ...permissions, allow: next } };
}

// Auto-install before first terminal launch. Returns false when the target
// settings.local.json is unparseable or the write fails (read-only .claude,
// EPERM, .claude existing as a file) — caller still launches the terminal (a
// broken settings file must never block Claude Code) and surfaces a notice.
export async function ensureHooks(
  workspaceRoot: string,
  forwardPath: string,
  allow: string[] = [],
): Promise<boolean> {
  const claudeDir = path.join(workspaceRoot, ".claude");
  const settingsPath = path.join(claudeDir, "settings.local.json");
  let settings: Record<string, unknown> = {};
  const raw = await fs.readFile(settingsPath, "utf8").catch(() => null);
  if (raw !== null) {
    try {
      settings = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return false;
    }
  }
  const hooked = mergeHooks(settings, `node "${forwardPath}"`);
  const statuslinePath = path.join(path.dirname(forwardPath), "statusline.mjs");
  const merged = withAllow(
    withStatusLine(hooked, `node "${statuslinePath}"`) ?? hooked,
    allow,
  );
  try {
    await fs.mkdir(claudeDir, { recursive: true });
    await fs.writeFile(settingsPath, JSON.stringify(merged, null, 2) + "\n");
  } catch {
    return false;
  }
  await removeLegacyHooks(path.join(claudeDir, "settings.json"));
  return true;
}
