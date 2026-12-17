import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as fsp from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return { ...real, readdir: vi.fn(real.readdir) };
});
import {
  findCodexRollout,
  parseCodexLine,
} from "../../../src/main/agents/codex-transcript";

const lines = readFileSync(
  join(__dirname, "../../fixtures/codex/rollout-sample.jsonl"),
  "utf8",
)
  .split("\n")
  .filter((l) => l !== "");

const byType = (type: string, itemType?: string): string => {
  const found = lines.find((l) => {
    const o = JSON.parse(l);
    return (
      o.type === type &&
      (itemType === undefined || o.payload?.item?.type === itemType)
    );
  });
  if (!found) throw new Error(`no ${type}/${itemType} line`);
  return found;
};
const byPayloadType = (type: string): string => {
  const found = lines.find((l) => JSON.parse(l).payload?.type === type);
  if (!found) throw new Error(`no ${type} line`);
  return found;
};
const itemLines = (itemType: string): string[] =>
  lines.filter((l) => JSON.parse(l).payload?.item?.type === itemType);

describe("parseCodexLine", () => {
  it("maps a typed user message to a prompt, images as [image]", () => {
    expect(parseCodexLine(byType("event_msg", "UserMessage"))).toEqual([
      {
        kind: "prompt",
        id: "um-1",
        text: "Rename greet to sayHello.\n[image]",
      },
    ]);
  });

  it("maps agent messages and plans to text", () => {
    const [commentary, final] = itemLines("AgentMessage");
    expect(parseCodexLine(commentary)).toEqual([
      {
        kind: "text",
        id: "msg_a1",
        markdown: "I will read **greet.js** first.",
      },
    ]);
    expect(parseCodexLine(final)).toEqual([
      { kind: "text", id: "msg_a2", markdown: "Renamed to `sayHello`." },
    ]);
    expect(parseCodexLine(byType("event_msg", "Plan"))).toEqual([
      {
        kind: "text",
        id: "plan-1",
        markdown: "### Rename\n\n- Keep the output.",
      },
    ]);
  });

  it("maps reasoning to a thinking row", () => {
    expect(parseCodexLine(byType("event_msg", "Reasoning"))).toEqual([
      { kind: "thinking", id: "rs_1" },
    ]);
  });

  it("maps a command to a Bash call and its output", () => {
    const [ok, failed] = itemLines("CommandExecution");
    expect(parseCodexLine(ok)).toEqual([
      {
        kind: "tool",
        id: "exec-1",
        name: "Bash",
        input: { command: "Get-Content greet.js" },
      },
      {
        kind: "result",
        toolUseId: "exec-1",
        isError: false,
        text: 'function greet(name) {\r\n  return "Hi, " + name;\r\n}\r\n',
      },
    ]);
    const [, result] = parseCodexLine(failed);
    expect(result).toMatchObject({
      kind: "result",
      toolUseId: "exec-2",
      isError: true,
    });
  });

  it("maps an MCP call to an mcp__ tool and its text result", () => {
    expect(parseCodexLine(byType("event_msg", "McpToolCall"))).toEqual([
      {
        kind: "tool",
        id: "exec-3",
        name: "mcp__node_repl__js",
        input: { code: "nodeRepl.write(1)", title: "Reading the line" },
      },
      { kind: "result", toolUseId: "exec-3", isError: false, text: "1" },
    ]);
  });

  it("maps file changes to Edit and Write with their patch lines", () => {
    const [update, add] = itemLines("FileChange");
    expect(parseCodexLine(update)).toEqual([
      {
        kind: "tool",
        id: "exec-4#0",
        name: "Edit",
        input: { file_path: "C:\\work\\demo\\greet.js" },
      },
      {
        kind: "result",
        toolUseId: "exec-4#0",
        isError: false,
        text: "",
        patch: [
          "-function greet(name) {",
          "+function sayHello(name) {",
          '   return "Hi, " + name;',
          " }",
        ],
      },
    ]);
    expect(parseCodexLine(add)).toEqual([
      {
        kind: "tool",
        id: "exec-5#0",
        name: "Write",
        input: { file_path: "C:\\work\\demo\\notes.md" },
      },
      {
        kind: "result",
        toolUseId: "exec-5#0",
        isError: false,
        text: "",
        patch: ["+# Notes", "+Renamed."],
      },
    ]);
  });

  it("maps an image view to a finished Read", () => {
    expect(parseCodexLine(byType("event_msg", "ImageView"))).toEqual([
      {
        kind: "tool",
        id: "exec-6",
        name: "Read",
        input: { file_path: "file:///C:/work/demo/shot.png" },
      },
      { kind: "result", toolUseId: "exec-6", isError: false, text: "" },
    ]);
  });

  it("maps a compaction and an interrupt to notices", () => {
    expect(parseCodexLine(byType("event_msg", "ContextCompaction"))).toEqual([
      { kind: "notice", id: "cc-1", text: "Conversation compacted" },
    ]);
    const aborted = byPayloadType("turn_aborted");
    expect(parseCodexLine(aborted)).toEqual([
      {
        kind: "notice",
        id: "01aa0000-0000-7000-8000-0000000000a1:aborted",
        text: "Interrupted",
      },
    ]);
  });

  it("drops session_meta, the model-facing copies and every unknown type", () => {
    for (const type of [
      "session_meta",
      "response_item",
      "turn_context",
      "compacted",
      "token_usage_record",
      "brand_new_type",
    ]) {
      for (const l of lines.filter((x) => JSON.parse(x).type === type))
        expect(parseCodexLine(l), type).toEqual([]);
    }
    for (const sub of ["task_started", "token_count", "task_complete"]) {
      expect(parseCodexLine(byPayloadType(sub)), sub).toEqual([]);
    }
    expect(parseCodexLine(byType("event_msg", "SomethingNew"))).toEqual([]);
    expect(parseCodexLine("not json")).toEqual([]);
    expect(parseCodexLine("[1,2]")).toEqual([]);
  });
});

