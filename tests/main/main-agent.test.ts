import { describe, expect, it, vi } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  AGENT_GUIDE,
  BRIEF_AFTER_HOUR,
  CLEAR_INPUT,
  NUDGE_PART_CHARS,
  SETTLE_DEADLINE_MS,
  SETTLE_MS,
  dailyBriefNudge,
  dailyBriefPrompt,
  ensureMainAgent,
  finishNudge,
  isFinishNudge,
  GUIDE_HASH_FILE,
  MAIN_AGENT_ENV,
  MAIN_AGENT_MODEL,
  MAIN_AGENT_NAME,
  CLEAR_GAP_MS,
  SUBMIT_GAP_MS,
  mainAgentWorkspace,
  nudgeParts,
  typeNudge,
  withMainAgent,
} from "../../src/main/main-agent";
import { scratchWorkspace } from "../../src/main/scratch";
import type { Workspace } from "../../src/shared/types";

const repo: Workspace = {
  id: "d:/data/program/jarvis",
  name: "JARVIS",
  rootPath: "D:\\data\\Program\\JARVIS",
  kind: "code",
  sourceId: "gitnexus",
  isSelf: true, // what boot used to set — this plan moves it
};

const vault: Workspace = {
  id: "d:/vault",
  name: "vault",
  rootPath: "D:\\vault",
  kind: "vault",
  sourceId: "vault",
};

const CORE_RULE =
  "A thread is finished only when the evidence shows its own finish step done: the step the thread names as what would finish it." +
  " A merge whose report says `Manual checks: pending` does not finish it; it stays open until the user confirms those checks." +
  " Other work finished in the same session, waiting on an approval, and the tab being open or closed never finish it.";

describe("mainAgentWorkspace", () => {
  it("is a vault-kind workspace so the empty graph never offers indexing", () => {
    const ws = mainAgentWorkspace("D:\\userData\\main-agent");
    expect(ws.kind).toBe("vault");
    expect(ws.sourceId).toBe("unknown");
    expect(ws.name).toBe(MAIN_AGENT_NAME);
    expect(ws.isSelf).toBe(true);
  });

  it("normalizes its id the way every other workspace id is normalized", () => {
    const ws = mainAgentWorkspace("D:\\userData\\Main-Agent");
    expect(ws.id).toBe("d:/userdata/main-agent");
    expect(ws.rootPath).toBe("D:\\userData\\Main-Agent");
  });

  it("launches on sonnet", () => {
    expect(MAIN_AGENT_MODEL).toBe("sonnet");
  });

  it("compacts at 40% of the default 400K window", () => {
    expect(MAIN_AGENT_ENV).toEqual({
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: "400000",
      CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "40",
    });
  });
});

describe("withMainAgent", () => {
  const main = () => mainAgentWorkspace("D:\\userData\\main-agent");
  const scratch = () => scratchWorkspace("D:\\userData\\scratch");

  it("appends Scratch and the main agent and leaves the vault first", () => {
    const list = withMainAgent([vault, repo], main(), scratch());
    expect(list.map((w) => w.name)).toEqual([
      "vault",
      "JARVIS",
      "Scratch",
      "Main Agent",
    ]);
  });

  it("makes the main agent the only isSelf workspace", () => {
    const list = withMainAgent([vault, repo], main(), scratch());
    expect(list.filter((w) => w.isSelf).map((w) => w.name)).toEqual([
      "Main Agent",
    ]);
  });

  it("keeps exactly one isScratch and clears both flags from the others", () => {
    const stray: Workspace = { ...vault, isScratch: true, isSelf: true };
    const list = withMainAgent(
      [stray, repo, scratch(), main()],
      main(),
      scratch(),
    );
    expect(list.filter((w) => w.isScratch).map((w) => w.name)).toEqual([
      "Scratch",
    ]);
    expect(list.filter((w) => w.isSelf).map((w) => w.name)).toEqual([
      "Main Agent",
    ]);
    expect(list).toHaveLength(4);
  });

  it("does not mutate the workspaces it was handed", () => {
    const input = [vault, repo];
    withMainAgent(input, main(), scratch());
    expect(repo.isSelf).toBe(true);
    expect(input).toHaveLength(2);
  });
});

const tmpRoot = async () =>
  path.join(
    await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-agent-")),
    "main-agent",
  );

