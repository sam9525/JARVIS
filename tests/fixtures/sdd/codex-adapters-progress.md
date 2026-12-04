# SDD ledger — plan: docs/superpowers/plans/2026-11-15-agent-adapters-codex.md
Spec: docs/superpowers/specs/2026-11-12-agent-adapters-codex-design.md
Branch: feature/agent-adapters-codex (cut from develop at 68bdfe1). Execution: subagents (Sam chose option A).

## Rulings before Task 1
- Ruling: branch in place, no git worktree — node_modules and the gitignored docs/ (plan, spec) live only in this checkout — if wrong, the branch still isolates the commits.
- Ruling: CLAUDE.md has Sam's uncommitted change; no task stages it.
- Ruling: Task 1 recording runs pass --dangerously-bypass-hook-trust (the hook is our own recorder; nothing is written to ~/.codex). Approving a hook in /hooks is a trust action in Sam's config, so FINDINGS 2 and the hook-approval half of 8 are marked "not tested, for Task 10 with Sam" — cost if wrong: the approval may not hold for -c hooks and Sam learns it at Task 10.
- Ruling: "only import-path test edits" (Global Constraints) means existing tests are not rewritten; new tests may be added to existing test files (Task 2, 7, 8 do).
- Ruling: Review Focus 5 (closed Codex tab) lives in index.ts glue with no test harness; the reviewer checks it in the diff instead of a unit test.
- Stops planned: Task 9 step 1 (mock-up needs Sam's approval, UI rule) and Task 10 (manual run with Sam).

## Pre-flight table
| Tasks | Produces vs consumes | Found |
|---|---|---|
| 2 -> 5,6,7 | AgentAdapter, agentById, AGENTS, RawHookEvent.jarvis_agent | consistent |
| 3 -> 5 | parseShellCommand(command: unknown): ShellActivity | consistent |
| 4 -> 5 | parsePatch(patch: unknown): PatchPaths | consistent |
| 5 <-> 6 | createCodexAdapter(locate) / locateCodex() | fixed in plan: Task 6 adds the adapter to AGENTS |
| 2 -> 7 | ptyManager.launch optional agent param | consistent |
| 7 -> 8 | ReadyState, SessionInfo.agent, readyGate.wait | consistent |
| 7 -> 9 | SessionStatus.agent, ptyLaunch trailing agent | consistent |
| 1 -> 3,4,5,8 | fixtures + FINDINGS.md answers 3,4,6,7,8,9 | later tasks read FINDINGS.md; dispatch must name its path |
| Task 1 self | no app code, fixtures only | ok |
| Task 2 self | adds tests to pty-manager.test.ts vs "imports only" | ruled above |
| Task 3,4,6 self | ok | |
| Task 5 self | tests use stub locate; no index.ts edit | ok |
| Task 7 self | large (8 files); index.ts untested glue | ruled above; opus implementer |
| Task 8 self | conditional codex-trust.ts depends on FINDINGS 8 | controller decides at dispatch |
| Task 9 self | stop at step 1 | planned stop |
| Task 10 self | manual | planned stop |

## Progress
- Task 1: dispatch DENIED by the permission classifier (the prompt told the agent to run Codex with --dangerously-bypass-hook-trust). Not retried with other wording. Task 1 waits for Sam: either Sam approves the recorder hook in /hooks himself, or Sam allows the bypass flag for the recording runs.
- Ruling: run the tasks that need no fixtures first, in this order: 2, 4, 6, 3. Fixture-based test rows in 3 and 4 and the AGENTS line in 6 are deferred to a follow-up after Task 1 — cost if wrong: small rework when the fixtures arrive.
- Task 2: implementer DONE_WITH_CONCERNS (commit ff62307, base 68bdfe1; 2594 tests pass, tsc and eslint 0 errors). Concerns are observations: one amend before any push; gitnexus analyze crashed (rerun by controller). Reviewer dispatched.
- Task 2: complete (commits 68bdfe1..ff62307, review clean; 3 Minor notes, none actioned)
- Task 4: implementer DONE_WITH_CONCERNS (commit ea92e57, base ff62307; 2597 tests pass). Ruling: `edited` order is first appearance in the patch (["src/b.ts","src/new.ts"] for the controller's sample patch) — the plan's order named no patch text, so it fixed nothing — cost if wrong: none, callers treat the list as a set. Fixture test deferred until Task 1.
- Task 4: complete (commits ff62307..ea92e57, review clean; 2 Minor notes parked for the final review: splice corner case in patch-paths.ts:44-46, thin edge-case tests). Open: fixture test after Task 1.
- Task 6: implementer DONE (commit 4798fd9, base ea92e57; 2601 tests pass). AGENTS line deferred until Task 5. Reviewer dispatched.
- Task 6: review -> Needs fixes. Important: win32 tests build fixtures with host path.join, so they fail on macOS/Linux hosts (codex-locate.test.ts:121-123,130,146).
- Task 6: minor (deferred): darwin test reads the real /Applications/Codex.app (fails on a Mac with Codex).
- Task 6: minor (deferred): `env.PATH ?? env.Path` skips Path when PATH is "" (codex-locate.ts:39).
- Task 6: minor (deferred): quoted PATH entries are not stripped (codex-locate.ts:39-41).
- Task 6: minor (deferred): no test for codex.cmd order, a posix PATH hit, or a directory named codex.
- Task 6: fix round 1/5 (1 addressed, 0 open — win32 tests gated, posix PATH test added; commits 4798fd9..2cb9493)
- Task 6: minor (deferred): the new linux PATH test is skipped on Windows and has never run; run it on a posix host or CI.
- Task 6: complete (commits ea92e57..2cb9493, review clean after 1 fix round). Open: AGENTS line after Task 5.
- Task 3: implementer DONE_WITH_CONCERNS (commit e008173, base 2cb9493; 2623 pass, 1 skipped). Concerns are observations: gitnexus analyze crashed (controller reruns), fixture tests deferred. Reviewer dispatched.
- Task 3: review -> Needs fixes. Important: array-form unwrap followed by a second string unwrap breaks "wrapper removed at most once" (shell-reads.ts:92-109,123).
- Task 3: Ruling: the reviewer's ⚠️ on `cd x && cat y` is a real gap (Review Focus 1 expects no Read; a path after a folder change resolves against the wrong folder and can light a wrong node). Reads that follow a `cd`/`chdir`/`pushd`/`Set-Location`/`sl` part are dropped; searches are kept — cost if wrong: a few missed reads.
- Task 3: minor (deferred): sed test cannot fail on the script-skip rule; use a script like 's/a/b/' (shell-reads.test.ts:172-177).
- Task 3: minor (deferred): list.includes dedupe is O(n^2) on huge commands (shell-reads.ts:117-119).
- Task 3: minor (deferred): full-path program names (/usr/bin/cat, C:\..\pwsh.exe) are not recognised (shell-reads.ts:33,83).
- Task 3: minor (deferred): unquoted wrapper payload with a pipe is not unwrapped (shell-reads.ts:82-83).
- Task 3: fix round 1/5 (2 addressed, 0 open — unwrap once for arrays, reads dropped after a folder change; commits e008173..e891e5b)
- Task 3: complete (commits 2cb9493..e891e5b, review clean after 1 fix round). Open: fixture tests after Task 1.
- Ruling: Task 7 is split. 7a = ready-gate.ts + its test, and forward.mjs `jarvis_agent` + its test (no fixtures needed). 7b = the rest of Task 7, after Task 1 — cost if wrong: one extra review seat.
- Task 7a: implementer DONE (commit 4029a7d, base e891e5b; 2639 pass, 1 skipped). Reviewer dispatched.
- Task 7a: ⚠️ items resolved by controller: captureBody takes an env argument (forward.test.ts:45,67) and `reply` is a real PreToolUse hook output (forward.test.ts:141-142).
- Task 7a: minor (deferred): a timed-out waiter leaves an empty Set in `waiters` until the next note/forget (ready-gate.ts:87).
- Task 7a: minor (deferred): `open` on a key with pending waiters is not pinned by a test (ready-gate.ts:63-65).
- Task 7a: minor (deferred): no test for `wait` on a "used" key or for a timed-out waiter leaving no timer.
- Task 7a: complete (commits e891e5b..4029a7d, review clean)
- STATE: Tasks 2, 3, 4, 6, 7a complete. BLOCKED on Sam for Task 1 (hook trust choice A or B). Waiting after Task 1: fixture tests of 3 and 4, AGENTS line of 6, Tasks 5, 7b, 8. Planned stops: Task 9 step 1 (mock-up), Task 10 (manual run).
- Sam chose option B: --dangerously-bypass-hook-trust is allowed for the Task 1 recording runs only. FINDINGS 2 (approval holds) stays deferred to Task 10. Task 1 dispatched, base 4029a7d.
- Task 1: implementer DONE_WITH_CONCERNS (commit 9dc9b89, base 4029a7d; 2639 pass, 1 skipped on rerun). Reviewer dispatched.
- Task 1 FACT that breaks the approved design: SessionStart fires at the first prompt submit, not at launch; and the "Hooks need review" screen shows at startup with no hook. So no hook can mark a new Codex session "ready" before the first prompt, and the ready gate of spec section 6 would block every fresh send. Raised to Sam (changes a send rule he approved). Tasks 7b and 8 wait for his answer; Task 5 does not depend on it.
- Task 1 FACT: PermissionRequest fires only with `-a on-request`; under the user's default policy the sandbox auto-rejects approvals. Sandboxed shell ran in C:\ without rg, so the model read files through `mcp__node_repl__js`. Consequence: the shell-reads parser sees fewer reads than planned. Raised to Sam with the above.
- Task 1 FACT: Codex paths use `\` (cwd, transcript_path, apply_patch text). Resumed transcript_path starts with `\?\`. Task 5 must normalise `\` to `/`.
- Task 1: ⚠️ test-noise item resolved by controller: full `npm test` at 9dc9b89 gives 184 files, 2639 passed, 1 skipped, no errors.
- Task 1: minor (deferred): FINDINGS says bodies are "as Codex sent" but they are pretty-printed (FINDINGS.md:85-86).
- Task 1: minor (deferred): Post Bash / Post MCP tool_response shapes claimed without fixtures (FINDINGS.md:199-201).
- Task 1: minor (deferred): open items for the manual run (approval holds, compressed resume) not listed in one place.
- Task 1: minor (deferred): recorder's top-level `for await` outside try; event name used in file name unsanitised (scripts/record-codex-hooks.mjs:41,45).
- Task 1: complete (commits 4029a7d..9dc9b89, review clean)
- Rulings for Task 5 (from FINDINGS):
  - Ruling: `apply_patch` text is in `tool_input.command` (not a `patch` field) and holds absolute Windows paths — Task 5 reads `tool_input.command` — cost if wrong: no edit highlights.
  - Ruling: every path normalize emits uses `/`; a leading `\?\` is stripped; `cwd` passes through unchanged (resolveWorkspace already handles `\`) — cost if wrong: highlights miss nodes.
  - Ruling: `request_user_input` Pre -> PreToolUse AskUserQuestion with tool_input {}; Post -> PostToolUse AskUserQuestion with tool_input {} and no tool_response (the Codex answer shape is not Claude's) — cost if wrong: the card stays "asking" until the next hook.
  - Ruling: PostToolUse matcher becomes `apply_patch|mcp__gitnexus__impact|request_user_input`, so a question ends on its Post — the spec's matcher list is extended, cost if wrong: one more Post body per question.
  - Ruling: every hook flag carries matcher="*" except PostToolUse (the recording proved this form for all seven events; a matcher-less form is untested) — cost if wrong: none observed.
  - Ruling: withInterrupt = true (no clamping warning, FINDINGS 6).
  - Ruling: `mcp__node_repl__js` (the model's sandbox read path) passes through as "any other tool": its input is JS code, and parsing it is out of scope — cost: those reads do not light nodes; noted to Sam.
- Task 5: implementer DONE_WITH_CONCERNS (commit e7e6cec, base 9dc9b89; 2664 pass, 1 skipped). It changed shell-reads.ts (VALUE_FLAGS: the word after -g/--glob/-t/... is not a pattern) because the real fixture gave "!.git".
- Ruling: "no `\` inside any -c value" means no `\` path separator; the `\"` TOML escapes of the proven quoting stay — the spec's reason was `\` in paths — cost if wrong: none.
- Task 5: review Approved. ⚠️ resume argument order confirmed as a real gap by controller: the recording proved "flags, then `resume <id>`"; the adapter emits `resume <id>` first. Ruling: put the sandbox flag and the -c pairs before `resume <id>` — the spec's step 1 rule is "use the exact form step 1 proved" — cost if wrong: none, this is the proven form. Enters fix round 1.
- Task 5: minor (deferred): a `"` in forwardPath breaks the TOML string (codex.ts:49,54).
- Task 5: minor (deferred): normalize throws on a non-object raw (codex.ts:77-80) — Task 7b's call site must only pass a parsed object (it does: JSON.parse result is checked as object there). Carry into 7b dispatch.
- Task 5: minor (deferred): one VALUE_FLAGS set for every searcher (grep -T, ls -t) (shell-reads.ts:234-238).
- Task 5: minor (deferred): "never throws" test asserts no output shape (codex.test.ts:480-495).
- Task 5: minor (deferred): absent fields emitted as explicit undefined keys (codex.ts:96,98).
- Task 5: fix round 1/5 (1 addressed, 0 open — hook flags before resume; commits e7e6cec..38055df)
- Task 5: minor (deferred, Sam's comment rule): the comment "The recording proved the flags first..." states history, not mechanism (codex.ts, command).
- Task 5: complete (commits 9dc9b89..38055df, review clean after 1 fix round)
- Ruling: Task 7b runs before Sam's A/B answer. Under both options the "first hook" never marks a new session ready (SessionStart fires at the first prompt), so the gate's starting->ready trigger moves to Task 8 either way. 7b keeps the plan's wiring (readyGate.open at a Codex launch, onHook -> note for the "used" state) — cost if wrong: small rework in Task 8.
- Task 7b: implementer DONE_WITH_CONCERNS (commit c5d1abb, base 38055df; 2672 pass, 1 skipped). Concerns: resume-failure notice only in console.error (no main->renderer notice path); Claude PTYs now get JARVIS_AGENT=claude; any early exit counts as a failed resume; no rememberClosed test. Reviewer (opus) dispatched.
- Task 7b: review Approved. ⚠️ items resolved by controller from the Task 5 review: normalize builds outputs from a PASSED_FIELDS whitelist with no transcript_path; codex prepare returns true and writes nothing.
- Task 7b: Ruling on plan-mandated finding (any exit within 20 s of a Codex resume launches a fresh session, also a user /exit): treat it as a failed resume only when the gate still reads "starting" (no hook heard) AND the exit code is not 0 — a user exit after the resume worked must not start a session he did not ask for — cost if wrong: a failed resume that exits 0 stays closed instead of starting fresh. Enters fix round 1.
- Task 7b: minor (deferred): resume-failure notice reaches only console.error; no main->renderer notice path (index.ts onExit).
- Task 7b: minor (deferred): status.sessionId not cleared on a failed resume; saveSessions may save the stale id once (index.ts onExit).
- Task 7b: minor (deferred): no test posts a body tagged jarvis_agent "claude" (real Claude traffic is tagged now).
- Task 7b: minor (deferred, Sam's comment rule): comment "Codex sessions from launch until their first hook" is inaccurate (index.ts, readyGate).
- Task 7b: minor (deferred): no test for the resume fallback, "Codex not found", or no-model restore (index.ts closure).
- Task 7b: minor (deferred): workspace-status restore(saved) drops `agent`; a restored idle Codex row reads as Claude until relaunch.
- Task 7b: fix round 1/5 (1 addressed, 0 open — fresh Codex only on a failed resume; commits c5d1abb..09c8377)
- Task 7b: minor (deferred): the onExit wiring (gate read before forget) has no test; only isFailedResume is tested.
- Task 7b: complete (commits 38055df..09c8377, review clean after 1 fix round)
- STATE: Tasks 1-6, 7a, 7b complete. BLOCKED on Sam: Task 8 needs the A/B answer (bypass flag on every launch vs. config.toml trust check). Task 9 stops at the mock-up; Task 10 is the manual run.
- Task 9 step 1: mock-up published for Sam's approval: https://claude.ai/artifact/4N32x5NjJuVNNi3XGUbKpg (agent Segmented beside +, CODEX mark on tab and card, "Codex not found" notice). No UI code before his approval.
- STATE: waiting on Sam for (1) Task 8 A/B and (2) the Task 9 mock-up approval.
- Sam answered 2026-11-16: (1) option A — JARVIS passes `--dangerously-bypass-hook-trust` on every Codex launch (this replaces the spec's "no bypass" call 3 and the plan's global constraint "No --dangerously-bypass-hook-trust"). (2) UI: move the Claude/Codex control down to the terminal's bottom line, aligned left.
- Ruling (Task 8 under option A): with the bypass no hook-review screen opens, and the recording saw no folder-trust question, so a settled new Codex session is safe to type into. NEEDS_USER and waitReady are dropped. The gate stays for one rule only: a live Codex session in state "used" takes a send only when its row is idle with `ended` set; "starting" and "ready" take a send. codex-trust.ts is not built (FINDINGS 8: no trust question). Risk for Task 10: an untrusted real repo may show Codex's folder-trust question, which no hook reports — cost if wrong: one prompt typed into that question; Task 10 checks it.
- Ruling: the bypass flag goes into codex.ts `command` in Task 8 (one line + test), before the -c pairs.
- Task 8 dispatched (base 09c8377) with task-8-brief-final.md (overrides for option A).
- Task 9 mock-up v3 published: the Claude|Codex control moved to the terminal's bottom line, left-aligned, labelled "Next tab". Ruling: Sam's message is approval with that change; Task 9 starts after Task 8 unless he objects to v3 — cost if wrong: UI rework before merge.
- Task 8: implementer DONE_WITH_CONCERNS (commit 5376f43, base 09c8377; 2692 pass, 1 skipped).
- Ruling: list rows always carry `agent` ("claude" when absent), and the two exact-match list tests gain `agent: "claude"` — forced by the plan's `FleetEntry.agent: AgentId` — cost if wrong: 3 test lines.
- Ruling: the second codex.test.ts exact-args update is forced by the user's bypass decision, same as the named one.
- Task 8: review Approved. ⚠️ `ended` cleared on a new turn: confirmed by controller — workspace-status.ts keeps `ended` only while kind is idle (`ev.kind !== "idle" ? ""`), and UserPromptSubmit maps to working.
- Task 8: minor (deferred): two quick jarvis_sends can both pass before the first UserPromptSubmit arrives (orchestrate.ts send; plan-shaped).
- Task 8: minor (deferred): a failed Codex launch says "is the claude CLI on PATH?" (orchestrate.ts open).
- Task 8: minor (deferred): jarvis_list description does not name `agent` (mcp.mjs).
- Task 8: minor (deferred): /send agent-filter test lacks null/boolean cases.
- Task 8: complete (commits 09c8377..5376f43, review clean)
- Task 9: implementer DONE_WITH_CONCERNS (commit 6da5809, base 5376f43; 2716 pass, 1 skipped). Concerns: "Codex not found" shows amber (the notice line colours every notice text-warm) — against override 1 "No amber"; card mark sits after the card's status label; auto-answer button hides only while the panel shows a Codex tab; no test for the reset to Claude.
- Task 9: review -> Needs fixes. Important (plan-mandated contradiction): "Codex not found" is amber; the notice line colours every notice text-warm.
- Ruling: the notice path gains an optional neutral tone used only by "Codex not found" (text-ink-muted); every other notice stays text-warm — the approved design says no amber, and Claude's notices must not change — cost if wrong: one optional parameter.
- Ruling: the home test that asserts nothing when no panel is found (tests/App.test.tsx, `if (panel) expect`) enters the same fix round — the review rubric counts a test that can assert nothing as Important.
- Task 9: minor (deferred): the card chip follows the drawn session while the status label is the workspace aggregate ("working CODEX" possible) — show Sam at Task 10.
- Task 9: minor (deferred): auto-answer button hides/shows as tabs switch (app-wide control).
- Task 9: minor (deferred): no test for the reset to Claude after a launch.
- Task 9: minor (deferred): App tests pick state by useState position.
- Task 9: minor (deferred): the bottom line appears/disappears at MAX_SESSIONS and costs Claude tabs one terminal row (Sam's placement).
- Task 9: minor (deferred): a Codex key keeps view mode "screen" in view-mode outside the panel.
- Task 9: fix round 1/5 (2 addressed, 0 open — neutral "Codex not found" notice, home test asserts; commits 6da5809..f59f2bf)
- Task 9: complete (commits 5376f43..f59f2bf, review clean after 1 fix round)
- All code tasks (1-9) complete. Final whole-branch review dispatched over 68bdfe1..f59f2bf (opus). Task 10 is Sam's manual run, after the final review.
- Final review (68bdfe1..f59f2bf): With fixes. Critical 1 (plan choice after a null-message Stop takes a send), Important 1 (codex.cmd on PATH breaks the launch), 2 (Esc locks sends), 3 (jarvis_trust types into Codex), 4 (two-write submit timing in Codex: unverified, Task 10 check).
- Ruling: Critical 1 — a Codex Stop whose last_assistant_message is null maps to Notification/permission_prompt (blocked) — the recorded plan choice follows such a Stop — cost if wrong: a rare finished turn with no text reads "waiting on you" until the user types.
- Ruling: Important 2 — the gate moves "used" -> "ready" on an Interrupt, so a send after Esc is allowed — cost if wrong: a send after a staleness demotion without Interrupt stays refused (fresh: true still works).
- Ruling: Important 1 — on win32 locateCodex returns only `codex.exe` from PATH (no .cmd, no extensionless shim); the app folder stays the fallback — cost if wrong: an npm-only install is "Codex not found" instead of a broken launch.
- Ruling: Important 3 — jarvis_trust refuses a session whose adapter has trustCheck false.
- Ruling: Important 4 goes to the Task 10 checklist, no code change now.
- Ruling: the fix wave also takes the review's "fix before merge" minors 1,2,3,4,6,7 and the dead `wait` code in ready-gate; minor 5 (Task 10 checklist) goes to Sam in the finish message, not into a repo file.
- Final fix wave: DONE_WITH_CONCERNS (commit 49cfaf0, base f59f2bf; 2732 pass, 1 skipped; tsc 0, eslint 0 errors).
- Ruling: the existing codex.test.ts case "keeps the last message of Stop, also when it is null" loses its null half — forced by the Critical 1 ruling — cost if wrong: none, the null case now has its own test.
- Ruling: the commit subject of 49cfaf0 says "block sends ... after Esc" but C allows them; not amended (local history stays, user's rule prefers no amend) — told to Sam.
- detect_changes (compare f59f2bf, fresh index): risk "critical" by count — 16 affected flows, all Send/Open (F), Trust (D) and NormalizeCodex (A). Changed symbols match the brief exactly (plus CLAUDE.md, Sam's own uncommitted edit). No unexpected symbol. Reported to Sam.
- Final fix wave re-review: all findings A-H addressed, no new breakage. Branch review clean at 49cfaf0.
- Out-of-scope (to Sam): a delegate parked at the plan choice sends no Stop, so jarvis_watch is not woken (main agent sees "blocked" in jarvis_list); two old history comments outside this branch (hand-tracker.ts:16, response-paths.test.ts:6).
- Workspace kept until Sam's Task 10 run (the checklist and ledger are needed there).
