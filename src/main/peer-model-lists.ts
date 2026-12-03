import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import path from "node:path";
import { CLAUDE_MODELS } from "./agents/claude";
import { locateAntigravity } from "./agents/antigravity-locate";
import {
  isSafeModel,
  PEER_MODEL_DEFAULTS,
  type PeerCompany,
} from "./peer-models-store";

export interface ModelOption {
  id: string;
  label: string;
}

export function claudeModels(): ModelOption[] {
  return CLAUDE_MODELS.map((id) => ({
    id,
    label: id.charAt(0).toUpperCase() + id.slice(1),
  }));
}

export async function codexModels(home: string): Promise<ModelOption[]> {
  try {
    const parsed = JSON.parse(
      await fs.readFile(path.join(home, ".codex", "models_cache.json"), "utf8"),
    ) as { models?: unknown };
    if (!Array.isArray(parsed.models)) return [];
    return parsed.models.flatMap((m: unknown) => {
      const e = (m ?? {}) as Record<string, unknown>;
      if (e.visibility !== "list" || typeof e.slug !== "string" || !e.slug)
        return [];
      const label =
        typeof e.display_name === "string" && e.display_name
          ? e.display_name
          : e.slug;
      return [{ id: e.slug, label }];
    });
  } catch {
    return []; // no cache yet, or unreadable → the free-text fallback applies
  }
}

export async function antigravityModels(
  run: () => Promise<string>,
): Promise<ModelOption[]> {
  let out: string;
  try {
    out = await run();
  } catch {
    return [];
  }
  return out.split(/\r?\n/).flatMap((line) => {
    const tab = line.indexOf("\t");
    if (tab < 1) return [];
    const id = line.slice(0, tab).trim();
    const label = line.slice(tab + 1).trim();
    return id ? [{ id, label: label || id }] : [];
  });
}

/** Runs the located `agy models`; resolves to empty output when agy is absent. */
export async function runAntigravityModels(): Promise<string> {
  const agy = await locateAntigravity();
  if (!agy) return "";
  return new Promise((resolve, reject) => {
    execFile(
      agy,
      ["models"],
      { timeout: 20_000, windowsHide: true },
      (err, stdout) => (err ? reject(err) : resolve(stdout)),
    );
  });
}

export function chooseModel(
  company: PeerCompany,
  saved: string | undefined,
  list: ModelOption[],
): string {
  if (saved) {
    if (list.length > 0 ? list.some((m) => m.id === saved) : isSafeModel(saved))
      return saved;
  }
  return PEER_MODEL_DEFAULTS[company];
}

// agy is checked by name only: its list comes from a slow `agy models`, and
// peer_open must never wait on it
export async function reviewModelFor(
  company: PeerCompany,
  saved: string | undefined,
  loadList: (company: PeerCompany) => Promise<ModelOption[]>,
): Promise<string> {
  const list = company === "antigravity" ? [] : await loadList(company);
  return chooseModel(company, saved, list);
}
