import React, { useState } from "react";
import type { Todo, TodoChart as TodoChartData } from "../../shared/types";
import { chartSteps, type StepBox } from "./chart-steps";
import { groupTodos } from "./group-todos";
import StepBoxCard, { type BoxState } from "./StepBoxCard";
import StepsArea from "./StepsArea";
import TodoGroupHeader from "./TodoGroupHeader";

/** The selected box, those it waits for and those that wait for it; empty when it is not in a step. */
function litBoxes(steps: StepBox[][], selected: string): Set<string> {
  const boxes = steps.flat();
  const box = boxes.find((b) => b.key === selected);
  if (!box) return new Set();
  return new Set([
    box.key,
    ...box.waits.map((wait) => wait.on),
    ...boxes
      .filter((b) => b.waits.some((wait) => wait.on === box.key))
      .map((b) => b.key),
  ]);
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

  const sections = groups.map((group) => {
    const layout = chartSteps(group.todos, chart[group.key]);
    const prefix = `${group.key}:`;
    const selectedBox = selected?.startsWith(prefix)
      ? selected.slice(prefix.length)
      : null;
    const lit =
      selectedBox === null
        ? new Set<string>()
        : litBoxes(layout.steps, selectedBox);
    return { group, layout, prefix, selectedBox, lit };
  });
  const hasSelection = sections.some(({ lit }) => lit.size > 0);

  return (
    <div className="text-[12px]">
      {sections.map(({ group, layout, prefix, selectedBox, lit }) => {
        const { steps, gaps, anyTime, fresh } = layout;
        const stateOf = (box: StepBox): BoxState => {
          if (!hasSelection) return "plain";
          if (!lit.has(box.key)) return "dimmed";
          return box.key === selectedBox ? "selected" : "lit";
        };
        const toggle = (box: StepBox) => {
          const key = prefix + box.key;
          setSelected((current) => (current === key ? null : key));
        };
        const loose = fresh ? [...anyTime, fresh] : anyTime;

        return (
          <div key={group.key} className="pb-2">
            <TodoGroupHeader
              label={group.label}
              count={group.todos.length}
              color={colors[group.label]}
              onOpenProject={onOpenProject}
            />
            <div className="overflow-x-auto">
              {steps.length > 0 && (
                <StepsArea
                  steps={steps}
                  gaps={gaps}
                  selected={selectedBox}
                  renderBox={(box) => (
                    <StepBoxCard
                      key={box.key}
                      box={box}
                      state={stateOf(box)}
                      onSelect={() => toggle(box)}
                      onView={onView}
                    />
                  )}
                />
              )}
              {loose.length > 0 && (
                <div className="w-[992px] px-5 pt-3">
                  {(steps.length > 0 || anyTime.length > 0) && (
                    <div className="mb-4">
                      <div className="font-semibold text-ink">Any time</div>
                      <div className="text-[11px] text-ink-muted">
                        These wait for nothing except a free tab.
                      </div>
                    </div>
                  )}
                  <div className="columns-3 gap-[56px]">
                    {loose.map((box) => (
                      <div key={box.key} className="break-inside-avoid pb-4">
                        <StepBoxCard
                          box={box}
                          state={stateOf(box)}
                          onView={onView}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
