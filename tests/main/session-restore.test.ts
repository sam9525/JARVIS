import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import {
  RESUME_WINDOW_MS,
  SESSIONS_VERSION,
  closedRecently,
  isFailedResume,
  readSavedSessions,
  savedSessionOf,
  sessionsToResume,
  writeSavedSessions,
} from "../../src/main/session-restore";
import { LAUNCH_SETTLE_DEADLINE_MS } from "../../src/main/main-agent";
import type { Pipeline } from "../../src/shared/types";

const SID = "0b5e6c1a-7f3d-4e2b-9a8c-1d2e3f4a5b6c";
const NOW = 1_800_000_000_000;
// a folder that exists, standing in for every workspace root
const ROOT = os.tmpdir();
const MISSING = path.join(ROOT, "jarvis-no-such-folder-9f2c");
const rootOf = (id: string) => (id === "gone" ? undefined : ROOT);
const resumed = { repo: { sessionId: SID, label: "main", cwd: ROOT } };
const saved = (closedAt: number) => ({ closedAt, sessions: resumed });

describe("savedSessionOf", () => {
  const info = {
    key: "k",
    workspaceId: "w",
    label: "spec",
    cwd: "D:/p",
    worktree: true,
    agent: "codex" as const,
  };

  it("is null for a read-only review peer", () => {
    expect(
      savedSessionOf({ ...info, readOnly: true, peerOf: "main" }, SID),
    ).toBeNull();
  });

  it("records a tab with its agent", () => {
    expect(savedSessionOf(info, SID)).toEqual({
      sessionId: SID,
      label: "spec",
      cwd: "D:/p",
      agent: "codex",
    });
  });

  it("records a Claude model and no agent key", () => {
    const out = savedSessionOf(
      { ...info, agent: undefined, model: "opus" },
      SID,
    );
    expect(out).toEqual({
      sessionId: SID,
      label: "spec",
      cwd: "D:/p",
      model: "opus",
    });
    expect(out).not.toHaveProperty("agent");
  });

  it("is null without info or a session id", () => {
    expect(savedSessionOf(undefined, SID)).toBeNull();
    expect(savedSessionOf(info, undefined)).toBeNull();
    expect(savedSessionOf(info, "")).toBeNull();
  });
});

describe("closedRecently", () => {
  it("is true from the close up to the window itself", () => {
    expect(closedRecently(saved(NOW), NOW)).toBe(true);
    expect(closedRecently(saved(NOW - RESUME_WINDOW_MS), NOW)).toBe(true);
  });

  it("is false past the window, in the future or with no close time", () => {
    expect(closedRecently(saved(NOW - RESUME_WINDOW_MS - 1), NOW)).toBe(false);
    expect(closedRecently(saved(NOW + 1), NOW)).toBe(false);
    expect(closedRecently(null, NOW)).toBe(false);
    expect(closedRecently({ closedAt: "x" }, NOW)).toBe(false);
  });
});

