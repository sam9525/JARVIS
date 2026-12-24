import React from "react";
import type { TaskSize } from "../../shared/types";

const SIZE_BARS: Record<TaskSize, number> = { low: 1, mid: 2, hard: 3 };

export default function SizeMark({ size }: { size: TaskSize | null }) {
  const filled = size ? SIZE_BARS[size] : 0;
  const label = size ? `Size: ${size}` : "No size yet";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 items-center gap-[2px]"
    >
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={`h-[9px] w-[5px] border ${
            i < filled
              ? "border-accent bg-accent"
              : size
                ? "border-accent/55"
                : "border-ink-dim"
          }`}
        />
      ))}
    </span>
  );
}