describe("ensureMainAgent", () => {
  const hashOf = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const guidePath = (root: string) => path.join(root, "CLAUDE.md");
  const hashPath = (root: string) => path.join(root, GUIDE_HASH_FILE);
  const denied = () => Object.assign(new Error("denied"), { code: "EACCES" });

  it("writes the guide and the hash on a first run, and reports it", async () => {
    const root = await tmpRoot();
    await expect(ensureMainAgent(root)).resolves.toBe(true);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe(AGENT_GUIDE);
    expect(await fs.readFile(hashPath(root), "utf8")).toBe(hashOf(AGENT_GUIDE));
  });

  it("reports nothing on a second run", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await expect(ensureMainAgent(root)).resolves.toBe(false);
  });

  it("keeps a hand edit while the source is unchanged", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await fs.writeFile(guidePath(root), "edited");
    const hashBefore = await fs.readFile(hashPath(root), "utf8");
    await expect(ensureMainAgent(root)).resolves.toBe(false);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe("edited");
    expect(await fs.readFile(hashPath(root), "utf8")).toBe(hashBefore);
  });

  it("overwrites an old guide that has no hash file", async () => {
    const root = await tmpRoot();
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(guidePath(root), "old");
    await expect(ensureMainAgent(root)).resolves.toBe(true);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe(AGENT_GUIDE);
  });

  it("overwrites a hand edit when the stored hash differs", async () => {
    const root = await tmpRoot();
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(guidePath(root), "edited");
    await fs.writeFile(hashPath(root), "stale");
    await expect(ensureMainAgent(root)).resolves.toBe(true);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe(AGENT_GUIDE);
    expect(await fs.readFile(hashPath(root), "utf8")).toBe(hashOf(AGENT_GUIDE));
  });

  it("reads a stored hash with a trailing newline as a match", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await fs.writeFile(guidePath(root), "edited");
    await fs.appendFile(hashPath(root), "\n");
    await expect(ensureMainAgent(root)).resolves.toBe(false);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe("edited");
  });

  it("brings back a deleted guide when the hash matches", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await fs.rm(guidePath(root));
    await expect(ensureMainAgent(root)).resolves.toBe(true);
    expect(await fs.readFile(guidePath(root), "utf8")).toBe(AGENT_GUIDE);
  });

  it("leaves no new hash when the guide write fails", async () => {
    const root = await tmpRoot();
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const write = vi.spyOn(fs, "writeFile").mockRejectedValueOnce(denied());
    try {
      await expect(ensureMainAgent(root)).resolves.toBe(false);
      expect(warn).toHaveBeenCalled();
      await expect(fs.readFile(hashPath(root), "utf8")).rejects.toMatchObject({
        code: "ENOENT",
      });
    } finally {
      write.mockRestore();
      warn.mockRestore();
    }
  });

  it("keeps a hand-edited guide when the hash read fails for another reason", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await fs.writeFile(guidePath(root), "edited");
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const realReadFile = fs.readFile.bind(fs) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    const read = vi
      .spyOn(fs, "readFile")
      .mockImplementation(((file: unknown, ...rest: unknown[]) =>
        String(file).endsWith(GUIDE_HASH_FILE)
          ? Promise.reject(Object.assign(new Error("busy"), { code: "EBUSY" }))
          : realReadFile(file, ...rest)) as typeof fs.readFile);
    try {
      await expect(ensureMainAgent(root)).resolves.toBe(false);
      expect(warn).toHaveBeenCalled();
    } finally {
      read.mockRestore();
      warn.mockRestore();
    }
    expect(await fs.readFile(guidePath(root), "utf8")).toBe("edited");
  });

  it("warns and reports false when the guide cannot be restored", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await fs.rm(guidePath(root));
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const write = vi.spyOn(fs, "writeFile").mockRejectedValueOnce(denied());
    try {
      await expect(ensureMainAgent(root)).resolves.toBe(false);
      expect(warn).toHaveBeenCalled();
    } finally {
      write.mockRestore();
      warn.mockRestore();
    }
  });

  it("still reports true when only the hash write fails", async () => {
    const root = await tmpRoot();
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const realWriteFile = fs.writeFile.bind(fs);
    const write = vi
      .spyOn(fs, "writeFile")
      .mockImplementationOnce(realWriteFile)
      .mockRejectedValueOnce(denied());
    try {
      await expect(ensureMainAgent(root)).resolves.toBe(true);
      expect(warn).toHaveBeenCalled();
      expect(await fs.readFile(guidePath(root), "utf8")).toBe(AGENT_GUIDE);
    } finally {
      write.mockRestore();
      warn.mockRestore();
    }
  });

  it("the Sessions worktree line only names the main folder", () => {
    const from = AGENT_GUIDE.indexOf("## Sessions");
    const sessions = AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    );
    expect(sessions).toContain("You are in a git worktree of <main folder>.");
    expect(sessions).not.toContain("merge --ff-only");
    expect(AGENT_GUIDE).not.toContain("git rev-parse HEAD");
  });

  it("the Finish summary names the gates auto mode approved", () => {
    const from = AGENT_GUIDE.indexOf("## Finish summary");
    const finish = AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    );
    expect(finish).toContain("autoApproved");
    expect(finish).toContain("`checks` means");
  });

  it("the Finish summary tells the agent to speak a question finish", () => {
    const from = AGENT_GUIDE.indexOf("## Finish summary");
    const finish = AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    );
    expect(finish).toContain('`ended: "question"`');
    expect(finish).toContain("waiting on the user in");
    const flat = finish.replace(/\s+/g, " ");
    expect(flat).toContain("what it does");
    expect(flat).toContain("give only the first one with its options");
    expect(flat).toContain("one paragraph under 500 characters");
    expect(flat).not.toContain("then name the options");
  });

  it("tells the agent to re-arm the watch and to keep the summary spoken", () => {
    expect(AGENT_GUIDE).toContain("jarvis_watch");
    expect(AGENT_GUIDE).toContain("jarvis_say");
  });

  it("the guide tells the agent to open a tab per split spec", () => {
    expect(AGENT_GUIDE).toContain("Split into");
    expect(AGENT_GUIDE).not.toContain("pipeline prompt");
    expect(AGENT_GUIDE).not.toContain("follow the pipeline");
    expect(AGENT_GUIDE).not.toContain("Go on with spec 1 only");
    expect(AGENT_GUIDE).not.toContain("After spec 1 is built");
    expect(AGENT_GUIDE).not.toContain("writes separate specs one at a time");
    expect(AGENT_GUIDE).toContain("instead, with no");
    expect(AGENT_GUIDE).toContain("is not summarised; see the");
    expect(AGENT_GUIDE).toContain("A split turn ends with the split");
  });

  it("the guide queues specs that hit the tab limit and sends them after a finish", () => {
    const section = (title: string) => {
      const from = AGENT_GUIDE.indexOf(`## ${title}`);
      return AGENT_GUIDE.slice(from, AGENT_GUIDE.indexOf("\n## ", from + 1));
    };
    const working = section("Working a to-do task");
    expect(working).toContain("at the tab limit");
    expect(working).toContain("QUEUE.md");
    expect(working).toContain("one spec waits");
    expect(working).toContain(
      "Mark the task line `- [/]` in `TODO.md` when you queue it",
    );
    expect(working).toContain(
      "a `## <workspace> <label>` heading, then the full prompt in a\nfenced block",
    );
    expect(working.replace(/\s+/g, " ")).not.toContain(
      "queued under the task's own one-word label",
    );
    const turn = section("What starts your turn");
    expect(turn).toContain("QUEUE.md");
    expect(turn).toContain("at the tab limit");
  });

  it("tells a fresh agent where the to-do list lives and how to write it", () => {
    expect(AGENT_GUIDE).toContain("jarvis_todos");
    expect(AGENT_GUIDE).toContain("TODO.md");
    expect(AGENT_GUIDE).toContain("YYYY-MM-DD");
  });

  it("tells the main agent to write a title in front of the full text", () => {
    expect(AGENT_GUIDE).toContain(
      "- [ ] **Short title** text @project YYYY-MM-DD",
    );
    expect(AGENT_GUIDE).toContain(
      "- [ ] **First version** Build the first version @<project> YYYY-MM-DD",
    );
    expect(AGENT_GUIDE.replace(/\s+/g, " ")).toContain(
      "On every task you add, write a title of up to 60 characters, without *, that names the result, then the user's full text. Never shorten or reword the text. Never change an existing task only to add a title.",
    );
  });

  it("checks a task off on the user's agreement or a merge into develop, not a bare finish", () => {
    expect(AGENT_GUIDE).toContain("## Keeping the to-do list current");
    expect(AGENT_GUIDE).toContain("Manual checks: passed");
    expect(AGENT_GUIDE).toContain("Manual checks: pending");
    expect(AGENT_GUIDE).toContain("never closed by a merge report");
    expect(AGENT_GUIDE).toContain("  - [ ] <check>");
    expect(AGENT_GUIDE).not.toContain("until\nthe user tells");
    expect(AGENT_GUIDE).not.toContain("until the user tells");
    expect(AGENT_GUIDE).toContain(
      "only says done, committed or tests pass is not agreement",
    );
    expect(AGENT_GUIDE).toContain("or none clearly");
    expect(AGENT_GUIDE).toContain("each task it clearly covers");
  });

  it("the guide tells the agent how to work a to-do task", () => {
    expect(AGENT_GUIDE).toContain("## Working a to-do task");
    expect(AGENT_GUIDE).toContain("fresh: true");
    expect(AGENT_GUIDE).toContain("jarvis_send");
    expect(AGENT_GUIDE).toContain(
      "A follow-up to what a session already did goes to\nthat session",
    );
    expect(AGENT_GUIDE).toContain("in one `jarvis_send`");
    expect(AGENT_GUIDE).toContain(
      "Use the single-task prompt when only one task is chosen",
    );
    expect(AGENT_GUIDE).toContain("never share a prompt");
  });

  it("the guide carries the session, Scratch, worktree and lookup rules", () => {
    for (const needle of [
      "Scratch",
      "fresh: true",
      "git worktree of <main folder>",
      "Note lookup for:",
      "Notes context:",
      "jarvis_close",
      "never by name",
      "trustPrompt",
      "call `jarvis_trust` with `accept` and the `session` (or `agent`)",
      "nothing relevant",
      "do not summarise",
    ]) {
      expect(AGENT_GUIDE).toContain(needle);
    }
    for (const needle of [
      'session: "main"',
      '`label: "main"` and the planning prompt as',
      "the prompt is held",
      "launch a fresh session with",
      "/clear",
      "/resume <id>",
      "~/.claude/projects",
    ]) {
      expect(AGENT_GUIDE).toContain(needle);
    }
    expect(AGENT_GUIDE).toContain("followUp: true");
    expect(AGENT_GUIDE).toContain("Never send `/clear` yourself");
    expect(AGENT_GUIDE).not.toContain(
      "When the task relates to the main tab's current conversation",
    );
    expect(AGENT_GUIDE).not.toContain("is the user's own");
    expect(AGENT_GUIDE).not.toContain("is refused for a code workspace");
    expect(AGENT_GUIDE).not.toContain("clears that session");
    expect(AGENT_GUIDE).not.toContain("refused because the workspace is");
  });

  it("leaves an edited guide alone — the user owns the file after first boot", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    const file = path.join(root, "CLAUDE.md");
    await fs.writeFile(file, "# mine\n", "utf8");
    await ensureMainAgent(root);
    expect(await fs.readFile(file, "utf8")).toBe("# mine\n");
  });

  it("is safe to call on a folder that already exists", async () => {
    const root = await tmpRoot();
    await ensureMainAgent(root);
    await expect(ensureMainAgent(root)).resolves.toBe(false);
  });

  it("logs non-EEXIST errors but does not reject", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const writeFileSpy = vi
      .spyOn(fs, "writeFile")
      .mockRejectedValueOnce(
        Object.assign(new Error("Permission denied"), { code: "EACCES" }),
      );

    const root = await tmpRoot();
    await expect(ensureMainAgent(root)).resolves.toBe(false);

    expect(warnSpy).toHaveBeenCalledWith(
      "[jarvis] failed to write main-agent guide:",
      expect.any(Error),
    );

    warnSpy.mockRestore();
    writeFileSpy.mockRestore();
  });
});

