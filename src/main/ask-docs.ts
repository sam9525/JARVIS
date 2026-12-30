import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { docKindOf } from "../shared/doc-kind";
import { findingLine } from "../shared/finding-line";
import { isReviewHeader } from "../shared/review-header";
import type { AskPrompt } from "./ask-mapper";

/** The folders a question's documents are looked up in: the session's own and
 *  its workspace root. */
export interface AskDocFolders {
  cwd: string;
  root: string;
  vault: boolean;
}

type Kind = "spec" | "plan";

const FOLDERS: Record<Kind, string> = { spec: "specs", plan: "plans" };

const DOC_NAME =
  /docs[\\/]+superpowers[\\/]+(specs|plans)[\\/]+([^\s\\/"'`<>|]+?\.md)\b/gi;

// statSync throws for a missing or locked file, which only rules out that entry
function fileTime(file: string): number | null {
  try {
    const stat = statSync(file);
    return stat.isFile() ? stat.mtimeMs : null;
  } catch {
    return null;
  }
}

const docFolder = (base: string, kind: Kind): string =>
  path.join(base, "docs", "superpowers", FOLDERS[kind]);

function newestIn(folder: string): string | null {
  let newest: { file: string; time: number } | null = null;
  for (const name of readdirSync(folder)) {
    if (!/\.md$/i.test(name)) continue;
    const file = path.join(folder, name);
    const time = fileTime(file);
    if (time !== null && (newest === null || time > newest.time))
      newest = { file, time };
  }
  return newest?.file ?? null;
}

// the preview's node id: relative to the workspace root, `.md`-less in a vault
function nodeId(file: string, at: AskDocFolders): string | null {
  const rel = path.relative(at.root, file).replaceAll("\\", "/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return at.vault ? rel.replace(/\.md$/i, "") : rel;
}

/** The kinds a prompt's questions are about, and the first existing file it
 *  names for each. */
function docsAsked(
  p: AskPrompt,
  at: AskDocFolders,
): { wanted: Set<Kind>; named: Map<Kind, string> } {
  const wanted = new Set<Kind>();
  const named = new Map<Kind, string>();
  for (const q of p.questions) {
    const own = docKindOf(q.header);
    const review = isReviewHeader(q.header);
    if (!review && own !== "spec" && own !== "plan") continue;
    const mentions = [...q.question.matchAll(DOC_NAME)]
      .map((m) => ({
        kind: (m[1].toLowerCase() === "specs" ? "spec" : "plan") as Kind,
        name: m[2],
      }))
      .filter((m) => review || m.kind === own);
    let kinds: Kind[] = mentions.map((m) => m.kind);
    if (!review) kinds = [own as Kind];
    else if (kinds.length === 0)
      kinds = q.options.flatMap((o) => findingLine(o.description)?.kind ?? []);
    for (const kind of kinds) wanted.add(kind);
    for (const { kind, name } of mentions) {
      if (named.has(kind)) continue;
      const file = [at.cwd, at.root]
        .map((base) => path.join(docFolder(base, kind), name))
        .find((candidate) => fileTime(candidate) !== null);
      if (file) named.set(kind, file);
    }
  }
  return { wanted, named };
}

/**
 * The prompt with the spec and plan its questions are about, found on disk:
 * `namedDocs` for a file the question names, else `newestDocs` with the latest
 * one in the session's folder. Returns `p` itself when nothing is found or the
 * lookup fails.
 */
export function withAskDocs(p: AskPrompt, at: AskDocFolders | null): AskPrompt {
  if (!at || !p.fromApp || p.source) return p;
  try {
    const { wanted, named } = docsAsked(p, at);
    const namedDocs: Partial<Record<Kind, string>> = {};
    const newestDocs: Partial<Record<Kind, string>> = {};
    for (const kind of wanted) {
      const namedFile = named.get(kind);
      let file = namedFile;
      if (!file) {
        const folder = docFolder(at.cwd, kind);
        // a session that never wrote this kind has no folder for it
        if (existsSync(folder)) file = newestIn(folder) ?? undefined;
      }
      const id = file ? nodeId(file, at) : null;
      if (id) (namedFile ? namedDocs : newestDocs)[kind] = id;
    }
    const hasNamed = Object.keys(namedDocs).length > 0;
    const hasNewest = Object.keys(newestDocs).length > 0;
    if (!hasNamed && !hasNewest) return p;
    return {
      ...p,
      ...(hasNamed ? { namedDocs } : {}),
      ...(hasNewest ? { newestDocs } : {}),
    };
  } catch {
    return p;
  }
}
