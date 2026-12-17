import React, { useEffect, useState } from "react";
import type { Pipeline } from "../../shared/types";
import type { SessionTab } from "../terminal/session-tabs";
import ProgressChips from "./ProgressChips";
import ProgressFlow from "./ProgressFlow";
import { progressRows } from "./progress-rows";

export type ProgressView = "chips" | "flow";

export default function ProgressPanel({
  tabs,
  view,
}: {
  tabs: SessionTab[];
  view: ProgressView;
}) {
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);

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

  const rows = progressRows(tabs, pipelines);
  return (
    <div className="h-full overflow-y-auto" data-testid="progress-panel">
      {view === "flow" ? (
        <ProgressFlow rows={rows} />
      ) : (
        <ProgressChips rows={rows} />
      )}
    </div>
  );
}