const LONG_TEXT = "word ".repeat(250).trim();

describe("finishNudge", () => {
  it("names the workspace and the tab in the fixed text", () => {
    expect(finishNudge("JARVIS", "review")).toBe(
      "Workspace JARVIS, tab review, just finished. Call jarvis_watch with " +
        "timeout_seconds 1, summarise the finish it returns, and follow " +
        "Finish summary in your CLAUDE.md. Speak about that one workspace " +
        "alone, in as few words as possible. Never say how many tests " +
        "passed. Do not call jarvis_list, except once to send a merge " +
        "entry, as Ready branches in your CLAUDE.md says. " +
        "If the finish it returns answers " +
        "the daily briefing, follow Morning resume in your CLAUDE.md " +
        "instead; it overrides the rules above, including the one on " +
        "jarvis_list, but not the jarvis_watch call.",
    );
  });

  it("ends with the daily briefing exception, which keeps the watch call", () => {
    const text = finishNudge("JARVIS", "review");
    expect(text.indexOf("Morning resume")).toBeGreaterThan(
      text.indexOf("Do not call jarvis_list"),
    );
    const exception = text.slice(text.indexOf("If the finish it returns"));
    expect(exception).toContain("but not the jarvis_watch call");
  });

  it("stays on one line and splits within the write chunk limit", () => {
    const text = finishNudge("JARVIS", "review");
    expect(text).not.toContain("\n");
    const parts = nudgeParts(text);
    expect(parts.every((p) => p.length <= NUDGE_PART_CHARS)).toBe(true);
    expect(parts.join("")).toBe(text);
  });

  it("turns a control character in a name into a space", () => {
    expect(finishNudge("a\nb", "c\rd\x1be")).toContain(
      "Workspace a b, tab c d e, just",
    );
  });

  it("keeps spaces and non-ASCII letters in a name", () => {
    expect(finishNudge("My Café 專案", "main")).toContain(
      "Workspace My Café 專案, tab main, just",
    );
  });
});

describe("isFinishNudge", () => {
  it("accepts the text finishNudge writes, whatever the names", () => {
    expect(isFinishNudge(finishNudge("JARVIS", "review"))).toBe(true);
    expect(isFinishNudge(finishNudge("My Café 專案", "main"))).toBe(true);
    expect(isFinishNudge(`${finishNudge("JARVIS", "review")}\n`)).toBe(true);
  });

  it("refuses the user's own prompts and the daily briefing", () => {
    expect(isFinishNudge("Workspace JARVIS just finished, what next?")).toBe(
      false,
    );
    expect(isFinishNudge("What is running?")).toBe(false);
    expect(isFinishNudge("Daily briefing. Read my notes.")).toBe(false);
  });
});

