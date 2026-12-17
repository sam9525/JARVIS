import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPeers, type PeerFinish } from "../../src/main/peers";

const done: PeerFinish = { message: "looks fine", ended: "finished" };

function setup(sendOk = true) {
  let n = 0;
  const deps = {
    launch: vi.fn(async () => ({ ok: true as const, key: `peer-${++n}` })),
    send: vi.fn(async () => sendOk),
    close: vi.fn(() => Promise.resolve()),
  };
  return { deps, peers: createPeers(deps) };
}

describe("peers", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("opens a peer, sends the prompt and records the owner", async () => {
    const { deps, peers } = setup();
    const r = await peers.open("p", "claude", "rev", "review this");
    expect(r).toEqual({ ok: true, peer: "peer-1" });
    expect(deps.send).toHaveBeenCalledWith("peer-1", "review this");
    expect(peers.isPeer("peer-1")).toBe(true);
    expect(peers.isPeer("p")).toBe(false);
  });

  it("refuses open from a peer (depth)", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const r = await peers.open("peer-1", "claude", "b", "x");
    expect(r.ok).toBe(false);
    expect(deps.launch).toHaveBeenCalledTimes(1);
  });

  it("passes a launch failure through", async () => {
    const { deps, peers } = setup();
    deps.launch.mockResolvedValueOnce({
      ok: false,
      error: "spawn ENOENT",
    } as never);
    expect(await peers.open("p", "claude", "a", "x")).toEqual({
      ok: false,
      error: "spawn ENOENT",
    });
  });

  it("closes the tab and forgets it when the prompt is not taken", async () => {
    const { deps, peers } = setup(false);
    const r = await peers.open("p", "claude", "a", "x");
    expect(r.ok).toBe(false);
    expect(deps.close).toHaveBeenCalledWith("peer-1");
    expect(peers.isPeer("peer-1")).toBe(false);
  });

  it("resolves a parked waiter with the finish", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const w = peers.wait("p", "peer-1", 30);
    expect(peers.finished("peer-1", done)).toBe(true);
    expect(await w).toEqual(done);
  });

  it("keeps a finish until taken, then hands it once", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    peers.finished("peer-1", done);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(done);
    const again = peers.wait("p", "peer-1", 1);
    vi.advanceTimersByTime(1000);
    expect(await again).toEqual({ timeout: true });
  });

  it("keeps the first unread finish and ignores a later one", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    peers.finished("peer-1", done);
    const later: PeerFinish = { message: "", ended: "failed", error: "x" };
    expect(peers.finished("peer-1", later)).toBe(true);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(done);
  });

  it("two peers of one parent finish in either order, each wait gets its own", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    await peers.open("p", "claude", "b", "x");
    const one: PeerFinish = { message: "one", ended: "finished" };
    const two: PeerFinish = { message: "two", ended: "finished" };
    const w1 = peers.wait("p", "peer-1", 30);
    const w2 = peers.wait("p", "peer-2", 30);
    peers.finished("peer-2", two);
    peers.finished("peer-1", one);
    expect(await w1).toEqual(one);
    expect(await w2).toEqual(two);
    peers.finished("peer-1", one);
    peers.finished("peer-2", two);
    expect(await peers.wait("p", "peer-2", 30)).toEqual(two);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(one);
  });

  it("parentGone resolves a parked waiter", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const w = peers.wait("p", "peer-1", 30);
    await peers.parentGone("p");
    expect(await w).toEqual({ error: "closed" });
  });

  it("parentGone during launch closes the new peer and open fails", async () => {
    const { deps, peers } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    deps.launch.mockImplementationOnce(async () => {
      await gate;
      return { ok: true as const, key: "late" };
    });
    const opening = peers.open("p", "claude", "a", "x");
    await peers.parentGone("p");
    release();
    expect(await opening).toEqual({ ok: false, error: "parent closed" });
    expect(deps.close).toHaveBeenCalledWith("late");
    expect(deps.send).not.toHaveBeenCalled();
    expect(peers.isPeer("late")).toBe(false);
  });

  it("parentGone during send closes the peer and open fails", async () => {
    const { deps, peers } = setup();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    deps.send.mockImplementationOnce(async () => {
      await gate;
      return true;
    });
    const opening = peers.open("p", "claude", "a", "x");
    await vi.advanceTimersByTimeAsync(0);
    await peers.parentGone("p");
    release();
    expect(await opening).toEqual({ ok: false, error: "parent closed" });
    expect(peers.isPeer("peer-1")).toBe(false);
    expect((await peers.open("p", "claude", "b", "x")).ok).toBe(true);
  });

  it("swallows a late finish from a closed peer for 60 s", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    await peers.close("p", "peer-1");
    expect(peers.finished("peer-1", done)).toBe(true);
    vi.advanceTimersByTime(61_000);
    expect(peers.finished("peer-1", done)).toBe(false);
  });

  it("a throwing close does not reject open or parentGone", async () => {
    const { deps, peers } = setup(false);
    deps.close.mockRejectedValue(new Error("boom"));
    expect((await peers.open("p", "claude", "a", "x")).ok).toBe(false);
    deps.send.mockResolvedValue(true);
    await peers.open("p", "claude", "b", "x");
    await expect(peers.parentGone("p")).resolves.toBeUndefined();
  });

  it("reports false for a key that is not a peer", () => {
    const { peers } = setup();
    expect(peers.finished("main", done)).toBe(false);
  });

  it("refuses wait and close from a session that does not own the peer", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "claude", "a", "x");
    expect(await peers.wait("other", "peer-1", 5)).toEqual({
      error: expect.any(String),
    });
    expect((await peers.close("other", "peer-1")).ok).toBe(false);
    expect(deps.close).not.toHaveBeenCalled();
    expect(peers.isPeer("peer-1")).toBe(true);
  });

  it("routes a finish only to its own parent", async () => {
    const { peers } = setup();
    await peers.open("p1", "claude", "a", "x");
    await peers.open("p2", "claude", "b", "x");
    const w2 = peers.wait("p2", "peer-2", 30);
    peers.finished("peer-1", done);
    const w2Late: PeerFinish = { message: "two", ended: "finished" };
    peers.finished("peer-2", w2Late);
    expect(await w2).toEqual(w2Late);
    expect(await peers.wait("p1", "peer-1", 30)).toEqual(done);
  });

  it("times out and clamps to 1..600 seconds", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    let out: unknown = null;
    void peers.wait("p", "peer-1", 0.0001).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(999);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(out).toEqual({ timeout: true });

    out = null;
    void peers.wait("p", "peer-1", 99999).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(599_000);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual({ timeout: true });
  });

  it("a timed-out waiter does not swallow the next finish", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const w = peers.wait("p", "peer-1", 1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await w).toEqual({ timeout: true });
    peers.finished("peer-1", done);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(done);
  });

  it("an abort releases the waiter and keeps the next finish", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const ac = new AbortController();
    const w = peers.wait("p", "peer-1", 30, ac.signal);
    ac.abort();
    expect(await w).toEqual({ timeout: true });
    peers.finished("peer-1", done);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(done);
  });

  it("an already aborted signal returns at once", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const ac = new AbortController();
    ac.abort();
    expect(await peers.wait("p", "peer-1", 30, ac.signal)).toEqual({
      timeout: true,
    });
  });

  it("close on a peer that exited on its own closes its tab and says ok", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "claude", "rev", "x");
    const parked = peers.wait("p", "peer-1", 30);
    peers.peerGone("peer-1", { message: "", ended: "failed", error: "gone" });
    await parked;
    expect(await peers.close("p", "peer-1")).toEqual({ ok: true });
    expect(deps.close).toHaveBeenCalledWith("peer-1");
    expect(await peers.close("other", "peer-1")).toEqual({
      ok: false,
      error: "No such peer.",
    });
  });

  it("close releases a parked waiter and closes the tab", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const w = peers.wait("p", "peer-1", 30);
    expect(await peers.close("p", "peer-1")).toEqual({ ok: true });
    expect(await w).toEqual({ error: "closed" });
    expect(deps.close).toHaveBeenCalledWith("peer-1");
    expect(peers.isPeer("peer-1")).toBe(false);
  });

  it("parentGone closes only that parent's peers", async () => {
    const { deps, peers } = setup();
    await peers.open("p1", "claude", "a", "x");
    await peers.open("p1", "claude", "b", "x");
    await peers.open("p2", "claude", "c", "x");
    peers.finished("peer-1", done);
    await peers.parentGone("p1");
    expect(deps.close).toHaveBeenCalledWith("peer-1");
    expect(deps.close).toHaveBeenCalledWith("peer-2");
    expect(deps.close).not.toHaveBeenCalledWith("peer-3");
    expect(peers.isPeer("peer-1")).toBe(false);
    expect(peers.isPeer("peer-3")).toBe(true);
    expect(peers.finished("peer-1", done)).toBe(true);
  });
});

