import { describe, it, expect, vi } from "vitest";
import { readFileSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createAntigravityAdapter } from "../../src/main/agents/antigravity";
import { createAntigravityEnrich } from "../../src/main/agents/antigravity-transcript";
import * as textQuestion from "../../src/main/text-question-mapper";
import * as agents from "../../src/main/agents";
import type { AgentAdapter } from "../../src/main/agents";
import type { AddressInfo } from "node:net";
import { runMappers, startListener } from "../../src/main/http-listener";
import type { StatusEvent, ToolEvent, Workspace } from "../../src/shared/types";
import { buildWorkspaces } from "../../src/main/workspaces";
import type { PipelineSignal } from "../../src/main/pipeline-mapper";
import type { DeliveredResult } from "../../src/main/orchestrate";

const workspaces: Workspace[] = buildWorkspaces("D:\\vault", []);

function stubOrchestrator() {
  const sends: Array<
    [string, string, { session?: string; fresh?: boolean } | undefined]
  > = [];
  return {
    sends,
    sendResult: { ok: true } as DeliveredResult,
    listCalls: { n: 0 },
    list() {
      this.listCalls.n++;
      return [{ name: "vault", live: false }];
    },
    send(
      workspace: string,
      prompt: string,
      opts?: { session?: string; fresh?: boolean },
    ) {
      sends.push([workspace, prompt, opts]);
      return Promise.resolve(this.sendResult);
    },
    says: [] as string[],
    watchCalls: [] as number[],
    watch(timeoutSeconds?: number) {
      this.watchCalls.push(Number(timeoutSeconds));
      return Promise.resolve({ workspace: "AeroGraph", message: "done" });
    },
    say(text: string) {
      this.says.push(text);
      return { ok: true as const, muted: true };
    },
    previews: [] as string[],
    preview(path: string) {
      this.previews.push(path);
      return Promise.resolve({ ok: true as const });
    },
    launches: [] as Array<[string, string | undefined]>,
    resumes: [] as boolean[],
    agents: [] as Array<string | undefined>,
    prompts: [] as Array<string | undefined>,
    models: [] as Array<string | undefined>,
    launch(
      workspace: string,
      label?: string,
      resume = false,
      agent?: string,
      prompt?: string,
      model?: string,
    ) {
      this.models.push(model);
      this.launches.push([workspace, label]);
      this.prompts.push(prompt);
      this.resumes.push(resume);
      this.agents.push(agent);
      return Promise.resolve({ ok: true as const, session: "1" });
    },
    trusts: [] as Array<[string, boolean, string | undefined]>,
    trustAgents: [] as Array<string | undefined>,
    trust(
      workspace: string,
      accept: boolean,
      session?: string,
      agent?: string,
    ) {
      this.trusts.push([workspace, accept, session]);
      this.trustAgents.push(agent);
      return Promise.resolve({ ok: true as const });
    },
    closes: [] as Array<[string, string]>,
    close(workspace: string, session: string) {
      this.closes.push([workspace, session]);
      return Promise.resolve({
        ok: true as const,
        kept: "D:\\a\\.worktrees\\1",
      });
    },
    todosCalls: { n: 0 },
    todos() {
      this.todosCalls.n++;
      return Promise.resolve({
        path: "C:\\data\\main-agent\\TODO.md",
        text: "- [ ] a\n",
        malformed: [],
      });
    },
    detailsCalls: [] as Array<[string, unknown]>,
    todoDetails(workspace: string, task: unknown): Promise<unknown> {
      this.detailsCalls.push([workspace, task]);
      return Promise.resolve({ ok: true, text: "Fix the ring", started: true });
    },
  };
}

async function start(
  onEvent: (e: ToolEvent) => void,
  onStatus: (s: StatusEvent) => void = () => {
    /* ignore */
  },
) {
  const orch = stubOrchestrator();
  const server = startListener(0, onEvent, onStatus, () => workspaces, orch);
  await new Promise((r) => server.once("listening", r));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    server,
    orch,
    url: `http://127.0.0.1:${port}/event`,
    close: () => server.close(),
  };
}

async function post(port: number, body: unknown) {
  return fetch(`http://127.0.0.1:${port}/event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function postRaw(port: number, body: string) {
  return fetch(`http://127.0.0.1:${port}/event`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

describe("startListener", () => {
  it("maps a POSTed hook payload and forwards the tool event", async () => {
    const events: ToolEvent[] = [];
    const { server, url } = await start((e) => events.push(e));

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: "s1",
        cwd: "D:\\vault",
        hook_event_name: "PreToolUse",
        tool_name: "Read",
        tool_input: { file_path: "D:\\vault\\notes\\beta.md" },
      }),
    });
    expect(res.status).toBe(200);

    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toMatchObject({ tool: "Read", nodeIds: ["notes/beta"] });
    server.close();
  });

  it("swallows malformed bodies and unmapped events without crashing", async () => {
    const events: ToolEvent[] = [];
    const { server, port, url } = await start((e) => events.push(e));

    await postRaw(port, "not json{{{");
    await post(port, { tool_name: "Bash" });
    const notFound = await fetch(url.replace("/event", "/nope"), {
      method: "POST",
      body: "{}",
    });

    expect(notFound.status).toBe(404);
    expect(events).toHaveLength(0);
    server.close();
  });

  it("feeds both mappers from one payload, independently", async () => {
    const tools: unknown[] = [];
    const statuses: unknown[] = [];
    const { port, close } = await start(
      (e) => tools.push(e),
      (s) => statuses.push(s),
    );
    // a Read fires BOTH: a highlight event and a running status
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PreToolUse",
      tool_name: "Read",
      tool_input: { file_path: "D:\\vault\\a.md" },
    });
    expect(tools).toHaveLength(1);
    expect(statuses).toHaveLength(1);

    // a Stop is status-only — the highlight mapper must not see it
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
    });
    expect(tools).toHaveLength(1);
    expect(statuses).toHaveLength(2);
    close();
  });

  it("a malformed body reaches neither mapper and does not crash", async () => {
    const tools: unknown[] = [];
    const statuses: unknown[] = [];
    const { port, close } = await start(
      (e) => tools.push(e),
      (s) => statuses.push(s),
    );
    await postRaw(port, "{not json");
    expect(tools).toHaveLength(0);
    expect(statuses).toHaveLength(0);
    close();
  });

  // text/plain is the CORS simple-request shape a web page can fire without a
  // preflight; requiring JSON forces one, and we never answer preflights
  it("rejects a non-JSON content-type before either mapper runs", async () => {
    const tools: unknown[] = [];
    const statuses: unknown[] = [];
    const { port, close } = await start(
      (e) => tools.push(e),
      (s) => statuses.push(s),
    );
    const res = await fetch(`http://127.0.0.1:${port}/event`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        session_id: "s1",
        cwd: "D:\\vault",
        hook_event_name: "Stop",
        last_assistant_message: "<b>spoofed</b>",
      }),
    });
    expect(res.status).toBe(415);
    expect(tools).toHaveLength(0);
    expect(statuses).toHaveLength(0);
    close();
  });

  it("drops a body over the size cap instead of buffering it", async () => {
    const statuses: unknown[] = [];
    const { port, close } = await start(
      () => {
        /* no-op */
      },
      (s) => statuses.push(s),
    );
    const huge = JSON.stringify({
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "x".repeat(2 << 20),
    });
    await postRaw(port, huge).catch(() => null); // socket destroyed mid-send
    expect(statuses).toHaveLength(0);
    close();
  });

  it("keeps multi-byte text intact across socket chunks", async () => {
    const statuses: StatusEvent[] = [];
    const { port, close } = await start(
      () => {
        /* no-op */
      },
      (s) => statuses.push(s),
    );
    const message = "你好é😀".repeat(40_000); // ~400 KB, many chunks
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: message,
    });
    expect(statuses).toHaveLength(1);
    expect((statuses[0] as { message?: string }).message).toBe(message);
    close();
  });

  it("counts the size cap in bytes, not characters", async () => {
    const statuses: unknown[] = [];
    const { port, close } = await start(
      () => {
        /* no-op */
      },
      (s) => statuses.push(s),
    );
    // 600k characters, but 1.8 MB of UTF-8
    const body = JSON.stringify({
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "你".repeat(600_000),
    });
    await postRaw(port, body).catch(() => null);
    expect(statuses).toHaveLength(0);
    close();
  });
});

