import { execFile } from "node:child_process";
import path from "node:path";
import type { ListDir, McpTarget, ReadText } from "./mcp-targets";

export const MCP_UPDATE_BUDGET_MS = 90_000;

/** Runs a program; never rejects. A spawn error or a timeout gives code null. */
export type Run = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ code: number | null; stdout: string }>;

export interface UpdateDeps {
  run: Run;
  /** Every running process's command line. */
  commandLines: () => Promise<string[]>;
  now: () => number;
  readText: ReadText;
  listDir: ListDir;
}

/** `checked` is false when a version check could not finish (offline, a
 * timeout, output that did not parse), so the day is tried again. */
export interface UpdateResult {
  checked: boolean;
  note: string | null;
}

interface Pending {
  name: string;
  from: string;
  to: string;
  dir: string;
  file: string;
  args: string[];
  /** a git tool's upgrade only counts when the installed commit moved */
  verify?: () => Promise<boolean>;
}

// Names reach a shell (npm is a .cmd on Windows), so only what npm and uv
// themselves accept gets through.
const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const UV_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// the scope goes, unless the name left says nothing on its own (@playwright/mcp)
const shortName = (pkg: string): string => {
  const scoped = /^@([^/]+)\/(.+)$/.exec(pkg);
  if (!scoped) return pkg;
  return scoped[2] === "mcp" ? scoped[1] : scoped[2];
};

// npm shims start node with "%dp0%\node_modules", so a real command line can
// hold `npm\\node_modules`: runs of separators collapse to one
const norm = (p: string): string => p.replace(/[\\/]+/g, "/").toLowerCase();

async function npmPending(
  targets: Extract<McpTarget, { kind: "npm" }>[],
  run: Run,
): Promise<Pending[] | null> {
  const { code, stdout } = await run(
    "npm",
    ["outdated", "-g", "--json"],
    MCP_UPDATE_BUDGET_MS,
  );
  // npm exits 1 whenever anything is outdated, so 1 is a normal answer
  if ((code !== 0 && code !== 1) || stdout.trim() === "") return null;
  let report: Record<string, { current?: string; latest?: string }>;
  try {
    report = JSON.parse(stdout);
  } catch {
    return null;
  }
  return targets.flatMap((t) => {
    const entry = report[t.pkg];
    if (!entry?.current || !entry.latest || entry.current === entry.latest)
      return [];
    return [
      {
        name: shortName(t.pkg),
        from: entry.current,
        to: entry.latest,
        dir: t.dir,
        file: "npm",
        args: ["install", "-g", `${t.pkg}@latest`],
      },
    ];
  });
}

async function uvIndexPending(
  targets: Extract<McpTarget, { kind: "uv" }>[],
  run: Run,
): Promise<Pending[] | null> {
  const { code, stdout } = await run(
    "uv",
    ["tool", "list", "--outdated"],
    MCP_UPDATE_BUDGET_MS,
  );
  if (code !== 0) return null;
  const latest = new Map<string, [string, string]>();
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^(\S+) v(\S+) \[latest: v?([^\]]+)\]/.exec(line);
    if (m) latest.set(m[1], [m[2], m[3]]);
  }
  return targets.flatMap((t) => {
    const versions = latest.get(t.tool);
    return versions
      ? [
          {
            name: t.tool,
            from: versions[0],
            to: versions[1],
            dir: t.dir,
            file: "uv",
            args: ["tool", "upgrade", t.tool],
          },
        ]
      : [];
  });
}

// ponytail: Windows venv layout (Lib\site-packages); POSIX venvs keep it under
// lib/pythonX.Y, so a git tool there reads no commit and is reported unchecked.
async function installedCommit(
  dir: string,
  deps: UpdateDeps,
): Promise<string | null> {
  const site = path.join(dir, "Lib", "site-packages");
  for (const entry of await deps.listDir(site)) {
    if (!entry.endsWith(".dist-info")) continue;
    const text = await deps.readText(path.join(site, entry, "direct_url.json"));
    if (text === null) continue;
    try {
      const commit = JSON.parse(text)?.vcs_info?.commit_id;
      if (typeof commit === "string") return commit;
    } catch {
      /* a broken file is no commit */
    }
  }
  return null;
}

