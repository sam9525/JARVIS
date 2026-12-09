// JARVIS orchestrator MCP server (stdio). Claude Code spawns this in the
// main-agent workspace via .mcp.json; it proxies its tools to the app's localhost
// listener and knows nothing about the app beyond two URLs. Hand-rolled
// newline-delimited JSON-RPC, same school as forward.mjs — no SDK dependency.
import { postJson } from "./post-json.mjs";

const PORT = process.env.JARVIS_PORT ?? 4599;
const BASE = `http://127.0.0.1:${PORT}`;
// overrides every request's bound, so tests can reach the timeout path quickly
const TIMEOUT_MS = Number(process.env.JARVIS_TIMEOUT_MS) || 0;

const AGENT_PROPERTY = {
  type: "string",
  enum: ["codex", "antigravity"],
  description:
    "Pass only when the user asks for Codex or Antigravity; without it the session runs Claude Code. With jarvis_send it applies only with fresh: true.",
};

const MODEL_PROPERTY = {
  type: "string",
  enum: ["fable", "opus", "sonnet", "haiku"],
  description:
    "Model of a new Claude session; omit for opus. With jarvis_send it applies only with fresh: true.",
};

// only the literal "codex" or "antigravity" is forwarded; anything else means Claude
const agentField = (agent) =>
  agent === "codex" || agent === "antigravity" ? { agent } : {};

const MERGE_STEP =
  "   Build on a branch feature/<label>: the main tab creates it from develop\n" +
  "   in its own folder; a worktree session sits on a detached commit, so it\n" +
  "   runs git switch -c feature/<label> before building. When the build is\n" +
  "   done, commit, run git rebase develop and run the full tests.\n" +
  "   When the build is committed and the full tests pass, ask the Manual\n" +
  '   check gate before you merge: AskUserQuestion, header "Manual check",\n' +
  "   the list of what I should check by hand in the question, options\n" +
  '   "Checked, merge" and "Merge, check later". Typed feedback means a check\n' +
  "   failed: fix it, run the full tests again, then ask this gate again.\n" +
  "   On either option, fast-forward develop. The main tab runs\n" +
  "   git checkout develop, then git merge --ff-only <branch>, then deletes\n" +
  "   the branch. A worktree session runs\n" +
  "   git -C <main folder> merge --ff-only feature/<label>, with\n" +
  "   <main folder> from the worktree line, then git switch --detach and\n" +
  "   git branch -d feature/<label>, since a branch checked out in a worktree\n" +
  "   cannot be deleted. Do not use finishing-a-development-branch.\n" +
  "   A worktree session: if the main folder is not on develop, ask; you do not\n" +
  "   check it out yourself. Also ask when the rebase conflicts beyond what you\n" +
  "   can resolve with confidence, tests fail after the rebase, or the\n" +
  "   fast-forward still fails after one more rebase. Ask with AskUserQuestion,\n" +
  '   header "Merge", the problem in the question, options\n' +
  '   "Stop here" and "Fix and retry".\n';

const CHECKS_REPORT =
  "   When the build is merged, end your last message with, for each task\n" +
  '   line, the line Manual checks: passed (I chose "Checked, merge") or\n' +
  '   Manual checks: pending (I chose "Merge, check later"), then that\n' +
  "   task's list of what I should check by hand.\n";

// Before a gate, three review peers read the doc; the user picks which findings to fix.
const reviewStep = (doc) =>
  `Review the ${doc} first: open three review peers with peer_open: codex,\n` +
  `   antigravity, then claude, in that order (no "Open both" question is\n` +
  `   needed), each told the file path and: read it and the files it\n` +
  `   touches; report gaps, wrong assumptions about the code, risks and simpler\n` +
  `   options. Call every peer_wait in the same turn with timeout_seconds 600;\n` +
  `   if one times out, wait once more, then peer_close it and report it timed\n` +
  `   out. peer_close every peer that opened. Then ask me with\n` +
  `   AskUserQuestion, header "Review findings", multiSelect, one option per\n` +
  `   finding plus "Fix none (Recommended)"; revise the ${doc} only for the\n` +
  `   findings I choose. If a peer is refused (missing CLI), say so in one\n` +
  `   line. If a peer is refused for trust, ask me its Trust question right\n` +
  `   away, before any peer_wait (once for all such peers); on "Trust" call\n` +
  `   peer_trust and open it again, on "Don't trust" go on without it. Wait\n` +
  `   for, close and use the peers that did open; skip the review and go on\n` +
  `   to the gate only if no peer opened.\n   `;

