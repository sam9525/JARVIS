import { describe, expect, it } from "vitest";
import {
  cardTab,
  homeTabs,
  peerName,
  peersOf,
  pickTab,
  projectTabs,
  pruneSelections,
} from "../../src/renderer/terminal/session-tabs";
import type {
  SessionStatus,
  Workspace,
  WorkspaceStatus,
} from "../../src/shared/types";

const SELF: Workspace = {
  id: "self",
  name: "Main agent",
  rootPath: "/u/main-agent",
  kind: "vault",
  sourceId: "unknown",
  isSelf: true,
};
const SCRATCH: Workspace = {
  id: "scr",
  name: "Scratch",
  rootPath: "/u/scratch",
  kind: "vault",
  sourceId: "unknown",
  isScratch: true,
};
const REPO: Workspace = {
  id: "repo",
  name: "Repo",
  rootPath: "/r",
  kind: "code",
  sourceId: "gitnexus",
};

const session = (
  key: string,
  label: string,
  extra: Partial<SessionStatus> = {},
): SessionStatus => ({
  key,
  label,
  kind: "idle",
  live: true,
  call: "",
  since: 0,
  worktree: false,
  ...extra,
});

const row = (
  workspaceId: string,
  sessions: SessionStatus[],
): WorkspaceStatus => ({
  workspaceId,
  kind: "idle",
  call: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions,
});

describe("homeTabs", () => {
  it("is the main agent alone while scratch has no live session", () => {
    const tabs = homeTabs(SELF, SCRATCH, [
      row("self", [session("self", "main", { kind: "working" })]),
      row("scr", [session("scr", "main", { live: false, kind: "none" })]),
    ]);
    expect(tabs.map((t) => t.label)).toEqual(["MAIN"]);
    expect(tabs[0]).toMatchObject({
      key: "self",
      workspaceId: "self",
      kind: "working",
      main: true,
    });
  });

  it("names a single live scratch session SCRATCH", () => {
    const tabs = homeTabs(SELF, SCRATCH, [row("scr", [session("scr#1", "1")])]);
    expect(tabs.map((t) => t.label)).toEqual(["MAIN", "SCRATCH"]);
    expect(tabs[1]).toMatchObject({ key: "scr#1", workspaceId: "scr" });
    expect(tabs[1].main).toBeFalsy();
  });

  it("numbers several by position, not by label", () => {
    const tabs = homeTabs(SELF, SCRATCH, [
      row("scr", [
        session("scr#2", "2"),
        session("scr#3", "3", { live: false }),
        session("scr#5", "5"),
      ]),
    ]);
    expect(tabs.map((t) => t.label)).toEqual([
      "MAIN",
      "SCRATCH 1",
      "SCRATCH 2",
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["self", "scr#2", "scr#5"]);
  });

  it("keeps a crashed scratch session's tab", () => {
    const tabs = homeTabs(SELF, SCRATCH, [
      row("scr", [session("scr#1", "1", { live: false, kind: "crashed" })]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["self", "scr#1"]);
  });

  it("works without a scratch workspace", () => {
    expect(homeTabs(SELF, undefined, []).map((t) => t.label)).toEqual(["MAIN"]);
  });
});

describe("projectTabs", () => {
  it("keeps a crashed session's tab and drops a cleanly ended one", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo#1", "1", { live: false, kind: "crashed" }),
        session("repo#2", "2", { live: false, kind: "none" }),
      ]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["repo", "repo#1"]);
  });

  it("is the single main tab while nothing is live", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [session("repo", "main", { live: false, kind: "crashed" })]),
    ]);
    expect(tabs).toEqual([
      {
        key: "repo",
        label: "main",
        kind: "crashed",
        workspaceId: "repo",
        main: true,
      },
    ]);
    expect(projectTabs(REPO, []).map((t) => t.key)).toEqual(["repo"]);
  });

  it("lists the live sessions by label", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#1", "1", { worktree: true, kind: "working" }),
        session("repo#2", "2", { live: false }),
      ]),
    ]);
    expect(tabs.map((t) => [t.key, t.label, t.kind])).toEqual([
      ["repo", "main", "idle"],
      ["repo#1", "1", "working"],
    ]);
  });

  it("labels a tab with its topic", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#first", "first", { topic: "review" }),
        session("repo#second", "second"),
      ]),
    ]);
    expect(tabs.map((t) => t.label)).toEqual(["main", "review", "second"]);
  });

  it("keeps the main tab even when only other sessions are live", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main", { live: false, kind: "none" }),
        session("repo#1", "1", { worktree: true }),
      ]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual(["repo", "repo#1"]);
  });

  it("hints a worktree session as a worktree", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#1", "1", { worktree: true }),
      ]),
    ]);
    expect(tabs[1].hint).toBe("worktree");
  });

  it("hints a shared folder on a code session without a worktree", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [session("repo", "main"), session("repo#1", "1")]),
    ]);
    expect(tabs[0].hint).toBeUndefined();
    expect(tabs[1].hint).toBe("shared folder");
    const vault = { ...REPO, id: "v", kind: "vault" as const };
    expect(
      projectTabs(vault, [row("v", [session("v#1", "1")])])[1].hint,
    ).toBeUndefined();
  });

  it("marks a peer with its parent's key and puts it right after the parent", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#second", "second"),
        session("repo#third", "third"),
        session("repo#second-review-codex", "second-review-codex", {
          peerOf: "repo#second",
          agent: "codex",
        }),
      ]),
    ]);
    expect(tabs.map((t) => t.key)).toEqual([
      "repo",
      "repo#second",
      "repo#second-review-codex",
      "repo#third",
    ]);
    expect(tabs[2]).toMatchObject({
      parent: "repo#second",
      label: "review-codex",
      agent: "codex",
    });
    expect(tabs[2]).not.toHaveProperty("hint");
  });

  it("shows a peer whose parent is not a tab as a top-level tab", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#x-review-agy", "x-review-agy", { peerOf: "repo#gone" }),
      ]),
    ]);
    expect(tabs.find((t) => t.key === "repo#x-review-agy")).not.toHaveProperty(
      "parent",
    );
  });

  it("marks a peer done once its turn finished", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#a", "a"),
        session("repo#a-p", "a-p", {
          peerOf: "repo#a",
          kind: "idle",
          ended: "finished",
        }),
      ]),
    ]);
    expect(tabs[2].done).toBe(true);
    expect(tabs[1]).not.toHaveProperty("done");
  });
});

