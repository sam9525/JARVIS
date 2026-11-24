import { describe, expect, it } from "vitest";
import { createImpactGate } from "../../src/main/impact-gate";
import type { RawHookEvent } from "../../src/main/event-mapper";
import type { Workspace } from "../../src/shared/types";

const codeWs: Workspace = {
  id: "d:/w",
  name: "w",
  rootPath: "D:\\w",
  kind: "code",
  sourceId: "gitnexus",
};

function setup(ws: Workspace = codeWs, cwd = "D:\\w", exists = true) {
  return createImpactGate({
    workspaceOf: () => ws,
    cwdOf: () => cwd,
    exists: () => exists,
  });
}

const edit = (file: string, tool = "Edit", session = "s1"): RawHookEvent => ({
  hook_event_name: "PreToolUse",
  tool_name: tool,
  jarvis_session: session,
  tool_input: { file_path: file },
});

const impactResult = (filePath: string, session = "s1"): RawHookEvent => ({
  hook_event_name: "PostToolUse",
  tool_name: "mcp__gitnexus__impact",
  jarvis_session: session,
  tool_response: { target: { filePath }, byDepth: {} },
});

describe("impact gate", () => {
  it("refuses the first edit and names the file", () => {
    const gate = setup();
    const out = gate.reply(edit("D:\\w\\src\\a.ts"));
    expect(out?.hookSpecificOutput.permissionDecision).toBe("deny");
    expect(out?.hookSpecificOutput.permissionDecisionReason).toBe(
      "Run GitNexus impact on the symbol you are changing in src/a.ts first (pass repo). If this edit adds only new code, edit again.",
    );
  });

  it("lets the same edit through the second time", () => {
    const gate = setup();
    gate.reply(edit("D:\\w\\src\\a.ts"));
    expect(gate.reply(edit("D:\\w\\src\\a.ts"))).toBeNull();
  });

  it("passes a file an impact call named and refuses another", () => {
    const gate = setup();
    gate.observe(impactResult("src/a.ts"));
    expect(gate.reply(edit("D:\\w\\src\\a.ts"))).toBeNull();
    expect(gate.reply(edit("D:\\w\\src\\b.ts"))).not.toBeNull();
  });

  it("matches inside a worktree, ignoring case", () => {
    const gate = setup(codeWs, "D:\\w\\.worktrees\\t");
    gate.observe(impactResult("src/a.ts"));
    expect(gate.reply(edit("D:\\w\\.worktrees\\t\\src\\A.ts"))).toBeNull();
  });

  it("ignores impact calls whose target is not depth 0 of the file", () => {
    const gate = setup();
    gate.observe({
      ...impactResult("src/x.ts"),
      tool_response: {
        target: { filePath: "src/x.ts" },
        byDepth: { "1": [{ filePath: "src/a.ts" }] },
      },
    });
    expect(gate.reply(edit("D:\\w\\src\\a.ts"))).not.toBeNull();
  });

  it("does not gate a Write to a file that does not exist", () => {
    const gate = setup(codeWs, "D:\\w", false);
    expect(gate.reply(edit("D:\\w\\src\\new.ts", "Write"))).toBeNull();
  });

  it("gates a Write to an existing file and MultiEdit", () => {
    const gate = setup();
    expect(gate.reply(edit("D:\\w\\src\\a.ts", "Write"))).not.toBeNull();
    expect(gate.reply(edit("D:\\w\\src\\b.ts", "MultiEdit"))).not.toBeNull();
  });

  it.each(["tests\\x.ts", "src\\a.test.ts", "docs\\a.md", "src\\a.css"])(
    "exempts %s",
    (rel) => {
      expect(setup().reply(edit(`D:\\w\\${rel}`))).toBeNull();
    },
  );

  it("applies only to gitnexus code workspaces", () => {
    expect(
      setup({ ...codeWs, kind: "vault" }).reply(edit("D:\\w\\src\\a.ts")),
    ).toBeNull();
    expect(
      setup({ ...codeWs, sourceId: "graphify" }).reply(
        edit("D:\\w\\src\\a.ts"),
      ),
    ).toBeNull();
  });

  it("ignores events without a session", () => {
    const raw = edit("D:\\w\\src\\a.ts");
    delete raw.jarvis_session;
    expect(setup().reply(raw)).toBeNull();
  });

  it("warns again after forget", () => {
    const gate = setup();
    gate.reply(edit("D:\\w\\src\\a.ts"));
    gate.forget("s1");
    expect(gate.reply(edit("D:\\w\\src\\a.ts"))).not.toBeNull();
  });
});