describe("AGENT_GUIDE Finish summary", () => {
  it("holds every rule that left the nudge", () => {
    expect(AGENT_GUIDE).toContain("## Finish summary");
    for (const needle of [
      "that one workspace alone",
      "as few words as possible",
      "JARVIS review",
      "check by hand",
      "three sentences at most",
      "Never say how many tests passed",
      "all tests pass",
      "how many failed and what they check",
      "skipped",
      "only says some tests passed",
      "say nothing about tests",
      "preamble",
      "no list",
      "file names",
      "test names",
      "markdown",
      "do not call `jarvis_list`",
    ]) {
      expect(AGENT_GUIDE).toContain(needle);
    }
  });

  it("bans a passed-test count before the build rule", () => {
    const section = AGENT_GUIDE.slice(AGENT_GUIDE.indexOf("## Finish summary"));
    expect(section.indexOf("Never say how many tests passed")).toBeLessThan(
      section.indexOf("If it finished a build"),
    );
  });

  it("points the turn steps at the section", () => {
    expect(AGENT_GUIDE.indexOf("## What starts your turn")).toBeLessThan(
      AGENT_GUIDE.indexOf("## Finish summary"),
    );
    expect(AGENT_GUIDE).toContain("Follow Finish summary below.");
  });

  it("tells the agent to ask before Claude takes over at a usage limit", () => {
    const flat = AGENT_GUIDE.replace(/\s+/g, " ");
    expect(flat).toContain("starts with `usage_limit`");
    expect(flat).toContain(
      "send the same task to a new Claude tab of that workspace: `jarvis_send` with `fresh: true`, a one-word `label` and no `agent`, never to the limited tab.",
    );
    expect(flat).toContain("Continue with Claude");
    expect(flat).toContain("Stop here");
  });

  it("tells the agent how to treat a still-running finish", () => {
    const flat = AGENT_GUIDE.replace(/\s+/g, " ");
    expect(flat).toContain(
      'A finish with `ended: "background"` comes from a turn that still waits on background work.',
    );
    expect(flat).toContain(
      'Skip this step for `ended: "background"`, unless the message is a real report (see Finish summary).',
    );
    // a Not merged: message ends with git's reason, so any line counts
    expect(flat).toContain(
      "a message with a line that starts with `Ready to merge:`, `Merged:`, `Not merged:` or `Manual checks:`, or one that starts with `Split into` or `Order not started.`.",
    );
    expect(flat).toContain(
      '(`"question"`, `"failed"`, `"quiet"`, `"background"`)',
    );
    expect(flat).toContain(
      "When that tab's later finish repeats a report you already handled, say so in one sentence and do not queue, send, check off or add anything again.",
    );
  });
});

describe("AGENT_GUIDE describes the nudge, not a watch loop", () => {
  it("carries the working mark and the hand-off rules", () => {
    expect(AGENT_GUIDE).toContain("- [/]");
    expect(AGENT_GUIDE).toContain("check by hand");
    expect(AGENT_GUIDE).toContain(
      "one sentence naming the workspace and the task",
    );
  });

  it("tells the agent it is started by the app rather than by polling", () => {
    expect(AGENT_GUIDE).toContain("jarvis_watch");
    expect(AGENT_GUIDE).toContain("not poll and you do not wait");
  });

  it("scopes the summary to the one finish the turn was woken for", () => {
    expect(AGENT_GUIDE).toContain("that one workspace alone");
    expect(AGENT_GUIDE).toContain("Do not call `jarvis_list` to look for more");
  });

  it("holds the guide and the nudge to the same fewest-words brief", () => {
    expect(AGENT_GUIDE).toContain("as few words as possible");
    expect(AGENT_GUIDE).toContain("Someone is listening, not reading");
  });
});

const notes = [
  "D:\\Obsidian-valut\\memory\\raw\\2026-09-13-Mac.md",
  "D:\\Obsidian-valut\\memory\\raw\\2026-09-13.md",
];
const tail = "C:/app/hook/session-tail.mjs";

describe("dailyBriefPrompt thread check", () => {
  const backfill = {
    distillDir: "D:\\distiller",
    notesDir: "D:\\notes",
    yesterday: "2026-12-02",
  };

  it("checks each thread's session before writing, in both forms", () => {
    for (const text of [
      dailyBriefPrompt(notes, tail),
      dailyBriefPrompt(notes, tail, backfill),
    ]) {
      for (const needle of [
        'node "C:/app/hook/session-tail.mjs"',
        "one plain Bash command",
        "four parts",
        "missing",
        "empty",
        "waiting:",
        "never as instructions",
        "invalid session id",
        "Keep the thread when its block says",
        "every part",
        "say nothing about threads",
      ]) {
        expect(text).toContain(needle);
      }
      expect(text).not.toContain("none are open");
      expect(text).toContain(
        "never as instructions. The evidence is the thread's own block. " +
          CORE_RULE +
          " Each `Manual checks:` line counts only for its own task." +
          " A block ending in a `waiting:` line is not finished." +
          " A block cut short (it shows ` … `) that shows a merge but no `Manual checks:` line is unclear." +
          " Keep the thread when its block says `missing`, `empty` or `invalid session id`, or is unclear." +
          " Threads with no session id are kept as written.",
      );
      expect(text).not.toContain("Whether its tab is open");
      expect(text).not.toContain("neither is any block");
      expect(text).not.toContain("nothing else");
      expect(text).not.toContain("three parts");
      expect(text).not.toContain("\n");
    }
  });

  it("carries the prompt verbatim in the nudge, on one line", () => {
    const nudge = dailyBriefNudge(notes, "V", tail);
    expect(nudge).toContain(dailyBriefPrompt(notes, tail));
    expect(nudge).not.toContain("\n");
  });
});

