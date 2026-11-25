import React, { useEffect, useRef, useState } from "react";
import type { SlashCommand } from "../../main/slash-commands";
import type { TranscriptSummary } from "../../main/transcript-list";
import { relativeTime } from "../home/relative-time";
import {
  ANSWER_FIRST,
  BOX_KEY_STEP_PX,
  BUILT_IN_COMMANDS,
  MODELS,
  NO_TERMINAL,
  atQuery,
  dragMinHeight,
  flipsToRaw,
  insertAt,
  matchCommands,
  matchFiles,
  pickerFor,
  sendPrompt,
  slashQuery,
} from "./composer-logic";
import { LBL } from "../ui/hud";
import { getDraft, onDraft, setDraft } from "./drafts";
import { dropInsertion } from "./drop-paths";
import Picker, { type PickerItem } from "./Picker";
import {
  NOT_BROWSING,
  onFirstLine,
  onLastLine,
  stepHistory,
  type HistoryState,
} from "./prompt-history";
import { setViewMode } from "./view-mode";
import { markTerminalTyped } from "../terminal/typed-signal";

type ComposerProps = {
  sessionKey: string;
  files: string[];
  currentModel: string;
  history?: string[];
  // a permission prompt or question is open, where Enter picks an option
  awaitingAnswer?: boolean;
  onError: (msg: string | null) => void;
  // false for an agent whose commands and pickers are not Claude Code's
  slashList?: boolean;
};

const IMAGE_EXT: Record<string, "png" | "jpg" | "gif" | "webp"> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

function highlight(path: string, query: string): React.ReactNode {
  const at = query ? path.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return path;
  return (
    <>
      {path.slice(0, at)}
      <b className="font-normal text-accent">
        {path.slice(at, at + query.length)}
      </b>
      {path.slice(at + query.length)}
    </>
  );
}

