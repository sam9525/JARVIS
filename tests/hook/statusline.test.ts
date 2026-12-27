import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  it,
  expect,
} from "vitest";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "hook",
  "statusline.mjs",
);

let emptyDir = "";
beforeAll(() => {
  emptyDir = mkdtempSync(path.join(tmpdir(), "jarvis-sl-empty-"));
});
afterAll(() => {
  rmSync(emptyDir, { recursive: true, force: true });
});

function run(
  port: number,
  stdin: string,
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    // isolate from the host's ~/.claude/settings.json and repo cwd so tests
    // without JARVIS_STATUSLINE never run the user's real status line command
    const full: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: emptyDir,
      USERPROFILE: emptyDir,
      JARVIS_PORT: String(port),
    };
    delete full.JARVIS_STATUSLINE;
    delete full.JARVIS_SESSION;
    Object.assign(full, env);
    const child = spawn(process.execPath, [SCRIPT], {
      cwd: emptyDir,
      env: full,
    });
    let stdout = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stdin.end(stdin);
    child.on("exit", (code) => resolve({ code: code ?? -1, stdout }));
  });
}

async function withServer(
  fn: (
    port: number,
    posts: Array<{ url: string; body: string }>,
  ) => Promise<void>,
): Promise<void> {
  const posts: Array<{ url: string; body: string }> = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      posts.push({ url: req.url ?? "", body });
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  try {
    await fn((server.address() as AddressInfo).port, posts);
  } finally {
    server.close();
  }
}

describe("statusline.mjs", () => {
  it("posts the JSON with the session key", async () => {
    await withServer(async (port, posts) => {
      const out = await run(port, '{"model":{"display_name":"Opus"}}', {
        JARVIS_SESSION: "s7",
      });
      expect(out.code).toBe(0);
      expect(posts).toHaveLength(1);
      expect(posts[0].url).toBe("/statusline");
      expect(JSON.parse(posts[0].body)).toEqual({
        model: { display_name: "Opus" },
        jarvis_session: "s7",
      });
    });
  });

  it("prints the user command output", async () => {
    await withServer(async (port) => {
      const out = await run(port, "{}", {
        JARVIS_STATUSLINE: `node -e "process.stdout.write('hi')"`,
      });
      expect(out.code).toBe(0);
      expect(out.stdout).toBe("hi");
    });
  });

  it("prints nothing and exits 0 when the user command fails", async () => {
    await withServer(async (port) => {
      const out = await run(port, "{}", {
        JARVIS_STATUSLINE: `node -e "process.exit(3)"`,
      });
      expect(out.code).toBe(0);
      expect(out.stdout).toBe("");
    });
  });

  describe("outside a JARVIS terminal", () => {
    let home: string;
    let project: string;
    const settle = (dir: string, command: string) => {
      mkdirSync(path.join(dir, ".claude"), { recursive: true });
      writeFileSync(
        path.join(dir, ".claude", "settings.json"),
        JSON.stringify({ statusLine: { type: "command", command } }),
      );
    };
    const say = (word: string) => `node -e "process.stdout.write('${word}')"`;
    const runIn = (port: number) =>
      run(port, JSON.stringify({ workspace: { current_dir: project } }), {
        HOME: home,
        USERPROFILE: home,
      });

    beforeEach(() => {
      home = mkdtempSync(path.join(tmpdir(), "jarvis-sl-home-"));
      project = mkdtempSync(path.join(tmpdir(), "jarvis-sl-proj-"));
    });
    afterEach(() => {
      rmSync(home, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    });

    it("runs the project's own status line", async () => {
      settle(project, say("project"));
      settle(home, say("home"));
      await withServer(async (port) => {
        expect((await runIn(port)).stdout).toBe("project");
      });
    });

    it("falls back to the user's status line", async () => {
      settle(home, say("home"));
      await withServer(async (port) => {
        expect((await runIn(port)).stdout).toBe("home");
      });
    });

    it("never runs itself", async () => {
      settle(project, `node "${SCRIPT}"`);
      settle(home, say("home"));
      await withServer(async (port) => {
        const out = await runIn(port);
        expect(out.code).toBe(0);
        expect(out.stdout).toBe("home");
      });
    });
  });

  it("exits 0 when the app is not running", async () => {
    const out = await run(1, "{}", { JARVIS_SESSION: "s1" });
    expect(out.code).toBe(0);
  });
});
