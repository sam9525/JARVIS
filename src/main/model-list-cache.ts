/** Caches each key's model list for `ttlMs`, deduplicating concurrent loads
 * and dropping empty results so the next call retries. */
export function createModelListCache<K extends string, T>(
  load: (key: K) => Promise<T[]>,
  ttlMs = 60_000,
  now: () => number = Date.now,
): { get(key: K): Promise<T[]> } {
  const entries = new Map<K, { at: number; list: Promise<T[]> }>();

  const get = (key: K): Promise<T[]> => {
    const at = now();
    const hit = entries.get(key);
    if (hit && at - hit.at < ttlMs) return hit.list;
    const entry = { at, list: load(key) };
    entries.set(key, entry);
    void entry.list.then(
      (items) => {
        if (items.length === 0 && entries.get(key) === entry) {
          entries.delete(key);
        }
      },
      () => {
        if (entries.get(key) === entry) {
          entries.delete(key);
        }
      },
    );
    return entry.list;
  };

  return { get };
}
