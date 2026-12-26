const FINDING_LINE = /See (spec|plan) line (\d+)/g;

/** The spec or plan line a review finding's description points at: the last
 *  `See spec line N` or `See plan line N` in it. */
export function findingLine(
  description: string,
): { kind: "spec" | "plan"; line: number } | null {
  const match = [...description.matchAll(FINDING_LINE)].at(-1);
  if (!match) return null;
  const line = Number(match[2]);
  return line > 0 ? { kind: match[1] as "spec" | "plan", line } : null;
}
