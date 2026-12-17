import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";

const FORWARD = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "hook",
  "forward.mjs",
);

function runForward(
  port: number,
  stdinBody: string,
  extraEnv: Record<string, string> = {},
): Promise<number> {
  return runForwardWithOutput(port, stdinBody, extraEnv).then((r) => r.code);
}

function runForwardWithOutput(
  port: number,
  stdinBody: string,
  extraEnv: Record<string, string> = {},
): Promise<{ code: number; stdout: string }> {
  return new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      JARVIS_PORT: String(port),
      ...extraEnv,
    };
    if (!("JARVIS_SESSION" in extraEnv)) delete env.JARVIS_SESSION;
    if (!("JARVIS_AGENT" in extraEnv)) delete env.JARVIS_AGENT;
    const child = spawn(process.execPath, [FORWARD], { env });
    let stdout = "";
    child.stdout.on("data", (c) => (stdout += c));
    child.stdin.end(stdinBody);
    child.on("close", (code) => resolve({ code: code ?? -1, stdout }));
  });
}

async function captureBody(
  stdinBody: string,
  extraEnv: Record<string, string>,
): Promise<string> {
  const bodies: string[] = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      bodies.push(b);
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const { port } = server.address() as AddressInfo;
  await runForward(port, stdinBody, extraEnv);
  server.close();
  return bodies[0];
}