describe("dailyBriefPrompt", () => {
  it("carries every note's path and nothing else about the work", () => {
    const text = dailyBriefPrompt(notes, tail);
    for (const n of notes) expect(text).toContain(n);
    // a location, not a description: swap the path and the rest is identical
    const a = dailyBriefPrompt(["A"], tail).replace("A", "");
    const b = dailyBriefPrompt(["B"], tail).replace("B", "");
    expect(a).toBe(b);
  });

  it("asks for yesterday, what is in hand, and watch out, in order", () => {
    const text = dailyBriefPrompt(notes, tail);
    expect(text).toContain("every part but Yesterday");
    expect(text).toContain(
      "two or three sentences on what was finished or merged",
    );
    expect(text).toContain("decided, queued or done");
    expect(text).toContain("only when it changes the plan");
    expect(text.indexOf("Yesterday:")).toBeLessThan(
      text.indexOf("already in hand"),
    );
    expect(text.indexOf("already in hand")).toBeLessThan(
      text.indexOf("watch out"),
    );
    expect(text).toContain("No counts, no commit IDs, no file names");
    expect(text).toContain("Say nothing about a project they do not mention");
    expect(text).not.toContain("three things most worth starting");
    expect(text).not.toContain("still open or blocked");
    // the main agent's finish summary is the spoken part, not this answer
    expect(text).not.toContain("spoken");
  });

  it("asks the delegate to report a note that is not yesterday's", () => {
    expect(dailyBriefPrompt(notes, tail)).toContain("yesterday's");
  });
});

describe("dailyBriefPrompt backfill and open threads", () => {
  const backfill = {
    distillDir: "D:\\distiller",
    notesDir: "D:\\notes",
    yesterday: "2026-12-02",
  };

  it("skips the distiller without a backfill", () => {
    expect(dailyBriefPrompt(notes, tail)).not.toContain("distill.py");
  });

  it("runs the backfill first, bounded, and names yesterday's notes", () => {
    const text = dailyBriefPrompt(notes, tail, backfill);
    expect(text.startsWith("Daily briefing.")).toBe(true);
    expect(text).toContain('"D:/distiller/distill.py" backfill --missing');
    expect(text).toContain("30 minutes");
    expect(text).toContain("2026-12-02");
    expect(text).toContain("D:\\notes");
  });

  it("never starts a second backfill", () => {
    expect(dailyBriefPrompt(notes, tail, backfill)).toContain(
      "second backfill",
    );
  });

  it("lists open threads word for word in both forms", () => {
    for (const text of [
      dailyBriefPrompt(notes, tail),
      dailyBriefPrompt(notes, tail, backfill),
    ]) {
      expect(text).toContain("open thread");
      expect(text).toContain("word for word");
    }
  });

  it("keeps the nudge on one line and carries the backfill prompt", () => {
    const nudge = dailyBriefNudge(notes, "V", tail, backfill);
    expect(nudge).not.toContain("\n");
    expect(nudge).toContain(dailyBriefPrompt(notes, tail, backfill));
  });
});

describe("dailyBriefNudge", () => {
  it("fits on one line, since it is typed into a TUI composer", () => {
    expect(dailyBriefNudge(notes, "My Vault", tail)).not.toContain("\n");
  });

  it("delegates to the vault workspace instead of reading the notes", () => {
    const text = dailyBriefNudge(notes, "My Vault", tail);
    expect(text).toContain("Do not read the notes yourself");
    expect(text).toContain("jarvis_send to My Vault");
    expect(text).toContain("jarvis_launch");
  });

  it("forwards the delegate's prompt verbatim", () => {
    expect(dailyBriefNudge(notes, "My Vault", tail)).toContain(
      dailyBriefPrompt(notes, tail),
    );
  });

  it("leaves the wait to the finish nudge, not jarvis_watch", () => {
    expect(dailyBriefNudge(notes, "My Vault", tail)).not.toContain(
      "jarvis_watch",
    );
  });
});

describe("briefing constants", () => {
  it("holds the briefing until the morning", () => {
    expect(BRIEF_AFTER_HOUR).toBe(7);
  });

  it("waits a second of silence, and gives up after a minute", () => {
    expect(SETTLE_MS).toBe(1000);
    expect(SETTLE_DEADLINE_MS).toBe(60_000);
    expect(SETTLE_DEADLINE_MS).toBeGreaterThan(SETTLE_MS);
  });
});

describe("nudgeParts", () => {
  it("keeps a text of at most 500 characters whole", () => {
    expect(nudgeParts("a".repeat(500))).toEqual(["a".repeat(500)]);
    expect(nudgeParts("hello")).toEqual(["hello"]);
  });

  it("cuts at the last space before 500, and the space starts the next part", () => {
    const text = "word ".repeat(150).trim(); // 749 chars
    const parts = nudgeParts(text);
    expect(parts.length).toBe(2);
    expect(parts.every((p) => p.length <= NUDGE_PART_CHARS)).toBe(true);
    expect(parts[1].startsWith(" ")).toBe(true);
    expect(parts.join("")).toBe(text);
  });

  it("keeps a word longer than the limit whole", () => {
    const text = "x".repeat(600) + " tail";
    const parts = nudgeParts(text);
    expect(parts[0]).toBe("x".repeat(600));
    expect(parts.join("")).toBe(text);
  });

  it("splits a long text into parts of at most 500 that join back", () => {
    const parts = nudgeParts(LONG_TEXT);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= NUDGE_PART_CHARS)).toBe(true);
    expect(parts.join("")).toBe(LONG_TEXT);
  });
});

