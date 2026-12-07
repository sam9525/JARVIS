import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Workspace } from "../../src/shared/types";
import type { SessionInfo } from "../../src/main/sessions";
import {
  canProposeTodo,
  usesPeerServer,
  writePeerConfig,
} from "../../src/main/peer-config";

describe("writePeerConfig", () => {
  it("writes an mcpServers object holding the peer server", async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-peercfg-"));
    const file = path.join(dir, "peer-mcp.json");
    await writePeerConfig(file, "D:/app/hook/peer.mjs");
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({
      mcpServers: { peer: { command: "node", args: ["D:/app/hook/peer.mjs"] } },
    });
  });
});

describe("usesPeerServer", () => {
  const ws: Workspace = {
    id: "x",
    name: "X",
    rootPath: "/x",
    kind: "code",
    sourceId: "gitnexus",
  };
  it("is true for a project code workspace only", () => {
    expect(usesPeerServer(ws)).toBe(true);
    expect(usesPeerServer({ ...ws, isSelf: true })).toBe(false);
    expect(usesPeerServer({ ...ws, isScratch: true })).toBe(false);
    expect(usesPeerServer({ ...ws, kind: "vault" })).toBe(false);
  });

  it("is false for a peer's own tab, so a peer never sees the peer tools", () => {
    expect(usesPeerServer(ws, "first")).toBe(false);
    expect(usesPeerServer(ws, undefined)).toBe(true);
  });
});

describe("canProposeTodo", () => {
  const ws: Workspace = {
    id: "x",
    name: "X",
    rootPath: "/x",
    kind: "code",
    sourceId: "gitnexus",
  };
  const info = (overrides: Partial<SessionInfo> = {}): SessionInfo => ({
    key: "x#1",
    workspaceId: "x",
    label: "1",
    cwd: "/x",
    worktree: false,
    delegated: false,
    ...overrides,
  });

  it("is true for a code Claude session, including when agent is absent", () => {
    expect(canProposeTodo(ws, info({ agent: "claude" }))).toBe(true);
    expect(canProposeTodo(ws, info())).toBe(true);
  });

  it("is false for vault, self, scratch, peer, or non-Claude sessions", () => {
    expect(canProposeTodo({ ...ws, kind: "vault" }, info())).toBe(false);
    expect(canProposeTodo({ ...ws, isSelf: true }, info())).toBe(false);
    expect(canProposeTodo({ ...ws, isScratch: true }, info())).toBe(false);
    expect(canProposeTodo(ws, info({ peerOf: "main" }))).toBe(false);
    expect(canProposeTodo(ws, info({ agent: "codex" }))).toBe(false);
    expect(canProposeTodo(ws, info({ agent: "antigravity" }))).toBe(false);
  });
});
