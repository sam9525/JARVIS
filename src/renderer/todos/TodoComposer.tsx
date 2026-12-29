import React, { useRef, useState } from "react";
import { cleanText } from "../../shared/task-text";
import type { Todo, TodoOp, TodoOpResult } from "../../shared/types";

const NO_HUE = "#5a7a8a";

/** what the composer was opened for; `project` is "" for Personal */
export type ComposeRequest =
  { mode: "add" } | { mode: "edit"; todo: Todo; project: string };

// Mounted fresh for each request (the owner keys it), so the draft starts
// from the request and never from whatever the last one left behind.
export default function TodoComposer({
  request,
  chartTitle,
  projects,
  colors,
  onOp,
  onClose,
}: {
  request: ComposeRequest;
  /** shown in an empty title box; an edit never writes it to TODO.md */
  chartTitle?: string | null;
  projects: string[];
  colors: Record<string, string>;
  onOp(op: TodoOp): Promise<TodoOpResult>;
  onClose(): void;
}) {
  const [title, setTitle] = useState(
    request.mode === "edit" ? (request.todo.title ?? "") : "",
  );
  const titleRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(
    request.mode === "edit" ? request.todo.text : "",
  );
  const [project, setProject] = useState(
    request.mode === "edit" ? request.project : "",
  );
  const [error, setError] = useState<string | null>(null);

  // a refused op keeps what was typed and says why
  const submit = async () => {
    if (!text.trim()) {
      if (request.mode === "edit") onClose();
      return;
    }
    const typed = cleanText(title);
    // an untouched title stays out of the op, so the line keeps one that is
    // longer than the box lets a person type
    const retitled =
      request.mode === "edit" && typed !== cleanText(request.todo.title ?? "");
    const op: TodoOp =
      request.mode === "add"
        ? {
            kind: "add",
            title: typed || null,
            text,
            project: project || null,
          }
        : {
            kind: "edit",
            line: request.todo.line,
            raw: request.todo.raw,
            text,
            project: project || null,
            ...(retitled && { title: typed || null }),
          };
    const r = await onOp(op);
    if (!r.ok) {
      setError(
        r.error === "stale"
          ? "This task changed meanwhile. Copy your text, close this box and open the task again."
          : `Not saved: ${r.error}`,
      );
      return;
    }
    setError(null);
    // an add stays open for the next task, keeping the chosen project
    if (request.mode === "add") {
      setTitle("");
      setText("");
      titleRef.current?.focus();
    } else onClose();
  };

  // a token that names no workspace still shows, so an edit never silently
  // drops a project the list does not know
  const choices =
    project && !projects.includes(project) ? [...projects, project] : projects;
  // a trailing "@partial" offers the projects it could name; picking one
  // moves it from the text to the project, since TODO.md refuses text that
  // ends in @word
  const mention = /(^|\s)@(\S*)$/.exec(text);
  const matches = mention
    ? projects.filter((p) =>
        p
          .toLowerCase()
          .replace(/\s+/g, "-")
          .startsWith(mention[2].toLowerCase()),
      )
    : [];
  const pickMention = (p: string) => {
    setProject(p);
    setText(text.slice(0, mention?.index ?? text.length).trimEnd());
  };

  const chip = (value: string, label: string) => {
    const hue = colors[value] ?? NO_HUE;
    const selected = project === value;
    return (
      <button
        key={label}
        type="button"
        aria-pressed={selected}
        onClick={() => setProject(value)}
        style={
          selected
            ? {
                borderColor: hue,
                background: `color-mix(in srgb, ${hue} 14%, transparent)`,
              }
            : undefined
        }
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-edge py-px pr-2 pl-1.5 text-[11px] ${selected ? "text-ink" : "text-ink-muted hover:text-ink"}`}
      >
        <span
          className="h-[7px] w-[7px] rounded-full"
          style={{ background: hue }}
        />
        {label}
      </button>
    );
  };

  return (
    <div
      data-testid="todo-composer"
      className="flex h-full flex-col gap-2 px-2.5 pt-2 pb-2.5 text-[12px]"
    >
      <input
        ref={titleRef}
        autoFocus={request.mode === "add"}
        aria-label="Task title"
        maxLength={60}
        placeholder={chartTitle || "Short title (optional)"}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            textRef.current?.focus();
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="rounded border border-edge bg-abyss px-2 py-1 text-[13px] font-semibold text-ink outline-none placeholder:font-normal placeholder:text-ink-dim focus:border-accent"
      />
      <textarea
        ref={textRef}
        autoFocus={request.mode === "edit"}
        aria-label="Task text"
        placeholder="What needs doing?"
        value={text}
        // one task is one line of TODO.md: a pasted newline becomes a space
        onChange={(e) => setText(e.target.value.replace(/\s*\n\s*/g, " "))}
        onKeyDown={(e) => {
          // the composer owns Enter and Esc; an open preview's window-level
          // Esc must not close it from inside a text field
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (matches.length > 0) pickMention(matches[0]);
            else void submit();
          }
          if (e.key === "Tab" && matches.length > 0) {
            e.preventDefault();
            pickMention(matches[0]);
          }
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="min-h-20 flex-1 resize-none rounded border border-edge bg-abyss px-2 py-1.5 text-[13px] leading-normal text-ink outline-none focus:border-accent"
      />
      {matches.length > 0 && (
        <div
          data-testid="todo-mentions"
          role="listbox"
          className="flex flex-wrap gap-1.5"
        >
          {matches.map((p) => (
            <button
              key={p}
              type="button"
              role="option"
              aria-selected={p === matches[0]}
              onClick={() => pickMention(p)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent py-px pr-2 pl-1.5 text-[11px] text-ink"
            >
              <span
                className="h-[7px] w-[7px] rounded-full"
                style={{ background: colors[p] ?? NO_HUE }}
              />
              @{p}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {chip("", "Personal")}
        {choices.map((p) => chip(p, p))}
      </div>
      {error && (
        <div
          data-testid="todo-error"
          role="alert"
          className="text-[11.5px] text-ink-dim"
        >
          {error}
        </div>
      )}
      <div className="flex items-center gap-2 text-[10.5px] text-ink-dim">
        <span>
          Enter to {request.mode === "add" ? "add" : "save"} · Esc to close
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded border border-edge px-2.5 py-0.5 text-[11.5px] text-ink-muted hover:text-ink"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent"
        >
          {request.mode === "add" ? "Add" : "Save"}
        </button>
      </div>
    </div>
  );
}
