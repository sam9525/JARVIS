import http from "node:http";
import { mapHookEvent, type RawHookEvent } from "./event-mapper";
import { mapStatusEvent } from "./status-mapper";
import { teammatesIdle } from "./teammates-idle";
import { mapAskEvent, type AskPrompt } from "./ask-mapper";
import { mapTextQuestion } from "./text-question-mapper";
import { mapSessionStart, type SessionStart } from "./session-start";
import { pipelineSignal, type PipelineSignal } from "./pipeline-mapper";
import type {
  CloseResult,
  DeliveredResult,
  LaunchResult,
  SendOptions,
  SayResult,
  SendResult,
} from "./orchestrate";
import type {
  AgentId,
  StatusEvent,
  ToolEvent,
  Workspace,
} from "../shared/types";
import { agentById } from "./agents";
import type { PeerAgent, PeerRole } from "./peers";

export const DEFAULT_PORT = 4599;

// ponytail: hook payloads are a few KB; the cap only exists so an unauthenticated
// POST can't grow main's memory. Raise it if a real tool_response ever trips it.
const MAX_BODY = 1 << 20; // 1 MiB

const ORCHESTRATE = [
  "/orchestrate/list",
  "/orchestrate/send",
  "/orchestrate/launch",
  "/orchestrate/trust",
  "/orchestrate/close",
  "/orchestrate/watch",
  "/orchestrate/say",
  "/orchestrate/preview",
  "/orchestrate/todos",
  "/orchestrate/todo-details",
];

const PEER = ["/peer/open", "/peer/wait", "/peer/close", "/peer/trust"];
const PEER_AGENTS: readonly PeerAgent[] = ["claude", "codex", "antigravity"];
const PEER_ROLES: readonly PeerRole[] = ["review", "build"];

const optionalString = (v: unknown): string | undefined =>
  typeof v === "string" ? v : undefined;

// only the literal "codex" or "antigravity" picks another agent; anything else
// means Claude
const optionalAgent = (v: unknown): "codex" | "antigravity" | undefined =>
  v === "codex" || v === "antigravity" ? v : undefined;

const isDenial = (answer: unknown): boolean =>
  typeof answer === "object" &&
  answer !== null &&
  (answer as { decision?: unknown }).decision === "deny";

// Over the cap we destroy the socket, so "end" never fires and done() never runs.
function readBody(
  req: http.IncomingMessage,
  done: (body: string) => void,
): void {
  // raw buffers, decoded once at the end, so a UTF-8 character split across
  // two chunks stays whole and the cap counts bytes
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_BODY) {
      chunks.length = 0;
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
}

export interface MapperSinks {
  onEvent(e: ToolEvent): void;
  onStatus(e: StatusEvent): void;
  onAsk?(p: AskPrompt): void;
  // a text question, with the reply it was read from; when absent it goes to onAsk
  onTextQuestion?(p: AskPrompt, reply: string): void;
  onSessionStart?(s: SessionStart): void;
  onPipeline?(s: PipelineSignal): void;
  getWorkspaces(): Workspace[];
}

/** Runs every mapper on one Claude-shaped payload. `offered` marks a question
 * the reply already answered; `askPanel` false skips the text-question panel. */