describe("a peer's error", () => {
  it("carries a failed peer's error", () => {
    const error = "usage_limit: 4:32 PM";
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#a", "a"),
        session("repo#a-p1", "a-p1", {
          peerOf: "repo#a",
          ended: "failed",
          error,
        }),
        session("repo#a-p2", "a-p2", {
          peerOf: "repo#a",
          ended: "finished",
        }),
      ]),
    ]);
    expect(tabs[2].error).toBe(error);
    expect(tabs[3]).not.toHaveProperty("error");
  });
});

describe("peerName", () => {
  it("drops the parent's label", () =>
    expect(peerName("second-review-codex", "second")).toBe("review-codex"));
  it("drops a parent label that was cut to fit", () =>
    expect(peerName("peer-subt-review-codex", "peer-subtabs-x")).toBe(
      "review-codex",
    ));
  it("keeps the whole label when no part of the parent leads it", () =>
    expect(peerName("spec", "second")).toBe("spec"));
});

describe("peersOf", () => {
  const tabs = projectTabs(REPO, [
    row("repo", [
      session("repo", "main"),
      session("repo#a", "a"),
      session("repo#a-p1", "a-p1", { peerOf: "repo#a" }),
      session("repo#a-p2", "a-p2", { peerOf: "repo#a" }),
      session("repo#b", "b"),
      session("repo#b-p", "b-p", { peerOf: "repo#b" }),
    ]),
  ]);
  it("lists the selected parent's peers", () =>
    expect(peersOf(tabs, "repo#a").map((t) => t.key)).toEqual([
      "repo#a-p1",
      "repo#a-p2",
    ]));
  it("lists the siblings when a peer is selected", () =>
    expect(peersOf(tabs, "repo#a-p2").map((t) => t.key)).toEqual([
      "repo#a-p1",
      "repo#a-p2",
    ]));
  it("is empty for a tab with no peers", () =>
    expect(peersOf(tabs, "repo")).toEqual([]));
});

describe("pickTab", () => {
  const tabs = projectTabs(REPO, [
    row("repo", [session("repo", "main"), session("repo#1", "1")]),
  ]);

  it("keeps a selection that is still a tab", () => {
    expect(pickTab(tabs, "repo#1").key).toBe("repo#1");
  });

  it("falls back to the first tab when the selected session ended", () => {
    expect(pickTab(tabs, "repo#9").key).toBe("repo");
    expect(pickTab(tabs, undefined).key).toBe("repo");
  });
});

