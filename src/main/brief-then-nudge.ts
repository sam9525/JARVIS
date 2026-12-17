/** Runs the boot briefing, then nudges the main agent about restored
 * finishes. A failed briefing is logged and never costs the nudge. */
export async function briefThenNudge(
  brief: () => Promise<void>,
  nudge: () => void,
): Promise<void> {
  try {
    await brief();
  } catch (err) {
    console.error("[jarvis] boot briefing failed:", err);
  } finally {
    nudge();
  }
}
