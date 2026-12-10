import { describe, expect, it } from "vitest";
import path from "node:path";
import type { McpTarget } from "../../src/main/mcp-targets";
import {
  MCP_UPDATE_BUDGET_MS,
  updateMcpServers,
  type Run,
  type UpdateDeps,
} from "../../src/main/mcp-update";

type Answer = { code: number | null; stdout: string };

const npm = (pkg: string): McpTarget => ({
  kind: "npm",
  pkg,
  dir: path.join("C:\\npm", "node_modules", ...pkg.split("/")),
});

const outdated = (entries: Record<string, [string, string]>): Answer => ({
  code: Object.keys(entries).length ? 1 : 0,
  stdout: JSON.stringify(
    Object.fromEntries(
      Object.entries(entries).map(([k, [current, latest]]) => [
        k,
        { current, wanted: latest, latest },
      ]),
    ),
  ),
});

function setup(
  answers: Record<string, Answer | (() => Answer)>,
  extra: Partial<UpdateDeps> = {},
) {
  const calls: string[] = [];
  const run: Run = async (file, args) => {
    const key = [file, ...args].join(" ");
    calls.push(key);
    const answer = answers[key];
    if (answer === undefined) return { code: 0, stdout: "" };
    return typeof answer === "function" ? answer() : answer;
  };
  const deps: UpdateDeps = {
    run,
    commandLines: async () => [],
    now: () => 0,
    readText: async () => null,
    listDir: async () => [],
    ...extra,
  };
  return { calls, deps };
}

const installs = (calls: string[]) =>
  calls.filter((c) => / install | upgrade /.test(` ${c} `));

