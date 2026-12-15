import React, { useEffect, useMemo, useRef, useState } from "react";
import { renderNote } from "./markdown";
import { renderMermaidBlocks } from "./mermaid-blocks";
import { highlightCode, previewsAsCode } from "./code-highlight";
import Segmented from "../ui/Segmented";
import type { Workspace } from "../../shared/types";

type NoteView = "rendered" | "source";

const NOTE_VIEW_OPTIONS: { value: NoteView; label: string }[] = [
  { value: "rendered", label: "Rendered" },
  { value: "source", label: "Source" },
];

// ponytail: module-level, so the last choice lasts for the app session only
let lastNoteView: NoteView = "rendered";

type PreviewProps = {
  /** Bumped each time Claude edits this file; a change re-reads it in place. */
  revision: number;
  onClose: () => void;
} & (
  | {
      nodeId: string;
      workspace: Workspace;
      resolveLink: (target: string) => string | null;
      onNavigate: (nodeId: string) => void;
    }
  | { path: string }
);

export default function Preview(props: PreviewProps) {
  const { revision, onClose } = props;
  // a path is read straight off disk; a node goes through its workspace
  const path = "path" in props ? props.path : null;
  const nodeId = "nodeId" in props ? props.nodeId : null;
  const workspace = "workspace" in props ? props.workspace : null;
  const resolveLink = "resolveLink" in props ? props.resolveLink : null;
  const onNavigate = "onNavigate" in props ? props.onNavigate : null;
  const shownId = path ?? nodeId;
  const [html, setHtml] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // a note can also show its markdown source, coloured and numbered like code
  const [noteView, setNoteView] = useState<NoteView>(lastNoteView);
  const isCode = previewsAsCode(
    path !== null || workspace?.kind === "code",
    shownId ?? "",
  );
  const asSource = isCode || noteView === "source";
  // React 19 rewrites innerHTML whenever this object changes identity, which
  // would wipe the diagrams drawn into the body
  const bodyHtml = useMemo(() => ({ __html: html }), [html]);

  useEffect(() => {
    let stale = false;
    // a node preview always carries all four; the guard narrows them for TS
    const node =
      path === null && workspace && nodeId !== null && resolveLink
        ? { workspace, nodeId, resolveLink }
        : null;
    if (path === null && node === null) return;
    const read = node
      ? window.jarvis.readNote(node.workspace.id, node.nodeId)
      : window.jarvis.readFile(path ?? "");
    read.then(async (md) => {
      // ponytail: no sanitizer — it's the user's own vault/repo in a sandboxed
      // renderer; add DOMPurify if untrusted sources ever become a thing
      let rendered: string;
      if (md === null) {
        rendered = "<em>file not found</em>";
      } else if (asSource) {
        const changes = node
          ? await window.jarvis.lineChanges(node.workspace.id, node.nodeId)
          : { added: [], modified: [], removedAfter: [] };
        // vault ids drop ".md", and the highlighter picks its grammar by extension
        const grammarPath = node
          ? node.workspace.kind === "vault"
            ? node.nodeId + ".md"
            : node.nodeId
          : (path ?? "");
        rendered = await highlightCode(md, grammarPath, changes);
      } else {
        rendered = await renderNote(
          md,
          node
            ? {
                resolveLink: node.resolveLink,
                loadNote: (id: string) =>
                  window.jarvis.readNote(node.workspace.id, id),
              }
            : { resolveLink: () => null, loadNote: async () => null },
        );
      }
      if (stale) return;
      setHtml(rendered);
      // a new file (wikilink nav) starts at the top; a re-read after an edit
      // keeps your place in the same file
      if (shownRef.current !== shownId) panelRef.current?.scrollTo(0, 0);
      shownRef.current = shownId;
    });
    return () => {
      stale = true;
    };
  }, [path, nodeId, shownId, revision, workspace, resolveLink, asSource]);

  useEffect(() => {
    if (asSource || !html || !bodyRef.current) return;
    let stale = false;
    renderMermaidBlocks(bodyRef.current, () => stale);
    return () => {
      stale = true;
    };
  }, [html, asSource]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onBodyClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest("a");
    if (!a) return;
    e.preventDefault(); // never navigate the Electron window itself
    if (a.dataset.node) onNavigate?.(a.dataset.node);
    else if (/^https?:/i.test(a.href)) window.open(a.href); // → system browser
  };

  return (
    <div
      ref={panelRef}
      className="h-full overflow-x-hidden overflow-y-auto px-4 py-3 font-sans text-sm leading-relaxed text-ink"
    >
      {path !== null && (
        <div
          data-testid="preview-path"
          className="mb-2 break-all text-xs text-ink-dim"
        >
          {path}
        </div>
      )}
      {!isCode && (
        <div className="mb-2 flex justify-end">
          <Segmented<NoteView>
            options={NOTE_VIEW_OPTIONS}
            value={noteView}
            onChange={(view) => {
              lastNoteView = view;
              setNoteView(view);
            }}
          />
        </div>
      )}
      {asSource ? (
        <div
          className="code-preview"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <div
          ref={bodyRef}
          className="preview-body"
          onClick={onBodyClick}
          dangerouslySetInnerHTML={bodyHtml}
        />
      )}
    </div>
  );
}
