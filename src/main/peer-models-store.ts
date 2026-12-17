import { promises as fs } from "node:fs";
import path from "node:path";

export type PeerCompany = "claude" | "antigravity" | "codex";

export const PEER_MODEL_DEFAULTS: Record<PeerCompany, string> = {
  claude: "sonnet",
  antigravity: "gemini-4-hydrogen-high",
  codex: "gpt-6.2-sol",
};

const COMPANIES = Object.keys(PEER_MODEL_DEFAULTS) as PeerCompany[];

/** The model goes onto a command line, so a value that could read as a flag
 * or carry a space is refused. */
export const isSafeModel = (model: string): boolean =>
  /^[A-Za-z0-9][\w.:-]*$/.test(model);

export const peerModelsPath = (userData: string): string =>
  path.join(userData, "jarvis-peer-models.json");

export async function readPeerModels(
  userData: string,
): Promise<Partial<Record<PeerCompany, string>>> {
  try {
    const parsed: unknown = JSON.parse(
      await fs.readFile(peerModelsPath(userData), "utf8"),
    );
    const p = (
      typeof parsed === "object" && parsed !== null ? parsed : {}
    ) as Record<string, unknown>;
    const out: Partial<Record<PeerCompany, string>> = {};
    for (const company of COMPANIES) {
      const v = p[company];
      if (typeof v === "string" && v) out[company] = v;
    }
    return out;
  } catch {
    return {}; // missing or unreadable → every company uses its default
  }
}

export async function writePeerModel(
  userData: string,
  company: PeerCompany,
  model: string,
): Promise<void> {
  const current = await readPeerModels(userData);
  await fs.writeFile(
    peerModelsPath(userData),
    JSON.stringify({ ...current, [company]: model }, null, 2) + "\n",
    "utf8",
  );
}