// Plan tasks marked for Antigravity go to a build peer instead of a Claude implementer.
const PEER_PLAN_MARK =
  "   Mark a plan task `peer: antigravity` only when it is self-contained (its\n" +
  "   own files and tests); the Plan gate shows the marks.\n";

const PEER_BUILD_STEP =
  "   A task marked `peer: antigravity` goes to an Antigravity build peer,\n" +
  "   opened only after you are on your own feature branch: peer_open with\n" +
  "   role build, agent antigravity, a label for the task, and as the prompt\n" +
  "   that task's full text copied verbatim from the plan, told to follow its\n" +
  "   steps in order; peer_wait with timeout_seconds 1800 (wait once more on a\n" +
  "   timeout). If the build peer ends failed or still times out after the\n" +
  "   second wait, peer_close it and give the task to a Claude implementer.\n" +
  "   Run the task review on git diff HEAD...<branch> exactly as for a Claude\n" +
  "   implementer. Fix a small finding yourself on your branch after merging\n" +
  "   the peer's branch with git merge --ff-only <branch>, else git merge\n" +
  "   --no-ff <branch>. For a larger fix, first merge the first peer's branch\n" +
  "   and peer_close it, then open a new build peer (it then starts from your\n" +
  "   HEAD, which includes that work). peer_close the peer once it is merged.\n" +
  "   If peer_open is refused (missing CLI), say so in one line and give the\n" +
  "   task to a Claude implementer instead. If it is refused for trust, follow\n" +
  "   its refusal, and give the task to a Claude implementer only on \"Don't\n" +
  '   trust". Unmarked tasks go to Claude implementers as usual.\n';

