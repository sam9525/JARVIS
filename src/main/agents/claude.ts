import type { AgentAdapter } from ".";
import { isSessionId } from "../../shared/session-id";
import { ensureHooks, sessionTailRule } from "../hook-install";
import { ensureMcp } from "../mcp-install";

/** The aliases `--model` accepts. An unlisted string passes no flag at all,
 * so a renderer bug cannot place arbitrary text on the command line. */
export const CLAUDE_MODELS = ["fable", "opus", "sonnet", "haiku"] as const;

export const isClaudeModel = (model: unknown): model is string =>
  typeof model === "string" &&
  (CLAUDE_MODELS as readonly string[]).includes(model);

// Windows can't spawn `claude` (a .cmd shim) without a shell.
export function claudeCommand(
  dangerous = false,
  model?: string,
  resume: boolean | string = false,
  readOnly = false,
  peerConfig?: string,
): { file: string; args: string[] } {
  const flags = dangerous ? ["--dangerously-skip-permissions"] : [];
  // plan mode lets Claude read and search but asks before any edit.
  // ExitPlanMode, AskUserQuestion and a non-allowlisted Bash would each stop
  // the turn on a card with no Stop, and a Yes on the first lifts plan mode,
  // so they are taken away; Read, Grep and Glob remain.
  if (readOnly)
    flags.push(
      "--permission-mode",
      "plan",
      "--disallowedTools",
      "ExitPlanMode",
      "AskUserQuestion",
      "Bash",
    );
  if (model && (CLAUDE_MODELS as readonly string[]).includes(model))
    flags.push("--model", model);
  // true resumes the newest conversation in this cwd, a string resumes that
  // session id; the caller checks a transcript exists first. The id must be a
  // UUID because `cmd.exe /c` would run anything after a `&`.
  if (resume === true) flags.push("--continue");
  else if (typeof resume === "string" && isSessionId(resume))
    flags.push("--resume", resume);
  // last, because --mcp-config takes every argument that follows it
  if (peerConfig && !readOnly)
    flags.push(
      "--allowedTools",
      "mcp__peer__jarvis_todo_add",
      "mcp__peer__jarvis_todo_chart",
      "--mcp-config",
      peerConfig,
    );
  return process.platform === "win32"
    ? { file: "cmd.exe", args: ["/c", "claude", ...flags] }
    : { file: "claude", args: flags };
}

export const claudeAdapter: AgentAdapter = {
  id: "claude",
  features: {
    askPanel: true,
    permissionCard: true,
    statusLine: true,
    slashList: true,
    trustCheck: true,
    resume: true,
  },
  command: async ({ dangerous, model, resume, readOnly, peerConfigPath }) =>
    claudeCommand(dangerous, model, resume, readOnly, peerConfigPath),
  prepare: async ({ cwd, ws, forwardPath, mcpPath }) => {
    const hooksOk = await ensureHooks(
      cwd,
      forwardPath,
      ws.kind === "vault" && !ws.isScratch
        ? [sessionTailRule(forwardPath)]
        : [],
    );
    const mcpOk = await ensureMcp(ws, mcpPath);
    return hooksOk && mcpOk;
  },
  normalize: (raw) => [raw],
};