describe("updateMcpServers", () => {
  it("updates an outdated npm package", async () => {
    const { calls, deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
        outdated({
          "@upstash/context7-mcp": ["4.6.0", "4.9.8"],
          typescript: ["5.0.0", "5.9.0"],
        }),
      "npm install -g @upstash/context7-mcp@latest": { code: 0, stdout: "" },
    });
    const result = await updateMcpServers([npm("@upstash/context7-mcp")], deps);
    expect(result).toEqual({
      checked: true,
      note: "MCP servers updated: context7-mcp 4.6.0→4.9.8",
    });
    expect(installs(calls)).toEqual([
      "npm install -g @upstash/context7-mcp@latest",
    ]);
  });

  it("treats npm outdated exit 1 with empty output as unchecked", async () => {
    const { deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000": {
        code: 1,
        stdout: "",
      },
    });
    expect(await updateMcpServers([npm("gitnexus")], deps)).toEqual({
      checked: false,
      note: null,
    });
  });

  it("offline returns unchecked", async () => {
    const { calls, deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000": {
        code: null,
        stdout: "",
      },
    });
    expect(await updateMcpServers([npm("gitnexus")], deps)).toEqual({
      checked: false,
      note: null,
    });
    expect(installs(calls)).toEqual([]);
  });

  it("nothing outdated shows nothing", async () => {
    const { calls, deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
        outdated({}),
    });
    expect(await updateMcpServers([npm("gitnexus")], deps)).toEqual({
      checked: true,
      note: null,
    });
    expect(installs(calls)).toEqual([]);
  });

  it("skips a package a process holds", async () => {
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({ gitnexus: ["1.2.0", "1.3.0"] }),
      },
      {
        commandLines: async () => [
          'node "C:\\NPM\\node_modules\\gitnexus\\dist\\cli\\index.js" mcp',
        ],
      },
    );
    expect((await updateMcpServers([npm("gitnexus")], deps)).note).toBe(
      "MCP servers: skipped gitnexus: in use",
    );
    expect(installs(calls)).toEqual([]);
  });

  it("skips a package whose command line doubles a backslash", async () => {
    // how an npm .cmd shim starts node: "%dp0%\node_modules\..." after a
    // prefix that already ends in a backslash
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({ gitnexus: ["1.2.0", "1.3.0"] }),
      },
      {
        commandLines: async () => [
          '"node"   "C:\\npm\\\\node_modules\\gitnexus\\dist\\cli\\index.js" mcp',
        ],
      },
    );
    await updateMcpServers([npm("gitnexus")], deps);
    expect(installs(calls)).toEqual([]);
  });

  it("names a package called just mcp by its scope", async () => {
    const { deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
        outdated({
          "@playwright/mcp": ["0.0.85", "0.0.86"],
        }),
      "npm install -g @playwright/mcp@latest": { code: 0, stdout: "" },
    });
    expect((await updateMcpServers([npm("@playwright/mcp")], deps)).note).toBe(
      "MCP servers updated: playwright 0.0.85→0.0.86",
    );
  });

  it("does not treat a longer package name as the same folder", async () => {
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({ gitnexus: ["1.2.0", "1.3.0"] }),
        "npm install -g gitnexus@latest": { code: 0, stdout: "" },
      },
      {
        commandLines: async () => [
          'node "C:\\npm\\node_modules\\gitnexus-web\\index.js"',
        ],
      },
    );
    await updateMcpServers([npm("gitnexus")], deps);
    expect(installs(calls)).toEqual(["npm install -g gitnexus@latest"]);
  });

  it("reports a failed install", async () => {
    const { deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
        outdated({ gitnexus: ["1.2.0", "1.3.0"] }),
      "npm install -g gitnexus@latest": { code: 1, stdout: "" },
    });
    expect((await updateMcpServers([npm("gitnexus")], deps)).note).toBe(
      "MCP servers: failed gitnexus",
    );
  });

  it("never installs a package name npm would not accept", async () => {
    const { calls, deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
        outdated({ "x & calc": ["1.0.0", "2.0.0"] }),
    });
    const result = await updateMcpServers([npm("x & calc")], deps);
    expect(installs(calls)).toEqual([]);
    expect(result.note).toBeNull();
  });

  it("updates a git uv tool", async () => {
    const dir = "D:\\uv\\serena-agent";
    const site = path.join(dir, "Lib", "site-packages");
    const urlFile = path.join(
      site,
      "serena_agent-2.1.dist-info",
      "direct_url.json",
    );
    let commit = "09b14b9bdb688bb911d7084b729283fe38de913c";
    const { calls, deps } = setup(
      {
        "git ls-remote https://github.com/oraios/serena HEAD": {
          code: 0,
          stdout: "aaaaaaa111111111111111111111111111111111\tHEAD\n",
        },
        "uv tool upgrade serena-agent": () => {
          commit = "aaaaaaa111111111111111111111111111111111";
          return { code: 0, stdout: "" };
        },
      },
      {
        listDir: async (d) =>
          d === site ? ["serena", "serena_agent-2.1.dist-info"] : [],
        readText: async (f) =>
          f === urlFile
            ? JSON.stringify({ vcs_info: { vcs: "git", commit_id: commit } })
            : null,
      },
    );
    const result = await updateMcpServers(
      [
        {
          kind: "uv",
          tool: "serena-agent",
          dir,
          git: "https://github.com/oraios/serena",
        },
      ],
      deps,
    );
    expect(result).toEqual({
      checked: true,
      note: "MCP servers updated: serena-agent 09b14b9→aaaaaaa",
    });
    expect(installs(calls)).toEqual(["uv tool upgrade serena-agent"]);
  });

  it("updates an outdated uv tool from an index", async () => {
    const { deps } = setup({
      "uv tool list --outdated": {
        code: 0,
        stdout: "ruff v0.5.0 [latest: 0.6.1]\n- ruff.exe\n",
      },
      "uv tool upgrade ruff": { code: 0, stdout: "" },
    });
    const result = await updateMcpServers(
      [{ kind: "uv", tool: "ruff", dir: "D:\\uv\\ruff" }],
      deps,
    );
    expect(result.note).toBe("MCP servers updated: ruff 0.5.0→0.6.1");
  });

  it("stops at the budget", async () => {
    let clock = 0;
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({
            gitnexus: ["1.0.0", "1.1.0"],
            "@playwright/mcp": ["0.0.85", "0.0.86"],
          }),
        "npm install -g gitnexus@latest": { code: 0, stdout: "" },
      },
      {
        now: () => {
          const t = clock;
          clock += 50_000;
          return t;
        },
      },
    );
    const result = await updateMcpServers(
      [npm("gitnexus"), npm("@playwright/mcp")],
      deps,
    );
    expect(MCP_UPDATE_BUDGET_MS).toBe(90_000);
    expect(result).toEqual({
      checked: true,
      note: "MCP servers updated: gitnexus 1.0.0→1.1.0 · not reached: playwright",
    });
    expect(installs(calls)).toEqual(["npm install -g gitnexus@latest"]);
  });

  it("orders sections", async () => {
    const { deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({
            a: ["1", "2"],
            b: ["1", "2"],
            c: ["1", "2"],
          }),
        "npm install -g a@latest": { code: 0, stdout: "" },
        "npm install -g c@latest": { code: 1, stdout: "" },
      },
      { commandLines: async () => ["node C:\\npm\\node_modules\\b\\x.js"] },
    );
    expect(
      (await updateMcpServers([npm("a"), npm("b"), npm("c")], deps)).note,
    ).toBe("MCP servers updated: a 1→2 · skipped b: in use · failed c");
  });

  it("treats npm's offline error report as unchecked", async () => {
    // what npm 11 prints when the registry cannot be reached
    const { calls, deps } = setup({
      "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000": {
        code: 1,
        stdout: '{"error":{"code":"ECONNREFUSED","summary":"request failed"}}',
      },
    });
    expect(await updateMcpServers([npm("gitnexus")], deps)).toEqual({
      checked: false,
      note: null,
    });
    expect(installs(calls)).toEqual([]);
  });

  it("gives each version check at most 30 s", async () => {
    const timeouts: number[] = [];
    const { deps } = setup({});
    deps.run = async (_file, _args, timeoutMs) => {
      timeouts.push(timeoutMs);
      return { code: 0, stdout: "{}" };
    };
    await updateMcpServers([npm("gitnexus")], deps);
    expect(timeouts).toEqual([30_000]);
  });

  it("starts no install with under 20 s of the budget left", async () => {
    const times = [0, 75_000];
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({ gitnexus: ["1.0.0", "1.1.0"] }),
      },
      { now: () => times.shift() ?? 90_000 },
    );
    expect((await updateMcpServers([npm("gitnexus")], deps)).note).toBe(
      "MCP servers: not reached: gitnexus",
    );
    expect(installs(calls)).toEqual([]);
  });

  it("installs nothing when the running processes cannot be listed", async () => {
    const { calls, deps } = setup(
      {
        "npm outdated -g --json --fetch-retries=0 --fetch-timeout=15000":
          outdated({ gitnexus: ["1.0.0", "1.1.0"] }),
      },
      { commandLines: async () => null },
    );
    expect(await updateMcpServers([npm("gitnexus")], deps)).toEqual({
      checked: false,
      note: "MCP servers: not updated: could not list running programs",
    });
    expect(installs(calls)).toEqual([]);
  });
});
