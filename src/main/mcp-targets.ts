import { promises as fs } from "node:fs";
import path from "node:path";
import type { Run } from "./mcp-update";

/** Something a daily update can bring to its latest version. `dir` is the
 * install folder, which a running server's command line contains. */
export type McpTarget =
  | { kind: "npm"; pkg: string; dir: string }
  | { kind: "uv"; tool: string; dir: string; git?: string };

export interface TargetPaths {
  npmBin: string;
  uvBin: string;
  uvToolDir: string;
}

/** A file's text, or null when it is missing or unreadable. */
export type ReadText = (file: string) => Promise<string | null>;
/** A folder's entry names, or [] when it is missing. */
export type ListDir = (dir: string) => Promise<string[]>;

export const readTextOrNull: ReadText = (file) =>
  fs.readFile(file, "utf8").catch(() => null);

export const listDirectory: ListDir = (dir) => fs.readdir(dir).catch(() => []);

const PATH_TIMEOUT_MS = 15_000;

/** Where npm and uv put their programs. A tool that is missing gives "",
 * which matches no command. */
export async function targetPaths(
  run: Run,
  platform: NodeJS.Platform = process.platform,
): Promise<TargetPaths> {
  const ask = async (file: string, args: string[]) => {
    const { code, stdout } = await run(file, args, PATH_TIMEOUT_MS);
    return code === 0 ? stdout.trim() : "";
  };
  const [npmPrefix, uvBin, uvToolDir] = await Promise.all([
    ask("npm", ["prefix", "-g"]),
    ask("uv", ["tool", "dir", "--bin"]),
    ask("uv", ["tool", "dir"]),
  ]);
  // npm puts Windows shims in the prefix itself, POSIX links in <prefix>/bin
  const npmBin =
    npmPrefix && platform !== "win32" ? path.join(npmPrefix, "bin") : npmPrefix;
  return { npmBin, uvBin, uvToolDir };
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const parseJson = (text: string | null): Record<string, unknown> | null => {
  if (text === null) return null;
  try {
    return asObject(JSON.parse(text));
  } catch {
    return null;
  }
};

const commandsOf = (servers: unknown): string[] =>
  Object.values(asObject(servers) ?? {}).flatMap((server) => {
    const command = asObject(server)?.command;
    return typeof command === "string" && command !== "" ? [command] : [];
  });

// A line scan, not a TOML parser: only `command` inside a `[mcp_servers.<name>]`
// header counts, so the same key in that server's `.env` table is ignored.
const tomlCommands = (text: string | null): string[] => {
  if (text === null) return [];
  const commands: string[] = [];
  let inServer = false;
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      inServer = /^mcp_servers\.[^.]+$/.test(header[1].trim());
      continue;
    }
    if (!inServer) continue;
    const basic = /^\s*command\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(line);
    const literal = /^\s*command\s*=\s*'([^']*)'/.exec(line);
    if (basic) commands.push(basic[1].replace(/\\(.)/g, "$1"));
    else if (literal) commands.push(literal[1]);
  }
  return commands;
};

/** Every MCP server command in the Claude, Codex and agy configs under `home`. */
export async function mcpCommands(
  home: string,
  read: ReadText,
): Promise<string[]> {
  const claude = parseJson(await read(path.join(home, ".claude.json")));
  const projects = Object.values(asObject(claude?.projects) ?? {});
  const gemini = parseJson(
    await read(path.join(home, ".gemini", "config", "mcp_config.json")),
  );
  return [
    ...commandsOf(claude?.mcpServers),
    ...projects.flatMap((p) => commandsOf(asObject(p)?.mcpServers)),
    ...tomlCommands(await read(path.join(home, ".codex", "config.toml"))),
    ...commandsOf(gemini?.mcpServers),
  ];
}

const norm = (p: string): string =>
  p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

const dirOf = (p: string): string => norm(p).replace(/\/[^/]*$/, "");

// ponytail: reads Windows .cmd shims only; on macOS the npm bin entries are
// symlinks, so npm servers there resolve to nothing until a symlink read is added.
const SHIM_TARGET = /node_modules[\\/]((?:@[^\\/"]+[\\/])?[^\\/"]+)[\\/]/;

async function npmTarget(
  command: string,
  npmBin: string,
  read: ReadText,
): Promise<McpTarget | null> {
  const candidates = /\.cmd$/i.test(command) ? [command] : [`${command}.cmd`];
  for (const shim of candidates) {
    const match = SHIM_TARGET.exec((await read(shim)) ?? "");
    if (!match) continue;
    const pkg = match[1].replace(/\\/g, "/");
    return {
      kind: "npm",
      pkg,
      dir: path.join(npmBin, "node_modules", ...pkg.split("/")),
    };
  }
  return null;
}

async function uvTarget(
  command: string,
  uvToolDir: string,
  read: ReadText,
  listDir: ListDir,
): Promise<McpTarget | null> {
  for (const tool of await listDir(uvToolDir)) {
    const dir = path.join(uvToolDir, tool);
    const receipt = await read(path.join(dir, "uv-receipt.toml"));
    if (receipt === null) continue;
    const installPaths = [...receipt.matchAll(/install-path\s*=\s*"([^"]+)"/g)];
    if (!installPaths.some((m) => norm(m[1]) === norm(command))) continue;
    const git = /git\s*=\s*"([^"]+)"/.exec(receipt)?.[1];
    return git ? { kind: "uv", tool, dir, git } : { kind: "uv", tool, dir };
  }
  return null;
}

/** The npm packages and uv tools behind `commands`, once each. Commands that
 * are not in the npm or uv bin folders (npx, uvx, other programs) are left out. */
export async function resolveTargets(
  commands: string[],
  paths: TargetPaths,
  read: ReadText,
  listDir: ListDir,
): Promise<McpTarget[]> {
  const found = new Map<string, McpTarget>();
  for (const command of commands) {
    const folder = dirOf(command);
    const target =
      paths.npmBin && folder === norm(paths.npmBin)
        ? await npmTarget(command, paths.npmBin, read)
        : paths.uvBin && folder === norm(paths.uvBin)
          ? await uvTarget(command, paths.uvToolDir, read, listDir)
          : null;
    if (!target) continue;
    const key =
      target.kind === "npm" ? `npm:${target.pkg}` : `uv:${target.tool}`;
    if (!found.has(key)) found.set(key, target);
  }
  return [...found.values()];
}