describe("sessionsToResume", () => {
  const rows = {
    a: { sessionId: SID, label: "1", cwd: ROOT },
    b: { sessionId: SID, label: "2", cwd: ROOT, agent: "codex" },
    c: { sessionId: SID, label: "3", cwd: ROOT, agent: "antigravity" },
  };

  it("an old-format file restores no Codex or Antigravity row", () => {
    const out = sessionsToResume(
      { closedAt: NOW, sessions: rows },
      NOW,
      rootOf,
    );
    expect(Object.keys(out)).toEqual(["a"]);
  });

  it("a current file restores every agent", () => {
    const out = sessionsToResume(
      { version: SESSIONS_VERSION, closedAt: NOW, sessions: rows },
      NOW,
      rootOf,
    );
    expect(Object.keys(out)).toEqual(["a", "b", "c"]);
  });

  it("keeps a Codex row through a write and a read", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "jarvis-sess-"));
    writeSavedSessions(dir, { b: rows.b as never }, NOW);
    const out = sessionsToResume(await readSavedSessions(dir), NOW, rootOf);
    expect(Object.keys(out)).toEqual(["b"]);
  });

  it("resumes inside the window, up to the hour itself", () => {
    expect(sessionsToResume(saved(NOW - 5 * 60_000), NOW, rootOf)).toEqual(
      resumed,
    );
    expect(
      sessionsToResume(saved(NOW - RESUME_WINDOW_MS), NOW, rootOf),
    ).toEqual(resumed);
  });

  it("starts fresh just outside the window", () => {
    expect(
      sessionsToResume(saved(NOW - RESUME_WINDOW_MS - 1), NOW, rootOf),
    ).toEqual({});
  });

  it("starts fresh with no stored state", () => {
    expect(sessionsToResume(null, NOW, rootOf)).toEqual({});
    expect(sessionsToResume({ sessions: resumed }, NOW, rootOf)).toEqual({});
  });

  it("does not trust a close time in the future", () => {
    expect(sessionsToResume(saved(NOW + 60_000), NOW, rootOf)).toEqual({});
  });

  it("drops an id that is not a UUID", () => {
    const entry = (sessionId: unknown) => ({
      sessionId,
      label: "1",
      cwd: ROOT,
    });
    const s = {
      closedAt: NOW,
      sessions: { a: entry("x & calc"), b: entry(SID), c: entry(3) },
    };
    expect(sessionsToResume(s, NOW, rootOf)).toEqual({ b: entry(SID) });
  });

  it("round-trips a worktree session under its own key", () => {
    const s = {
      closedAt: NOW,
      sessions: { "d:/r#2": { sessionId: SID, label: "2", cwd: ROOT } },
    };
    expect(sessionsToResume(s, NOW, rootOf)).toEqual(s.sessions);
  });

  it("round-trips a Codex session with its agent", () => {
    const s = {
      version: SESSIONS_VERSION,
      closedAt: NOW,
      sessions: {
        "d:/r#3": { sessionId: SID, label: "3", cwd: ROOT, agent: "codex" },
      },
    };
    expect(sessionsToResume(s, NOW, rootOf)).toEqual(s.sessions);
  });

  it("reads an entry without an agent with no agent field", () => {
    const out = sessionsToResume(saved(NOW), NOW, rootOf);
    expect(out.repo).toEqual({ sessionId: SID, label: "main", cwd: ROOT });
    expect("agent" in out.repo).toBe(false);
  });

  it("reads an old workspace → session id entry as that workspace's main session", () => {
    const s = { closedAt: NOW, sessions: { "d:/r": SID, gone: SID } };
    expect(sessionsToResume(s, NOW, rootOf)).toEqual({
      "d:/r": { sessionId: SID, label: "main", cwd: ROOT },
    });
  });

  it("drops a session whose folder no longer exists", () => {
    const s = {
      closedAt: NOW,
      sessions: {
        "d:/r#1": { sessionId: SID, label: "1", cwd: MISSING },
        "d:/r#2": { sessionId: SID, label: "2" },
      },
    };
    expect(sessionsToResume(s, NOW, rootOf)).toEqual({});
  });
});

describe("isFailedResume", () => {
  it("reads a silent non-zero exit inside the window as a failed resume", () => {
    expect(isFailedResume("starting", 1, 100)).toBe(true);
  });
  it("leaves a clean exit alone", () => {
    expect(isFailedResume("starting", 0, 100)).toBe(false);
  });
  it("leaves a session that sent a hook alone", () => {
    expect(isFailedResume("ready", 1, 100)).toBe(false);
    expect(isFailedResume("used", 1, 100)).toBe(false);
  });
  it("leaves an exit after the window alone", () => {
    expect(isFailedResume("starting", 1, LAUNCH_SETTLE_DEADLINE_MS)).toBe(
      false,
    );
  });
});

