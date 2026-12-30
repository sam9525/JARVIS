import React from "react";
import type { ChartLinkKind, Todo } from "../../shared/types";
import type { StepBox, StepTask } from "./chart-steps";
import SizeMark from "./SizeMark";

export type BoxState = "plain" | "selected" | "lit" | "dimmed";

const STATE_CLASSES: Record<BoxState, string> = {
  plain: "border-edge bg-abyss",
  selected: "border-accent bg-accent/10",
  lit: "border-accent bg-abyss",
  dimmed: "border-edge bg-abyss opacity-60",
};
const LINK_WORDS: Record<ChartLinkKind, { from: string; to: string }> = {
  "same-code": { from: "Same code as", to: "Same code as" },
  waits: { from: "Needed by", to: "Waits for" },
};

function tooltip(task: StepTask): string {
  const links = task.links.map(
    (link) => `${LINK_WORDS[link.kind][link.role]} ${link.other}: ${link.why}`,
  );
  return [task.todo.text, ...links].join("\n");
}

export default function StepBoxCard({
  box,
  state,
  onSelect,
  onView,
}: {
  box: StepBox;
  state: BoxState;
  /** Left out for a box that cannot be selected. */
  onSelect?(): void;
  onView?(todo: Todo): void;
}) {
  const selectable = onSelect && {
    role: "button",
    tabIndex: 0,
    "aria-pressed": state === "selected",
    onClick: onSelect,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      onSelect();
    },
  };

  return (
    <div
      data-testid="chart-card"
      data-box={box.key}
      {...selectable}
      className={`border px-2.5 py-2 leading-[1.35] select-none ${STATE_CLASSES[state]} ${
        onSelect
          ? "cursor-pointer focus-visible:border-accent focus-visible:outline-none"
          : ""
      } ${onSelect && state !== "selected" ? "hover:bg-edge/30" : ""}`}
    >
      {box.heading !== null && (
        <div
          data-testid="box-heading"
          title={box.reason ?? undefined}
          className="truncate font-semibold text-ink"
        >
          {box.heading}
        </div>
      )}
      {box.tasks.map((task) => (
        <div
          key={task.key}
          data-testid="chart-task"
          title={tooltip(task)}
          onDoubleClick={() => onView?.(task.todo)}
          className="flex items-center gap-[10px] py-0.5"
        >
          {task.todo.working && (
            <span
              aria-label="Working"
              className="shrink-0 text-[9px] text-accent"
            >
              {/* the variation selector keeps Windows from drawing an emoji */}
              {"▶\uFE0E"}
            </span>
          )}
          <span
            className={`line-clamp-2 min-w-0 flex-1 break-words text-ink ${
              box.heading === null ? "font-semibold" : ""
            }`}
          >
            {task.label}
          </span>
          <SizeMark size={task.size} />
        </div>
      ))}
      {box.waits.length > 0 && (
        <div className="mt-1.5 border-t border-edge pt-1.5 text-[11px] break-words text-ink-muted">
          {box.waits.map((wait) => (
            <div key={wait.on}>
              After <b className="text-ink">{wait.label}</b>:{" "}
              {wait.whys.join("; ")}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
