import { describe, it, expect } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureMcp } from "../../src/main/mcp-install";
import type { Workspace } from "../../src/shared/types";

const MCP_PATH = "D:\\app\\src\\hook\\mcp.mjs";

async function tmpSelf(): Promise<Workspace> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-mcp-"));
  return {
    id: root.toLowerCase(),
    name: "JARVIS",
    rootPath: root,
    kind: "code",
    sourceId: "gitnexus",
    isSelf: true,
  };
}

async function tmpDelegate(): Promise<Workspace> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-mcp-code-"));
  return {
    id: root.toLowerCase(),
    name: "AeroGraph",
    rootPath: root,
    kind: "code",
    sourceId: "gitnexus",
  };
}

describe("ensureMcp", () => {
  it("writes .mcp.json with the jarvis server into the cockpit's own root", async () => {
    const ws = await tmpSelf();
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    const written = JSON.parse(
      await fs.readFile(path.join(ws.rootPath, ".mcp.json"), "utf8"),
    );
    expect(written).toEqual({
      mcpServers: { jarvis: { command: "node", args: [MCP_PATH] } },
    });
  });

  it("merges into an existing file rather than clobbering it", async () => {
    const ws = await tmpSelf();
    const file = path.join(ws.rootPath, ".mcp.json");
    await fs.writeFile(
      file,
      JSON.stringify({
        mcpServers: { other: { command: "python", args: ["x.py"] } },
        somethingElse: true,
      }),
    );
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    const written = JSON.parse(await fs.readFile(file, "utf8"));
    expect(written.somethingElse).toBe(true);
    expect(written.mcpServers.other).toEqual({
      command: "python",
      args: ["x.py"],
    });
    expect(written.mcpServers.jarvis).toEqual({
      command: "node",
      args: [MCP_PATH],
    });
  });

  it("refuses to touch an unparseable file and reports failure", async () => {
    const ws = await tmpSelf();
    const file = path.join(ws.rootPath, ".mcp.json");
    await fs.writeFile(file, "{broken");
    expect(await ensureMcp(ws, MCP_PATH)).toBe(false);
    expect(await fs.readFile(file, "utf8")).toBe("{broken"); // untouched
  });

  it("never writes the jarvis server to a delegate workspace or a vault", async () => {
    const ws = await tmpDelegate();
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true); // nothing to do ≠ failure
    const written = JSON.parse(
      await fs.readFile(path.join(ws.rootPath, ".mcp.json"), "utf8"),
    );
    expect(written.mcpServers.jarvis).toBeUndefined();

    const vaultRoot = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-vault-"));
    const vault: Workspace = {
      ...ws,
      rootPath: vaultRoot,
      name: "Obsidian-valut",
      kind: "vault",
      sourceId: "vault",
    };
    expect(await ensureMcp(vault, MCP_PATH)).toBe(true);
    await expect(
      fs.access(path.join(vaultRoot, ".mcp.json")),
    ).rejects.toThrow();
  });

  // an .mcp.json an earlier topology left behind hands that session a second
  // jarvis_watch, which takes over the orchestrator's single waiter slot
  it("strips our server from a workspace that is no longer the orchestrator", async () => {
    const ws = await tmpDelegate();
    const file = path.join(ws.rootPath, ".mcp.json");
    await fs.writeFile(
      file,
      JSON.stringify({
        mcpServers: {
          jarvis: { command: "node", args: [MCP_PATH] },
          other: { command: "python", args: ["x.py"] },
        },
        somethingElse: true,
      }),
    );
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    const written = JSON.parse(await fs.readFile(file, "utf8"));
    expect(written.mcpServers.jarvis).toBeUndefined();
    expect(written.mcpServers.other).toEqual({
      command: "python",
      args: ["x.py"],
    });
    expect(written.somethingElse).toBe(true);
  });

  it("leaves a vault file holding none of our servers byte-identical", async () => {
    const ws = { ...(await tmpDelegate()), kind: "vault" as const };
    const file = path.join(ws.rootPath, ".mcp.json");
    const raw = '{"mcpServers":{"other":{"command":"python"}}}';
    await fs.writeFile(file, raw);
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    expect(await fs.readFile(file, "utf8")).toBe(raw);
  });

  // the file is not ours to delete — we did not create it, and mcpServers is
  // only one of its keys
  it("leaves an empty mcpServers when ours was the only entry", async () => {
    const ws = { ...(await tmpDelegate()), kind: "vault" as const };
    const file = path.join(ws.rootPath, ".mcp.json");
    await fs.writeFile(
      file,
      JSON.stringify({ mcpServers: { jarvis: { command: "node", args: [] } } }),
    );
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    expect(JSON.parse(await fs.readFile(file, "utf8"))).toEqual({
      mcpServers: {},
    });
  });

  it("leaves a delegate's unparseable file alone without failing the caller", async () => {
    const ws = await tmpDelegate();
    const file = path.join(ws.rootPath, ".mcp.json");
    await fs.writeFile(file, "{broken");
    expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
    expect(await fs.readFile(file, "utf8")).toBe("{broken");
  });

  describe("peer server", () => {
    const PEER_PATH = path.join(path.dirname(MCP_PATH), "peer.mjs");

    it("writes peer into a code workspace and keeps foreign servers", async () => {
      const ws = await tmpDelegate();
      const file = path.join(ws.rootPath, ".mcp.json");
      await fs.writeFile(
        file,
        JSON.stringify({
          mcpServers: {
            jarvis: { command: "node", args: [MCP_PATH] },
            other: { command: "python", args: ["x.py"] },
          },
        }),
      );
      expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
      const written = JSON.parse(await fs.readFile(file, "utf8"));
      expect(written.mcpServers.peer).toEqual({
        command: "node",
        args: [PEER_PATH],
      });
      expect(written.mcpServers.jarvis).toBeUndefined();
      expect(written.mcpServers.other).toEqual({
        command: "python",
        args: ["x.py"],
      });
    });

    it("writes into the folder it is given, such as a worktree", async () => {
      const ws = await tmpDelegate();
      const worktree = await fs.mkdtemp(path.join(os.tmpdir(), "jarvis-wt-"));
      expect(await ensureMcp(ws, MCP_PATH, worktree)).toBe(true);
      const written = JSON.parse(
        await fs.readFile(path.join(worktree, ".mcp.json"), "utf8"),
      );
      expect(written.mcpServers.peer.args).toEqual([PEER_PATH]);
      await expect(
        fs.access(path.join(ws.rootPath, ".mcp.json")),
      ).rejects.toThrow();
    });

    it("never writes peer into the main-agent folder", async () => {
      const self = await tmpSelf();
      await ensureMcp(self, MCP_PATH);
      const written = JSON.parse(
        await fs.readFile(path.join(self.rootPath, ".mcp.json"), "utf8"),
      );
      expect(written.mcpServers.peer).toBeUndefined();
    });

    it("leaves an unparseable file alone", async () => {
      const ws = await tmpDelegate();
      const file = path.join(ws.rootPath, ".mcp.json");
      await fs.writeFile(file, "{broken");
      expect(await ensureMcp(ws, MCP_PATH)).toBe(true);
      expect(await fs.readFile(file, "utf8")).toBe("{broken");
    });
  });
});
