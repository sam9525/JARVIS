export const MAX_HOLD_MS = 300_000;

// The cap keeps a voice that never reports "done" from holding `run` forever.
export function whenQuiet(
  busy: () => boolean,
  run: () => void,
  pollMs = 250,
  maxHoldMs = MAX_HOLD_MS,
): () => void {
  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = (): void => {
    if (!busy() || Date.now() - startedAt >= maxHoldMs) {
      timer = undefined;
      run();
      return;
    }
    timer = setTimeout(check, pollMs);
  };
  check();
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
}
