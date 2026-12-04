# Agent Adapters, Part 1 (Seam and Codex) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A JARVIS tab can run Codex instead of Claude Code, with status, graph highlights, finish wake-up and safe `jarvis_send`, while Claude tabs behave as today.

**Architecture:** A registry of agent adapters in `src/main/agents/` (built like `graph-sources/`). Each adapter gives the PTY command, the launch preparation and a `normalize` that turns its raw hook payload into Claude-shaped payloads, so the five mappers stay unchanged. Codex hooks arrive through `-c` flags on the command line, and a ready gate plus an "ended turn" rule keep `jarvis_send` out of open Codex prompts.

**Tech Stack:** Electron main (TypeScript), node-pty, vitest, plain `.mjs` hook scripts, React renderer with `ui/Segmented.tsx`.

**Spec:** `docs/superpowers/specs/2026-11-12-agent-adapters-codex-design.md` (read it first; section numbers below point into it).

## Global Constraints

- Claude tabs do not change. Existing tests pass; the only allowed test edits are import paths of `claudeCommand` and `CLAUDE_MODELS`.
- The five mappers (`event-mapper.ts`, `status-mapper.ts`, `ask-mapper.ts`, `session-start.ts`, `text-question-mapper.ts`) do not change, except one optional field on `RawHookEvent`.
- Nothing types Enter into an open prompt. No JARVIS hook prints a reply for a Codex event.
- No file is written into a user's repo or into `~/.codex` (unless Task 1 forces the `hooks.json` fallback of spec section 3).
- No `--dangerously-bypass-hook-trust`. No `--model` flag for Codex.
- The `isSelf` main agent always runs Claude.
- `docs/` is gitignored: never stage this plan or the spec. `CLAUDE.md` is Sam's to commit.
- Before editing an existing function, run GitNexus `impact` on it with `repo: "JARVIS"` and report the risk.
- Each task ends green: `npm test`, `npx eslint .`, `npx tsc --noEmit`. Commit messages are `type: description`, with no co-author line.
- Hook scripts stay plain `.mjs`. Paths from hooks may be Windows paths: normalise `\` to `/`.
- UI work needs a mock-up from `docs/design-system/design-system.md` that Sam approves before app code (Task 9).

## Review Focus

1. **Codex wraps or shapes the command in a way the fixtures did not show** (array form, nested quotes, `cd x && cat y`). Expected: no Read and no Grep, the raw `Bash` call line still shows, nothing throws. Test in Task 3.
2. **The first Codex hook never arrives** (hooks not approved, folder trust question open). Expected: the prompt is not sent and the result says the tab waits on Sam. Test in Task 8.
3. **A send to a Codex tab after Esc or a stale idle.** Expected: refused, and the error names `fresh: true`. Test in Task 8.
4. **`codex.exe` is missing or the hash folder moved after an app update.** Expected: "Codex not found" notice, nothing launches, no worktree is left behind. Test in Task 6.
5. **A closed Codex tab is offered for resume as a Claude conversation.** Expected: a Codex session is never recorded in the closed list in part 1. Test in Task 7.

## File Structure

```
src/shared/types.ts                  + AgentId, SessionStatus.agent
src/shared/session-id.ts             new: isSessionId (moved, pty-manager re-exports it)
src/main/agents/index.ts             new: AgentAdapter type, AGENTS registry, agentById
src/main/agents/claude.ts            new: claudeCommand + CLAUDE_MODELS (moved), Claude adapter
src/main/agents/codex.ts             new: Codex adapter (command, normalize)
src/main/agents/codex-locate.ts      new: finds the Codex program
src/main/agents/shell-reads.ts       new: read/search parser for a shell command
src/main/agents/patch-paths.ts       new: apply_patch text -> edited/added paths
src/main/agents/ready-gate.ts        new: starting/ready/used state per session key
src/main/http-listener.ts            normalize + runMappers
src/main/pty-manager.ts              optional command + JARVIS_AGENT env
src/main/index.ts                    launch path, restore, closed list, IPC
src/main/orchestrate.ts              agent option, two Codex send rules
src/main/sessions.ts, session-restore.ts   + agent field
src/hook/forward.mjs, src/hook/mcp.mjs     jarvis_agent, agent param
src/renderer/terminal/*              Segmented control, Codex mark, hidden features
tests/fixtures/codex/                recorded payloads
tests/main/agents/*.test.ts          one test file per new module
```

---

### Task 1: Record real Codex payloads (the gate)

No app code. This task decides facts that later tasks read.

**Files:**
- Create: `scripts/record-codex-hooks.mjs` (reads stdin, writes `<n>-<hook_event_name>.json` into the folder given as `argv[2]`, prints nothing, exits 0)
- Create: `tests/fixtures/codex/*.json`, `tests/fixtures/codex/FINDINGS.md`

- [ ] **Step 1:** Write `scripts/record-codex-hooks.mjs`.
- [ ] **Step 2:** In a scratch folder outside any real project, start `codex.exe` (found under `%LOCALAPPDATA%\OpenAI\Codex\bin\*\`) with one `-c hooks.<Event>=[{matcher="*",hooks=[{type="command",command="node \"<script with / separators>\" \"<out dir>\""}]}]` flag for each of: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PermissionRequest`, `Stop`, `Interrupt`.
- [ ] **Step 3:** Run four turns: a read-only task ("read README and search for a word"), one small edit, one command you deny, one Esc mid-turn. Then ask a plan-mode question if Codex offers one. Close, then run `codex resume <session_id>`.
- [ ] **Step 4:** Copy the bodies into `tests/fixtures/codex/` with these names: `session-start.json`, `user-prompt.json`, `pre-bash-read.json`, `pre-bash-search.json`, `pre-other.json`, `post-apply-patch.json`, `permission-request.json`, `stop.json`, `interrupt.json`. Replace the scratch path with `C:/work/demo` and remove any personal text.
- [ ] **Step 5:** Write `FINDINGS.md` with one line per question, each answered yes/no plus evidence:
  1. Can `-c` set hooks? 2. Does the `/hooks` approval hold on the next launch with the same `-c` text? 3. Is `tool_input.command` a string or an array? 4. Is the command wrapped in a shell (`powershell -Command`, `bash -lc`)? 5. Does `Interrupt` fire on Esc? 6. Does the "clamping Interrupt hook timeout" warning show? 7. Is a plan-mode question hooked, and under which `tool_name`? 8. Does `SessionStart` fire before or after the folder trust question and the hook approval? 9. Is `session_id` a UUID? 10. Does `codex resume <id>` work, also for a compressed rollout?
- [ ] **Step 6: Gate.** If answer 1 is no, later tasks use the `hooks.json` fallback of spec section 3. If hooks do not fire at all, or a fact is false and the spec names no fallback, stop and report to Sam.
- [ ] **Step 7:** Commit `scripts/record-codex-hooks.mjs` and `tests/fixtures/codex/` as `test: record Codex hook payloads`.

---

### Task 2: The registry, with Claude behind it

**Files:**
- Create: `src/shared/session-id.ts`, `src/main/agents/index.ts`, `src/main/agents/claude.ts`
- Modify: `src/shared/types.ts`, `src/main/pty-manager.ts`, `src/main/event-mapper.ts` (one field), `tests/main/pty-manager.test.ts` (imports only)
- Test: `tests/main/agents/registry.test.ts`

**Interfaces (Produces):**

```ts
// src/shared/types.ts
export type AgentId = "claude" | "codex";

// src/main/agents/index.ts
export interface AgentFeatures {
  transcript: boolean; askPanel: boolean; permissionCard: boolean;
  statusLine: boolean; slashList: boolean; trustCheck: boolean; resume: boolean;
}
export interface AgentCommandOpts {
  dangerous: boolean; model?: string; resume: boolean | string; forwardPath: string;
}
export interface AgentAdapter {
  id: AgentId;
  features: AgentFeatures;
  /** null = the program was not found */
  command(opts: AgentCommandOpts): Promise<{ file: string; args: string[] } | null>;
  /** false = the preparation failed (reported as hooksOk) */
  prepare(ctx: { cwd: string; ws: Workspace; forwardPath: string; mcpPath: string }): Promise<boolean>;
  normalize(raw: Record<string, unknown>): RawHookEvent[];
}
export const AGENTS: readonly AgentAdapter[];          // [claude] now, [claude, codex] after Task 6
export function agentById(id: unknown): AgentAdapter;  // unknown or absent id -> claude
```

- `RawHookEvent` gets `jarvis_agent?: string; // set by forward.mjs from the PTY's JARVIS_AGENT`.
- `isSessionId` moves to `src/shared/session-id.ts`; `pty-manager.ts` keeps `export { isSessionId } from "../shared/session-id"` so its importers stay as they are.
- `claudeCommand` and `CLAUDE_MODELS` move unchanged to `agents/claude.ts`. The Claude adapter: all features true; `command` wraps `claudeCommand`; `prepare` runs `ensureHooks(cwd, forwardPath)` and `ensureMcp(ws, mcpPath)` and returns both ok; `normalize` returns `[raw]`.
- `ptyManager.launch` gets one more optional last parameter `agent?: { id: AgentId; file: string; args: string[] }`. Without it, it calls `claudeCommand` as today and sets no new env. With it, it spawns `file`/`args` and adds `JARVIS_AGENT: agent.id` to the env.

