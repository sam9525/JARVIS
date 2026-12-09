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

  it("both pipeline prompts hand peer-marked tasks to build peers", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 27, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    const split = description.indexOf("Working several to-do tasks");
    const prompts = [description.slice(0, split), description.slice(split)];
    for (const prompt of prompts) {
      const flat = prompt.split(/\s+/).join(" ");
      expect(prompt).toContain("peer: antigravity");
      expect(prompt).not.toContain("peer: codex");
      expect(flat).toContain("agent antigravity");
      expect(flat).toContain("full text copied verbatim from the plan");
      expect(prompt).toContain("self-contained");
      expect(prompt).toContain("role build");
      expect(prompt).toContain("git diff HEAD...<branch>");
      expect(prompt).toContain("merge --ff-only");
      expect(prompt).toContain("--no-ff");
      expect(prompt).toContain("peer_close");
      expect(prompt).toContain("give the task to a Claude implementer");
      expect(flat).toContain("only after you are on your own feature branch");
      expect(flat).toContain(
        "Fix a small finding yourself on your branch after merging the peer's branch",
      );
      expect(flat).toContain(
        "first merge the first peer's branch and peer_close it",
      );
      expect(flat).toContain("it then starts from your HEAD");
      expect(flat).not.toContain("send fix rounds in a new build peer");
      expect(flat).toContain(
        "ends failed or still times out after the second wait, peer_close it and give the task to a Claude implementer",
      );
    }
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

  it("jarvis_send's description carries the pipeline and the fresh rule", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 21, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    for (const needle of [
      "superpowers:brainstorming",
      "interactive-html-review",
      "superpowers:writing-plans",
      "superpowers:subagent-driven-development",
      "fresh: true",
      "@project",
      "To-do tasks:",
      "Split into N specs.",
      "Spec K: <one-word label>",
      "for each spec in order",
      "Use the single-task prompt when only one task is chosen",
      "never share a prompt",
      "check by hand",
      "- [/]",
      "one sentence naming the workspace and the task",
      "never send a - [/] line",
    ]) {
      expect(description).toContain(needle);
    }
    expect(description).not.toContain("Never start a spec before");
  });

  it("jarvis_send's pipelines tell every build subagent to run impact with repo", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 41, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    const impactLine =
      "Before editing any existing function, class or method, run GitNexus\n" +
      "   impact on it and pass repo: the name list_repos gives for this\n" +
      "   project's main folder (call list_repos once). New files, tests and\n" +
      "   docs need no impact. Report each result in your summary.";
    expect(description.split(impactLine)).toHaveLength(3);
    expect(description).toContain("implementer or fix subagent");
    expect(description).not.toContain("repo: JARVIS");
  });

  it("jarvis_send's pipelines review each spec and plan with three peers before its gate", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 45, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    const flat = description.split(/\s+/).join(" ");
    expect(description.split("peer_open")).toHaveLength(9);
    expect(description.split('header "Review findings"')).toHaveLength(5);
    expect(description.split('"Fix none (Recommended)"')).toHaveLength(5);
    expect(description.split("peer_wait")).toHaveLength(11);
    expect(description.split("peer_close")).toHaveLength(15);
    expect(flat.split("three review peers")).toHaveLength(5);
    expect(flat).not.toContain("two review peers");
    expect(flat.split("codex, antigravity, then claude")).toHaveLength(5);
    expect(flat.split('no "Open both" question is needed')).toHaveLength(5);
    expect(flat.split("Call every peer_wait in the same turn")).toHaveLength(5);
    // a peer refused for a missing CLI is reported in one line; the ones that
    // opened are waited for, closed and used, and the review is skipped only
    // when none did
    expect(
      flat.split("say so in one line. If a peer is refused for trust"),
    ).toHaveLength(5);
    expect(
      flat.split(
        "skip the review and go on to the gate only if no peer opened",
      ),
    ).toHaveLength(5);
    // a peer refused for trust is asked about, not skipped
    expect(
      flat.split("refused for trust, ask me its Trust question"),
    ).toHaveLength(5);
    expect(flat.split("If it is refused for trust")).toHaveLength(3);
    expect(description.split("timeout_seconds 600")).toHaveLength(5);
    expect(description.split("wait once more,")).toHaveLength(5);
    const gates = [
      ...description.matchAll(/header "Spec"/g),
      ...description.matchAll(/header "Plan"/g),
    ];
    expect(gates).toHaveLength(4);
    for (const gate of gates) {
      const before = description.slice(0, gate.index);
      const lastReview = before.lastIndexOf('header "Review findings"');
      expect(lastReview).toBeGreaterThan(-1);
      expect(before.lastIndexOf("peer_open")).toBeLessThan(lastReview);
    }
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

  it("jarvis_send's worktree line only names the main folder; both pipelines carry the one merge path", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 43, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    expect(description).not.toContain("git rev-parse HEAD");
    expect(description).not.toContain("ready to merge");
    expect(description).toContain(
      "You are in a git worktree of <main folder>.",
    );
    for (const needle of [
      "Run GitNexus detect_changes before each commit.",
      "git rebase develop",
      "git -C <main folder> merge --ff-only feature/<label>",
      "git switch -c feature/<label>",
      "git switch --detach",
      "or the\n   fast-forward still fails after one more rebase",
      'header "Merge"',
      '"Stop here" and "Fix and retry"',
      "finishing-a-development-branch",
      "git checkout develop, then",
      "A worktree session: if the main folder is not on develop, ask",
      "you do not\n   check it out yourself",
    ]) {
      expect(description.split(needle)).toHaveLength(3);
    }
  });

  it("jarvis_send's pipelines ask a Manual check gate before the merge and report the checks", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 46, method: "tools/list" });
    const description: string = res.result.tools[1].description;
    for (const needle of [
      'header "Manual check"',
      'options\n   "Checked, merge" and "Merge, check later"',
      "Manual checks: passed",
      "Manual checks: pending",
    ]) {
      expect(description.split(needle)).toHaveLength(3);
    }
    expect(description).not.toContain(
      "end your last message with a short list",
    );
    const gates = [...description.matchAll(/header "Manual check"/g)].map(
      (m) => m.index,
    );
    const merges = [...description.matchAll(/fast-forward develop/g)].map(
      (m) => m.index,
    );
    expect(merges).toHaveLength(2);
    expect(gates[0]).toBeLessThan(merges[0]);
    expect(merges[0]).toBeLessThan(gates[1]);
    expect(gates[1]).toBeLessThan(merges[1]);
  });

  it("jarvis_watch says which gates auto mode approved", async () => {
    const { request } = startMcp(1);
    const res = await request({ jsonrpc: "2.0", id: 44, method: "tools/list" });
    const watch: string = res.result.tools.find(
      (t: any) => t.name === "jarvis_watch",
    ).description;
    expect(watch).toContain("autoApproved");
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
      "git -C",
      "--ff-only",
      "Note lookup for:",
      "Notes context:",
      "never by name",
      "trustPrompt",
      "nothing relevant",
    ]) {
      expect(send).toContain(needle);
    }
    expect(send).not.toContain("refused as busy");
    for (const needle of [
      'session: "main"',
      'jarvis_launch with label: "main" and the task as prompt',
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
    expect(alive.result.tools).toHaveLength(9);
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
    expect(tool.description).toContain("malformed");
    expect(tool.description).toContain("Manual checks: pending");
    expect(tool.description).toContain("  - [ ] ");
    expect(tool.description).toContain("never closed by a merge report");
    expect(tool.description).not.toContain("until the user tells");
    expect(tool.description).toContain("each task it clearly covers");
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