const TOOLS = [
  {
    name: "jarvis_list",
    description:
      "List the JARVIS cockpit: one row per live session, plus one row for " +
      "each workspace that has none. A row has the workspace name, kind " +
      "(vault/code), status (waiting/running/idle/none), current tool call, " +
      "last assistant message, whether a live session exists, who " +
      'delegated its current turn, the session label ("" when none), the ' +
      'session topic ("" when none), agent ("claude", "codex" or "antigravity"), model of a live Claude session, and the worktree folder of that session ("" when it shares the workspace ' +
      "folder), and, after a turn ends, `ended`: finished, question (it asked " +
      "the user something in plain text: relay it, don't answer it yourself) " +
      "or failed (an API error, named in `error`; the work is not done). " +
      "A row with closed: true is a session that has closed (closedAt, its " +
      "label and topic); jarvis_launch with resume: true continues it. " +
      "The vault workspace is the one with kind vault, never found " +
      "by name. Poll this after jarvis_send to watch a delegate work.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "jarvis_send",
    description:
      "Send a prompt into a Claude Code session of another workspace, as if " +
      "typed there. Returns once the prompt is confirmed submitted, or says it " +
      "was typed but not submitted; a prompt that " +
      "starts with / (a slash command such as /model) returns only " +
      "once the command has run, and if it says it had not finished, check the " +
      "tab before sending more — it does NOT " +
      "wait for the delegate to finish; poll jarvis_list to follow progress.\n\n" +
      'After a send, confirm it in a few words, such as "Sent to JARVIS ' +
      'main.": the user hears your reply, and the finish turn reports the ' +
      "result, so a longer reply says the same thing twice.\n\n" +
      "Without fresh, the prompt goes to the session named by session, or to " +
      "the only live one; with several live and none named it is refused and " +
      "the answer lists their labels. With fresh: true it opens a NEW session " +
      "(in its own git worktree for a code repo) and sends there, answering " +
      "{ session, worktree? }. If the answer carries a trustPrompt, nothing " +
      "was sent: ask the user, call jarvis_trust with accept: true or false " +
      "and the session (or agent), then send again with that session.\n\n" +
      "Working a to-do task: when the user asks you to do an open @project task from\n" +
      "TODO.md, send this prompt, with the task line copied in verbatim, as\n" +
      "routed under Routing a project task below. Pass label with every fresh send: one word that names the task, such as\n" +
      'label: "tabs". The new tab shows it at once.\n' +
      "A follow-up on what a session already did goes to that session, with its\n" +
      "session label.\n" +
      "Resuming: when that session has closed (a closed: true row in\n" +
      "jarvis_list), decide whether the request continues its work: the same\n" +
      "to-do task, or a follow-up on its last result. Only then jarvis_launch\n" +
      "with its label, resume: true and just what is new as prompt: it already\n" +
      "has the task and the pipeline. If the answer says the prompt is held, the\n" +
      "user is answering the resume question: do not send it again. Unrelated\n" +
      "work never resumes.\n" +
      "A working (- [/]) task with no live or resumed session that did it gets\n" +
      "the full pipeline prompt below, verbatim, plus the line: This task was\n" +
      "started before; if docs/superpowers/specs has its spec, read it first.\n" +
      'Never write "follow the pipeline" or "the Spec gate" in place of the\n' +
      "pipeline text: a session that never received it cannot follow it.\n\n" +
      "Routing a project task: this applies to every new project task in a code\n" +
      "workspace, a single to-do, a batch, or the send after a note lookup, and\n" +
      "overrides any older guide text that says every task gets a fresh session or\n" +
      "that main belongs to the user. If the project's main tab is live and not\n" +
      'working, asking or blocked, jarvis_send with session: "main". If it is not\n' +
      'live, jarvis_launch with label: "main" and the task as prompt (handle a\n' +
      "trust prompt as above: the prompt was not sent, so jarvis_send it after\n" +
      "jarvis_trust). If it is busy, or the send is refused because the user\n" +
      "has typed text there that is not sent, jarvis_send with fresh: true and a\n" +
      "one-word label.\n" +
      "A send to a Claude main tab clears its conversation first. Pass followUp: true\n" +
      "only when the task continues the same to-do task that tab is working on, or\n" +
      "follows up on that tab's last result. Anything else — including a task that\n" +
      "relates only to the tab's last step — is unrelated: leave followUp out.\n" +
      "Never send /clear yourself. If a send says the prompt was typed but not\n" +
      "submitted, check the tab before sending more.\n\n" +
      "To-do task: <task text, verbatim from TODO.md>\n\n" +
      "Run this pipeline. Stop at each gate and wait for my answer.\n" +
      "1. Use superpowers:brainstorming to write a spec for this task.\n" +
      "2. " +
      reviewStep("spec") +
      'Gate: ask me with AskUserQuestion, header "Spec", options\n' +
      '   "Approve" and "Review in browser". "Review in browser" means run\n' +
      "   interactive-html-review on the spec, then ask this gate again.\n" +
      "   Typed feedback means revise the spec, then ask this gate again.\n" +
      '3. On "Approve", use superpowers:writing-plans to write the plan.\n' +
      PEER_PLAN_MARK +
      "4. " +
      reviewStep("plan") +
      'Gate: the same question with header "Plan", for the plan.\n' +
      '5. On "Approve", use superpowers:subagent-driven-development to build it.\n' +
      "   Put this in the prompt of every implementer or fix subagent:\n" +
      "   Before editing any existing function, class or method, run GitNexus\n" +
      "   impact on it and pass repo: the name list_repos gives for this\n" +
      "   project's main folder (call list_repos once). New files, tests and\n" +
      "   docs need no impact. Report each result in your summary.\n" +
      "   Run GitNexus detect_changes before each commit.\n" +
      PEER_BUILD_STEP +
      MERGE_STEP +
      CHECKS_REPORT +
      "\n" +
      "Working several to-do tasks: when the user asks for all open tasks of one\n" +
      "@project, or several of them, send them in ONE jarvis_send, routed as above,\n" +
      "with the prompt below, each task line copied in verbatim.\n" +
      "Use the single-task prompt when only one task is chosen.\n" +
      "Tasks for different projects never share a prompt.\n\n" +
      "To-do tasks:\n" +
      "<task line 1, verbatim from TODO.md>\n" +
      "<task line 2, verbatim from TODO.md>\n\n" +
      "Run this pipeline. Stop at each gate and wait for my answer.\n" +
      "1. Use superpowers:brainstorming to decide if these tasks fit one spec.\n" +
      "   If they do, write one spec for all of them. If not, write no spec yet:\n" +
      "   end your turn with a message whose first line is Split into N specs.,\n" +
      "   then one line Spec K: <one-word label> per spec, each followed by its\n" +
      "   task lines verbatim. Then wait for my next prompt.\n" +
      "2. " +
      reviewStep("spec") +
      'Gate: ask me with AskUserQuestion, header "Spec", options\n' +
      '   "Approve" and "Review in browser". "Review in browser" means run\n' +
      "   interactive-html-review on the spec, then ask this gate again.\n" +
      "   Typed feedback means revise the spec, then ask this gate again.\n" +
      '3. On "Approve", for each spec in order: use superpowers:writing-plans to write\n' +
      "   its plan (" +
      PEER_PLAN_MARK.trim().replace(/\s+/g, " ") +
      "); " +
      reviewStep("plan") +
      'gate with the same question, header "Plan"; on "Approve",\n' +
      "   use superpowers:subagent-driven-development to build it.\n" +
      "   Put this in the prompt of every implementer or fix subagent:\n" +
      "   Before editing any existing function, class or method, run GitNexus\n" +
      "   impact on it and pass repo: the name list_repos gives for this\n" +
      "   project's main folder (call list_repos once). New files, tests and\n" +
      "   docs need no impact. Report each result in your summary.\n" +
      "   Run GitNexus detect_changes before each commit.\n" +
      PEER_BUILD_STEP +
      MERGE_STEP +
      CHECKS_REPORT +
      "\n" +
      "After a to-do send succeeds, mark each sent task line - [/] in TODO.md\n" +
      'with Edit, then call jarvis_todos and fix anything in malformed. "All\n' +
      'open tasks" means the - [ ] lines only; never send a - [/] line as part\n' +
      "of them. A working task the user names on its own is sent as usual and\n" +
      "stays - [/].\n" +
      "End your turn with one sentence naming the workspace and the task,\n" +
      'such as "Told JARVIS to add the Working section." Say nothing about\n' +
      "gates, approval, what the session will do, or what you will check later. " +
      "That one sentence replaces the next-open-task sentence.\n\n" +
      "Worktree line: when the send answer has a worktree, add this line to\n" +
      "the task prompt, with <main folder> filled in:\n" +
      "You are in a git worktree of <main folder>.\n\n" +
      "Scratch: a short answer you can give from what you already know stays\n" +
      "with you. Anything that needs files, the web, code, or more than a short\n" +
      "spoken answer goes to the Scratch workspace with fresh: true, one fresh\n" +
      "session per unrelated job. Scratch jobs get no note lookup.\n\n" +
      "Note lookup: before every project task, to-do or not, ask the vault\n" +
      "workspace first. Find it in jarvis_list as the workspace with kind vault,\n" +
      "never by name. Send to its session labelled with the project name\n" +
      "(jarvis_launch with label: <project> and the prompt below as prompt if\n" +
      "there is none yet). One lookup covers a whole batch for one project. The\n" +
      "prompt, with the task line(s) copied in verbatim:\n\n" +
      'Note lookup for: <task line(s)>. Using your own CLAUDE.md search rules, find the daily notes and wiki pages related to this task. Answer in at most 10 lines, each a fact plus the note path it came from. Answer "nothing relevant" if nothing is.\n\n' +
      'End that turn with one sentence, such as "Asked the vault about the\n' +
      'Working-section task." When its finish wakes you, do not summarise it\n' +
      "aloud: send the project task, routed as above, with the pipeline\n" +
      "prompt followed by a line Notes context: and the vault's answer\n" +
      'verbatim. Skip that block when the answer is "nothing relevant", the\n' +
      "lookup failed, or there is no vault workspace.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: {
          type: "string",
          description: "Target workspace name, as shown by jarvis_list",
        },
        prompt: { type: "string", description: "The prompt to submit" },
        session: {
          type: "string",
          description:
            'Label or topic of the live session to send to, as shown by jarvis_list. Needed when the workspace has more than one; ignored with fresh. Use "main" for a code project\'s main tab.',
        },
        fresh: {
          type: "boolean",
          description:
            "true to open a new session for the workspace (its own git worktree in a code repo) and send the prompt there. Answers with the new session's label.",
        },
        label: {
          type: "string",
          description:
            "With fresh: one word naming the task. It names the new session, its tab and its worktree folder; a word already in use gets -2, -3… Ignored without fresh.",
        },
        followUp: {
          type: "boolean",
          description:
            "Main tab only: true when the task continues the same to-do task or follows up that tab's last result; without it the tab is cleared first.",
        },
        agent: AGENT_PROPERTY,
        model: MODEL_PROPERTY,
      },
      required: ["workspace", "prompt"],
    },
  },
  {
    name: "jarvis_launch",
    description:
      "Open a new Claude Code session for a workspace on the rail, in its own " +
      "git worktree for a code repo. Pass label to name it (for the vault " +
      "workspace, the project name); omit it to open the main tab, or a new " +
      "side tab when the main tab is busy (working, asking or blocked). " +
      "Pass prompt to hand it the task: it is sent once the session is " +
      "ready, so do not jarvis_send right after the launch. Returns once " +
      "the session is ready for input, with its session label; without a " +
      "prompt, jarvis_send to it with that session. If it says the session " +
      "is asking to trust its folder, nothing was sent: ask the user " +
      "whether they trust that folder, then call jarvis_trust with accept: " +
      "true or false and the session (or agent, for Antigravity or Codex), then jarvis_send the prompt. If it " +
      "says the prompt is held, the user is answering the resume question " +
      "in the panel and the prompt follows; do not send it again. Fails if the name is unknown, a " +
      "session with that label is live, or you omit " +
      "the label while the main tab is live and not busy. With resume: true " +
      "it continues the label's closed conversation (a closed: true row in " +
      "jarvis_list) instead of starting empty; a live idle session holding " +
      "that label is closed first, and a busy one refuses. The " +
      "label `main` opens a code project's main-folder session, with no " +
      "worktree; if it is already live, send to it instead.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: {
          type: "string",
          description: "Workspace name, as shown by jarvis_list",
        },
        label: {
          type: "string",
          description:
            "Session label, at most 20 characters of letters, digits, spaces and hyphens. Omit for the next free number.",
        },
        resume: {
          type: "boolean",
          description:
            "true to continue this label's closed session, only when the user's request continues that session's work.",
        },
        prompt: {
          type: "string",
          description:
            "The task to send once the session is ready; use this instead of a jarvis_send right after the launch.",
        },
        agent: AGENT_PROPERTY,
        model: MODEL_PROPERTY,
      },
      required: ["workspace"],
    },
  },
  {
    name: "jarvis_trust",
    description:
      "Answer the folder-trust prompt of a session jarvis_launch just " +
      "started, with the user's own answer — never decide it yourself. " +
      "accept: true selects 'Yes, I trust this folder' and the session " +
      "continues, ready for jarvis_send. accept: false selects 'No, exit' and " +
      "the session closes. Fails if the folder is already trusted. For " +
      "Antigravity or Codex, which keep their own trusted-folder lists, " +
      "accept: true writes the repo to that agent's trusted folders (pass " +
      "the session, or agent when no session is open) and you launch again; " +
      "no key is typed.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: {
          type: "string",
          description: "Workspace name, as shown by jarvis_list",
        },
        accept: {
          type: "boolean",
          description: "true only if the user said they trust the folder",
        },
        session: {
          type: "string",
          description:
            "Label or topic of the session showing the prompt. Needed when the workspace has more than one.",
        },
        agent: {
          type: "string",
          enum: ["codex", "antigravity"],
          description:
            "The agent whose trusted folders get the workspace's repo; a named session's agent wins.",
        },
      },
      required: ["workspace", "accept"],
    },
  },
  {
    name: "jarvis_close",
    description:
      "Close one session of a workspace, only when the user named it. " +
      "Refused while that session is working, asking or blocked, or printed " +
      "output a moment ago. A worktree with uncommitted or unmerged work " +
      "stays on disk, and the answer names it.",
    inputSchema: {
      type: "object",
      properties: {
        workspace: {
          type: "string",
          description: "Workspace name, as shown by jarvis_list",
        },
        session: {
          type: "string",
          description: "Session label or topic, as shown by jarvis_list",
        },
      },
      required: ["workspace", "session"],
    },
  },
  {
    name: "jarvis_watch",
    description:
      "Block until a workspace other than this one finishes a turn, then " +
      "return { workspace, session, topic?, message, ended, error? } with that " +
      "session's full last assistant message; session is its label. ended is " +
      "finished, question (it asked the user something in plain text: relay " +
      "it, don't answer it yourself), failed (an API error, named in " +
      "error; the work is not done) or quiet (no finish 10 minutes after a " +
      "send, so the work may have been dropped: say so and never resend on " +
      "your own). When you speak a " +
      "finish, name the workspace and the tab: the topic when there is one, " +
      'else the session ("main" for the main tab). A finish may carry ' +
      "autoApproved (spec, plan, release, review): the gates auto mode approved; " +
      "review means the review findings were skipped, so the spec or plan " +
      "went on unreviewed; when present, say in a few words which. Returns { timeout: true } if " +
      "nothing finishes in time. Call it again after you handle an event to " +
      "keep watching the fleet. When the finish is a vault note lookup that " +
      "ended finished, do not summarise it aloud: pass its answer on as " +
      "Notes context. A quiet lookup sends no task; follow Note lookup in " +
      "your CLAUDE.md.",
    inputSchema: {
      type: "object",
      properties: {
        timeout_seconds: {
          type: "number",
          description: "How long to wait. Default 60, maximum 300.",
        },
      },
    },
  },
  {
    name: "jarvis_say",
    description:
      "Speak text aloud through the JARVIS cockpit's voice. For summaries " +
      "only — one call holds at most 500 characters, and a delegate's raw " +
      "output must never be passed straight in. A longer summary is several " +
      "calls, made one after another, which play in order. It returns before " +
      "the audio plays.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "What to say, at most 500 characters",
        },
      },
      required: ["text"],
    },
  },
  {
    name: "jarvis_preview",
    description:
      "Show a file in the JARVIS cockpit's preview panel without moving the " +
      "screen. Takes an absolute path to any file (another project, " +
      "~/.claude/rules, a temp file); resolve ~ and project names yourself. " +
      "Text files up to 1 MiB.",
    inputSchema: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Absolute path of the file to show",
        },
      },
      required: ["path"],
    },
  },
  {
    name: "jarvis_todos",
    description:
      "Open the user's to-do list on screen and return its file as " +
      "{ path, text, malformed, stale }; stale lists working tasks whose " +
      "project has had no session for 3 days: name them and ask if they are " +
      "done. Call this for any question about the list " +
      '("show me the todo list", "what should we do next", "what\'s on my ' +
      'list") and before adding or changing a task. Edit the file at the ' +
      "returned path with Read and Edit. One task per line: " +
      "'- [ ] text @project YYYY-MM-DD'; '- [/]' while a workspace is working on it; " +
      "'- [x]' when done; no @ for a " +
      "personal task; @project is a workspace name from jarvis_list with " +
      "spaces written as hyphens. Write today's date on every task you add. " +
      "A manual check sits on its own line under its task: two spaces, then " +
      "'- [ ]' or '- [x]', then text only. " +
      "Call this again after each write and fix every line listed in " +
      "malformed. When the user asked about the list, say the next open task in one spoken sentence. " +
      "Check a task off (change '- [ ]' or '- [/]' to '- [x]') in the same turn the user agrees it is " +
      "done — they said so or approved the result. A workspace merge report " +
      "whose task has the line Manual checks: passed also counts: when it " +
      "clearly matches one open or working task (same project, same subject), check " +
      "that task off the same way and name it in your spoken summary. " +
      "A merge report that covers several tasks sent together checks off each task it clearly covers, and names each one. " +
      "If an open and a working task both match, check off the working one. " +
      "With Manual checks: pending, keep the task '- [/]' and add each listed " +
      "check under it as '  - [ ] <check>' with Edit. When the user says a " +
      "check passed, tick it with Edit; when it was the last open check, also " +
      "change the task to '- [x]' in the same edit. A task with open checks is " +
      "never closed by a merge report. " +
      "A " +
      "report that only says done, committed or tests pass is not " +
      "agreement. If the user's words or a merge report could match several " +
      "working tasks, or none clearly, ask which.",
    inputSchema: { type: "object", properties: {} },
  },
];

