import type { ReviewResult } from "../shared/review";
import type { VaultGraph } from "../shared/types";
import { reviewChanges } from "./review-changes";
import { buildReview } from "./review-graph";

export interface ReviewLoadDeps {
  tab(key: string): {
    cwd: string;
    root: string;
    workspaceId: string;
    sourceId: string;
    label: string;
  } | null;
  graphFor(workspaceId: string): Promise<VaultGraph>;
  record(
    key: string,
  ): { reads: ReadonlySet<string>; checks: string } | undefined;
}

function stripPrefix(
  reads: ReadonlySet<string>,
  prefix: string,
): ReadonlySet<string> {
  if (!prefix) return reads;
  const lowerPrefix = prefix.toLowerCase();
  const out = new Set<string>();
  for (const r of reads) {
    out.add(
      r.toLowerCase().startsWith(lowerPrefix) ? r.slice(prefix.length) : r,
    );
  }
  return out;
}

export async function loadReview(
  key: string,
  deps: ReviewLoadDeps,
): Promise<ReviewResult> {
  const tab = deps.tab(key);
  if (!tab) return { ok: false, error: "This tab has ended." };

  let changes: Awaited<ReturnType<typeof reviewChanges>>;
  try {
    changes = await reviewChanges(tab.root, tab.cwd);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  let graph: VaultGraph | null = null;
  // graphify holds concept nodes rather than file-level import edges
  if (tab.sourceId !== "graphify") {
    const loaded = await deps.graphFor(tab.workspaceId);
    if (!loaded.failed && loaded.nodes.length > 0) graph = loaded;
  }

  const rec = deps.record(key);
  const reads = stripPrefix(rec?.reads ?? new Set<string>(), changes.prefix);
  const body = buildReview(changes.changed, graph, reads);

  return {
    ok: true,
    review: {
      branch: changes.branch ?? tab.label,
      folder: changes.folder,
      checks: rec?.checks ?? "",
      ...body,
    },
  };
}