describe("orchestrate routes", () => {
  const post = (
    port: number,
    path: string,
    body: string,
    headers: Record<string, string> = {},
  ) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers,
      body,
    });

  it("rejects requests without the x-jarvis header before any handler runs", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    const list = await post(port, "/orchestrate/list", "{}");
    const send = await post(
      port,
      "/orchestrate/send",
      JSON.stringify({ workspace: "a", prompt: "p" }),
      // text/plain is the CORS simple-request shape a web page could fire
      { "content-type": "text/plain" },
    );
    expect(list.status).toBe(403);
    expect(send.status).toBe(403);
    expect(orch.listCalls.n).toBe(0);
    expect(orch.sends).toEqual([]);
    close();
  });

  it("list answers JSON when the header is present", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    const res = await post(port, "/orchestrate/list", "{}", {
      "x-jarvis": "1",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([{ name: "vault", live: false }]);
    expect(orch.listCalls.n).toBe(1);
    close();
  });

  it("send maps the body onto orchestrator.send", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    const res = await post(
      port,
      "/orchestrate/send",
      JSON.stringify({ workspace: "AeroGraph", prompt: "fix it" }),
      { "x-jarvis": "1" },
    );
    expect(await res.json()).toEqual({ ok: true });
    expect(orch.sends).toEqual([
      [
        "AeroGraph",
        "fix it",
        { session: undefined, fresh: false, followUp: false },
      ],
    ]);
    close();
  });

  it("send forwards the session and a literal fresh: true", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    orch.sendResult = { ok: true, session: "2", worktree: "D:\\a\\.wt\\2" };
    const res = await post(
      port,
      "/orchestrate/send",
      JSON.stringify({
        workspace: "A",
        prompt: "p",
        fresh: true,
        session: "2",
      }),
      { "x-jarvis": "1" },
    );
    expect(await res.json()).toEqual({
      ok: true,
      session: "2",
      worktree: "D:\\a\\.wt\\2",
    });
    expect(orch.sends).toEqual([
      ["A", "p", { session: "2", fresh: true, followUp: false }],
    ]);
    close();
  });

  it("send passes a model string through", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    await post(
      port,
      "/orchestrate/send",
      JSON.stringify({
        workspace: "A",
        prompt: "p",
        fresh: true,
        model: "haiku",
      }),
      { "x-jarvis": "1" },
    );
    expect(orch.sends[0][2]).toHaveProperty("model", "haiku");
    close();
  });

  it("send passes agent codex through and drops any other value", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    for (const agent of ["codex", "claude", "Codex", 1]) {
      await post(
        port,
        "/orchestrate/send",
        JSON.stringify({ workspace: "A", prompt: "p", fresh: true, agent }),
        { "x-jarvis": "1" },
      );
    }
    const agents = orch.sends.map(([, , opts]) => opts);
    expect(agents[0]).toHaveProperty("agent", "codex");
    for (const opts of agents.slice(1))
      expect(opts).not.toHaveProperty("agent");
    close();
  });

  it("send forwards the label of a fresh send", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    await post(
      port,
      "/orchestrate/send",
      JSON.stringify({
        workspace: "AeroGraph",
        prompt: "p",
        fresh: true,
        label: "tabs",
      }),
      { "x-jarvis": "1" },
    );
    expect(orch.sends).toEqual([
      [
        "AeroGraph",
        "p",
        {
          session: undefined,
          fresh: true,
          label: "tabs",
          followUp: false,
        },
      ],
    ]);
    close();
  });

  it.each(["true", 1, null])(
    "a fresh that is not literally true is a plain send (%s)",
    async (fresh) => {
      const { port, orch, close } = await start(() => {
        /* no-op */
      });
      await post(
        port,
        "/orchestrate/send",
        JSON.stringify({ workspace: "A", prompt: "p", fresh }),
        { "x-jarvis": "1" },
      );
      expect(orch.sends).toEqual([
        ["A", "p", { session: undefined, fresh: false, followUp: false }],
      ]);
      close();
    },
  );

  it.each([
    [true, true],
    ["true", false],
    [1, false],
    [null, false],
  ])(
    "send's followUp %s reaches send opts as %s",
    async (followUp, expected) => {
      const { port, orch, close } = await start(() => {
        /* no-op */
      });
      await post(
        port,
        "/orchestrate/send",
        JSON.stringify({ workspace: "A", prompt: "p", followUp }),
        { "x-jarvis": "1" },
      );
      expect(orch.sends[0][2]).toHaveProperty("followUp", expected);
      close();
    },
  );

  it("a session that is not a string is left out", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    await post(
      port,
      "/orchestrate/send",
      JSON.stringify({ workspace: "A", prompt: "p", session: 2 }),
      { "x-jarvis": "1" },
    );
    expect(orch.sends).toEqual([
      ["A", "p", { session: undefined, fresh: false, followUp: false }],
    ]);
    close();
  });

  it("a rejected send comes back as its error", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    orch.sendResult = { ok: false, error: "spawn ENOENT" };
    const res = await post(
      port,
      "/orchestrate/send",
      JSON.stringify({ workspace: "A", prompt: "p", fresh: true }),
      { "x-jarvis": "1" },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: false,
      error: "spawn ENOENT",
    });
    close();
  });

  it("a malformed send body reaches no handler and reports the failure", async () => {
    const { port, orch, close } = await start(() => {
      /* no-op */
    });
    const res = await post(port, "/orchestrate/send", "{not json", {
      "x-jarvis": "1",
    });
    const out = (await res.json()) as { ok: boolean };
    expect(out.ok).toBe(false);
    expect(orch.sends).toEqual([]);
    close();
  });

  // an uncaught throw in an http handler takes down Electron main, not the request
  it("answers 500 when list throws, instead of crashing", async () => {
    const server = startListener(
      0,
      () => {
        /* no-op */
      },
      () => {
        /* no-op */
      },
      () => workspaces,
      {
        list() {
          throw new Error("snapshot exploded");
        },
        send: () => Promise.resolve({ ok: true as const }),
        watch: () => Promise.resolve(null),
        say: () => ({ ok: true as const, muted: false }),
        preview: () => Promise.resolve({ ok: true as const }),
        todos: () => Promise.resolve(null),
        todoDetails: () => Promise.resolve(null),
        launch: () => Promise.resolve({ ok: true as const, session: "1" }),
        trust: () => Promise.resolve({ ok: true as const }),
        close: () => Promise.resolve({ ok: true as const }),
      },
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    const res = await post(port, "/orchestrate/list", "{}", {
      "x-jarvis": "1",
    });
    expect(res.status).toBe(500);
    server.close();
  });

  it("GET (a preflight-ish probe) is 404, never answered as CORS", async () => {
    const { port, close } = await start(() => {
      /* no-op */
    });
    const res = await fetch(`http://127.0.0.1:${port}/orchestrate/list`);
    expect(res.status).toBe(404);
    close();
  });
});

