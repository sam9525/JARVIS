/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import {
  TRUST_HEADER,
  TRUST_NO,
  TRUST_YES,
} from "../../src/shared/trust-header";

const PEER = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "src",
  "hook",
  "peer.mjs",
);

const children: ChildProcess[] = [];
const servers: http.Server[] = [];
afterEach(() => {
  for (const c of children.splice(0)) c.kill();
  for (const s of servers.splice(0)) s.close();
});

function startPeer(port: number, session: string | null, token?: string) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    JARVIS_PORT: String(port),
    JARVIS_SESSION: session ?? undefined,
  };
  if (session === null) delete env.JARVIS_SESSION;
  if (token === undefined) delete env.JARVIS_TOKEN;
  else env.JARVIS_TOKEN = token;
  const child = spawn(process.execPath, [PEER], { env });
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
  return (msg: unknown): Promise<any> => {
    const i = lines.length;
    child.stdin?.write(JSON.stringify(msg) + "\n");
    return new Promise((resolve) => {
      const check = () => {
        if (lines.length > i) resolve(lines[i]);
        else waiters.push(check);
      };
      check();
    });
  };
}

interface Seen {
  url: string;
  headers: http.IncomingHttpHeaders;
  body: any;
}

async function startStub(reply: unknown) {
  const seen: Seen[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({
        url: req.url ?? "",
        headers: req.headers,
        body: JSON.parse(body || "{}"),
      });
      res.setHeader("content-type", "application/json");
      res.writeHead(200).end(JSON.stringify(reply));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { seen, port: (server.address() as AddressInfo).port };
}

const call = (name: string, args: unknown) => ({
  jsonrpc: "2.0",
  id: 2,
  method: "tools/call",
  params: { name, arguments: args },
});

describe("peer.mjs", () => {
  it("lists peer_open, peer_wait, peer_close, peer_trust and the to-do tools with schemas", async () => {
    const request = startPeer(1, "s1");
    const res = await request({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = res.result.tools;
    expect(tools.map((t: any) => t.name)).toEqual([
      "peer_open",
      "peer_wait",
      "peer_close",
      "peer_trust",
      "jarvis_todo_add",
      "jarvis_todo_chart",
    ]);
    expect(tools[0].inputSchema.required).toEqual(["agent", "label", "prompt"]);
    expect(tools[0].inputSchema.properties.agent.enum).toEqual([
      "claude",
      "codex",
      "antigravity",
    ]);
    expect(tools[0].inputSchema.properties.role.enum).toEqual([
      "review",
      "build",
    ]);
    expect(tools[0].description).toMatch(/branch/);
    expect(tools[0].description).toMatch(/--ff-only/);
    expect(tools[0].description).toMatch(/Peers/);
    expect(tools[1].inputSchema.properties.timeout_seconds.description).toMatch(
      /1800/,
    );
    expect(tools[1].inputSchema.required).toEqual(["peer"]);
    expect(tools[2].inputSchema.required).toEqual(["peer"]);
    expect(tools[4].inputSchema.required).toEqual(["text", "title"]);
    expect(tools[4].inputSchema.properties.text.type).toBe("string");
    const chart = tools[5].inputSchema;
    expect(chart.required).toEqual(["groups"]);
    const group = chart.properties.groups.items;
    expect(group.required).toEqual(["label", "reason", "tasks"]);
    expect(group.properties.tasks.items.required).toEqual([
      "task",
      "title",
      "size",
    ]);
    expect(group.properties.tasks.items.properties.size.enum).toEqual([
      "low",
      "mid",
      "hard",
    ]);
    const link = chart.properties.links.items;
    expect(link.required).toEqual(["from", "to", "kind", "why"]);
    expect(link.properties.kind.enum).toEqual(["same-code", "waits"]);
    expect(tools[5].description).toMatch(/Start order/);
    expect(tools[0].description).toMatch(/read-only/);
    expect(tools[1].description).toMatch(/timeout/);
    expect(tools[2].description).toMatch(/peer_close/);
    expect(tools[4].description).toMatch(/follow-up/);
    // a title is shown apart from the text, so a copy of it matches no line
    for (const task of [
      tools[4].inputSchema.properties.links.items.properties.task,
      group.properties.tasks.items.properties.task,
    ]) {
      expect(task.description).toContain("after its **title**");
      expect(task.description).toContain("leave the title out");
    }
  });

  it("asks for the same labels in a proposed task", async () => {
    const request = startPeer(1, "s1");
    const res = await request({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tool = res.result.tools.find(
      (t: any) => t.name === "jarvis_todo_add",
    );
    const description = tool.inputSchema.properties.text.description;
    expect(description).toContain("Today:");
    expect(description).toContain("Change:");
    expect(description).toContain("Decided:");
    expect(description).toContain("Open choice:");
  });

  it("posts each tool to its route with the session headers", async () => {
    const { seen, port } = await startStub({ ok: true, peer: "p1" });
    const request = startPeer(port, "sess-7");
    await request(
      call("peer_open", {
        agent: "codex",
        label: "rev",
        prompt: "look",
        role: "build",
      }),
    );
    await request(call("peer_wait", { peer: "p1", timeout_seconds: 5 }));
    await request(call("peer_close", { peer: "p1" }));
    expect(seen.map((s) => s.url)).toEqual([
      "/peer/open",
      "/peer/wait",
      "/peer/close",
    ]);
    expect(seen[0].body).toEqual({
      agent: "codex",
      label: "rev",
      prompt: "look",
      role: "build",
    });
    expect(seen[1].body).toEqual({ peer: "p1", timeout_seconds: 5 });
    expect(seen[2].body).toEqual({ peer: "p1" });
    for (const s of seen) {
      expect(s.headers["x-jarvis"]).toBe("1");
      expect(s.headers["x-jarvis-session"]).toBe("sess-7");
    }
  });

  it("peer_wait returns a failed finish whole", async () => {
    const finish = {
      message: "m",
      ended: "failed",
      error: "usage_limit",
      branch: "peer/x",
      head: "abc",
    };
    const { port } = await startStub(finish);
    const res = await startPeer(port, "s1")(call("peer_wait", { peer: "p1" }));
    expect(res.result.isError).toBeFalsy();
    expect(JSON.parse(res.result.content[0].text)).toEqual(finish);
  });

  it("peer_wait keeps an unknown peer an error", async () => {
    const { port } = await startStub({ error: "No such peer." });
    const res = await startPeer(port, "s1")(call("peer_wait", { peer: "p1" }));
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe("No such peer.");
  });

  it("peer_wait that outlasts its bound returns a timeout, not 'not reachable'", async () => {
    // the app never answers; peer_wait's own bound is timeout_seconds + 5 s
    const server = http.createServer((req) => req.resume());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    servers.push(server);
    const request = startPeer((server.address() as AddressInfo).port, "s1");
    const res = await request(
      call("peer_wait", { peer: "p1", timeout_seconds: 1 }),
    );
    expect(JSON.parse(res.result.content[0].text)).toEqual({ timeout: true });
    expect(res.result.isError).toBeFalsy();
    server.closeAllConnections();
  }, 15000);

  it("says the app is not reachable when nothing listens", async () => {
    const server = http.createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as AddressInfo).port;
    await new Promise((r) => server.close(r));
    const request = startPeer(port, "s1");
    const res = await request(call("peer_close", { peer: "p1" }));
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain("not reachable");
  });

  it("returns an error and sends nothing without JARVIS_SESSION", async () => {
    const { seen, port } = await startStub({ ok: true });
    const request = startPeer(port, null);
    const res = await request(call("peer_close", { peer: "p1" }));
    expect(res.result.isError).toBe(true);
    expect(seen).toEqual([]);
  });

  it("reports an app error as a tool error", async () => {
    const { port } = await startStub({ ok: false, error: "no such peer" });
    const request = startPeer(port, "s1");
    const res = await request(call("peer_close", { peer: "zz" }));
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe("no such peer");
  });

  it("describes peer_trust with the question the session must ask", async () => {
    const request = startPeer(1, "s1");
    const res = await request({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tool = res.result.tools.find((t: any) => t.name === "peer_trust");
    expect(tool.inputSchema.required).toEqual(["agent", "accept"]);
    expect(tool.inputSchema.properties.agent.enum).toEqual(["antigravity"]);
    expect(tool.inputSchema.properties.accept.type).toBe("boolean");
    expect(tool.description).toContain("AskUserQuestion");
    expect(tool.description).toContain(`header "${TRUST_HEADER}"`);
    expect(tool.description).toContain(`"${TRUST_YES}"`);
    expect(tool.description).toContain(`"${TRUST_NO}"`);
  });

  it("peer_trust posts agent and accept to /peer/trust with x-jarvis-token", async () => {
    const { seen, port } = await startStub({ ok: true });
    const request = startPeer(port, "sess-7", "tok-secret");
    await request(call("peer_trust", { agent: "antigravity", accept: true }));
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/peer/trust");
    expect(seen[0].headers["x-jarvis-token"]).toBe("tok-secret");
    expect(seen[0].body).toEqual({ agent: "antigravity", accept: true });
  });

  it("jarvis_todo_add posts to /todo/propose with x-jarvis-token and formats success", async () => {
    const { seen, port } = await startStub({ ok: true, id: "p-1" });
    const request = startPeer(port, "sess-7", "tok-secret");
    const res = await request(
      call("jarvis_todo_add", { text: "Clean up old flag" }),
    );
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/todo/propose");
    expect(seen[0].headers["x-jarvis"]).toBe("1");
    expect(seen[0].headers["x-jarvis-token"]).toBe("tok-secret");
    expect(seen[0].body).toEqual({ text: "Clean up old flag" });
    expect(res.result.isError).toBeFalsy();
    expect(res.result.content[0].text).toBe(
      "Proposed; the user approves it in the to-do panel.",
    );
  });

  it("jarvis_todo_add passes title, size and links to the app", async () => {
    const { seen, port } = await startStub({ ok: true, id: "p-1" });
    const request = startPeer(port, "sess-7", "tok-secret");
    const args = {
      text: "Clean up old flag",
      title: "Flag",
      size: "low",
      links: [{ task: "Fix ring", kind: "same-code", why: "same file" }],
    };
    await request(call("jarvis_todo_add", args));
    expect(seen[0].body).toEqual(args);
  });

  it("jarvis_todo_add turns an app refusal into an error result", async () => {
    const { port } = await startStub({ ok: false, error: "already proposed" });
    const request = startPeer(port, "sess-7", "tok-secret");
    const res = await request(
      call("jarvis_todo_add", { text: "Clean up old flag" }),
    );
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe("already proposed");
  });

  const chartArgs = {
    groups: [
      {
        label: "a",
        reason: "one change",
        tasks: [{ task: "Clean up", title: "Flag", size: "low" }],
      },
    ],
    links: [],
  };

  it("jarvis_todo_chart posts groups and links to /todo/chart and returns the answer", async () => {
    const { seen, port } = await startStub({
      ok: true,
      text: "1 a: starts now",
    });
    const request = startPeer(port, "sess-7", "tok-secret");
    const res = await request(call("jarvis_todo_chart", chartArgs));
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("/todo/chart");
    expect(seen[0].headers["x-jarvis"]).toBe("1");
    expect(seen[0].headers["x-jarvis-token"]).toBe("tok-secret");
    expect(seen[0].body).toEqual(chartArgs);
    expect(res.result.isError).toBeFalsy();
    expect(res.result.content[0].text).toBe("1 a: starts now");
  });

  it("jarvis_todo_chart turns an app refusal into an error result", async () => {
    const { port } = await startStub({ ok: false, error: "x" });
    const request = startPeer(port, "sess-7", "tok-secret");
    const res = await request(call("jarvis_todo_chart", chartArgs));
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toBe("x");
  });
});
