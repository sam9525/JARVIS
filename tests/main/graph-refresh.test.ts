import { describe, expect, it, vi } from "vitest";
import { createGraphRefresh } from "../../src/main/graph-refresh";
import type { VaultGraph, Workspace } from "../../src/shared/types";

function codeWorkspace(id: string, name = id): Workspace {
  return {
    id,
    name,
    rootPath: `/${id}`,
    kind: "code",
    sourceId: "gitnexus",
  };
}

function vaultWorkspace(id = "vault"): Workspace {
  return {
    id,
    name: "Vault",
    rootPath: `/${id}`,
    kind: "vault",
    sourceId: "vault",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function graphWith(nodeId: string, fingerprint?: string): VaultGraph {
  return {
    nodes: [{ id: nodeId, type: "note" }],
    edges: [],
    ...(fingerprint !== undefined ? { fingerprint } : {}),
  };
}

describe("createGraphRefresh", () => {
  it("loads nothing while the fingerprint is the same", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f1" };
    const loadGraph = vi.fn(async () => graphWith("a", "f1"));
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache: new Map(),
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    await refresher.refresh();

    expect(loadGraph).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
  });

  it("loads a changed project main never cached", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f1" };
    const cache = new Map<string, Promise<VaultGraph>>();
    const graph = graphWith("a", "f2");
    const loadGraph = vi.fn(async () => graph);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    fingerprints["proj-a"] = "f2";
    await refresher.refresh();

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, graph);
    expect(await cache.get("proj-a")).toBe(graph);

    await refresher.refresh();
    expect(loadGraph).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it("loads a project that appeared after seed", async () => {
    const workspaces: Workspace[] = [];
    const fingerprints: Record<string, string | null> = {};
    const cache = new Map<string, Promise<VaultGraph>>();
    const graph = graphWith("b", "f1");
    const loadGraph = vi.fn(async () => graph);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces,
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    const ws = codeWorkspace("proj-b");
    workspaces.push(ws);
    fingerprints["proj-b"] = "f1";

    await refresher.refresh();

    expect(loadGraph).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, graph);
    expect(await cache.get("proj-b")).toBe(graph);
  });

  it("reloads an empty graph that was cached before the index existed", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": null };
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", Promise.resolve({ nodes: [], edges: [] })],
    ]);
    const graph = graphWith("a", "f1");
    const loadGraph = vi.fn(async () => graph);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    fingerprints["proj-a"] = "f1";
    await refresher.refresh();

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, graph);
    expect(await cache.get("proj-a")).toBe(graph);
  });

  it("does not load again when the cached graph is already current", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f1" };
    const cache = new Map<string, Promise<VaultGraph>>();
    const loadGraph = vi.fn(async () => graphWith("a", "f2"));
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    fingerprints["proj-a"] = "f2";
    cache.set("proj-a", Promise.resolve(graphWith("a", "f2")));

    await refresher.refresh();
    expect(loadGraph).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();

    cache.delete("proj-a");
    await refresher.refresh();
    expect(loadGraph).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
  });

  it("keeps the old graph after a failed load and tries again", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f2" };
    const oldPromise = Promise.resolve(graphWith("old", "f1"));
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", oldPromise],
    ]);
    const goodGraph = graphWith("new", "f2");
    const loadGraph = vi
      .fn<() => Promise<VaultGraph>>()
      .mockResolvedValueOnce({ nodes: [], edges: [], failed: "busy" })
      .mockResolvedValueOnce(goodGraph);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.refresh();
    expect(onReload).not.toHaveBeenCalled();
    expect(cache.get("proj-a")).toBe(oldPromise);

    await refresher.refresh();
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, goodGraph);
    expect(await cache.get("proj-a")).toBe(goodGraph);
  });

  it("drops a load when the cache entry was replaced meanwhile", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f2" };
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", Promise.resolve(graphWith("old", "f1"))],
    ]);
    const gate = deferred<VaultGraph>();
    const loadGraph = vi.fn(() => gate.promise);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    const pending = refresher.refresh();
    await vi.waitFor(() => expect(loadGraph).toHaveBeenCalledTimes(1));

    const other = Promise.resolve(graphWith("other", "f3"));
    cache.set("proj-a", other);
    gate.resolve(graphWith("stale", "f2"));
    await pending;

    expect(onReload).not.toHaveBeenCalled();
    expect(cache.get("proj-a")).toBe(other);
  });

  it("drops a load when the cache entry was deleted meanwhile", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f2" };
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", Promise.resolve(graphWith("old", "f1"))],
    ]);
    const gate = deferred<VaultGraph>();
    const loadGraph = vi.fn(() => gate.promise);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    const pending = refresher.refresh();
    await vi.waitFor(() => expect(loadGraph).toHaveBeenCalledTimes(1));

    cache.delete("proj-a");
    gate.resolve(graphWith("stale", "f2"));
    await pending;

    expect(onReload).not.toHaveBeenCalled();
    expect(cache.has("proj-a")).toBe(false);
  });

  it("reloads as empty when the index is deleted", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": null };
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", Promise.resolve(graphWith("a", "f1"))],
    ]);
    const empty: VaultGraph = { nodes: [], edges: [] };
    const loadGraph = vi.fn(async () => empty);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.refresh();

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, empty);
    expect(await cache.get("proj-a")).toBe(empty);
  });

  it("tries again when the cached first load failed", async () => {
    const ws = codeWorkspace("proj-a");
    const fingerprints: Record<string, string | null> = { "proj-a": "f2" };
    const firstLoad = deferred<VaultGraph>();
    const cache = new Map<string, Promise<VaultGraph>>([
      ["proj-a", firstLoad.promise],
    ]);
    const goodGraph = graphWith("good", "f2");
    const loadGraph = vi.fn(async () => goodGraph);
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache,
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    const pending = refresher.refresh();
    cache.delete("proj-a");
    firstLoad.resolve({
      nodes: [],
      edges: [],
      failed: "busy",
      fingerprint: "f2",
    });
    await pending;

    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(ws, goodGraph);
    expect(await cache.get("proj-a")).toBe(goodGraph);
  });

  it("notes a new folder without an index and does not reload it", async () => {
    const ws = codeWorkspace("proj-new");
    const fingerprints: Record<string, string | null> = { "proj-new": null };
    const loadGraph = vi.fn(async () => graphWith("a"));
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [ws],
      cache: new Map(),
      fingerprintOf: async (w) => fingerprints[w.id] ?? null,
      loadGraph,
      onReload,
    });

    await refresher.refresh();

    expect(loadGraph).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
  });

  it("skips the vault", async () => {
    const vault = vaultWorkspace();
    const fingerprints: Record<string, string | null> = { vault: "f1" };
    const fingerprintOf = vi.fn(
      async (w: Workspace) => fingerprints[w.id] ?? null,
    );
    const loadGraph = vi.fn(async () => graphWith("v", "f2"));
    const onReload = vi.fn();
    const refresher = createGraphRefresh({
      workspaces: [vault],
      cache: new Map(),
      fingerprintOf,
      loadGraph,
      onReload,
    });

    await refresher.seed();
    fingerprints.vault = "f2";
    await refresher.refresh();

    expect(fingerprintOf).not.toHaveBeenCalled();
    expect(loadGraph).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
  });

  it("reloads the others when one project's fingerprint read throws", async () => {
    const broken = codeWorkspace("proj-broken", "Broken");
    const healthy = codeWorkspace("proj-ok", "Healthy");
    const fingerprints: Record<string, string | null> = {
      "proj-broken": "f1",
      "proj-ok": "f1",
    };
    const cache = new Map<string, Promise<VaultGraph>>();
    const goodGraph = graphWith("ok", "f2");
    const loadGraph = vi.fn(async () => goodGraph);
    const onReload = vi.fn();
    let failBroken = false;
    const refresher = createGraphRefresh({
      workspaces: [broken, healthy],
      cache,
      fingerprintOf: async (w) => {
        if (w.id === "proj-broken" && failBroken) {
          throw new Error("stat failed");
        }
        return fingerprints[w.id] ?? null;
      },
      loadGraph,
      onReload,
    });

    await refresher.seed();
    failBroken = true;
    fingerprints["proj-ok"] = "f2";

    const errSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      await refresher.refresh();
    } finally {
      expect(errSpy).toHaveBeenCalledTimes(1);
      errSpy.mockRestore();
    }

    expect(loadGraph).toHaveBeenCalledTimes(1);
    expect(loadGraph).toHaveBeenCalledWith(healthy);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledWith(healthy, goodGraph);
  });
});
