import React from "react";
import { taskPoints, type PointGroup } from "./task-points";

function groupHeading(group: PointGroup): string | null {
  if (!group.label) return null;
  if (group.label === "Open choice" && group.points.length >= 2) {
    return "Open choices";
  }
  return group.label;
}

function GroupBlock({ group, done }: { group: PointGroup; done: boolean }) {
  const heading = groupHeading(group);
  const isChoice = group.label === "Open choice";
  return (
    <div className="flex flex-col gap-1">
      {heading && (
        <div
          data-testid="task-label"
          className={`text-[11px] font-semibold ${done ? "text-ink-dim" : "text-ink-muted"}`}
        >
          {heading}
        </div>
      )}
      <ul className="flex flex-col gap-1">
        {group.points.map((point, index) => (
          <li key={index} className="flex gap-2">
            {isChoice ? (
              <span
                data-testid="choice-mark"
                aria-hidden="true"
                className={`shrink-0 font-semibold ${done ? "text-ink-dim" : "text-accent"}`}
              >
                ?
              </span>
            ) : (
              <span
                aria-hidden="true"
                className="mt-[0.55em] h-1 w-1 shrink-0 bg-ink-dim"
              />
            )}
            <span
              data-testid="task-point"
              className="min-w-0 flex-1 break-words"
            >
              {point}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Renders a task's body as labelled bullet points and an optional Today → Change chart. */
export default function TaskText({
  text,
  done = false,
  chart = false,
}: {
  text: string;
  done?: boolean;
  chart?: boolean;
}) {
  const groups = taskPoints(text);
  if (groups.length === 0) return null;
  if (
    groups.length === 1 &&
    groups[0].label === null &&
    groups[0].points.length === 1
  ) {
    return <p>{text}</p>;
  }

  const showChart =
    chart && groups[0].label === "Today" && groups[1]?.label === "Change";
  const rest = showChart ? groups.slice(2) : groups;

  return (
    <div className="flex flex-col gap-2">
      {showChart && (
        <div
          data-testid="task-chart"
          className="flex flex-col gap-1.5 @min-[440px]:flex-row"
        >
          <div className="min-w-0 flex-1 border border-edge bg-abyss px-2.5 py-2">
            <GroupBlock group={groups[0]} done={done} />
          </div>
          <span
            aria-hidden="true"
            className={`self-center ${done ? "text-ink-dim" : "text-accent"}`}
          >
            <span className="@min-[440px]:hidden">↓</span>
            <span className="hidden @min-[440px]:inline">→</span>
          </span>
          <div
            className={`min-w-0 flex-1 border bg-abyss px-2.5 py-2 ${done ? "border-edge" : "border-accent"}`}
          >
            <GroupBlock group={groups[1]} done={done} />
          </div>
        </div>
      )}
      {rest.map((group, index) => (
        <GroupBlock key={index} group={group} done={done} />
      ))}
    </div>
  );
}
