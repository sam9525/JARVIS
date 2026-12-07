import { promises as fs } from "node:fs";
import type { Workspace } from "../shared/types";
import type { SessionInfo } from "./sessions";

export const PEER_CONFIG_NAME = "peer-mcp.json";

// Project sessions get the peer server through --mcp-config pointing here, so
// no file lands in the user's repo (it would show as uncommitted work and
// trigger Claude Code's per-folder approval prompt). The path is rewritten at
// every boot because the app may have moved.
export async function writePeerConfig(
  file: string,
  peerPath: string,
): Promise<void> {
  const config = {
    mcpServers: { peer: { command: "node", args: [peerPath] } },
  };
  await fs
    .writeFile(file, JSON.stringify(config, null, 2) + "\n")
    .catch((err) => console.error("peer config write failed:", err));
}

// The main agent orchestrates through jarvis_*, vault and scratch folders
// hold no project to review, and a peer (`peerOf` set) never opens peers.
export const usesPeerServer = (ws: Workspace, peerOf?: string): boolean =>
  ws.kind === "code" && !ws.isSelf && !ws.isScratch && !peerOf;

export const canProposeTodo = (ws: Workspace, info: SessionInfo): boolean =>
  usesPeerServer(ws, info.peerOf) && (info.agent ?? "claude") === "claude";
