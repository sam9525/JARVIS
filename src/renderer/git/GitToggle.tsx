import React from "react";

// Sized to sit in the ✋/🎤/☑/⚙ row.
export default function GitToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle(): void;
}) {
  return (
    <button
      data-testid="git-toggle"
      aria-expanded={open}
      title={open ? "Close the Git panel" : "Git history"}
      onClick={onToggle}
      className={`h-[30px] w-[30px] cursor-pointer rounded-full border bg-panel text-[13px] text-ink-dim transition-colors hover:border-accent hover:text-accent ${open ? "border-accent" : "border-edge"}`}
    >
      ⎇
    </button>
  );
}
