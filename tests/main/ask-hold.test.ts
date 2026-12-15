import { describe, expect, it, vi } from "vitest";
import { createAskHold, dropsHeldAsk } from "../../src/main/ask-hold";
import type { StatusEvent } from "../../src/shared/types";
import type { AskPrompt } from "../../src/main/ask-mapper";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

const defaultQuestions: AskPrompt["questions"] = [
  {
    question: "Proceed with the plan?",
    header: "Plan",
    multiSelect: false,
    options: [
      { label: "Approve", description: "Start building" },
      { label: "Revise", description: "Edit the spec" },
    ],
  },
];

const makePrompt = (overrides: Partial<AskPrompt> = {}): AskPrompt => ({
  workspaceId: "ws-1",
  sessionKey: "ws-1:s1",
  sessionId: "s1",
  ts: 1000,
  questions: defaultQuestions,
  ...overrides,
});

describe("createAskHold", () => {
  it("sends a held question once its summary settles", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const p = makePrompt();
    const d = deferred<AskPrompt>();

    hold.hold(p, d.promise);
    expect(send).not.toHaveBeenCalled();

    const summarized: AskPrompt = { ...p, summary: "Drafted the spec." };
    d.resolve(summarized);
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(summarized);
  });

  it("sends p itself when finished rejects", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const p = makePrompt();
    const d = deferred<AskPrompt>();

    hold.hold(p, d.promise);
    d.reject(new Error("summary failed"));
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(p);
  });

  it("drop prevents the send", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const p = makePrompt();
    const d = deferred<AskPrompt>();

    hold.hold(p, d.promise);
    hold.drop(p.sessionKey);
    d.resolve({ ...p, summary: "Too late." });
    await flush();

    expect(send).not.toHaveBeenCalled();
  });

  it("a newer hold replaces the older; the older never sends", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const older = makePrompt({ ts: 1000 });
    const newer = makePrompt({ ts: 2000 });
    const dOld = deferred<AskPrompt>();
    const dNew = deferred<AskPrompt>();

    hold.hold(older, dOld.promise);
    hold.hold(newer, dNew.promise);

    dOld.resolve({ ...older, summary: "Old summary." });
    await flush();
    expect(send).not.toHaveBeenCalled();

    const newerOut: AskPrompt = { ...newer, summary: "New summary." };
    dNew.resolve(newerOut);
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(newerOut);
  });

  it("pass sends at once and drops the session's hold", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const held = makePrompt({ ts: 1000 });
    const confirm = makePrompt({ ts: 2000, source: "confirm" });
    const d = deferred<AskPrompt>();

    hold.hold(held, d.promise);
    hold.pass(confirm);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(confirm);

    d.resolve({ ...held, summary: "Late." });
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a text clear drops a text hold", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const held = makePrompt({ ts: 1000, source: "text" });
    const clear = makePrompt({ ts: 2000, source: "text", questions: [] });
    const d = deferred<AskPrompt>();

    hold.hold(held, d.promise);
    hold.pass(clear);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(clear);

    d.resolve({ ...held, summary: "Late." });
    await flush();

    expect(send).toHaveBeenCalledTimes(1);
  });

  it("a text clear leaves a non-text hold", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const held = makePrompt({ ts: 1000 });
    const clear = makePrompt({ ts: 2000, source: "text", questions: [] });
    const d = deferred<AskPrompt>();

    hold.hold(held, d.promise);
    hold.pass(clear);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(clear);

    const summarized: AskPrompt = { ...held, summary: "Ready." };
    d.resolve(summarized);
    await flush();

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, clear);
    expect(send).toHaveBeenNthCalledWith(2, summarized);
  });

  it("another session's events leave a hold alone", async () => {
    const send = vi.fn();
    const hold = createAskHold(send);
    const pA = makePrompt({ sessionKey: "ws-1:s1", sessionId: "s1", ts: 1000 });
    const pB = makePrompt({ sessionKey: "ws-1:s2", sessionId: "s2", ts: 1001 });
    const confirmB = makePrompt({
      sessionKey: "ws-1:s2",
      sessionId: "s2",
      ts: 1002,
      source: "confirm",
    });
    const dA = deferred<AskPrompt>();
    const dB = deferred<AskPrompt>();

    hold.hold(pA, dA.promise);
    hold.pass(confirmB);
    hold.hold(pB, dB.promise);
    hold.drop(pB.sessionKey);

    const outA: AskPrompt = { ...pA, summary: "Session A." };
    dA.resolve(outA);
    dB.resolve({ ...pB, summary: "Session B." });
    await flush();

    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, confirmB);
    expect(send).toHaveBeenNthCalledWith(2, outA);
  });
});

describe("dropsHeldAsk", () => {
  const status = (extra: Partial<StatusEvent>): StatusEvent => ({
    workspaceId: "w",
    sessionKey: "k",
    sessionId: "s",
    kind: "working",
    call: "Bash",
    ts: 0,
    ...extra,
  });

  it("keeps a hold through a plain tool call", () => {
    expect(dropsHeldAsk(status({}))).toBe(false);
  });
  it("drops on a submitted prompt", () => {
    expect(dropsHeldAsk(status({ prompt: "go" }))).toBe(true);
  });
  it("drops on a failed turn", () => {
    expect(dropsHeldAsk(status({ ended: "failed" }))).toBe(true);
  });
});