- [ ] **Step 1: Failing tests** in `tests/main/agents/registry.test.ts`:
  - `agentById(undefined).id === "claude"`, `agentById("nope").id === "claude"`.
  - Claude `normalize({ a: 1 })` returns an array holding the same object.
  - Claude `command({ dangerous: true, model: "opus", resume: false, forwardPath: "x" })` deep-equals `claudeCommand(true, "opus", false)`.
  - In `tests/main/pty-manager.test.ts` add: a launch with `agent: { id: "codex", file: "codex.exe", args: ["-c", "x"] }` spawns exactly that file and args with `env.JARVIS_AGENT === "codex"`; a launch without it has no `JARVIS_AGENT` key.
- [ ] **Step 2:** Run `npx vitest run tests/main/agents tests/main/pty-manager.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3:** Implement the moves and the registry. Fix the two import paths in `tests/main/pty-manager.test.ts`.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit`, `npx eslint .`. Expected: all pass, no other test file edited.
- [ ] **Step 5:** Commit `refactor: put the Claude launch behind an agent registry`.

---

### Task 3: `shell-reads.ts`

**Files:** Create `src/main/agents/shell-reads.ts`; Test `tests/main/agents/shell-reads.test.ts`

**Interfaces (Produces):**

```ts
export interface ShellActivity { reads: string[]; searches: string[] } // file args; patterns
export function parseShellCommand(command: unknown): ShellActivity;    // never throws
```

