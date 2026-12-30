import type { VaultGraph, Workspace } from "../shared/types";

export interface GraphRefreshDeps {
  workspaces: Workspace[]; // the live array, read again on every call
  cache: Map<string, Promise<VaultGraph>>;
  fingerprintOf: (ws: Workspace) => Promise<string | null>;
  loadGraph: (ws: Workspace) => Promise<VaultGraph>;
  onReload: (ws: Workspace, graph: VaultGraph) => void;
}

export function createGraphRefresh(deps: GraphRefreshDeps): {
  /** notes every code workspace's current fingerprint without loading */
  seed(): Promise<void>;
  /** reloads each code workspace whose index changed */
  refresh(): Promise<void>;
} {
  const seen = new Map<string, string | null>();

  // Snapshot the live array so in-place workspace reconciliation cannot shift iteration.
  const codeWorkspaces = () =>
    [...deps.workspaces].filter((ws) => ws.kind === "code");

  async function seedOne(ws: Workspace): Promise<void> {
    try {
      seen.set(ws.id, await deps.fingerprintOf(ws));
    } catch (err) {
      console.error(`graph refresh failed for ${ws.name}:`, err);
    }
  }

  async function refreshOne(ws: Workspace): Promise<void> {
    try {
      let prior = deps.cache.get(ws.id);
      const current = await deps.fingerprintOf(ws);
      const priorGraph = prior ? await prior : undefined;

      // A failed prior load counts as unloaded; re-read cache because cachedGraph drops failed entries.
      const priorFailed = Boolean(priorGraph?.failed);
      if (priorFailed) {
        prior = deps.cache.get(ws.id);
      }

      if (!priorFailed) {
        const known = priorGraph
          ? (priorGraph.fingerprint ?? null)
          : seen.get(ws.id);
        const unseenEmpty = !priorGraph && !seen.has(ws.id) && current === null;
        if (known === current || unseenEmpty) {
          seen.set(ws.id, current);
          return;
        }
      }

      const graph = await deps.loadGraph(ws);
      // Drop failed loads and loads invalidated by a concurrent cache replacement or removal.
      if (graph.failed || deps.cache.get(ws.id) !== prior) return;

      deps.cache.set(ws.id, Promise.resolve(graph));
      seen.set(ws.id, graph.fingerprint ?? null);
      deps.onReload(ws, graph);
    } catch (err) {
      console.error(`graph refresh failed for ${ws.name}:`, err);
    }
  }

  return {
    async seed() {
      await Promise.all(codeWorkspaces().map(seedOne));
    },
    async refresh() {
      await Promise.all(codeWorkspaces().map(refreshOne));
    },
  };
}
