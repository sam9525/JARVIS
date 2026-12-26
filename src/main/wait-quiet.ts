/** Waits `quietMs`, then on until the terminal has printed nothing for that
 * long, and gives up after `deadlineMs`. The first wait covers the redraw a
 * keypress causes, which has not printed yet when this is called. */
export async function waitQuiet(
  msSinceOutput: () => number,
  quietMs: number,
  deadlineMs: number,
): Promise<void> {
  const deadline = Date.now() + deadlineMs;
  let wait = quietMs;
  while (wait > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, wait));
    wait = quietMs - msSinceOutput();
  }
}
