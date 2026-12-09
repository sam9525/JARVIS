// Claude Code hook forwarder: pipes the hook's stdin JSON to the X-Ray listener.
// Prints the listener's reply body, when there is one, as the hook output (an
// automatic answer): a hookSpecificOutput reply to Claude's AskUserQuestion
// PreToolUse, or a {"decision": ...} reply to an Antigravity PreToolUse.
// Must always exit 0 and fast — a failing/slow hook would block the agent.
const PORT = process.env.JARVIS_PORT ?? 4599;

let body = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) body += chunk;

// The PTY's JARVIS_SESSION names the app session; Claude's own session_id
// changes on /clear, so the app cannot tell sessions apart without this.
if (process.env.JARVIS_SESSION) {
  try {
    body = JSON.stringify({
      ...JSON.parse(body),
      jarvis_session: process.env.JARVIS_SESSION,
      jarvis_sent_at: Date.now(),
      ...(process.env.JARVIS_AGENT
        ? { jarvis_agent: process.env.JARVIS_AGENT }
        : {}),
    });
  } catch {
    // not JSON — forward it untouched
  }
}

const AGY_DECISIONS = ["allow", "auto_approve", "deny"];
const isAntigravity = process.env.JARVIS_AGENT === "antigravity";

// Only a reply of the agent's own shape may reach stdout (Claude's
// hookSpecificOutput, Antigravity's decision object); the agent reads stdout
// as the hook's output.
function isHookReply(text) {
  try {
    const parsed = JSON.parse(text);
    if (isAntigravity) {
      return (
        parsed !== null &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        AGY_DECISIONS.includes(parsed.decision)
      );
    }
    return parsed?.hookSpecificOutput?.hookEventName === "PreToolUse";
  } catch {
    return false;
  }
}

let reply = "";
let wantsReply = false;
try {
  const event = JSON.parse(body);
  wantsReply =
    (isAntigravity && event.hookEventName === "PreToolUse") ||
    (event.hook_event_name === "PreToolUse" &&
      event.tool_name === "AskUserQuestion");
} catch {
  // not JSON — nothing to answer
}
try {
  const res = await fetch(`http://127.0.0.1:${PORT}/event`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body,
    signal: AbortSignal.timeout(1500),
  });
  const text = await res.text();
  if (process.env.JARVIS_SESSION && res.ok && wantsReply && isHookReply(text)) {
    reply = text;
  }
} catch {
  // app not running — fine, hooks must never break Claude Code
}
// the write callback runs once the pipe has taken the bytes; exiting before
// it can drop them on Windows
if (reply) process.stdout.write(reply, () => process.exit(0));
else process.exit(0);
