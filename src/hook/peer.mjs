// JARVIS peer MCP server (stdio). Claude Code spawns this in a code workspace
// via --mcp-config; it lets the session open reviewer and build sessions and
// proxies to the app's localhost listener. Hand-rolled newline-delimited
// JSON-RPC, same school as mcp.mjs — no SDK dependency.
import { postJson } from "./post-json.mjs";

const PORT = process.env.JARVIS_PORT ?? 4599;
const BASE = `http://127.0.0.1:${PORT}`;
const WAIT_MAX_SECONDS = 1800;

const PEER_NOTE =
  "A peer is a separate session that answers only the session that opened " +
  "it. A review peer is read-only and cannot change files.";

const BUILD_NOTE =
  'A build peer (role "build") writes and commits on its own peer/... ' +
  "branch, started from your HEAD; it never merges or pushes. When its " +
  "finish comes back with a branch, review it with `git diff HEAD...<branch>` " +
  "and merge it with `git merge --ff-only <branch>` (else " +
  "`git merge --no-ff <branch>`), then call peer_close. A branch you did " +
  "not merge is kept, and peer_close says so.";

const ALL_THREE_NOTE =
  "To get all three agents' views, first ask the user with AskUserQuestion " +
  '(header "Peers", options "Open both" and "Not now"). Do not mark ' +
  "either option recommended. Only on " +
  '"Open both", open a codex and an antigravity review peer with the same ' +
  "question, wait for both, close both, then answer with where they agree, " +
  "where they differ, and your pick.";