export function runMappers(
  raw: RawHookEvent,
  sinks: MapperSinks,
  opts: { askPanel: boolean; offered: boolean },
): void {
  const ws = sinks.getWorkspaces();
  // the two mappers are independent: one rejecting must not affect the
  // other, so they get a try each rather than sharing one
  try {
    const e = mapHookEvent(raw, ws);
    if (e) sinks.onEvent(e);
  } catch {
    /* highlight mapping failed — status may still be fine */
  }
  // the reply is an offer Claude Code may not take, so every event still maps
  try {
    const s = mapStatusEvent(raw, ws, teammatesIdle);
    if (s)
      sinks.onStatus(
        opts.offered && s.kind === "asking" ? { ...s, offered: true } : s,
      );
  } catch {
    /* status mapping failed — highlights already went out */
  }
  // independent mappers, a try block each: one rejecting must never
  // take another's output with it
  try {
    const a = mapAskEvent(raw, ws);
    // undefined = not about questions; no questions = that one is over
    if (a !== undefined)
      sinks.onAsk?.(
        opts.offered && a.questions.length > 0 ? { ...a, offered: true } : a,
      );
  } catch {
    /* ask mapping failed — highlights and status already went out */
  }
  if (opts.askPanel) {
    try {
      const t = mapTextQuestion(raw, ws);
      if (t) {
        if (t.questions.length > 0 && sinks.onTextQuestion)
          sinks.onTextQuestion(
            t,
            typeof raw.last_assistant_message === "string"
              ? raw.last_assistant_message
              : "",
          );
        else sinks.onAsk?.(t);
      }
    } catch {
      /* text question mapping failed — the other mappers already ran */
    }
  }
  try {
    const started = mapSessionStart(raw, ws);
    if (started) sinks.onSessionStart?.(started);
  } catch {
    /* a missed switch is caught up by the session's next hook */
  }
  try {
    const p = pipelineSignal(raw, ws);
    if (p) sinks.onPipeline?.(p);
  } catch {
    /* a missed signal is caught up by the tab's next hook */
  }
}

// structural, not the concrete Orchestrator — lets tests inject stubs
export interface OrchestratorLike {
  list(): unknown;
  send(
    target: string,
    prompt: string,
    opts?: SendOptions,
  ): Promise<DeliveredResult>;
  watch(timeoutSeconds?: number, signal?: AbortSignal): Promise<unknown>;
  say(text: string): SayResult;
  preview(path: string): Promise<SendResult>;
  launch(
    target: string,
    label?: string,
    resume?: boolean,
    agent?: AgentId,
    prompt?: string,
    model?: string,
  ): Promise<LaunchResult>;
  trust(
    target: string,
    accept: boolean,
    session?: string,
    agent?: AgentId,
  ): Promise<SendResult>;
  /** Ends the named session; refuses one whose turn is in flight. */
  close(target: string, session: string): Promise<CloseResult>;
  /** Opens the to-do panel and answers the list file for the agent to edit. */
  todos(): Promise<unknown>;
  /** Starts writing a task's details and answers at once. */
  todoDetails(workspace: string, task: unknown): Promise<unknown>;
}

/** The `/peer/*` routes' handlers, keyed by the calling session. */
export interface PeerRoutes {
  /** false for the main agent and for any key that is not a live session */
  canOpenPeers(sessionKey: string): boolean;
  open(
    parentKey: string,
    agent: PeerAgent,
    label: string,
    prompt: string,
    role: PeerRole,
  ): Promise<unknown>;
  /** an undefined timeout is the peer's role default */
  wait(
    parentKey: string,
    peer: string,
    timeoutSeconds: number | undefined,
    signal: AbortSignal,
  ): Promise<unknown>;
  close(parentKey: string, peer: string): Promise<unknown>;
  /** writes the caller's repo to the agent's trusted list, after the user's
   * Trust answer was seen for that caller */
  trust(
    caller: string,
    agent: "antigravity",
    accept: boolean,
  ): Promise<unknown>;
}

// one reply for every route: a request that resolves after its client hung up
// has no one to answer
function answer(res: http.ServerResponse, work: Promise<unknown>): void {
  work
    .then((out) => {
      if (res.writableEnded || res.destroyed) return;
      const json = JSON.stringify(out); // before writeHead
      res.writeHead(200).end(json);
    })
    .catch((err: unknown) => {
      if (res.writableEnded || res.destroyed) return;
      res.writeHead(500).end(JSON.stringify({ error: String(err) }));
    });
}

