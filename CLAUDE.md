# Project Guide - Vault X-Ray (JARVIS)

**Before editing an existing function, class or method, run GitNexus `impact` on it, passing `repo`.** New files, tests and docs are exempt. Details are in the GitNexus section below.

Electron desktop app — a cockpit for N workspaces (vault + indexed repos), each with its own force-graph and embedded agent terminals (PTY) running Claude Code, Codex or the Antigravity CLI. Live-highlights nodes as the agent reads/searches files via hooks. Feature overview, MCP tools, gestures and configuration are in `README.md`.

## Commands

- Dev: `npm start` (Electron Forge dev)
- Build/Package: `npm run make`
- Voice assets: `npm run voice:assets` — fetches the whisper model, the ONNX WASM runtime and `face_landmarker.task` into the gitignored `public/voice/`. Voice runs from source only (`voiceAvailable()`); a package hides it and leaves these files out. Voice fails to start on a fresh clone until this runs, and the mouth-detection tier is silently unavailable.
- Test: `npm test` (vitest). Fixtures: `tests/fixtures/`.
- Typecheck: `npm run typecheck` (`tsc --noEmit`; vitest and Vite strip types without checking them).
- Lint/Format: `npx eslint . --fix` / `npx prettier --write .`

## Architecture & Core Decisions

