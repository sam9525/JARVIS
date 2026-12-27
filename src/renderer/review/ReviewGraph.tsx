import React, { useMemo, useRef } from "react";
import type { Review } from "../../shared/review";
import { defaultSettings, NO_GROUPS } from "../../shared/types";
import Graph from "../graph/Graph";
import GraphSlot from "../graph/GraphSlot";
import { RADIUS_COLOR } from "../graph/graph-colors";
import type { HighlightState } from "../session/highlight-store";
import { graphInput } from "./review-graph-input";

// Built once at module level because a fresh forces object reheats the simulation.
const VIEW_2D = defaultSettings().views["2d"];
const DISPLAY = { ...VIEW_2D.display, textFadeThreshold: 0 };
const FORCES = VIEW_2D.forces;
const NO_DOMAINS: string[] = [];

export default function ReviewGraph({
  review,
  onOpen,
}: {
  review: Review;
  onOpen(id: string): void;
}): React.ReactElement {
  // Memoized because a new graph object restarts the force simulation.
  const { graph, state } = useMemo(() => graphInput(review), [review]);
  // Graph reads highlights through this ref without re-rendering, so sync it every render.
  const stateRef = useRef<HighlightState>(state);
  stateRef.current = state;

  // The far larger grow share keeps the list at its own width beside the graph,
  // and lets it fill the row once it wraps below.
  return (
    <div className="flex min-w-[300px] grow-[999] basis-[300px] flex-col bg-abyss">
      <div className="relative min-h-[260px] flex-1">
        <GraphSlot>
          {({ width, height }) => (
            <Graph
              graph={graph}
              domains={NO_DOMAINS}
              groups={NO_GROUPS}
              display={DISPLAY}
              forces={FORCES}
              stateRef={stateRef}
              onNodeClick={onOpen}
              focusNode={null}
              width={width}
              height={height}
            />
          )}
        </GraphSlot>
      </div>
      <div className="flex flex-wrap items-center gap-4 border-t border-edge bg-panel px-3 py-1.5 text-[11.5px]">
        <span className="text-warm">● changed</span>
        <span style={{ color: RADIUS_COLOR }}>
          ● imports a changed file, not read
        </span>
      </div>
    </div>
  );
}
