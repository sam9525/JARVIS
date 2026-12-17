import { execFile, spawn } from "node:child_process";
import path from "node:path";
import type { ListDir, McpTarget, ReadText } from "./mcp-targets";

export const MCP_UPDATE_BUDGET_MS = 90_000;
/** A version check gets this much of the budget; a slow registry must leave
 * time for the installs. */
const CHECK_TIMEOUT_MS = 30_000;
/** An install started with less than this left would be cut off half-done. */
const MIN_INSTALL_MS = 20_000;

/** Runs a program; never rejects. A spawn error or a timeout gives code null. */
export type Run = (
  file: string,
  args: string[],
  timeoutMs: number,
) => Promise<{ code: number | null; stdout: string }>;

export interface UpdateDeps {
  run: Run;
  /** Every running process's command line, or null when they cannot be
   * listed (then nothing is installed: an unknown holder is not a free one). */
  commandLines: () => Promise<string[] | null>;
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
    // npm retries a dead registry for over a minute by default
    ["outdated", "-g", "--json", "--fetch-retries=0", "--fetch-timeout=15000"],
    CHECK_TIMEOUT_MS,
  );
  // npm exits 1 whenever anything is outdated, so 1 is a normal answer
  if ((code !== 0 && code !== 1) || stdout.trim() === "") return null;
  let report: Record<string, { current?: string; latest?: string }>;
  try {
    report = JSON.parse(stdout);
  } catch {
    return null;
  }
  // offline, npm still exits 1 with JSON: an {"error": ...} report
  if (typeof report !== "object" || report === null || "error" in report)
    return null;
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
    CHECK_TIMEOUT_MS,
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
    CHECK_TIMEOUT_MS,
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

  const lines = await deps.commandLines();
  if (lines === null)
    return {
      checked: false,
      note: "MCP servers: not updated: could not list running programs",
    };
  const running = lines.map(norm);
  const updated: string[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const notReached: string[] = [];
  for (const p of pending) {
    const remaining = MCP_UPDATE_BUDGET_MS - (deps.now() - start);
    if (remaining < MIN_INSTALL_MS) {
      notReached.push(p.name);
      continue;
    }
    // the trailing slash keeps `gitnexus` from matching `gitnexus-web`
    const folder = `${norm(p.dir)}/`;
    if (running.some((line) => line.includes(folder))) {
      skipped.push(p.name);
      continue;
    }
    const { code } = await deps.run(p.file, p.args, remaining);
    const ok = code === 0 && (p.verify ? await p.verify() : true);
    if (ok) updated.push(`${p.name} ${p.from}→${p.to}`);
    else failed.push(p.name);
  }
  return { checked, note: noteOf(updated, skipped, failed, notReached) };
}

// Windows starts a .cmd (npm itself is npm.cmd) only through a shell, and a
// timeout that kills only that shell leaves npm writing files underneath the
// sessions that start next, so the whole tree goes.
const needsShell = (file: string): boolean =>
  process.platform === "win32" && (file === "npm" || /\.cmd$/i.test(file));

/** Ends the process and every child, then calls `then`: on Windows only once
 * taskkill has finished, so the caller never goes on while npm still runs. */
const killTree = (
  pid: number | undefined,
  kill: () => void,
  then: () => void,
): void => {
  if (process.platform === "win32" && pid !== undefined)
    execFile(
      "taskkill",
      ["/pid", String(pid), "/T", "/F"],
      { windowsHide: true },
      () => then(),
    );
  else {
    kill();
    then();
  }
};

/** The real runner. Logs every command with its exit code, and stderr when it
 * fails. Only validated names reach the shell (see NPM_NAME and UV_NAME). */
export const runProgram: Run = (file, args, timeoutMs) =>
  new Promise((resolve) => {
    // one command string: Node warns (DEP0190) about args beside shell:true
    // a quoted bare name found on PATH makes cmd hand the batch file the
    // current folder as %~dp0, and npm.cmd finds npm through %~dp0: quote
    // only what has a space in it
    const command = /\s/.test(file) ? `"${file}"` : file;
    const child = needsShell(file)
      ? spawn([command, ...args].join(" "), {
          shell: true,
          windowsHide: true,
        })
      : spawn(file, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let finished = false;
    child.stdout?.on("data", (d) => (stdout += String(d)));
    child.stderr?.on("data", (d) => (stderr += String(d)));
    const timer = setTimeout(
      () => {
        timedOut = true;
        killTree(
          child.pid,
          () => child.kill(),
          () => done(null),
        );
      },
      Math.max(1, timeoutMs),
    );
    const done = (code: number | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const outcome = timedOut
        ? "timed out"
        : code === null
          ? "did not start"
          : `exit ${code}`;
      console.log(
        `[jarvis] mcp-update: ${file} ${args.join(" ")} → ${outcome}`,
      );
      if (code !== 0 && stderr.trim())
        console.error(`[jarvis] mcp-update: ${stderr.trim()}`);
      resolve({ code: timedOut ? null : code, stdout });
    };
    // after a timeout the shell closes before its children are gone, so the
    // kill's own completion ends the run instead
    child.on("error", () => {
      if (!timedOut) done(null);
    });
    child.on("close", (code) => {
      if (!timedOut) done(code);
    });
  });

/** Every running process's command line for the in-use check, or null when
 * they cannot be listed. */
export async function runningCommandLines(): Promise<string[] | null> {
  const { code, stdout } =
    process.platform === "win32"
      ? await runProgram(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            // UTF-8 out, so a non-ASCII profile path still matches
            "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | ForEach-Object CommandLine",
          ],
          30_000,
        )
      : await runProgram("ps", ["-A", "-o", "command="], 30_000);
  const lines = stdout.split(/\r?\n/).filter((line) => line.trim() !== "");
  return code === 0 && lines.length > 0 ? lines : null;
}