const TOOLS = [
  {
    name: "peer_open",
    description:
      "Open a peer session to review or second-guess your work, or to build " +
      "something on its own branch. " +
      PEER_NOTE +
      " " +
      BUILD_NOTE +
      " " +
      ALL_THREE_NOTE +
      " Returns the peer's id once it has the prompt; then call peer_wait " +
      "with that id for its answer, and peer_close when you are done.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          enum: ["claude", "codex", "antigravity"],
          description: "Which agent runs the peer.",
        },
        label: {
          type: "string",
          description: "One word naming the review, shown as the peer's tab.",
        },
        prompt: {
          type: "string",
          description: "What the peer should look at, answer or build.",
        },
        role: {
          type: "string",
          enum: ["review", "build"],
          description:
            "review (default) is read-only; build writes on its own branch.",
        },
      },
      required: ["agent", "label", "prompt"],
    },
  },
  {
    name: "peer_wait",
    description:
      "Block until a peer you opened finishes its turn, and return that " +
      "finish (its last message), or { timeout: true } if it does not finish " +
      "in time. " +
      PEER_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        peer: { type: "string", description: "The id peer_open returned." },
        timeout_seconds: {
          type: "number",
          description: `How long to wait. Default 120. Maximum 600 for a review peer, ${WAIT_MAX_SECONDS} for a build peer.`,
        },
      },
      required: ["peer"],
    },
  },
  {
    name: "peer_close",
    description:
      "Close a peer you opened. Call peer_close when you are done with a " +
      "peer, so its session does not stay open. " +
      PEER_NOTE,
    inputSchema: {
      type: "object",
      properties: {
        peer: { type: "string", description: "The id peer_open returned." },
      },
      required: ["peer"],
    },
  },
  {
    name: "peer_trust",
    description:
      "Trust this repo for Antigravity after a peer_open was refused for " +
      "trust. Call it only after asking the user with AskUserQuestion " +
      '(header "Trust", the question the refusal gives, options "Trust" and ' +
      '"Don\'t trust", neither marked recommended), with accept true only on ' +
      '"Trust". JARVIS writes only when it saw that answer.',
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          enum: ["antigravity"],
          description: "The agent whose trust list gets this repo.",
        },
        accept: {
          type: "boolean",
          description: 'true only when the user answered "Trust".',
        },
      },
      required: ["agent", "accept"],
    },
  },
  {
    name: "jarvis_todo_add",
    description:
      "Propose a follow-up task you found that is outside your current job, " +
      "written from what you know of the code. Never propose your current " +
      "task. Leave out the @project and the date — the app adds them. The " +
      "user approves it in the app, so do not ask them about it. Always give " +
      "a title. When you have read the code, give size too, and links to " +
      "open tasks that change the same code or must come first or later.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description:
            "State the problem and the fix, up to 1000 characters, without " +
            "@project or date. Start each part with its label, in this " +
            "order: Today: what happens now. Change: the fix. Decided: what " +
            "is settled. Open choice: what the user must decide, one label " +
            "per choice, each in one sentence. End every sentence with a full " +
            "stop. Leave out Decided and Open choice when there is none.",
        },
        title: {
          type: "string",
          description:
            "A short title that names the result, up to 60 characters, " +
            "without *.",
        },
        size: { type: "string", enum: ["low", "mid", "hard"] },
        links: {
          type: "array",
          items: {
            type: "object",
            properties: {
              task: {
                type: "string",
                description:
                  "The start of an open task's text from TODO.md, enough to " +
                  "match one task, without the - [ ], the @project or the " +
                  "date. When the line has a **title**, the text comes " +
                  "after its **title**: leave the title out.",
              },
              kind: { type: "string", enum: ["same-code", "waits"] },
              direction: {
                type: "string",
                enum: ["after", "before"],
                description:
                  'Needed for "waits": whether the new task comes after or ' +
                  "before that task.",
              },
              why: {
                type: "string",
                description: "One short reason, up to 160 characters.",
              },
            },
            required: ["task", "kind", "why"],
          },
        },
      },
      required: ["text", "title"],
    },
  },
  {
    name: "jarvis_todo_chart",
    description:
      "Save the start order for this project's open tasks: groups in order, " +
      "each task's size, and links only where two tasks change the same code " +
      "or one must wait for another. Call it only after you read the code. " +
      "It starts nothing. The answer says which groups start now and which " +
      "wait; copy that into the Start order question.",
    inputSchema: {
      type: "object",
      properties: {
        groups: {
          type: "array",
          description: "The groups, in the order they start.",
          items: {
            type: "object",
            properties: {
              label: {
                type: "string",
                description:
                  "One word naming the group: up to 20 letters, digits or " +
                  "hyphens.",
              },
              reason: {
                type: "string",
                description:
                  "Why these tasks go together, up to 160 characters.",
              },
              tasks: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    task: {
                      type: "string",
                      description:
                        "The start of the task's text from TODO.md, enough " +
                        "to match one task, without the - [ ], the " +
                        "@project or the date. When the line has a " +
                        "**title**, the text comes after its **title**: " +
                        "leave the title out.",
                    },
                    title: {
                      type: "string",
                      description:
                        "A short title, up to 60 characters, without *, " +
                        "unique in this call.",
                    },
                    size: { type: "string", enum: ["low", "mid", "hard"] },
                  },
                  required: ["task", "title", "size"],
                },
              },
            },
            required: ["label", "reason", "tasks"],
          },
        },
        links: {
          type: "array",
          items: {
            type: "object",
            properties: {
              from: { type: "string", description: "A task's title." },
              to: {
                type: "string",
                description:
                  'A task\'s title; for "waits", the one that waits for from. ' +
                  "It must come later in the order than from.",
              },
              kind: { type: "string", enum: ["same-code", "waits"] },
              why: {
                type: "string",
                description: "One short reason, up to 160 characters.",
              },
            },
            required: ["from", "to", "kind", "why"],
          },
        },
      },
      required: ["groups"],
    },
  },
];

const textResult = (text, isError) =>
  isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] };

const post = (route, body, timeoutMs, extraHeaders) =>
  postJson(
    `${BASE}${route}`,
    {
      "x-jarvis": "1",
      "x-jarvis-session": process.env.JARVIS_SESSION,
      ...extraHeaders,
    },
    body,
    timeoutMs,
  );

