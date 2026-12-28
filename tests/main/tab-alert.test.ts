import { describe, expect, it } from "vitest";
import { tabAlert, type TabAlertInput } from "../../src/main/tab-alert";
import { MAIN_LABEL, sessionKey } from "../../src/shared/session-key";
import type {
  SessionStatus,
  StatusEvent,
  Workspace,
} from "../../src/shared/types";

const WS: Workspace = {
  id: "d:/jarvis",
  name: "JARVIS",
  rootPath: "D:/JARVIS",
  kind: "code",
  sourceId: "gitnexus",
};

const row = (over: Partial<SessionStatus> = {}): SessionStatus => {
  const label = over.label ?? "alerts";
  return {
    key: sessionKey(WS.id, label),
    label,
    kind: "working",
    live: true,
    call: "",
    since: 1000,
    worktree: label !== MAIN_LABEL,
    ...over,
  };
};

const event = (over: Partial<StatusEvent> = {}): StatusEvent => ({
  workspaceId: WS.id,
  sessionKey: sessionKey(WS.id, "alerts"),
  sessionId: "s1",
  kind: "idle",
  call: "",
  ended: "finished",
  fromApp: true,
  ts: 2000,
  ...over,
});

const input = (over: Partial<TabAlertInput> = {}): TabAlertInput => {
  const after =
    "after" in over ? over.after : row({ kind: "idle", ended: "finished" });
  return {
    event: event(),
    before: row(),
    after,
    workspace: WS,
    siblings: after ? [after] : [],
    questionOpen: false,
    taskDetails: false,
    nudged: false,
    ...over,
  };
};