describe("orchestrate routes added in v0.4.1", () => {
  const call = (
    port: number,
    path: string,
    body: unknown,
    headers: Record<string, string> = { "x-jarvis": "1" },
  ) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("watch returns the finish and forwards the timeout", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/watch", {
      timeout_seconds: 30,
    });
    expect(await res.json()).toEqual({
      workspace: "AeroGraph",
      message: "done",
    });
    expect(s.orch.watchCalls).toEqual([30]);
    s.close();
  });

  // a parked watch outlives its request if the MCP client dies mid-poll; the
  // route hands the orchestrator a signal so the waiter is released instead of
  // resolving into a dead socket and swallowing the finish
  it("aborts the parked watch when the client hangs up", async () => {
    const s = await start(() => {
      /* no-op */
    });
    let signal: AbortSignal | undefined;
    s.orch.watch = (_secs?: number, sig?: AbortSignal) => {
      signal = sig;
      return new Promise<never>(() => {
        /* parks: the finish never arrives */
      });
    };
    const ctl = new AbortController();
    const hangup = fetch(`http://127.0.0.1:${s.port}/orchestrate/watch`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-jarvis": "1" },
      body: "{}",
      signal: ctl.signal,
    }).catch(() => undefined);
    await vi.waitFor(() => expect(signal).toBeDefined());
    ctl.abort();
    await hangup;
    await vi.waitFor(() => expect(signal?.aborted).toBe(true));
    s.close();
  });

  // IncomingMessage "close" fires once the body is read, so listening on the
  // request released every watch at once
  it("keeps a watch parked after its body is read, until a finish resolves it", async () => {
    const s = await start(() => {
      /* no-op */
    });
    let signal: AbortSignal | undefined;
    let finish: (f: unknown) => void = () => {
      /* set below */
    };
    s.orch.watch = (_secs?: number, sig?: AbortSignal) => {
      signal = sig;
      return new Promise((resolve) => {
        finish = resolve as (f: unknown) => void;
      }) as never;
    };
    const pending = call(s.port, "/orchestrate/watch", {});
    await vi.waitFor(() => expect(signal).toBeDefined());
    await new Promise((r) => setTimeout(r, 300));
    expect(signal?.aborted).toBe(false);
    finish({ workspace: "AeroGraph", message: "late" });
    expect(await (await pending).json()).toEqual({
      workspace: "AeroGraph",
      message: "late",
    });
    s.close();
  });

  it("say forwards the text", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/say", { text: "all green" });
    expect(await res.json()).toEqual({ ok: true, muted: true });
    expect(s.orch.says).toEqual(["all green"]);
    s.close();
  });

  it("preview forwards the path", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/preview", {
      path: "C:\\notes\\a.md",
    });
    expect(await res.json()).toEqual({ ok: true });
    expect(s.orch.previews).toEqual(["C:\\notes\\a.md"]);
    s.close();
  });

  it("all refuse a request without the x-jarvis header", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const path of [
      "/orchestrate/watch",
      "/orchestrate/say",
      "/orchestrate/preview",
    ]) {
      const res = await call(s.port, path, {}, {});
      expect(res.status).toBe(403);
    }
    expect(s.orch.says).toEqual([]);
    expect(s.orch.previews).toEqual([]);
    expect(s.orch.watchCalls).toEqual([]);
    s.close();
  });

  it("todos answers the orchestrator's path, text and malformed lines", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/todos", {});
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      path: "C:\\data\\main-agent\\TODO.md",
      text: "- [ ] a\n",
      malformed: [],
    });
    expect(s.orch.todosCalls.n).toBe(1);
    s.close();
  });

  it("todos refuses a request without the x-jarvis header", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/todos", {}, {});
    expect(res.status).toBe(403);
    expect(s.orch.todosCalls.n).toBe(0);
    s.close();
  });

  it("todos answers 500 when the orchestrator rejects", async () => {
    const s = await start(() => {
      /* no-op */
    });
    s.orch.todos = () => Promise.reject(new Error("EBUSY"));
    const res = await call(s.port, "/orchestrate/todos", {});
    expect(res.status).toBe(500);
    s.close();
  });

  it("todo-details passes the workspace and task on and answers the result", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/todo-details", {
      workspace: "JARVIS",
      task: "Fix the ring",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      text: "Fix the ring",
      started: true,
    });
    expect(s.orch.detailsCalls).toEqual([["JARVIS", "Fix the ring"]]);
    s.close();
  });

  it("todo-details refuses a request without the x-jarvis header", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "/orchestrate/todo-details", {}, {});
    expect(res.status).toBe(403);
    expect(s.orch.detailsCalls).toEqual([]);
    s.close();
  });

  it("todo-details answers 500 when the orchestrator rejects", async () => {
    const s = await start(() => {
      /* no-op */
    });
    s.orch.todoDetails = () => Promise.reject(new Error("EBUSY"));
    const res = await call(s.port, "/orchestrate/todo-details", {
      workspace: "JARVIS",
      task: "Fix the ring",
    });
    expect(res.status).toBe(500);
    s.close();
  });

  // watch's timeout_seconds arrives from the wire, unlike orchestrator.watch's
  // own callers — this is where hostile/malformed input first gets parsed, so
  // these assert what the route forwards, not the orchestrator's own clamping
  // (already covered by orchestrate.test.ts). vi.spyOn reads the raw argument,
  // bypassing stubOrchestrator's own Number(timeoutSeconds) normalization.
  describe("timeout_seconds parsing", () => {
    it("forwards a value far above the cap uncapped — clamping is the orchestrator's job", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", { timeout_seconds: 1000 });
      expect(spy.mock.calls[0][0]).toBe(1000);
      s.close();
    });

    it("forwards zero as-is", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", { timeout_seconds: 0 });
      expect(spy.mock.calls[0][0]).toBe(0);
      s.close();
    });

    it("forwards a negative value as-is", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", { timeout_seconds: -5 });
      expect(spy.mock.calls[0][0]).toBe(-5);
      s.close();
    });

    it("forwards undefined, never NaN, for a non-numeric string", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", { timeout_seconds: "soon" });
      expect(spy.mock.calls[0][0]).toBeUndefined();
      s.close();
    });

    it("forwards undefined, never NaN, for an object value", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", {
        timeout_seconds: { not: "a number" },
      });
      expect(spy.mock.calls[0][0]).toBeUndefined();
      s.close();
    });

    it("forwards undefined, never NaN, for an explicit null", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", { timeout_seconds: null });
      expect(spy.mock.calls[0][0]).toBeUndefined();
      s.close();
    });

    it("forwards undefined when the field is absent entirely", async () => {
      const s = await start(() => {
        /* no-op */
      });
      const spy = vi.spyOn(s.orch, "watch");
      await call(s.port, "/orchestrate/watch", {});
      expect(spy.mock.calls[0][0]).toBeUndefined();
      s.close();
    });
  });
});

describe("the ask channel", () => {
  it("pushes a prompt on PreToolUse and an empty one on PostToolUse", async () => {
    const seen: Array<unknown> = [];
    const server = startListener(
      0,
      () => {
        /* no-op */
      },
      () => {
        /* no-op */
      },
      () => workspaces,
      stubOrchestrator(),
      (p) => seen.push(p),
    );
    await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port;
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PreToolUse",
      tool_name: "AskUserQuestion",
      tool_input: {
        questions: [{ question: "Which?", header: "H", options: [] }],
      },
    });
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_response: {},
    });
    server.close();
    expect(seen).toHaveLength(2);
    expect((seen[0] as { questions: unknown[] }).questions).toHaveLength(1);
    // the clear names its own workspace, so answering one question in a fleet
    // cannot close another workspace's open panel
    const clear = seen[1] as { questions: unknown[]; workspaceId: string };
    expect(clear.questions).toHaveLength(0);
    expect(clear.workspaceId).toBe(workspaces[0].id);
  });

  it("never calls onAsk for an unrelated event", async () => {
    const seen: Array<unknown> = [];
    const server = startListener(
      0,
      () => {
        /* no-op */
      },
      () => {
        /* no-op */
      },
      () => workspaces,
      stubOrchestrator(),
      (p) => seen.push(p),
    );
    await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port;
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PreCompact",
    });
    server.close();
    expect(seen).toHaveLength(0);
  });
});

describe("/orchestrate/launch", () => {
  const call = (port: number, body: string, headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${port}/orchestrate/launch`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  it("forwards the workspace name and answers the result", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, JSON.stringify({ workspace: "AeroGraph" }), {
      "x-jarvis": "1",
    });
    expect(await res.json()).toEqual({ ok: true, session: "1" });
    expect(s.orch.launches).toEqual([["AeroGraph", undefined]]);
    s.close();
  });

  it("forwards a label", async () => {
    const s = await start(() => {
      /* no-op */
    });
    await call(
      s.port,
      JSON.stringify({ workspace: "Obsidian-vault", label: "AeroGraph" }),
      { "x-jarvis": "1" },
    );
    expect(s.orch.launches).toEqual([["Obsidian-vault", "AeroGraph"]]);
    s.close();
  });

  it("forwards resume only when it is true", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const body = (resume: unknown) =>
      JSON.stringify({ workspace: "AeroGraph", label: "main", resume });
    await call(s.port, body(true), { "x-jarvis": "1" });
    await call(s.port, body("yes"), { "x-jarvis": "1" });
    expect(s.orch.resumes).toEqual([true, false]);
    s.close();
  });

  it("passes agent codex through and drops any other value", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const agent of ["codex", "claude", "CODEX", null]) {
      await call(s.port, JSON.stringify({ workspace: "AeroGraph", agent }), {
        "x-jarvis": "1",
      });
    }
    expect(s.orch.agents).toEqual(["codex", undefined, undefined, undefined]);
    s.close();
  });

  it("passes agent antigravity through and drops an unknown agent", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const agent of ["antigravity", "gemini"]) {
      await call(s.port, JSON.stringify({ workspace: "AeroGraph", agent }), {
        "x-jarvis": "1",
      });
    }
    expect(s.orch.agents).toEqual(["antigravity", undefined]);
    s.close();
  });

  it("forwards a model string and drops a non-string one", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const model of ["sonnet", 5]) {
      await call(s.port, JSON.stringify({ workspace: "AeroGraph", model }), {
        "x-jarvis": "1",
      });
    }
    expect(s.orch.models).toEqual(["sonnet", undefined]);
    s.close();
  });

  it("forwards a prompt and drops a non-string one", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const prompt of ["do x", 7, null]) {
      await call(s.port, JSON.stringify({ workspace: "AeroGraph", prompt }), {
        "x-jarvis": "1",
      });
    }
    expect(s.orch.prompts).toEqual(["do x", undefined, undefined]);
    s.close();
  });

  it("needs the x-jarvis header like every orchestrate route", async () => {
    const s = await start(() => {
      /* no-op */
    });
    await call(s.port, JSON.stringify({ workspace: "AeroGraph" }), {});
    expect(s.orch.launches).toEqual([]);
    s.close();
  });

  it("a malformed body is an error result, not a launch", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "{not json", { "x-jarvis": "1" });
    expect((await res.json()).ok).toBe(false);
    expect(s.orch.launches).toEqual([]);
    s.close();
  });
});

describe("/orchestrate/trust", () => {
  const call = (port: number, body: unknown, headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${port}/orchestrate/trust`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });

  it("forwards the workspace and the answer", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(
      s.port,
      { workspace: "New", accept: true },
      { "x-jarvis": "1" },
    );
    expect(await res.json()).toEqual({ ok: true });
    expect(s.orch.trusts).toEqual([["New", true, undefined]]);
    s.close();
  });

  it("forwards the session", async () => {
    const s = await start(() => {
      /* no-op */
    });
    await call(
      s.port,
      { workspace: "New", accept: true, session: "1" },
      { "x-jarvis": "1" },
    );
    expect(s.orch.trusts).toEqual([["New", true, "1"]]);
    s.close();
  });

  it("forwards codex or antigravity as the agent, and nothing else", async () => {
    const s = await start(() => {
      /* no-op */
    });
    for (const agent of ["antigravity", "codex", "claude", 7])
      await call(
        s.port,
        { workspace: "New", accept: true, agent },
        { "x-jarvis": "1" },
      );
    expect(s.orch.trustAgents).toEqual([
      "antigravity",
      "codex",
      undefined,
      undefined,
    ]);
    s.close();
  });

  it("refuses an accept that is not a boolean and answers nothing", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(
      s.port,
      { workspace: "New", accept: "yes" },
      { "x-jarvis": "1" },
    );
    expect((await res.json()).ok).toBe(false);
    expect(s.orch.trusts).toEqual([]);
    s.close();
  });

  it("needs the x-jarvis header", async () => {
    const s = await start(() => {
      /* no-op */
    });
    await call(s.port, { workspace: "New", accept: true }, {});
    expect(s.orch.trusts).toEqual([]);
    s.close();
  });
});

