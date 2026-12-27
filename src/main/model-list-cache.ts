import { serial } from "./serial";

export interface ListStore<K extends string, T> {
  read(): Promise<Partial<Record<K, T[]>>>;
  write(lists: Partial<Record<K, T[]>>): Promise<void>;
}

/**
 * Keeps each key's last known model list, persisted through `store`.
 *
 * `saved` answers from the known lists without loading. `get` reuses a load
 * younger than `ttlMs`, while `refresh` reuses only one still running. An empty
 * or rejected load answers the known list, and the next call loads again.
 */
export function createModelListCache<K extends string, T>(
  load: (key: K) => Promise<T[]>,
  store: ListStore<K, T>,
  ttlMs = 60_000,
  now: () => number = Date.now,
): {
  saved(key: K): Promise<T[]>;
  get(key: K): Promise<T[]>;
  refresh(key: K): Promise<T[]>;
} {
  type Lists = Partial<Record<K, T[]>>;
  type Entry = { at: number; running: boolean; list: Promise<T[]> };

  const known: Promise<Lists> = store.read().catch((): Lists => ({}));
  const persist = serial(async () => store.write(await known));
  const entries = new Map<K, Entry>();

  const saved = async (key: K): Promise<T[]> => (await known)[key] ?? [];

  const remember = async (key: K, items: T[]): Promise<T[]> => {
    const lists = await known;
    if (JSON.stringify(lists[key]) !== JSON.stringify(items)) {
      lists[key] = items;
      // The reply does not wait for the disk.
      void persist().catch((error) =>
        console.error("Could not save the model lists:", error),
      );
    }
    return items;
  };

  const start = (key: K): Promise<T[]> => {
    const drop = () => {
      if (entries.get(key) === entry) entries.delete(key);
      return saved(key);
    };
    const entry: Entry = {
      at: now(),
      running: true,
      list: load(key).then(
        (items) => (items.length === 0 ? drop() : remember(key, items)),
        drop,
      ),
    };
    entries.set(key, entry);
    void entry.list.finally(() => {
      entry.running = false;
    });
    return entry.list;
  };

  const get = (key: K): Promise<T[]> => {
    const hit = entries.get(key);
    return hit && now() - hit.at < ttlMs ? hit.list : start(key);
  };

  const refresh = (key: K): Promise<T[]> => {
    const hit = entries.get(key);
    return hit?.running ? hit.list : start(key);
  };

  return { saved, get, refresh };
}
