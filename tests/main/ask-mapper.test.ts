import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { mapAskEvent } from "../../src/main/ask-mapper";
import { buildWorkspaces } from "../../src/main/workspaces";
import type { Workspace } from "../../src/shared/types";

const workspaces: Workspace[] = buildWorkspaces("D:\\vault", [
  { name: "proj", path: "D:\\proj" },
]);
const base = { session_id: "s1", cwd: "D:\\vault" };

const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      path.join(__dirname, "..", "fixtures", "hook", `${name}.json`),
      "utf8",
    ),
  ) as Parameters<typeof mapAskEvent>[0];

describe("mapAskEvent", () => {
  it("reads the questions off a PreToolUse payload", () => {
    const out = mapAskEvent(fixture("pretooluse-ask"), workspaces);
    expect(out).not.toBeNull();
    expect(out).not.toBeUndefined();
    expect(out!.questions).toHaveLength(1);
    expect(out!.questions[0].header).toBe("Close signal");
    expect(out!.questions[0].multiSelect).toBe(false);
    expect(out!.questions[0].options).toHaveLength(2);
    expect(out!.questions[0].options[0].label).toBe("Widen PostToolUse");
    expect(out!.sessionId).toBe("s1");
  });

  it("clears only its own workspace on the matching PostToolUse", () => {
    const out = mapAskEvent(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_response: { choice: "Widen PostToolUse" },
      },
      workspaces,
    );
    expect(out).not.toBeUndefined();
    expect(out!.questions).toHaveLength(0);
    expect(out!.answers).toEqual([]);
    expect(out!.workspaceId).toBe(workspaces[0].id);
    expect(out!.sessionId).toBe("s1");
  });

  it("returns undefined for every unrelated event", () => {
    expect(
      mapAskEvent(
        { ...base, hook_event_name: "PreToolUse", tool_name: "Read" },
        workspaces,
      ),
    ).toBeUndefined();
    expect(
      mapAskEvent({ ...base, hook_event_name: "Stop" }, workspaces),
    ).toBeUndefined();
  });

  it("returns undefined when there are no questions — an empty panel is worse than none", () => {
    expect(
      mapAskEvent(
        {
          ...base,
          hook_event_name: "PreToolUse",
          tool_name: "AskUserQuestion",
          tool_input: { questions: [] },
        },
        workspaces,
      ),
    ).toBeUndefined();
    expect(
      mapAskEvent(
        {
          ...base,
          hook_event_name: "PreToolUse",
          tool_name: "AskUserQuestion",
          tool_input: {},
        },
        workspaces,
      ),
    ).toBeUndefined();
  });

  it("drops a malformed option instead of throwing", () => {
    const out = mapAskEvent(
      {
        ...base,
        hook_event_name: "PreToolUse",
        tool_name: "AskUserQuestion",
        tool_input: {
          questions: [
            {
              question: "Which?",
              header: "H",
              options: [{ label: "ok", description: "d" }, "junk", null, 7],
            },
          ],
        },
      },
      workspaces,
    );
    expect(out!.questions[0].options).toEqual([
      { label: "ok", description: "d" },
    ]);
  });

  it("ignores a workspace it does not track", () => {
    expect(
      mapAskEvent(
        { ...fixture("pretooluse-ask"), cwd: "D:\\elsewhere" },
        workspaces,
      ),
    ).toBeUndefined();
  });

  const findings = (answer: unknown) => {
    const question = "Which findings should I fix?";
    return mapAskEvent(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_response: {
          questions: [
            {
              question,
              header: "Review findings",
              multiSelect: true,
              options: [
                { label: "A", description: "" },
                { label: "B", description: "" },
              ],
            },
          ],
          answers: { [question]: answer },
        },
      },
      workspaces,
    )!;
  };

  it("lists the header of a multi-select join that toAnswers drops", () => {
    const out = findings("A, B");
    expect(out.answers).toEqual([]);
    expect(out.answeredHeaders).toEqual(["Review findings"]);
  });

  it("lists the header of a typed answer", () => {
    expect(findings("fix A only").answeredHeaders).toEqual(["Review findings"]);
  });

  it("lists the header of a list answer", () => {
    expect(findings(["A", "B"]).answeredHeaders).toEqual(["Review findings"]);
  });

  it.each([[""], ["   "], [undefined], [null], [42], [[]]])(
    "lists no header for answer %j",
    (answer) => {
      expect(Object.keys(findings(answer))).not.toContain("answeredHeaders");
    },
  );

  it("reads the answers echoed in tool_input", () => {
    const question = "Which findings should I fix?";
    const out = mapAskEvent(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_input: {
          questions: [
            {
              question,
              header: "Review findings",
              multiSelect: true,
              options: [{ label: "A", description: "" }],
            },
          ],
          answers: { [question]: "A, B" },
        },
      },
      workspaces,
    )!;
    expect(out.answeredHeaders).toEqual(["Review findings"]);
  });

  it("lists only the answered question of a two-question round", () => {
    const out = mapAskEvent(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_response: {
          questions: [
            {
              question: "Approve?",
              header: "Spec",
              multiSelect: false,
              options: [{ label: "Approve", description: "" }],
            },
            {
              question: "Fix?",
              header: "Review findings",
              multiSelect: true,
              options: [{ label: "A", description: "" }],
            },
          ],
          answers: { "Fix?": "A, B" },
        },
      },
      workspaces,
    )!;
    expect(out.answeredHeaders).toEqual(["Review findings"]);
  });
});

