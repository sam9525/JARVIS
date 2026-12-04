import React from "react";

// Sized to sit in the ✋/🎤/☑/⎇ row.
export default function ProgressToggle({
  open,
  onToggle,
}: {
  open: boolean;
  onToggle(): void;
}) {
  return (
    <button
      data-testid="progress-toggle"
      aria-expanded={open}
      title={open ? "Close the Progress panel" : "Progress"}
      onClick={onToggle}
      className={`flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border bg-panel text-ink-dim transition-colors hover:border-accent hover:text-accent ${open ? "border-accent" : "border-edge"}`}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 14 14"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      >
        <path d="M1 7h3l2-4 2 8 2-4h3" />
      </svg>
    </button>
  );
}
