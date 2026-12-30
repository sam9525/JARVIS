import type { Review } from "../../shared/review";
import type { GraphNode, VaultGraph } from "../../shared/types";
import { emptyState, type HighlightState } from "../session/highlight-store";

export function graphInput(r: Review): {
  graph: VaultGraph;
  state: HighlightState;
} {
  const seen = new Set<string>();
  const nodes: GraphNode[] = [];
  const state = emptyState();

  for (const file of r.changed) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      nodes.push({ id: file.id, type: "note" });
    }
    state.nodes.set(file.id, { kind: "modified", read: false });
  }

  for (const file of r.unread) {
    if (!seen.has(file.id)) {
      seen.add(file.id);
      nodes.push({ id: file.id, type: "note" });
    }
    state.impacted.set(file.id, 0);
  }

  const edges = r.edges.map((e) => ({ source: e.source, target: e.target }));
  return { graph: { nodes, edges }, state };
}
