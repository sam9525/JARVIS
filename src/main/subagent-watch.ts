import { watch as fsWatch } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { callSignature } from "../shared/call-signature";

export interface RunningSubagent {
  id: string;
  description: string;
  activity: string;
}

export const SUBAGENT_TAIL_BYTES = 64 * 1024;
export const SUBAGENT_PUSH_MS = 500;

const META = /^agent-(.+)\.meta\.json$/;

async function readTail(file: string): Promise<string> {
  const handle = await fs.open(file, "r");
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - SUBAGENT_TAIL_BYTES);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    const text = buffer.toString("utf8");
    // A tail that starts mid-file starts mid-line; that partial line is dropped.
    if (start === 0) return text;
    const firstBreak = text.indexOf("\n");
    return firstBreak === -1 ? "" : text.slice(firstBreak + 1);
  } finally {
    await handle.close();
  }
}

function lastToolCall(text: string): string {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const content = (entry as { message?: { content?: unknown } } | null)
      ?.message?.content;
    if (!Array.isArray(content)) continue;
    for (let j = content.length - 1; j >= 0; j--) {
      const block = content[j] as Record<string, unknown> | null;
      if (block?.type === "tool_use" && typeof block.name === "string") {
        const input = block.input;
        return callSignature(
          block.name,
          typeof input === "object" && input !== null
            ? (input as Record<string, unknown>)
            : {},
        );
      }
    }
  }
  return "";
}

async function activityOf(file: string): Promise<string> {
  try {
    return lastToolCall(await readTail(file));
  } catch {
    return "";
  }
}

async function readOne(
  dir: string,
  name: string,
  id: string,
): Promise<{ mtime: number; agent: RunningSubagent } | null> {
  try {
    const file = path.join(dir, name);
    const meta = JSON.parse(await fs.readFile(file, "utf8")) as Record<
      string,
      unknown
    > | null;
    if (typeof meta !== "object" || meta === null || meta.finished === true)
      return null;
    const text = (v: unknown) => (typeof v === "string" && v ? v : null);
    return {
      mtime: (await fs.stat(file)).mtimeMs,
      agent: {
        id,
        description: text(meta.description) ?? text(meta.agentType) ?? id,
        activity: await activityOf(path.join(dir, `agent-${id}.jsonl`)),
      },
    };
  } catch {
    return null;
  }
}

/** dir is `<transcriptDir>/<sessionId>/subagents`; a missing dir reads as no agents. */
export async function readRunningSubagents(
  dir: string,
): Promise<RunningSubagent[]> {
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const found = await Promise.all(
    names.flatMap((name) => {
      const id = META.exec(name)?.[1];
      return id ? [readOne(dir, name, id)] : [];
    }),
  );
  return found
    .filter((f): f is NonNullable<typeof f> => f !== null)
    .sort((a, b) => a.mtime - b.mtime)
    .map((f) => f.agent);
}

interface Closable {
  close(): void;
}
interface WatchDeps {
  watch?: (dir: string, onChange: () => void) => Closable;
  now?: () => number;
}

function defaultWatch(dir: string, onChange: () => void): Closable {
  const watcher = fsWatch(dir, () => onChange());
  watcher.on("error", () => undefined);
  return watcher;
}

interface Follow {
  dir: string;
  watcher: Closable | null;
  onParent: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  lastEmit: number;
  lastJson: string;
  stopped: boolean;
}

export function createSubagentWatch(
  emit: (sessionKey: string, list: RunningSubagent[]) => void,
  deps: WatchDeps = {},
) {
  const watchDir = deps.watch ?? defaultWatch;
  const now = deps.now ?? Date.now;
  const follows = new Map<string, Follow>();

  async function refresh(key: string, f: Follow) {
    f.timer = null;
    const list = await readRunningSubagents(f.dir);
    if (f.stopped) return;
    f.lastEmit = now();
    const json = JSON.stringify(list);
    if (json === f.lastJson) return;
    f.lastJson = json;
    emit(key, list);
  }

  function schedule(key: string, f: Follow) {
    if (f.timer || f.stopped) return;
    const wait = Math.max(0, f.lastEmit + SUBAGENT_PUSH_MS - now());
    f.timer = setTimeout(() => void refresh(key, f), wait);
  }

  // The folder may not exist yet; its parent is watched until it does.
  function attach(key: string, f: Follow) {
    const onChange = () => {
      if (f.onParent) attach(key, f);
      schedule(key, f);
    };
    const open = (target: string, onParent: boolean) => {
      try {
        const next = watchDir(target, onChange);
        f.watcher?.close();
        f.watcher = next;
        f.onParent = onParent;
        return true;
      } catch {
        return false;
      }
    };
    if (!open(f.dir, false)) open(path.dirname(f.dir), true);
  }

  return {
    follow(sessionKey: string, dir: string) {
      const existing = follows.get(sessionKey);
      if (existing?.dir === dir) {
        if (!existing.watcher) attach(sessionKey, existing);
        return;
      }
      if (existing) this.stop(sessionKey);
      const f: Follow = {
        dir,
        watcher: null,
        onParent: false,
        timer: null,
        lastEmit: 0,
        lastJson: "[]",
        stopped: false,
      };
      follows.set(sessionKey, f);
      attach(sessionKey, f);
      schedule(sessionKey, f);
    },
    stop(sessionKey: string) {
      const f = follows.get(sessionKey);
      if (!f) return;
      f.stopped = true;
      if (f.timer) clearTimeout(f.timer);
      f.watcher?.close();
      follows.delete(sessionKey);
      emit(sessionKey, []);
    },
  };
}
