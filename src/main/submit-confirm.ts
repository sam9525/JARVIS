/** How long one typed prompt waits for its submit before Enter is pressed again. */
export const SUBMIT_CONFIRM_MS = 3000;

/** Extra Enter presses after the first, each after one silent wait. */
export const SUBMIT_RETRIES = 2;

/**
 * Waits for the prompt's submit; between waits presses Enter again when
 * canPress allows. Resolves whether the submit was seen. `submitted` is true
 * on the submit and false when the session ended.
 */
export async function confirmSubmit(deps: {
  submitted: Promise<boolean>;
  canPress(): boolean;
  pressEnter(): boolean;
}): Promise<boolean> {
  for (let round = 0; round <= SUBMIT_RETRIES; round++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      deps.submitted,
      new Promise<null>((r) => {
        timer = setTimeout(() => r(null), SUBMIT_CONFIRM_MS);
      }),
    ]);
    clearTimeout(timer);
    if (answer !== null) return answer;
    if (round === SUBMIT_RETRIES) break;
    // an open prompt would take the Enter as a choice
    if (deps.canPress() && !deps.pressEnter()) return false;
  }
  return false;
}
