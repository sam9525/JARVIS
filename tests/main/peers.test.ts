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
    deps.launch.mockResolvedValueOnce({ ok: false, error: "cap" } as never);
    expect(await peers.open("p", "claude", "a", "x")).toEqual({
      ok: false,
      error: "cap",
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

  it("keeps only the latest finish in the one slot", async () => {
    const { peers } = setup();
    await peers.open("p", "claude", "a", "x");
    peers.finished("peer-1", done);
    const later: PeerFinish = { message: "second", ended: "question" };
    peers.finished("peer-1", later);
    expect(await peers.wait("p", "peer-1", 30)).toEqual(later);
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

  it("close releases a parked waiter and closes the tab", async () => {
    const { deps, peers } = setup();
    await peers.open("p", "claude", "a", "x");
    const w = peers.wait("p", "peer-1", 30);
    expect(await peers.close("p", "peer-1")).toEqual({ ok: true });
    expect(await w).toEqual({ timeout: true });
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
    expect(peers.finished("peer-1", done)).toBe(false);
  });
});