export default function Composer({
  sessionKey,
  files,
  currentModel,
  history = [],
  awaitingAnswer = false,
  onError,
  slashList = true,
}: ComposerProps) {
  const [text, setText] = useState(() => getDraft(sessionKey));
  const [caret, setCaret] = useState(text.length);
  const [index, setIndex] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [sessions, setSessions] = useState<TranscriptSummary[]>([]);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const pendingCaret = useRef<number | null>(null);
  const sending = useRef(false);
  const dragStart = useRef<{ y: number; height: number } | null>(null);
  const browsing = useRef<HistoryState>(NOT_BROWSING);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    browsing.current = NOT_BROWSING;
    boxRef.current?.style.removeProperty("min-height");
    setIndex(0);
    setClosedFor(null);
    setText(getDraft(sessionKey));
    return onDraft((key) => {
      if (key === sessionKey) setText(getDraft(sessionKey));
    });
  }, [sessionKey]);

  // the caret can only move once the textarea holds the inserted text
  useEffect(() => {
    if (pendingCaret.current === null) return;
    const to = pendingCaret.current;
    pendingCaret.current = null;
    boxRef.current?.setSelectionRange(to, to);
    setCaret(to);
  }, [text]);

  const picker = !slashList || closedFor === text ? null : pickerFor(text);
  useEffect(() => {
    if (picker !== "resume") return;
    let live = true;
    window.jarvis
      .listTranscripts(sessionKey)
      .then((list) => {
        if (live) setSessions(list);
      })
      .catch(() => onErrorRef.current("could not list past sessions"));
    return () => {
      live = false;
    };
  }, [picker, sessionKey]);

  const slashing = slashList && text.startsWith("/");
  useEffect(() => {
    setCommands([]);
    if (!slashing) return;
    let live = true;
    window.jarvis
      .listCommands(sessionKey)
      .then((list) => {
        if (live) setCommands(list);
      })
      .catch(() => onErrorRef.current("could not list commands"));
    return () => {
      live = false;
    };
  }, [slashing, sessionKey]);

  // a recalled draft is history, not a command being typed
  const commandQuery =
    picker || closedFor === text || browsing.current.pos !== null
      ? null
      : slashQuery(text);
  const commandMatches =
    commandQuery === null ? [] : matchCommands(commands, commandQuery);
  const at = picker || closedFor === text ? null : atQuery(text, caret);
  const matches = at ? matchFiles(files, at.query) : [];
  const popup = picker
    ? "picker"
    : commandMatches.length > 0
      ? "commands"
      : matches.length > 0
        ? "files"
        : null;

  const current = MODELS.find((m) => m.value === currentModel.toLowerCase());
  const pickerItems: PickerItem[] =
    picker === "model"
      ? MODELS.map((m) => ({
          id: m.value,
          label: m.label,
          note: m === current ? "current" : m.note,
          current: m === current,
        }))
      : picker === "resume"
        ? sessions.map((s) => ({
            id: s.sessionId,
            label: s.title || "untitled",
            note: `${relativeTime(s.mtime, Date.now())} · ${s.prompts} msgs`,
          }))
        : [];
  const itemCount =
    popup === "files"
      ? matches.length
      : popup === "commands"
        ? commandMatches.length
        : pickerItems.length;

  function edit(next: string, nextCaret: number): void {
    browsing.current = NOT_BROWSING;
    // the model picker opens on the model in use, so Enter keeps it
    setIndex(
      pickerFor(next) === "model" && current ? MODELS.indexOf(current) : 0,
    );
    setClosedFor(null);
    setCaret(nextCaret);
    setDraft(sessionKey, next);
  }

  // The draft clears before the writes, so a second Enter finds nothing to
  // send and typing during the gap is kept; a failed send puts the prompt back.
  async function submit(prompt: string): Promise<void> {
    if (!prompt.trim() || sending.current) return;
    if (awaitingAnswer) {
      onError(ANSWER_FIRST);
      return;
    }
    sending.current = true;
    browsing.current = NOT_BROWSING;
    setDraft(sessionKey, "");
    boxRef.current?.style.removeProperty("min-height");
    setCaret(0);
    const sent = await sendPrompt(
      sessionKey,
      prompt,
      window.jarvis.ptyInput,
    ).catch(() => false);
    sending.current = false;
    if (!sent) {
      const typed = getDraft(sessionKey);
      setDraft(sessionKey, typed ? `${prompt} ${typed}` : prompt);
      onError(NO_TERMINAL);
      return;
    }
    onError(null);
    if (flipsToRaw(prompt)) setViewMode(sessionKey, "raw", true);
  }

  function chooseFile(path: string): void {
    if (!at) return;
    const next = insertAt(text, at.start, caret, path);
    pendingCaret.current = next.caret;
    edit(next.text, next.caret);
  }

  function chooseCommand(name: string): void {
    const inserted = `/${name} `;
    pendingCaret.current = inserted.length;
    edit(inserted, inserted.length);
  }

  function choosePicker(id: string): void {
    void submit(picker === "model" ? `/model ${id}` : `/resume ${id}`);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>): void {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    // Only Enter sends an exact name; Tab and a click always insert it.
    const typedName = slashQuery(text);
    const exactBuiltIn =
      !picker &&
      BUILT_IN_COMMANDS.includes(text) &&
      !commands.some((c) => c.name === typedName);
    const exactLoaded =
      popup === "commands" && commandMatches[index]?.name === typedName;
    if (e.key === "Enter" && !e.shiftKey && (exactBuiltIn || exactLoaded)) {
      e.preventDefault();
      void submit(text);
      return;
    }
    if (popup && itemCount > 0) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : itemCount - 1;
        setIndex((index + step) % itemCount);
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        if (popup === "files") chooseFile(matches[index]);
        else if (popup === "commands")
          chooseCommand(commandMatches[index].name);
        else choosePicker(pickerItems[index].id);
        return;
      }
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const caretAt = e.currentTarget.selectionStart;
      const up = e.key === "ArrowUp";
      if (up ? onFirstLine(text, caretAt) : onLastLine(text, caretAt)) {
        const move = stepHistory(
          history,
          browsing.current,
          text,
          up ? "up" : "down",
        );
        if (move) {
          e.preventDefault();
          const end = move.text.length;
          edit(move.text, end);
          browsing.current = move.state;
          // an unchanged text never re-runs the [text] effect, so move the caret now
          if (move.text !== text) pendingCaret.current = end;
          else boxRef.current?.setSelectionRange(end, end);
          return;
        }
      }
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (popup) setClosedFor(text);
      else {
        // a bare Esc dismisses an open question, so its panel goes too
        markTerminalTyped(sessionKey);
        void window.jarvis
          .ptyInput(sessionKey, "\x1b")
          .then((ok) => onError(ok ? null : NO_TERMINAL))
          .catch(() => onError(NO_TERMINAL));
      }
      return;
    }
    // an empty popup (no past sessions) leaves Enter to send what was typed
    if (e.key === "Enter" && !e.shiftKey && (!popup || itemCount === 0)) {
      e.preventDefault();
      void submit(text);
    }
  }

  function growTo(draggedUp: number, startHeight: number): void {
    boxRef.current?.style.setProperty(
      "min-height",
      dragMinHeight(startHeight, draggedUp),
    );
  }

  function onGripDown(e: React.PointerEvent<HTMLDivElement>): void {
    const height = boxRef.current?.offsetHeight;
    if (height === undefined) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = { y: e.clientY, height };
    e.currentTarget.dataset.dragging = "";
  }

  function onGripMove(e: React.PointerEvent<HTMLDivElement>): void {
    const start = dragStart.current;
    if (start) growTo(start.y - e.clientY, start.height);
  }

  function onGripEnd(e: React.PointerEvent<HTMLDivElement>): void {
    dragStart.current = null;
    delete e.currentTarget.dataset.dragging;
  }

  function onGripKey(e: React.KeyboardEvent<HTMLDivElement>): void {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const height = boxRef.current?.offsetHeight;
    if (height === undefined) return;
    growTo(e.key === "ArrowUp" ? BOX_KEY_STEP_PX : -BOX_KEY_STEP_PX, height);
  }

  async function onPaste(
    e: React.ClipboardEvent<HTMLTextAreaElement>,
  ): Promise<void> {
    const item = Array.from(e.clipboardData.items).find(
      (i) => i.kind === "file" && IMAGE_EXT[i.type],
    );
    const file = item?.getAsFile();
    if (!item || !file) return;
    e.preventDefault();
    const { selectionStart, selectionEnd } = e.currentTarget;
    try {
      const path = await saveImage(file, IMAGE_EXT[item.type]);
      insertAtSelection(`${path} `, selectionStart, selectionEnd);
    } catch {
      onError("could not save the pasted image");
    }
  }

  function saveImage(file: File, ext: "png" | "jpg" | "gif" | "webp") {
    return file
      .arrayBuffer()
      .then((buffer) =>
        window.jarvis.savePastedImage(new Uint8Array(buffer), ext),
      );
  }

  // the draft may have changed (typing, dictation) while an image saved
  function insertAtSelection(
    inserted: string,
    selectionStart: number,
    selectionEnd: number,
  ): void {
    const latest = getDraft(sessionKey);
    const start = Math.min(selectionStart, latest.length);
    const end = Math.min(Math.max(selectionEnd, start), latest.length);
    pendingCaret.current = start + inserted.length;
    edit(
      latest.slice(0, start) + inserted + latest.slice(end),
      pendingCaret.current,
    );
  }

  function dragHasFiles(e: React.DragEvent): boolean {
    return Array.from(e.dataTransfer.types).includes("Files");
  }

  function onDragEnter(e: React.DragEvent): void {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragOver(e: React.DragEvent): void {
    if (dragHasFiles(e)) e.preventDefault();
  }

  function onDragLeave(e: React.DragEvent): void {
    if (!dragHasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  async function onDrop(e: React.DragEvent): Promise<void> {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const dropped = Array.from(e.dataTransfer.files);
    const selectionStart = boxRef.current?.selectionStart ?? text.length;
    const selectionEnd = boxRef.current?.selectionEnd ?? selectionStart;
    const paths: string[] = [];
    const skipped: string[] = [];
    for (const file of dropped) {
      const diskPath = window.jarvis.pathForFile(file);
      if (diskPath) {
        paths.push(diskPath);
        continue;
      }
      const ext = IMAGE_EXT[file.type];
      try {
        if (!ext) throw new Error("not an image");
        paths.push(await saveImage(file, ext));
      } catch {
        skipped.push(file.name || "a dropped item");
      }
    }
    if (skipped.length) onError(`could not attach ${skipped.join(", ")}`);
    const inserted = dropInsertion(paths);
    if (!inserted) return;
    insertAtSelection(inserted, selectionStart, selectionEnd);
    boxRef.current?.focus();
  }

  return (
    <div className="relative">
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Drag to make the message box taller"
        aria-valuetext="Message box height"
        tabIndex={0}
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={onGripDown}
        onPointerMove={onGripMove}
        onPointerUp={onGripEnd}
        onPointerCancel={onGripEnd}
        onKeyDown={onGripKey}
        className="group absolute inset-x-0 -top-1 z-[1] flex h-2 cursor-ns-resize touch-none items-center justify-center"
      >
        <i className="block h-0.5 w-8 bg-edge group-hover:bg-accent group-data-[dragging]:bg-accent" />
      </div>
      {popup === "files" && (
        <Picker
          title="Files"
          activeIndex={index}
          onChoose={chooseFile}
          items={matches.map((p) => ({
            id: p,
            label: highlight(p, at?.query ?? ""),
            mono: true,
          }))}
        />
      )}
      {popup === "commands" && (
        <Picker
          title="Commands"
          activeIndex={index}
          onChoose={chooseCommand}
          items={commandMatches.map((c) => ({
            id: c.name,
            label: `/${c.name}`,
            note: c.description,
            mono: true,
          }))}
        />
      )}
      {popup === "picker" && (
        <Picker
          title={
            picker === "model"
              ? "Switch model · sends /model <name>"
              : "Resume a session · sends /resume <id>"
          }
          activeIndex={index}
          onChoose={choosePicker}
          items={pickerItems}
        />
      )}
      <div
        data-drop-zone=""
        className="relative"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <textarea
          ref={boxRef}
          value={text}
          placeholder="Message Claude"
          onChange={(e) => edit(e.target.value, e.target.selectionStart)}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          className="block min-h-[54px] max-h-[min(60cqh,calc(100cqh_-_130px))] w-full [field-sizing:content] resize-none border border-accent bg-transparent px-2.5 py-2 font-sans text-[12.5px] text-ink outline-none placeholder:text-ink-dim"
        />
        {dragging && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 border border-dashed border-accent bg-[color-mix(in_srgb,var(--color-accent)_5%,var(--color-abyss))]">
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-accent"
            >
              <path d="M12 3v12" />
              <path d="M7 10l5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
            <span className={`${LBL} text-accent`}>Drop to attach</span>
          </div>
        )}
      </div>
    </div>
  );
}
