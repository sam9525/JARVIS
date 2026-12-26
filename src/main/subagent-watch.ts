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
const INTERRUPTED = "[Request interrupted by user";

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

function userText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) =>
      typeof (block as { text?: unknown } | null)?.text === "string"
        ? (block as { text: string }).text
        : "",
    )
    .join("");
}

function turnEnded(text: string): boolean {
  const lines = text.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (typeof entry !== "object" || entry === null) continue;
    const rec = entry as {
      type?: unknown;
      isApiErrorMessage?: unknown;
      message?: { stop_reason?: unknown; content?: unknown };
    };
    if (rec.type === "assistant") {
      return (
        rec.message?.stop_reason === "end_turn" ||
        rec.isApiErrorMessage === true
      );
    }
    if (rec.type === "user") {
      return userText(rec.message?.content).startsWith(INTERRUPTED);
    }
  }
  return false;
}

interface Io {
  readdir(dir: string): Promise<string[]>;
  stat(file: string): Promise<{ mtimeMs: number; size: number }>;
  readFile(file: string): Promise<string>;
  readTail(file: string): Promise<string>;
}

const realIo: Io = {
  readdir: (dir) => fs.readdir(dir),
  stat: (file) => fs.stat(file),
  readFile: (file) => fs.readFile(file, "utf8"),
  readTail,
};

interface Cached {
  metaKey: string;
  mtime: number;
  description: string;
  finished: boolean;
  jsonlKey: string;
  activity: string;
  ended: boolean;
}

const keyOf = (s: { mtimeMs: number; size: number }) =>
  `${s.mtimeMs}:${s.size}`;
const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/** A reader remembers each agent, so a refresh re-reads only the files that changed. */
function createReader(io: Io) {
  const cache = new Map<string, Cached>();

  async function readMeta(
    dir: string,
    name: string,
    id: string,
  ): Promise<Cached | null> {
    // A finished agent never comes back, so its files are not touched again.
    const known = cache.get(id);
    if (known?.finished) return null;
    try {
      const file = path.join(dir, name);
      const stat = await io.stat(file);
      if (known && known.metaKey === keyOf(stat)) return known;
      const meta = JSON.parse(await io.readFile(file)) as Record<
        string,
        unknown
      > | null;
      if (typeof meta !== "object" || meta === null) {
        cache.delete(id);
        return null;
      }
      const entry: Cached = {
        metaKey: keyOf(stat),
        mtime: stat.mtimeMs,
        description: text(meta.description) ?? text(meta.agentType) ?? id,
        finished: meta.finished === true,
        jsonlKey: known?.jsonlKey ?? "",
        activity: known?.activity ?? "",
        ended: known?.ended ?? false,
      };
      cache.set(id, entry);
      return entry;
    } catch {
      cache.delete(id);
      return null;
    }
  }

  async function readActivity(dir: string, id: string, entry: Cached) {
    const jsonl = path.join(dir, `agent-${id}.jsonl`);
    try {
      const key = keyOf(await io.stat(jsonl));
      if (key === entry.jsonlKey) return;
      const tail = await io.readTail(jsonl);
      entry.activity = lastToolCall(tail);
      entry.ended = turnEnded(tail);
      entry.jsonlKey = key;
    } catch {
      entry.activity = "";
      entry.ended = false;
      entry.jsonlKey = "";
    }
  }

  return async (dir: string): Promise<RunningSubagent[]> => {
    let names: string[];
    try {
      names = await io.readdir(dir);
    } catch {
      cache.clear();
      return [];
    }
    const found: { mtime: number; agent: RunningSubagent }[] = [];
    for (const name of names) {
      const id = META.exec(name)?.[1];
      if (!id) continue;
      const entry = await readMeta(dir, name, id);
      if (!entry || entry.finished) continue;
      await readActivity(dir, id, entry);
      // A teammate can receive another message after a finished turn, so
      // ended stays separate from finished and is re-evaluated on each change.
      if (entry.ended) continue;
      found.push({
        mtime: entry.mtime,
        agent: {
          id,
          description: entry.description,
          activity: entry.activity,
        },
      });
    }
    return found.sort((a, b) => a.mtime - b.mtime).map((f) => f.agent);
  };
}

/** dir is `<transcriptDir>/<sessionId>/subagents`; a missing dir reads as no agents. */
export function readRunningSubagents(dir: string): Promise<RunningSubagent[]> {
  return createReader(realIo)(dir);
}

interface Closable {
  close(): void;
}
interface WatchDeps {
  watch?: (dir: string, onChange: () => void, onError: () => void) => Closable;
  now?: () => number;
  io?: Io;
}

function defaultWatch(
  dir: string,
  onChange: () => void,
  onError: () => void,
): Closable {
  const watcher = fsWatch(dir, () => onChange());
  watcher.on("error", onError);
  return watcher;
}

interface Follow {
  dir: string;
  read: (dir: string) => Promise<RunningSubagent[]>;
  watcher: Closable | null;
  onParent: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  running: boolean;
  dirty: boolean;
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
  const io = deps.io ?? realIo;
  const follows = new Map<string, Follow>();

  async function refresh(key: string, f: Follow) {
    f.timer = null;
    f.running = true;
    f.lastEmit = now();
    const list = await f.read(f.dir);
    f.running = false;
    if (f.stopped) return;
    const json = JSON.stringify(list);
    if (json !== f.lastJson) {
      f.lastJson = json;
      emit(key, list);
    }
    if (f.dirty) {
      f.dirty = false;
      schedule(key, f);
    }
  }

  function schedule(key: string, f: Follow) {
    if (f.stopped) return;
    if (f.running) {
      f.dirty = true;
      return;
    }
    if (f.timer) return;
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
        const next: Closable = watchDir(target, onChange, () => {
          if (f.watcher !== next) return;
          next.close();
          f.watcher = null;
          attach(key, f);
          schedule(key, f);
        });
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

  function stop(sessionKey: string) {
    const f = follows.get(sessionKey);
    if (!f) return;
    f.stopped = true;
    if (f.timer) clearTimeout(f.timer);
    f.watcher?.close();
    follows.delete(sessionKey);
    if (f.lastJson !== "[]") emit(sessionKey, []);
  }

  function follow(sessionKey: string, dir: string) {
    const existing = follows.get(sessionKey);
    if (existing?.dir === dir) {
      if (!existing.watcher) {
        attach(sessionKey, existing);
        schedule(sessionKey, existing);
      }
      return;
    }
    if (existing) stop(sessionKey);
    const f: Follow = {
      dir,
      read: createReader(io),
      watcher: null,
      onParent: false,
      timer: null,
      running: false,
      dirty: false,
      lastEmit: 0,
      lastJson: "[]",
      stopped: false,
    };
    follows.set(sessionKey, f);
    attach(sessionKey, f);
    schedule(sessionKey, f);
  }

  return { follow, stop };
}