describe("/orchestrate/close", () => {
  const call = (port: number, body: string, headers: Record<string, string>) =>
    fetch(`http://127.0.0.1:${port}/orchestrate/close`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  it("forwards the workspace and session and answers the result", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(
      s.port,
      JSON.stringify({ workspace: "AeroGraph", session: "1" }),
      { "x-jarvis": "1" },
    );
    expect(await res.json()).toEqual({
      ok: true,
      kept: "D:\\a\\.worktrees\\1",
    });
    expect(s.orch.closes).toEqual([["AeroGraph", "1"]]);
    s.close();
  });

  it("needs the x-jarvis header", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(
      s.port,
      JSON.stringify({ workspace: "AeroGraph", session: "1" }),
      {},
    );
    expect(res.status).toBe(403);
    expect(s.orch.closes).toEqual([]);
    s.close();
  });

  it("a malformed body is an error result, not a close", async () => {
    const s = await start(() => {
      /* no-op */
    });
    const res = await call(s.port, "{not json", { "x-jarvis": "1" });
    expect((await res.json()).ok).toBe(false);
    expect(s.orch.closes).toEqual([]);
    s.close();
  });
});

describe("statusline route", () => {
  async function startWithStatusLine(
    onStatusLine: (key: string, raw: Record<string, unknown>) => void,
  ) {
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      undefined,
      onStatusLine,
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, close: () => server.close() };
  }
  const postStatus = (port: number, body: unknown, type = "application/json") =>
    fetch(`http://127.0.0.1:${port}/statusline`, {
      method: "POST",
      headers: { "Content-Type": type },
      body: JSON.stringify(body),
    });

  it("statusline route passes the session key and body", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const { port, close } = await startWithStatusLine((k, r) =>
      calls.push([k, r]),
    );
    const res = await postStatus(port, {
      model: { display_name: "Opus" },
      jarvis_session: "s1",
    });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][0]).toBe("s1");
    expect(calls[0][1].model).toEqual({ display_name: "Opus" });
    await postStatus(port, { model: {} }); // no key: ignored
    await new Promise((r) => setTimeout(r, 50));
    expect(calls).toHaveLength(1);
    close();
  });

  it("statusline route refuses a non-JSON content type with 415", async () => {
    const calls: unknown[] = [];
    const { port, close } = await startWithStatusLine((k) => calls.push(k));
    const res = await postStatus(port, { jarvis_session: "s1" }, "text/plain");
    expect(res.status).toBe(415);
    expect(calls).toHaveLength(0);
    close();
  });
});

describe("SessionStart on /event", () => {
  it("hands the new transcript to onSessionStart and reports no status", async () => {
    const started: unknown[] = [];
    const statuses: unknown[] = [];
    const server = startListener(
      0,
      () => undefined,
      (s) => statuses.push(s),
      () => workspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      (s) => started.push(s),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    await post(port, {
      hook_event_name: "SessionStart",
      session_id: "s-new",
      cwd: "D:\\vault",
      transcript_path: "C:/t/s-new.jsonl",
      source: "resume",
    });
    await vi.waitFor(() => expect(started).toHaveLength(1));
    expect(started[0]).toEqual({
      sessionKey: workspaces[0].id,
      transcriptPath: "C:/t/s-new.jsonl",
      fromApp: false,
    });
    expect(statuses).toEqual([]);
    server.close();
  });
});

describe("the auto-answer reply", () => {
  const readEvent = {
    session_id: "s1",
    cwd: "D:\\vault",
    hook_event_name: "PreToolUse",
    tool_name: "Read",
    tool_input: { file_path: "D:\\vault\\notes\\beta.md" },
  };
  const askEvent = {
    session_id: "s1",
    cwd: "D:\\vault",
    hook_event_name: "PreToolUse",
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [{ question: "Which?", header: "H", options: [] }],
    },
  };

  async function startWith(autoAnswer: (raw: unknown) => unknown) {
    const events: ToolEvent[] = [];
    const statuses: StatusEvent[] = [];
    const asks: unknown[] = [];
    const server = startListener(
      0,
      (e) => events.push(e),
      (s) => statuses.push(s),
      () => workspaces,
      stubOrchestrator(),
      (p) => asks.push(p),
      undefined,
      undefined,
      autoAnswer,
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, events, statuses, asks, close: () => server.close() };
  }

  it("replies with the hook output when autoAnswer answers", async () => {
    const answer = { hookSpecificOutput: { permissionDecision: "allow" } };
    const s = await startWith(() => answer);
    const res = await post(s.port, readEvent);
    expect(JSON.parse(await res.text())).toEqual(answer);
    await vi.waitFor(() => expect(s.events).toHaveLength(1));
    expect(s.statuses).toHaveLength(1);
    expect(s.asks).toEqual([]);
    s.close();
  });

  it("an answered AskUserQuestion still reaches onStatus and onAsk", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, askEvent);
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect(s.statuses).toHaveLength(1);
    expect(s.statuses[0]).toMatchObject({ kind: "asking" });
    expect((s.asks[0] as { questions: unknown[] }).questions).toHaveLength(1);
    s.close();
  });

  it("marks an answered AskUserQuestion as offered", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, askEvent);
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect((s.asks[0] as { offered?: true }).offered).toBe(true);
    s.close();
  });

  it("marks the status of an answered AskUserQuestion as offered", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, askEvent);
    await vi.waitFor(() => expect(s.statuses).toHaveLength(1));
    expect(s.statuses[0]).toMatchObject({ kind: "asking", offered: true });
    s.close();
  });

  it("leaves the status of an unanswered ask and of an answered tool unmarked", async () => {
    const open = await startWith(() => null);
    await post(open.port, askEvent);
    await vi.waitFor(() => expect(open.statuses).toHaveLength(1));
    expect(open.statuses[0]).not.toHaveProperty("offered");
    open.close();

    const refused = await startWith(() => ({ a: 1 }));
    await post(refused.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PreToolUse",
      tool_name: "Edit",
      tool_input: { file_path: "D:\\vault\\a.md" },
    });
    await vi.waitFor(() => expect(refused.statuses).toHaveLength(1));
    expect(refused.statuses[0]).not.toHaveProperty("offered");
    refused.close();
  });

  it("leaves an unanswered ask and the clear unmarked", async () => {
    const s = await startWith(() => null);
    await post(s.port, askEvent);
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect((s.asks[0] as { offered?: true }).offered).toBeUndefined();
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_response: { answers: { "Which?": "A" } },
    });
    await vi.waitFor(() => expect(s.asks).toHaveLength(2));
    expect((s.asks[1] as { offered?: true }).offered).toBeUndefined();
    s.close();
  });

  it("does not mark the clear when the PostToolUse is answered", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_response: { answers: { "Which?": "A" } },
    });
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect((s.asks[0] as { offered?: true }).offered).toBeUndefined();
    s.close();
  });

  it("never marks a text question", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Which one?\n\n1. Fast\n2. Safe",
    });
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect((s.asks[0] as { source: string }).source).toBe("text");
    expect((s.asks[0] as { offered?: true }).offered).toBeUndefined();
    s.close();
  });

  it("clears the panel when a Stop carries no question", async () => {
    const s = await startWith(() => ({ a: 1 }));
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Done.",
    });
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect(s.asks[0]).toMatchObject({ source: "text", questions: [] });
    s.close();
  });

  it("replies empty when autoAnswer gives null", async () => {
    const s = await startWith(() => null);
    const res = await post(s.port, askEvent);
    expect(await res.text()).toBe("");
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect(s.statuses).toHaveLength(1);
    s.close();
  });

  it("replies empty on a body that is not JSON", async () => {
    const autoAnswer = vi.fn(() => ({ a: 1 }));
    const s = await startWith(autoAnswer);
    const res = await postRaw(s.port, "{not json");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(autoAnswer).not.toHaveBeenCalled();
    s.close();
  });

  it("a throwing autoAnswer replies empty", async () => {
    const s = await startWith(() => {
      throw new Error("boom");
    });
    const res = await post(s.port, askEvent);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    await vi.waitFor(() => expect(s.statuses).toHaveLength(1));
    s.close();
  });

  it("a PostToolUse after an answer still reaches onStatus and onAsk", async () => {
    const s = await startWith(() => null);
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PostToolUse",
      tool_name: "AskUserQuestion",
      tool_response: { answers: { "Which?": "A" } },
    });
    await vi.waitFor(() => expect(s.asks).toHaveLength(1));
    expect(s.statuses).toHaveLength(1);
    s.close();
  });

  it("pushes a plain-text question on a Stop that ends on one", async () => {
    const seen: Array<unknown> = [];
    const server = startListener(
      0,
      () => {
        /* no-op */
      },
      () => {
        /* no-op */
      },
      () => workspaces,
      stubOrchestrator(),
      (p) => seen.push(p),
    );
    await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port;
    await post(port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Which one?\n\n1. Fast\n2. Safe",
    });
    server.close();
    expect(seen).toHaveLength(1);
    expect((seen[0] as { source: string }).source).toBe("text");
  });

  async function startTextSink() {
    const asks: Array<{ questions: unknown[] }> = [];
    const texts: Array<{ p: unknown; reply: string }> = [];
    const server = startListener(
      0,
      () => {
        /* no-op */
      },
      () => {
        /* no-op */
      },
      () => workspaces,
      stubOrchestrator(),
      (p) => asks.push(p),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (p, reply) => texts.push({ p, reply }),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, asks, texts, close: () => server.close() };
  }

  it("hands a plain-text question to onTextQuestion and not onAsk", async () => {
    const s = await startTextSink();
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Which one?\n\n1. Fast\n2. Safe",
    });
    s.close();
    expect(s.asks).toHaveLength(0);
    expect(s.texts).toHaveLength(1);
    expect(s.texts[0].reply).toBe("Which one?\n\n1. Fast\n2. Safe");
    expect((s.texts[0].p as { source: string }).source).toBe("text");
  });

  it("still sends a text clear to onAsk when onTextQuestion exists", async () => {
    const s = await startTextSink();
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Done.",
    });
    s.close();
    expect(s.texts).toHaveLength(0);
    expect(s.asks).toHaveLength(1);
    expect(s.asks[0]).toMatchObject({ source: "text", questions: [] });
  });

  it("still reports status when the text mapper throws", async () => {
    const spy = vi
      .spyOn(textQuestion, "mapTextQuestion")
      .mockImplementation(() => {
        throw new Error("boom");
      });
    const statuses: unknown[] = [];
    const s = await start(
      () => {
        /* no-op */
      },
      (e) => statuses.push(e),
    );
    await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "Stop",
      last_assistant_message: "Which one?\n\n1. Fast\n2. Safe",
    });
    s.close();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    expect(statuses).toHaveLength(1);
  });
});

