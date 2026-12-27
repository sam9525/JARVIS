import { randomUUID } from "node:crypto";
import type { AgentId } from "../shared/types";
import { claudeCommand } from "./agents/claude";

export { isSessionId } from "../shared/session-id";

// Structural subset of node-pty's IPty — lets tests inject fakes and keeps
// this module free of the native import (index.ts injects the real spawn).
export interface PtyLike {
  onData(cb: (data: string) => void): void;
  onExit(cb: (e: { exitCode: number }) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

export interface SpawnOpts {
  cwd: string;
  cols: number;
  rows: number;
  env: Record<string, string | undefined>;
}

export type SpawnFn = (
  file: string,
  args: string[],
  opts: SpawnOpts,
) => PtyLike;

export interface PtyManagerEvents {
  onData(key: string, data: string): void;
  onExit(key: string, exitCode: number): void;
}

/** How long `kill` waits for the process to exit before resolving anyway. */
export const KILL_WAIT_MS = 3000;

export function createPtyManager(spawnFn: SpawnFn, events: PtyManagerEvents) {
  const ptys = new Map<string, PtyLike>();
  const tokens = new Map<string, string>();
  const tokenOfPty = new Map<PtyLike, string>();
  // a killed pty's exit resolves its kill instead of reaching events.onExit
  const exitWaiters = new Map<PtyLike, () => void>();
  return {
    launch(
      key: string,
      cwd: string,
      cols: number,
      rows: number,
      dangerous = false,
      model?: string,
      resume: boolean | string = false,
      statusLine?: string,
      agent?: { id: AgentId; file: string; args: string[] },
      extraEnv?: Record<string, string>,
    ): void {
      if (ptys.has(key)) return; // one live pty per session key
      const { file, args } = agent ?? claudeCommand(dangerous, model, resume);
      // an app started from inside a JARVIS terminal inherits that session's
      // JARVIS_STATUSLINE, JARVIS_AGENT and JARVIS_TOKEN, so the inherited
      // values are dropped, not passed on
      const parentEnv = { ...process.env };
      delete parentEnv.JARVIS_STATUSLINE;
      delete parentEnv.JARVIS_AGENT;
      delete parentEnv.JARVIS_TOKEN;
      if (parentEnv.JARVIS_SESSION) {
        // under a JARVIS terminal they can be the main agent's; elsewhere they
        // are the user's own
        delete parentEnv.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
        delete parentEnv.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE;
      }
      const token = randomUUID();
      const p = spawnFn(file, args, {
        cwd,
        cols,
        rows,
        // the hook forwarder reads JARVIS_SESSION to tag its events; the
        // status line wrapper reads JARVIS_STATUSLINE for the user's own command
        env: {
          ...parentEnv,
          ...extraEnv,
          JARVIS_SESSION: key,
          JARVIS_TOKEN: token,
          ...(agent ? { JARVIS_AGENT: agent.id } : {}),
          ...(typeof statusLine === "string"
            ? { JARVIS_STATUSLINE: statusLine }
            : {}),
        },
      });
      ptys.set(key, p);
      tokens.set(token, key);
      tokenOfPty.set(p, token);
      p.onData((d) => events.onData(key, d));
      p.onExit(({ exitCode }) => {
        tokens.delete(token);
        tokenOfPty.delete(p);
        // a killed pty's late exit must not remove a relaunch of the same key
        if (ptys.get(key) !== p) {
          exitWaiters.get(p)?.();
          return;
        }
        ptys.delete(key);
        events.onExit(key, exitCode);
      });
    },
    write(key: string, data: string): boolean {
      const p = ptys.get(key);
      if (!p) return false;
      p.write(data);
      return true;
    },
    has(key: string): boolean {
      return ptys.has(key);
    },
    keys(): string[] {
      return [...ptys.keys()];
    },
    keyOfToken(token: string): string | undefined {
      return tokens.get(token);
    },
    resize(key: string, cols: number, rows: number): void {
      ptys.get(key)?.resize(cols, rows);
    },
    /** Resolves once the process has exited — a dying process still holds
     * its cwd, and Windows refuses to remove that folder — or at
     * KILL_WAIT_MS if no exit comes. False when no pty has the key. */
    kill(key: string): Promise<boolean> {
      const p = ptys.get(key);
      if (!p) return Promise.resolve(false);
      ptys.delete(key);
      const token = tokenOfPty.get(p);
      if (token) {
        tokens.delete(token);
        tokenOfPty.delete(p);
      }
      const exited = new Promise<boolean>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          exitWaiters.delete(p);
          resolve(true);
        };
        const timer = setTimeout(done, KILL_WAIT_MS);
        exitWaiters.set(p, done);
      });
      p.kill();
      return exited;
    },
    killAll(): void {
      for (const p of ptys.values()) p.kill();
      ptys.clear();
      tokens.clear();
      tokenOfPty.clear();
    },
  };
}
