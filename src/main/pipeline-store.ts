import { promises as nodeFs } from "node:fs";
import path from "node:path";
import {
  nextPipeline,
  peerOpened,
  planKey,
  type PipelineSignal,
} from "./pipeline-mapper";
import { countBuild, ledgerPlan } from "./sdd-ledger";
import {
  PIPELINE_STEPS,
  type BuildProgress,
  type Pipeline,
} from "../shared/types";

export interface PipelineStore {
  /** true when the snapshot changed */
  apply(s: PipelineSignal, now: number): boolean;
  peerOpened(parentKey: string, now: number): boolean;
  forget(key: string): boolean;
  snapshot(): Pipeline[];
  /** resolves once no build-count refresh is in flight */
  idle(): Promise<void>;
}

export interface BuildFs {
  readdir(p: string): Promise<string[]>;
  stat(p: string): Promise<{ mtimeMs: number }>;
  readFile(p: string, encoding: "utf8"): Promise<string>;
  realpath(p: string): Promise<string>;
}

export interface BuildCountOptions {
  /** the tab's folder, then its workspace's main folder */
  folders(key: string): string[];
  fsx?: BuildFs;
  /** called after a refresh changes the snapshot */
  onChange(): void;
}

interface CachedLog {
  logMtime: number;
  planPath: string;
  planMtime: number;
  count: BuildProgress | undefined;
}

interface RefreshState {
  lastRead: number;
  running: Promise<void> | null;
  dirty: boolean;
  generation: number;
  cache: Map<string, CachedLog>;
}

const THROTTLE_MS = 2000;
const LOG_DIR = path.join(".superpowers", "sdd");

const BUILD_INDEX = PIPELINE_STEPS.indexOf("build");
const pastBuild = (row: Pipeline) =>
  PIPELINE_STEPS.indexOf(row.step) >= BUILD_INDEX;

const comparable = (p: string) => p.replaceAll("\\", "/").toLowerCase();

function inside(real: string, roots: string[]): boolean {
  const target = comparable(real);
  return roots.some((root) => {
    const r = comparable(root).replace(/\/$/, "");
    return target === r || target.startsWith(`${r}/`);
  });
}

async function attempt<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch {
    return undefined;
  }
}

/** The newest matching log's count across `folders`, read through `fsx`. */
async function readBuildCount(
  fsx: BuildFs,
  folders: string[],
  row: Pipeline,
  cache: Map<string, CachedLog>,
): Promise<BuildProgress | undefined> {
  const roots = (
    await Promise.all(folders.map((f) => attempt(fsx.realpath(f))))
  ).filter((r): r is string => r !== undefined);
  let best: { mtime: number; count: BuildProgress | undefined } | undefined;
  for (const folder of folders) {
    const names =
      (await attempt(fsx.readdir(path.join(folder, LOG_DIR)))) ?? [];
    for (const name of names) {
      const log = path.join(folder, LOG_DIR, name, "progress.md");
      const logStat = await attempt(fsx.stat(log));
      if (!logStat || logStat.mtimeMs <= (row.buildStartedAt ?? Infinity))
        continue;
      if (best && logStat.mtimeMs <= best.mtime) continue;
      const realLog = await attempt(fsx.realpath(log));
      if (!realLog || !inside(realLog, roots)) continue;

      const cached = cache.get(log);
      if (cached?.logMtime === logStat.mtimeMs) {
        const planStat = await attempt(fsx.stat(cached.planPath));
        if (planStat?.mtimeMs === cached.planMtime) {
          best = { mtime: logStat.mtimeMs, count: cached.count };
          continue;
        }
      }

      const text = await attempt(fsx.readFile(log, "utf8"));
      const planRel = text === undefined ? undefined : ledgerPlan(text);
      if (text === undefined || !planRel || planKey(planRel) !== row.plan)
        continue;
      const planPath = path.join(folder, planRel);
      const realPlan = await attempt(fsx.realpath(planPath));
      if (!realPlan || !inside(realPlan, roots)) continue;
      const planStat = await attempt(fsx.stat(planPath));
      const planText = await attempt(fsx.readFile(planPath, "utf8"));
      if (!planStat || planText === undefined) continue;
      const count = countBuild(text, planText);
      cache.set(log, {
        logMtime: logStat.mtimeMs,
        planPath,
        planMtime: planStat.mtimeMs,
        count,
      });
      best = { mtime: logStat.mtimeMs, count };
    }
  }
  return best?.count;
}

