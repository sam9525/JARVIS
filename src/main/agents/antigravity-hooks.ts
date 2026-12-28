import { promises as fs } from "node:fs";
import path from "node:path";
import { isSessionId } from "../../shared/session-id";
import { isSafeModel } from "../peer-models-store";

/** The name of the folder in userData that holds JARVIS's agy hooks. */
export const HOOKS_DIR_NAME = "antigravity-hooks";

const PLAIN_EVENTS = ["SessionStart", "PreInvocation", "Stop"];
const TOOL_EVENTS = ["PreToolUse", "PostToolUse"];

/** The `.agents/hooks.json` text that registers forward.mjs for each
 * Antigravity hook event. The path uses `/` so it holds no JSON escapes. */
export function antigravityHooksJson(forwardPath: string): string {
  const hook = {
    type: "command",
    command: `node "${forwardPath.replace(/\\/g, "/")}"`,
    timeout: 5,
  };
  const jarvis: Record<string, unknown> = {};
  for (const event of PLAIN_EVENTS) jarvis[event] = [hook];
  for (const event of TOOL_EVENTS)
    jarvis[event] = [{ matcher: "*", hooks: [hook] }];
  return JSON.stringify({ jarvis }, null, 2) + "\n";
}

/** Writes `<hooksRoot>/.agents/hooks.json` unless it already holds the same
 * text. Returns false when the folder or the file cannot be written. */
export async function ensureAntigravityHooks(
  hooksRoot: string,
  forwardPath: string,
): Promise<boolean> {
  const agentsDir = path.join(hooksRoot, ".agents");
  const hooksPath = path.join(agentsDir, "hooks.json");
  const wanted = antigravityHooksJson(forwardPath);
  const current = await fs.readFile(hooksPath, "utf8").catch(() => null);
  if (current === wanted) return true;
  try {
    await fs.mkdir(agentsDir, { recursive: true });
    await fs.writeFile(hooksPath, wanted);
  } catch {
    return false;
  }
  return true;
}

/** The `agy` arguments: a read-only launch runs in plan mode and every other
 * launch skips permissions, `--add-dir` loads the hooks folder, and the
 * notifications setting makes `agy` send its OSC 9 texts. */
export function antigravityArgs(opts: {
  resume: boolean | string;
  hooksRoot: string;
  readOnly?: boolean;
  model?: string;
  workspaceRoot?: string;
  logFile?: string;
}): string[] {
  const { resume, hooksRoot, readOnly, model, workspaceRoot, logFile } = opts;
  return [
    ...(readOnly ? ["--mode", "plan"] : ["--dangerously-skip-permissions"]),
    // only a review peer carries a chosen model; every other launch arrives
    // with Claude's default name, which agy would not know
    ...(readOnly && model && isSafeModel(model) ? ["--model", model] : []),
    "--add-dir",
    hooksRoot,
    // plan mode asks before reading outside the workspace, and a review peer
    // sits in a worktree while its prompt names files in the main folder
    ...(readOnly && workspaceRoot ? ["--add-dir", workspaceRoot] : []),
    ...(logFile ? ["--log-file", logFile] : []),
    "--settings",
    JSON.stringify({ notifications: true }),
    ...(typeof resume === "string" && isSessionId(resume)
      ? [`--conversation=${resume}`]
      : []),
  ];
}
