import { promises as fs } from "node:fs";
import path from "node:path";
import type { Workspace } from "../shared/types";

const SERVER = "jarvis";
const PEER_SERVER = "peer";

const asObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

// A .mcp.json an earlier topology left in a delegate's root keeps handing that
// session the jarvis_* tools: orchestrate holds a single waiter slot, so a
// second jarvis_watch overwrites the orchestrator's park, and a delegate that
// is no longer isSelf can jarvis_send to itself. Foreign servers stay, and a
// file that needs no change is left byte-identical — the same shape
// hook-install uses to clean v1's entry out of a shared settings file. The
// file itself is never deleted: we did not create it, and mcpServers is only
// one of its keys. A code workspace also gets the peer server, which lets its
// sessions open read-only reviewers.
async function syncDelegateFile(
  file: string,
  peerPath: string | null,
): Promise<void> {
  const raw = await fs.readFile(file, "utf8").catch(() => null);
  if (raw === null && peerPath === null) return;
  let config: Record<string, unknown> = {};
  if (raw !== null) {
    try {
      const parsed = asObject(JSON.parse(raw));
      if (!parsed) return;
      config = parsed;
    } catch {
      return; // someone else's broken file — not ours to fix
    }
  }
  const servers = asObject(config.mcpServers) ?? {};
  const next = { ...servers };
  delete next[SERVER];
  if (peerPath !== null)
    next[PEER_SERVER] = { command: "node", args: [peerPath] };
  if (raw !== null && JSON.stringify(next) === JSON.stringify(servers)) return;
  await fs
    .writeFile(
      file,
      JSON.stringify({ ...config, mcpServers: next }, null, 2) + "\n",
    )
    .catch(() => undefined);
}

// .mcp.json goes to the isSelf workspace only — the main agent's folder, not
// the JARVIS repo: one orchestrator, N delegates. A second workspace holding
// jarvis_send could delegate back, so this guard is the topology, and it runs
// in both directions: every other workspace has our entry taken back out.
// isSelf is dev-only (see index.ts), which matches terminals. cwd is the
// folder the session runs in: a worktree reads its own .mcp.json.
export async function ensureMcp(
  ws: Workspace,
  mcpPath: string,
  cwd: string = ws.rootPath,
): Promise<boolean> {
  const file = path.join(cwd, ".mcp.json");
  if (!ws.isSelf) {
    const wantsPeer = ws.kind === "code" && !ws.isScratch;
    await syncDelegateFile(
      file,
      wantsPeer ? path.join(path.dirname(mcpPath), "peer.mjs") : null,
    );
    return true; // nothing to install — not a failure
  }
  let config: Record<string, unknown> = {};
  const raw = await fs.readFile(file, "utf8").catch(() => null);
  if (raw !== null) {
    try {
      config = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return false; // someone else's broken file — not ours to fix
    }
  }
  if (!asObject(config)) return false;
  const servers = {
    ...((config.mcpServers as Record<string, unknown>) ?? {}),
    [SERVER]: { command: "node", args: [mcpPath] },
  };
  try {
    await fs.writeFile(
      file,
      JSON.stringify({ ...config, mcpServers: servers }, null, 2) + "\n",
    );
  } catch {
    return false; // read-only root etc. — caller still launches the terminal
  }
  return true;
}
