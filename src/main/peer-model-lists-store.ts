import { promises as fs } from "node:fs";
import path from "node:path";
import type { ModelOption } from "./peer-model-lists";
import { PEER_MODEL_DEFAULTS, type PeerCompany } from "./peer-models-store";

export type PeerModelLists = Partial<Record<PeerCompany, ModelOption[]>>;

const COMPANIES = Object.keys(PEER_MODEL_DEFAULTS) as PeerCompany[];

export const peerModelListsPath = (userData: string): string =>
  path.join(userData, "jarvis-peer-model-lists.json");

function parseOptions(value: unknown[]): ModelOption[] {
  const options: ModelOption[] = [];
  for (const item of value) {
    if (typeof item !== "object" || item === null) continue;
    const e = item as Record<string, unknown>;
    if (
      typeof e.id === "string" &&
      e.id &&
      typeof e.label === "string" &&
      e.label
    ) {
      options.push({ id: e.id, label: e.label });
    }
  }
  return options;
}

export async function readPeerModelLists(
  userData: string,
): Promise<PeerModelLists> {
  try {
    const parsed: unknown = JSON.parse(
      await fs.readFile(peerModelListsPath(userData), "utf8"),
    );
    const p = (
      typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? parsed
        : {}
    ) as Record<string, unknown>;
    const out: PeerModelLists = {};
    for (const company of COMPANIES) {
      const v = p[company];
      if (Array.isArray(v)) out[company] = parseOptions(v);
    }
    return out;
  } catch {
    return {};
  }
}

export async function writePeerModelLists(
  userData: string,
  lists: PeerModelLists,
): Promise<void> {
  await fs.writeFile(
    peerModelListsPath(userData),
    JSON.stringify(lists, null, 2) + "\n",
    "utf8",
  );
}