describe("the Haiku rewrite hand-off", () => {
  const question = "Which one?\n\n1. Fast\n2. Safe";
  const stop = (message: string) => ({
    session_id: "s1",
    cwd: "D:\\vault",
    hook_event_name: "Stop",
    last_assistant_message: message,
  });
  const sinks = () => {
    const asks: unknown[] = [];
    const textQuestions: Array<[unknown, string]> = [];
    return {
      asks,
      textQuestions,
      onEvent: () => undefined,
      onStatus: () => undefined,
      onAsk: (p: unknown) => asks.push(p),
      onTextQuestion: (p: unknown, reply: string) =>
        textQuestions.push([p, reply]),
      getWorkspaces: () => workspaces,
    };
  };

  it("a Stop with a plain-text question calls onTextQuestion with the prompt and last_assistant_message", async () => {
    const textQuestions: Array<[unknown, string]> = [];
    const asks: unknown[] = [];
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      (p) => asks.push(p),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (p, reply) => textQuestions.push([p, reply]),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    await post(port, stop(question));
    await vi.waitFor(() => expect(textQuestions).toHaveLength(1));
    server.close();
    expect(asks).toHaveLength(0);
    expect(textQuestions[0][0]).toMatchObject({ source: "text" });
    expect(textQuestions[0][1]).toBe(question);
  });

  it("a Stop that ends on a statement does not call onTextQuestion", () => {
    const s = sinks();
    runMappers(stop("Done."), s, { askPanel: true, offered: false });
    expect(s.asks).toHaveLength(1);
    expect(s.textQuestions).toEqual([]);
  });

  it("onTextQuestion is not called when askPanel is false", () => {
    const s = sinks();
    runMappers(stop(question), s, { askPanel: false, offered: false });
    expect(s.textQuestions).toEqual([]);
  });
});

describe("startListener with an agent tag", () => {
  const codexRead = {
    ...(JSON.parse(
      readFileSync("tests/fixtures/codex/pre-bash-read.json", "utf8"),
    ) as Record<string, unknown>),
    cwd: "D:\\vault",
    jarvis_session: workspaces[0].id,
    jarvis_agent: "codex",
  };
  const codexStop = {
    ...(JSON.parse(
      readFileSync("tests/fixtures/codex/stop.json", "utf8"),
    ) as Record<string, unknown>),
    cwd: "D:\\vault",
    jarvis_session: workspaces[0].id,
    jarvis_agent: "codex",
    last_assistant_message: "Which one?\n\n1. Fast\n2. Safe",
  };

  async function startTagged(autoAnswer?: (raw: unknown) => unknown) {
    const events: ToolEvent[] = [];
    const statuses: StatusEvent[] = [];
    const asks: unknown[] = [];
    const hooks: Array<[string, string]> = [];
    const server = startListener(
      0,
      (e) => events.push(e),
      (s) => statuses.push(s),
      () => workspaces,
      stubOrchestrator(),
      (p) => asks.push(p),
      undefined,
      undefined,
      autoAnswer,
      (key, name) => hooks.push([key, name]),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, events, statuses, asks, hooks, close: () => server.close() };
  }

  it("maps a Codex shell read to a read event", async () => {
    const s = await startTagged();
    await post(s.port, codexRead);
    await vi.waitFor(() => expect(s.events).toHaveLength(1));
    s.close();
    expect(s.events[0]).toMatchObject({ tool: "Read", nodeIds: ["README"] });
  });

  it("reports a Codex Stop that ends on a question without opening a panel", async () => {
    const s = await startTagged();
    await post(s.port, codexStop);
    await vi.waitFor(() => expect(s.statuses).toHaveLength(1));
    s.close();
    expect(s.asks).toHaveLength(0);
  });

  it("opens the panel for the same Stop without an agent tag", async () => {
    const s = await startTagged();
    const claudeStop: Record<string, unknown> = { ...codexStop };
    delete claudeStop.jarvis_agent;
    await post(s.port, claudeStop);
    await vi.waitFor(() => expect(s.statuses).toHaveLength(1));
    s.close();
    expect(s.asks).toHaveLength(1);
  });

  it("never asks autoAnswer about a Codex body", async () => {
    const autoAnswer = vi.fn(() => ({ a: 1 }));
    const s = await startTagged(autoAnswer);
    const res = await post(s.port, codexRead);
    expect(await res.text()).toBe("");
    s.close();
    expect(autoAnswer).not.toHaveBeenCalled();
  });

  it("asks autoAnswer about a body tagged claude, as about an untagged one", async () => {
    const answer = { hookSpecificOutput: { permissionDecision: "allow" } };
    const autoAnswer = vi.fn(() => answer);
    const s = await startTagged(autoAnswer);
    const res = await post(s.port, {
      session_id: "s1",
      cwd: "D:\\vault",
      hook_event_name: "PreToolUse",
      tool_name: "Read",
      tool_input: { file_path: "D:\\vault\\notes\\beta.md" },
      jarvis_agent: "claude",
    });
    expect(JSON.parse(await res.text())).toEqual(answer);
    s.close();
    expect(autoAnswer).toHaveBeenCalledTimes(1);
  });

  const agyBody = (commandLine: string) => ({
    hookEventName: "PreToolUse",
    toolCall: { name: "run_command", args: { CommandLine: commandLine } },
    cwd: "D:\\vault",
    jarvis_session: workspaces[0].id,
    jarvis_agent: "antigravity",
  });

  it("answers an antigravity event with autoAnswer's reply", async () => {
    const answer = { decision: "allow" };
    const s = await startTagged(() => answer);
    const res = await post(s.port, agyBody("Get-ChildItem"));
    expect(JSON.parse(await res.text())).toEqual(answer);
    s.close();
  });

  it("does not map a denied antigravity event", async () => {
    const s = await startTagged(() => ({ decision: "deny", reason: "x" }));
    const res = await post(s.port, agyBody("Select-String foo"));
    expect(JSON.parse(await res.text())).toEqual({
      decision: "deny",
      reason: "x",
    });
    await new Promise((r) => setTimeout(r, 100));
    s.close();
    expect(s.events).toHaveLength(0);
    expect(s.statuses).toHaveLength(0);
  });

  it("opens the panel for the same Stop tagged claude", async () => {
    const s = await startTagged();
    await post(s.port, { ...codexStop, jarvis_agent: "claude" });
    await vi.waitFor(() => expect(s.statuses).toHaveLength(1));
    s.close();
    expect(s.asks).toHaveLength(1);
    expect((s.asks[0] as { source: string }).source).toBe("text");
  });

  it("hands onHook the session key and the event name", async () => {
    const s = await startTagged();
    await post(s.port, codexRead);
    await vi.waitFor(() => expect(s.hooks).toHaveLength(1));
    s.close();
    expect(s.hooks[0]).toEqual([workspaces[0].id, "PreToolUse"]);
  });

  it("maps nothing for a JSON body that is not an object", async () => {
    const s = await startTagged();
    const res = await postRaw(s.port, "[1,2]");
    expect(res.status).toBe(200);
    await postRaw(s.port, "null");
    s.close();
    expect(s.events).toHaveLength(0);
    expect(s.statuses).toHaveLength(0);
    expect(s.hooks).toHaveLength(0);
  });
});