describe("findCodexRollout", () => {
  const ID = "01aa0000-0000-7000-8000-000000000001";
  let home: string;
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  const put = (day: string, name: string) => {
    const dir = join(home, ".codex", "sessions", ...day.split("/"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), "");
    return join(dir, name);
  };

  it("looks in today's folder before scanning the rest", async () => {
    home = mkdtempSync(join(tmpdir(), "codex-home-"));
    put("2026/11/18", "rollout-a.jsonl");
    put("2025/01/01", "rollout-b.jsonl");
    const want = put("2026/11/25", `rollout-2026-11-25T09-00-00-${ID}.jsonl`);
    const readdir = vi.mocked(fsp.readdir);
    readdir.mockClear();
    const now = new Date(2026, 10, 25, 12);
    expect(await findCodexRollout(home, ID, now)).toBe(want);
    expect(readdir).toHaveBeenCalledTimes(1);
  });

  it("finds yesterday's rollout across midnight", async () => {
    home = mkdtempSync(join(tmpdir(), "codex-home-"));
    const want = put("2026/11/30", `rollout-2026-11-30T23-59-00-${ID}.jsonl`);
    expect(await findCodexRollout(home, ID, new Date(2026, 11, 1, 0, 5))).toBe(
      want,
    );
  });

  it("finds the rollout by session id across date folders", async () => {
    home = mkdtempSync(join(tmpdir(), "codex-home-"));
    put("2026/11/18", "rollout-2026-11-18T10-00-00-other.jsonl");
    const want = put("2026/10/02", `rollout-2026-10-02T09-00-00-${ID}.jsonl`);
    expect(await findCodexRollout(home, ID)).toBe(want);
  });

  it("returns null when absent, compressed only, or the id is not an id", async () => {
    home = mkdtempSync(join(tmpdir(), "codex-home-"));
    expect(await findCodexRollout(home, ID)).toBeNull();
    put("2026/11/19", `rollout-2026-11-19T09-00-00-${ID}.jsonl.zst`);
    expect(await findCodexRollout(home, ID)).toBeNull();
    put("2026/11/19", "rollout-x-../../evil.jsonl".replace(/\//g, "_"));
    expect(await findCodexRollout(home, "../../evil")).toBeNull();
  });
});
