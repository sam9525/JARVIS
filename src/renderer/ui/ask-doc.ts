import type { AskAnswer } from "../../main/ask-mapper";
import type { ToolEvent } from "../../shared/types";
import { isPathTarget, type PreviewTarget } from "../preview/preview-target";
import { docKindOf, type DocKind } from "../../shared/doc-kind";
import { isReviewHeader } from "../../shared/review-header";

export { docKindOf, type DocKind };

/** Document kind → the file a question can preview: a node id, or a path for a release note. */
export type AskDocs = Partial<Record<DocKind, string>>;

const DOC_PATH = /(^|\/)docs\/superpowers\/(specs|plans)\/[^/]+$/;

/**
 * A finished Edit or Write of a spec or plan file. Code ids keep the
 * extension, so they must end in `.md`; vault ids are `.md`-only with the
 * extension stripped, and file names such as `v0.4.4-boot` hold dots, so
 * they get no extension test.
 */
export function docWriteOf(
  e: ToolEvent,
  vault: boolean,
): { kind: DocKind; nodeId: string } | null {
  if (e.phase !== "post" || (e.tool !== "Edit" && e.tool !== "Write")) {
    return null;
  }
  const nodeId = e.nodeIds[0];
  if (!nodeId) return null;
  const match = DOC_PATH.exec(nodeId);
  if (!match || (!vault && !/\.md$/i.test(nodeId))) return null;
  return { kind: match[2] === "specs" ? "spec" : "plan", nodeId };
}

// ponytail: stops at whitespace, so a note path containing a space is not found.
const NOTE_PATH =
  /(?<![\w./\\:])(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|]*?\.(?:md|txt)\b/g;

/** The last absolute .md/.txt path a question names: the release note's file, which the gate names after the files it mentions. */
export function notePathOf(text: string): string | null {
  return [...text.matchAll(NOTE_PATH)].at(-1)?.[0] ?? null;
}

/**
 * Event node ids drop the `.worktrees/<label>/` prefix, but a worktree
 * session's gitignored docs exist only under it, so the preview needs it back.
 */
export function docPreviewId(
  nodeId: string,
  worktreeLabel: string | null,
): string {
  return worktreeLabel ? `.worktrees/${worktreeLabel}/${nodeId}` : nodeId;
}

/**
 * True when an answer approves a spec, plan or release note and the open preview is exactly
 * that session's document of the kind: approving it ends the review, but any
 * other open file is none of the answer's business. Any answer to a "Review
 * findings" question also closes that session's spec or plan.
 */
export function approvedDocClose(
  answers: AskAnswer[],
  docs: AskDocs | undefined,
  askWorkspaceId: string,
  preview: PreviewTarget | null,
  answeredHeaders: string[] = [],
): boolean {
  if (!preview) return false;
  if (
    answeredHeaders.some(isReviewHeader) &&
    !isPathTarget(preview) &&
    preview.workspaceId === askWorkspaceId &&
    (preview.nodeId === docs?.spec || preview.nodeId === docs?.plan)
  ) {
    return true;
  }
  return answers.some((a) => {
    const kind = docKindOf(a.header);
    if (!kind || !a.label.trim().toLowerCase().startsWith("approve"))
      return false;
    const docId = docs?.[kind];
    if (docId === undefined) return false;
    // a release note lives outside any workspace, so it has no workspace to match
    if (kind === "release")
      return isPathTarget(preview) && preview.path === docId;
    return (
      !isPathTarget(preview) &&
      preview.workspaceId === askWorkspaceId &&
      preview.nodeId === docId
    );
  });
}