describe("peer roles", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hands the role to launch, review by default", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "codex", "a", "x");
    await peers.open("p", "codex", "b", "x", "build");
    expect(deps.launch.mock.calls.map((c) => (c as unknown[])[3])).toEqual([
      "review",
      "build",
    ]);
  });

  it("a build wait clamps to 1800 seconds and defaults to it", async () => {
    const { peers } = setup();
    await peers.open("p", "codex", "a", "x", "build");
    let out: unknown = null;
    void peers.wait("p", "peer-1", 99999).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(1_799_000);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual({ timeout: true });

    out = null;
    void peers.wait("p", "peer-1", undefined).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(1_799_000);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual({ timeout: true });
  });

  it("a review wait with no timeout defaults to 600 seconds", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    let out: unknown = null;
    void peers.wait("p", "peer-1", undefined).then((r) => (out = r));
    await vi.advanceTimersByTimeAsync(599_000);
    expect(out).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(out).toEqual({ timeout: true });
  });

  it("close reports what the tab's close kept", async () => {
    const { deps, peers } = setup();
    deps.close.mockResolvedValueOnce("branch peer/x (not merged)" as never);
    await peers.open("p", "codex", "a", "x", "build");
    expect(await peers.close("p", "peer-1")).toEqual({
      ok: true,
      kept: "branch peer/x (not merged)",
    });
  });
});
