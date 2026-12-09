import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHookReply } from "../../src/main/hook-reply";
import type { RawHookEvent } from "../../src/main/event-mapper";
import type { Workspace } from "../../src/shared/types";

const ws: Workspace = {
  id: "d:/w",
  name: "w",
  rootPath: "D:/w",
  kind: "code",
  sourceId: "gitnexus",
};

const docGate: RawHookEvent = {
  hook_event_name: "PreToolUse",
  tool_name: "AskUserQuestion",
  jarvis_session: "d:/w#2",
  cwd: "D:/w",
  jarvis_sent_at: Date.now(),
  tool_input: {
    questions: [
      {
        header: "Spec",
        question: "Approve the spec?",
        multiSelect: false,
        options: [{ label: "Approve" }, { label: "Revise" }],
      },
    ],
  },
};

const edit = (file: string): RawHookEvent => ({
  hook_event_name: "PreToolUse",
  tool_name: "Edit",
  jarvis_session: "d:/w#2",
  tool_input: { file_path: file },
});

function setup(autoOn: boolean) {
  const noteAutoApproved = vi.fn();
  const appendApprovals = vi.fn();
  const hookReply = createHookReply({
    autoAnswerOn: () => autoOn,
    workspaces: () => [ws],
    sessionOf: () => ({ workspaceId: ws.id, cwd: "D:/w" }),
    topicOf: () => "the topic",
    exists: () => true,
    noteAutoApproved,
    appendApprovals,
    now: () => 42,
  });
  return { hookReply, noteAutoApproved, appendApprovals };
}

const reviewGate: RawHookEvent = {
  ...docGate,
  tool_input: {
    questions: [
      {
        header: "Review findings",
        question: "Which findings to fix?",
        multiSelect: true,
        options: [{ label: "Fix none (Recommended)" }, { label: "A gap" }],
      },
    ],
  },
};

describe("createHookReply", () => {
  it("notes an auto-answered review for the finish", () => {
    const { hookReply, noteAutoApproved } = setup(true);
    expect(hookReply.reply(reviewGate)).not.toBeNull();
    expect(noteAutoApproved).toHaveBeenCalledWith("d:/w#2", ["review"]);
  });

  it("answers a doc gate in auto mode and records it", () => {
    const { hookReply, noteAutoApproved, appendApprovals } = setup(true);
    expect(hookReply.reply(docGate)).not.toBeNull();
    expect(noteAutoApproved).toHaveBeenCalledWith("d:/w#2", ["spec"]);
    expect(appendApprovals).toHaveBeenCalledWith([
      {
        workspace: "w",
        session: "2",
        topic: "the topic",
        gate: "spec",
        at: 42,
      },
    ]);
  });

  it("refuses an edit nobody ran impact for when auto mode is off", () => {
    const { hookReply } = setup(false);
    expect(hookReply.reply(edit("D:/w/src/a.ts"))).not.toBeNull();
  });

  it("lets an edit through after an impact call named the file", () => {
    const { hookReply } = setup(false);
    hookReply.reply({
      hook_event_name: "PostToolUse",
      tool_name: "mcp__gitnexus__impact",
      jarvis_session: "d:/w#2",
      tool_response: { target: { filePath: "src/a.ts" }, byDepth: {} },
    });
    expect(hookReply.reply(edit("D:/w/src/a.ts"))).toBeNull();
  });
});

describe("antigravity sessions", () => {
  const realPlatform = process.platform;
  const setPlatform = (value: NodeJS.Platform) =>
    Object.defineProperty(process, "platform", { value, configurable: true });

  beforeEach(() => setPlatform("win32"));
  afterEach(() => setPlatform(realPlatform));

  const agyRead = {
    hookEventName: "PreToolUse",
    toolCall: { name: "run_command", args: { CommandLine: "Get-ChildItem" } },
    jarvis_session: "d:/w#2",
    jarvis_agent: "antigravity",
  } as unknown as RawHookEvent;

  function setupAgy(readOnly: boolean) {
    return createHookReply({
      autoAnswerOn: () => false,
      workspaces: () => [ws],
      sessionOf: () => ({
        workspaceId: ws.id,
        cwd: "D:/w",
        agent: "antigravity",
        readOnly,
      }),
      topicOf: () => "",
      exists: () => true,
      noteAutoApproved: vi.fn(),
      appendApprovals: vi.fn(),
      now: () => 42,
    });
  }

  it("routes a read-only antigravity session to antigravityReply", () => {
    expect(setupAgy(true).reply(agyRead)).toEqual({
      decision: "auto_approve",
    });
  });

  it("answers nothing for an antigravity session that is not read-only", () => {
    expect(setupAgy(false).reply(agyRead)).toBeNull();
  });

  it("answers nothing off Windows, where agy's shell is not PowerShell", () => {
    setPlatform("darwin");
    expect(setupAgy(true).reply(agyRead)).toBeNull();
  });
});