Rules (spec section 5): accept a string, or an array joined with spaces if `FINDINGS.md` answer 3 says array. Remove one wrapper (`powershell`/`pwsh` ... `-Command`, `bash`/`sh` `-c`/`-lc`, `cmd /c`) and the quotes around its payload. Split on `|`, `;`, `&&`, `||`. First word of each part, compared without `.exe` and case-insensitive. Readers: `cat type Get-Content gc head tail sed nl less more bat`. Searchers: `rg grep Select-String sls findstr fd find Get-ChildItem ls dir`, and `git grep`. A reader's files are the words that are not flags (`-x`, `/x` is a path, not a flag) and contain `.`, `/` or `\`; a quoted `sed` script such as `'1,80p'` is not a path. A searcher's pattern is its first non-flag word, quotes removed.

- [ ] **Step 1: Failing tests**, one `it` per row:

| Input | reads | searches |
|---|---|---|
| `cat src/a.ts` | `["src/a.ts"]` | `[]` |
| `Get-Content -Path src\a.ts -TotalCount 40` | `["src\\a.ts"]` | `[]` |
| `sed -n '1,80p' src/a.ts` | `["src/a.ts"]` | `[]` |
| `rg -n "useHand" src` | `[]` | `["useHand"]` |
| `git grep foo` | `[]` | `["foo"]` |
| `cat a.md \| head -5; rg x .` | `["a.md"]` | `["x"]` |
| `powershell.exe -NoProfile -Command "Get-Content README.md"` | `["README.md"]` | `[]` |
| `bash -lc "cat a.ts && grep -n foo b.ts"` | `["a.ts"]` | `["foo"]` |
| `npm test` | `[]` | `[]` |
| `""`, `undefined`, `42`, `{}` | `[]` | `[]` |
| the `command` of `pre-bash-read.json` and `pre-bash-search.json` | the file / pattern the fixture names | |

