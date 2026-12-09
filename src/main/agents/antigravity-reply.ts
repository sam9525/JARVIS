import { readOnlyCommandDecision } from "./read-only-command";

export interface AntigravityHookOutput {
  decision: "allow" | "auto_approve" | "deny";
  reason?: string;
  overwrite?: { CommandLine: string };
}

// "allow" does not skip the prompt in plan mode; "auto_approve" does.
const APPROVE_DECISION = "auto_approve";
const READ_TOOLS = ["read_file"];

export function antigravityReply(
  raw: Record<string, unknown>,
  readOnly: boolean,
): AntigravityHookOutput | null {
  if (!readOnly || raw.hookEventName !== "PreToolUse") return null;
  const toolCall = raw.toolCall;
  if (typeof toolCall !== "object" || toolCall === null) return null;
  const { name, args } = toolCall as { name?: unknown; args?: unknown };

  if (typeof name === "string" && READ_TOOLS.includes(name)) {
    return { decision: APPROVE_DECISION };
  }
  if (name !== "run_command") return null;

  const commandLine =
    typeof args === "object" && args !== null
      ? (args as { CommandLine?: unknown }).CommandLine
      : undefined;
  const verdict = readOnlyCommandDecision(commandLine);
  if (verdict.verdict !== "read")
    return { decision: "deny", reason: verdict.reason };
  if (verdict.commandLine === commandLine)
    return { decision: APPROVE_DECISION };
  return {
    decision: APPROVE_DECISION,
    overwrite: { CommandLine: verdict.commandLine },
  };
}

export const isDenial = (reply: unknown): boolean =>
  typeof reply === "object" &&
  reply !== null &&
  (reply as { decision?: unknown }).decision === "deny";
