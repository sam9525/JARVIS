import os from "node:os";
import type { AgentId, Workspace } from "../../shared/types";
import type { RawHookEvent } from "../event-mapper";
import { claudeAdapter } from "./claude";
import { createCodexAdapter } from "./codex";
import { locateCodex } from "./codex-locate";
import { createAntigravityAdapter } from "./antigravity";
import { locateAntigravity } from "./antigravity-locate";
import { createAntigravityEnrich } from "./antigravity-transcript";
import { isAntigravityTrusted } from "./antigravity-trust";
import { trustAntigravityWorktree } from "./antigravity-trust-worktree";
import {
  trustAntigravityRoot,
  type TrustWrite,
} from "./antigravity-trust-root";
import { trustCodexRoot } from "./codex-trust-root";

export interface AgentFeatures {
  askPanel: boolean;
  permissionCard: boolean;
  statusLine: boolean;
  slashList: boolean;
  trustCheck: boolean;
  resume: boolean;
}

export interface AgentCommandOpts {
  dangerous: boolean;
  model?: string;
  resume: boolean | string;
  /** a review peer: the agent's own plan mode, where it has one */
  readOnly?: boolean;
  /** Codex only: writes stay in the session's folder and Codex asks for the rest */
  workspaceOnly?: boolean;
  /** the file that holds the peer MCP server; set for project sessions only */
  peerConfigPath?: string;
  /** Antigravity only: the file its CLI log goes to */
  logFile?: string;
  forwardPath: string;
  hooksRoot: string;
  /** the workspace's own folder, which a worktree session sits outside of */
  workspaceRoot?: string;
}

export interface TrustLaunch {
  dangerous: boolean;
  readOnly: boolean;
}

export interface AgentAdapter {
  id: AgentId;
  features: AgentFeatures;
  /** null = the program was not found */
  command(
    opts: AgentCommandOpts,
  ): Promise<{ file: string; args: string[] } | null>;
  /** false = the preparation failed (reported as hooksOk) */
  prepare(ctx: {
    cwd: string;
    ws: Workspace;
    forwardPath: string;
    mcpPath: string;
    hooksRoot: string;
  }): Promise<boolean>;
  normalize(raw: Record<string, unknown>): RawHookEvent[];
  /** Adds what the hook body lacks; awaited after the reply, before normalize. */
  enrich?(raw: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** The name the ready gate is noted with; absent means raw.hook_event_name. */
  gateEvent?(raw: Record<string, unknown>): string | undefined;
  /** false = the agent will ask its own trust question for this folder,
   * launched with these flags. */
  trusted?(cwd: string, launch: TrustLaunch): Promise<boolean>;
  /** Adds a repo root to the agent's own trusted list, on the user's answer. */
  trustRoot?(root: string): Promise<TrustWrite>;
}

export const AGENTS: readonly AgentAdapter[] = [
  claudeAdapter,
  createCodexAdapter(locateCodex, {
    trustRoot: (root) => trustCodexRoot(os.homedir(), root),
  }),
  createAntigravityAdapter({
    locate: () => locateAntigravity(),
    enrich: createAntigravityEnrich(os.homedir()),
    trusted: (cwd) => isAntigravityTrusted(os.homedir(), cwd),
    trustRoot: (root) => trustAntigravityRoot(os.homedir(), root),
    trustWorktree: (root, cwd) =>
      trustAntigravityWorktree(os.homedir(), root, cwd),
  }),
];

export function agentById(id: unknown): AgentAdapter {
  return AGENTS.find((a) => a.id === id) ?? claudeAdapter;
}
