import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  HEAD_CHARS,
  KEEP,
  TAIL_BYTES,
  TAIL_CHARS,
  sessionTail,
} from "../../src/hook/session-tail.mjs";

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "hook",
  "session-tail.mjs",
);

const ID_A = "11111111-2222-3333-4444-555555555555";
const ID_B = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const temps: string[] = [];

afterEach(async () => {
  await Promise.all(
    temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function makeHome(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "jarvis-session-tail-"));
  temps.push(dir);
  return dir;
}

async function writeTranscript(
  home: string,
  id: string,
  lines: Array<string | Record<string, unknown>>,
  project = "proj-a",
): Promise<string> {
  const dir = path.join(home, ".claude", "projects", project);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${id}.jsonl`);
  const body = lines
    .map((line) => (typeof line === "string" ? line : JSON.stringify(line)))
    .join("\n");
  await writeFile(file, body, "utf8");
  return file;
}

const userText = (content: string | Array<Record<string, unknown>>) => ({
  type: "user",
  message: { role: "user", content },
});

const assistantBlocks = (content: Array<Record<string, unknown>>) => ({
  type: "assistant",
  message: { role: "assistant", content },
});

describe("sessionTail", () => {
  it("prints the closing assistant message that reports the task finished", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_A, [
      userText("Finish the merge and run the suite."),
      assistantBlocks([
        {
          type: "tool_use",
          id: "toolu_1",
          name: "Bash",
          input: { command: "npm test" },
        },
      ]),
      userText([
        {
          type: "tool_result",
          tool_use_id: "toolu_1",
          content: "SECRET_TOOL_RESULT_OUTPUT",
        },
      ]),
      assistantBlocks([
        { type: "text", text: "Merged into develop; all tests pass." },
      ]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out).toBe(
      "user: Finish the merge and run the suite.\nassistant: Merged into develop; all tests pass.",
    );
    expect(out).not.toContain("SECRET_TOOL_RESULT_OUTPUT");
  });

  it("keeps the tail of a long report", async () => {
    const home = await makeHome();
    const suffix = "Manual checks: pending";
    const prefix = "Report start: ";
    const body = `${prefix}${"a".repeat(2000 - prefix.length - suffix.length)}${suffix}`;
    await writeTranscript(home, ID_A, [
      assistantBlocks([{ type: "text", text: body }]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out).toContain("Manual checks: pending");
    expect(out).toContain(" \u2026 ");
    expect(
      out.startsWith(`assistant: ${body.slice(0, HEAD_CHARS)} \u2026 `),
    ).toBe(true);
    expect(out.endsWith(body.slice(-TAIL_CHARS))).toBe(true);
  });

  it("shows a question left unanswered", async () => {
    const home = await makeHome();
    const askLine = assistantBlocks([
      {
        type: "tool_use",
        id: "toolu_ask_1",
        name: "AskUserQuestion",
        input: {
          questions: [{ question: "Merge now?", header: "Merge", options: [] }],
        },
      },
    ]);
    await writeTranscript(home, ID_A, [userText("Ready to ship?"), askLine]);

    const unanswered = await sessionTail(home, ID_A);
    expect(unanswered.endsWith("waiting: Merge now?")).toBe(true);

    await writeTranscript(home, ID_B, [
      userText("Ready to ship?"),
      askLine,
      userText([
        {
          type: "tool_result",
          tool_use_id: "toolu_ask_1",
          content: "Yes",
        },
      ]),
      assistantBlocks([{ type: "text", text: "Merging now." }]),
    ]);

    const answered = await sessionTail(home, ID_B);
    expect(answered).not.toContain("waiting:");
  });

  it("keeps the waiting line when an AskUserQuestion shares a message with another tool", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_A, [
      userText("Plan it."),
      assistantBlocks([
        { type: "text", text: "Checking." },
        {
          type: "tool_use",
          id: "toolu_q",
          name: "AskUserQuestion",
          input: { questions: [{ question: "Which branch?" }] },
        },
        { type: "tool_use", id: "toolu_r", name: "Read", input: {} },
      ]),
      userText([
        { type: "tool_result", tool_use_id: "toolu_r", content: "file" },
      ]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out.split("\n").at(-1)).toBe("waiting: Which branch?");
  });

  it("skips meta, sidechain, compact-summary and command lines", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_A, [
      { ...userText("meta noise"), isMeta: true },
      { ...userText("sidechain user noise"), isSidechain: true },
      {
        ...assistantBlocks([
          { type: "text", text: "sidechain assistant noise" },
        ]),
        isSidechain: true,
      },
      { ...userText("compacted summary noise"), isCompactSummary: true },
      userText(
        "<task-notification><summary>bg done</summary></task-notification>",
      ),
      userText("<local-command-caveat>Caveat: local</local-command-caveat>"),
      userText("<local-command-stdout>stdout noise</local-command-stdout>"),
      userText("<command-name>/clear</command-name>"),
      userText("<command-message>compact</command-message>"),
      userText("[Request interrupted by user]"),
      userText("<bash-input>ls</bash-input>"),
      userText("<bash-stdout>file.txt</bash-stdout>"),
      userText("<bash-stderr>warn</bash-stderr>"),
      assistantBlocks([{ type: "text", text: "   \n\t  " }]),
      userText("Real user prompt"),
      assistantBlocks([{ type: "text", text: "Real assistant reply" }]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out).toBe("user: Real user prompt\nassistant: Real assistant reply");
  });

  it("stays bounded with a huge tool result", async () => {
    const home = await makeHome();
    const huge = "x".repeat(
      Math.max(3 * 1024 * 1024, TAIL_BYTES + 1024 * 1024),
    );
    await writeTranscript(home, ID_A, [
      userText("Run dump"),
      userText([
        {
          type: "tool_result",
          tool_use_id: "toolu_big",
          content: huge,
        },
      ]),
      assistantBlocks([{ type: "text", text: "Dump processed cleanly." }]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out.length).toBeLessThanOrEqual(
      KEEP * (HEAD_CHARS + TAIL_CHARS + 20) + 400,
    );
    expect(out).toContain("Dump processed cleanly.");
  });

  it("skips a partial first line and non-JSON lines", async () => {
    const home = await makeHome();
    const padding = "p".repeat(TAIL_BYTES + 1024);
    await writeTranscript(home, ID_A, [
      `{"type":"user","message":{"role":"user","content":"${padding}"}}`,
      "not valid json at all",
      userText("Kept after garbage"),
      "{broken json",
      assistantBlocks([{ type: "text", text: "Final clean line" }]),
    ]);

    const out = await sessionTail(home, ID_A);
    expect(out).toBe("user: Kept after garbage\nassistant: Final clean line");
  });

  it("keeps only the last 8 messages", async () => {
    const home = await makeHome();
    const lines = Array.from({ length: 12 }, (_, i) =>
      i % 2 === 0
        ? userText(`msg-${i + 1}`)
        : assistantBlocks([{ type: "text", text: `msg-${i + 1}` }]),
    );
    await writeTranscript(home, ID_A, lines);

    const out = await sessionTail(home, ID_A);
    const outLines = out.split("\n");
    expect(outLines).toHaveLength(KEEP);
    expect(out).not.toContain("msg-1\n");
    expect(out).not.toContain("msg-4");
    expect(outLines[0]).toBe("user: msg-5");
    expect(outLines[outLines.length - 1]).toBe("assistant: msg-12");
  });

  it("prints missing for an unknown id or no projects folder", async () => {
    const bareHome = await makeHome();
    expect(await sessionTail(bareHome, ID_A)).toBe("missing");

    const homeWithProj = await makeHome();
    const projectsDir = path.join(homeWithProj, ".claude", "projects");
    await mkdir(path.join(projectsDir, "proj-a"), { recursive: true });
    await writeFile(path.join(projectsDir, "not-a-dir.txt"), "skip me", "utf8");
    expect(await sessionTail(homeWithProj, ID_A)).toBe("missing");
  });

  it("prints empty for a 0-byte or text-free transcript", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_A, []);
    expect(await sessionTail(home, ID_A)).toBe("empty");

    await writeTranscript(home, ID_B, [
      assistantBlocks([
        { type: "tool_use", id: "toolu_1", name: "Read", input: {} },
      ]),
      userText([
        { type: "tool_result", tool_use_id: "toolu_1", content: "ok" },
      ]),
      { ...userText("meta only"), isMeta: true },
    ]);
    expect(await sessionTail(home, ID_B)).toBe("empty");
  });

  it("refuses a short id", async () => {
    const home = await makeHome();
    expect(await sessionTail(home, "86eebe80")).toBe("invalid session id");
  });

  it("accepts an upper-case id with spaces around it", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_B, [
      assistantBlocks([{ type: "text", text: "Found uppercase id." }]),
    ]);

    const out = await sessionTail(home, `  ${ID_B.toUpperCase()}  `);
    expect(out).toBe("assistant: Found uppercase id.");
  });

  it("runs from the command line with several ids", async () => {
    const home = await makeHome();
    await writeTranscript(home, ID_A, [
      userText("Hello CLI"),
      assistantBlocks([{ type: "text", text: "All done." }]),
    ]);

    const stdout = execFileSync(process.execPath, [SCRIPT, ID_A, ID_B], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: "utf8",
    });

    const lines = stdout.trimEnd().split(/\r?\n/);
    expect(lines).toEqual([
      `== ${ID_A}`,
      "user: Hello CLI",
      "assistant: All done.",
      `== ${ID_B}`,
      "missing",
    ]);
  });
});
