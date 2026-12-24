import React, { useState } from "react";
import type {
  TaskSize,
  Todo,
  TodoChart as TodoChartData,
} from "../../shared/types";
import { groupTodos } from "./group-todos";
import { layoutChart, type ChartLine, type ChartRow } from "./chart-layout";
import TodoGroupHeader from "./TodoGroupHeader";

const SIZE_BARS: Record<TaskSize, number> = { low: 1, mid: 2, hard: 3 };
const BAR_LEVELS = [1, 2, 3] as const;

type TaskChartRow = Extract<ChartRow, { kind: "task" }>;

function SizeMark({ size }: { size: TaskSize | null }) {
  if (size === null) {
    return (
      <span className="inline-flex w-[60px] shrink-0 items-center text-[10px] text-ink-muted">
        not sized
      </span>
    );
  }
  const filled = SIZE_BARS[size];
  return (
    <span className="inline-flex w-[60px] shrink-0 items-center gap-[2px] text-[10px]">
      {BAR_LEVELS.map((level) => (
        <span
          key={level}
          aria-hidden="true"
          className={`h-[9px] w-[5px] border ${
            level <= filled ? "border-ink-muted bg-ink-muted" : "border-ink-dim"
          }`}
        />
      ))}
      <span className="ml-1 text-ink-muted">{size}</span>
    </span>
  );
}