describe("forward.mjs", () => {
  it("adds jarvis_session from JARVIS_SESSION and keeps every field", async () => {
    const body = await captureBody('{"tool_name":"Read","cwd":"d:/repo"}', {
      JARVIS_SESSION: "d:/repo#2",
    });
    expect(JSON.parse(body)).toEqual({
      tool_name: "Read",
      cwd: "d:/repo",
      jarvis_session: "d:/repo#2",
      jarvis_sent_at: expect.any(Number),
    });
  });

  it("stamps a session event with a numeric jarvis_sent_at", async () => {
    const body = await captureBody('{"tool_name":"Read"}', {
      JARVIS_SESSION: "d:/repo#2",
    });
    expect(typeof JSON.parse(body).jarvis_sent_at).toBe("number");
  });

  it("forwards a non-JSON body unchanged", async () => {
    const body = await captureBody("not json", { JARVIS_SESSION: "d:/repo#2" });
    expect(body).toBe("not json");
  });

  it("adds no jarvis_session key without the env var", async () => {
    const body = await captureBody('{"tool_name":"Read"}', {});
    expect(JSON.parse(body)).not.toHaveProperty("jarvis_session");
  });

  it("POSTs stdin JSON unchanged to the listener and exits 0", async () => {
    const bodies: string[] = [];
    const server = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        bodies.push(b);
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const { port } = server.address() as AddressInfo;

    const code = await runForward(port, '{"tool_name":"Read"}');

    expect(code).toBe(0);
    expect(bodies).toEqual(['{"tool_name":"Read"}']);
    server.close();
  });

  it("still exits 0 when no listener is running", async () => {
    // port 1 → connection refused immediately
    const code = await runForward(1, '{"tool_name":"Read"}');
    expect(code).toBe(0);
  });

  async function withReply(
    reply: string,
    run: (port: number) => Promise<void>,
  ) {
    const server = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => res.end(reply));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    try {
      await run((server.address() as AddressInfo).port);
    } finally {
      server.close();
    }
  }

  const askStdin = JSON.stringify({
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
  });
  const reply =
    '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}';

  it("prints the reply body for an AskUserQuestion PreToolUse in a session", async () => {
    await withReply(reply, async (port) => {
      const r = await runForwardWithOutput(port, askStdin, {
        JARVIS_SESSION: "d:/repo#2",
      });
      expect(r.code).toBe(0);
      expect(r.stdout).toBe(reply);
    });
  });

  it("prints nothing for a reply that is not a PreToolUse hook output", async () => {
    for (const bad of ['{"foo":1}', "not json"]) {
      await withReply(bad, async (port) => {
        const r = await runForwardWithOutput(port, askStdin, {
          JARVIS_SESSION: "d:/repo#2",
        });
        expect(r.code).toBe(0);
        expect(r.stdout).toBe("");
      });
    }
    const good =
      '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"}}';
    await withReply(good, async (port) => {
      const r = await runForwardWithOutput(port, askStdin, {
        JARVIS_SESSION: "d:/repo#2",
      });
      expect(r.stdout).toBe(good);
    });
  });

  it("prints nothing for another tool", async () => {
    await withReply(reply, async (port) => {
      const r = await runForwardWithOutput(
        port,
        '{"hook_event_name":"PreToolUse","tool_name":"Read"}',
        { JARVIS_SESSION: "d:/repo#2" },
      );
      expect(r.stdout).toBe("");
    });
  });

  it("prints nothing without JARVIS_SESSION", async () => {
    await withReply(reply, async (port) => {
      const r = await runForwardWithOutput(port, askStdin);
      expect(r.stdout).toBe("");
    });
  });

  it("prints nothing for a non-200 reply with a body", async () => {
    const server = http.createServer((req, res) => {
      req.resume();
      req.on("end", () => res.writeHead(500).end(reply));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    try {
      const r = await runForwardWithOutput(
        (server.address() as AddressInfo).port,
        askStdin,
        { JARVIS_SESSION: "d:/repo#2" },
      );
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    } finally {
      server.close();
    }
  });

  it("prints nothing for an empty reply", async () => {
    await withReply("", async (port) => {
      const r = await runForwardWithOutput(port, '{"tool_name":"Read"}');
      expect(r.code).toBe(0);
      expect(r.stdout).toBe("");
    });
  });

  it("adds jarvis_agent from JARVIS_AGENT in a session", async () => {
    const body = await captureBody('{"tool_name":"Read"}', {
      JARVIS_SESSION: "s",
      JARVIS_AGENT: "codex",
    });
    expect(JSON.parse(body).jarvis_agent).toBe("codex");
  });

  it("adds no jarvis_agent key without JARVIS_AGENT", async () => {
    const body = await captureBody('{"tool_name":"Read"}', {
      JARVIS_SESSION: "s",
    });
    expect(JSON.parse(body)).not.toHaveProperty("jarvis_agent");
  });

  it("prints nothing for a Bash PreToolUse from codex", async () => {
    await withReply(reply, async (port) => {
      const r = await runForwardWithOutput(
        port,
        '{"hook_event_name":"PreToolUse","tool_name":"Bash"}',
        { JARVIS_SESSION: "s", JARVIS_AGENT: "codex" },
      );
      expect(r.stdout).toBe("");
    });
  });

  const agyStdin = JSON.stringify({
    hookEventName: "PreToolUse",
    toolCall: { name: "run_command", args: { CommandLine: "rg x" } },
  });
  const agyEnv = { JARVIS_SESSION: "s", JARVIS_AGENT: "antigravity" };

  it("prints an antigravity PreToolUse reply", async () => {
    const allow = '{"decision":"allow"}';
    await withReply(allow, async (port) => {
      const r = await runForwardWithOutput(port, agyStdin, agyEnv);
      expect(r.code).toBe(0);
      expect(r.stdout).toBe(allow);
    });
  });

  it("prints nothing for an antigravity event that is not PreToolUse", async () => {
    await withReply('{"decision":"allow"}', async (port) => {
      const r = await runForwardWithOutput(
        port,
        JSON.stringify({ hookEventName: "PostToolUse" }),
        agyEnv,
      );
      expect(r.stdout).toBe("");
    });
  });

  it("prints nothing for an antigravity reply without a known decision", async () => {
    for (const bad of ["{}", '{"decision":"ask"}', "[]", "null"]) {
      await withReply(bad, async (port) => {
        const r = await runForwardWithOutput(port, agyStdin, agyEnv);
        expect(r.stdout).toBe("");
      });
    }
  });

  it("sends agy's raw body with jarvis_agent attached", async () => {
    const body = JSON.parse(await captureBody(agyStdin, agyEnv));
    expect(body.hookEventName).toBe("PreToolUse");
    expect(body.toolCall.args.CommandLine).toBe("rg x");
    expect(body.jarvis_session).toBe("s");
    expect(body.jarvis_agent).toBe("antigravity");
  });

  it("does not print an agy-shaped reply for Claude", async () => {
    await withReply('{"decision":"allow"}', async (port) => {
      const r = await runForwardWithOutput(
        port,
        '{"hook_event_name":"PreToolUse","tool_name":"Bash"}',
        { JARVIS_SESSION: "s" },
      );
      expect(r.stdout).toBe("");
    });
  });

  it("prints nothing when the app is not running", async () => {
    const r = await runForwardWithOutput(1, '{"tool_name":"Read"}');
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });
});
