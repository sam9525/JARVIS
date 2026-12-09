import { describe, expect, it } from "vitest";
import {
  antigravityReply,
  isDenial,
} from "../../../src/main/agents/antigravity-reply";

const preToolUse = (name: string, args: unknown) => ({
  hookEventName: "PreToolUse",
  toolCall: { name, args },
});

const run = (CommandLine: string) => preToolUse("run_command", { CommandLine });

describe("antigravityReply", () => {
  it("approves a logged Select-String for a read-only session", () => {
    const body = run('Select-String -Path "D:\\x\\App.tsx" -Pattern "fleet"');
    expect(antigravityReply(body, true)).toEqual({ decision: "auto_approve" });
  });

  it("answers nothing for a session that is not read-only", () => {
    expect(antigravityReply(run("Get-ChildItem"), false)).toBeNull();
  });

  it("answers nothing for other events", () => {
    for (const hookEventName of ["PostToolUse", "Stop"]) {
      const body = { ...run("Get-ChildItem"), hookEventName };
      expect(antigravityReply(body, true)).toBeNull();
    }
  });

  it("denies a write command with the parser's reason", () => {
    const reply = antigravityReply(run("Remove-Item x"), true);
    expect(reply?.decision).toBe("deny");
    expect(reply?.reason).toContain("Remove-Item x");
  });

  it("approves read tools", () => {
    expect(antigravityReply(preToolUse("read_file", {}), true)).toEqual({
      decision: "auto_approve",
    });
  });

  it("leaves every other tool to plan mode", () => {
    for (const name of [
      "write_file",
      "edit_file",
      "call_mcp_tool",
      "invoke_subagent",
    ]) {
      expect(antigravityReply(preToolUse(name, {}), true)).toBeNull();
    }
  });

  it("rewrites git through overwrite", () => {
    const reply = antigravityReply(run("git diff"), true);
    expect(reply?.decision).toBe("auto_approve");
    expect(reply?.overwrite?.CommandLine).toBe(
      "git --no-pager diff --no-ext-diff --no-textconv",
    );
  });

  it("tolerates a malformed body", () => {
    const bodies = [
      { hookEventName: "PreToolUse" },
      { hookEventName: "PreToolUse", toolCall: "x" },
      preToolUse("run_command", null),
    ];
    for (const body of bodies) {
      const reply = antigravityReply(body, true);
      expect(reply === null || reply.decision === "deny").toBe(true);
    }
  });
});

describe("isDenial", () => {
  it("is true only for a deny decision", () => {
    expect(isDenial({ decision: "deny" })).toBe(true);
    expect(isDenial(null)).toBe(false);
    expect(isDenial({ decision: "allow" })).toBe(false);
    expect(
      isDenial({ hookSpecificOutput: { permissionDecision: "deny" } }),
    ).toBe(false);
  });
});
