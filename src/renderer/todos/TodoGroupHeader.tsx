import React from "react";

export default function TodoGroupHeader({
  label,
  count,
  color,
  onOpenProject,
}: {
  label: string;
  count: number;
  color?: string;
  onOpenProject?(name: string): void;
}) {
  return (
    <div className="group/header flex items-center gap-1.5 px-4 pt-1 text-[11px] text-ink-muted">
      <span
        className={`h-3 w-[3px] shrink-0 ${color ? "" : "bg-ink-dim"}`}
        style={
          color
            ? { background: color, boxShadow: `0 0 6px ${color}` }
            : undefined
        }
      />
      <span data-testid="todo-group-name">{label}</span>
      <span className="rounded-full border border-edge px-1.5 text-[10px] tabular-nums">
        {count}
      </span>
      {color && onOpenProject && (
        <button
          title={`Open ${label}`}
          onClick={() => onOpenProject(label)}
          className="ml-auto cursor-pointer pr-2 text-[10px] text-ink-dim opacity-0 transition-opacity group-hover/header:opacity-100 hover:text-accent focus:opacity-100"
        >
          open ↗
        </button>
      )}
    </div>
  );
}
