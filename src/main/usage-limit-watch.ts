import { antigravityLogLimit, codexLimit } from "./agents/usage-limit-text";
import type { StatusKind, TurnEnd } from "../shared/types";
import { isUsageLimit } from "../shared/usage-limit";

export const LIMIT_POLL_MS = 5000;
export const FIRST_READ_BYTES = 1024 * 1024;
export type LimitedAgent = "codex" | "antigravity";

export interface UsageLimitHit {
  key: string;
  agent: LimitedAgent;
  sessionId: string;
  error: string;
}

interface Turn {
  key: string;
  agent: LimitedAgent;
  sessionId: string;
  at: number;
  path: string | null;
  offset: number | null;
  dropFirstLine: boolean;
  unfinished: Buffer;
  ready: Promise<number> | null;
  hit: string | null;
  admitted: boolean;
  reported: boolean;
}

const EMPTY = Buffer.alloc(0);

// agy's ready code and the staleness rule set a row idle with no turn end, and a limit can still follow
export function inTurn(
  row: { kind: StatusKind; ended?: TurnEnd } | undefined,
): boolean {
  return row?.kind === "working" || (row?.kind === "idle" && !row.ended);
}

export function createUsageLimitWatch(deps: {
  rolloutOf(sessionId: string): Promise<string | null>;
  logOf(key: string): string;
  size(path: string): Promise<number>;
  readFrom(path: string, offset: number): Promise<Buffer>;
  /** live, and its turn has not ended (see `inTurn`) */
  working(key: string): boolean;
  now(): number;
  report(hit: UsageLimitHit): void;
}): {
  /** A turn began at `at` (ms). */
  prompted(
    key: string,
    agent: LimitedAgent,
    sessionId: string,
    at: number,
  ): void;
  /** Reads the turn's new lines now; the turn's limit error, or null. */
  check(key: string): Promise<string | null>;
  /** Checks every tab still in its turn and reports the hits. */
  tick(): Promise<void>;
  /** False for a turn end that must be dropped: the turn already ended on a limit. */
  admitEnd(key: string, error: string | undefined): boolean;
  forget(key: string): void;
} {
  const turns = new Map<string, Turn>();
  const chains = new Map<string, Promise<void>>();

  async function safeInitialSize(path: string): Promise<number> {
    try {
      return await deps.size(path);
    } catch {
      return 0;
    }
  }

  function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = chains.get(key) ?? Promise.resolve();
    const result = prev.then(fn);
    // Keep the per-tab chain resolved so one failed read never blocks later reads.
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    chains.set(key, tail);
    tail.finally(() => {
      if (chains.get(key) === tail) chains.delete(key);
    });
    return result;
  }

  function matchLine(turn: Turn, line: string): string | null {
    if (turn.agent === "codex") {
      const match = codexLimit(line);
      return match !== null && match.at >= turn.at ? match.error : null;
    }
    return antigravityLogLimit(line, new Date(deps.now()));
  }

  function consume(turn: Turn, chunk: Buffer): void {
    if (chunk.length === 0) return;
    turn.offset = (turn.offset ?? 0) + chunk.length;
    const buf =
      turn.unfinished.length > 0
        ? Buffer.concat([turn.unfinished, chunk])
        : chunk;

    let pos = 0;
    while (pos < buf.length) {
      const nl = buf.indexOf(0x0a, pos);
      if (nl === -1) break;
      if (turn.dropFirstLine) {
        // The first read of a large rollout starts mid-file, so discard the partial line.
        turn.dropFirstLine = false;
      } else {
        const line = buf.subarray(pos, nl).toString("utf8");
        const error = matchLine(turn, line);
        if (error !== null && turn.hit === null) {
          turn.hit = error;
        }
      }
      pos = nl + 1;
    }

    if (turn.dropFirstLine) {
      // Every byte before the first newline is discarded, so retaining it only wastes memory.
      turn.unfinished = EMPTY;
    } else if (pos < buf.length) {
      // Copy the tail so a short unfinished line does not retain a large read buffer.
      turn.unfinished = Buffer.from(buf.subarray(pos));
    } else {
      turn.unfinished = EMPTY;
    }
  }

  async function readTurn(turn: Turn): Promise<string | null> {
    if (turns.get(turn.key) !== turn) return null;

    if (turn.ready !== null) {
      turn.offset = await turn.ready;
      turn.ready = null;
      if (turns.get(turn.key) !== turn) return null;
    }

    if (turn.hit !== null) return turn.hit;

    if (turn.path === null) {
      const found = await deps.rolloutOf(turn.sessionId);
      if (turns.get(turn.key) !== turn) return null;
      if (found === null) return null;
      turn.path = found;
    }

    if (turn.offset === null) {
      const fileSize = await deps.size(turn.path);
      if (turns.get(turn.key) !== turn) return null;
      const start = Math.max(0, fileSize - FIRST_READ_BYTES);
      const chunk = await deps.readFrom(turn.path, start);
      if (turns.get(turn.key) !== turn) return null;
      turn.offset = start;
      turn.dropFirstLine = start > 0;
      consume(turn, chunk);
      return turn.hit;
    }

    const chunk = await deps.readFrom(turn.path, turn.offset);
    if (turns.get(turn.key) !== turn) return null;
    consume(turn, chunk);
    return turn.hit;
  }

  function prompted(
    key: string,
    agent: LimitedAgent,
    sessionId: string,
    at: number,
  ): void {
    const prev = turns.get(key);
    if (agent === "codex") {
      const reuse =
        prev !== undefined &&
        prev.agent === "codex" &&
        prev.sessionId === sessionId;
      turns.set(key, {
        key,
        agent,
        sessionId,
        at,
        path: reuse ? prev.path : null,
        offset: reuse ? prev.offset : null,
        dropFirstLine: reuse ? prev.dropFirstLine : false,
        unfinished: reuse ? prev.unfinished : EMPTY,
        ready: null,
        hit: null,
        admitted: false,
        reported: false,
      });
      return;
    }

    const path = deps.logOf(key);
    // Snapshot the log size immediately so lines written before this prompt are skipped.
    const ready = safeInitialSize(path);
    turns.set(key, {
      key,
      agent,
      sessionId,
      at,
      path,
      offset: null,
      dropFirstLine: false,
      unfinished: EMPTY,
      ready,
      hit: null,
      admitted: false,
      reported: false,
    });
  }

  async function check(key: string): Promise<string | null> {
    const turn = turns.get(key);
    if (!turn) return null;
    try {
      return await serialize(key, () => readTurn(turn));
    } catch {
      return null;
    }
  }

  async function tick(): Promise<void> {
    const candidates: [string, Turn][] = [];
    for (const [key, turn] of turns) {
      if (!deps.working(key) || turn.admitted || turn.reported) continue;
      candidates.push([key, turn]);
    }

    await Promise.all(
      candidates.map(async ([key, turn]) => {
        let error: string | null;
        try {
          error = await serialize(key, () => readTurn(turn));
        } catch (err) {
          console.error(`[usage-limit-watch] failed to check ${key}:`, err);
          return;
        }
        if (
          error !== null &&
          turns.get(key) === turn &&
          deps.working(key) &&
          !turn.admitted &&
          !turn.reported
        ) {
          turn.reported = true;
          deps.report({
            key,
            agent: turn.agent,
            sessionId: turn.sessionId,
            error,
          });
        }
      }),
    );
  }

  function admitEnd(key: string, error: string | undefined): boolean {
    const turn = turns.get(key);
    if (!turn) return true;
    if (turn.admitted) return false;
    if (isUsageLimit(error)) turn.admitted = true;
    return true;
  }

  function forget(key: string): void {
    turns.delete(key);
  }

  return { prompted, check, tick, admitEnd, forget };
}