describe("cardTab", () => {
  const tabs = (sessions: SessionStatus[]) =>
    projectTabs(REPO, [row("repo", sessions)]);

  it("shows the only working session when nothing is selected", () => {
    const t = tabs([
      session("repo", "main"),
      session("repo#1", "1", { kind: "working" }),
    ]);
    expect(cardTab(t, undefined).key).toBe("repo#1");
  });

  it("puts asking and blocked ahead of working", () => {
    const t = tabs([
      session("repo", "main", { kind: "working" }),
      session("repo#1", "1", { kind: "working" }),
      session("repo#2", "2", { kind: "blocked" }),
    ]);
    expect(cardTab(t, undefined).key).toBe("repo#2");
    const asking = tabs([
      session("repo", "main", { kind: "working" }),
      session("repo#1", "1", { kind: "asking" }),
    ]);
    expect(cardTab(asking, undefined).key).toBe("repo#1");
  });

  it("keeps main on a tie, and over a stopped main's idle siblings", () => {
    const t = tabs([
      session("repo", "main", { kind: "working" }),
      session("repo#1", "1", { kind: "working" }),
    ]);
    expect(cardTab(t, undefined).key).toBe("repo");
    const stopped = tabs([
      session("repo", "main", { kind: "none", live: false }),
      session("repo#1", "1"),
    ]);
    expect(cardTab(stopped, undefined).key).toBe("repo");
  });

  it("lets an explicit selection win", () => {
    const t = tabs([
      session("repo", "main"),
      session("repo#1", "1", { kind: "working" }),
    ]);
    expect(cardTab(t, "repo").key).toBe("repo");
  });

  it("ignores a selection that is no longer a tab", () => {
    const t = tabs([
      session("repo", "main"),
      session("repo#1", "1", { kind: "working" }),
    ]);
    expect(cardTab(t, "repo#9").key).toBe("repo#1");
  });
});

describe("pruneSelections", () => {
  const withOne = projectTabs(REPO, [
    row("repo", [session("repo", "main"), session("repo#1", "1")]),
  ]);
  const oneEnded = projectTabs(REPO, [
    row("repo", [
      session("repo", "main"),
      session("repo#1", "1", { live: false, kind: "none" }),
    ]),
  ]);

  it("drops a selection once its session ends, so a reused label is not re-selected", () => {
    let selected = new Map([["repo", { key: "repo#1", seen: true }]]);
    selected = pruneSelections(selected, () => withOne);
    selected = pruneSelections(selected, () => oneEnded);
    expect(selected.has("repo")).toBe(false);
    // a new live `1` appears later: the panel stays on main
    expect(pickTab(withOne, selected.get("repo")?.key).key).toBe("repo");
  });

  it("keeps a just-launched selection until its tab first appears", () => {
    let selected = new Map([["repo", { key: "repo#1", seen: false }]]);
    selected = pruneSelections(selected, () => oneEnded);
    expect(selected.get("repo")).toEqual({ key: "repo#1", seen: false });
    selected = pruneSelections(selected, () => withOne);
    expect(selected.get("repo")).toEqual({ key: "repo#1", seen: true });
    selected = pruneSelections(selected, () => oneEnded);
    expect(selected.has("repo")).toBe(false);
  });

  it("drops a selection whose owner is gone", () => {
    const selected = new Map([["gone", { key: "gone#1", seen: true }]]);
    expect(pruneSelections(selected, () => null).size).toBe(0);
  });

  it("returns the same map when nothing changed", () => {
    const selected = new Map([["repo", { key: "repo#1", seen: true }]]);
    expect(pruneSelections(selected, () => withOne)).toBe(selected);
  });
});

describe("turn endings in tabs", () => {
  it("shows an idle question as asking and an idle error as crashed", () => {
    const t = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#1", "1", { ended: "question" }),
        session("repo#2", "2", { ended: "failed" }),
      ]),
    ]);
    expect(t.map((x) => x.kind)).toEqual(["idle", "asking", "crashed"]);
  });

  it("sorts a question tab with the asking tabs", () => {
    const t = projectTabs(REPO, [
      row("repo", [
        session("repo", "main", { kind: "working" }),
        session("repo#1", "1", { ended: "question" }),
      ]),
    ]);
    expect(cardTab(t, undefined).key).toBe("repo#1");
  });

  it("keeps an idle error's tab only while it is live", () => {
    const t = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#1", "1", { ended: "failed", live: false }),
      ]),
    ]);
    expect(t.map((x) => x.key)).toEqual(["repo"]);
  });
});

describe("agent in tabs", () => {
  it("carries a Codex session's agent onto its tab", () => {
    const tabs = projectTabs(REPO, [
      row("repo", [
        session("repo", "main"),
        session("repo#1", "1", { agent: "codex" }),
      ]),
    ]);
    expect(tabs[0].agent).toBeUndefined();
    expect(tabs[1].agent).toBe("codex");
  });

  it("carries it onto a main tab and a scratch tab", () => {
    expect(
      projectTabs(REPO, [
        row("repo", [session("repo", "main", { agent: "codex" })]),
      ])[0].agent,
    ).toBe("codex");
    const tabs = homeTabs(SELF, SCRATCH, [
      row("scr", [session("scr#1", "1", { agent: "codex" })]),
    ]);
    expect(tabs[1].agent).toBe("codex");
  });
});
