import { afterEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseTodos } from "../../src/main/todos";
import {
  createProposalStore,
  proposalsPath,
  type ProposalStoreFs,
} from "../../src/main/todo-proposals";
import { TITLE_IN_TEXT } from "../../src/shared/task-text";
import type { TodoOpResult, TodoProposal } from "../../src/shared/types";

const DAY_MS = 86_400_000;
const BASE_TIME = new Date(2026, 11, 7, 10, 0, 0).getTime();

const dirs: string[] = [];
function makeDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jp-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const baseInput = (
  text: unknown,
  overrides: Partial<{
    workspaceId: string;
    workspace: string;
    tab: string;
  }> = {},
) => ({
  workspaceId: overrides.workspaceId ?? "w-jarvis",
  workspace: overrides.workspace ?? "JARVIS",
  tab: overrides.tab ?? "main",
  text,
  title: "Ring",
});

// one stored proposal, with `extra` over its fields
function fileWith(extra: object): string {
  const file = proposalsPath(makeDir());
  const saved = {
    id: "p-1",
    workspaceId: "w-jarvis",
    workspace: "JARVIS",
    tab: "main",
    text: "Fix drag",
    proposedAt: BASE_TIME,
    ...extra,
  };
  fs.writeFileSync(
    file,
    JSON.stringify({ proposals: [saved], rejected: [] }),
    "utf8",
  );
  return file;
}

describe("proposalsPath", () => {
  it("places jarvis-todo-proposals.json in userData", () => {
    expect(proposalsPath("/tmp/user")).toBe(
      path.join("/tmp/user", "jarvis-todo-proposals.json"),
    );
  });
});

