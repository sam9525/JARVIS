import {
  nextPipeline,
  peerOpened,
  type PipelineSignal,
} from "./pipeline-mapper";
import type { Pipeline } from "../shared/types";

export interface PipelineStore {
  /** true when the snapshot changed */
  apply(s: PipelineSignal, now: number): boolean;
  peerOpened(parentKey: string, now: number): boolean;
  forget(key: string): boolean;
  snapshot(): Pipeline[];
}

/** One pipeline row per tab, fed by hook signals. A signal counts only when
 * its session tag matches its key and `owns` accepts that key. */
export function createPipelineStore(
  owns: (key: string) => boolean,
): PipelineStore {
  const rows = new Map<string, Pipeline>();
  return {
    apply(s, now) {
      if (!s.tagged || !owns(s.key)) return false;
      const next = nextPipeline(rows.get(s.key), s, now);
      if (next === undefined) return false;
      if (next === "clear") return rows.delete(s.key);
      rows.set(s.key, next);
      return true;
    },
    peerOpened(parentKey, now) {
      const next = peerOpened(rows.get(parentKey), now);
      if (!next) return false;
      rows.set(parentKey, next);
      return true;
    },
    forget: (key) => rows.delete(key),
    snapshot: () => [...rows.values()],
  };
}