function handlePeer(
  route: string,
  caller: string,
  body: string,
  res: http.ServerResponse,
  peers: PeerRoutes,
): void {
  res.setHeader("content-type", "application/json");
  let p: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(body || "{}");
    p =
      typeof parsed === "object" && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
  } catch (err) {
    const out = { ok: false, error: `malformed request: ${String(err)}` };
    res.writeHead(200).end(JSON.stringify(out));
    return;
  }
  const peer = String(p.peer ?? "");
  if (route === "/peer/open") {
    const agent = PEER_AGENTS.find((a) => a === p.agent);
    const role =
      p.role == null ? "review" : PEER_ROLES.find((r) => r === p.role);
    const prompt = optionalString(p.prompt) ?? "";
    if (!agent) {
      const out = {
        ok: false,
        error: "agent must be claude, codex or antigravity",
      };
      res.writeHead(200).end(JSON.stringify(out));
      return;
    }
    if (!role) {
      const out = { ok: false, error: "role must be review or build" };
      res.writeHead(200).end(JSON.stringify(out));
      return;
    }
    if (!prompt.trim()) {
      const out = { ok: false, error: "prompt is empty" };
      res.writeHead(200).end(JSON.stringify(out));
      return;
    }
    answer(
      res,
      peers.open(caller, agent, optionalString(p.label) ?? "", prompt, role),
    );
    return;
  }
  if (route === "/peer/wait") {
    const raw = p.timeout_seconds;
    const n = Number(raw);
    // Number(null) is 0, so an explicit null reads as absent, like watch's;
    // absent leaves the default to the peer's role
    const secs = raw != null && Number.isFinite(n) ? n : undefined;
    // the response's close, not the request's: the request closes as soon as
    // its body is read, which would release the wait at once
    const ctl = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) ctl.abort();
    });
    answer(res, peers.wait(caller, peer, secs, ctl.signal));
    return;
  }
  if (route === "/peer/trust") {
    if (p.agent !== "antigravity" || typeof p.accept !== "boolean") {
      const out = {
        ok: false,
        error: "agent must be antigravity and accept must be true or false",
      };
      res.writeHead(200).end(JSON.stringify(out));
      return;
    }
    answer(res, peers.trust(caller, p.agent, p.accept));
    return;
  }
  answer(res, peers.close(caller, peer));
}