- [ ] **Step 2:** Run `npx vitest run tests/main/agents/shell-reads.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement. Add the comment `// ponytail: first-word parser, best effort by design; a real shell tokenizer if reads go missing in daily use`.
- [ ] **Step 4:** Run the test. Expected: PASS.
- [ ] **Step 5:** Commit `feat: read file and search activity from a shell command`.

---

### Task 4: `patch-paths.ts`

**Files:** Create `src/main/agents/patch-paths.ts`; Test `tests/main/agents/patch-paths.test.ts`

**Interfaces (Produces):**

```ts
export interface PatchPaths { edited: string[]; added: string[] }
export function parsePatch(patch: unknown): PatchPaths; // never throws, no duplicates
```

`*** Add File: p` → `added`. `*** Update File: p` → `edited`. `*** Move to: p` → `edited` holds the new path and not the old one. `*** Delete File: p` → ignored.

- [ ] **Step 1: Failing tests:** one patch with all four headers gives `{ edited: ["src/new.ts", "src/b.ts"], added: ["src/c.ts"] }` (where `src/old.ts` moved to `src/new.ts`); non-string input gives two empty arrays; the patch text of `post-apply-patch.json` gives the paths that fixture names.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with one line scan.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: read edited and added files from an apply_patch text`.

---

### Task 5: The Codex adapter (`command`, `normalize`)

**Files:** Create `src/main/agents/codex.ts`; Test `tests/main/agents/codex.test.ts` (Task 6 adds the adapter to `AGENTS`)

**Interfaces:**
- Consumes: `parseShellCommand`, `parsePatch`, `AgentAdapter`, and `locateCodex(): Promise<string | null>` from Task 6 (inject it: `createCodexAdapter(locate)`, so this task tests with a stub).
- Produces: `export function createCodexAdapter(locate: () => Promise<string | null>): AgentAdapter` and `export function codexHookFlags(forwardPath: string, withInterrupt: boolean): string[]`.

Decisions:
- Features: only `resume` is true.
- `command`: `null` when `locate()` gives null. Args, in order: `["resume", id]` only when `resume` is a string that passes `isSessionId` (if `FINDINGS.md` answer 9 is no, validate with `/^[\w-]{1,64}$/` instead); `--dangerously-bypass-approvals-and-sandbox` when `dangerous`; then `codexHookFlags(...)`. `resume === true` and `model` are ignored. `file` is the located program, spawned directly (no `cmd.exe /c`).
- `codexHookFlags`: for each event a pair `"-c", "hooks.<Event>=[{matcher=\"<m>\",hooks=[{type=\"command\",command=\"node \\\"<forwardPath with / separators>\\\"\"}]}]"`. Matchers: `PreToolUse` `*`; `PostToolUse` `apply_patch|mcp__gitnexus__impact`; `UserPromptSubmit`, `PermissionRequest`, `Stop`, `SessionStart` and (only when `withInterrupt`) `Interrupt` have no `matcher` key. `withInterrupt` is a constant in `codex.ts`, set from `FINDINGS.md` answer 6 (false when the warning shows). Use the exact quoting that worked in Task 1.
- `prepare` returns `true` and writes nothing.
- `normalize` follows the table in spec section 5. Every output keeps `session_id`, `cwd`, `jarvis_session`, `jarvis_sent_at`, `jarvis_agent`, and has no `transcript_path`. `SessionStart` → `[]`. A `Bash` `PreToolUse` gives one `Read` payload per file (`tool_input: { file_path }`), one `Grep` payload per pattern (`tool_input: { pattern }`), and the raw payload itself when both lists are empty. Relative read paths are joined to `cwd`. `apply_patch` `PostToolUse` gives `Edit` per edited path and `Write` per added path (`tool_input: { file_path }`). `PermissionRequest` → `{ hook_event_name: "Notification", notification_type: "permission_prompt" }`. `Interrupt` → `Notification` with `idle_prompt`. If `FINDINGS.md` answer 7 names a hooked question tool, a `PreToolUse` of that tool → `tool_name: "AskUserQuestion", tool_input: {}`. Any unknown event → `[]`.

- [ ] **Step 1: Failing tests:**
  - Each fixture through `normalize`, asserting event name, `tool_name`, `tool_input` and that `transcript_path` is absent: `session-start` → `[]`; `user-prompt` → same event with `prompt`; `pre-bash-read` → `Read` with an absolute `file_path` under `C:/work/demo`; `pre-bash-search` → `Grep`; `pre-other` → unchanged tool name; `post-apply-patch` → `Edit`/`Write`; `permission-request` → `permission_prompt`; `interrupt` → `idle_prompt`; `stop` → `Stop` with `last_assistant_message`.
  - `normalize({})` and `normalize({ hook_event_name: "Nope" })` → `[]`.
  - A normalized `pre-bash-read` output through the real `mapStatusEvent` gives `kind: "working"`; the `permission-request` output gives `kind: "blocked"`; the `stop` output gives `kind: "idle"` with `ended` set.
  - `command` with a stub locate returning `"C:/x/codex.exe"`: `file` is that path; args contain no `--model`, no `--dangerously-bypass-hook-trust`, no `\` inside any `-c` value; `dangerous: true` adds the sandbox flag; `resume: "<uuid>"` starts the args with `["resume", "<uuid>"]`; `resume: "a & b"` adds no `resume`.
  - Stub locate returning `null` → `command` resolves `null`.
- [ ] **Step 2:** Run `npx vitest run tests/main/agents/codex.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: add the Codex agent adapter`.

---

### Task 6: `codex-locate.ts`

**Files:** Create `src/main/agents/codex-locate.ts`; Modify `src/main/agents/index.ts` (`AGENTS = [claude, createCodexAdapter(locateCodex)]`); Test `tests/main/agents/codex-locate.test.ts`

**Interfaces (Produces):**

```ts
export function locateCodex(env?: NodeJS.ProcessEnv, platform?: NodeJS.Platform): Promise<string | null>;
```

Order: `codex` (or `codex.exe`/`codex.cmd` on Windows) in a folder of `env.PATH`; then the `codex.exe` with the newest mtime under `%LOCALAPPDATA%\OpenAI\Codex\bin\*\`; then `/Applications/Codex.app/Contents/Resources/codex` on darwin. Never `~/.codex/.sandbox-bin`. No cache: it runs at each launch.

- [ ] **Step 1: Failing tests** with a temp folder as `LOCALAPPDATA` and an empty `PATH`: two hash folders → the newer `codex.exe` wins; no folder → `null`; a `codex.exe` on `PATH` wins over the app folder.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with `fs.promises`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: find the Codex program at each launch`.

