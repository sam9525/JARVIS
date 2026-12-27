import type { ChangedFile, Review, UnreadFile } from "../shared/review";
import type { VaultGraph } from "../shared/types";

export const HUB_IMPORTERS = 25;

const TEST_FOLDER = /(?:^|\/)(?:tests|test|__tests__|e2e)\//;
const TEST_NAME = /\.(?:test|spec)\./;

function isTestPath(id: string): boolean {
  const name = id.slice(id.lastIndexOf("/") + 1);
  return TEST_FOLDER.test(id) || TEST_NAME.test(name);
}

function compareId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function buildReview(
  changed: ChangedFile[],
  graph: VaultGraph | null,
  reads: ReadonlySet<string>,
): Omit<Review, "branch" | "folder" | "checks"> {
  const keptChanged: ChangedFile[] = [];
  let changedTests = 0;
  for (const file of changed) {
    if (isTestPath(file.id)) changedTests += 1;
    else keptChanged.push(file);
  }
  const noReads = reads.size === 0;
  if (!graph) {
    return {
      changed: keptChanged,
      changedTests,
      affectedTotal: 0,
      unreadTotal: 0,
      unread: [],
      hubs: [],
      edges: [],
      noReads,
      noIndex: true,
    };
  }

  const changedIds = new Set(keptChanged.map((c) => c.id));
  const readLower = new Set<string>();
  for (const r of reads) readLower.add(r.toLowerCase());

  const importsByAffected = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!changedIds.has(edge.target)) continue;
    if (changedIds.has(edge.source) || isTestPath(edge.source)) continue;
    let set = importsByAffected.get(edge.source);
    if (!set) {
      set = new Set<string>();
      importsByAffected.set(edge.source, set);
    }
    set.add(edge.target);
  }

  const unreadImports = new Map<string, Set<string>>();
  const unreadImportersByChanged = new Map<string, Set<string>>();
  for (const [importer, imported] of importsByAffected) {
    if (readLower.has(importer.toLowerCase())) continue;
    unreadImports.set(importer, imported);
    for (const target of imported) {
      let importers = unreadImportersByChanged.get(target);
      if (!importers) {
        importers = new Set<string>();
        unreadImportersByChanged.set(target, importers);
      }
      importers.add(importer);
    }
  }

  const hubIds = new Set<string>();
  const hubs: { id: string; unread: number }[] = [];
  for (const [id, importers] of unreadImportersByChanged) {
    if (importers.size > HUB_IMPORTERS) {
      hubIds.add(id);
      hubs.push({ id, unread: importers.size });
    }
  }
  hubs.sort((a, b) => b.unread - a.unread || compareId(a.id, b.id));

  const unread: UnreadFile[] = [];
  for (const [id, imported] of unreadImports) {
    // files that import only hubs fold into those hubs
    let hasNonHub = false;
    for (const target of imported) {
      if (!hubIds.has(target)) {
        hasNonHub = true;
        break;
      }
    }
    if (!hasNonHub) continue;
    unread.push({ id, imports: [...imported].sort(compareId) });
  }
  unread.sort(
    (a, b) => b.imports.length - a.imports.length || compareId(a.id, b.id),
  );

  const shown = new Set<string>(changedIds);
  for (const u of unread) shown.add(u.id);

  const seenEdges = new Set<string>();
  const edges: { source: string; target: string }[] = [];
  for (const edge of graph.edges) {
    if (!shown.has(edge.source) || !shown.has(edge.target)) continue;
    const key = `${edge.source}\0${edge.target}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    edges.push({ source: edge.source, target: edge.target });
  }

  return {
    changed: keptChanged,
    changedTests,
    affectedTotal: importsByAffected.size,
    unreadTotal: unreadImports.size,
    unread,
    hubs,
    edges,
    noReads,
    noIndex: false,
  };
}
