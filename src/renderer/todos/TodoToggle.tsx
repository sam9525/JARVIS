import React from "react";

// The ☑ button, sized and styled to sit in the ✋/🎤/↻/⚙ row.
export default function TodoToggle({
  open,
  waiting = 0,
  onToggle,
}: {
  open: boolean;
  /** proposed tasks waiting for an answer */
  waiting?: number;
  onToggle(): void;
}) {
  const closedTitle =
    waiting > 0 ? `To-do list, ${waiting} proposed` : "To-do list";
  return (
    <button
      data-testid="todo-toggle"
      aria-expanded={open}
      title={open ? "Close the to-do list" : closedTitle}
      onClick={onToggle}
      className={`relative h-[30px] w-[30px] cursor-pointer rounded-full border bg-panel text-[13px] text-ink-dim transition-colors hover:border-accent hover:text-accent ${open ? "border-accent" : "border-edge"}`}
    >
      ☑
      {waiting > 0 && (
        <span
          data-testid="todo-badge"
          className="absolute -top-[5px] -right-1.5 h-[15px] min-w-[15px] rounded-full bg-accent px-1 text-center text-[9.5px] leading-[15px] font-semibold text-abyss shadow-[0_0_8px_rgba(34,211,238,0.45)]"
        >
          {waiting}
        </span>
      )}
    </button>
  );
}
