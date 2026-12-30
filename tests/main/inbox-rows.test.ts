import { describe, it, expect } from "vitest";
import { inboxRowsToSave } from "../../src/main/inbox-rows";
import type { WorkspaceStatus } from "../../src/shared/types";

const row = (over: Partial<WorkspaceStatus>): WorkspaceStatus => ({
  workspaceId: "w1",
  kind: "idle",
  call: "",
  message: "",
  since: 0,
  reads: 0,
  edits: 0,
  sessions: [],
  ...over,
});

describe("inboxRowsToSave", () => {
  it("keeps a session row that has a message or was closed", () => {
    const said = row({ workspaceId: "said", message: "done" });
    const ended = row({ workspaceId: "ended", kind: "none", message: "done" });
    const closed = row({ workspaceId: "closed", dismissed: true });
    const empty = row({ workspaceId: "empty" });
    expect(inboxRowsToSave([said, ended, closed, empty])).toEqual([
      said,
      closed,
    ]);
  });

  it("saves a row without its open question", () => {
    const asked = row({ message: "done" });
    expect(
      inboxRowsToSave([{ ...asked, question: "Which store?" }]),
    ).toStrictEqual([asked]);
  });
});
