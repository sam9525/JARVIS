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
  /** Opens the source at line `n`; a new `seq` scrolls there again. */
  line?: { n: number; seq: number };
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
  const { revision, onClose, line } = props;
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
  // choosing Rendered drops the line it was opened at, until a new one comes
  const [droppedSeq, setDroppedSeq] = useState<number | null>(null);
  const activeLine = line && line.seq !== droppedSeq ? line : undefined;
  const lineRef = useRef(activeLine);
  lineRef.current = activeLine;
  const codeRef = useRef<HTMLDivElement>(null);
  const handledSeq = useRef<number | null>(null);
  const isCode = previewsAsCode(
    path !== null || workspace?.kind === "code",
    shownId ?? "",
  );
  const asSource = isCode || noteView === "source" || activeLine !== undefined;
  // which file and view `html` holds, so a line is looked for only in its own
  // file's source
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const currentKey = `${shownId}|${asSource}`;
  // React 19 rewrites innerHTML whenever this object changes identity, which
  // would wipe the diagrams drawn into the body and the line mark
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
      setLoadedKey(`${shownId}|${asSource}`);
      // a new file (wikilink nav) starts at the top; a re-read after an edit
      // keeps your place in the same file; a line scrolls on its own
      if (shownRef.current !== shownId && !lineRef.current)
        panelRef.current?.scrollTo(0, 0);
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

  // the mark is put back after every re-read, but only a new seq scrolls
  const lineN = activeLine?.n;
  const lineSeq = activeLine?.seq;
  useEffect(() => {
    if (lineN === undefined || loadedKey !== currentKey || !codeRef.current)
      return;
    const target = codeRef.current.querySelectorAll(".line")[lineN - 1];
    if (!target) return;
    codeRef.current
      .querySelectorAll(".line-target")
      .forEach((el) => el.classList.remove("line-target"));
    target.classList.add("line-target");
    if (handledSeq.current === lineSeq) return;
    handledSeq.current = lineSeq ?? null;
    target.scrollIntoView({ block: "center" });
  }, [html, loadedKey, currentKey, lineN, lineSeq]);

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
            value={activeLine ? "source" : noteView}
            onChange={(view) => {
              if (activeLine) {
                if (view === "source") return;
                setDroppedSeq(activeLine.seq);
                setNoteView(view);
                return;
              }
              lastNoteView = view;
              setNoteView(view);
            }}
          />
        </div>
      )}
      {asSource ? (
        <div
          ref={codeRef}
          className="code-preview"
          dangerouslySetInnerHTML={bodyHtml}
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