---

### Task 7: Wire the listener, the forwarder and the launch path

**Files:**
- Create: `src/main/agents/ready-gate.ts`; Test `tests/main/agents/ready-gate.test.ts`
- Modify: `src/hook/forward.mjs`, `src/main/http-listener.ts`, `src/main/sessions.ts`, `src/main/session-restore.ts`, `src/main/workspace-status.ts` (carry one field), `src/main/index.ts`, `src/main/preload.ts`
- Test: `tests/hook/forward.test.ts`, `tests/main/http-listener.test.ts`, `tests/main/session-restore.test.ts`

**Interfaces (Produces):**

```ts
// ready-gate.ts
export type ReadyState = "starting" | "ready" | "used";
export function createReadyGate(): {
  open(key: string): void;                         // a Codex session launched: "starting"
  note(key: string, hookEventName: string): void;  // first hook -> "ready"; UserPromptSubmit -> "used"
  state(key: string): ReadyState | undefined;      // undefined = not a gated session
  wait(key: string, ms: number): Promise<boolean>; // true once not "starting"; false at the deadline
  forget(key: string): void;
};

// http-listener.ts
export interface MapperSinks {
  onEvent(e: ToolEvent): void; onStatus(e: StatusEvent): void;
  onAsk?(p: AskPrompt): void; onSessionStart?(s: SessionStart): void;
  getWorkspaces(): Workspace[];
}
export function runMappers(raw: RawHookEvent, sinks: MapperSinks, opts: { askPanel: boolean; offered: boolean }): void;
```