describe("mapAskEvent answers on the clear", () => {
  const clear = () =>
    fixture("posttooluse-ask") as never as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  it("reports the answered header and label on the clear", () => {
    const out = mapAskEvent(clear() as never, workspaces);
    expect(out!.questions).toEqual([]);
    expect(out!.answers).toEqual([{ header: "Spec", label: "Approve" }]);
    expect(Object.keys(out ?? {})).not.toContain("trustRoot");
  });

  it("sets trustRoot on a PostToolUse Trust answer", () => {
    const question = "Trust D:\\r for Antigravity?";
    const out = mapAskEvent(
      {
        ...base,
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        tool_response: {
          questions: [
            {
              question,
              header: "Trust",
              multiSelect: false,
              options: [
                { label: "Trust", description: "" },
                { label: "Don't trust", description: "" },
              ],
            },
          ],
          answers: { [question]: "Trust" },
        },
      },
      workspaces,
    );
    expect(out?.trustRoot).toBe("D:\\r");
  });

  it("drops an answer that is not an offered option", () => {
    const raw = clear();
    raw.tool_response.answers = {
      "Approve the spec?": "approve, but rename section 2",
    };
    expect(mapAskEvent(raw as never, workspaces)!.answers).toEqual([]);
  });

  it("drops an answer whose question is not listed", () => {
    const raw = clear();
    raw.tool_response.answers = { "Other?": "Approve" };
    expect(mapAskEvent(raw as never, workspaces)!.answers).toEqual([]);
  });

  it("falls back to tool_input when tool_response is missing", () => {
    const raw = clear();
    delete raw.tool_response;
    expect(mapAskEvent(raw as never, workspaces)!.answers).toEqual([
      { header: "Spec", label: "Approve" },
    ]);
  });

  it.each([undefined, null, "text", 42, { questions: "x", answers: [] }])(
    "gives no answers for a tool_response of %s",
    (tool_response) => {
      const raw = clear();
      raw.tool_response = tool_response;
      delete raw.tool_input.answers;
      expect(mapAskEvent(raw as never, workspaces)!.answers).toEqual([]);
    },
  );
});

describe("mapAskEvent session key", () => {
  it("carries the payload's session key", () => {
    const ws = workspaces[1];
    const out = mapAskEvent(
      {
        session_id: "s1",
        cwd: "D:\\proj",
        hook_event_name: "PostToolUse",
        tool_name: "AskUserQuestion",
        jarvis_session: `${ws.id}#2`,
      },
      workspaces,
    );
    expect(out?.sessionKey).toBe(`${ws.id}#2`);
  });
});

describe("mapAskEvent fromApp", () => {
  const ws = workspaces[1];
  const pre = (jarvis_session?: string) => ({
    session_id: "s1",
    cwd: "D:\\proj",
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [{ question: "Which?", header: "H", options: [] }],
    },
    ...(jarvis_session ? { jarvis_session } : {}),
  });

  it("is set when jarvis_session is the session key", () => {
    const out = mapAskEvent(pre(`${ws.id}#2`), workspaces);
    expect(out?.fromApp).toBe(true);
  });

  it("is unset for a session the app did not start", () => {
    expect(mapAskEvent(pre(), workspaces)?.fromApp).toBeUndefined();
    expect(mapAskEvent(pre("other"), workspaces)?.fromApp).toBeUndefined();
  });
});