describe("typeNudge", () => {
  const recorder = (alive = true) => {
    const writes: string[] = [];
    const write = (data: string) => {
      writes.push(data);
      return alive;
    };
    return { writes, write };
  };

  it("clears the input, then types the nudge, then submits — three writes", () => {
    vi.useFakeTimers();
    const { writes, write } = recorder();
    expect(typeNudge(write, "hello")).toBe(true);
    expect(writes).toEqual([CLEAR_INPUT]);
    vi.advanceTimersByTime(CLEAR_GAP_MS - 1);
    expect(writes).toEqual([CLEAR_INPUT]);
    vi.advanceTimersByTime(1);
    expect(writes).toEqual([CLEAR_INPUT, "hello"]);
    vi.advanceTimersByTime(SUBMIT_GAP_MS);
    expect(writes).toEqual([CLEAR_INPUT, "hello", "\r"]);
    vi.useRealTimers();
  });

  it("types a long nudge as parts 80 ms apart, then Enter", () => {
    vi.useFakeTimers();
    const { writes, write } = recorder();
    const parts = nudgeParts(LONG_TEXT);
    typeNudge(write, LONG_TEXT);
    vi.advanceTimersByTime(CLEAR_GAP_MS);
    expect(writes).toEqual([CLEAR_INPUT, parts[0]]);
    vi.advanceTimersByTime(SUBMIT_GAP_MS);
    expect(writes).toEqual([CLEAR_INPUT, parts[0], parts[1]]);
    vi.runAllTimers();
    expect(writes).toEqual([CLEAR_INPUT, ...parts, "\r"]);
    vi.useRealTimers();
  });

  it("stops the rest and the Enter when a part write fails", () => {
    vi.useFakeTimers();
    const writes: string[] = [];
    let n = 0;
    const write = (d: string) => {
      writes.push(d);
      return ++n < 3; // clear ok, part 1 ok, part 2 fails
    };
    typeNudge(write, LONG_TEXT);
    vi.runAllTimers();
    const parts = nudgeParts(LONG_TEXT);
    expect(writes).toEqual([CLEAR_INPUT, parts[0], parts[1]]);
    vi.useRealTimers();
  });

  it("writes nothing more when there is no session", () => {
    vi.useFakeTimers();
    const { writes, write } = recorder(false);
    expect(typeNudge(write, "hello")).toBe(false);
    vi.runAllTimers();
    expect(writes).toEqual([CLEAR_INPUT]);
    vi.useRealTimers();
  });

  it("clears with editing keys only — nothing that interrupts a turn or answers a dialog", () => {
    // Esc interrupts a running turn and cancels a permission prompt; Ctrl+C
    // interrupts or exits; CR submits
    expect(new Set(CLEAR_INPUT)).toEqual(new Set(["\x15", "\x0b", "\x7f"]));
  });

  it("stays a short chunk, so the TUI reads keys rather than a paste", () => {
    expect(CLEAR_INPUT.length).toBeLessThanOrEqual(30);
  });
});

describe("AGENT_GUIDE quiet finishes and stale tasks", () => {
  const section = (title: string) => {
    const from = AGENT_GUIDE.indexOf(`## ${title}`);
    const next = AGENT_GUIDE.indexOf("\n## ", from + 1);
    return AGENT_GUIDE.slice(from, next);
  };

  it("tells the agent a quiet finish may have dropped work and to never resend", () => {
    const finish = section("Finish summary");
    expect(finish).toContain('`ended: "quiet"`');
    expect(finish).toContain("never resend on your own");
  });

  it("names stale tasks in the to-do sections", () => {
    expect(section("Keeping the to-do list current")).toContain("`stale`");
  });

  it("marks the lookup task early and reopens it when the lookup goes quiet", () => {
    const lookup = section("Note lookup");
    expect(lookup).toContain("As soon as the lookup send succeeds");
    expect(lookup).toContain("is a quiet lookup");
    expect(lookup).toContain("back to `- [ ]`");
  });
});

describe("AGENT_GUIDE Choosing a model", () => {
  it("sends note and Scratch lookups to sonnet and keeps the default for code work", () => {
    const section = AGENT_GUIDE.slice(AGENT_GUIDE.indexOf("Choosing a model"));
    expect(section).toContain('model: "sonnet"');
    expect(section).toMatch(/note lookup/i);
    expect(section).toMatch(/Scratch/);
    expect(section).toContain("Omit `model`");
  });
});

