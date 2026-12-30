import type { ToolEvent, VaultGraph, Workspace } from "../../shared/types";
import { isEditOf } from "./preview-opener";

// `pinned` marks a preview opened from a question: it draws above every panel
// and opens rendered. `openSeq` tells each such open apart, so a repeat click
// starts clean. `line` opens it at a source line.
export type NodeTarget = {
  workspaceId: string;
  nodeId: string;
  pinned?: true;
  openSeq?: number;
  line?: number;
};
// a file shown by absolute path, outside any workspace
export type PathTarget = { path: string; pinned?: true; openSeq?: number };
export type PreviewTarget = NodeTarget | PathTarget;

export function isPathTarget(
  target: PreviewTarget | null,
): target is PathTarget {
  return target !== null && "path" in target;
}

export function previewWorkspace(
  target: PreviewTarget | null,
  workspaces: Workspace[],
): Workspace | null {
  if (!target || isPathTarget(target)) return null;
  return workspaces.find((w) => w.id === target.workspaceId) ?? null;
}

// The graph focuses the previewed node only while its workspace is on screen.
export function focusedPreviewNode(
  target: PreviewTarget | null,
  activeId: string | undefined,
  showHome: boolean,
): string | null {
  if (
    !target ||
    isPathTarget(target) ||
    showHome ||
    target.workspaceId !== activeId
  )
    return null;
  return target.nodeId;
}

export function isPreviewEdit(
  e: ToolEvent,
  target: PreviewTarget | null,
): boolean {
  return (
    target !== null &&
    !isPathTarget(target) &&
    e.workspaceId === target.workspaceId &&
    isEditOf(e, target.nodeId)
  );
}

// A non-active workspace resolves links against its cached card graph; with no
// cache, links do not resolve.
export function previewNoteIds(
  target: NodeTarget,
  activeId: string | undefined,
  activeGraph: VaultGraph,
  cardGraphs: Map<string, VaultGraph>,
): string[] {
  const graph =
    target.workspaceId === activeId
      ? activeGraph
      : cardGraphs.get(target.workspaceId);
  return graph?.nodes.filter((n) => n.type === "note").map((n) => n.id) ?? [];
}
