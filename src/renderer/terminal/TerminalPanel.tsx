import { appendDraft } from "../session-screen/drafts";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Inbox from "./Inbox";
import { renderNote } from "../preview/markdown";
import { relativeTime } from "../home/relative-time";
import { AGENT_MARK, FRAME, GLASS, LBL_AM } from "../ui/hud";
import { TITLE_BAR_H, type ResizeEdge } from "../ui/panel-layout";
import {
  DETAIL_W,
  GAP,
  detailBox,
  dragSize,
  stepSize,
  type DetailSide,
  type DragLimits,
  type DragStart,
} from "./detail-box";
import { AGENT_LABELS } from "../../shared/agent-labels";
import { PILL } from "./status-colours";
import type { NoticeAction } from "./tab-actions";
import {
  ensureSubscribed,
  entryFor,
  onTerminalExit,
  releaseDetached,
} from "./terminal-registry";
import { MAIN_LABEL, sessionKey as keyOf } from "../../shared/session-key";
import { displayKind } from "../../shared/turn-end";
import type {
  AgentId,
  MessageBoxSize,
  StatusKind,
  TurnEnd,
  Workspace,
  WorkspaceStatus,
} from "../../shared/types";
import type { AskPrompt } from "../../main/ask-mapper";
import Segmented from "../ui/Segmented";
import SessionScreen from "../session-screen/SessionScreen";
import type { GitTarget } from "../session-screen/git-target";
import { NO_TERMINAL } from "../session-screen/composer-logic";
import type { ReplyResult } from "../ui/AskPanel";
import type { DocKind } from "../ui/ask-doc";
import Composer from "../session-screen/Composer";
import { historyEntries } from "../session-screen/prompt-history";
import StatusLine from "../session-screen/StatusLine";
import { hasSessionView } from "../../shared/session-view";
import {
  getViewMode,
  onViewMode,
  setViewMode,
  wasAutoFlipped,
  type ViewMode,
} from "../session-screen/view-mode";
import {
  itemsFor,
  loadSession,
  modelOf,
  onSessionFeed,
  statusLineFor,
} from "../session-screen/session-feed";

type Status =
  | { kind: "idle" }
  | { kind: "running"; hooksOk: boolean }
  | { kind: "exited"; code: number };