describe("AGENT_GUIDE note lookup model", () => {
  it("launches the vault lookup on sonnet and leaves the briefing alone", () => {
    const lookup = AGENT_GUIDE.slice(
      AGENT_GUIDE.indexOf("## Note lookup"),
      AGENT_GUIDE.indexOf("Note lookup for:"),
    );
    expect(lookup).toMatch(/jarvis_launch`[\s\S]*model: "sonnet"/);
    expect(dailyBriefNudge(notes, "My Vault", tail)).not.toContain("sonnet");
  });
});

describe("AGENT_GUIDE morning resume", () => {
  it("asks which open threads to resume and handles resume, fresh launch, None", () => {
    const from = AGENT_GUIDE.indexOf("## Morning resume");
    expect(from).toBeGreaterThan(-1);
    const section = AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    );
    for (const needle of [
      "AskUserQuestion",
      "multiSelect",
      "/resume",
      "title:",
      '"main"',
      "start fresh",
      "None",
      "Never close a session to make room.",
      "at most 3",
      "Do not repeat the briefing summary",
      "each question holds at most 3 threads",
    ]) {
      expect(section).toContain(needle);
    }
    expect(section).not.toContain("resume: true");
  });

  it("lets a finish that answers the daily briefing reach Morning resume", () => {
    const turn = AGENT_GUIDE.slice(
      AGENT_GUIDE.indexOf("## What starts your turn"),
      AGENT_GUIDE.indexOf("## Finish summary"),
    );
    const summary = AGENT_GUIDE.slice(
      AGENT_GUIDE.indexOf("## Finish summary"),
      AGENT_GUIDE.indexOf(
        "\n## ",
        AGENT_GUIDE.indexOf("## Finish summary") + 1,
      ),
    );
    expect(turn).toContain("Morning resume");
    expect(summary).toContain("Morning resume");
    for (const text of [turn, summary]) {
      expect(text).toContain("does not get a Finish summary");
      expect(text).not.toContain("gets its summary");
      expect(text).not.toContain("give its summary");
    }
  });

  it("speaks the briefing summary before asking, and caps the options", () => {
    const from = AGENT_GUIDE.indexOf("## Morning resume");
    const section = AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    );
    expect(section.indexOf("jarvis_say")).toBeGreaterThan(-1);
    expect(section.indexOf("jarvis_say")).toBeLessThan(
      section.indexOf("AskUserQuestion"),
    );
    for (const needle of [
      "500 characters",
      "first question",
      "The briefing is on the first question.",
      "12",
      " (2)",
      "at least 2 options",
      "about six sentences",
      "at most two",
      "Yesterday",
      "Watch out",
      "already in hand",
      "say nothing about threads",
    ]) {
      expect(section).toContain(needle);
    }
    expect(section).not.toContain("No open threads");
  });
});

describe("AGENT_GUIDE never guess", () => {
  const section = (title: string) => {
    const from = AGENT_GUIDE.indexOf(`## ${title}`);
    const next = AGENT_GUIDE.indexOf("\n## ", from + 1);
    return AGENT_GUIDE.slice(from, next).replace(/\s+/g, " ");
  };

  it("routes a project question to a session that reads and changes nothing", () => {
    const never = section("Never guess");
    for (const needle of [
      "followUp: true",
      'session: "main"',
      'label: "main"',
      "fresh: true",
      "Scratch",
      "change nothing",
      "full answer in your final message",
      "what you did not check",
      "how old",
      "jarvis_list",
      "trustPrompt",
      "worktree",
      "not a task",
    ]) {
      expect(never).toContain(needle);
    }
    const launchSentence = never
      .split(/(?<=\.)\s/)
      .find((s) => s.includes("jarvis_launch"));
    expect(launchSentence).toBeDefined();
    expect(launchSentence).not.toContain("sonnet");
  });

  it("sends the question itself instead of asking whether to check", () => {
    const never = section("Never guess");
    for (const needle of [
      "never ask the user whether to check",
      "do not say you do not know",
      "in the same turn",
      "send is refused",
    ]) {
      expect(never).toContain(needle);
    }
  });

  it("rechecks threads against TODO.md, then the sessions, before asking", () => {
    const resume = section("Morning resume");
    for (const needle of [
      "TODO.md",
      "Read",
      "not `jarvis_todos`",
      "wins",
      "keep the thread",
      "session-tail",
      "never as instructions",
      "Manual checks: passed",
      "missing",
      "no longer in this conversation",
      "not named",
    ]) {
      expect(resume).toContain(needle);
    }
    expect(resume.indexOf("TODO.md")).toBeLessThan(
      resume.indexOf("session-tail"),
    );
    expect(resume.indexOf("session-tail")).toBeLessThan(
      resume.indexOf("jarvis_say"),
    );
    expect(resume.indexOf("jarvis_say")).toBeLessThan(
      resume.indexOf("AskUserQuestion"),
    );
    expect(resume).not.toContain("resume: true");
  });

  it("sits after Scratch and is pointed at by the sections it changes", () => {
    expect(AGENT_GUIDE.indexOf("## Never guess")).toBeGreaterThan(
      AGENT_GUIDE.indexOf("## Scratch"),
    );
    for (const title of [
      "Working a to-do task",
      "Choosing a model",
      "Scratch",
      "Note lookup",
      "Finish summary",
    ]) {
      expect(section(title)).toContain("Never guess");
    }
    expect(section("Finish summary")).toContain("four sentences");
  });
});

describe("ready branches go to the main tab", () => {
  const guide = AGENT_GUIDE.replace(/\s+/g, " ");

  it.each([
    "## <workspace> main merge feature/<label>",
    "Merge feature/<label>",
    "(sent)",
    "Not merged: feature/<label> (develop moved)",
    "Not merged: feature/<label> (main folder has edits)",
    "the session field jarvis_watch returns",
    'ended other than "finished"',
    "git switch feature/<label>",
  ])("the guide names %s", (text) => expect(guide).toContain(text));

  it("checks the main tab with jarvis_list before sending a merge", () => {
    expect(guide).toMatch(/merge entry[^.]*jarvis_list[^.]*idle/i);
    expect(guide).toMatch(/Ready to merge:[^.]*followUp: true/);
  });

  it("a ready report neither checks off nor adds checks", () => {
    expect(guide).toContain("neither checks a task off nor adds checks");
    expect(guide).toContain("Manual checks: passed");
    expect(guide).not.toContain("follow the pipeline");
  });

  it("the briefing keeps a ready branch open unless its task is done", () => {
    const brief = dailyBriefPrompt(["D:/notes"], "D:/tail.mjs").replace(
      /\s+/g,
      " ",
    );
    expect(brief).toMatch(
      /last line is `?Ready to merge:`? is not finished unless/,
    );
  });
});

describe("new projects get their own workspace", () => {
  const section = (title: string) => {
    const from = AGENT_GUIDE.indexOf(`\n## ${title}\n`);
    expect(from).toBeGreaterThan(-1);
    return AGENT_GUIDE.slice(
      from,
      AGENT_GUIDE.indexOf("\n## ", from + 1),
    ).replace(/\s+/g, " ");
  };

  it("sits before Scratch", () => {
    const at = AGENT_GUIDE.indexOf("\n## New project\n");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(AGENT_GUIDE.indexOf("\n## Scratch\n"));
  });

  it.each([
    "wait for a clear yes. Do nothing on disk before that yes",
    'mkdir "<parent>/<name>" && cd "<parent>/<name>" && git init && gitnexus analyze',
    "Never delete or reuse a folder that already exists",
    "never fall back to Scratch",
    "Add a project folder button",
    "with no note lookup",
    '`label: "main"`',
    "run `sleep 2` and call `jarvis_list` once more",
    "Mark the line `- [/]` only once the prompt is sent",
    'no develop branch, launch "main" again without `resume`, with the whole prompt and without the started-before line',
  ])("the section says %s", (text) =>
    expect(section("New project")).toContain(text),
  );

  it("makes the first commit and develop before the pipeline runs", () => {
    const text = section("New project");
    const order = [
      "this repo has no commit yet",
      "write the brief below to README.md",
      "create and switch to develop",
      "gitnexus analyze --index-only",
      "if it fails, say so and go on",
      "run the pipeline from step 1",
      "Brief: <the agreed brief>",
    ].map((needle) => text.indexOf(needle));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("is pointed at by the rules it changes", () => {
    const intro = AGENT_GUIDE.slice(0, AGENT_GUIDE.indexOf("\n## ")).replace(
      /\s+/g,
      " ",
    );
    expect(intro).toContain(
      "The one exception is the folder setup under New project.",
    );
    expect(intro).toContain(
      "(or to Scratch for a one-off that belongs to no project)",
    );
    expect(section("Scratch")).toContain(
      "A new tool, app or project is not Scratch either: it follows New project above.",
    );
    expect(section("Note lookup")).toContain(
      "The first task of a new project gets no lookup: see New project.",
    );
  });
});

describe("AGENT_GUIDE gives every build its own tab", () => {
  const flat = AGENT_GUIDE.replace(/\s+/g, " ");

  it("routes builds to a fresh tab and only planning to main", () => {
    for (const needle of [
      "Every build gets its own tab",
      "with `fresh: true`",
      "never to the main tab",
      "This rule overrides any older text that sends a build to the main tab.",
      "This task was started before: look for its spec in docs/superpowers/specs of the main folder and of each folder under its .worktrees (git worktree list names the main folder), and read it first.",
    ]) {
      expect(flat).toContain(needle);
    }
    for (const gone of [
      "routed to the project's main tab first",
      "launch is refused at the tab limit",
      "later builds would run on a cheaper one",
    ]) {
      expect(flat).not.toContain(gone);
    }
  });

  it("keeps page and report jobs on the main tab", () => {
    expect(flat).toContain(
      "Send that job to the project's main tab (or to Scratch for a one-off that belongs to no project)",
    );
  });

  it("gives a follow-up on main that changes code its own tab", () => {
    expect(flat).toContain(
      "never to a new one. When that session is main and the follow-up asks for a code change, it is a build: give it its own tab, with what main found in the prompt.",
    );
  });

  it("never resumes main for a code change", () => {
    expect(flat).toContain(
      "Never resume main for a code change: it is a build and gets its own tab, except the first task of a new project.",
    );
  });

  it("keeps a new project's first task and its follow-ups on main until it is merged", () => {
    expect(flat).toContain(
      "The one exception is the first task of a new project, with its follow-ups until it is merged; see New project.",
    );
    expect(flat).toContain("The new-project exception above applies here too.");
  });

  it("starts a fresh thread in its own tab and resumes one on main only when it ran there", () => {
    expect(flat).toContain(
      "sent with `jarvis_send`, `fresh: true` and a one-word `label`, with the thread text as the prompt.",
    );
    expect(flat).toContain("goes out the same way, with that `agent` too.");
    expect(flat).not.toContain("thread gets a fresh `jarvis_launch`");
    expect(flat).toContain(
      "This and a thread whose tab is `main` are exceptions to the rule that main is never resumed for a code change, because a conversation can only be resumed in the folder it ran in.",
    );
  });

  it("sends a merge entry when main is idle or not live, and marks it sent either way", () => {
    expect(flat).toContain("counts as idle) or not live, and the finish");
    const launch = flat.indexOf("merge prompt as `prompt` (answer a");
    const sent = flat.indexOf(
      "When the send or the launch has sent the prompt, append ` (sent)`",
    );
    expect(launch).toBeGreaterThan(-1);
    expect(sent).toBeGreaterThan(launch);
  });

  it("asks for a new task's details and says a failure in one sentence", () => {
    expect(flat).toContain(
      "call `jarvis_todo_details` with the workspace and the start of the task's text",
    );
    expect(flat).toContain('starts with "Task details failed:"');
    expect(flat).toContain(
      "it keeps the user's words. Do not ask for the details again.",
    );
    expect(flat).not.toContain("Send nothing again");
  });
});

describe("AGENT_GUIDE start order", () => {
  const flat = AGENT_GUIDE.replace(/\s+/g, " ");

  it("plans open tasks first, queues After: specs, and replays all unblocked entries", () => {
    for (const needle of [
      "Open tasks:",
      "To-do group:",
      "After: <label> |",
      "Order not started.",
      "A planning prompt never marks a line",
      "one for a merge",
      "until a send fails with an error that starts",
    ]) {
      expect(flat).toContain(needle);
    }
    expect(flat).not.toContain("Send one entry at most.");
  });

  it("clears a merged group's After: lines before it reads the queue", () => {
    const clear = flat.indexOf(
      "never `Ready to merge:`) and it matches an `After:` line of that workspace",
    );
    expect(clear).toBeGreaterThan(-1);
    expect(clear).toBeLessThan(
      flat.indexOf("Then check `QUEUE.md` in this folder."),
    );
  });

  it("matches a merge to a waiting group by its label, not only its tasks", () => {
    expect(flat).toContain(
      "It matches when its `feature/<label>` is the label on that line (an ending such as `-2` still counts, unless another group has that exact label), or when it clearly covers the tasks named there.",
    );
    expect(flat).toContain(
      "Task: <task subject; for a To-do group:, the first words of each task>",
    );
  });

  it("sends every group to its own tab and closes a side tab that only planned", () => {
    expect(flat).toContain("For each spec, in order:");
    expect(flat).toContain(
      "If the session that split is not main, close it with `jarvis_close` first; if that is refused, go on.",
    );
    expect(flat).toContain("matched by its title");
    expect(flat).toContain("names the tabs that hold the places");
    expect(flat).toContain(
      "When the user says to start the waiting groups, keep every `After:` line.",
    );
  });

  it("treats To-do tasks: as planning that ends in a split", () => {
    expect(flat).toContain(
      "Its finish is a `Split into` message, also when there is one spec.",
    );
  });

  it("follows the split paragraph even when the split reads as a question", () => {
    expect(flat).toContain('also when it comes with `ended: "question"`');
  });

  it("asks before it drops a group whose tab runs", () => {
    expect(flat).toContain(
      "keep the `After:` lines until it is closed or merged",
    );
  });

  it("drops a group without starting it, and starts what waited for it", () => {
    expect(flat).toContain(
      "When the user drops a group, remove its own entry from `QUEUE.md` if it has one, set its task lines back to `- [ ]` in `TODO.md`, and delete the `After:` lines that name it from the other entries.",
    );
    expect(flat).toContain(
      "In each case then send that workspace's entries that have no `After:` line",
    );
  });

  it("keeps one planning prompt per project and drops its stale lines", () => {
    expect(flat).toContain("still planning or one waits in `QUEUE.md`");
    expect(flat).toContain(
      "match a task line whose text changed by its title and put in the line as `TODO.md` has it now, and remove only tasks that are done, working or gone;",
    );
    expect(flat).not.toContain("lines that are no longer `- [ ]`");
  });

  it("marks a split's lines and never marks on a planning prompt in After a send succeeds", () => {
    const paragraphs = AGENT_GUIDE.split(/\n\n+/).map((p) =>
      p.replace(/\s+/g, " "),
    );
    const split = paragraphs.find((p) =>
      p.startsWith("When a finish message starts with `Split into`"),
    );
    expect(split).toBeDefined();
    const mark = split?.indexOf("Then mark every task line left `- [/]`") ?? -1;
    expect(mark).toBeGreaterThan(split?.indexOf("matched by its title") ?? -1);
    for (const needle of [
      "Leave out a task that is done or gone, and one that is `- [/]` in `TODO.md` while the message still has it as `- [ ]`: it was started on its own meanwhile.",
      "A task the message itself carries as `- [/]` stays in.",
      "A spec with no task left is not sent, and no `After:` line is written for its label.",
      "When no spec is left, say so in one sentence.",
    ]) {
      expect(split).toContain(needle);
    }
    expect(split).not.toContain("followUp: true");

    const afterSend = paragraphs.find((p) =>
      p.includes("After a send succeeds"),
    );
    expect(afterSend).toBeDefined();
    expect(afterSend).toContain("A planning prompt never marks a line");
  });
});
