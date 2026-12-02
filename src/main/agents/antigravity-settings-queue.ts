// Every writer of agy's settings.json rewrites the whole file, so the writes
// share one queue: a write never saves a list read before another landed.
let queue: Promise<unknown> = Promise.resolve();

export function queueAntigravitySettingsWrite<T>(
  task: () => Promise<T>,
): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}
