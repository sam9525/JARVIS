import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseAntigravityLine } from "../../../src/main/agents/antigravity-feed";

const lines = readFileSync(
  join(__dirname, "../../fixtures/antigravity/brain-sample.jsonl"),
  "utf8",
)
  .split("\n")
  .filter((l) => l !== "");

const atStep = (step: number): string => {
  const found = lines.find((l) => JSON.parse(l).step_index === step);
  if (!found) throw new Error(`no step ${step}`);
  return found;
};

describe("parseAntigravityLine", () => {
  it("maps USER_INPUT to a prompt holding only the request", () => {
    expect(parseAntigravityLine(atStep(0))).toEqual([
      {
        kind: "prompt",
        id: "0:prompt",
        text: "In greet.js change Hello to Hi, then run it.",
      },
    ]);
  });

  it("maps a planner step's thinking and tool calls, ids keyed on the result's step", () => {
    expect(parseAntigravityLine(atStep(1))).toEqual([
      { kind: "thinking", id: "1:thinking" },
      {
        kind: "tool",
        id: "2:tool",
        name: "Read",
        input: { file_path: "C:\\work\\demo\\greet.js" },
      },
    ]);
  });

  it("gives each of several calls the step its result lands on", () => {
    expect(parseAntigravityLine(atStep(3))).toEqual([
      {
        kind: "tool",
        id: "4:tool",
        name: "Edit",
        input: { file_path: "C:\\work\\demo\\greet.js" },
      },
      {
        kind: "tool",
        id: "5:tool",
        name: "Write",
        input: { file_path: "C:\\work\\demo\\notes.txt" },
      },
    ]);
  });

  it("maps run_command to Bash and call_mcp_tool to an mcp__ name", () => {
    expect(parseAntigravityLine(atStep(6))).toEqual([
      {
        kind: "tool",
        id: "7:tool",
        name: "Bash",
        input: { command: "node missing-file.js" },
      },
    ]);
    expect(parseAntigravityLine(atStep(8))).toEqual([
      {
        kind: "tool",
        id: "9:tool",
        name: "mcp__gitnexus__impact",
        input: { target: "greet" },
      },
    ]);
  });

  it("maps GENERIC to a result without the timestamp header", () => {
    expect(parseAntigravityLine(atStep(2))).toEqual([
      {
        kind: "result",
        toolUseId: "2:tool",
        isError: false,
        text: 'Showing lines 1-2 of 2\n1: function greet(name) {\n2:   return "Hello, " + name;',
      },
    ]);
  });

  it("marks a non-zero exit and an ERROR step as failed", () => {
    const [failedRun] = parseAntigravityLine(atStep(7));
    expect(failedRun).toMatchObject({
      kind: "result",
      toolUseId: "7:tool",
      isError: true,
    });
    expect(parseAntigravityLine(atStep(9))).toEqual([
      {
        kind: "result",
        toolUseId: "9:tool",
        isError: true,
        text: 'permission check failed for mcp "gitnexus/impact": user denied permission for mcp(gitnexus/impact)',
      },
    ]);
  });

  it("maps a planner answer to assistant text", () => {
    const [entry] = parseAntigravityLine(atStep(10));
    expect(entry).toMatchObject({ kind: "text", id: "10:text" });
    expect((entry as { markdown: string }).markdown).toContain(
      "Updated [greet.js]",
    );
  });

  it("yields nothing for unknown types and broken lines", () => {
    expect(parseAntigravityLine(atStep(11))).toEqual([]);
    expect(parseAntigravityLine("{not json")).toEqual([]);
    expect(parseAntigravityLine("[1,2]")).toEqual([]);
    expect(parseAntigravityLine('{"type":"USER_INPUT"}')).toEqual([]);
  });

  it("passes an unknown tool through under its own name", () => {
    expect(
      parseAntigravityLine(
        '{"step_index":3,"type":"PLANNER_RESPONSE","tool_calls":[{"name":"list_dir","args":{"DirectoryPath":"C:\\\\x"}}]}',
      ),
    ).toEqual([
      {
        kind: "tool",
        id: "4:tool",
        name: "list_dir",
        input: { DirectoryPath: "C:\\x" },
      },
    ]);
  });
});
