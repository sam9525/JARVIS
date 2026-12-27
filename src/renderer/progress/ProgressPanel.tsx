import React, { useEffect, useRef, useState } from "react";
import type { Pipeline } from "../../shared/types";
import type { SessionTab } from "../terminal/session-tabs";
import { useContentHeight } from "../ui/use-content-height";
import ProgressChips from "./ProgressChips";
import ProgressFlow from "./ProgressFlow";
import { progressRows } from "./progress-rows";

export type ProgressView = "chips" | "flow";

export default function ProgressPanel({
  tabs,
  view,
  onContentHeight,
  onReview,
}: {
  tabs: SessionTab[];
  view: ProgressView;
  onContentHeight?: (px: number) => void;
  onReview(key: string, label: string): void;
}) {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);

  // Subscribe before fetching, and drop the fetch if a push already landed:
  // the push is newer than the snapshot the fetch resolves with.
  useEffect(() => {
    let pushed = false;
    const off = window.jarvis.onPipelines((p) => {
      pushed = true;
      setPipelines(p);
    });
    window.jarvis
      .getPipelines()
      .then((p) => {
        if (!pushed) setPipelines(p);
      })
      .catch(console.error);
    return off;
  }, []);

  useContentHeight(rootRef, onContentHeight, [tabs, pipelines, view]);

  const rows = progressRows(tabs, pipelines);
  return (
    <div
      ref={rootRef}
      className="h-full overflow-y-auto"
      data-testid="progress-panel"
    >
      {view === "flow" ? (
        <ProgressFlow rows={rows} onReview={onReview} />
      ) : (
        <ProgressChips rows={rows} onReview={onReview} />
      )}
    </div>
  );
}