- `SessionInfo`, `SavedSession` and `SessionStatus` get `agent?: AgentId` (absent means Claude). `sessionOpened(key, worktree, now, agent?)` stores it on the row; no status rule changes.
- `startListener` gets one more optional last parameter `onHook?: (sessionKey: string, hookEventName: string) => void`, called with `raw.jarvis_session` before `normalize`.
- `/event` flow: parse → `agent = agentById(raw.jarvis_agent)` → `onHook` → `autoAnswer` only when `agent.id === "claude"` → reply → `for (const p of agent.normalize(raw)) runMappers(p, sinks, { askPanel: agent.features.askPanel, offered })`. `runMappers` holds the five existing `try` blocks; it skips `mapTextQuestion` when `askPanel` is false. A throwing `normalize` is caught and maps nothing.
- `forward.mjs`: adds `jarvis_agent: process.env.JARVIS_AGENT` beside `jarvis_session` when the env is set. Only if Task 1 forced the fallback: with `process.argv[2] === "codex"` and no `JARVIS_SESSION`, exit 0 before reading stdin.
- `launchSession` opts get `agent?: AgentId`. In `startSession`: `const adapter = ws.isSelf ? agentById("claude") : agentById(opts.agent)`; `hooksOk = await adapter.prepare(...)`; `const cmd = await adapter.command(...)`; when `cmd` is null return `{ ok: false, hooksOk, key, label, error: "Codex not found" }` after removing a worktree this launch created (same code as the spawn failure path). Pass `{ id, ...cmd }` to `ptyManager.launch`. Skip `userStatusLine` when `!features.statusLine`, skip `feed.follow` when `!features.transcript`. For Codex call `readyGate.open(key)`. `sessions.add` stores `agent`. `ptyManager` exit and `closeSession` call `readyGate.forget(key)`.
- `saveSessions` writes `agent`. The restore loop skips `hasSessionTranscript` when the saved agent's `features.transcript` is false, passes `agent`, and passes no `model` for Codex. If the resumed Codex PTY exits within `LAUNCH_SETTLE_DEADLINE_MS`, show the notice "Codex could not resume this session" and launch the same label fresh.
- `rememberClosed` returns early for a session whose agent has `features.transcript === false`. Comment: `// ponytail: a closed Codex tab is not offered for resume; add agent to ClosedSession when that is wanted`.
- `pty-launch` IPC and `preload.ts` `ptyLaunch` get a trailing `agent?: string`; main passes it through `agentById(...).id`.