async function call(route, body, timeoutMs, failure, { headers, format } = {}) {
  const out = await post(route, body, timeoutMs, headers);
  // a finish carries `ended`, and its `error` says why the peer failed
  if (typeof out?.ended !== "string" && (out?.ok === false || out?.error))
    return textResult(String(out?.error ?? failure), true);
  return textResult(format ? format(out) : JSON.stringify(out, null, 2));
}

async function callTool(name, args) {
  if (!process.env.JARVIS_SESSION)
    return textResult(
      "peer tools only work inside a JARVIS session (JARVIS_SESSION is not set)",
      true,
    );
  try {
    if (name === "peer_open")
      // the app waits for the new TUI to settle before it sends the prompt
      return await call(
        "/peer/open",
        {
          agent: args?.agent,
          label: args?.label,
          prompt: args?.prompt,
          role: args?.role,
        },
        65000,
        "peer_open failed",
      );
    if (name === "peer_wait") {
      const secs = Math.min(
        Math.max(Number(args?.timeout_seconds) || 120, 1),
        WAIT_MAX_SECONDS,
      );
      // the app parks for the whole window, so this bound has to outlast it
      return await call(
        "/peer/wait",
        { peer: args?.peer, timeout_seconds: secs },
        secs * 1000 + 5000,
        "peer_wait failed",
      );
    }
    if (name === "peer_close")
      return await call(
        "/peer/close",
        { peer: args?.peer },
        30000,
        "peer_close failed",
      );
    if (name === "peer_trust")
      return await call(
        "/peer/trust",
        { agent: args?.agent, accept: args?.accept },
        15000,
        "peer_trust failed",
        { headers: { "x-jarvis-token": process.env.JARVIS_TOKEN } },
      );
    if (name === "jarvis_todo_add")
      return await call(
        "/todo/propose",
        {
          text: args?.text,
          title: args?.title,
          size: args?.size,
          links: args?.links,
        },
        15000,
        "jarvis_todo_add failed",
        {
          headers: { "x-jarvis-token": process.env.JARVIS_TOKEN },
          format: () => "Proposed; the user approves it in the to-do panel.",
        },
      );
    if (name === "jarvis_todo_chart")
      return await call(
        "/todo/chart",
        { groups: args?.groups, links: args?.links },
        15000,
        "jarvis_todo_chart failed",
        {
          headers: { "x-jarvis-token": process.env.JARVIS_TOKEN },
          format: (out) => out.text,
        },
      );
    return textResult(`unknown tool: ${name}`, true);
  } catch (err) {
    // a wait that outlasts its bound is the same answer the app gives at its end
    if (err?.name === "TimeoutError")
      return name === "peer_wait"
        ? textResult(JSON.stringify({ timeout: true }, null, 2))
        : textResult(`${name} timed out waiting for the JARVIS app`, true);
    return textResult(
      `JARVIS app is not reachable on 127.0.0.1:${PORT} — is it running?`,
      true,
    );
  }
}

const reply = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const respond = (id, result) => reply({ jsonrpc: "2.0", id, result });
const respondError = (id, code, message) =>
  reply({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(msg) {
  if (typeof msg !== "object" || msg === null) return;
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notification — no response
  if (method === "initialize") {
    respond(id, {
      protocolVersion: params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "peer", version: "1.0.0" },
    });
  } else if (method === "tools/list") {
    respond(id, { tools: TOOLS });
  } else if (method === "tools/call") {
    respond(id, await callTool(params?.name, params?.arguments));
  } else if (method === "ping") {
    respond(id, {});
  } else {
    respondError(id, -32601, `method not found: ${method}`);
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf += chunk;
  let nl;
  while ((nl = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      respondError(null, -32700, "parse error");
      continue;
    }
    void handle(msg);
  }
});
process.stdin.on("end", () => process.exit(0));
