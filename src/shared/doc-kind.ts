export type DocKind = "spec" | "plan" | "release";

// Lives in shared because the renderer imports it and main/ask-mapper.ts
// pulls in node:fs through workspaces.
export function docKindOf(header: string): DocKind | null {
  const match = /^(spec|plan|release note)( gate)?$/.exec(
    header.trim().toLowerCase(),
  );
  if (!match) return null;
  return match[1] === "release note" ? "release" : (match[1] as DocKind);
}