- [ ] **Step 1: Failing tests:**
  - `ready-gate`: `open` → `"starting"`; `note(k, "SessionStart")` → `"ready"` and a pending `wait` resolves `true`; `note(k, "UserPromptSubmit")` → `"used"`; `wait` on a silent key resolves `false` at the deadline (fake timers); `state("unknown")` is `undefined`; `note` on a key never opened does nothing.
  - `forward.test.ts`: with `JARVIS_AGENT=codex` the posted body has `jarvis_agent: "codex"`; without it the body has no such key; a Codex `PreToolUse` body prints nothing to stdout even when the listener replies with a hook output.
  - `http-listener.test.ts`: a POST of `pre-bash-read.json` plus `jarvis_agent: "codex"` calls `onEvent` with a read event; a POST of `stop.json` with `jarvis_agent: "codex"` whose message ends on a question calls `onStatus` and does **not** call `onAsk`; the same body without `jarvis_agent` behaves as today; `autoAnswer` is not called for a Codex body; `onHook` receives the session key and event name.
  - `session-restore.test.ts`: an entry with `agent: "codex"` round-trips; an entry without `agent` reads as before.
- [ ] **Step 2:** Run the four test files. Expected: FAIL.
- [ ] **Step 3:** Implement. Run GitNexus `impact` first on `startListener`, `startSession`, `launchSession`, `rememberClosed`, `sessionOpened`.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit`, `npx eslint .`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: route Codex hooks through the agent adapter and launch Codex sessions`.

---

### Task 8: Orchestrator (`agent` option, two send rules)

**Files:** Modify `src/main/orchestrate.ts`, `src/main/http-listener.ts` (`/orchestrate/launch` and `/orchestrate/send` parse `agent`), `src/hook/mcp.mjs`, `src/main/index.ts` (deps); Test `tests/main/orchestrate.test.ts`, `tests/hook/mcp.test.ts`

**Interfaces:**
- Consumes: `ReadyState`, `agentById`, `SessionInfo.agent`.
- Produces: `deps.launch(ws, label, resumeId?, agent?)`; `deps.readyState(key): ReadyState | undefined`; `deps.waitReady(key): Promise<boolean>` (index.ts wires it to `readyGate.wait(key, LAUNCH_SETTLE_DEADLINE_MS)`); `SendOptions.agent?: AgentId`; `launch(target, label?, resume?, agent?)`; `needsUser?: string` on the ok shapes of `DeliveredResult` and `LaunchResult`; `FleetEntry.agent: AgentId`.

Exact copy:
- `NEEDS_USER = "Codex is waiting on the user in its terminal (folder trust or hook approval) — prompt not sent"`
- Live refusal: `` `${ws.name}'s Codex session "${s.label}" has not ended its turn — wait for its finish, or send with fresh: true` ``

Rules:
- `open(...)` takes `agent`. When the adapter's `features.trustCheck` is false it does not call `deps.isTrusted` and returns no `trustPrompt`. After the settle wait, for a gated session it awaits `deps.waitReady(key)` and returns `ready`.
- `send` with `fresh`: when `opened.ready === false`, return `{ ok: true, ...where, needsUser: NEEDS_USER }` and deliver nothing.
- `send` to a live session whose `readyState` is defined: `"starting"` → `{ ok: false, error: NEEDS_USER }`; `"ready"` → deliver; `"used"` → deliver only when the row is `idle` with `ended` set, otherwise the live refusal. The `asking`/`blocked` refusal stays first.
- `launch` passes `agent` and returns `needsUser` when the session is not ready. A `resume: true` launch ignores `agent`.
- `mcp.mjs`: `jarvis_launch` and `jarvis_send` get an optional `agent` property with `enum: ["codex"]` and the description "Pass only when the user asks for Codex; without it the session runs Claude Code. With jarvis_send it applies only with fresh: true." `jarvis_list` rows show `agent`. The `jarvis_send` description gains one sentence: "A `needsUser` in a result means nothing was sent: tell the user what the tab waits for."
- If `FINDINGS.md` answer 8 says `SessionStart` fires while the folder trust question is open: add `src/main/agents/codex-trust.ts` with `isCodexTrusted(folder): Promise<boolean | null>` reading the `[projects."<path>"]` table of `~/.codex/config.toml` (same contract as `folder-trust.ts`), and make `waitReady` resolve `false` while it is not `true`.

