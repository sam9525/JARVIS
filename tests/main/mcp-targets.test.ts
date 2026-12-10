import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  mcpCommands,
  resolveTargets,
  type ListDir,
  type ReadText,
  type TargetPaths,
} from "../../src/main/mcp-targets";

const home = "C:\\Users\\u";
const claudeJson = path.join(home, ".claude.json");
const codexToml = path.join(home, ".codex", "config.toml");
const geminiJson = path.join(home, ".gemini", "config", "mcp_config.json");

const reader =
  (files: Record<string, string>): ReadText =>
  async (file) =>
    files[file] ?? null;

const paths: TargetPaths = {
  npmBin: "C:\\npm",
  uvBin: "C:\\Users\\u\\.local\\bin",
  uvToolDir: "C:\\uv\\tools",
};

const shim = (target: string) =>
  `@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\${target}" %*\r\n`;

const npmFiles: Record<string, string> = {
  "C:\\npm\\context7-mcp.cmd": shim("@upstash\\context7-mcp\\dist\\index.js"),
  "C:\\npm\\gitnexus.cmd": shim("gitnexus\\dist\\cli\\index.js"),
};

const noDirs: ListDir = async () => [];

describe("mcpCommands", () => {
  it("collects commands from all three configs", async () => {
    const read = reader({
      [claudeJson]: JSON.stringify({
        mcpServers: { context7: { command: "C:\\npm\\context7-mcp.cmd" } },
        projects: {
          "D:/v": {
            mcpServers: { pdf: { command: "C:\\npm\\pdf-reader-mcp.cmd" } },
          },
        },
      }),
      [codexToml]:
        'model = "x"\n[mcp_servers.gitnexus]\ncommand = "C:\\\\npm\\\\gitnexus"\nargs = ["mcp"]\n',
      [geminiJson]: JSON.stringify({
        mcpServers: { gitnexus: { command: "C:\\npm\\gitnexus.cmd" } },
      }),
    });
    const commands = await mcpCommands(home, read);
    expect(commands).toEqual(
      expect.arrayContaining([
        "C:\\npm\\context7-mcp.cmd",
        "C:\\npm\\pdf-reader-mcp.cmd",
        "C:\\npm\\gitnexus",
        "C:\\npm\\gitnexus.cmd",
      ]),
    );
    expect(commands).toHaveLength(4);
  });

  it("skips missing and broken files", async () => {
    const read = reader({
      [claudeJson]: JSON.stringify({
        mcpServers: { context7: { command: "C:\\npm\\context7-mcp.cmd" } },
      }),
      [geminiJson]: "{not json",
    });
    expect(await mcpCommands(home, read)).toEqual([
      "C:\\npm\\context7-mcp.cmd",
    ]);
  });

  it("skips servers with no command", async () => {
    const read = reader({
      [claudeJson]: JSON.stringify({
        mcpServers: { remote: { type: "http", url: "https://x.example/mcp" } },
      }),
    });
    expect(await mcpCommands(home, read)).toEqual([]);
  });

  it("reads only the command of a server section, not of its env table", async () => {
    const read = reader({
      [codexToml]:
        "[mcp_servers.repl]\ncommand = 'C:\\x\\repl.exe'\n[mcp_servers.repl.env]\ncommand = \"not-a-server\"\n",
    });
    expect(await mcpCommands(home, read)).toEqual(["C:\\x\\repl.exe"]);
  });
});

describe("resolveTargets", () => {
  it("maps a scoped shim", async () => {
    const targets = await resolveTargets(
      ["C:\\npm\\context7-mcp.cmd"],
      paths,
      reader(npmFiles),
      noDirs,
    );
    expect(targets).toEqual([
      {
        kind: "npm",
        pkg: "@upstash/context7-mcp",
        dir: path.join("C:\\npm", "node_modules", "@upstash", "context7-mcp"),
      },
    ]);
  });

  it("maps an extensionless command", async () => {
    const targets = await resolveTargets(
      ["C:\\npm\\gitnexus"],
      paths,
      reader(npmFiles),
      noDirs,
    );
    expect(targets).toEqual([
      {
        kind: "npm",
        pkg: "gitnexus",
        dir: path.join("C:\\npm", "node_modules", "gitnexus"),
      },
    ]);
  });

  it("maps a uv tool from git", async () => {
    const receipt = [
      "[tool]",
      'requirements = [{ name = "serena-agent", git = "https://github.com/oraios/serena" }]',
      "entrypoints = [",
      '    { name = "serena", install-path = "C:/Users/u/.local/bin/serena.exe", from = "serena-agent" },',
      "]",
    ].join("\n");
    const listDir: ListDir = async (dir) =>
      dir === paths.uvToolDir ? ["serena-agent"] : [];
    const targets = await resolveTargets(
      ["C:\\Users\\u\\.local\\bin\\serena.exe"],
      paths,
      reader({
        [path.join(paths.uvToolDir, "serena-agent", "uv-receipt.toml")]:
          receipt,
      }),
      listDir,
    );
    expect(targets).toEqual([
      {
        kind: "uv",
        tool: "serena-agent",
        dir: path.join(paths.uvToolDir, "serena-agent"),
        git: "https://github.com/oraios/serena",
      },
    ]);
  });

  it("skips npx, uvx and foreign paths", async () => {
    const targets = await resolveTargets(
      ["npx", "uvx", "C:\\Program Files\\x\\node_repl.exe"],
      paths,
      reader(npmFiles),
      noDirs,
    );
    expect(targets).toEqual([]);
  });

  it("dedupes across agents", async () => {
    const targets = await resolveTargets(
      ["C:\\npm\\gitnexus", "C:\\npm\\gitnexus.cmd"],
      paths,
      reader(npmFiles),
      noDirs,
    );
    expect(targets.map((t) => (t.kind === "npm" ? t.pkg : t.tool))).toEqual([
      "gitnexus",
    ]);
  });
});