describe("a saved session's model", () => {
  const sessionWith = (model: unknown) => ({
    closedAt: NOW,
    sessions: {
      "d:/r#2": { sessionId: SID, label: "2", cwd: ROOT, model },
    },
  });

  it("round-trips a listed Claude model", () => {
    expect(sessionsToResume(sessionWith("sonnet"), NOW, rootOf)).toEqual({
      "d:/r#2": { sessionId: SID, label: "2", cwd: ROOT, model: "sonnet" },
    });
  });

  it("drops a model that is not a listed alias", () => {
    const out = sessionsToResume(sessionWith("claude-x --evil"), NOW, rootOf);
    expect("model" in out["d:/r#2"]).toBe(false);
  });

  it("reads an old entry without a model with no model field", () => {
    const out = sessionsToResume(saved(NOW), NOW, rootOf);
    expect("model" in out.repo).toBe(false);
  });
});

describe("a saved session's pipeline row", () => {
  const info = {
    key: "k",
    workspaceId: "w",
    label: "2",
    cwd: ROOT,
    worktree: false,
  };
  const pipeline = {
    step: "build" as const,
    from: "spec" as const,
    ts: NOW,
    buildStartedAt: NOW - 1000,
    plan: "docs/superpowers/plans/a.md",
    planLocked: true,
  };
  const row: Pipeline = {
    ...pipeline,
    sessionKey: "k",
    workspaceId: "w",
    sessionId: SID,
    build: { done: 1, total: 2 },
  };
  const resume = (saved: unknown) =>
    sessionsToResume(
      {
        closedAt: NOW,
        sessions: {
          k: { sessionId: SID, label: "2", cwd: ROOT, pipeline: saved },
        },
      },
      NOW,
      rootOf,
    ).k;

  it("saves the pipeline row of the same session", () => {
    expect(savedSessionOf(info, SID, row)?.pipeline).toStrictEqual(pipeline);
  });

  it("leaves out the row of another session", () => {
    const out = savedSessionOf(info, SID, { ...row, sessionId: "other" });
    expect(out).not.toHaveProperty("pipeline");
  });

  it("round-trips a pipeline row", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "jarvis-sessions-"));
    const entry = savedSessionOf(info, SID, row);
    writeSavedSessions(dir, entry ? { k: entry } : {}, NOW);
    const out = sessionsToResume(await readSavedSessions(dir), NOW, rootOf);
    expect(out.k.pipeline).toStrictEqual(pipeline);
  });

  it("copies only the known fields", () => {
    const out = resume({ ...pipeline, build: { done: 1, total: 2 } });
    expect(out.pipeline).toStrictEqual(pipeline);
  });

  const build = { step: "build", from: "build", ts: 1 };
  it.each([
    "x",
    null,
    { step: "nope", from: "spec", ts: 1 },
    { ...build, from: "nope" },
    { ...build, ts: "1" },
    { ...build, plan: 5 },
    { ...build, buildStartedAt: "1" },
    { ...build, planLocked: "yes" },
  ])("drops a malformed pipeline and keeps the session: %j", (bad) => {
    const out = resume(bad);
    expect(out.sessionId).toBe(SID);
    expect(out).not.toHaveProperty("pipeline");
  });
});

describe("a saved session's review", () => {
  const info = {
    key: "k",
    workspaceId: "w",
    label: "2",
    cwd: ROOT,
    worktree: false,
  };
  const review = { reads: ["src/a.ts"], checks: "Try it" };

  it("saves a tab's reads", () => {
    expect(savedSessionOf(info, SID, undefined, review)?.review).toStrictEqual(
      review,
    );
  });

  it("brings the reads back", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "jarvis-sessions-"));
    const entry = savedSessionOf(info, SID, undefined, review);
    writeSavedSessions(dir, entry ? { k: entry } : {}, NOW);
    const out = sessionsToResume(await readSavedSessions(dir), NOW, rootOf);
    expect(out.k.review).toStrictEqual(review);
  });

  it.each([
    { reads: "x", checks: "" },
    { reads: [1], checks: "" },
    { reads: [] },
    null,
  ])("drops a malformed review and keeps the session: %j", (bad) => {
    const out = sessionsToResume(
      {
        closedAt: NOW,
        sessions: {
          k: { sessionId: SID, label: "2", cwd: ROOT, review: bad },
        },
      },
      NOW,
      rootOf,
    ).k;
    expect(out.sessionId).toBe(SID);
    expect(out).not.toHaveProperty("review");
  });
});
