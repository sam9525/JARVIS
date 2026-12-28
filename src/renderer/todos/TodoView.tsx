import React, { useLayoutEffect, useRef, useState } from "react";
import type { Todo, TodoOp, TodoOpResult } from "../../shared/types";
import TaskText from "./TaskText";

const NO_HUE = "#5a7a8a";

/** One task read in full, with the two things you can do to it from here. */
export default function TodoView({
  todo,
  title,
  project,
  colors,
  onOp,
  onEdit,
  onClose,
  onContentHeight,
}: {
  todo: Todo;
  title: string | null;
  /** "" for Personal */
  project: string;
  colors: Record<string, string>;
  onOp(op: TodoOp): Promise<TodoOpResult>;
  onEdit(): void;
  onClose(): void;
  /** The height at which nothing scrolls; sent on mount and when it changes. */
  onContentHeight?(px: number): void;
}) {
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const reportRef = useRef(onContentHeight);
  reportRef.current = onContentHeight;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const text = textRef.current;
    if (!root || !text) return;
    let last = -1;
    const measure = () => {
      const style = getComputedStyle(root);
      const rows = [...root.children];
      const gap = parseFloat(style.rowGap) || 0;
      const others = rows
        .filter((row) => row !== text)
        .reduce((sum, row) => sum + (row as HTMLElement).offsetHeight, 0);
      // flex-1 stretches the text to the panel, so read it at its own size
      text.style.flex = "none";
      const textHeight = text.scrollHeight;
      text.style.flex = "";
      const px = Math.ceil(
        textHeight +
          others +
          gap * (rows.length - 1) +
          (parseFloat(style.paddingTop) || 0) +
          (parseFloat(style.paddingBottom) || 0),
      );
      if (px === last) return;
      last = px;
      reportRef.current?.(px);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    observer.observe(text);
    return () => observer.disconnect();
  }, [todo, title, error]);

  const remove = async () => {
    const r = await onOp({ kind: "delete", line: todo.line, raw: todo.raw });
    if (r.ok) onClose();
    else setError(`Not deleted: ${r.error}`);
  };

  return (
    <div
      ref={rootRef}
      data-testid="todo-view"
      className="@container flex h-full flex-col gap-2 px-2.5 pt-2 pb-2.5 text-[12px]"
    >
      {title && (
        <div
          data-testid="todo-view-title"
          className={`text-[13px] font-semibold break-words ${todo.done ? "text-ink-dim line-through" : "text-ink"}`}
        >
          {title}
        </div>
      )}
      <div
        ref={textRef}
        className={`min-h-0 flex-1 overflow-y-auto text-[13px] leading-normal break-words whitespace-pre-wrap ${todo.done ? "text-ink-dim line-through" : "text-ink"}`}
      >
        <TaskText text={todo.text} done={todo.done} chart />
      </div>
      {todo.checks.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-[12px]">
          {todo.checks.map((c) => (
            <li
              key={c.line}
              data-testid="todo-check"
              className={`break-words ${c.done ? "text-ink-dim line-through" : "text-ink"}`}
            >
              {c.text}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-edge py-px pr-2 pl-1.5">
          <span
            className="h-[7px] w-[7px] rounded-full"
            style={{ background: colors[project] ?? NO_HUE }}
          />
          {project || "Personal"}
        </span>
        {todo.created && <span className="tabular-nums">{todo.created}</span>}
        <span>{todo.done ? "Done" : todo.working ? "Working" : "Open"}</span>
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
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => void remove()}
          className="cursor-pointer rounded border border-edge px-2.5 py-0.5 text-[11.5px] text-ink-muted hover:text-ink"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={onEdit}
          className="cursor-pointer rounded border border-accent px-2.5 py-0.5 text-[11.5px] text-accent"
        >
          Edit
        </button>
      </div>
    </div>
  );
}
