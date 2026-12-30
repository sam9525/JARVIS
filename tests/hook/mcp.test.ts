/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { AGENT_GUIDE } from "../../src/main/main-agent";

const MCP = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "hook",
  "mcp.mjs",
);

const children: ChildProcess[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
});

function startMcp(port: number, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [MCP], {
    env: { ...process.env, JARVIS_PORT: String(port), ...env },
  });
  children.push(child);
  const lines: any[] = [];
  const waiters: Array<() => void> = [];
  let buf = "";
  child.stdout?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    buf += chunk;
    let nl;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      lines.push(JSON.parse(line));
      for (const w of waiters.splice(0)) w();
    }
  });
  const waitLine = (index: number): Promise<any> =>
    new Promise((resolve) => {
      const check = () => {
        if (lines.length > index) resolve(lines[index]);
        else waiters.push(check);
      };
      check();
    });
  // write one raw line, resolve with the next response line after it —
  // the index is captured BEFORE the write so a fast reply can't be missed
  const raw = (s: string): Promise<any> => {
    const i = lines.length;
    child.stdin?.write(s);
    return waitLine(i);
  };
  const request = (msg: unknown): Promise<any> =>
    raw(JSON.stringify(msg) + "\n");
  return { request, raw };
}

// a listener stand-in whose reply can depend on the request, for routes
// where different tools/urls need different (or slow) responses
async function startStubServer(
  reply: (url: string, body: string) => unknown | Promise<unknown>,
) {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const out = await reply(req.url ?? "", body);
      res.setHeader("content-type", "application/json");
      res.writeHead(200).end(JSON.stringify(out));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return { server, port: (server.address() as AddressInfo).port };
}

// a listener stand-in that records what mcp.mjs sends it
async function fakeListener(reply: unknown) {
  const hits: Array<{
    url: string;
    headers: http.IncomingHttpHeaders;
    body: string;
  }> = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      hits.push({ url: req.url ?? "", headers: req.headers, body: b });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const { port } = server.address() as AddressInfo;
  return { port, hits, close: () => server.close() };
}

