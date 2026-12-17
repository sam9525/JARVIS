export type ViewMode = "screen" | "raw";

const modes = new Map<string, ViewMode>();
// the mode a tab shows until the user or a command picks one
const defaults = new Map<string, ViewMode>();
const autoFlipped = new Set<string>();
const listeners = new Set<(key: string) => void>();

/** `fallback` is the mode of a tab nothing has set a mode or default for. */
export function getViewMode(
  key: string,
  fallback: ViewMode = "screen",
): ViewMode {
  return modes.get(key) ?? defaults.get(key) ?? fallback;
}

export function setDefaultViewMode(key: string, mode: ViewMode): void {
  if (defaults.get(key) === mode) return;
  defaults.set(key, mode);
  for (const l of listeners) l(key);
}

/** `auto` marks a flip made by a command that needs the raw terminal. */
export function setViewMode(key: string, mode: ViewMode, auto = false): void {
  modes.set(key, mode);
  if (auto) autoFlipped.add(key);
  else autoFlipped.delete(key);
  for (const l of listeners) l(key);
}

export function clearViewMode(key: string): void {
  modes.delete(key);
  defaults.delete(key);
  autoFlipped.delete(key);
  for (const l of listeners) l(key);
}

export function wasAutoFlipped(key: string): boolean {
  return autoFlipped.has(key);
}

export function onViewMode(fn: (key: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