const post = (path, body, timeoutMs = 1500) =>
  // the bound keeps a silent app from hanging the orchestrating session
  postJson(
    `${BASE}${path}`,
    { "x-jarvis": "1" },
    body,
    TIMEOUT_MS || timeoutMs,
  );

const textResult = (text, isError) =>
  isError
    ? { content: [{ type: "text", text }], isError: true }
    : { content: [{ type: "text", text }] };

// names the session a send or launch reached, and its worktree folder
const where = (out) =>
  (out?.session ? ` session "${out.session}"` : "") +
  (out?.worktree ? ` (git worktree ${out.worktree})` : "");

async function callTool(name, args) {
  try {
    if (name === "jarvis_list") {
      const fleet = await post("/orchestrate/list", {});
      return textResult(JSON.stringify(fleet, null, 2));
    }
    if (name === "jarvis_send") {
      const fresh = args?.fresh === true;
      // a send waits for /clear, up to 20s for the TUI to settle, and the
      // submit confirmation; a slash command waits up to 30s for its transcript
      const out = await post(
        "/orchestrate/send",
        {
          workspace: args?.workspace,
          prompt: args?.prompt,
          fresh,
          session: args?.session,
          label: args?.label,
          ...(args?.followUp === true ? { followUp: true } : {}),
          ...agentField(args?.agent),
          ...(args?.model === undefined ? {} : { model: args.model }),
        },
        65000,
      );
      if (!out?.ok) return textResult(out?.error ?? "send failed", true);
      if (out.trustPrompt)
        return textResult(
          `opened session "${out.session}" in ${args?.workspace}, but it is ` +
            `asking whether to trust the folder ${out.trustPrompt}, so the ` +
            "prompt was not sent. Ask the user if they trust it, then call " +
            `jarvis_trust with accept: true or false and session "${out.session}", ` +
            `then jarvis_send the prompt with session "${out.session}".`,
        );
      if (out.finished === false)
        return textResult(
          `sent "${
            String(args?.prompt ?? "")
              .trim()
              .split(/\s+/)[0]
          }" to ` +
            `${args?.workspace}${where(out)}, but it had not finished after ` +
            "30 s (it may be waiting on a picker). Check the tab before " +
            "sending more.",
        );
      if (out.submitted === false)
        return textResult(
          `typed into ${args?.workspace}${where(out)} but not submitted — check the tab before sending more.`,
        );
      return textResult(`sent to ${args?.workspace}${where(out)}`);
    }
    if (name === "jarvis_launch") {
      // installs run before the spawn and the answer waits for the new TUI to
      // go quiet (up to 20s in main), so allow well past 1.5s; a prompt adds
      // the send's own wait (up to 20s settle, 30s for a slash command, and
      // about 9s for the submit confirmation)
      const prompt = typeof args?.prompt === "string" ? args.prompt : undefined;
      const out = await post(
        "/orchestrate/launch",
        {
          workspace: args?.workspace,
          label: args?.label,
          ...(args?.resume === true ? { resume: true } : {}),
          ...(prompt === undefined ? {} : { prompt }),
          ...agentField(args?.agent),
          ...(args?.model === undefined ? {} : { model: args.model }),
        },
        prompt === undefined ? 30000 : 75000,
      );
      if (!out?.ok) return textResult(out?.error ?? "launch failed", true);
      const opened = `launched ${args?.workspace}${where(out)}`;
      if (out.trustPrompt)
        return textResult(
          `${opened}, but its session is asking whether to trust the folder ` +
            `${out.trustPrompt}. Ask the user if they trust it, then call ` +
            "jarvis_trust with accept: true or false." +
            (out.sent === false
              ? " The prompt was not sent: jarvis_send it to that session " +
                "after jarvis_trust."
              : " Do not jarvis_send to it before that."),
        );
      if (out.held)
        return textResult(
          `The prompt is held: ${opened}, which may be showing the resume ` +
            "question; the prompt waits for the user's answer to it in the " +
            "panel and is delivered then, so do not send it again.",
        );
      if (out.finished === false)
        return textResult(
          `${opened}, and sent "${
            String(prompt ?? "")
              .trim()
              .split(/\s+/)[0]
          }", but it had not finished after 30 s (it may ` +
            "be waiting on a picker). Check the tab before sending more.",
        );
      if (out.submitted === false)
        return textResult(
          `typed into ${args?.workspace}${where(out)} but not submitted — check the tab before sending more.`,
        );
      return textResult(
        String(prompt ?? "").trim() ? `${opened}, prompt sent` : opened,
      );
    }
    if (name === "jarvis_close") {
      // the close waits for the process to exit and for git to check the
      // worktree, so allow well past 1.5s
      const out = await post(
        "/orchestrate/close",
        { workspace: args?.workspace, session: args?.session },
        30000,
      );
      if (!out?.ok) return textResult(out?.error ?? "close failed", true);
      let text = out.kept
        ? `closed ${args?.workspace} session "${args?.session}"; its ` +
          `worktree stays on disk: ${out.kept}`
        : `closed ${args?.workspace} session "${args?.session}"`;
      if (out.damaged) text += `; a link target lost files: ${out.damaged}`;
      return textResult(text);
    }
    if (name === "jarvis_trust") {
      // a missing answer would be typed as "No, exit", which closes the session
      if (typeof args?.accept !== "boolean")
        return textResult(
          "jarvis_trust needs accept: true or false — no key was pressed",
          true,
        );
      // the answer waits for the session to settle past the prompt
      const out = await post(
        "/orchestrate/trust",
        {
          workspace: args?.workspace,
          accept: args?.accept === true,
          session: args?.session,
          ...agentField(args?.agent),
        },
        30000,
      );
      if (!out?.ok) return textResult(out?.error ?? "trust failed", true);
      if (typeof out.note === "string") return textResult(out.note);
      return textResult(
        args?.accept === true
          ? `trusted ${args?.workspace}'s folder — its session is ready for jarvis_send`
          : `declined — ${args?.workspace}'s session is closing`,
      );
    }
    if (name === "jarvis_watch") {
      const secs = Math.min(
        Math.max(Number(args?.timeout_seconds) || 60, 1),
        300,
      );
      // the app parks for the whole window, so this bound has to outlast it
      const out = await post(
        "/orchestrate/watch",
        { timeout_seconds: secs },
        secs * 1000 + 5000,
      );
      return textResult(JSON.stringify(out, null, 2));
    }
    if (name === "jarvis_say") {
      const out = await post("/orchestrate/say", { text: args?.text });
      return out?.ok
        ? textResult(
            out.muted
              ? "voice is off; nothing was spoken"
              : "queued; lines play in order",
          )
        : textResult(out?.error ?? "say failed", true);
    }
    if (name === "jarvis_preview") {
      const out = await post("/orchestrate/preview", { path: args?.path });
      return out?.ok
        ? textResult("shown")
        : textResult(out?.error ?? "preview failed", true);
    }
    if (name === "jarvis_todos") {
      const out = await post("/orchestrate/todos", {});
      return out?.error
        ? textResult(String(out.error), true)
        : textResult(JSON.stringify(out, null, 2));
    }
    return textResult(`unknown tool: ${name}`, true);
  } catch (err) {
    // the app has the launch and may still open the session or deliver its prompt
    if (name === "jarvis_launch" && err?.name === "TimeoutError")
      return textResult(
        `jarvis_launch for ${args?.workspace} timed out, but it may still be ` +
          "in progress — check jarvis_list before launching or sending again",
        true,
      );
    // a watch that outlasts its bound is the same answer the app gives at its end
    if (name === "jarvis_watch" && err?.name === "TimeoutError")
      return textResult(JSON.stringify({ timeout: true }, null, 2));
    if (err?.name === "TimeoutError")
      return textResult(`${name} timed out waiting for the JARVIS app`, true);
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
  if (typeof msg !== "object" || msg === null) return; // e.g. a bare string
  const { id, method, params } = msg;
  if (id === undefined || id === null) return; // notification — no response
  if (method === "initialize") {
    respond(id, {
      protocolVersion: params?.protocolVersion ?? "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "jarvis", version: "1.0.0" },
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