export default function TodoChart({
  todos,
  projects,
  colors,
  chart,
  onView,
  onOpenProject,
}: {
  todos: Todo[];
  projects: string[];
  colors: Record<string, string>;
  chart: TodoChartData;
  onView?(todo: Todo): void;
  onOpenProject?(name: string): void;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  const groups = groupTodos(
    todos.filter((t) => !t.done),
    projects,
  ).filter((g) => g.key !== "");

  if (groups.length === 0) {
    return (
      <div className="px-4 py-3 text-[12px] text-ink-dim">
        No open project tasks.
      </div>
    );
  }

  const sections = groups.map((group) => ({
    group,
    layout: layoutChart(group.todos, chart[group.key]),
  }));

  let activeSelection: {
    projectKey: string;
    row: TaskChartRow;
    linkedRows: Set<number>;
    lines: ChartLine[];
  } | null = null;

  if (selected !== null) {
    for (const { group, layout } of sections) {
      const rowIndex = layout.rows.findIndex(
        (r) => r.kind === "task" && `${group.key}:${r.key}` === selected,
      );
      if (rowIndex === -1) continue;
      const row = layout.rows[rowIndex] as TaskChartRow;
      const linkedRows = new Set<number>([rowIndex]);
      const lines: ChartLine[] = [];
      for (const line of layout.lines) {
        if (line.from === rowIndex || line.to === rowIndex) {
          linkedRows.add(line.from);
          linkedRows.add(line.to);
          lines.push(line);
        }
      }
      activeSelection = { projectKey: group.key, row, linkedRows, lines };
      break;
    }
  }

  const toggleSelection = (selectionKey: string) => {
    setSelected((current) => (current === selectionKey ? null : selectionKey));
  };

  return (
    <div className="text-[12px]">
      {sections.map(({ group, layout }) => {
        const gutter = 16 + layout.lanes * 10;
        const edge = gutter - 4;
        const isSelectedProject = activeSelection?.projectKey === group.key;

        const isLineSelected = (line: ChartLine): boolean =>
          activeSelection?.lines.includes(line) ?? false;

        // Paint selected lines last so accent strokes sit above dim crossings.
        const sortedLines = [
          ...layout.lines.filter((l) => !isLineSelected(l)),
          ...layout.lines.filter((l) => isLineSelected(l)),
        ];

        return (
          <div key={group.key} className="pb-2">
            <TodoGroupHeader
              label={group.label}
              count={group.todos.length}
              color={colors[group.label]}
              onOpenProject={onOpenProject}
            />
            <div className="relative" style={{ height: layout.height }}>
              {layout.rows.map((row, rowIndex) => {
                if (row.kind === "head") {
                  return (
                    <div
                      key={row.key}
                      style={{ height: row.height, paddingLeft: gutter }}
                      className="overflow-hidden pt-2 pr-3"
                    >
                      <div className="truncate text-[12px] font-semibold text-ink">
                        {row.number !== null
                          ? `${row.number}. ${row.label}`
                          : row.label}
                      </div>
                      <div className="truncate text-[10.5px] text-ink-dim">
                        {row.reason}
                      </div>
                    </div>
                  );
                }

                const selectionKey = `${group.key}:${row.key}`;
                const isSelected = selected === selectionKey;
                const isLit =
                  activeSelection === null ||
                  (isSelectedProject &&
                    activeSelection.linkedRows.has(rowIndex));

                return (
                  <div
                    key={row.key}
                    data-testid="chart-row"
                    role="button"
                    tabIndex={0}
                    aria-pressed={isSelected}
                    style={{ height: row.height, paddingLeft: gutter }}
                    onClick={() => toggleSelection(selectionKey)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" && e.key !== " ") return;
                      e.preventDefault();
                      toggleSelection(selectionKey);
                    }}
                    onDoubleClick={() => onView?.(row.todo)}
                    className={`flex cursor-pointer items-center gap-2 border border-transparent pr-3 focus:border-accent focus:outline-none ${
                      isSelected ? "bg-accent/10" : "hover:bg-edge/30"
                    } ${isLit ? "" : "opacity-60"}`}
                  >
                    {row.todo.working && (
                      <span
                        aria-label="Working"
                        className="shrink-0 text-[9px] text-accent"
                      >
                        {/* the variation selector keeps Windows from drawing an emoji */}
                        {"▶\uFE0E"}
                      </span>
                    )}
                    <span
                      title={row.todo.text}
                      className="min-w-0 flex-1 truncate text-ink"
                    >
                      {row.title}
                    </span>
                    <SizeMark size={row.size} />
                  </div>
                );
              })}

              <svg
                width={gutter}
                height={layout.height}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0"
              >
                {sortedLines.map((line, index) => {
                  const fromRow = layout.rows[line.from];
                  const toRow = layout.rows[line.to];
                  const y1 = fromRow.y + fromRow.height / 2;
                  const y2 = toRow.y + toRow.height / 2;
                  const x = edge - 10 - line.lane * 10;
                  const lit = isLineSelected(line);
                  const strokeClass = lit ? "stroke-accent" : "stroke-ink-dim";
                  const fillClass = lit ? "fill-accent" : "fill-ink-dim";

                  if (line.kind === "waits") {
                    return (
                      <g key={`${line.from}-${line.to}-${index}`}>
                        <path
                          d={`M${edge} ${y1}H${x}V${y2}H${edge - 6}`}
                          fill="none"
                          strokeWidth={1.5}
                          strokeDasharray="4 3"
                          className={strokeClass}
                        />
                        <polygon
                          points={`${edge - 6},${y2 - 4} ${edge},${y2} ${edge - 6},${y2 + 4}`}
                          className={fillClass}
                        />
                      </g>
                    );
                  }

                  return (
                    <path
                      key={`${line.from}-${line.to}-${index}`}
                      d={`M${edge} ${y1}H${x}V${y2}H${edge}`}
                      fill="none"
                      strokeWidth={1.5}
                      className={strokeClass}
                    />
                  );
                })}
              </svg>
            </div>
          </div>
        );
      })}

      {/* Always there at one height, so a selection does not resize
          the panel between the two clicks of a double click. The right padding
          clears the panel's "+" button, which floats there. */}
      <div
        data-testid="chart-why"
        className="sticky bottom-0 h-[68px] overflow-y-auto border-t border-edge bg-panel py-2 pr-12 pl-3 text-[11px] text-ink-muted"
      >
        {activeSelection ? (
          <>
            <span className="font-semibold text-ink">
              {activeSelection.row.title}:
            </span>{" "}
            {activeSelection.lines.length > 0
              ? activeSelection.lines.map((line) => line.why).join(" ")
              : activeSelection.row.size !== null
                ? "No line to another open task."
                : "Not sized yet. The next session that reads the code for this project places it."}
          </>
        ) : (
          "Click a task to see why its lines are there."
        )}
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-edge px-3 py-2 text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block w-5 border-t-[1.5px] border-ink-dim" />
          same code
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center">
            <span className="inline-block w-4 border-t-[1.5px] border-dashed border-ink-dim" />
            <span className="text-[9px] leading-none text-ink-dim">▸</span>
          </span>
          arrow points at the task that waits
        </span>
      </div>
    </div>
  );
}
