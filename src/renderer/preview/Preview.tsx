import React, { useEffect, useMemo, useRef, useState } from "react";
import { renderNote } from "./markdown";
import { renderMermaidBlocks } from "./mermaid-blocks";
import { highlightCode, previewsAsCode } from "./code-highlight";
import { markRenderedLine } from "./line-mark";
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
  /** Opens rendered whatever was last chosen, and leaves that choice alone. */
  pinned?: boolean;
  /** Source line to scroll to and mark, 1-based. */
  line?: number;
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
  const { revision, onClose, pinned, line } = props;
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
  const [noteView, setNoteView] = useState<NoteView>(
    pinned ? "rendered" : lastNoteView,
  );
  const lineRef = useRef(line);
  lineRef.current = line;
  const codeRef = useRef<HTMLDivElement>(null);
  // the file and view already scrolled for, so a re-read keeps your place
  const scrolledKey = useRef<string | null>(null);
  const isCode = previewsAsCode(
    path !== null || workspace?.kind === "code",
    shownId ?? "",
  );
  const asSource = isCode || noteView === "source";
  // which file and view `html` holds, so diagrams and the line mark wait for
  // their own content
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [lineCount, setLineCount] = useState(0);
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
                sourceLines: true,
              }
            : {
                resolveLink: () => null,
                loadNote: async () => null,
                sourceLines: true,
              },
        );
      }
      if (stale) return;
      setHtml(rendered);
      setLoadedKey(`${shownId}|${asSource}`);
      setLineCount(
        md === null
          ? 0
          : md.replace(/(\r\n|\r|\n)$/, "").split(/\r\n|\r|\n/).length,
      );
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

  // diagrams change the page height, so a line is marked after they are drawn
  useEffect(() => {
    const body = asSource ? codeRef.current : bodyRef.current;
    if (loadedKey !== currentKey || !body) return;
    let stale = false;
    const drawAndMark = async () => {
      if (!asSource) await renderMermaidBlocks(body, () => stale);
      if (stale || line === undefined || line < 1 || line > lineCount) return;
      let target: HTMLElement | null | undefined;
      if (asSource) {
        body
          .querySelectorAll(".line-target")
          .forEach((el) => el.classList.remove("line-target"));
        target = body.querySelectorAll<HTMLElement>(".line")[line - 1];
        target?.classList.add("line-target");
      } else {
        target = markRenderedLine(body, line);
      }
      if (!target || scrolledKey.current === currentKey) return;
      scrolledKey.current = currentKey;
      const tall =
        target.offsetHeight > (panelRef.current?.clientHeight ?? Infinity);
      target.scrollIntoView({ block: tall ? "start" : "center" });
    };
    void drawAndMark();
    return () => {
      stale = true;
    };
  }, [html, loadedKey, currentKey, lineCount, line, asSource]);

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
              if (!pinned) lastNoteView = view;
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