describe("mcp.mjs", () => {
  it("answers initialize with tool capabilities and its identity", async () => {
    const { request } = startMcp(1);
    const res = await request({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {} },
    });
    expect(res.id).toBe(1);
    expect(res.result.protocolVersion).toBe("2025-06-18");
    expect(res.result.capabilities).toEqual({ tools: {} });
    expect(res.result.serverInfo.name).toBe("jarvis");
  });

  it("lists jarvis_list and jarvis_send first, with jarvis_send's schema", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = res.result.tools.map((t: any) => t.name);
    expect(names.slice(0, 2)).toEqual(["jarvis_list", "jarvis_send"]);
    const send = res.result.tools[1];
    expect(send.inputSchema.required).toEqual(["workspace", "prompt"]);
  });

  it("no tool description mentions a session cap", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const texts: string[] = [];
    const collect = (node: any): void => {
      if (Array.isArray(node)) return node.forEach(collect);
      if (!node || typeof node !== "object") return;
      if (typeof node.description === "string") texts.push(node.description);
      Object.values(node).forEach(collect);
    };
    collect(res.result.tools);
    const cap =
      /\b4 (live )?sessions\b|four sessions|at the cap|which (one )?to close/i;
    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((t) => cap.test(t))).toEqual([]);
  });

  it("jarvis_send and jarvis_launch descriptions name the tab limit error", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 4, method: "tools/list" });
    for (const name of ["jarvis_send", "jarvis_launch"]) {
      const tool = res.result.tools.find((t: any) => t.name === name);
      expect(tool.description).toContain("at the tab limit");
    }
  });

  it("tools/call jarvis_send POSTs to /orchestrate/send with the header", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "AeroGraph", prompt: "fix it" },
      },
    });
    expect(listener.hits).toHaveLength(1);
    expect(listener.hits[0].url).toBe("/orchestrate/send");
    expect(listener.hits[0].headers["x-jarvis"]).toBe("1");
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "AeroGraph",
      prompt: "fix it",
      fresh: false,
    });
    expect(res.result.isError).toBeUndefined();
    listener.close();
  });

  it("jarvis_send's schema offers fresh as an optional boolean", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 20, method: "tools/list" });
    const send = res.result.tools[1];
    expect(send.inputSchema.properties.fresh.type).toBe("boolean");
    expect(send.inputSchema.properties.fresh.description).not.toContain(
      "/clear",
    );
    expect(send.inputSchema.properties.fresh.description).toContain(
      "new session",
    );
    expect(send.inputSchema.properties.session.type).toBe("string");
    expect(send.inputSchema.required).toEqual(["workspace", "prompt"]);
  });

  it("jarvis_send's schema offers an optional label for a fresh send", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 26, method: "tools/list" });
    const send = res.result.tools[1];
    expect(send.inputSchema.properties.label.type).toBe("string");
    expect(send.inputSchema.properties.label.description).toContain("fresh");
    expect(send.inputSchema.required).toEqual(["workspace", "prompt"]);
    expect(send.description).toContain(
      'Pass label with every fresh send: one word that names the task, such as\nlabel: "tabs". The new tab shows it at once.\n',
    );
  });

  it("tools/call jarvis_send forwards label", async () => {
    const listener = await fakeListener({ ok: true, session: "2" });
    const { request } = startMcp(listener.port);
    await request({
      jsonrpc: "2.0",
      id: 27,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true, label: "tabs" },
      },
    });
    expect(JSON.parse(listener.hits[0].body).label).toBe("tabs");
    listener.close();
  });

  it("tools/call jarvis_send forwards agent only when it is codex", async () => {
    const listener = await fakeListener({ ok: true, session: "1" });
    const { request } = startMcp(listener.port);
    for (const [id, agent] of [
      [9011, "codex"],
      [9012, "gpt"],
    ] as const) {
      await request({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "jarvis_send",
          arguments: { workspace: "A", prompt: "p", fresh: true, agent },
        },
      });
    }
    const bodies = listener.hits.map((h) => JSON.parse(h.body));
    expect(bodies[0].agent).toBe("codex");
    expect(bodies[1]).not.toHaveProperty("agent");
    listener.close();
  });

  it("jarvis_launch takes an optional label and jarvis_trust a session", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 24, method: "tools/list" });
    const tool = (name: string) =>
      res.result.tools.find((t: any) => t.name === name);
    expect(tool("jarvis_launch").inputSchema.properties.label.type).toBe(
      "string",
    );
    expect(tool("jarvis_launch").inputSchema.properties.prompt.type).toBe(
      "string",
    );
    expect(tool("jarvis_launch").inputSchema.required).toEqual(["workspace"]);
    expect(tool("jarvis_trust").inputSchema.properties.session.type).toBe(
      "string",
    );
    expect(tool("jarvis_close").inputSchema.required).toEqual([
      "workspace",
      "session",
    ]);
  });

  it("tools/call jarvis_send forwards session and names it in the answer", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "2",
      worktree: "D:\\a\\.worktrees\\2",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 25,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true, session: "2" },
      },
    });
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "A",
      prompt: "p",
      fresh: true,
      session: "2",
    });
    const text = res.result.content[0].text;
    expect(text).toContain('session "2"');
    expect(text).toContain("D:\\a\\.worktrees\\2");
    listener.close();
  });

  it("a fresh send that hits a trust prompt tells the agent to ask the user", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "1",
      trustPrompt: "D:\\a\\.worktrees\\1",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 26,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true },
      },
    });
    const text = res.result.content[0].text;
    expect(res.result.isError).toBeUndefined();
    expect(text).toContain("D:\\a\\.worktrees\\1");
    expect(text).toContain("Ask the user");
    expect(text).toContain("jarvis_trust");
    expect(text).toContain("not sent");
    listener.close();
  });

  it("jarvis_close names a damaged link target", async () => {
    const listener = await fakeListener({
      ok: true,
      damaged: "D:/app/node_modules lost 2 entries (.bin, vitest)",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 270,
      method: "tools/call",
      params: {
        name: "jarvis_close",
        arguments: { workspace: "A", session: "1" },
      },
    });
    expect(res.result.content[0].text).toContain(
      "a link target lost files: D:/app/node_modules lost 2 entries (.bin, vitest)",
    );
    listener.close();
  });

  it("tools/call jarvis_close POSTs to /orchestrate/close with the header", async () => {
    const listener = await fakeListener({
      ok: true,
      kept: "D:\\a\\.worktrees\\1 (uncommitted changes)",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 27,
      method: "tools/call",
      params: {
        name: "jarvis_close",
        arguments: { workspace: "A", session: "1" },
      },
    });
    expect(listener.hits[0].url).toBe("/orchestrate/close");
    expect(listener.hits[0].headers["x-jarvis"]).toBe("1");
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "A",
      session: "1",
    });
    expect(res.result.isError).toBeUndefined();
    expect(res.result.content[0].text).toContain("uncommitted changes");
    listener.close();
  });

  it("a refused close comes back as a tool error", async () => {
    const listener = await fakeListener({
      ok: false,
      error: "A's session 1 is busy (working)",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 28,
      method: "tools/call",
      params: {
        name: "jarvis_close",
        arguments: { workspace: "A", session: "1" },
      },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("busy");
    listener.close();
  });

  it("jarvis_send's description carries the routing and the fresh rule", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 21, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    for (const needle of [
      "fresh: true",
      "@project",
      "To-do tasks:",
      "Use the single-task prompt when only one task is chosen",
      "never share a prompt",
      "- [/]",
      "one sentence naming the workspace and the task",
      "never send a - [/] line",
    ]) {
      expect(description).toContain(needle);
    }
    expect(description).not.toContain("Never start a spec before");
  });

  it("the description sends task lines, not the pipeline", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 47, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    expect(description).toContain(
      "To-do task: <task line, verbatim from TODO.md>",
    );
    expect(description).toContain("To-do tasks:");
    for (const gone of [
      "peer_open",
      "Review findings",
      "Manual check",
      "subagent-driven-development",
      "Run this pipeline",
      "follow the pipeline",
    ]) {
      expect(description).not.toContain(gone);
    }
  });

  it("the description keeps the started-before line", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 48, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    expect(description).toContain(
      "This task was started before: look for its spec in docs/superpowers/specs of the main folder and of each folder under its .worktrees (git worktree list names the main folder), and read it first.",
    );
    expect(description).toContain(
      "You are in a git worktree of <main folder>.",
    );
    expect(description).toContain("Notes context:");
  });

  it("jarvis_send tells the agent to confirm a send in a few words, like the guide", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 42, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    expect(description).toContain("After a send, confirm it in a few words");
    expect(description).toContain("the finish turn reports the result");
    expect(AGENT_GUIDE).toContain(
      "Confirm a send in a few words: the finish turn reports the result.",
    );
  });

  it("jarvis_send's worktree line only names the main folder", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 43, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    expect(description).not.toContain("git rev-parse HEAD");
    expect(description).not.toContain("ready to merge");
    expect(description).toContain(
      "You are in a git worktree of <main folder>.",
    );
  });

  it("jarvis_watch says which gates auto mode approved", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 44, method: "tools/list" });
    const watch: string = res.result.tools.find(
      (t: any) => t.name === "jarvis_watch",
    ).description;
    expect(watch).toContain(
      "autoApproved (spec, plan, release, review, checks)",
    );
    expect(watch).toContain("checks means");
  });

  it("jarvis_watch describes a still-running background finish", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 49, method: "tools/list" });
    const description: string = res.result.tools.find(
      (t: any) => t.name === "jarvis_watch",
    ).description;
    expect(description).toContain(
      "background (the turn still waits on background work",
    );
  });

  it("jarvis_send's description carries the session, Scratch, worktree and lookup rules", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 40, method: "tools/list" });
    const tool = (name: string) =>
      res.result.tools.find((t: any) => t.name === name);
    const send: string = tool("jarvis_send").description;
    for (const needle of [
      "Scratch",
      "fresh: true",
      "Note lookup for:",
      "Notes context:",
      "never by name",
      "trustPrompt",
      "nothing relevant",
      "Never guess",
    ]) {
      expect(send).toContain(needle);
    }
    expect(send).not.toContain("refused as busy");
    for (const needle of [
      'session: "main"',
      'jarvis_launch with label: "main" and the planning prompt as prompt',
      "just what is new as prompt",
      "do not send it again",
      "/clear",
      "overrides",
    ]) {
      expect(send).toContain(needle);
    }
    expect(send).not.toContain("Use fresh: true for any new spec or new task");
    const launch: string = tool("jarvis_launch").description;
    expect(launch).not.toContain("is refused for a code workspace");
    expect(launch).toContain("main-folder session");
    expect(launch).not.toContain("a session already exists");
    expect(launch).toContain("`main`");
    expect(launch).toContain("label");
    expect(launch).not.toContain("next free number");
    expect(launch).toContain("omit it to open the main tab");
    expect(launch).toContain("busy");
    const list: string = tool("jarvis_list").description;
    expect(list).toContain("session");
    expect(list).toContain("worktree");
    const watch: string = tool("jarvis_watch").description;
    expect(watch).toContain("do not summarise");
    expect(watch).toContain("session");
  });

  it("jarvis_send's description sends a new project to New project, not Scratch", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 45, method: "tools/list" });
    const send: string = res.result.tools
      .find((t: any) => t.name === "jarvis_send")
      .description.replace(/\s+/g, " ");
    expect(send).toContain(
      "A new tool, app or project is not Scratch either: see New project in your CLAUDE.md.",
    );
    expect(send).toContain(
      "The first task of a new project gets no lookup: see New project in your CLAUDE.md.",
    );
  });

  it("jarvis_send's description names Open tasks:, To-do group:, To-do tasks: and the planning marking rule", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 46, method: "tools/list" });
    const send: string = res.result.tools
      .find((t: any) => t.name === "jarvis_send")
      .description.replace(/\s+/g, " ");
    for (const needle of [
      "Open tasks:",
      "To-do group:",
      "To-do tasks:",
      "A planning prompt never marks a line",
      "<one heading only: Open tasks:, To-do tasks: or To-do group:>",
    ]) {
      expect(send).toContain(needle);
    }
    expect(send).not.toContain("Go on with spec 1 only");
  });

  it("the descriptions give every build its own tab, like the guide", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 50, method: "tools/list" });
    const text = (name: string): string =>
      res.result.tools
        .find((t: any) => t.name === name)
        .description.replace(/\s+/g, " ");
    const send = text("jarvis_send");
    expect(send).toContain("Every build gets its own tab");
    expect(send).toContain("with fresh: true");
    expect(send).toContain("each folder under its .worktrees");
    expect(send).toContain(
      "with its session label. When that session is main and the follow-up asks for a code change, it is a build: give it its own tab, with what main found in the prompt.",
    );
    expect(send).not.toContain("routed to the project's main tab first");
    expect(send).toContain(
      "Never resume main for a code change: it is a build and gets its own tab, except the first task of a new project.",
    );
    expect(send).toContain(
      "The one exception is the first task of a new project, with its follow-ups until it is merged: see New project in your CLAUDE.md.",
    );
    expect(send).toContain("The new-project exception below applies here too.");
    expect(text("jarvis_launch")).toContain("main is never refused");
    expect(text("jarvis_close")).toContain("side tab that only planned");
    expect(text("jarvis_todos")).toContain("jarvis_todo_details");
  });

  it("tools/call jarvis_send forwards fresh", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    await request({
      jsonrpc: "2.0",
      id: 22,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true },
      },
    });
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "A",
      prompt: "p",
      fresh: true,
    });
    listener.close();
  });

  it("jarvis_send forwards followUp: true and omits it otherwise", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    for (const [id, followUp] of [
      [31, true],
      [32, false],
      [33, undefined],
    ] as const) {
      await request({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "jarvis_send",
          arguments: { workspace: "A", prompt: "p", session: "main", followUp },
        },
      });
    }
    const bodies = listener.hits.map((h) => JSON.parse(h.body));
    expect(bodies[0].followUp).toBe(true);
    expect("followUp" in bodies[1]).toBe(false);
    expect("followUp" in bodies[2]).toBe(false);
    listener.close();
  });

  it("jarvis_send waits past the default timeout even for a plain send", async () => {
    const { server, port } = await startStubServer(async () => {
      await new Promise((r) => setTimeout(r, 3000));
      return { ok: true };
    });
    const { request } = startMcp(port);
    const res = await request({
      jsonrpc: "2.0",
      id: 34,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", session: "main" },
      },
    });
    expect(res.result.isError).toBeUndefined();
    expect(res.result.content[0].text).toBe("sent to A");
    server.close();
  }, 10000);

  it("jarvis_send says a prompt typed but not submitted needs a tab check", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "main",
      submitted: false,
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 35,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", session: "main" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(text).toContain("typed into A");
    expect(text).toContain("but not submitted");
    expect(text).toContain("check the tab before sending more");
    listener.close();
  });

  it("jarvis_launch says a prompt typed but not submitted needs a tab check", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "main",
      submitted: false,
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 36,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "A", prompt: "do it" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(text).toContain("typed into A");
    expect(text).toContain("but not submitted");
    expect(text).toContain("check the tab before sending more");
    listener.close();
  });

  it("the jarvis_send description teaches followUp and no longer says to send /clear first", async () => {
    const { request } = startMcp(1);
    const res = await request({
      jsonrpc: "2.0",
      id: 37,
      method: "tools/list",
    });
    const send = res.result.tools.find((t: any) => t.name === "jarvis_send");
    expect(send.description).toContain("followUp: true");
    expect(send.description).not.toContain("first jarvis_send /clear");
    expect(send.inputSchema.properties.followUp.type).toBe("boolean");
  });

  it("a fresh send waits past the 20 s settle deadline", async () => {
    const { server, port } = await startStubServer(async () => {
      await new Promise((r) => setTimeout(r, 3000));
      return { ok: true };
    });
    const { request } = startMcp(port);
    const res = await request({
      jsonrpc: "2.0",
      id: 23,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true },
      },
    });
    expect(res.result.isError).toBeUndefined();
    expect(res.result.content[0].text).toBe("sent to A");
    server.close();
  }, 10000);

  it("a rejected send comes back as a tool error, not a protocol error", async () => {
    const listener = await fakeListener({ ok: false, error: "no workspace" });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "X", prompt: "p" },
      },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("no workspace");
    listener.close();
  });

  it("listener down → tool error, never a hang", async () => {
    const { request } = startMcp(1); // port 1 → refused immediately
    const res = await request({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "jarvis_list", arguments: {} },
    });
    expect(res.result.isError).toBe(true);
  }, 5000);

  it("malformed and unknown input get standard JSON-RPC errors, server survives", async () => {
    const { request, raw } = startMcp(1);
    const parseErr = await raw("not json at all\n");
    expect(parseErr.error.code).toBe(-32700);
    const unknown = await request({ jsonrpc: "2.0", id: 6, method: "nope" });
    expect(unknown.error.code).toBe(-32601);
    const alive = await request({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/list",
    });
    expect(alive.result.tools).toHaveLength(10);
  });

  it("tools/call jarvis_launch POSTs the name to /orchestrate/launch", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "jarvis_launch", arguments: { workspace: "FinPulse" } },
    });
    expect(listener.hits[0].url).toBe("/orchestrate/launch");
    expect(listener.hits[0].headers["x-jarvis"]).toBe("1");
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "FinPulse",
    });
    expect(res.result.isError).toBeUndefined();
    listener.close();
  });

  it("tools/call jarvis_launch forwards a label and names the session", async () => {
    const listener = await fakeListener({ ok: true, session: "AeroGraph" });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 29,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "Obsidian-vault", label: "AeroGraph" },
      },
    });
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "Obsidian-vault",
      label: "AeroGraph",
    });
    expect(res.result.content[0].text).toContain('session "AeroGraph"');
    listener.close();
  });

  it("tools/call jarvis_launch forwards the prompt", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    await request({
      jsonrpc: "2.0",
      id: 9031,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", label: "main", prompt: "do x" },
      },
    });
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "FinPulse",
      label: "main",
      prompt: "do x",
    });
    listener.close();
  });

  it("tools/call jarvis_launch says a held prompt waits and must not be resent", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "main",
      held: true,
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9032,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", label: "main", prompt: "p" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(text.startsWith("The prompt is held:")).toBe(true);
    expect(text).toContain("resume question");
    expect(text).toContain("do not send it again");
    listener.close();
  });

  it("tools/call jarvis_launch does not claim a blank prompt was sent", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9034,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", label: "main", prompt: "  " },
      },
    });
    expect(res.result.content[0].text).not.toContain("prompt sent");
    listener.close();
  });

  it("tools/call jarvis_launch that times out says it may still be in progress", async () => {
    const { server, port } = await startStubServer(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return { ok: true };
    });
    const { request } = startMcp(port, { JARVIS_TIMEOUT_MS: "200" });
    const res = await request({
      jsonrpc: "2.0",
      id: 9035,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", prompt: "do x" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(res.result.isError).toBe(true);
    expect(text).not.toContain("not reachable");
    expect(text).toContain("may still be in progress");
    expect(text).toContain("jarvis_list");
    server.close();
  });

  it("tools/call jarvis_launch tells the agent to send an unsent prompt after jarvis_trust", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "main",
      trustPrompt: "D:\\a",
      sent: false,
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9033,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", label: "main", prompt: "p" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(text).toContain("prompt was not sent");
    expect(text).toContain("jarvis_trust");
    expect(text).toContain("jarvis_send");
    listener.close();
  });

  it("tools/call jarvis_launch warns when a slash prompt had not finished", async () => {
    const listener = await fakeListener({
      ok: true,
      session: "main",
      finished: false,
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9034,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", prompt: "/resume abc" },
      },
    });
    const text: string = res.result.content[0].text;
    expect(text).toContain("had not finished");
    expect(text).toContain('"/resume"');
    listener.close();
  });

  it("tools/call jarvis_launch forwards resume only when true", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    for (const [id, resume] of [
      [30, true],
      [31, "yes"],
    ] as const) {
      await request({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "jarvis_launch",
          arguments: { workspace: "FinPulse", label: "main", resume },
        },
      });
    }
    expect(listener.hits.map((h) => JSON.parse(h.body))).toEqual([
      { workspace: "FinPulse", label: "main", resume: true },
      { workspace: "FinPulse", label: "main" },
    ]);
    listener.close();
  });

  it("tools/call jarvis_launch forwards agent only when it is codex", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    for (const [id, agent] of [
      [9001, "codex"],
      [9002, "claude"],
      [9003, "Codex"],
      [9004, true],
    ] as const) {
      await request({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "jarvis_launch",
          arguments: { workspace: "FinPulse", agent },
        },
      });
    }
    expect(listener.hits.map((h) => JSON.parse(h.body))).toEqual([
      { workspace: "FinPulse", agent: "codex" },
      { workspace: "FinPulse" },
      { workspace: "FinPulse" },
      { workspace: "FinPulse" },
    ]);
    listener.close();
  });

  it("jarvis_launch and jarvis_send expose model with the four values, and jarvis_list names it", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9030,
      method: "tools/list",
    });
    const tools: {
      name: string;
      description: string;
      inputSchema: { properties: Record<string, { enum?: string[] }> };
    }[] = res.result.tools;
    for (const name of ["jarvis_launch", "jarvis_send"]) {
      const t = tools.find((x) => x.name === name);
      expect(t?.inputSchema.properties.model.enum).toEqual([
        "fable",
        "opus",
        "sonnet",
        "haiku",
      ]);
    }
    expect(tools.find((x) => x.name === "jarvis_list")?.description).toContain(
      "model",
    );
    listener.close();
  });

  it("tools/call jarvis_launch and jarvis_send post model when given", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    await request({
      jsonrpc: "2.0",
      id: 9031,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", model: "sonnet" },
      },
    });
    await request({
      jsonrpc: "2.0",
      id: 9032,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: { workspace: "A", prompt: "p", fresh: true, model: "haiku" },
      },
    });
    await request({
      jsonrpc: "2.0",
      id: 9033,
      method: "tools/call",
      params: { name: "jarvis_launch", arguments: { workspace: "FinPulse" } },
    });
    const bodies = listener.hits.map((h) => JSON.parse(h.body));
    expect(bodies[0]).toEqual({ workspace: "FinPulse", model: "sonnet" });
    expect(bodies[1].model).toBe("haiku");
    expect(bodies[2]).not.toHaveProperty("model");
    listener.close();
  });

  it("tools/call jarvis_launch and jarvis_send forward agent antigravity", async () => {
    const listener = await fakeListener({ ok: true, session: "main" });
    const { request } = startMcp(listener.port);
    await request({
      jsonrpc: "2.0",
      id: 9021,
      method: "tools/call",
      params: {
        name: "jarvis_launch",
        arguments: { workspace: "FinPulse", agent: "antigravity" },
      },
    });
    await request({
      jsonrpc: "2.0",
      id: 9022,
      method: "tools/call",
      params: {
        name: "jarvis_send",
        arguments: {
          workspace: "A",
          prompt: "p",
          fresh: true,
          agent: "antigravity",
        },
      },
    });
    const bodies = listener.hits.map((h) => JSON.parse(h.body));
    expect(bodies[0]).toEqual({ workspace: "FinPulse", agent: "antigravity" });
    expect(bodies[1].agent).toBe("antigravity");
    listener.close();
  });

  it("jarvis_list names every agent a row can show", async () => {
    const { request } = startMcp(1);
    const res = await request({
      jsonrpc: "2.0",
      id: 9023,
      method: "tools/list",
    });
    const list = res.result.tools.find(
      (t: { name: string }) => t.name === "jarvis_list",
    );
    expect(list.description).toContain(
      'agent ("claude", "codex" or "antigravity")',
    );
  });

  it("jarvis_launch and jarvis_send offer agent as codex or antigravity", async () => {
    const { request } = startMcp(1);
    const res = await request({
      jsonrpc: "2.0",
      id: 9005,
      method: "tools/list",
    });
    const tools: Array<{
      name: string;
      inputSchema: { properties: Record<string, { enum?: string[] }> };
    }> = res.result.tools;
    for (const name of ["jarvis_launch", "jarvis_send"]) {
      const agent = tools.find((t) => t.name === name)?.inputSchema.properties
        .agent;
      expect(agent?.enum).toEqual(["codex", "antigravity"]);
    }
  });

  it("a refused launch comes back as a tool error", async () => {
    const listener = await fakeListener({
      ok: false,
      error: "FinPulse already has a live session",
    });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "jarvis_launch", arguments: { workspace: "FinPulse" } },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("already has a live session");
    listener.close();
  });

  it("tells the agent to ask the user when a launch hits a trust prompt", async () => {
    const listener = await fakeListener({ ok: true, trustPrompt: "D:\\new" });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "jarvis_launch", arguments: { workspace: "New" } },
    });
    const text = res.result.content[0].text;
    expect(text).toContain("D:\\new");
    expect(text).toContain("Ask the user");
    expect(text).toContain("jarvis_trust");
    listener.close();
  });

  it("tools/call jarvis_trust POSTs the user's answer to /orchestrate/trust", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "jarvis_trust",
        arguments: { workspace: "New", accept: true, session: "1" },
      },
    });
    expect(listener.hits[0].url).toBe("/orchestrate/trust");
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "New",
      accept: true,
      session: "1",
    });
    expect(res.result.content[0].text).toContain("ready for jarvis_send");
    listener.close();
  });

  it("tools/call jarvis_trust posts agent only for codex or antigravity, and shows the note", async () => {
    const listener = await fakeListener({
      ok: true,
      note: "trusted D:\\new for Codex — launch again",
    });
    const { request } = startMcp(listener.port);
    const call = (id: number, agent: unknown) =>
      request({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: {
          name: "jarvis_trust",
          arguments: { workspace: "New", accept: true, agent },
        },
      });
    const res = await call(21, "codex");
    await call(22, "claude");
    expect(JSON.parse(listener.hits[0].body)).toEqual({
      workspace: "New",
      accept: true,
      agent: "codex",
    });
    expect(JSON.parse(listener.hits[1].body)).toEqual({
      workspace: "New",
      accept: true,
    });
    expect(res.result.content[0].text).toContain("launch again");
    listener.close();
  });

  it("jarvis_trust takes an optional agent", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({ jsonrpc: "2.0", id: 23, method: "tools/list" });
    const trust = res.result.tools.find(
      (t: { name: string }) => t.name === "jarvis_trust",
    );
    expect(trust.inputSchema.properties.agent.enum).toEqual([
      "codex",
      "antigravity",
    ]);
    expect(trust.inputSchema.required).toEqual(["workspace", "accept"]);
    expect(trust.description).toContain("Antigravity or Codex");
    expect(trust.description).toContain(
      "writes the repo to that agent's trusted folders",
    );
    listener.close();
  });

  it("tools/call jarvis_trust without a boolean accept answers nothing", async () => {
    const listener = await fakeListener({ ok: true });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "jarvis_trust",
        arguments: { workspace: "seed-profit", session: "main", answer: "yes" },
      },
    });
    expect(listener.hits).toEqual([]);
    expect(res.result.isError).toBe(true);
    listener.close();
  });

  it("lists the two v0.4.1 tools", async () => {
    const { server, port } = await startStubServer(() => ({}));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const names = res.result.tools.map((t: any) => t.name);
    expect(names).toContain("jarvis_watch");
    expect(names).toContain("jarvis_say");
    server.close();
  });

  it("tells jarvis_say a long summary is several calls of 500 characters", async () => {
    const { server, port } = await startStubServer(() => ({}));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const say = res.result.tools.find((t: any) => t.name === "jarvis_say");
    const text =
      say.description + " " + say.inputSchema.properties.text.description;
    expect(text).not.toContain("one or two sentences");
    expect(text).toContain("500");
    expect(text).toContain("one after another");
    server.close();
  });

  it("waits out a slow watch instead of aborting at 1500ms", async () => {
    const { server, port } = await startStubServer(async (url) => {
      if (url === "/orchestrate/watch") {
        await new Promise((r) => setTimeout(r, 2500)); // past the default bound
        return { workspace: "AeroGraph", message: "done" };
      }
      return {};
    });
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_watch", arguments: { timeout_seconds: 5 } },
    });
    expect(res.result.content[0].text).toContain("AeroGraph");
    expect(res.result.isError).toBeFalsy();
    server.close();
  }, 15000);

  it("jarvis_watch that outlasts its bound returns a timeout, not 'not reachable'", async () => {
    const { server, port } = await startStubServer(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return {};
    });
    const { request } = startMcp(port, { JARVIS_TIMEOUT_MS: "200" });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_watch", arguments: { timeout_seconds: 5 } },
    });
    expect(JSON.parse(res.result.content[0].text)).toEqual({ timeout: true });
    expect(res.result.isError).toBeFalsy();
    server.closeAllConnections();
    server.close();
  });

  it("names the app as not reachable only when nothing listens", async () => {
    const { server, port } = await startStubServer(() => ({}));
    server.close();
    const { request } = startMcp(port);
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_todos", arguments: {} },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("not reachable");
  });

  it("reports a say failure as a tool error", async () => {
    const { server, port } = await startStubServer(() => ({
      ok: false,
      error: "no JARVIS window is listening",
    }));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_say", arguments: { text: "hi" } },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("listening");
    server.close();
  });

  it("says the voice is off when the app reports muted", async () => {
    const { server, port } = await startStubServer(() => ({
      ok: true,
      muted: true,
    }));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_say", arguments: { text: "hi" } },
    });
    expect(res.result.content[0].text).toBe("voice is off; nothing was spoken");
    server.close();
  });

  it("says a line is queued when the voice is on", async () => {
    const { server, port } = await startStubServer(() => ({
      ok: true,
      muted: false,
    }));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_say", arguments: { text: "hi" } },
    });
    expect(res.result.content[0].text).toBe("queued; lines play in order");
    server.close();
  });

  it("lists jarvis_preview with a required path", async () => {
    const { server, port } = await startStubServer(() => ({}));
    const { request } = startMcp(port);
    const list = await request({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tool = list.result.tools.find(
      (t: any) => t.name === "jarvis_preview",
    );
    expect(tool.inputSchema.required).toEqual(["path"]);
    server.close();
  });

  it("tools/call jarvis_preview POSTs the path to /orchestrate/preview", async () => {
    const seen: any[] = [];
    const { server, port } = await startStubServer((url, body) => {
      seen.push([url, JSON.parse(body)]);
      return { ok: true };
    });
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_preview", arguments: { path: "C:\\a.md" } },
    });
    expect(res.result.isError).toBeFalsy();
    expect(seen).toEqual([["/orchestrate/preview", { path: "C:\\a.md" }]]);
    server.close();
  });

  it("reports a preview failure as a tool error", async () => {
    const { server, port } = await startStubServer(() => ({
      ok: false,
      error: "not found",
    }));
    const { request } = startMcp(port);
    await request({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_preview", arguments: { path: "C:\\a.md" } },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe("not found");
    server.close();
  });

  it("tools/call jarvis_todos POSTs to /orchestrate/todos and returns the file", async () => {
    const listener = await fakeListener({
      path: "C:\\data\\main-agent\\TODO.md",
      text: "- [ ] a\n",
      malformed: [],
    });
    const { request } = startMcp(listener.port);
    const list = await request({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tool = list.result.tools.find((t: any) => t.name === "jarvis_todos");
    expect(tool.description).toContain("YYYY-MM-DD");
    expect(tool.description).toContain(
      "'- [ ] **Short title** text @project YYYY-MM-DD'",
    );
    expect(tool.description).toContain("Never shorten or reword the text.");
    expect(tool.description).toContain("malformed");
    expect(tool.description).toContain("Manual checks: pending");
    expect(tool.description).toContain("  - [ ] ");
    expect(tool.description).toContain("never closed by a merge report");
    expect(tool.description).not.toContain("until the user tells");
    expect(tool.description).toContain("each task it clearly covers");
    expect(tool.description).toContain(
      "A report whose last line is Ready to merge: neither checks a task off nor adds checks.",
    );
    expect(tool.description).toContain("- [/]");
    const res = await request({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "jarvis_todos", arguments: {} },
    });
    expect(listener.hits[0].url).toBe("/orchestrate/todos");
    expect(listener.hits[0].headers["x-jarvis"]).toBe("1");
    expect(JSON.parse(res.result.content[0].text).path).toBe(
      "C:\\data\\main-agent\\TODO.md",
    );
    expect(res.result.isError).toBeUndefined();
    listener.close();
  });

  describe("jarvis_todo_details", () => {
    const callDetails = async (reply: unknown) => {
      const listener = await fakeListener(reply);
      const { request } = startMcp(listener.port);
      const res = await request({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "jarvis_todo_details",
          arguments: { workspace: "JARVIS", task: "Fix" },
        },
      });
      listener.close();
      return { hit: listener.hits[0], result: res.result };
    };

    it("is listed with workspace and task required", async () => {
      const { request } = startMcp(1);
      const res = await request({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      const tool = res.result.tools.find(
        (t: any) => t.name === "jarvis_todo_details",
      );
      expect(tool.inputSchema.required).toEqual(["workspace", "task"]);
      expect(tool.inputSchema.properties.task.description).toBe(
        "The start of the task's text, as written in the list, without the title",
      );
    });

    it("POSTs the workspace and task and says the details are being written", async () => {
      const { hit, result } = await callDetails({
        ok: true,
        text: "Fix",
        started: true,
      });
      expect(hit.url).toBe("/orchestrate/todo-details");
      expect(hit.headers["x-jarvis"]).toBe("1");
      expect(JSON.parse(hit.body)).toEqual({
        workspace: "JARVIS",
        task: "Fix",
      });
      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toBe(
        'details for "Fix" are being written in JARVIS',
      );
    });

    it("says when the details wait behind another task", async () => {
      const { result } = await callDetails({
        ok: true,
        text: "Fix",
        started: false,
      });
      expect(result.content[0].text).toBe(
        'details for "Fix" wait behind another task in JARVIS',
      );
    });

    it("reports a refusal as a tool error with the app's reason", async () => {
      const { result } = await callDetails({
        ok: false,
        error: "its details are already on the way",
      });
      expect(result.isError).toBe(true);
      expect(result.content[0].text).toBe("its details are already on the way");
    });
  });

  it("reports a todos failure as a tool error", async () => {
    const listener = await fakeListener({ error: "EBUSY: TODO.md is locked" });
    const { request } = startMcp(listener.port);
    const res = await request({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "jarvis_todos", arguments: {} },
    });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("locked");
    listener.close();
  });
});