- [ ] **Step 1: Failing tests** in `orchestrate.test.ts` (stub deps):
  - fresh send, `agent: "codex"`, `waitReady` → `false`: result has `needsUser === NEEDS_USER`, `deps.write` never called, `deps.isTrusted` never called.
  - fresh send, `waitReady` → `true`: the prompt is written.
  - live Codex session, `readyState` `"starting"`: refused with `NEEDS_USER`.
  - live, `"ready"`: delivered.
  - live, `"used"`, row `working`: refused, error contains `fresh: true`.
  - live, `"used"`, row `idle` without `ended` (stale or Esc): refused.
  - live, `"used"`, row `idle` with `ended: "finished"`: delivered.
  - live Claude session (`readyState` undefined), row `working`: delivered as today.
  - `list()` rows carry `agent`.
  - `mcp.test.ts`: `jarvis_launch` with `agent: "codex"` posts it to `/orchestrate/launch`; any other `agent` value is not forwarded.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Implement. Run GitNexus `impact` first on `open`, `send`, `launch`.
- [ ] **Step 4:** Run `npm test`, `npx tsc --noEmit`, `npx eslint .`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: launch Codex from the main agent and keep sends out of open Codex prompts`.

---

### Task 9: The agent control and the Codex mark (UI)

**Files:** Modify `src/renderer/terminal/tab-actions.ts`, `src/renderer/terminal/TerminalPanel.tsx`, the tab bar and the mission-control card component that draw a session, and each component that shows the transcript view, composer `/` list, status line, auto-answer button, `AskPanel` and `PermissionCard`. Test next to each changed file.

**Interfaces:** Consumes `SessionStatus.agent`, `window.jarvis.ptyLaunch(ownerId, label, cols, rows, dangerous?, model?, agent?)`. Produces `openSessionTab(ownerId, size, deps, agent?: AgentId)`.

- [ ] **Step 1:** Read `docs/design-system/design-system.md`. Build a mock-up Artifact from its tokens that shows: the "Claude | Codex" `Segmented` beside the new-tab `+`, a tab with the "Codex" mark, a card with the "Codex" mark, and the "Codex not found" notice. **Stop and wait for Sam's approval. Do not edit app code before it.**
- [ ] **Step 2: Failing tests:** `openSessionTab(..., "codex")` calls `ptyLaunch` with `"codex"` as the last argument and with no argument when the agent is absent; an `error: "Codex not found"` result notifies "Codex not found"; a session row with `agent: "codex"` renders the mark and no transcript toggle, `/` list, status line, auto-answer button, `AskPanel` or `PermissionCard`; a row without `agent` renders as today.
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement to the approved mock-up. The control is `ui/Segmented.tsx`; it resets to Claude after each launch; no setting stores it. No per-frame value goes into React state.
- [ ] **Step 5:** Run `npm test`, `npx tsc --noEmit`, `npx eslint .`, `npx prettier --write .`. Expected: PASS.
- [ ] **Step 6:** Commit `feat: choose Codex for a new tab and mark Codex sessions`.

---

### Task 10: Manual run in the app

- [ ] **Step 1:** `npm start`. Open a Codex tab in a scratch workspace. Approve the JARVIS hooks once in `/hooks`.
- [ ] **Step 2:** Check each line and note the result: a read lights a Read ring; a search pulses; an edit marks the node modified; a permission prompt shows `blocked` and no `PermissionCard`; Esc returns the card to idle; a finish shows its last message.
- [ ] **Step 3:** From the main agent: `jarvis_launch` with `agent: "codex"`, a fresh `jarvis_send`, and a `jarvis_watch` wake-up. Then send while the Codex tab works and confirm the refusal text.
- [ ] **Step 4:** Restart the app. The Codex tab comes back through `codex resume`. A Claude tab in the same workspace behaves as before, with its transcript, question card and status line.
- [ ] **Step 5:** Open the Codex desktop app and confirm that no JARVIS hook runs there and `~/.codex` has no new file.
- [ ] **Step 6:** Report the results to Sam, with the note that the `CLAUDE.md` line "non-Claude backends" is his to change.