describe("startListener with an adapter's optional members", () => {
  const key = workspaces[0].id;
  const realAgentById = agents.agentById;

  async function startStubbed(
    members: Partial<AgentAdapter>,
    getWorkspaces: () => Workspace[] = () => workspaces,
  ) {
    const normalized: Array<Record<string, unknown>> = [];
    const stub: AgentAdapter = {
      id: "antigravity",
      features: {
        askPanel: false,
        permissionCard: false,
        statusLine: false,
        slashList: false,
        trustCheck: false,
        resume: false,
      },
      command: () => Promise.resolve(null),
      prepare: () => Promise.resolve(true),
      normalize: (raw) => {
        normalized.push(raw);
        return [];
      },
      ...members,
    };
    const spy = vi
      .spyOn(agents, "agentById")
      .mockImplementation((id) => (id === "stub" ? stub : realAgentById(id)));
    const hooks: Array<[string, string]> = [];
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      getWorkspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      (sessionKey, name) => hooks.push([sessionKey, name]),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return {
      port,
      hooks,
      normalized,
      close: () => {
        server.close();
        spy.mockRestore();
      },
    };
  }

  it("notes the gate with the name gateEvent gives a body that has none", async () => {
    const s = await startStubbed({ gateEvent: () => "UserPromptSubmit" });
    await post(s.port, { jarvis_agent: "stub", jarvis_session: key });
    await vi.waitFor(() => expect(s.hooks).toHaveLength(1));
    s.close();
    expect(s.hooks[0]).toEqual([key, "UserPromptSubmit"]);
  });

  it("hands normalize what enrich added", async () => {
    const s = await startStubbed({
      enrich: (raw) => Promise.resolve({ ...raw, extra: 1 }),
    });
    await post(s.port, { jarvis_agent: "stub", step: 4 });
    await vi.waitFor(() => expect(s.normalized).toHaveLength(1));
    s.close();
    expect(s.normalized[0]).toEqual({
      jarvis_agent: "stub",
      step: 4,
      extra: 1,
    });
  });

  it("normalizes the original body when enrich rejects", async () => {
    const s = await startStubbed({
      enrich: () => Promise.reject(new Error("no transcript")),
    });
    await post(s.port, { jarvis_agent: "stub", step: 4 });
    await vi.waitFor(() => expect(s.normalized).toHaveLength(1));
    s.close();
    expect(s.normalized[0]).toEqual({ jarvis_agent: "stub", step: 4 });
  });

  it("keeps a throwing sink after enrich from rejecting unhandled", async () => {
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    try {
      const normalized: Array<Record<string, unknown>> = [];
      const s = await startStubbed(
        {
          enrich: (raw) => Promise.resolve(raw),
          normalize: (raw) => {
            normalized.push(raw);
            return [{ hook_event_name: "Stop" }];
          },
        },
        () => {
          throw new Error("no workspaces");
        },
      );
      await post(s.port, { jarvis_agent: "stub" });
      await vi.waitFor(() => expect(normalized).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 20));
      s.close();
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onRejection);
    }
  });

  it("replies before enrich resolves", async () => {
    let finish: (raw: Record<string, unknown>) => void = () => undefined;
    const s = await startStubbed({
      enrich: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    const res = await post(s.port, { jarvis_agent: "stub" });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
    expect(s.normalized).toHaveLength(0);
    finish({ jarvis_agent: "stub", extra: 1 });
    await vi.waitFor(() => expect(s.normalized).toHaveLength(1));
    s.close();
    expect(s.normalized[0]).toEqual({ jarvis_agent: "stub", extra: 1 });
  });

  it("notes the gate for a Codex body with its raw hook_event_name", async () => {
    const s = await startStubbed({ gateEvent: () => "UserPromptSubmit" });
    await post(s.port, {
      hook_event_name: "Stop",
      cwd: "D:\vault",
      jarvis_session: key,
      jarvis_agent: "codex",
    });
    await vi.waitFor(() => expect(s.hooks).toHaveLength(1));
    s.close();
    expect(s.hooks[0]).toEqual([key, "Stop"]);
  });
});

describe("startListener with a real Antigravity Stop", () => {
  const demo = buildWorkspaces("D:\\vault", [
    { name: "demo", path: "D:\\work\\demo" },
  ]);
  const realAgentById = agents.agentById;
  const stopBody = JSON.parse(
    readFileSync(
      path.join(__dirname, "..", "fixtures", "antigravity", "stop-real.json"),
      "utf8",
    ),
  ) as Record<string, unknown>;

  // The transcript lives under a temp home, so the real enrich reads it.
  async function idleStatusesOf(
    answer: string,
    fields: Record<string, unknown> = {},
  ) {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), "agy-home-"));
    const logs = path.join(
      home,
      ".gemini",
      "antigravity-cli",
      "brain",
      String(stopBody.conversationId),
      ".system_generated",
      "logs",
    );
    await fs.mkdir(logs, { recursive: true });
    const transcriptPath = path.join(logs, "transcript_full.jsonl");
    await fs.writeFile(
      transcriptPath,
      [
        { type: "USER_INPUT", content: "<USER_REQUEST>x</USER_REQUEST>" },
        { type: "PLANNER_RESPONSE", content: answer },
      ]
        .map((line) => JSON.stringify(line))
        .join("\n") + "\n",
    );
    const adapter = createAntigravityAdapter({
      locate: () => Promise.resolve(null),
      enrich: createAntigravityEnrich(home),
    });
    const spy = vi
      .spyOn(agents, "agentById")
      .mockImplementation((id) =>
        id === "antigravity" ? adapter : realAgentById(id),
      );
    const statuses: StatusEvent[] = [];
    const server = startListener(
      0,
      () => undefined,
      (s) => statuses.push(s),
      () => demo,
      stubOrchestrator(),
    );
    try {
      await new Promise((r) => server.once("listening", r));
      const { port } = server.address() as AddressInfo;
      await post(port, { ...stopBody, transcriptPath, ...fields });
      await vi.waitFor(() =>
        expect(statuses.some((s) => s.kind === "idle")).toBe(true),
      );
      return statuses.filter((s) => s.kind === "idle");
    } finally {
      server.close();
      spy.mockRestore();
      await fs.rm(home, { recursive: true, force: true });
    }
  }

  it("ends the tab's turn as finished with the transcript's answer", async () => {
    expect(await idleStatusesOf("pong")).toEqual([
      expect.objectContaining({
        sessionKey: "d:/work/demo#agy",
        ended: "finished",
        message: "pong",
      }),
    ]);
  });

  it("ends it as a question when the answer asks one", async () => {
    expect(await idleStatusesOf("Hello! How can I help you today?")).toEqual([
      expect.objectContaining({ ended: "question" }),
    ]);
  });

  it("ends it as failed on an error, and with no finish when cancelled", async () => {
    expect(await idleStatusesOf("pong", { error: "boom" })).toEqual([
      expect.objectContaining({
        sessionKey: "d:/work/demo#agy",
        ended: "failed",
      }),
    ]);
    const [cancelled] = await idleStatusesOf("pong", {
      terminationReason: "USER_CANCELED",
    });
    expect(cancelled.sessionKey).toBe("d:/work/demo#agy");
    expect(cancelled.ended).toBeUndefined();
    expect(cancelled.message).toBeUndefined();
  });
});

describe("startListener with a usage limit check at an Antigravity Stop", () => {
  const demo = buildWorkspaces("D:\\vault", [
    { name: "demo", path: "D:\\work\\demo" },
  ]);
  const key = "d:/work/demo#agy";
  const realAgentById = agents.agentById;
  const stop = {
    hookEventName: "Stop",
    terminationReason: "NO_TOOL_CALL",
    error: "",
    conversationId: "c1",
    cwd: "D:\\work\\demo",
    jarvis_session: key,
    jarvis_agent: "antigravity",
  };

  async function firstStatusOf(
    body: Record<string, unknown>,
    limitAtStop: (sessionKey: string) => Promise<string | null>,
  ): Promise<StatusEvent> {
    const adapter = createAntigravityAdapter({
      locate: () => Promise.resolve(null),
      enrich: (raw) =>
        Promise.resolve({ ...raw, lastAssistantMessage: "pong" }),
    });
    const spy = vi
      .spyOn(agents, "agentById")
      .mockImplementation((id) =>
        id === "antigravity" ? adapter : realAgentById(id),
      );
    const statuses: StatusEvent[] = [];
    const server = startListener(
      0,
      () => undefined,
      (s) => statuses.push(s),
      () => demo,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      limitAtStop,
    );
    try {
      await new Promise((r) => server.once("listening", r));
      const { port } = server.address() as AddressInfo;
      await post(port, body);
      await vi.waitFor(() => expect(statuses).toHaveLength(1));
      return statuses[0];
    } finally {
      server.close();
      spy.mockRestore();
    }
  }

  it("turns an Antigravity Stop into the limit found in its log", async () => {
    const limitAtStop = vi.fn(() => Promise.resolve("usage_limit: 4:32 PM"));
    expect(await firstStatusOf(stop, limitAtStop)).toMatchObject({
      sessionKey: key,
      ended: "failed",
      error: "usage_limit: 4:32 PM",
    });
    expect(limitAtStop).toHaveBeenCalledExactlyOnceWith(key);
  });

  it("leaves the Stop alone when no limit is found", async () => {
    const limitAtStop = vi.fn(() => Promise.resolve(null));
    const status = await firstStatusOf(stop, limitAtStop);
    expect(limitAtStop).toHaveBeenCalledOnce();
    expect(status).toMatchObject({ ended: "finished", message: "pong" });
    expect(status.error).toBeUndefined();
  });

  it("does not look for a cancelled Stop or another event", async () => {
    const limitAtStop = vi.fn(() => Promise.resolve("usage_limit"));
    const cancelled = await firstStatusOf(
      { ...stop, terminationReason: "USER_CANCELED" },
      limitAtStop,
    );
    expect(cancelled.ended).toBeUndefined();
    const tool = await firstStatusOf(
      {
        ...stop,
        hookEventName: "PreToolUse",
        toolCall: { name: "run_command", args: { CommandLine: "npm test" } },
      },
      limitAtStop,
    );
    expect(tool.kind).toBe("working");
    expect(limitAtStop).not.toHaveBeenCalled();
  });

  it("maps the Stop as it came when the check rejects", async () => {
    const limitAtStop = vi.fn(() => Promise.reject(new Error("no log")));
    const status = await firstStatusOf(stop, limitAtStop);
    expect(limitAtStop).toHaveBeenCalledOnce();
    expect(status).toMatchObject({ ended: "finished", message: "pong" });
  });
});

