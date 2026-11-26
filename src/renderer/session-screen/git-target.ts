export type GitTarget = { kind: "working" } | { kind: "commit"; hash: string };

const GIT_READ = /^\s*git\s+(diff|show)\b(.*)$/s;
const HASH = /^[0-9a-f]{7,40}$/;

/** The git panel view a `git diff` / `git show` command corresponds to. */
export function gitTargetOf(command: string): GitTarget | null {
  const match = GIT_READ.exec(command);
  if (!match) return null;
  if (match[1] === "show") {
    const hash = match[2]
      .trim()
      .split(/\s+/)
      .find((arg) => HASH.test(arg));
    if (hash) return { kind: "commit", hash };
  }
  return { kind: "working" };
}
