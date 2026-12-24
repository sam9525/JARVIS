import React, { useState } from "react";
import type {
  ChartLinkKind,
  TaskSize,
  Todo,
  TodoChart as TodoChartData,
} from "../../shared/types";
import { groupTodos } from "./group-todos";
import {
  CARD_H,
  CARD_W,
  layoutMap,
  type MapCard,
  type MapLayout,
  type MapLine,
} from "./map-layout";
import TodoGroupHeader from "./TodoGroupHeader";

const SIZE_BARS: Record<TaskSize, number> = { low: 1, mid: 2, hard: 3 };
const BAR_LEVELS = [1, 2, 3] as const;

const ARROW_LENGTH = 6;
const ARROW_HALF_WIDTH = 4;
// the unit vector each arrow points along
const HEADING: Record<MapLine["arrow"], [number, number]> = {
  right: [1, 0],
  left: [-1, 0],
  down: [0, 1],
  up: [0, -1],
};
const LINK_WORDS: Record<ChartLinkKind, { from: string; to: string }> = {
  "same-code": { from: "Same code as", to: "Same code as" },
  waits: { from: "Needed by", to: "Waits for" },
};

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

function cardLabel(card: MapCard): string {
  return card.todo.title ?? card.chartTitle ?? card.todo.text;
}

function tooltip(layout: MapLayout, index: number): string {
  const links = layout.lines.flatMap((line) => {
    if (line.from !== index && line.to !== index) return [];
    const isFrom = line.from === index;
    const other = layout.cards[isFrom ? line.to : line.from];
    const words = LINK_WORDS[line.kind][isFrom ? "from" : "to"];
    return [`${words} ${cardLabel(other)}: ${line.why}`];
  });
  return [layout.cards[index].todo.text, ...links].join("\n");
}

function LinePath({ line, lit }: { line: MapLine; lit: boolean }) {
  const waits = line.kind === "waits";
  const [dx, dy] = HEADING[line.arrow];
  const [tipX, tipY] = line.points[line.points.length - 1];
  const baseX = tipX - dx * ARROW_LENGTH;
  const baseY = tipY - dy * ARROW_LENGTH;
  // a waits line stops where its arrow head starts
  const points = waits
    ? [...line.points.slice(0, -1), [baseX, baseY]]
    : line.points;
  const corner = (side: number) =>
    `${baseX + side * Math.abs(dy) * ARROW_HALF_WIDTH},${baseY + side * Math.abs(dx) * ARROW_HALF_WIDTH}`;

  return (
    <>
      <path
        d={points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("")}
        fill="none"
        strokeWidth={1.5}
        strokeDasharray={waits ? "4 3" : undefined}
        className={lit ? "stroke-accent" : "stroke-ink-dim"}
      />
      {waits && (
        <polygon
          points={`${corner(-1)} ${tipX},${tipY} ${corner(1)}`}
          className={lit ? "fill-accent" : "fill-ink-dim"}
        />
      )}
    </>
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
    layout: layoutMap(group.todos, chart[group.key]),
  }));

  // the selected card and every card one line away, or null without a selection
  let lit: Set<string> | null = null;
  for (const { group, layout } of sections) {
    const index = layout.cards.findIndex(
      (card) => `${group.key}:${card.key}` === selected,
    );
    if (index === -1) continue;
    const linked = [index];
    for (const line of layout.lines) {
      if (line.from === index) linked.push(line.to);
      if (line.to === index) linked.push(line.from);
    }
    lit = new Set(linked.map((i) => `${group.key}:${layout.cards[i].key}`));
    break;
  }

  const toggleSelection = (selectionKey: string) => {
    setSelected((current) => (current === selectionKey ? null : selectionKey));
  };

  return (
    <div className="text-[12px]">
      {sections.map(({ group, layout }) => {
        const isLineSelected = (line: MapLine): boolean =>
          [line.from, line.to].some(
            (i) => `${group.key}:${layout.cards[i].key}` === selected,
          );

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
            <div className="overflow-x-auto">
              <div
                className="relative"
                style={{ width: layout.width, height: layout.height }}
              >
                <svg
                  width={layout.width}
                  height={layout.height}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0"
                >
                  {sortedLines.map((line, index) => (
                    <LinePath
                      key={`${line.from}-${line.to}-${index}`}
                      line={line}
                      lit={isLineSelected(line)}
                    />
                  ))}
                </svg>

                {layout.heads.map((head) => (
                  <div
                    key={head.key}
                    style={{ left: head.x, top: head.y, width: CARD_W }}
                    className="absolute truncate font-semibold text-ink"
                  >
                    {head.text}
                  </div>
                ))}

                {layout.cards.map((card, index) => {
                  const selectionKey = `${group.key}:${card.key}`;
                  const isSelected = selected === selectionKey;
                  const isLit = lit === null || lit.has(selectionKey);

                  return (
                    <div
                      key={card.key}
                      data-testid="chart-card"
                      role="button"
                      tabIndex={0}
                      aria-pressed={isSelected}
                      title={tooltip(layout, index)}
                      style={{
                        left: card.x,
                        top: card.y,
                        width: CARD_W,
                        height: CARD_H,
                      }}
                      onClick={() => toggleSelection(selectionKey)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        toggleSelection(selectionKey);
                      }}
                      onDoubleClick={() => onView?.(card.todo)}
                      className={`absolute flex cursor-pointer select-none flex-col justify-between border px-2.5 py-1.5 leading-[1.3] focus-visible:border-accent focus-visible:outline-none ${
                        isSelected
                          ? "border-accent bg-accent/10"
                          : "border-edge bg-abyss hover:bg-edge/30"
                      } ${isLit ? "" : "opacity-60"}`}
                    >
                      <span className="line-clamp-2 break-words text-ink">
                        {cardLabel(card)}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {card.todo.working && (
                          <span
                            aria-label="Working"
                            className="shrink-0 text-[9px] text-accent"
                          >
                            {/* the variation selector keeps Windows from drawing an emoji */}
                            {"▶\uFE0E"}
                          </span>
                        )}
                        <SizeMark size={card.size} />
                        {card.tag !== null && (
                          <span className="ml-auto min-w-0 truncate text-[10px] text-ink-dim">
                            {card.tag}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