describe("/peer routes", () => {
  const PARENT = "d:/aero#first";

  function peerStub() {
    return {
      opens: [] as Array<[string, string, string, string, string]>,
      waits: [] as Array<[string, string, number | undefined]>,
      closes: [] as Array<[string, string]>,
      trusts: [] as Array<[string, string, boolean]>,
      signal: undefined as AbortSignal | undefined,
      canOpenPeers: (key: string) => key === PARENT,
      trust(caller: string, agent: "antigravity", accept: boolean) {
        this.trusts.push([caller, agent, accept]);
        return Promise.resolve({ ok: true });
      },
      open(
        parent: string,
        agent: string,
        label: string,
        prompt: string,
        role: string,
      ) {
        this.opens.push([parent, agent, label, prompt, role]);
        return Promise.resolve({ ok: true, peer: `${PARENT}-review-claude` });
      },
      wait(
        parent: string,
        peer: string,
        secs: number | undefined,
        signal: AbortSignal,
      ): Promise<unknown> {
        this.waits.push([parent, peer, secs]);
        this.signal = signal;
        return Promise.resolve({ message: "LGTM", ended: "finished" });
      },
      close(parent: string, peer: string) {
        this.closes.push([parent, peer]);
        return Promise.resolve({ ok: true });
      },
    };
  }

  async function startPeers() {
    const peers = peerStub();
    const tokenKeys: Record<string, string> = {
      "tok-parent": PARENT,
      "tok-other": "d:/aero#other",
    };
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      peers,
      undefined,
      undefined,
      undefined,
      (token) => tokenKeys[token],
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, peers, close: () => server.close() };
  }

  const call = (
    port: number,
    route: string,
    body: unknown,
    headers: Record<string, string> = {
      "x-jarvis": "1",
      "x-jarvis-session": PARENT,
    },
    signal?: AbortSignal,
  ) =>
    fetch(`http://127.0.0.1:${port}${route}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });

  it("refuses a missing, unknown or main-agent session header with 403", async () => {
    const s = await startPeers();
    const body = { agent: "claude", label: "", prompt: "p" };
    const missing = await call(s.port, "/peer/open", body, { "x-jarvis": "1" });
    const unknown = await call(s.port, "/peer/open", body, {
      "x-jarvis": "1",
      "x-jarvis-session": "d:/aero#nope",
    });
    const main = await call(s.port, "/peer/open", body, {
      "x-jarvis": "1",
      "x-jarvis-session": "main-agent",
    });
    const noJarvis = await call(s.port, "/peer/open", body, {
      "x-jarvis-session": PARENT,
    });
    expect([missing, unknown, main, noJarvis].map((r) => r.status)).toEqual([
      403, 403, 403, 403,
    ]);
    expect(s.peers.opens).toEqual([]);
    s.close();
  });

  describe("/peer/trust", () => {
    const withToken = (token?: string) => ({
      "x-jarvis": "1",
      "x-jarvis-session": PARENT,
      ...(token ? { "x-jarvis-token": token } : {}),
    });

    it("hands the caller's key to peers.trust and not to close", async () => {
      const s = await startPeers();
      const res = await call(
        s.port,
        "/peer/trust",
        { agent: "antigravity", accept: true },
        withToken("tok-parent"),
      );
      expect(await res.json()).toEqual({ ok: true });
      expect(s.peers.trusts).toEqual([[PARENT, "antigravity", true]]);
      expect(s.peers.closes).toEqual([]);
      s.close();
    });

    it("refuses a missing token or one of another session with 403", async () => {
      const s = await startPeers();
      const body = { agent: "antigravity", accept: true };
      const missing = await call(s.port, "/peer/trust", body, withToken());
      const other = await call(
        s.port,
        "/peer/trust",
        body,
        withToken("tok-other"),
      );
      const unknown = await call(
        s.port,
        "/peer/trust",
        body,
        withToken("tok-nope"),
      );
      expect([missing, other, unknown].map((r) => r.status)).toEqual([
        403, 403, 403,
      ]);
      expect(s.peers.trusts).toEqual([]);
      s.close();
    });

    it("refuses an agent other than antigravity and a non-boolean accept", async () => {
      const s = await startPeers();
      const agent = await call(
        s.port,
        "/peer/trust",
        { agent: "codex", accept: true },
        withToken("tok-parent"),
      );
      const accept = await call(
        s.port,
        "/peer/trust",
        { agent: "antigravity", accept: "true" },
        withToken("tok-parent"),
      );
      expect(await agent.json()).toMatchObject({ ok: false });
      expect(await accept.json()).toMatchObject({ ok: false });
      expect(s.peers.trusts).toEqual([]);
      s.close();
    });

    it("refuses a session that cannot open peers with 403", async () => {
      const s = await startPeers();
      const res = await call(
        s.port,
        "/peer/trust",
        { agent: "antigravity", accept: true },
        { ...withToken("tok-parent"), "x-jarvis-session": "d:/aero#nope" },
      );
      expect(res.status).toBe(403);
      s.close();
    });
  });

  it("open hands the caller's key to peers.open", async () => {
    const s = await startPeers();
    const res = await call(s.port, "/peer/open", {
      agent: "antigravity",
      label: "x",
      prompt: "Review.",
    });
    expect(await res.json()).toEqual({
      ok: true,
      peer: `${PARENT}-review-claude`,
    });
    expect(s.peers.opens).toEqual([
      [PARENT, "antigravity", "x", "Review.", "review"],
    ]);
    s.close();
  });

  it("open accepts a codex build", async () => {
    const s = await startPeers();
    await call(s.port, "/peer/open", {
      agent: "codex",
      role: "build",
      prompt: "Build.",
    });
    expect(s.peers.opens).toEqual([[PARENT, "codex", "", "Build.", "build"]]);
    s.close();
  });

  it("open refuses an unknown agent or role", async () => {
    const s = await startPeers();
    const agent = await call(s.port, "/peer/open", {
      agent: "gpt",
      prompt: "Review.",
    });
    const role = await call(s.port, "/peer/open", {
      agent: "codex",
      role: "merge",
      prompt: "Review.",
    });
    expect(await agent.json()).toMatchObject({ ok: false });
    expect(await role.json()).toMatchObject({ ok: false });
    expect(s.peers.opens).toEqual([]);
    s.close();
  });

  it("wait forwards the peer and timeout and answers the finish", async () => {
    const s = await startPeers();
    const res = await call(s.port, "/peer/wait", {
      peer: "d:/aero#p",
      timeout_seconds: 30,
    });
    expect(await res.json()).toEqual({ message: "LGTM", ended: "finished" });
    expect(s.peers.waits).toEqual([[PARENT, "d:/aero#p", 30]]);
    s.close();
  });

  it("wait leaves an absent timeout to the peer's role", async () => {
    const s = await startPeers();
    await call(s.port, "/peer/wait", { peer: "d:/aero#p" });
    await call(s.port, "/peer/wait", {
      peer: "d:/aero#p",
      timeout_seconds: null,
    });
    expect(s.peers.waits.map((w) => w[2])).toEqual([undefined, undefined]);
    s.close();
  });

  it("aborts the parked wait when the client hangs up", async () => {
    const s = await startPeers();
    s.peers.wait = function (_p, _peer, _secs, signal) {
      this.signal = signal;
      return new Promise<never>(() => {
        /* parks: the finish never arrives */
      });
    };
    const ctl = new AbortController();
    const hangup = call(
      s.port,
      "/peer/wait",
      { peer: "d:/aero#p" },
      undefined,
      ctl.signal,
    ).catch(() => undefined);
    await vi.waitFor(() => expect(s.peers.signal).toBeDefined());
    expect(s.peers.signal?.aborted).toBe(false);
    ctl.abort();
    await hangup;
    await vi.waitFor(() => expect(s.peers.signal?.aborted).toBe(true));
    s.close();
  });

  it("close hands the caller's key and the peer to peers.close", async () => {
    const s = await startPeers();
    const res = await call(s.port, "/peer/close", { peer: "d:/aero#p" });
    expect(await res.json()).toEqual({ ok: true });
    expect(s.peers.closes).toEqual([[PARENT, "d:/aero#p"]]);
    s.close();
  });
});

describe("the pipeline sink", () => {
  const specSkill = {
    session_id: "s1",
    cwd: "D:\\vault",
    hook_event_name: "PreToolUse",
    tool_name: "Skill",
    tool_input: { skill: "superpowers:brainstorming" },
    jarvis_session: workspaces[0].id,
  };

  it("hands a tagged POSTed hook to onPipeline", async () => {
    const signals: PipelineSignal[] = [];
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (s) => signals.push(s),
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    await post(port, specSkill);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    server.close();
    expect(signals[0]).toMatchObject({ tagged: true });
  });

  it("still maps status when onPipeline throws", () => {
    const statuses: StatusEvent[] = [];
    runMappers(
      {
        ...specSkill,
        tool_name: "Read",
        tool_input: { file_path: "D:\\vault\\notes\\beta.md" },
      },
      {
        onEvent: () => undefined,
        onStatus: (s) => statuses.push(s),
        onPipeline: () => {
          throw new Error("boom");
        },
        getWorkspaces: () => workspaces,
      },
      { askPanel: false, offered: false },
    );
    expect(statuses.length).toBeGreaterThan(0);
  });
});

describe("/todo/propose route", () => {
  type TodoProposeHandler = (
    callerKey: string,
    input: Record<string, unknown>,
  ) => Promise<{ ok: true; id: string } | { ok: false; error: string }>;

  async function startPropose(
    onTodoPropose?: TodoProposeHandler,
    keyOfToken?: (token: string) => string | undefined,
  ) {
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      onTodoPropose,
      keyOfToken,
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, close: () => server.close() };
  }

  const postPropose = (
    port: number,
    body: string,
    headers: Record<string, string> = {},
  ) =>
    fetch(`http://127.0.0.1:${port}/todo/propose`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  it("answers 403 with an empty body without the x-jarvis header", async () => {
    const handler = vi.fn<TodoProposeHandler>(() =>
      Promise.resolve({ ok: true, id: "1" }),
    );
    const s = await startPropose(handler, () => "d:/aero#1");
    const res = await postPropose(s.port, JSON.stringify({ text: "fix it" }), {
      "x-jarvis-token": "tok-1",
    });
    expect(res.status).toBe(403);
    expect(await res.text()).toBe("");
    expect(handler).not.toHaveBeenCalled();
    s.close();
  });

  it.each(["[]", "null", '"x"', "{not json"])(
    "answers malformed request for non-object body %s",
    async (rawBody) => {
      const handler = vi.fn<TodoProposeHandler>(() =>
        Promise.resolve({ ok: true, id: "1" }),
      );
      const s = await startPropose(handler, () => "d:/aero#1");
      const res = await postPropose(s.port, rawBody, {
        "x-jarvis": "1",
        "x-jarvis-token": "tok-1",
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: false,
        error: "malformed request",
      });
      expect(handler).not.toHaveBeenCalled();
      s.close();
    },
  );

  it("answers not a JARVIS session for missing, empty or unknown token", async () => {
    const handler = vi.fn<TodoProposeHandler>(() =>
      Promise.resolve({ ok: true, id: "1" }),
    );
    const s = await startPropose(handler, (t) =>
      t === "valid-tok" ? "d:/aero#1" : undefined,
    );
    const missing = await postPropose(s.port, JSON.stringify({ text: "x" }), {
      "x-jarvis": "1",
    });
    const empty = await postPropose(s.port, JSON.stringify({ text: "x" }), {
      "x-jarvis": "1",
      "x-jarvis-token": "",
    });
    const unknown = await postPropose(s.port, JSON.stringify({ text: "x" }), {
      "x-jarvis": "1",
      "x-jarvis-token": "wrong",
    });
    for (const res of [missing, empty, unknown]) {
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: false,
        error: "not a JARVIS session",
      });
    }
    expect(handler).not.toHaveBeenCalled();
    s.close();
  });

  it("hands the key the token maps to and forwards the handler's JSON result", async () => {
    const calls: Array<[string, unknown]> = [];
    const s = await startPropose(
      (callerKey, input) => {
        calls.push([callerKey, input]);
        return Promise.resolve({ ok: true, id: "p-42" });
      },
      (t) => (t === "tok-a" ? "d:/aero#2" : undefined),
    );
    const res = await postPropose(
      s.port,
      JSON.stringify({ text: "add retry" }),
      { "x-jarvis": "1", "x-jarvis-token": "tok-a" },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: "p-42" });
    expect(calls).toEqual([["d:/aero#2", { text: "add retry" }]]);
    s.close();
  });

  it("a non-string text is refused as JSON by the handler", async () => {
    const s = await startPropose(
      (_callerKey, input) =>
        Promise.resolve(
          typeof input.text === "string"
            ? { ok: true, id: "1" }
            : { ok: false, error: "text must be a string" },
        ),
      (t) => (t === "tok-a" ? "d:/aero#2" : undefined),
    );
    const res = await postPropose(s.port, JSON.stringify({ text: 123 }), {
      "x-jarvis": "1",
      "x-jarvis-token": "tok-a",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: false,
      error: "text must be a string",
    });
    s.close();
  });

  it("a throwing or rejecting handler answers 200 JSON", async () => {
    const s = await startPropose(
      () => Promise.reject(new Error("disk full")),
      (t) => (t === "tok-a" ? "d:/aero#2" : undefined),
    );
    const res = await postPropose(s.port, JSON.stringify({ text: "x" }), {
      "x-jarvis": "1",
      "x-jarvis-token": "tok-a",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: false,
      error: "disk full",
    });
    s.close();
  });

  it("without a handler the route answers not available", async () => {
    const s = await startPropose(undefined, (t) =>
      t === "tok-a" ? "d:/aero#2" : undefined,
    );
    const res = await postPropose(s.port, JSON.stringify({ text: "x" }), {
      "x-jarvis": "1",
      "x-jarvis-token": "tok-a",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: false,
      error: "to-do proposals are not available",
    });
    s.close();
  });
});