async function gitPending(
  t: Extract<McpTarget, { kind: "uv" }> & { git: string },
  deps: UpdateDeps,
): Promise<Pending[] | null> {
  const installed = await installedCommit(t.dir, deps);
  const { code, stdout } = await deps.run(
    "git",
    ["ls-remote", t.git, "HEAD"],
    MCP_UPDATE_BUDGET_MS,
  );
  const remote = /^([0-9a-f]{40})\s/.exec(stdout)?.[1];
  if (installed === null || code !== 0 || !remote) return null;
  if (installed === remote) return [];
  return [
    {
      name: t.tool,
      from: installed.slice(0, 7),
      to: remote.slice(0, 7),
      dir: t.dir,
      file: "uv",
      args: ["tool", "upgrade", t.tool],
      verify: async () => (await installedCommit(t.dir, deps)) === remote,
    },
  ];
}

const noteOf = (
  updated: string[],
  skipped: string[],
  failed: string[],
  notReached: string[],
): string | null => {
  const rest = [
    ...skipped.map((n) => `skipped ${n}: in use`),
    ...failed.map((n) => `failed ${n}`),
    ...(notReached.length ? [`not reached: ${notReached.join(", ")}`] : []),
  ];
  if (updated.length)
    return [`MCP servers updated: ${updated.join(", ")}`, ...rest].join(" · ");
  return rest.length ? `MCP servers: ${rest.join(" · ")}` : null;
};

/** Brings every target to its latest version, one at a time, skipping any
 * whose install folder a running process holds, within MCP_UPDATE_BUDGET_MS. */
export async function updateMcpServers(
  targets: McpTarget[],
  deps: UpdateDeps,
): Promise<UpdateResult> {
  const start = deps.now();
  const npmTargets = targets.filter(
    (t): t is Extract<McpTarget, { kind: "npm" }> =>
      t.kind === "npm" && NPM_NAME.test(t.pkg),
  );
  const uvTargets = targets.filter(
    (t): t is Extract<McpTarget, { kind: "uv" }> =>
      t.kind === "uv" && UV_NAME.test(t.tool),
  );
  const checks: Promise<Pending[] | null>[] = [];
  if (npmTargets.length) checks.push(npmPending(npmTargets, deps.run));
  const indexTools = uvTargets.filter((t) => !t.git);
  if (indexTools.length) checks.push(uvIndexPending(indexTools, deps.run));
  for (const t of uvTargets)
    if (t.git) checks.push(gitPending({ ...t, git: t.git }, deps));
  const results = await Promise.all(checks);
  const checked = results.every((r) => r !== null);
  const pending = results.flatMap((r) => r ?? []);
  if (pending.length === 0) return { checked, note: null };

  const running = (await deps.commandLines()).map(norm);
  const updated: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const notReached: string[] = [];
  for (const p of pending) {
    const elapsed = deps.now() - start;
    if (elapsed >= MCP_UPDATE_BUDGET_MS) {
      notReached.push(p.name);
      continue;
    }
    // the trailing slash keeps `gitnexus` from matching `gitnexus-web`
    const folder = `${norm(p.dir)}/`;
    if (running.some((line) => line.includes(folder))) {
      skipped.push(p.name);
      continue;
    }
    const { code } = await deps.run(
      p.file,
      p.args,
      MCP_UPDATE_BUDGET_MS - elapsed,
    );
    const ok = code === 0 && (p.verify ? await p.verify() : true);
    if (ok) updated.push(`${p.name} ${p.from}→${p.to}`);
    else failed.push(p.name);
  }
  return { checked, note: noteOf(updated, skipped, failed, notReached) };
}

/** The real runner: npm is a .cmd on Windows and needs a shell to start. */
export const runProgram: Run = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        windowsHide: true,
        timeout: Math.max(1, timeoutMs),
        shell: process.platform === "win32" && file === "npm",
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, stdout) => {
        const code =
          err === null
            ? 0
            : typeof err.code === "number" && !err.killed
              ? err.code
              : null;
        resolve({ code, stdout: String(stdout ?? "") });
      },
    );
  });

/** Every running process's command line, for the in-use check. */
export async function runningCommandLines(): Promise<string[]> {
  const { stdout } =
    process.platform === "win32"
      ? await runProgram(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            "Get-CimInstance Win32_Process | ForEach-Object CommandLine",
          ],
          30_000,
        )
      : await runProgram("ps", ["-A", "-o", "command="], 30_000);
  return stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
}