describe("tabAlert", () => {
  it("alerts with workspace, tab label, and Finished by default", () => {
    expect(tabAlert(input())).toEqual({
      title: "JARVIS · alerts",
      body: "Finished",
    });
  });

  it("omits the tab name when the label is main", () => {
    const after = row({ label: MAIN_LABEL, kind: "idle", ended: "finished" });
    expect(tabAlert(input({ after }))?.title).toBe("JARVIS");
  });

  it("uses the tab topic in the title when set", () => {
    const after = row({ kind: "idle", ended: "finished", topic: "cash" });
    expect(tabAlert(input({ after }))?.title).toBe("JARVIS · cash");
  });

  it("keeps the label after a topic shared by two live siblings", () => {
    const after = row({ kind: "idle", ended: "finished", topic: "cash" });
    const sibling = row({ label: "second", topic: "cash", live: true });
    expect(tabAlert(input({ after, siblings: [after, sibling] }))?.title).toBe(
      "JARVIS · cash alerts",
    );
  });

  it("ignores a non-live sibling and the main tab when checking topic clashes", () => {
    const after = row({ kind: "idle", ended: "finished", topic: "cash" });
    const nonLive = row({ label: "second", topic: "cash", live: false });
    const mainTab = row({ label: MAIN_LABEL, topic: "cash", live: true });
    expect(tabAlert(input({ after, siblings: [after, nonLive] }))?.title).toBe(
      "JARVIS · cash",
    );
    expect(tabAlert(input({ after, siblings: [after, mainTab] }))?.title).toBe(
      "JARVIS · cash",
    );
  });

  it("uses the error label when the turn failed", () => {
    const after = row({
      kind: "idle",
      ended: "failed",
      error: "rate_limit",
    });
    expect(
      tabAlert(
        input({
          after,
          event: event({ kind: "idle", ended: "failed" }),
        }),
      )?.body,
    ).toBe("Rate limited");
  });

  it("says Needs your permission when blocked", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "blocked" }),
          event: event({ kind: "blocked", ended: undefined }),
        }),
      )?.body,
    ).toBe("Needs your permission");
  });

  it("shows the question text when asking", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking" }),
          event: event({
            kind: "asking",
            ended: undefined,
            question: "Which one?",
          }),
        }),
      )?.body,
    ).toBe("Which one?");
  });

  it("falls back to Asking a question when asking has no question text", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking" }),
          event: event({ kind: "asking", ended: undefined }),
        }),
      )?.body,
    ).toBe("Asking a question");
  });

  it("parses the plain-text question from message when ended is question", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "question" }),
          event: event({
            kind: "idle",
            ended: "question",
            message: "Done so far.\n\nWhich one?\n\n1. Fast\n2. Safe",
          }),
        }),
      )?.body,
    ).toBe("Which one?");
  });

  it("falls back to Asking a question when ended is question without a message", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "question" }),
          event: event({
            kind: "idle",
            ended: "question",
            message: undefined,
          }),
        }),
      )?.body,
    ).toBe("Asking a question");
  });

  it("collapses runs of whitespace in the question", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking" }),
          event: event({
            kind: "asking",
            ended: undefined,
            question: "a\n\n b",
          }),
        }),
      )?.body,
    ).toBe("a b");
  });

  it("truncates long questions to 199 code points plus an ellipsis", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking" }),
          event: event({
            kind: "asking",
            ended: undefined,
            question: "😀".repeat(250),
          }),
        }),
      )?.body,
    ).toBe(`${"😀".repeat(199)}…`);
  });

  it("suppresses a transition from asking to blocked", () => {
    expect(
      tabAlert(
        input({
          before: row({ kind: "asking" }),
          after: row({ kind: "blocked" }),
          event: event({ kind: "blocked", ended: undefined }),
        }),
      ),
    ).toBeNull();
  });

  it("suppresses a repeated finished state", () => {
    expect(
      tabAlert(
        input({
          before: row({ kind: "idle", ended: "finished" }),
          after: row({ kind: "idle", ended: "finished" }),
        }),
      ),
    ).toBeNull();
  });

  it("returns null for working, crashed, unended idle, or missing after", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "working" }),
          event: event({ kind: "working", ended: undefined }),
        }),
      ),
    ).toBeNull();
    expect(
      tabAlert(
        input({
          after: row({ kind: "crashed" }),
        }),
      ),
    ).toBeNull();
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: undefined }),
          event: event({ kind: "idle", ended: undefined }),
        }),
      ),
    ).toBeNull();
    expect(tabAlert(input({ after: undefined }))).toBeNull();
  });

  it("alerts when before is undefined and after is finished", () => {
    expect(tabAlert(input({ before: undefined }))).toEqual({
      title: "JARVIS · alerts",
      body: "Finished",
    });
  });

  it("returns null when after is not live", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "finished", live: false }),
        }),
      ),
    ).toBeNull();
  });

  it("returns null when fromApp is false or absent", () => {
    expect(tabAlert(input({ event: event({ fromApp: false }) }))).toBeNull();
    const absent = event();
    delete absent.fromApp;
    expect(tabAlert(input({ event: absent }))).toBeNull();
  });

  it("returns null when an asking event was already offered", () => {
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking" }),
          event: event({ kind: "asking", ended: undefined, offered: true }),
        }),
      ),
    ).toBeNull();
  });

  it("suppresses blocked when a question of this tab is already open", () => {
    expect(
      tabAlert(
        input({
          questionOpen: true,
          before: row({ kind: "working" }),
          after: row({ kind: "blocked" }),
          event: event({ kind: "blocked", ended: undefined }),
        }),
      ),
    ).toBeNull();
  });

  it("alerts for a new asking event even when questionOpen is true", () => {
    expect(
      tabAlert(
        input({
          questionOpen: true,
          before: row({ kind: "working" }),
          after: row({ kind: "asking" }),
          event: event({
            kind: "asking",
            ended: undefined,
            question: "Next?",
          }),
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Next?" });
  });

  it("returns null for a task details tab", () => {
    expect(
      tabAlert(
        input({
          taskDetails: true,
          after: row({ kind: "asking" }),
          event: event({ kind: "asking", ended: undefined }),
        }),
      ),
    ).toBeNull();
  });

  it("returns null for a peer's finished, failed, or plain-text question endings", () => {
    const peerOf = sessionKey(WS.id, MAIN_LABEL);
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "finished", peerOf }),
        }),
      ),
    ).toBeNull();
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "failed", peerOf }),
          event: event({ kind: "idle", ended: "failed" }),
        }),
      ),
    ).toBeNull();
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "question", peerOf }),
          event: event({ kind: "idle", ended: "question" }),
        }),
      ),
    ).toBeNull();
  });

  it("alerts for a peer that reached its usage limit", () => {
    const peerOf = sessionKey(WS.id, MAIN_LABEL);
    const error = "usage_limit: 4:32 PM";
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "failed", error, peerOf }),
          event: event({ kind: "idle", ended: "failed", error }),
        }),
      ),
    ).toEqual({
      title: "JARVIS · alerts",
      body: "Usage limit reached · resets 4:32 PM",
    });
  });

  it("stays silent for a peer that failed otherwise", () => {
    const peerOf = sessionKey(WS.id, MAIN_LABEL);
    expect(
      tabAlert(
        input({
          after: row({ kind: "idle", ended: "failed", error: "boom", peerOf }),
          event: event({ kind: "idle", ended: "failed", error: "boom" }),
        }),
      ),
    ).toBeNull();
  });

  it("alerts for a peer when it is asking or blocked", () => {
    const peerOf = sessionKey(WS.id, MAIN_LABEL);
    expect(
      tabAlert(
        input({
          after: row({ kind: "asking", peerOf }),
          event: event({ kind: "asking", ended: undefined }),
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Asking a question" });
    expect(
      tabAlert(
        input({
          after: row({ kind: "blocked", peerOf }),
          event: event({ kind: "blocked", ended: undefined }),
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Needs your permission" });
  });

  it("suppresses finished on a nudged main agent turn", () => {
    expect(
      tabAlert(
        input({
          workspace: { ...WS, isSelf: true },
          nudged: true,
        }),
      ),
    ).toBeNull();
  });

  it("alerts on asking and failed during a nudged main agent turn", () => {
    const selfWs = { ...WS, isSelf: true };
    expect(
      tabAlert(
        input({
          workspace: selfWs,
          nudged: true,
          after: row({ kind: "asking" }),
          event: event({ kind: "asking", ended: undefined }),
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Asking a question" });
    expect(
      tabAlert(
        input({
          workspace: selfWs,
          nudged: true,
          after: row({ kind: "idle", ended: "failed", error: "server_error" }),
          event: event({ kind: "idle", ended: "failed" }),
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Server error" });
  });

  it("alerts on finished for the main agent when not nudged", () => {
    expect(
      tabAlert(
        input({
          workspace: { ...WS, isSelf: true },
          nudged: false,
        }),
      ),
    ).toEqual({ title: "JARVIS · alerts", body: "Finished" });
  });
});