const PILL_LABEL: Record<StatusKind, string> = {
  working: "working",
  asking: "asking you",
  blocked: "waiting on you",
  idle: "idle",
  crashed: "crashed",
  none: "idle",
};
const MODELS = [
  { value: "fable", label: "Fable" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

const VIEW_OPTIONS: { value: ViewMode; label: string }[] = [
  { value: "screen", label: "screen" },
  { value: "raw", label: "raw terminal" },
];

const NO_STATUS = { kind: "none" as const, call: "" };

const BAR: Record<StatusKind, string> = {
  working: "from-accent",
  asking: "from-warm",
  blocked: "from-warm",
  idle: "from-ink-dim",
  crashed: "from-alarm",
  none: "from-ink-dim",
};

export {
  disposeTerminal,
  onTerminalExit,
  onTerminalTyped,
  terminalSize,
} from "./terminal-registry";

// Panel's seven handles plus the outer-bottom corners the grip button covers
const DETAIL_HANDLES: Array<[ResizeEdge, string]> = [
  ["n", "inset-x-2 top-0 h-1.5 cursor-ns-resize"],
  ["s", "inset-x-2 bottom-0 h-1.5 cursor-ns-resize"],
  ["w", "inset-y-2 left-0 w-1.5 cursor-ew-resize"],
  ["e", "inset-y-2 right-0 w-1.5 cursor-ew-resize"],
  ["nw", "top-0 left-0 h-2.5 w-2.5 cursor-nwse-resize"],
  ["ne", "top-0 right-0 h-2.5 w-2.5 cursor-nesw-resize"],
  ["sw", "bottom-0 left-0 h-2.5 w-2.5 cursor-nesw-resize"],
  ["se", "bottom-0 right-0 h-2.5 w-2.5 cursor-nwse-resize"],
];

export default function TerminalPanel({
  workspace,
  sessionKey,
  live,
  notice,
  noticeAction,
  onDismissNotice,
  inbox,
  inboxOnly,
  visible,
  ask,
  agent = "claude",
  sessionStatus = NO_STATUS,
  files = [],
  onAskAnswer,
  onAskSkip,
  onOpenDoc,
  onOpenGit,
  onMessageBoxResize,
  messageBoxSize,
  header,
}: {
  workspace: Workspace;
  // rendered above everything else in the panel, such as the peer sub-tab row
  header?: React.ReactNode;
  // which of the workspace's sessions this panel shows
  sessionKey: string;
  // main spawns the main agent's pty at boot, so this panel never saw that
  // launch. WorkspaceStatus.live is the renderer's only record of it — without
  // it the launch overlay covers a session that is already running.
  live?: boolean;
  // a one-line message from a tab action, such as a worktree kept on close
  notice?: string | null;
  noticeAction?: NoticeAction;
  onDismissNotice?: () => void;
  // the inbox is the fleet view — home only. A workspace's terminal is just
  // its own, so there is nothing there for a cross-workspace list to do.
  inbox?: { workspaces: Workspace[]; statuses: WorkspaceStatus[] };
  // the collapsed home panel: the fleet's state stays, the session goes away
  inboxOnly?: boolean;
  // Whether the panel around this is on screen yet. The boot sequence holds it
  // closed with `visibility: hidden`, and nothing inside a hidden subtree can
  // take focus — so the focus call waits for this rather than firing at mount
  // into a no-op and never running again. Absent means visible.
  visible?: boolean;
  // the session's open question, answered inline on the screen
  ask?: AskPrompt;
  // the tab's own agent, known before its status row reports; absent is Claude
  agent?: AgentId;
  sessionStatus?: {
    kind: StatusKind;
    call: string;
    ended?: TurnEnd;
    agent?: AgentId;
  };
  // what the composer's `@` offers: the workspace's graph files
  files?: string[];
  // resolves false when the session has no terminal to write to
  onAskAnswer?: (writes: string[]) => Promise<boolean | ReplyResult>;
  // ends a closing "Separately" question without answering it
  onAskSkip?: () => void;
  // opens a spec or plan the question refers to in the preview panel
  onOpenDoc?: (id: string, kind: DocKind, line?: number) => void;
  // opens the Git panel on a commit or the working changes of this session
  onOpenGit?: (target: GitTarget) => void;
  // the inbox detail box's saved width and maximum height; absent means the default width with no maximum
  messageBoxSize?: MessageBoxSize;
  onMessageBoxResize?: (size: MessageBoxSize) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const sideRef = useRef<DetailSide>("left");
  const dragRef = useRef<{
    size: MessageBoxSize;
    side: DetailSide;
    x: number;
    y: number;
    edge: ResizeEdge;
    limits: DragLimits;
    start: DragStart;
    moved: boolean;
  } | null>(null);
  const boxRef = useRef<ReturnType<typeof detailBox> | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [localStatuses, setLocalStatuses] = useState<Record<string, Status>>(
    {},
  );
  // a permission-free session is the one action here with no undo, so it costs
  // two clicks and the second one says what it does
  const [armed, setArmed] = useState(false);
  // Nothing is persisted: the picker returns to Opus on every mount,
  // including a relaunch after an exit, so a one-off Haiku session doesn't
  // silently become the next one too.
  const [model, setModel] = useState("opus");
  // an exit reaches localStatuses through the pty-exit listener, so a launch
  // this panel did not make still ends here rather than staying "running".
  // main clears `live` on every exit, so live beside a remembered exit means a
  // later launch this panel did not make (jarvis_launch) — the exit is stale.
  const local = localStatuses[sessionKey];
  const status: Status =
    local && !(local.kind === "exited" && live)
      ? local
      : live
        ? { kind: "running", hooksOk: true }
        : { kind: "idle" };
  // the launch button starts the main-folder session; a numbered session's tab
  // exists only while it is live, so it never offers one
  const isMain = sessionKey === keyOf(workspace.id, MAIN_LABEL);
  // the reindex command comes from the workspace's own graph source — the
  // panel never names gitnexus, so a graphify workspace gets `/graphify .`
  const [reindexCommand, setReindexCommand] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setReindexCommand(null);
    window.jarvis
      .staleReindexCommand(workspace.id)
      .then((cmd) => !cancelled && setReindexCommand(cmd));
    return () => {
      cancelled = true;
    };
  }, [workspace.id]);

  const detailWs = inbox?.workspaces.find((w) => w.id === detailId);
  const detailStatus = inbox?.statuses.find((s) => s.workspaceId === detailId);
  const detail =
    detailWs && detailStatus ? { ws: detailWs, status: detailStatus } : null;

  // Claude's text is markdown — run it through the same pipeline the
  // preview uses so bold/tables/lists read the same here. No vault to link
  // into, so both link deps are dead ends.
  const [detailHtml, setDetailHtml] = useState("");
  const [composerError, setComposerError] = useState<string | null>(null);
  // the screen's answers write straight to the pty; a missing one is reported
  // on the composer's error line, as a failed send is
  const reportWrite = (written: Promise<boolean | ReplyResult> | undefined) =>
    void written
      ?.then((ok) => {
        if (!ok) setComposerError(NO_TERMINAL);
      })
      .catch(() => setComposerError(NO_TERMINAL));
  // re-renders on this session's feed or view mode changing; the values
  // themselves are read from their module caches below
  const [, setFeedRev] = useState(0);
  const question = detail?.status.question;
  const message = question ?? detail?.status.message ?? "";
  useEffect(() => {
    let stale = false;
    if (!message) {
      setDetailHtml("");
      return;
    }
    renderNote(message, {
      resolveLink: () => null,
      loadNote: async () => null,
    }).then((html) => !stale && setDetailHtml(html));
    return () => {
      stale = true;
    };
  }, [message]);

  const applyBox = (el: HTMLElement, box: ReturnType<typeof detailBox>) => {
    el.style.left = `${box.left}px`;
    el.style.top = `${box.top}px`;
    el.style.width = `${box.width}px`;
    el.style.maxHeight = `${box.height ?? box.maxHeight}px`;
    boxRef.current = box;
    sideRef.current = box.side;
    el.dataset.side = box.side;
  };

  const boxFor = (size: MessageBoxSize, lockedSide?: DetailSide) =>
    detailBox(
      rootRef.current?.getBoundingClientRect() ?? { left: 0, right: 0, top: 0 },
      size,
      { width: window.innerWidth, height: window.innerHeight },
      lockedSide,
    );

  // offsets come from the last drawn box, which holds the clamped values; the
  // saved ones can be stale, and a stale start would make the box jump
  const offsetsOf = (box: ReturnType<typeof detailBox> | null) => ({
    ...(box?.offsetX ? { offsetX: box.offsetX } : {}),
    ...(box?.offsetY ? { offsetY: box.offsetY } : {}),
  });

  const sizeOf = (
    box: ReturnType<typeof detailBox>,
    height: number | undefined,
  ): MessageBoxSize => {
    const stored = messageBoxSize?.height;
    // box.height is clamped to the current window, so it alone could lower the maximum
    const nextHeight =
      box.height === undefined
        ? undefined
        : stored !== undefined && height !== undefined && height >= stored
          ? Math.max(stored, box.height)
          : box.height;
    return {
      width: box.width,
      ...(nextHeight === undefined ? {} : { height: nextHeight }),
      ...offsetsOf(box),
    };
  };

  const renderedSize = (el: HTMLElement): MessageBoxSize => ({
    width: el.offsetWidth,
    ...(messageBoxSize?.height !== undefined
      ? { height: messageBoxSize.height }
      : {}),
    ...offsetsOf(boxRef.current),
  });

  const saveIfChanged = (next: MessageBoxSize, from: MessageBoxSize) => {
    if (
      next.width !== from.width ||
      next.height !== from.height ||
      next.offsetX !== from.offsetX ||
      next.offsetY !== from.offsetY
    )
      onMessageBoxResize?.(next);
  };

  // Park the detail alongside the panel. Written to the element rather than to
  // state: this runs on every render (a panel drag re-renders App, hence us)
  // and a setState here would loop. A drag in flight overrides the stored size
  // so a status push mid-drag does not snap the box back.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const el = detailRef.current;
    if (!root || !el) return;
    applyBox(
      el,
      boxFor(
        dragRef.current?.size ?? messageBoxSize ?? { width: DETAIL_W },
        dragRef.current?.side,
      ),
    );
  });

  // a drag cut short by closing or switching the box must not leak into the next one
  useEffect(
    () => () => {
      dragRef.current = null;
    },
    [detailId, detail === null],
  );

  const onGripDown = (e: React.PointerEvent<HTMLElement>, edge: ResizeEdge) => {
    const el = detailRef.current;
    if (!el || e.button !== 0) return;
    const box = boxRef.current ?? boxFor(messageBoxSize ?? { width: DETAIL_W });
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    const rendered = renderedSize(el);
    const start = { ...rendered, renderedHeight: el.offsetHeight };
    dragRef.current = {
      size: rendered,
      side: sideRef.current,
      x: e.clientX,
      y: e.clientY,
      edge,
      limits: { room: box.room, topRoom: box.top - GAP },
      start,
      moved: false,
    };
  };

  const onGripMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    const el = detailRef.current;
    if (!drag || !el) return;
    drag.moved = true;
    drag.size = dragSize(
      drag.start,
      e.clientX - drag.x,
      e.clientY - drag.y,
      drag.side,
      drag.edge,
      drag.limits,
    );
    applyBox(el, boxFor(drag.size, drag.side));
  };

  const onGripUp = () => {
    const drag = dragRef.current;
    const el = detailRef.current;
    dragRef.current = null;
    if (!drag || !el) return;
    // a click without movement keeps the stored size, so the rounded rendered size is never saved
    if (!drag.moved) return;
    const box = boxFor(drag.size, drag.side);
    applyBox(el, box);
    saveIfChanged(sizeOf(box, drag.size.height), drag.start);
  };

  const onGripCancel = () => {
    dragRef.current = null;
    const el = detailRef.current;
    if (el) applyBox(el, boxFor(messageBoxSize ?? { width: DETAIL_W }));
  };

  const onGripKey = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const el = detailRef.current;
    if (
      !el ||
      (e.key !== "ArrowLeft" &&
        e.key !== "ArrowRight" &&
        e.key !== "ArrowUp" &&
        e.key !== "ArrowDown")
    )
      return;
    e.preventDefault();
    const rendered = renderedSize(el);
    const next = stepSize(rendered, e.key, sideRef.current, el.offsetHeight);
    const box = boxFor(next, sideRef.current);
    applyBox(el, box);
    saveIfChanged(sizeOf(box, next.height), rendered);
  };

  useEffect(() => {
    ensureSubscribed();
    return onTerminalExit((id, code) =>
      setLocalStatuses((m) => ({ ...m, [id]: { kind: "exited", code } })),
    );
  }, []);
  // Attach the active workspace's terminal element to the panel and keep the
  // pty's cols/rows in step with it. One ResizeObserver covers all the ways
  // the element can change size — window resize, panel drag/resize.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const e = entryFor(sessionKey);
    host.replaceChildren(e.el);
    const refit = () => {
      e.fit.fit();
      window.jarvis.ptyResize(sessionKey, e.term.cols, e.term.rows);
    };
    refit();
    const observer = new ResizeObserver(refit);
    observer.observe(host);
    return () => {
      observer.disconnect();
      releaseDetached(sessionKey);
    };
  }, [sessionKey]);

  useEffect(() => {
    loadSession(sessionKey);
    setComposerError(null);
    const bump = (key: string) => {
      if (key === sessionKey) setFeedRev((n) => n + 1);
    };
    const offFeed = onSessionFeed(bump);
    const offMode = onViewMode(bump);
    return () => {
      offFeed();
      offMode();
    };
  }, [sessionKey]);
  // An agent without a session view shows the terminal only. The ask panel,
  // permission card, status line and `/` list read Claude's own hooks and
  // files, so only Claude gets them.
  const claudeTab = agent === "claude";
  const hasScreen = hasSessionView(agent);
  // another agent's startup prompts draw only in its terminal, so its tab
  // shows the terminal until agent-view hears its first hook
  const mode: ViewMode = hasScreen
    ? getViewMode(sessionKey, claudeTab ? "screen" : "raw")
    : "raw";
  const statusLine = statusLineFor(sessionKey);

  // Separate from the mount effect above, and keyed on visibility: the boot
  // sequence holds this panel behind `visibility: hidden` until its stage, and
  // a focus call inside a hidden subtree is a silent no-op. The screen's
  // composer takes the keys in screen mode, the xterm in raw mode. On home the
  // panel stays mounted as the inbox strip, so opening it to the full panel
  // is what focuses it there.
  useEffect(() => {
    if (visible === false || inboxOnly) return;
    if (mode === "screen")
      screenRef.current?.querySelector("textarea")?.focus();
    else entryFor(sessionKey).term.focus();
  }, [sessionKey, visible, mode, inboxOnly]);

  const launch = (dangerous = false) => {
    const e = entryFor(sessionKey);
    e.fit.fit();
    window.jarvis
      .ptyLaunch(
        workspace.id,
        "main",
        e.term.cols,
        e.term.rows,
        dangerous,
        model,
      )
      .then(({ ok, hooksOk }) => {
        if (!ok) {
          e.term.writeln(
            "\x1b[31m[jarvis] could not start a terminal — is the claude CLI on PATH?\x1b[0m",
          );
          return;
        }
        if (!hooksOk)
          e.term.writeln(
            "\x1b[33m[jarvis] .claude/settings.local.json unparseable — hooks not installed; the graph won't highlight\x1b[0m",
          );
        setLocalStatuses((m) => ({
          ...m,
          [sessionKey]: { kind: "running", hooksOk },
        }));
      })
      .catch((err) => {
        // spawn failure — most likely the claude CLI isn't installed/on PATH
        e.term.writeln(`\x1b[31m[jarvis] launch failed: ${err}\x1b[0m`);
      });
  };

  return (
    // inbox-only sizes to its rows, so it must not claim the panel's height
    <div
      ref={rootRef}
      className={"relative flex flex-col " + (inboxOnly ? "" : "h-full")}
    >
      {header}
      {inbox && (
        <div
          className={
            "min-h-0 " +
            (inboxOnly ? "" : "max-h-[45%] flex-none border-b border-edge")
          }
          data-testid="terminal-inbox"
        >
          <Inbox
            workspaces={inbox.workspaces}
            statuses={inbox.statuses}
            activeId={detailId}
            onSelect={(ws) =>
              setDetailId((id) => (id === ws.id ? null : ws.id))
            }
            onDismiss={(ws) => {
              window.jarvis.dismissInbox(ws.id);
              setDetailId((id) => (id === ws.id ? null : id));
            }}
          />
        </div>
      )}
      {detail && (
        // Sits beside the panel, floating over the graph. Panel's body clips
        // its children (overflow-hidden), so an absolute box placed outside the
        // panel renders to nothing — fixed escapes the clip (no ancestor sets a
        // transform) and the layout effect above puts it back alongside.
        <div
          ref={detailRef}
          className={`group fixed z-30 flex flex-col shadow-[0_18px_50px_-20px_rgba(0,0,0,0.8),0_0_0_1px_rgba(34,211,238,0.06)] backdrop-blur-[2px] ${GLASS}`}
          data-testid="inbox-detail"
        >
          <div className={FRAME + " -inset-1.5"}>
            <span className="hud-c3" />
            <span className="hud-c4" />
          </div>
          {/* state bar: the panel says which state it is before you read it */}
          <span
            className={`absolute top-3.5 bottom-3.5 -left-px w-0.5 rounded-full bg-gradient-to-b to-transparent ${BAR[displayKind(detail.status)]}`}
          />
          <div
            className="flex flex-none items-center gap-2.5 border-b border-accent/20 px-3"
            style={{ height: TITLE_BAR_H }}
          >
            <span className="truncate font-semibold text-ink">
              {detail.ws.name}
            </span>
            <span
              className={`flex-none rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tracking-[0.1em] uppercase ${PILL[displayKind(detail.status)]}`}
            >
              {PILL_LABEL[displayKind(detail.status)]}
            </span>
            <span className="ml-auto flex-none text-[12px] text-ink-dim tabular-nums">
              {relativeTime(detail.status.since, Date.now())}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {message ? (
              <>
                <div className="mb-2.5 text-[11px] tracking-[0.16em] text-accent uppercase">
                  {question ? "Question" : "Last reply"}
                </div>
                <div
                  className="preview-body font-sans text-[13px] leading-relaxed text-ink [&_p]:whitespace-pre-line [&_h1]:text-[1.15em] [&_h2]:text-[1.05em] [&_h3]:text-[1em]"
                  dangerouslySetInnerHTML={{ __html: detailHtml }}
                />
              </>
            ) : (
              // a session that has only just launched has neither call nor
              // message — say so, so an empty panel doesn't read as a broken one
              <div className="font-mono text-[13px] break-words text-ink-dim">
                {detail.status.call || "nothing yet this session"}
              </div>
            )}
          </div>
          {DETAIL_HANDLES.map(([edge, cls]) => (
            <div
              key={edge}
              data-testid={`inbox-detail-resize-${edge}`}
              className={"absolute z-[1] touch-none select-none " + cls}
              onPointerDown={(e) => onGripDown(e, edge)}
              onPointerMove={onGripMove}
              onPointerUp={onGripUp}
              onPointerCancel={onGripCancel}
            />
          ))}
          <button
            type="button"
            aria-label="Resize message box"
            className="absolute bottom-0 z-[1] h-5 w-5 touch-none select-none group-data-[side=left]:left-0 group-data-[side=left]:cursor-nesw-resize group-data-[side=right]:right-0 group-data-[side=right]:cursor-nwse-resize"
            onPointerDown={(e) =>
              onGripDown(e, sideRef.current === "left" ? "sw" : "se")
            }
            onPointerMove={onGripMove}
            onPointerUp={onGripUp}
            onPointerCancel={onGripCancel}
            onKeyDown={onGripKey}
          />
        </div>
      )}
      {(notice || composerError) && !inboxOnly && (
        <div
          className="flex flex-none items-center gap-2 border-b border-edge px-3 py-1 text-[12px] text-warm"
          data-testid="terminal-notice"
        >
          <span className="min-w-0 flex-1 break-words">
            {notice || composerError}
          </span>
          {notice && noticeAction && (
            <button
              className="flex-none cursor-pointer text-[10px] text-ink-dim hover:text-accent"
              onClick={() => {
                noticeAction.run();
                onDismissNotice?.();
              }}
            >
              {noticeAction.label}
            </button>
          )}
          <button
            className="flex-none cursor-pointer text-[10px] text-ink-dim hover:text-accent"
            title="Dismiss"
            onClick={() =>
              notice ? onDismissNotice?.() : setComposerError(null)
            }
          >
            ✕
          </button>
        </div>
      )}
      <div
        className="relative flex min-h-0 flex-1 flex-col"
        data-testid="terminal-body"
        hidden={inboxOnly}
      >
        <div className="flex flex-none items-center justify-end gap-3 border-b border-accent/20 px-2.5 py-1">
          {/* mr-auto holds the mark on the left while the view switch
              stays on the right */}
          <span data-testid="agent-mark" className={AGENT_MARK + " mr-auto"}>
            {AGENT_LABELS[agent]}
          </span>
          {reindexCommand && status.kind === "running" && (
            <button
              className={LBL_AM + " cursor-pointer"}
              title={`Graph is behind HEAD — type \`${reindexCommand}\``}
              onClick={() =>
                mode === "screen"
                  ? appendDraft(sessionKey, reindexCommand)
                  : window.jarvis.ptyInput(sessionKey, reindexCommand)
              }
            >
              index stale
            </button>
          )}
          {hasScreen && (
            <Segmented
              options={VIEW_OPTIONS}
              value={mode}
              onChange={(next) => setViewMode(sessionKey, next)}
            />
          )}
        </div>
        {!isMain && status.kind === "exited" && (
          <div className="mx-3 mt-2 flex-none border-l-2 border-warm pl-2 text-[12px] text-ink-muted">
            This session crashed (exit code {status.code}). Its files stay on
            disk. Close the tab when you are done with it.
          </div>
        )}
        {hasScreen && mode === "raw" && wasAutoFlipped(sessionKey) && (
          <div className="mx-3 mt-2 flex-none border-l-2 border-warm pl-2 text-[12px] text-ink-muted">
            Close it here, then switch back to screen. Your next prompt also
            switches back.
          </div>
        )}
        {/* The xterm host keeps its box in both modes: the ResizeObserver
            fits the pty to it, and a host with no box is zero columns. */}
        <div className="relative min-h-0 flex-1">
          <div
            ref={hostRef}
            className="h-full w-full"
            data-testid="terminal-host"
          />
          {hasScreen && (
            <div
              ref={screenRef}
              className="absolute inset-0 bg-panel"
              data-testid="session-screen-layer"
              hidden={mode === "raw"}
            >
              <SessionScreen
                sessionKey={sessionKey}
                items={itemsFor(sessionKey)}
                status={sessionStatus}
                ask={claudeTab ? ask : undefined}
                permissionCard={claudeTab}
                onAskAnswer={(writes) => {
                  const written = onAskAnswer?.(writes);
                  // a text reply that is refused stays in the caller's hands
                  if (ask?.source !== "text") reportWrite(written);
                  return written;
                }}
                onAskSkip={onAskSkip}
                onOpenDoc={onOpenDoc}
                onOpenGit={onOpenGit}
                onWrite={(data) =>
                  reportWrite(window.jarvis.ptyInput(sessionKey, data))
                }
                onShowRaw={() => setViewMode(sessionKey, "raw")}
                footer={
                  <>
                    <Composer
                      sessionKey={sessionKey}
                      files={files}
                      currentModel={modelOf(statusLine)}
                      history={historyEntries(itemsFor(sessionKey))}
                      awaitingAnswer={
                        (!!ask && ask.source !== "text") ||
                        sessionStatus.kind === "blocked" ||
                        sessionStatus.kind === "asking"
                      }
                      onError={setComposerError}
                      slashList={claudeTab}
                    />
                    {claudeTab && (
                      <StatusLine view={statusLine} now={Date.now()} />
                    )}
                  </>
                }
              />
            </div>
          )}
        </div>
        {isMain && status.kind !== "running" && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-panel/80">
            <div className="flex gap-1.5" data-testid="launch-model">
              {MODELS.map(({ value, label }) => (
                <button
                  key={value}
                  className={
                    "cursor-pointer rounded-md border px-2.5 py-1 text-[13px] " +
                    (model === value
                      ? "border-accent text-accent"
                      : "border-edge text-ink-dim hover:border-accent hover:text-accent")
                  }
                  onClick={() => setModel(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              className="cursor-pointer rounded-md border border-edge px-4 py-2 text-[13px] text-ink-dim hover:border-accent hover:text-accent"
              onClick={() => launch()}
            >
              {status.kind === "exited"
                ? `Relaunch Claude — exited (${status.code})`
                : "Launch Claude"}
            </button>
            <button
              className="cursor-pointer rounded-md border border-amber-500/40 px-4 py-2 text-[13px] text-amber-400 hover:border-amber-400 hover:text-amber-300"
              title="claude --dangerously-skip-permissions"
              onClick={() => {
                if (!armed) {
                  setArmed(true);
                  return;
                }
                setArmed(false);
                launch(true);
              }}
            >
              {armed
                ? "Click again — edits and shell run unprompted"
                : "Launch without permission prompts"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
