import type { TodoProposal } from "../../shared/types";

/** The spoken line for proposals that just arrived; null when there are none. */
export function proposalLine(fresh: TodoProposal[]): string | null {
  if (fresh.length === 0) return null;
  if (fresh.length === 1) return `${fresh[0].workspace} proposes a to-do.`;
  return `${fresh.length} new to-do proposals.`;
}