describe("createProposalStore", () => {
  it("proposes and survives a reload", () => {
    const file = proposalsPath(makeDir());
    let clock = BASE_TIME;
    const store1 = createProposalStore(file, () => clock);
    expect(store1.list()).toEqual([]);

    const r = store1.propose(baseInput("  Fix \n drag  "), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.proposal).toMatchObject({
      workspaceId: "w-jarvis",
      workspace: "JARVIS",
      tab: "main",
      text: "Fix drag",
      proposedAt: BASE_TIME,
    });
    expect(r.proposal.id).toBeTruthy();

    clock += 1000;
    const store2 = createProposalStore(file, () => clock);
    expect(store2.list()).toEqual([r.proposal]);
  });

  it("keeps a chart across a reload", () => {
    const file = proposalsPath(makeDir());
    const chart = {
      title: "Drag",
      size: "low" as const,
      links: [
        {
          text: "Fix ring",
          kind: "waits" as const,
          direction: "after" as const,
          why: "base",
        },
      ],
    };
    createProposalStore(file, () => BASE_TIME).propose(
      { ...baseInput("Fix drag"), chart },
      [],
    );

    const [proposal] = createProposalStore(file, () => BASE_TIME).list();
    expect(proposal.chart).toEqual(chart);
  });

  it("drops a malformed chart on reload and keeps the proposal", () => {
    const file = proposalsPath(makeDir());
    const saved = {
      id: "p-1",
      workspaceId: "w-jarvis",
      workspace: "JARVIS",
      tab: "main",
      text: "Fix drag",
      proposedAt: BASE_TIME,
    };
    fs.writeFileSync(
      file,
      JSON.stringify({
        proposals: [{ ...saved, chart: { size: 3 } }],
        rejected: [],
      }),
      "utf8",
    );

    expect(createProposalStore(file, () => BASE_TIME).list()).toStrictEqual([
      saved,
    ]);
  });

  it("keeps the title across a reload", () => {
    const file = proposalsPath(makeDir());
    createProposalStore(file, () => BASE_TIME).propose(
      baseInput("Fix drag"),
      [],
    );
    expect(createProposalStore(file, () => BASE_TIME).list()[0].title).toBe(
      "Ring",
    );
  });

  it("on load takes a valid title, else a valid chart title, else none, and keeps the proposal", () => {
    const chart = (title: string) => ({ title, size: "low", links: [] });
    const loaded = (p: object) =>
      createProposalStore(fileWith(p), () => BASE_TIME).list()[0];
    expect(loaded({ title: "New", chart: chart("Old") }).title).toBe("New");
    expect(loaded({ chart: chart("Old") }).title).toBe("Old");
    expect(loaded({ title: 5, chart: chart("a*b") })).toMatchObject({
      text: "Fix drag",
    });
    expect(loaded({ title: 5, chart: chart("a*b") }).title).toBeUndefined();
    expect(loaded({}).title).toBeUndefined();
  });

  it("refuses text that starts with a title", () => {
    const store = createProposalStore(
      proposalsPath(makeDir()),
      () => BASE_TIME,
    );
    expect(store.propose(baseInput("**T** a"), [])).toEqual({
      ok: false,
      error: TITLE_IN_TEXT,
    });
  });

  it("refuses non-string, empty and over-long text", () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);

    expect(store.propose(baseInput(3), [])).toEqual({
      ok: false,
      error: "text must be a string",
    });
    expect(store.propose(baseInput("  \n\t "), [])).toEqual({
      ok: false,
      error: "empty task",
    });
    expect(store.propose(baseInput("x".repeat(1001)), [])).toEqual({
      ok: false,
      error: "task text is over 1000 characters",
    });
    const ok = store.propose(baseInput("x".repeat(1000)), []);
    expect(ok.ok).toBe(true);
    expect(store.list()).toHaveLength(1);
  });

  it("refuses a trailing @word or date", () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const err = {
      ok: false,
      error: "leave out the @project and the date; the app adds them",
    };

    expect(store.propose(baseInput("Fix drag @JARVIS"), [])).toEqual(err);
    expect(store.propose(baseInput("Fix drag 2026-12-07"), [])).toEqual(err);
    expect(store.propose(baseInput("@JARVIS"), [])).toEqual(err);
    expect(store.propose(baseInput("2026-12-07"), [])).toEqual(err);
    expect(store.propose(baseInput("Fix @mention handling"), []).ok).toBe(true);
  });

  it("refuses a duplicate of an open TODO.md task, case-insensitively", () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const todos = parseTodos(
      "- [ ] Fix drag @jarvis 2026-12-01\n- [/] Polish ring @my-app 2026-12-02\n",
    ).todos;

    const r1 = store.propose(
      baseInput("fix  DRAG", { workspace: "JARVIS" }),
      todos,
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) {
      expect(r1.error).toBe(
        "already on the list: - [ ] Fix drag @jarvis 2026-12-01",
      );
    }

    const r2 = store.propose(
      baseInput("polish ring", { workspace: "My App" }),
      todos,
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.error).toBe(
        "already on the list: - [/] Polish ring @my-app 2026-12-02",
      );
    }
  });

  it("a done task or another project's is not a duplicate", () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const todos = parseTodos(
      "- [x] Fix drag @JARVIS 2026-12-01\n- [ ] Fix drag @Other 2026-12-01\n- [ ] Fix drag 2026-12-01\n",
    ).todos;

    expect(
      store.propose(baseInput("Fix drag", { workspace: "JARVIS" }), todos).ok,
    ).toBe(true);
  });

  it("the same text proposed twice is refused the second time", () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);

    expect(store.propose(baseInput("Add dark mode"), []).ok).toBe(true);
    expect(store.propose(baseInput("  add  DARK mode "), [])).toEqual({
      ok: false,
      error: "already proposed",
    });
    // Another project may still propose the same text
    expect(
      store.propose(baseInput("Add dark mode", { workspace: "Other" }), []).ok,
    ).toBe(true);
  });

  it("a rejected task is refused for 14 days, then allowed on the same store", () => {
    const file = proposalsPath(makeDir());
    let clock = BASE_TIME;
    const store = createProposalStore(file, () => clock);

    const first = store.propose(baseInput("Add dark mode"), []);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(store.reject(first.proposal.id)).toEqual({ ok: true });
    expect(store.list()).toEqual([]);

    const refused = store.propose(baseInput("add  DARK  mode"), []);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error).toMatch(
        /^the user rejected this task on 2026-12-07$/,
      );
    }

    clock += 14 * DAY_MS - 1;
    expect(store.propose(baseInput("Add dark mode"), []).ok).toBe(false);

    clock += 2; // 14 days + 1 ms past rejection
    const allowed = store.propose(baseInput("Add dark mode"), []);
    expect(allowed.ok).toBe(true);

    // Expired rejected entry is dropped from the file on write
    const persisted = JSON.parse(fs.readFileSync(file, "utf8")) as {
      proposals: TodoProposal[];
      rejected: unknown[];
    };
    expect(persisted.rejected).toEqual([]);
  });

  it("the 21st proposal is refused", () => {
    const file = proposalsPath(makeDir());
    let clock = BASE_TIME;
    const store = createProposalStore(file, () => clock++);

    for (let i = 1; i <= 20; i++) {
      expect(store.propose(baseInput(`Task ${i}`), []).ok).toBe(true);
    }
    expect(store.propose(baseInput("Task 21"), [])).toEqual({
      ok: false,
      error: "20 proposals are already waiting",
    });
    expect(store.list()).toHaveLength(20);
  });

  it("a broken file is moved aside and the store starts empty", () => {
    const dir = makeDir();
    const file = proposalsPath(dir);
    fs.writeFileSync(file, "{not json", "utf8");

    const store = createProposalStore(file, () => BASE_TIME);
    expect(store.list()).toEqual([]);

    const brokenFiles = fs
      .readdirSync(dir)
      .filter((n) => /^jarvis-todo-proposals\.broken-\d+\.json$/.test(n));
    expect(brokenFiles).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, brokenFiles[0]), "utf8")).toBe(
      "{not json",
    );

    const r = store.propose(baseInput("Fresh task"), []);
    expect(r.ok).toBe(true);
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as {
      proposals: TodoProposal[];
      rejected: unknown[];
    };
    expect(saved.proposals).toHaveLength(1);
    expect(saved.proposals[0].text).toBe("Fresh task");
  });

  it("moves aside valid JSON with wrong root shape and drops malformed records", () => {
    const dir1 = makeDir();
    const file1 = proposalsPath(dir1);
    fs.writeFileSync(file1, JSON.stringify({ proposals: [] }), "utf8");
    const store1 = createProposalStore(file1, () => BASE_TIME);
    expect(store1.list()).toEqual([]);
    expect(
      fs
        .readdirSync(dir1)
        .filter((n) => /^jarvis-todo-proposals\.broken-\d+\.json$/.test(n)),
    ).toHaveLength(1);

    const dir2 = makeDir();
    const file2 = proposalsPath(dir2);
    fs.writeFileSync(
      file2,
      JSON.stringify({
        proposals: [
          {
            id: "ok-2",
            workspaceId: "w",
            workspace: "JARVIS",
            tab: "main",
            text: "Newer",
            proposedAt: BASE_TIME + 500,
          },
          { id: 123, text: "bad" },
          {
            id: "ok-1",
            workspaceId: "w",
            workspace: "JARVIS",
            tab: "main",
            text: "Older",
            proposedAt: BASE_TIME,
          },
        ],
        rejected: [
          { project: "jarvis", text: "nope", rejectedAt: BASE_TIME },
          { project: 42 },
        ],
      }),
      "utf8",
    );
    const store2 = createProposalStore(file2, () => BASE_TIME);
    expect(store2.list().map((p) => p.id)).toEqual(["ok-1", "ok-2"]);
    expect(store2.propose(baseInput("nope"), []).ok).toBe(false);
  });

  it("when the file cannot be moved aside the store refuses and never writes", () => {
    const file = proposalsPath(makeDir());
    const writeSpy = vi.fn();
    const fsImpl: ProposalStoreFs = {
      readFileSync: () => "{not json",
      writeFileSync: writeSpy,
      renameSync: () => {
        throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      },
      rmSync: vi.fn(),
    };

    const store = createProposalStore(file, () => BASE_TIME, fsImpl);
    expect(store.list()).toEqual([]);
    expect(store.propose(baseInput("Fix bug"), [])).toEqual({
      ok: false,
      error: "the proposal file cannot be read; restart JARVIS",
    });
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it("a failed save is not acknowledged", () => {
    const dir = makeDir();
    const file = proposalsPath(dir);
    let failWrite = true;
    let failRename = false;
    const fsImpl: ProposalStoreFs = {
      readFileSync: (p, enc) => fs.readFileSync(p, enc),
      writeFileSync: (p, data, enc) => {
        if (failWrite) throw new Error("disk full");
        fs.writeFileSync(p, data, enc);
      },
      renameSync: (a, b) => {
        if (failRename) throw new Error("rename failed");
        fs.renameSync(a, b);
      },
      rmSync: (p, opts) => fs.rmSync(p, opts),
    };

    const store = createProposalStore(file, () => BASE_TIME, fsImpl);
    expect(store.propose(baseInput("Fix bug"), [])).toEqual({
      ok: false,
      error: "could not save the proposals file",
    });
    expect(store.list()).toEqual([]);

    // Rename failure removes the written temp file and rolls back
    failWrite = false;
    failRename = true;
    expect(store.propose(baseInput("Fix bug"), [])).toEqual({
      ok: false,
      error: "could not save the proposals file",
    });
    expect(store.list()).toEqual([]);
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);

    // Now allow propose to save, then fail on reject: reject rolls back too
    failRename = false;
    const added = store.propose(baseInput("Fix bug"), []);
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    failWrite = true;
    expect(store.reject(added.proposal.id)).toEqual({
      ok: false,
      error: "could not save the proposals file",
    });
    expect(store.list()).toEqual([added.proposal]);
    expect(fs.readdirSync(dir).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("accept and reject refuse an unknown id", async () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const add = vi.fn(async () => ({ ok: true as const }));
    expect(await store.accept("missing", add)).toEqual({
      ok: false,
      error: "already answered",
    });
    expect(add).not.toHaveBeenCalled();
    expect(store.reject("missing")).toEqual({
      ok: false,
      error: "already answered",
    });
  });

  it("accept adds and removes", async () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const r = store.propose(baseInput("Ship feature"), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    const added: TodoProposal[] = [];
    const res = await store.accept(r.proposal.id, async (p) => {
      added.push(p);
      return { ok: true };
    });
    expect(res).toEqual({ ok: true });
    expect(added).toEqual([r.proposal]);
    expect(store.list()).toEqual([]);
    expect(createProposalStore(file, () => BASE_TIME).list()).toEqual([]);
  });

  it("a refused add releases the claim and keeps the proposal", async () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const r = store.propose(baseInput("Ship feature"), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    const first = await store.accept(r.proposal.id, async () => ({
      ok: false,
      error: "duplicate",
    }));
    expect(first).toEqual({ ok: false, error: "duplicate" });
    expect(store.list()).toEqual([r.proposal]);

    const second = await store.accept(r.proposal.id, async () => ({
      ok: true,
    }));
    expect(second).toEqual({ ok: true });
    expect(store.list()).toEqual([]);
  });

  it("a thrown add releases the claim", async () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const r = store.propose(baseInput("Ship feature"), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    const add = vi
      .fn<(p: TodoProposal) => Promise<TodoOpResult>>()
      .mockRejectedValueOnce(new Error("IO busy"))
      .mockResolvedValueOnce({ ok: true });

    expect(await store.accept(r.proposal.id, add)).toEqual({
      ok: false,
      error: "IO busy",
    });
    expect(store.list()).toEqual([r.proposal]);

    expect(await store.accept(r.proposal.id, add)).toEqual({ ok: true });
    expect(add).toHaveBeenCalledTimes(2);
    expect(store.list()).toEqual([]);
  });

  it("a second answer for the same id is refused while the first is in flight", async () => {
    const file = proposalsPath(makeDir());
    const store = createProposalStore(file, () => BASE_TIME);
    const r = store.propose(baseInput("Ship feature"), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    let resolveAdd!: (res: TodoOpResult) => void;
    const add = vi.fn(
      () =>
        new Promise<TodoOpResult>((resolve) => {
          resolveAdd = resolve;
        }),
    );

    const pending = store.accept(r.proposal.id, add);
    // Still listed while in flight
    expect(store.list()).toEqual([r.proposal]);
    expect(await store.accept(r.proposal.id, add)).toEqual({
      ok: false,
      error: "already answered",
    });
    expect(store.reject(r.proposal.id)).toEqual({
      ok: false,
      error: "already answered",
    });
    expect(add).toHaveBeenCalledTimes(1);

    resolveAdd({ ok: true });
    expect(await pending).toEqual({ ok: true });
    expect(store.list()).toEqual([]);
  });

  it("accept logs and still succeeds if saving the removal fails after add landed", async () => {
    const file = proposalsPath(makeDir());
    let failWrite = false;
    const fsImpl: ProposalStoreFs = {
      readFileSync: (p, enc) => fs.readFileSync(p, enc),
      writeFileSync: (p, data, enc) => {
        if (failWrite) throw new Error("read-only");
        fs.writeFileSync(p, data, enc);
      },
      renameSync: (a, b) => fs.renameSync(a, b),
      rmSync: (p, opts) => fs.rmSync(p, opts),
    };

    const store = createProposalStore(file, () => BASE_TIME, fsImpl);
    const r = store.propose(baseInput("Ship feature"), []);
    expect(r.ok).toBe(true);
    if (!r.ok) return;

    const errSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    failWrite = true;
    const res = await store.accept(r.proposal.id, async () => ({ ok: true }));
    expect(res).toEqual({ ok: true });
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();

    // Removed from current memory, comes back after restart
    expect(store.list()).toEqual([]);
    expect(createProposalStore(file, () => BASE_TIME).list()).toEqual([
      r.proposal,
    ]);
  });
});
