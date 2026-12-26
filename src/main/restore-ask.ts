import type { AskPrompt } from "./ask-mapper";

/**
 * Marks a kept question for display after a restart: its live picker is gone,
 * so its answer is typed as a prompt while `restored` records what it was.
 */
export function asRestored(p: AskPrompt): AskPrompt {
  if (p.source === "text") return { ...p, restored: "text" };
  return { ...p, source: "text", restored: "tool" };
}

export async function restoreAsk(deps: {
  /** the terminal is quiet and the window has loaded */
  ready: Promise<unknown>;
  menuLikely(): Promise<boolean>;
  /** raises the resume-menu question; resolves once it is answered and redrawn */
  menuAnswered(): Promise<void>;
  current(): AskPrompt | undefined;
  show(p: AskPrompt): void;
}): Promise<void> {
  await deps.ready;
  if (!deps.current()) return;
  if (await deps.menuLikely()) {
    await deps.menuAnswered();
  }
  // re-read after awaiting because the question can clear while waiting
  const prompt = deps.current();
  if (!prompt) return;
  deps.show(asRestored(prompt));
}