const sameBuild = (a: Pipeline | undefined, b: Pipeline) =>
  a !== undefined &&
  a.sessionId === b.sessionId &&
  a.buildStartedAt === b.buildStartedAt &&
  a.plan === b.plan;

const sameCount = (a?: BuildProgress, b?: BuildProgress) =>
  a?.done === b?.done &&
  a?.total === b?.total &&
  a?.task?.text === b?.task?.text &&
  a?.task?.guess === b?.task?.guess;

/** One pipeline row per tab, fed by hook signals. A signal counts only when
 * its session tag matches its key and `owns` accepts that key. With `build`
 * options, a row at build also carries the task count read from its log. */
export function createPipelineStore(
  owns: (key: string) => boolean,
  build?: BuildCountOptions,
): PipelineStore {
  const rows = new Map<string, Pipeline>();
  const refreshes = new Map<string, RefreshState>();
  const fsx: BuildFs = build?.fsx ?? nodeFs;

  const cancel = (key: string) => {
    const state = refreshes.get(key);
    if (state) state.generation++;
  };

  const runRefresh = async (key: string, state: RefreshState) => {
    do {
      state.dirty = false;
      const row = rows.get(key);
      if (!build || !row?.plan || row.buildStartedAt === undefined) return;
      const generation = state.generation;
      const count = await readBuildCount(
        fsx,
        build.folders(key),
        row,
        state.cache,
      );
      const current = rows.get(key);
      if (generation !== state.generation || !sameBuild(current, row)) return;
      if (current && !sameCount(current.build, count)) {
        const next = { ...current };
        if (count) next.build = count;
        else delete next.build;
        rows.set(key, next);
        build.onChange();
      }
    } while (state.dirty);
  };

  const refresh = (key: string, now: number, final: boolean) => {
    if (!build) return;
    let state = refreshes.get(key);
    if (!state) {
      state = {
        lastRead: -Infinity,
        running: null,
        dirty: false,
        generation: 0,
        cache: new Map(),
      };
      refreshes.set(key, state);
    }
    if (!final && now - state.lastRead < THROTTLE_MS) return;
    state.lastRead = now;
    if (state.running) {
      state.dirty = true;
      return;
    }
    const owned = state;
    owned.running = runRefresh(key, owned)
      .catch((err) => console.error(`build count for ${key} failed:`, err))
      .finally(() => {
        owned.running = null;
      });
  };

  // a rival is another tab at build or later bound to the same plan, so the
  // log cannot be tied to one tab
  const ambiguous = (row: Pipeline) =>
    [...rows.values()].some(
      (other) => other !== row && pastBuild(other) && other.plan === row.plan,
    );

  return {
    apply(s, now) {
      if (!s.tagged || !owns(s.key)) return false;
      const prev = rows.get(s.key);
      const next = nextPipeline(prev, s, now);
      let changed = false;
      if (next === "clear") {
        cancel(s.key);
        changed = rows.delete(s.key);
      } else if (next !== undefined) {
        rows.set(s.key, next);
        changed = true;
      }
      const row = rows.get(s.key);
      if (prev?.step === "build" && row?.step === "plan") cancel(s.key);
      else if (row?.step === "build") refresh(s.key, now, false);
      else if (prev?.step === "build" && row?.step === "manual-check")
        refresh(s.key, now, true);
      return changed;
    },
    peerOpened(parentKey, now) {
      const next = peerOpened(rows.get(parentKey), now);
      if (!next) return false;
      rows.set(parentKey, next);
      return true;
    },
    forget(key) {
      cancel(key);
      return rows.delete(key);
    },
    snapshot: () =>
      [...rows.values()].map((row) => {
        if (!row.build || !ambiguous(row)) return row;
        const shown = { ...row };
        delete shown.build;
        return shown;
      }),
    idle: async () => {
      while ([...refreshes.values()].some((s) => s.running)) {
        await Promise.all([...refreshes.values()].map((s) => s.running));
      }
    },
  };
}
