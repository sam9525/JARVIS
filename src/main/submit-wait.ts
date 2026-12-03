/**
 * One pending wait per session key for the next UserPromptSubmit hook.
 * `expect` resolves true on `seen`, and false on `forget` or when a newer
 * `expect` for the same key replaces it.
 */
export function createSubmitWait(): {
  expect(key: string): Promise<boolean>;
  seen(key: string): void;
  forget(key: string): void;
} {
  const waiters = new Map<string, (submitted: boolean) => void>();
  const settle = (key: string, submitted: boolean) => {
    const resolve = waiters.get(key);
    waiters.delete(key);
    resolve?.(submitted);
  };
  return {
    expect(key) {
      // a second send to the same session ends the first one's wait as unconfirmed
      settle(key, false);
      return new Promise<boolean>((resolve) => waiters.set(key, resolve));
    },
    seen: (key) => settle(key, true),
    forget: (key) => settle(key, false),
  };
}
