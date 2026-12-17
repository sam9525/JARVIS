import { describe, expect, it } from "vitest";
import { askTabName } from "../../src/renderer/terminal/ask-tab-name";
import { projectTabs } from "../../src/renderer/terminal/session-tabs";
import type {
  SessionStatus,
  Workspace,
  WorkspaceStatus,
} from "../../src/shared/types";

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

const statuses: WorkspaceStatus[] = [
  {
    workspaceId: "repo",
    kind: "idle",
    call: "",
    since: 0,
    reads: 0,
    edits: 0,
    sessions: [
      session("repo", "main"),
      session("repo#second", "fix login"),
      session("repo#second-review", "second-review", {
        peerOf: "repo#second",
      }),
    ],
  },
];

describe("askTabName", () => {
  it("names the main tab", () => {
    expect(askTabName(REPO, statuses, "repo")).toBe("main");
  });

  it("names a numbered session by its label", () => {
    expect(askTabName(REPO, statuses, "repo#second")).toBe("fix login");
  });

  it("gives a peer the label projectTabs gives it", () => {
    const peer = projectTabs(REPO, statuses).find(
      (t) => t.key === "repo#second-review",
    );
    expect(peer).toBeDefined();
    expect(askTabName(REPO, statuses, "repo#second-review")).toBe(peer?.label);
  });

  it("falls back to the label in the key for an unknown session", () => {
    expect(askTabName(REPO, statuses, "repo#gone")).toBe("gone");
  });
});