- **Passive observer that owns the agent sessions.** The app writes no AI/search logic. It reacts to hook events POSTed by `src/hook/forward.mjs` to a localhost listener on port 4599, and runs each session's agent CLI in a PTY (node-pty + xterm.js). Claude hooks are registered in `src/hook/merge.mjs`: `PreToolUse` (matcher `*`), `PostToolUse` (matcher `Read|Grep|Glob|Edit|Write|AskUserQuestion|mcp__gitnexus__impact` — kept narrow on purpose, since a wider matcher would ship every Bash command's full output), `UserPromptSubmit`, `Notification`, `Stop`, `StopFailure`, `SessionStart`.
- **Agents are a registry** (`src/main/agents/`): `claude`, `codex`, `antigravity`. An adapter gives the command line, the launch preparation and a `normalize` that turns its hook body into Claude-shaped payloads, so the mappers never see another agent's shape; optional `enrich`, `gateEvent` and `trusted` serve agents whose hooks lack something. Codex gets its hooks as `-c` flags; Antigravity loads `<userData>/antigravity-hooks/.agents/hooks.json` through `--add-dir`, reports "waiting on you" only through its OSC 9 notification code (`osc-notify.ts`, `antigravity-terminal.ts`), and gives its final message from its transcript at `Stop`. No hook reports a reached usage limit, so `usage-limit-watch.ts` reads it from the Codex or Antigravity log. A non-Claude tab shows the terminal only, and `+` always opens Claude; the main agent opens the others with `agent`.
- **Six independent mappers read the same payload.** `event-mapper.ts` decides which nodes light up; `status-mapper.ts` decides what the workspace is doing; `ask-mapper.ts` tracks the open question; `text-question-mapper.ts` opens the panel for a question asked in plain text, and `onTextQuestion` then hands it to `question-summary.ts`, whose Haiku rewrite (`refined: true`, same `ts`) replaces only that still-open question's wording and labels; `session-start.ts` follows a new transcript; `pipeline-mapper.ts` tracks the pipeline step. `http-listener.ts` gives each its own `try`.
- **`tool_response` is read for three things only:** the files a `PostToolUse` Grep/Glob matched (`response-paths.ts` `extractPaths`), gitnexus impact hits (`impact-paths.ts`), and `AskUserQuestion` answers (`ask-mapper.ts`). Every other reaction comes from `tool_input`.
- **`/event` replies with the hook output from `hook-reply.ts`** and acks every other event at once. A read-only Antigravity session on Windows gets `antigravityReply` (a strict read-only shell check, `agents/read-only-command.ts`); otherwise the auto-answer for an answered `AskUserQuestion` wins (`auto-answer.ts`, when the button is on, recording the gates it approved), else `impact-gate.ts` refuses the first edit of a code file that no GitNexus `impact` call named.
- **Status lives in main** (`workspace-status.ts`), the only process that sees both hooks and PTY lifecycle. `Notification`'s `notification_type` separates `permission_prompt` (waiting on you) from `idle_prompt`. `Stop` does not fire on an Esc interrupt: a 60s staleness rule demotes Running to Idle, and must never promote to Waiting. No hook reports a permission answer, so `promptKeyed` ends `blocked` from the user's keys; a question ends on its `PostToolUse` or on Esc. On each hook `countTool` runs before `applyStatus`, so it keeps its own `countedSessionId` and must not touch the `sessionId` that `applyStatus` compares.
- **Graph sources are a registry** (`src/main/graph-sources/`): ordered `vault`, `gitnexus`, `graphify`. `resolveSourceId(ws)` picks the first whose `detect()` passes and is re-probed on rescan, not only at boot. A source pairs `stale?()` with `reindexCommand?`, and `loadSymbols?()` is optional (absent means an empty symbol graph). `graphify` is last so a repo with both resolves to gitnexus, and it is read-only: JARVIS never runs `/graphify`. `canIndex()` offers indexing only to gitnexus and bare folders. Adding a provider is one file plus a `SOURCES` entry. Source captions live only in `SOURCE_LABELS`.
- **The graph is static; AI activity is a highlight layer.** Never build the graph from search results. Vault: wikilinks, md links and tags. Code: gitnexus File nodes + IMPORTS edges.
- **Node identity:** vault ids are vault-relative POSIX paths without `.md` (`relative(cwd, path)` → `\` to `/` → strip `.md`). Code ids keep the extension so they match gitnexus `filePath`. Paths outside cwd or non-`.md` files in a vault are ignored. Unresolved `[[links]]` create no node.
- **Highlight lifecycle:** search pulse ~600 ms; matched files ~3 s; Read is a persistent ring plus a read-order trail; modified stays for the session. Everything resets on a new session **or a new prompt**.
- **Session replay is in-memory and renderer-side** (`session/replay.ts`). `foldTo` replays the same `applyEvent` with each event's index as its clock, so replay cannot drift from live. A folded state carries `frozenAt` to hold transients still. A new session wipes the log.
- **Naming:** `Workspace → Session → Event`, never `vault`. `ToolEvent.nodeIds` stays an array.
- **No database.** Persistence is JSON in `userData`: `jarvis-settings.json` (also panel geometry, `panelViewport`, `mainColors`, `recentHues`), `jarvis-vault`, `jarvis-inbox.json` (last messages; restored rows read `idle`), `jarvis-briefing.json` and `jarvis-peer-models.json` (both kept separate because the renderer overwrites the settings file), `jarvis-peer-model-lists.json` (last known model lists), `jarvis-open-asks.json` (open questions survive a restart), `jarvis-finishes.json` (unread finishes survive a restart), `jarvis-sessions.json`, `jarvis-closed-sessions.json`, `jarvis-projects.json`, `jarvis-todo-proposals.json`, `jarvis-todo-chart.json`, `jarvis-auto-approvals.json`, `mcp-update.json` (last day the MCP update ran) and `peer-mcp.json`. The event log is never persisted.

### Orchestrator / main agent

- **`isSelf` is a synthetic workspace** at `<userData>/main-agent`, appended by `withMainAgent`. The flag drives `.mcp.json`, the home terminal pin, self-send refusal, the `publishFinish` skip and the spoken voice. It is filtered out of the rail, cards and ring. It is the only PTY launched automatically (`--model sonnet`, plus `--continue` when a transcript `.jsonl` exists and that boot did not write the guide).
- **MCP:** `mcp-install.ts` writes `.mcp.json` into the `isSelf` workspace only, and `ensureMcp` strips the `jarvis` server from every other workspace. Delegates must never get the tools: a second `jarvis_watch` holder would overwrite the single waiter slot. `src/hook/mcp.mjs` (stdio JSON-RPC, no SDK) proxies to `/orchestrate/*` → `orchestrate.ts`. Project sessions get a separate `peer` server (`src/hook/peer.mjs`: `peer_open`, `peer_wait`, `peer_close`, `peer_trust`, `jarvis_todo_add`, `jarvis_todo_chart`) through `--mcp-config` pointing at `peer-mcp.json` (`peer-config.ts`), never through a file in the project. On the first start of each day, `mcp-update.ts` updates global npm and uv MCP servers that no process is running.
- **Security:** `/orchestrate/*` requires the `x-jarvis: 1` header, and preflights are never answered. `/event` stays open but requires `application/json`, caps bodies at 1 MiB, and returns 404 for every non-POST.
- **Two-write submit — don't merge them.** `jarvis_send` and `publishFinish` write the prompt, then `"\r"` as a separate write 80 ms later; a CR in the same chunk lands as a newline in the composer. A `jarvis_send` prompt with a newline, or over 1024 bytes, goes as one bracketed paste block, because plain text that long can lose its head on a busy TUI (`sendPayload`). `ptyManager.write` reports whether a PTY existed.
- **Nothing types Enter into an open prompt.** While a session is `asking` or `blocked`, Enter picks an option, normally "Yes". The composer keeps its draft, `jarvis_send` refuses, the finish nudge waits in `nudge-gate.ts`, and the briefing waits for its next round. Only an answer control (`PermissionCard`, `AskPanel`) or the raw terminal may answer. The auto-answer button answers through a `PreToolUse` hook reply and types no keys.
- **Worktrees keep what cannot be rebuilt.** `worktreeCheck` refuses a close for uncommitted changes, unmerged commits, or a gitignored path outside `REBUILDABLE` (`worktrees.ts`). In this repo that includes `docs/`, so a merged tab holding a spec stays open until the user closes it. `closeIfIdle` also leaves a session with unsent terminal text or a composer draft (`draft-state` IPC). Every project tab idle for 60 minutes closes (`idle-close.ts`). Idle is measured by `activity-clock.ts` from work and typing, never from terminal output, because a repaint is output too; `idle-close.log` says why a tab stayed open. `.worktrees/` is excluded from git, prettier and vitest.
- **Tabs:** a clean exit drops a numbered session's tab and frees its terminal, draft and view mode. A crashed session keeps its tab, output and label until the user closes it; `closeSession` is what ends its status.
- **Launch waits for quiet.** `jarvis_launch` and the boot briefing wait for `SETTLE_MS` of PTY silence (`settle.ts`, capped by a deadline), because text written before raw mode is dropped. For an untrusted folder, `launch` answers `trustPrompt` (read from `~/.claude.json` via `folder-trust.ts`); `jarvis_trust` types the user's answer only while the config still says untrusted. Codex and Antigravity tabs launch with their permission bypass unless read-only, or for Codex unless the `codexSandbox` setting is `workspace` (build peers keep the bypass), so Codex shows no trust screen; Antigravity still asks folder trust, an Antigravity folder missing from `~/.gemini/antigravity-cli/settings.json` gets no typed prompt, and `jarvis_trust` writes the repo root to either agent's own trusted list. Review peers are never restored after a restart.
- **Review peers** (`peer-host.ts`) open read-only on the model saved per company in `jarvis-peer-models.json` (defaults `sonnet`, `gemini-4-hydrogen-high`, `gpt-6.2-sol`; Settings lists live models). Only read-only launches get the flag (`-m` for Codex, `--model` for agy). A peer's prompt is confirmed with retry Enters under the same guard as `jarvis_send`, because Codex reads an Enter that comes too soon after a paste as a newline; a Codex submit is awaited even before any hook was heard. The pipeline review opens codex, antigravity, then claude.
- **A finish wakes the agent exactly once:** a parked `jarvis_watch` waiter is resolved, otherwise `publishFinish` types `finishNudge(workspace, tab)`.
- **Daily briefing** gate: `notesDir !== null && hasHistory && lastBriefed !== todayLocal() && hour >= 7`. The nudge delegates the note path to the vault workspace (the non-`isSelf` one with `kind === "vault"`, never matched by name). With `distillDir` set in `jarvis-briefing.json`, the delegate first runs the distiller's `backfill --missing`, then reads yesterday's notes. The briefing's fourth part lists the open threads, whose Claude owners carry the full session id. The guide's Morning resume section then asks one multi-select question and resumes only the ticked threads (`/resume <id>` on the tab label, or `main` for a `title:`/`id:` label). The app reads no note itself.
- **To-dos:** `TODO.md` in the main-agent folder, one task per line: `- [ ] text @project YYYY-MM-DD`. The panel never writes the whole list; `todo-op` sends one op naming `line` + `raw`, and the store refuses a changed line as `stale`. Only `ENOENT` reads as empty. `Open tasks:` makes a project session save a start order (`todo-chart.ts`) and ask before anything starts; `QUEUE.md` holds what waits. The app rewrites the main-agent `CLAUDE.md` when `AGENT_GUIDE` changes (`.guide-hash`), and that boot starts the main agent without `--continue`.
- **The app composes no prompt text**, with bounded exceptions: the `AGENT_GUIDE` file, the `finishNudge` line (which names the workspace and the tab and quotes no message), the `dailyBriefNudge` text, the pipeline prompts in the `jarvis_send` description (`mcp.mjs`), the `READ_ONLY_RULE` and `BUILD_RULE` lines `peer-host.ts` appends to each peer prompt, `src/hook/pipeline-rules.md` (which `pipeline-rules.ts` installs into the user's global `~/.claude/rules/jarvis-pipeline.md`, overwriting only an older `jarvis-rules-version`), the `question-summary.ts` prompt that asks `claude -p --model haiku` to shorten a plain-text question and its option labels, the `todo-title.ts` prompt that asks it for a short title when a task is added without one, the `details-prompt.ts` prompt that has a read-only tab write a new task's details, and the `restored-reply.ts` message that carries the answers to a question restored after a restart. Also out of scope: editing notes from the app, persisting events, and parsing terminal screen text (`jarvis_list` is built from hooks; Antigravity's OSC 9 code is the one terminal signal read). The inbox is read-only.

### Renderer traps

- **Fleet view:** node ids are prefixed `<wsId>::`, which breaks the highlight store's keys, so Fleet shows no highlights. Making it live needs a prefix-aware `hlKey`.
- **Ring view:** the centre graph loads only after rotation rests about 300 ms, so spinning starts one simulation, not eight. Cards stay the default landing view.
- **Mission-control cards:** idle cards draw a stored snapshot picture, kept on disk in `userData/card-snapshots/` (`src/main/card-snapshots.ts`) and in memory (`card-snapshot.ts`), so they show instantly even after a restart. Only working cards, or cards with no valid snapshot, mount a live Graph, so N simulations are never held alive.
- **Session screen transcript:** `parseTranscriptLine` drops unknown top-level line types, because each CLI release adds bookkeeping lines. Unknown assistant blocks and `system` subtypes still show as "unknown" rows.
- **Composer `/` list:** it comes from `slash-commands.ts`, which copies Claude Code's skill folders, so a skill missing from the list still runs when typed.
- **Never put per-frame values in React state.** A re-render restarts the force simulation underneath. Hand cursor, voice wave and head are written through refs or imperative handles.
- **Hands:** each view registers actions via `useHandActions` during render, with identity-guarded cleanup. Distances are strictly 2D (MediaPipe `z` is unreliable). Two palms is a mode: while both are up, the one-hand gestures stand down. `armed` is session-only, and disarmed must look different from camera-off.
- **Layers:** graph z0, bezel z10, scanlines z15 (below panels on purpose), `footLeft` z16, panels in the 20–40 band, sweep z48. The bezel and `footLeft` are pointer-transparent; only the scrubber opts back in.
- **Panels (`ui/panel-layout.ts`, pure):** `raise` renormalises the whole map, so persist all of its output (writing back one panel causes a z tie, and `raise` then short-circuits forever). `resizePanel` clamps the west/north delta before the rect. `rescaleAll` scales against `panelViewport`, which keeps it idempotent and StrictMode-safe. Focus binds on the capture phase. Exit completion is a timer, not `animationend`. A Panel closed via `open === false` must stay mounted to play its exit, and `closing` must be cleared after `onClose`. The fold class is armed during render, not in an effect.
- **Boot sequence (`ui/boot-stage.ts`):** one stage per tick; `FALLBACK_MS` is `Math.max`'d with the hold. Hidden sections use `visibility: hidden` (`boot-hold`), so `TerminalPanel` focuses on its `visible` prop rather than at mount. Reduced motion skips the sequence entirely. Duration constants have twins in `index.css`, enforced by `tests/ui/animation-durations.test.ts`.
- **Colours:** hues are drawn at random from the free hues (`pickHue`/`pickHues`, rejecting anything within OKLab ΔE 11 (`MIN_DELTA_E`) of the last 12 picks), with `nextHue()` as the always-terminating fallback. Distance is OKLab, never hue degrees: 60° of green reads as one colour. The fallback keeps a graph's own colours apart before other projects', and only folders that get a stored group draw a hue (`seed-groups.ts`). Reserved bands are cyan 172–202 (read/hover/accent) and amber 10–40 (modified); a plain node never wears them. Return `#rrggbb`, never `hsl()`, or `brighten` silently stops working. The workspace fallback hue is keyed on **name** so home and Fleet agree. Groups are per workspace and seeded in the renderer: "seeded" means `id in groups`, and the seeding effect writes only when something changed, which keeps it from looping. Folders of 5 notes or fewer get no group.
- **One segmented control:** `ui/Segmented.tsx`. Don't add one-off toggles.

### Voice

- **Only the `isSelf` session is listened to or spoken for.** Whisper is imported dynamically and runs only on energy-gated segments. Dictation opens at the wake word and closes 2500 ms after the _last_ utterance.
- **Voice never writes `"\r"`.** A human always presses Enter.
- **The ear goes deaf while the mouth talks:** transcripts arriving while `isSpeaking()` is true are dropped. That check reads `ended`/`paused`, so an utterance whose `onended` never fires can't deafen the mic for good.
- **Mouths, in order:** ElevenLabs (`tts.ts`, in main so the key never enters the window), then Edge TTS (`edge-tts.ts`; an undocumented endpoint, so don't ship JARVIS to others), then `speechSynthesis`.
- **Don't silence the voice when wiring the analyser.** A `MediaElementSource` must connect to `destination` on creation, and a context that isn't `running` is left unwired. On the `speechSynthesis` floor the wave is flat by necessity.
- **Head:** a GLB rendered as a back-face-culled wireframe in one `Path2D`/`stroke()`. Its maths lives in `head-mesh.ts`, which imports no three so it stays unit-testable. `buildModel` negates y, so it must also swap triangle winding, or the cull keeps the wrong half. The stroke is capped at `MAX_WIRE_FACES` by striding through the faces. Mouth movement comes from `head-rig.ts`, which tries five tiers in order: manual, morph, bone, detected, none. The built-in helmet has none, so it only turns and lights. Read `isSounding()`, not `isSpeaking()`, for motion. Uploaded heads are reached by name only (`safeName`), never overwritten in place, and capped at 256 MB. `mountColourHead` owns its canvas because `forceContextLoss` kills a reused one.
- Whisper/ONNX, hand models and the head GLB are served from `public/` because the CSP (`default-src 'self'`) forbids CDN fetches.

## Special Instructions / Tooling Guardrails

- The hook forwarder and MCP server are plain `.mjs`, not TypeScript, because Claude Code spawns them directly.
- Windows is the primary target and macOS is also supported (`MakerZIP` for darwin; `scripts/fix-pty-perms.mjs` restores node-pty's spawn-helper execute bit). Hook paths may arrive as Windows absolute paths, so always normalise `\` to `/`.
- Hook config is installed into the **workspace's** `.claude/settings.local.json` (`hook-install.ts`; CLI: `src/hook/install.mjs`), and v1 hooks in the shared `settings.json` are stripped. The app tree has no hook-settings folder.
- UI stack: react-force-graph-2d/3d + three, Tailwind v4, chokidar, and `marked` via the `renderNote` pipeline. Note HTML is unsanitized and backstopped by the CSP in `index.html`.
- gitnexus graphs come from shelling out to `gitnexus cypher` (an informal 1.6.x contract pinned by fixtures). graphify graphs come from `graphify-out/graph.json` (networkx node_link_data, also pinned by fixtures).
- **Packaging:** `src/hook` ships as an `extraResource` and is resolved via `process.resourcesPath` when packaged. `packagerIgnore` (`scripts/packager-ignore.ts`) leaves the voice assets out and copies `node_modules/node-pty` whole (minus `.pdb` files), and `asar.unpack` frees it from the archive. `rebuildConfig` rebuilds nothing on purpose, because the N-API prebuilds work. The `prePackage` hook forces `NODE_ENV=production`, because a terminal inside a dev JARVIS passes on `development`. The README links to `releases/latest/download/JARVIS-Setup.exe`, so every GitHub release must carry it: after the version bump run `npm run make`, and before the draft is published run `gh release upload vX.Y.Z "out/make/squirrel.windows/x64/JARVIS-Setup.exe"`. This is a standing request to attach the installer; do not ask again.

## Layout

```
src/main/      Electron main: listener, mappers, status, agents/, graph-sources/, pty, orchestrate, main-agent, todos, tts
src/renderer/  App.tsx + feature folders: graph/ hands/ voice/ home/ preview/ terminal/ session-screen/ todos/ session/ git/ progress/ review/ ui/
src/shared/    types and pure helpers shared by main and renderer (types.ts, wikilink.ts, text-question.ts, session-key.ts)
src/hook/      plain .mjs that agents spawn: forward, install, merge, mcp, peer, statusline, session-tail; pipeline-rules.md
tests/         vitest, mirroring src folders + fixtures/
```

<!-- gitnexus:start -->

# GitNexus — Code Intelligence

This project is indexed by GitNexus as **JARVIS** (10983 symbols, 25136 relationships, 300 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> Index stale? Run `node .gitnexus/run.cjs analyze` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? `npx gitnexus analyze` (npm 11 crash → `npm i -g gitnexus`; #1939).

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows. For regression review, compare against the default branch: `detect_changes({scope: "compare", base_ref: "main"})`.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `query({search_query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `context({name: "symbolName"})`.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method without first running `impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit changes without running `detect_changes()` to check affected scope.

## Resources

| Resource                                | Use for                                  |
| --------------------------------------- | ---------------------------------------- |
| `gitnexus://repo/JARVIS/context`        | Codebase overview, check index freshness |
| `gitnexus://repo/JARVIS/clusters`       | All functional areas                     |
| `gitnexus://repo/JARVIS/processes`      | All execution flows                      |
| `gitnexus://repo/JARVIS/process/{name}` | Step-by-step execution trace             |

## CLI

| Task                                         | Read this skill file                                        |
| -------------------------------------------- | ----------------------------------------------------------- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md`       |
| Blast radius / "What breaks if I change X?"  | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?"             | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md`       |
| Rename / extract / split / refactor          | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md`     |
| Tools, resources, schema reference           | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md`           |
| Index, status, clean, wiki CLI commands      | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md`             |

<!-- gitnexus:end -->