describe("/todo/chart route", () => {
  type TodoChartHandler = (
    callerKey: string,
    input: Record<string, unknown>,
  ) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;

  async function startChart(onTodoChart?: TodoChartHandler) {
    const server = startListener(
      0,
      () => undefined,
      () => undefined,
      () => workspaces,
      stubOrchestrator(),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      (t) => (t === "tok-a" ? "d:/aero#2" : undefined),
      onTodoChart,
    );
    await new Promise((r) => server.once("listening", r));
    const { port } = server.address() as AddressInfo;
    return { port, close: () => server.close() };
  }

  const postChart = (
    port: number,
    body: string,
    headers: Record<string, string> = {
      "x-jarvis": "1",
      "x-jarvis-token": "tok-a",
    },
  ) =>
    fetch(`http://127.0.0.1:${port}/todo/chart`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body,
    });

  const answered: TodoChartHandler = () =>
    Promise.resolve({ ok: true, text: "1 a: starts now" });

  it("answers 403 with an empty body without the x-jarvis header", async () => {
    const handler = vi.fn(answered);
    const s = await startChart(handler);
    const res = await postChart(s.port, "{}", { "x-jarvis-token": "tok-a" });
    expect(res.status).toBe(403);
    expect(await res.text()).toBe("");
    expect(handler).not.toHaveBeenCalled();
    s.close();
  });

  it.each(["[]", "{not json"])(
    "answers malformed request for body %s",
    async (rawBody) => {
      const handler = vi.fn(answered);
      const s = await startChart(handler);
      const res = await postChart(s.port, rawBody);
      expect(await res.json()).toEqual({
        ok: false,
        error: "malformed request",
      });
      expect(handler).not.toHaveBeenCalled();
      s.close();
    },
  );

  it("answers not a JARVIS session without a known token", async () => {
    const handler = vi.fn(answered);
    const s = await startChart(handler);
    const res = await postChart(s.port, "{}", { "x-jarvis": "1" });
    expect(await res.json()).toEqual({
      ok: false,
      error: "not a JARVIS session",
    });
    expect(handler).not.toHaveBeenCalled();
    s.close();
  });

  it("without a handler the route answers not available", async () => {
    const s = await startChart(undefined);
    const res = await postChart(s.port, "{}");
    expect(await res.json()).toEqual({
      ok: false,
      error: "the task chart is not available",
    });
    s.close();
  });

  it("hands over the whole body and passes the handler's answer through", async () => {
    const handler = vi.fn(answered);
    const s = await startChart(handler);
    const res = await postChart(s.port, JSON.stringify({ groups: [] }));
    expect(await res.json()).toEqual({ ok: true, text: "1 a: starts now" });
    expect(handler).toHaveBeenCalledWith("d:/aero#2", { groups: [] });
    s.close();
  });
});
