import React, { useLayoutEffect, useRef, useState } from "react";
import type { StepBox, StepPair } from "./chart-steps";
import { stepLines, type Rect, type StepLine } from "./step-lines";

const gapWidth = (lineCount: number) => Math.max(56, 28 + 8 * lineCount);

function measureBoxes(boxes: HTMLElement[]): Map<string, Rect> {
  return new Map(
    boxes.map((el) => [
      el.dataset.box ?? "",
      {
        left: el.offsetLeft,
        top: el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      },
    ]),
  );
}

export default function StepsArea({
  steps,
  gaps,
  selected,
  renderBox,
}: {
  steps: StepBox[][];
  gaps: StepPair[][];
  /** The key of the selected box. */
  selected: string | null;
  renderBox(box: StepBox): React.ReactNode;
}) {
  const areaRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<StepLine[]>([]);

  // No dependency list: any render can change the links, the boxes or their heights.
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const boxes = [...area.querySelectorAll<HTMLElement>("[data-box]")];
    const measure = () => {
      const rects = measureBoxes(boxes);
      const next = gaps.flatMap((pairs) => stepLines(rects, pairs));
      setLines((current) =>
        JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    // A box can grow without changing the size of the area.
    for (const el of [area, ...boxes]) observer.observe(el);
    return () => observer.disconnect();
  });

  const isLit = (line: StepLine) =>
    line.from === selected || line.to === selected;
  // Lit lines paint last so they sit above dim crossings.
  const sortedLines = [
    ...lines.filter((line) => !isLit(line)),
    ...lines.filter(isLit),
  ];

  return (
    // The boxes' offsets are read against this element, so nothing between it and them is positioned.
    <div
      ref={areaRef}
      className="relative grid w-max min-w-full"
      style={{
        padding: "12px 20px",
        gridTemplateColumns: [
          "280px",
          ...gaps.map((pairs) => `${gapWidth(pairs.length)}px 280px`),
        ].join(" "),
      }}
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-full w-full"
      >
        {sortedLines.map((line) => (
          <React.Fragment key={`${line.from}>${line.to}`}>
            <path
              d={line.path}
              fill="none"
              strokeWidth={1.5}
              className={isLit(line) ? "stroke-accent" : "stroke-ink-dim"}
            />
            <polygon
              points={line.arrow}
              className={isLit(line) ? "fill-accent" : "fill-ink-dim"}
            />
          </React.Fragment>
        ))}
      </svg>
      {steps.map((boxes, i) => (
        <div
          key={i}
          style={{ gridColumn: 2 * i + 1 }}
          className="flex flex-col gap-4"
        >
          <div>
            <div className="font-semibold text-ink">Step {i + 1}</div>
            <div className="text-[11px] text-ink-muted">
              {i === 0 ? "can start first" : `after step ${i} is merged`}
            </div>
          </div>
          {boxes.map(renderBox)}
        </div>
      ))}
    </div>
  );
}
