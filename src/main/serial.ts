/** Runs calls of `fn` one after another; a rejected run does not stop the next. */
export function serial(fn: () => Promise<void>): () => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return () => {
    const run = tail.then(() => fn());
    // Absorb rejections on the internal chain so later calls still run, while callers still see `run` reject.
    tail = run.catch(() => undefined);
    return run;
  };
}