export function startListener(
  port: number,
  onEvent: (e: ToolEvent) => void,
  onStatus: (e: StatusEvent) => void,
  getWorkspaces: () => Workspace[],
  orchestrator: OrchestratorLike,
  // optional so existing callers and tests keep compiling; a build without a
  // renderer simply drops questions on the floor
  onAsk?: (p: AskPrompt) => void,
  onStatusLine?: (sessionKey: string, raw: Record<string, unknown>) => void,
  onSessionStart?: (s: SessionStart) => void,
  // the hook output to print for this event, or null to leave the prompt to
  // the user; the reply to /event carries it back to forward.mjs
  autoAnswer?: (raw: RawHookEvent) => unknown | null,
  onHook?: (sessionKey: string, hookEventName: string) => void,
  peers?: PeerRoutes,
  onTextQuestion?: (p: AskPrompt, reply: string) => void,
  onPipeline?: (s: PipelineSignal) => void,
  onTodoPropose?: (
    callerKey: string,
    input: Record<string, unknown>,
  ) => Promise<{ ok: true; id: string } | { ok: false; error: string }>,
  keyOfToken?: (token: string) => string | undefined,
  onTodoChart?: (
    callerKey: string,
    input: Record<string, unknown>,
  ) => Promise<{ ok: true; text: string } | { ok: false; error: string }>,
  // the usage limit a session's log shows for the turn that just ended
  limitAtStop?: (sessionKey: string) => Promise<string | null>,
): http.Server {
  const sinks: MapperSinks = {
    onEvent,
    onPipeline,
    onStatus,
    onAsk,
    onTextQuestion,
    onSessionStart,
    getWorkspaces,
  };
  const server = http.createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(404).end(); // includes OPTIONS: we never answer preflights
      return;
    }
    if (req.url === "/event") {
      // /event stays open on purpose (any Claude Code session may post to it),
      // but application/json is outside the CORS simple-request set — so a web
      // page has to preflight, and we never answer preflights. forward.mjs
      // already sends this header; the Stop message it carries is persisted and
      // rendered as HTML, so the body must not be page-writable. The reply body
      // is printed by forward.mjs as the hook output, so it must not be
      // page-writable either.
      if (
        !String(req.headers["content-type"] ?? "").startsWith(
          "application/json",
        )
      ) {
        res.writeHead(415).end();
        return;
      }
      readBody(req, (body) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          res.writeHead(200).end(); // malformed hook payload → ack and ignore
          return;
        }
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          res.writeHead(200).end();
          return;
        }
        const raw = parsed as RawHookEvent & Record<string, unknown>;
        const agent = agentById(raw.jarvis_agent);
        try {
          const gate = agent.gateEvent?.(raw) ?? raw.hook_event_name;
          if (
            typeof raw.jarvis_session === "string" &&
            typeof gate === "string"
          )
            onHook?.(raw.jarvis_session, gate);
        } catch {
          /* the gate is best effort; mapping still runs */
        }
        // the answer is computed synchronously and the mappers run after the
        // reply, so the agent waits for nothing but the callback. Only Claude
        // and Antigravity read the reply as hook output.
        let answer: unknown = null;
        if (agent.id === "claude" || agent.id === "antigravity") {
          try {
            answer = autoAnswer?.(raw) ?? null;
          } catch {
            /* a failing answerer leaves the prompt to the user */
          }
        }
        if (answer === null) res.writeHead(200).end();
        else res.writeHead(200).end(JSON.stringify(answer));
        const mapBody = (body: Record<string, unknown>): void => {
          if (isDenial(answer)) return; // a refused call never ran
          let payloads: RawHookEvent[];
          try {
            payloads = agent.normalize(body);
          } catch {
            return; // a payload the adapter cannot read maps nothing
          }
          for (const p of payloads)
            runMappers(p, sinks, {
              askPanel: agent.features.askPanel,
              offered: agent.id === "claude" && answer !== null,
            });
        };
        const enrich = agent.enrich?.bind(agent);
        // an adapter with no enrich maps in this same tick
        if (!enrich) {
          mapBody(raw);
          return;
        }
        void (async () => {
          let body: Record<string, unknown> = raw;
          try {
            body = await enrich(raw);
          } catch {
            /* a failing enrich maps the body as it arrived */
          }
          if (
            agent.id === "antigravity" &&
            body.hookEventName === "Stop" &&
            body.terminationReason !== "USER_CANCELED" &&
            typeof body.jarvis_session === "string"
          ) {
            try {
              const error = await limitAtStop?.(body.jarvis_session);
              if (typeof error === "string") body = { ...body, error };
            } catch {
              /* a failing check maps the Stop as it came */
            }
          }
          try {
            mapBody(body);
          } catch {
            /* a failing sink after the reply has no one to report to */
          }
        })();
      });
      return;
    }
    if (req.url === "/statusline") {
      // same trust rules as /event: JSON-only forces a preflight we never answer
      if (
        !String(req.headers["content-type"] ?? "").startsWith(
          "application/json",
        )
      ) {
        res.writeHead(415).end();
        return;
      }
      readBody(req, (body) => {
        res.writeHead(200).end(); // ack immediately — never make Claude Code wait
        try {
          const raw = JSON.parse(body) as Record<string, unknown>;
          const key = raw.jarvis_session;
          if (typeof key === "string" && key) onStatusLine?.(key, raw);
        } catch {
          /* malformed body or failing handler — the status line is best effort */
        }
      });
      return;
    }
    if (ORCHESTRATE.includes(req.url ?? "")) {
      // ponytail: a browser can't set a custom header on a CORS simple request
      // without a preflight, and we never answer preflights — this alone keeps
      // web pages from writing into a live session (spec: trust boundary).
      if (req.headers["x-jarvis"] !== "1") {
        res.writeHead(403).end();
        return;
      }
      const route = req.url ?? "";
      readBody(req, (body) => {
        res.setHeader("content-type", "application/json");
        // a throw inside an http handler is uncaught, and in Electron main
        // that kills the process — every branch below gets a try
        const fail = (err: unknown) => {
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(500).end(JSON.stringify({ error: String(err) }));
        };
        const parse = (): Record<string, unknown> => {
          const p: unknown = JSON.parse(body || "{}");
          return typeof p === "object" && p !== null
            ? (p as Record<string, unknown>)
            : {};
        };
        if (route === "/orchestrate/list") {
          try {
            const json = JSON.stringify(orchestrator.list()); // before writeHead
            res.writeHead(200).end(json);
          } catch (err) {
            fail(err);
          }
          return;
        }
        if (route === "/orchestrate/watch") {
          let secs: number | undefined;
          try {
            const raw = parse().timeout_seconds;
            const n = Number(raw);
            // Number(null) is 0, not NaN — an explicit null must read as
            // "no timeout given" the same as an absent field, not as zero
            secs = raw != null && Number.isFinite(n) ? n : undefined;
          } catch {
            secs = undefined; // malformed body → the default timeout
          }
          try {
            // a client that hangs up while parked releases the waiter, or the
            // next finish resolves into a dead socket and nobody ever reads it
            const ctl = new AbortController();
            // the response, not the request: the request's "close" fires as
            // soon as its body is read, which would release every watch at once
            res.on("close", () => {
              if (!res.writableEnded) ctl.abort();
            });
            orchestrator
              .watch(secs, ctl.signal)
              .then((out) => {
                if (res.writableEnded || res.destroyed) return;
                const json = JSON.stringify(out); // before writeHead
                res.writeHead(200).end(json);
              })
              .catch(fail);
          } catch (err) {
            fail(err);
          }
          return;
        }
        if (route === "/orchestrate/launch") {
          let target: string;
          let label: string | undefined;
          let resume: boolean;
          let agent: AgentId | undefined;
          let prompt: string | undefined;
          let model: string | undefined;
          try {
            const p = parse();
            target = String(p.workspace ?? "");
            label = optionalString(p.label);
            model = optionalString(p.model);
            resume = p.resume === true;
            agent = optionalAgent(p.agent);
            prompt = optionalString(p.prompt);
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          orchestrator
            .launch(target, label, resume, agent, prompt, model)
            .then((out) => {
              if (res.writableEnded || res.destroyed) return;
              res.writeHead(200).end(JSON.stringify(out));
            })
            .catch(fail);
          return;
        }
        if (route === "/orchestrate/trust") {
          let target: string;
          let accept: boolean;
          let session: string | undefined;
          let agent: AgentId | undefined;
          try {
            const p = parse();
            target = String(p.workspace ?? "");
            agent = optionalAgent(p.agent);
            // a missing answer would be typed as "No, exit", so only a boolean passes
            if (typeof p.accept !== "boolean")
              throw new Error("accept must be true or false");
            accept = p.accept;
            session = optionalString(p.session);
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          orchestrator
            .trust(target, accept, session, agent)
            .then((out) => {
              if (res.writableEnded || res.destroyed) return;
              res.writeHead(200).end(JSON.stringify(out));
            })
            .catch(fail);
          return;
        }
        if (route === "/orchestrate/close") {
          let target: string;
          let session: string;
          try {
            const p = parse();
            target = String(p.workspace ?? "");
            session = String(p.session ?? "");
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          orchestrator
            .close(target, session)
            .then((out) => {
              if (res.writableEnded || res.destroyed) return;
              res.writeHead(200).end(JSON.stringify(out));
            })
            .catch(fail);
          return;
        }
        if (route === "/orchestrate/preview") {
          let path: string;
          try {
            path = String(parse().path ?? "");
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          orchestrator
            .preview(path)
            .then((out) => {
              if (res.writableEnded || res.destroyed) return;
              res.writeHead(200).end(JSON.stringify(out));
            })
            .catch(fail);
          return;
        }
        if (route === "/orchestrate/todos") {
          try {
            orchestrator
              .todos()
              .then((out) => {
                if (res.writableEnded || res.destroyed) return;
                const json = JSON.stringify(out); // before writeHead
                res.writeHead(200).end(json);
              })
              .catch(fail);
          } catch (err) {
            fail(err);
          }
          return;
        }
        if (route === "/orchestrate/todo-details") {
          let target: string;
          let task: unknown;
          try {
            const p = parse();
            target = String(p.workspace ?? "");
            task = p.task;
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          answer(res, orchestrator.todoDetails(target, task));
          return;
        }
        if (route === "/orchestrate/send") {
          let target: string;
          let prompt: string;
          let opts: SendOptions;
          try {
            const p = parse();
            target = String(p.workspace ?? "");
            prompt = String(p.prompt ?? "");
            // only a literal true opens a new session, like trust's accept
            opts = {
              session: optionalString(p.session),
              fresh: p.fresh === true,
              label: optionalString(p.label),
              followUp: p.followUp === true,
            };
            const agent = optionalAgent(p.agent);
            if (agent) opts.agent = agent;
            const model = optionalString(p.model);
            if (model !== undefined) opts.model = model;
          } catch (err) {
            const out = {
              ok: false,
              error: `malformed request: ${String(err)}`,
            };
            res.writeHead(200).end(JSON.stringify(out));
            return;
          }
          orchestrator
            .send(target, prompt, opts)
            .then((out) => {
              if (res.writableEnded || res.destroyed) return;
              res.writeHead(200).end(JSON.stringify(out));
            })
            .catch(fail);
          return;
        }
        let out: SayResult;
        try {
          out = orchestrator.say(String(parse().text ?? ""));
        } catch (err) {
          out = { ok: false, error: `malformed request: ${String(err)}` };
        }
        res.writeHead(200).end(JSON.stringify(out));
      });
      return;
    }
    if (PEER.includes(req.url ?? "")) {
      // the same header rule as /orchestrate/*, plus the caller's own key:
      // only a live project session may open, wait on or close its peers
      const caller = req.headers["x-jarvis-session"];
      if (
        req.headers["x-jarvis"] !== "1" ||
        typeof caller !== "string" ||
        !peers?.canOpenPeers(caller)
      ) {
        res.writeHead(403).end();
        return;
      }
      const route = req.url ?? "";
      // trusting writes outside the app, so the caller's own token must back
      // the session header, which any local process could set
      const token = req.headers["x-jarvis-token"];
      if (
        route === "/peer/trust" &&
        !(typeof token === "string" && keyOfToken?.(token) === caller)
      ) {
        res.writeHead(403).end();
        return;
      }
      readBody(req, (body) => {
        // a throw inside an http handler is uncaught and kills Electron main
        try {
          handlePeer(route, caller, body, res, peers);
        } catch (err) {
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(500).end(JSON.stringify({ error: String(err) }));
        }
      });
      return;
    }
    if (req.url === "/todo/propose" || req.url === "/todo/chart") {
      const isChart = req.url === "/todo/chart";
      if (req.headers["x-jarvis"] !== "1") {
        res.writeHead(403).end();
        return;
      }
      readBody(req, (body) => {
        res.setHeader("content-type", "application/json");
        const reply = (out: unknown) => {
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(200).end(JSON.stringify(out));
        };
        let parsed: unknown;
        try {
          parsed = JSON.parse(body);
        } catch {
          reply({ ok: false, error: "malformed request" });
          return;
        }
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          reply({ ok: false, error: "malformed request" });
          return;
        }
        const token = req.headers["x-jarvis-token"];
        const key =
          typeof token === "string" && token ? keyOfToken?.(token) : undefined;
        if (!key) {
          reply({ ok: false, error: "not a JARVIS session" });
          return;
        }
        // the two answer shapes differ and reply takes either
        const handler:
          | ((
              callerKey: string,
              input: Record<string, unknown>,
            ) => Promise<unknown>)
          | undefined = isChart ? onTodoChart : onTodoPropose;
        if (!handler) {
          reply({
            ok: false,
            error: isChart
              ? "the task chart is not available"
              : "to-do proposals are not available",
          });
          return;
        }
        Promise.resolve()
          .then(() => handler(key, parsed as Record<string, unknown>))
          .then(reply, (err: unknown) =>
            reply({
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            }),
          );
      });
      return;
    }
    res.writeHead(404).end();
  });
  server.on("error", (err) => {
    console.error("HTTP listener error:", err);
  });
  server.listen(port, "127.0.0.1"); // localhost only, never exposed
  return server;
}
