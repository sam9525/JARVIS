# Changelog

All notable changes to JARVIS are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.7.1] - 2026-12-30

### Added

- To-do chart draws open tasks as steps with sizes, titles and links, beside the list (`63617b9`, `97023c0`, `702239f`, `b4b0778`, `c5b7b29`, `c7a8e5d`, `5ded24c`).
- `jarvis_todo_chart` saves a start order for a project's open tasks, and the pipeline asks before any group starts (`2cb61b5`, `58a2b5b`, `da7d52f`, `9493141`, `5ebfa6d`).
- Tasks carry a short title, written by `claude -p --model haiku` when an added task has none (`4e6ce4e`, `0b4eab1`, `86a5124`, `549438d`, `b084d49`, `ecab27a`).
- A read-only tab writes a new task's details, size and links (`2f2b014`, `962dfe6`, `c8c6ba6`, `a055011`, `4b2881f`).
- Task text shows as labelled points with a today-to-change chart (`1c9c3fc`, `31fd530`, `1b0babf`).
- Review panel lists the affected files a Claude build did not read and the checks to do by hand, and answers the manual check (`71fea0f`, `5e6b769`, `4002d43`, `4884a1d`, `ed838b1`, `73653a6`).
- Desktop alerts when a tab finishes, fails or waits while the window is not in focus; a click opens the tab (`2231e0d`, `b56b0ae`, `2904765`).
- A reached Codex or Antigravity usage limit shows with its reset time, and the pipeline asks before Claude takes over (`4ec4475`, `93cf549`, `843e81c`, `0551e97`, `1e18a4f`).
- `codexSandbox` setting limits Codex tabs to their own folder and temp folders; build peers keep full access (`854ada8`, `2d50a33`).
- Open questions survive a restart in `jarvis-open-asks.json`, and their answers are typed as one message (`013fe84`, `9ef514c`, `2a9243b`, `eef80e1`).
- Each tab's pipeline step comes back after a restart (`3538e20`).
- The main agent sets up a new project and hands it to that project's main tab, and the pipeline writes its rules file (`45ec01a`, `9402132`).
- Inbox detail box shows the open question, and an inbox row can be closed until its project works again (`649513b`, `766cf5c`).
- `idle-close.log` says why an idle or merged tab stays open (`7cb8d06`, `415af37`).

### Changed

- **Removed:** voice, spoken replies and the 3D head from the installed app; run from source to use them (`a2145a1`, `921c909`).
- The Windows installer is named `JARVIS-Setup.exe` (`921c909`).
- Every project tab closes after 60 idle minutes, measured from work and typing (`a5c2c0a`, `7cb8d06`).
- Every build gets its own tab, and the main tab no longer counts against `maxTabs` (`b117176`, `cd46372`).
- Auto-answer merges a finished build and leaves its manual checks for later (`32a3c9e`).
- The main agent compacts its context at 40% (`613b9f1`).
- The main agent says what each option does when it speaks a question (`5b1f44d`, `475fa27`, `e8b2ade`).
- Review peers get a fixed prompt and report findings with evidence lines (`e56beb4`).
- Gate questions name their spec or plan file, and its preview opens rendered at the finding's line (`62c4ab8`, `e486f82`, `2aacd5b`, `f4de10b`).
- Review peer models show at once from `jarvis-peer-model-lists.json`, refresh at app start, and flag a saved model that is gone (`73d27de`, `46a710c`, `91ba3e9`, `a2cad6e`).
- The progress panel and the inbox detail box fit their height to their content (`ba61780`, `8b47082`, `e5d8d7c`).
- A proposed task can hold 1000 characters (`bbd3073`).

### Fixed

- Hand control loads its files in a packaged build (`df4a485`).
- `npm run make` builds a production renderer even from a terminal that sets `NODE_ENV=development` (`0a0fedf`).
- A crash while saving no longer empties `TODO.md` (`63deff9`, `c84823d`).
- The to-do panel never shows a half-written `TODO.md` (`1024fb3`).
- A project's graph reloads when its GitNexus index changes, and an empty index reads as empty, not missing (`c903a58`, `386bc7d`, `988576d`, `00051ee`).
- A new project is indexed after its first commit (`6961451`).
- A turn that waits on background work still reports its message (`269b4a7`, `cbab19d`, `eb1f30b`).
- The main agent handles a repeated report once (`b1b670e`).
- A tab stays open while its background work or helper tab runs (`e9daff9`, `c2a2088`, `419ac5c`).
- An idle helper, a leftover build folder or a failed close no longer keeps finished tabs open (`12a1304`, `b77e629`, `7ff2f11`).
- A subagent leaves the project card when its turn ends (`58f1b81`).
- Inbox rows show the newest reply and never a peer's message (`5ccba82`, `b9e10f9`).
- A slow Edge TTS request no longer drops the spoken line (`508ebd7`).
- Esc clears a question on its second page (`3667228`).
- A closing peer's waiting turn stays with the tab that opened it (`26a9524`).
- Plain-text questions keep yes and no buttons, get one button per listed option, and include requests for details (`7c1ff26`, `81cc4bc`, `e01373e`).
- The question panel finds the spec or plan a question is about on disk (`07fff8e`, `95caeaf`).
- The progress panel reads a build's plan from its own log when no plan was seen (`ad0bd9a`).
- Shell reads follow a folder change and PowerShell forms, and skip comments and redirect targets (`e5e1f53`, `3f1b429`, `8ead1c7`).

## [0.7.0] - 2026-12-17

### Added

- Review peers: a project session opens read-only Codex, Antigravity or Claude peers through the `peer` MCP server (`peer_open`, `peer_wait`, `peer_close`), loaded with `--mcp-config`, and each finish goes back to the session that opened it (`c17da06`, `b3ca615`, `25f5ae1`, `2a8953c`, `bd589d8`, `1f1478c`, `b69a349`, `8b24754`, `17029cd`, `be979e9`).
- The pipeline review step opens Codex, Antigravity and Claude peers on each spec and plan and waits up to 600 s for each (`7a67946`, `1727a8c`, `a07da51`, `1723f72`).
- Build peers write on their own branch, cut from the opener's commit, and hand it back; the pipeline gives tasks marked `peer: antigravity` to them (`5a170a5`, `6035213`, `61e3e1c`, `eaf9434`, `8aad196`, `4fd7c39`, `dbc7e60`, `d1e254e`, `f5c1507`, `e10de2b`).
- Settings chooses each review peer's model per company, stored in `jarvis-peer-models.json`, from live model lists cached for a minute (`d3a7c26`, `bd048a2`, `d513e54`, `9604e22`, `32d2db1`, `b797f99`).
- Peers show as a sub-tab row under the tab that opened them, and their status row names that tab (`ddae924`, `a69ecdd`, `abbff37`, `dc5aebe`, `2bfc90c`, `0af8905`, `8466122`).
- Read-only Antigravity sessions get a hook decision from a strict read-only shell check, which refuses redirections, subexpressions and program-running git or rg flags (`46ef533`, `3be9dbf`, `9c9b568`, `9124723`, `ab20d9f`, `13188de`).
- `jarvis_trust` and `peer_trust` write the repo root to Antigravity's and Codex's own trusted folders, and a refused peer asks for trust instead of being skipped (`5167228`, `4009023`, `776ebd4`, `278217f`, `0c81818`, `77eb0b7`, `b6d5b3b`, `6c3cf56`, `b637770`, `f6dd721`, `86d2deb`, `ebc896e`).
- Worktree tabs stop at "Ready to merge", hand their spec and plan back to the main folder, and the main tab merges the queued branches (`73e370c`, `82957fa`, `4eabe45`, `0ae7ef5`, `7af981c`, `8fee38b`, `a8a8218`, `b91103d`).
- The pipeline rules ship as `src/hook/pipeline-rules.md` and install into `~/.claude/rules/jarvis-pipeline.md`; only a newer rules version overwrites it, and subagents skip it (`aad855b`, `cb41350`, `5719392`, `dc82795`).
- A Manual check gate in the pipeline, with check lines under to-do tasks that tick in the panel and close the task on the last one; auto-answer leaves this gate to the user (`d46cadf`, `19da411`, `c3d4310`, `61915d2`, `bb4cc29`, `98bc7ea`).
- Review findings are asked by consequence in plain words, with "Fix none", a preview at the finding's line, and a "fix all recommended" path that auto mode takes (`e74dfb8`, `9d928ff`, `290714e`, `99693cc`, `82492e5`, `ad01ac0`).
- The first edit of a code file that no GitNexus `impact` call named is refused through the hook reply (`a17907c`, `3e3b79e`).
- Gates that auto mode approved are recorded and listed with the finish (`e40bac8`, `3e3b79e`, `424e0f6`).
- Progress panel shows each tab's pipeline step, build task count, current plan task and live call, and opens from Home with a project picker (`542108e`, `700ef9e`, `1a1fb98`, `28146f6`, `71438b5`, `56e644d`, `b2ce206`, `4d26cd4`, `74a3d64`, `f5370fa`, `ad5cf50`, `08036ba`, `e6833b7`, `ddc336f`, `806d9a3`, `056c986`, `34273eb`).
- Git panel per project lists the last 50 commits and every local branch with its tip, and shows diffs; a diff fence in the session view opens it (`d223d98`, `9549dd3`, `a176f33`, `578706f`, `8746461`, `a5b109d`, `4c09191`, `72403a6`, `c29dd9d`).
- Session code blocks show line numbers, wrap long lines and colour diffs (`c3be5ce`, `89b2df7`, `3ec2a5e`, `0f97dac`).
- Codex and Antigravity tabs get the session view, and open on their terminal while it holds a prompt or before any status arrives (`6985a5f`, `25c706f`, `bf2b1d7`, `64c81da`).
- Project cards show running subagents and open agents (`e770569`, `e39adc5`, `cc85d83`, `47ed92c`, `7dd9822`, `21406f5`).
- `jarvis_preview` opens a file by absolute path in the preview panel, and a release note gate previews its note and closes it on approve (`bf34c9e`, `0f6cc99`, `ebbd12a`, `e7e470b`, `a1eafa8`, `8d08b53`).
- Unread finishes survive a restart in `jarvis-finishes.json`, and the main agent is nudged again while they wait (`8a0a888`, `d44609a`, `d7beedb`).
- The main agent hears when a delegated session goes quiet without a finish, and about working tasks with no session for three days (`380f493`, `ef1e6e4`, `7b957ec`, `d616e23`, `f751409`, `43b04ed`, `8852c57`).
- `jarvis_launch` takes the task as `prompt` and delivers it once the session is ready (`30794b1`, `17a72e5`, `b6b4033`, `c2534ed`, `834b818`).
- The main agent picks a new session's model, and the tab shows it when known (`0273a77`, `9ad7bd4`, `baaf4c7`).
- A fresh send names the session and its worktree folder after a free task word (`71068b0`, `3e75aba`).
- Sessions propose to-dos through `jarvis_todo_add`; proposals persist in `jarvis-todo-proposals.json` and are approved or rejected in the to-do panel (`f5e169d`, `e6d6f26`, `556de82`, `a5ebe1c`, `53e25fa`, `ed6b620`).
- `maxTabs` setting limits open tabs, and the main agent queues specs over the limit, oldest first (`b918a77`, `a5bfb4b`, `ac4dfd7`, `5bc7b07`, `2a4540f`).
- Plain-text questions are rewritten short by `claude -p --model haiku`, with named options, a summary of the output behind them, and checked buttons (`f9f2910`, `276582a`, `e7d840e`, `a994a38`, `feee570`, `f267f4d`, `27ab800`, `2ffd595`, `7675fe8`, `36feb83`, `ca8158e`, `e24bf29`).
- Question panel answers multi-select questions, types a free answer, has Back on multi-page questions and Skip on a closing "Separately" question (`5310245`, `73d3f0d`, `866b9d5`, `61b4dea`, `cc71be2`, `2db50ca`, `17b6148`, `ce7a1c9`, `328ce5f`).
- Question panel names the asking tab and queues later questions with their spoken lines (`20a36d5`, `4c53f4b`, `6669ff8`, `ee43d16`, `a92f737`).
- The main agent speaks a project session's open question and sends its answer (`4d05c65`, `7eec956`, `373141b`).
- The main agent's question waits until its spoken summary ends, and `jarvis_say` reports whether it queued or the voice is off (`2b374ef`, `c7cd94f`, `12cfaba`, `4da9674`, `b12aead`, `9ba28e8`).
- The briefing fills missing notes first, lists yesterday's open threads, rechecks them, and offers them in a morning resume question (`7e7ad7a`, `ab88325`, `32eaeab`, `9d29dd3`, `8b6dd3a`, `31f6b7a`, `3eec403`, `905b453`, `e380d0a`, `ce10e08`, `b1b8e7e`, `f8d4515`).
- `src/hook/session-tail.mjs` prints a capped tail of a session's messages; the vault workspace and the main agent may run it without a prompt (`826ea37`, `fca9fad`, `d8184c0`, `df87700`).
- Global npm and uv MCP servers that no process is running are updated on the first start of each day (`69368f9`, `ed77a4f`, `d0e7b37`, `24cfec5`, `c900f94`, `9ba98ae`).
- Orphan session worktrees are swept at app start (`093562e`, `57b7439`).
- Repos indexed by GitNexus while the app is open appear in the rail (`be623dc`, `557230d`, `83c8a1c`, `a976575`).
- Files dropped on the message box attach as paths (`47d9892`, `f20bc80`, `e0aea74`).
- The message box and the inbox detail resize from their edges and keep their size across restarts (`9835091`, `829a615`, `dc99a42`, `845b8de`, `0f5e3bc`, `3390605`, `58fb80e`, `d7cbd14`).
- Mermaid code blocks draw as diagrams in notes and the preview panel (`93322fb`, `cad2690`, `5e4dfea`).
- The task view is centred, sized from its content, and keeps its width across restarts (`3002921`, `948ab47`, `241ae90`, `a115eaa`, `5a72b39`).
- The session tab strip scrolls by wheel and drag once tabs reach 180 px, and a double-click on the tab heading returns to the tab's own session (`25e7ff6`, `80f5644`, `89624da`).
- A preview opened from a question draws above every panel (`b45f938`, `3102d4b`, `7cbcf2e`).
- The session screen shows the main agent's spoken lines as text (`5789cd1`).
- The window is cross-origin isolated so Whisper runs on several threads; `window.__voice` reports the count (`ce97014`, `ab6002f`).

### Changed

- **Removed:** the per-project session cap; a project opens any number of sessions, up to `maxTabs` (`8d65c2f`, `5515717`, `e3bc704`, `55c5cff`, `a88455f`).
- `jarvis_send` sends `/clear` to the target tab first unless the prompt is marked `followUp`, and refuses a working tab (`456242d`, `0109e4d`, `7a3cd5f`).
- The main agent sends task lines, and the pipeline steps come from the installed rules file (`1fa3004`).
- Codex and Antigravity tabs approve their own commands unless read-only (`6d95ee4`, `4f428f2`).
- Markdown notes open in the rendered view (`5705f2a`).
- The main agent asks which project a task is for instead of guessing (`16681f2`).

### Fixed

- Hook bodies keep multi-byte text split across socket chunks, and the 1 MiB cap counts bytes (`603e618`).
- A finish nudge waits while the user types to the main agent instead of clearing the draft (`9b283db`).
- `jarvis_send` presses Enter again when a prompt was not submitted (`927def1`, `f4e244c`, `7687fa0`).
- New Claude tabs wait for their first hook before the prompt is typed (`ba929b1`).
- `jarvis_trust` without a boolean `accept` is refused instead of declining the folder (`ac0088b`).
- An Artifact's comment subscription no longer holds back a finish (`9f43830`).
- Antigravity tabs send their finish to the main agent (`1e78295`).
- A parked `jarvis_watch` stays parked until a finish or its timeout, and long waits no longer fail at 300 s (`6995537`, `a253486`).
- A session worktree no longer shows as a project of its own (`1f5e4ea`).
- The GitNexus counts line in `CLAUDE.md` and cherry-picked commits no longer keep a worktree open, and removal rechecks use before each step (`98f6613`, `0e74e6a`, `65e3638`).
- Plain-text questions show only their asking sentences and catch follow-up tails, question lists, option colons, Reply choices and "Separately" asides; rhetorical probes no longer open the panel (`8c58726`, `4350a47`, `93e7c12`, `c58bb93`, `8af959a`, `7d095bd`, `bcdda5a`, `edd57d4`).
- The question panel draws bold, code and line breaks, and stays up while the asking session is open (`36c0a55`, `5d8cca9`).
- Only Claude sessions read a transcript title at turn end (`084dce6`).
- The task, to-do and question panels fit their content, stay where dragged, and the new-task button no longer covers the last row (`d7128d3`, `b7f794b`, `d020d34`, `16d1d74`, `ad5d028`).
- A mid-turn status push no longer speaks the last reply again (`df8c05b`).
- The main agent no longer appears in the inbox (`51d4d5e`).

## [0.6.0] - 2026-11-19

### Added

- Codex runs in a JARVIS tab: hooks reach `codex.exe` through `-c` flags with `--dangerously-bypass-hook-trust`, and its shell reads, searches and `apply_patch` edits light the graph (`dde24c4`, `f94fbd5`, `63b78c5`, `26f7866`, `468613a`, `72deecc`, `37fdecd`, `3652115`).
- `codex.exe` is found at each launch in the Codex app folder or on `PATH` (`b375a17`).
- `jarvis_send` refuses a Codex session whose turn is unfinished or whose plan choice is open, and a failed Codex resume starts a fresh session (`6f5581d`, `2ed5518`, `f54c99f`).
- The Antigravity CLI (`agy`) runs in a JARVIS tab: hooks load from `<userData>/antigravity-hooks` through `--add-dir`, and its reads, edits and shell searches light the graph (`cc3f148`, `7190daf`, `070e1a6`, `3431fd7`, `42b6df3`).
- An Antigravity session shows "waiting on you" from the OSC 9 notification code in its terminal stream, and its finish message comes from its transcript (`a7efcab`, `5c8912b`, `3233e1f`, `bc92b9b`).
- `jarvis_launch` and `jarvis_send` take `agent: "codex"` or `agent: "antigravity"`, and `jarvis_list` rows carry `agent` (`6f5581d`, `5816383`).
- A send never types into Antigravity's own folder-trust question; the refusal names the tab that stays open (`5816383`, `d9f5970`).
- Codex and Antigravity tabs and cards wear an agent mark, and the terminal's view line names the open tab's agent (`7a3d516`, `72ca729`, `0360a01`).
- The main agent guide resumes a session with no closed row through `/resume` and its transcript id (`3b70fcd`).

### Fixed

- A sent slash command runs before the next prompt is typed (`0552735`).
- A sent `/model` that waits on its switch confirm opens the question panel, which answers with that confirm's own two rows (`c560874`, `68bdfe1`).
- Sends are held, and Esc is offered, while a resumed session may show Claude Code's resume menu (`ca18d93`).
- A JARVIS started inside a JARVIS terminal no longer passes its `JARVIS_AGENT` to new tabs (`73353e0`).

## [0.5.5] - 2026-11-13

### Added

- Plain-text questions at turn end are parsed by `src/shared/text-question.ts`, shown in the question panel with their options, and answered from it (`77ceec1`, `9627beb`, `ea4db6e`).
- Auto-answer button (`AutoAnswerToggle`) answers `AskUserQuestion` through the `PreToolUse` hook reply: `Approve` on a Spec or Plan gate, or the `(Recommended)` option; it is off at every start (`ebb357b`, `da76614`, `4ee0d74`).
- Composer slash list shows the session's skills and custom commands when the draft starts with `/` (`98c7891`, `ad05a1e`).
- Mission-control cards show a finish marker, and every status surface shows a turn that ended on a question or an API error (`246b51f`, `e7ab5d9`, `0cde60a`).
- `jarvis_list` and `jarvis_watch` return `ended` (`finished`, `question` or `failed`) and `error` for each turn (`65e38d2`).
- `src/hook/merge.mjs` registers a `StopFailure` hook, which reports API errors at turn end (`0926aca`).
- `jarvis_launch` takes `resume: true` to continue a closed session for the same work (`239311b`).
- Delegate sessions the main agent launched close after 30 minutes of silence; `JARVIS_IDLE_CLOSE_MS` overrides the delay (`f73697c`, `c24d5c0`).
- A batch that splits opens one tab per spec (`7e087a6`, `d46a293`).
- `Ctrl+Shift+T` opens and closes the to-do list; the `todoToggleKey` setting changes it (`05afcf5`, `55cd324`).
- `Ctrl+Backquote` folds and unfolds the terminal, which folds on project entry; the `terminalToggleKey` setting changes it (`26c36ed`, `01dbe2c`).
- `scripts/measure-load.mjs` samples the JARVIS process tree once a second into CSV per scenario (`a83d194`).

### Changed

- The finish nudge names the workspace and the tab (`0b1f826`).
- The main 3D graph draws its links as one merged layer and runs at up to 60 fps (`371a94b`, `93a2566`).

### Fixed

- A `jarvis_send` prompt with a newline, or over 1024 bytes, arrives as one paste block, with control characters removed (`2ba5986`, `85f3ff4`, `9122d86`).
- A text reply from the question panel is sent once, and a refused reply names its reason (`274a121`, `20a2a85`).
- The question panel ignores code, quotes and a question heading over a list, and catches loose lists, short tails and choice requests (`b126dfe`).
- An old text question closes when the session's next turn ends on a statement (`f3f99b6`).
- A question that auto-answer answered stays in the panel until it is dismissed (`fa033ac`).
- A turn that waits on background work no longer counts as finished (`bca09fe`).
- Finished shows only for the session's own `Stop`, and only when no idle session is unfinished (`98d6886`).
- Closing a worktree removes its links as links before git deletes the worktree (`600098c`).
- Spec gate and Plan gate headers count as gates (`effe47f`).
- The preview loads the markdown grammar, and a failed highlight is logged with its file name (`8147bda`, `86fe66e`).
- `forward.mjs` prints only a `PreToolUse` reply, and auto-answer answers only fresh events (`1666e31`, `9122d86`).
- Shortcut settings refuse risky keys and a key the other shortcut uses (`a753b2e`, `8a20c4c`).
- `jarvis_launch` with `resume: true` keeps the replaced conversation on offer, and its refusal names the real reason (`3734436`).

## [0.5.4] - 2026-11-05

### Added

- A session screen that replaces the raw terminal: a streamed transcript with cards, a status line, a composer with pickers and pasted images, and Up and Down to recall earlier prompts.
- Several sessions per project, each in its own terminal tab with a topic name, its own git worktree, and its own questions and highlights. The main agent can launch, close, resume and address them by tab.
- Previews of the spec or plan a question is about, opened from the question panel and closed when you approve.
- A "working" mark in the to-do list, and one batch prompt per project.

### Changed

- Idle home cards show a cached graph picture so they appear at once, and each card shows its session's current step and pipeline stage.
- A tab holding unmerged work, unsent text or a draft stays open and offers "Close anyway"; a tab whose work is merged closes itself. A crashed session keeps its tab until you close it.
- The main agent's guide is rewritten when its source changes, the finish nudge is shorter, and long spoken lines are split into parts so the Edge voice no longer fails on them.

### Fixed

- Nothing the agent sends, nudges or briefs, and nothing sent from the session screen, is typed in while a prompt or question is open. A prompt's status clears once it is answered, and a question disappears when its session ends. Launched sessions get the stored Windows PATH.

## [0.5.3] - 2026-10-22

### Added

- The code preview shows line numbers and git change markers, refreshes when Claude edits the open file, and opens a markdown note as colored source with line numbers.
- The graph fits to the screen after a filter change, and a node's label turns amber while it wears the modified ring.
- Reopening the app within an hour resumes each project's session.
- A to-do is checked off when a workspace reports its work merged into develop.
- The daily briefing pulls the notes vault first and reads the latest date's note from every machine.

### Changed

- A project's main color is redrawn when it looks too much like another project's, and group colors stay visibly distinct.

### Fixed

- A failed code graph load now shows why and is never cached, and the index button no longer appears for an empty graphify graph.
- The main agent's input is cleared before a nudge is typed, and node-pty's spawn helper regains its execute permission on install.

## [0.5.2] - 2026-10-02

### Added

- A launched session asks you before its folder-trust prompt is answered, and the main agent gets a `jarvis_launch` tool.
- The daily briefing is delegated to the vault workspace.
- Double-clicking a to-do opens it in a view panel, and the to-do composer, panels and `@project` completion are shared across screens.
- The ring view reopens on the last centered workspace, the 3D graph draws the search pulse ring, and mission-control cards are bordered by status, blue while working.
- A new arc reactor app icon, a README, and an MIT license.

### Changed

- Modified nodes are drawn as a ring beside the read ring instead of being recolored.
- A packaged macOS build gets its shell PATH and media permissions.

### Fixed

- Each paragraph's lead sentence is spoken as the summary, and a launched session is waited on until it settles.

## [0.5.1] - 2026-09-28

### Added

- A to-do list: a panel grouped by project with colored headers, a split composer to add tasks, and a toggle button, centered at half height and growing with the list.
- A `jarvis_todos` tool so the main agent can read and edit the list.
- The daily briefing opens with a short spoken summary.

### Fixed

- Refused to-do edits are reported and unreadable task text is guarded against.
- The to-do panel can shrink when you drag its edge.

## [0.5.0] - 2026-09-26

### Added

- A daily briefing: on the first launch of a day the main agent resumes its session and is nudged to brief you from your notes, with the notes folder picked in settings.
- An Edge read-aloud voice as a fallback when ElevenLabs gives no audio.
- Only the first paragraph of a long message is spoken.

### Fixed

- The main agent's transcript is found on any path and the session is resumed on relaunch.
- Each turn's reply is spoken even when its text repeats.
- The Edge voice works in a packaged build.

## [0.4.4] - 2026-09-11

_The installers for this release are still labeled 0.4.3._

### Added

- Claude's question appears in a centered panel you can answer without opening the terminal.
- Running `gitnexus impact` lights the blast radius on the graph, with hop counts, not just the file.
- A boot sequence: the cockpit opens in reading order, with the rail opening first workspace to last.
- Six status kinds, with asking split out of working, and a crashed session reads as crashed. They show on the rail, the cards and the inbox.

### Fixed

- Hooks, the MCP server and node-pty are included in a packaged build, so the main agent runs there too.
- One answer is taken at a time, and a question clears for the workspace it names.
- A markdown preview shows as a note in a code workspace, not as source.

## [0.4.3] - 2026-09-01

### Added

- Pick the head's mouth by hand when the model has no rig, or let the app find it by detecting the face in a render of the head.
- The head renders with the model's own materials and its mouth moves with the voice, in both render modes.
- The main agent's inbox summary is shown in full.

### Changed

- Whisper runs in its own worker, which keeps voice recognition from stalling the window.
- The mouth opens by how loud the voice is rather than how sharp, and costs nothing per frame when off.
- The settings column stays 250px wide however large the window is.

### Fixed

- The colour head is drawn upright, lit and aimed the right way, and can be switched on and off repeatedly.

## [0.4.2] - 2026-08-29

### Added

- The main agent's voice is drawn as a head over a waveform bar equalizer that rests as dots. The head is built from a real mesh, and you can upload your own model from settings.
- Each project gets one hue, and group colors are drawn at random with recent picks kept apart.

### Changed

- The main agent is asked for the fewest words in its summaries.
- The head is drawn only when the voice is on, and three is loaded with it.

### Fixed

- A project has the same color in Fleet and at home, and hues are spread over the free color wheel so two domains cannot share one.
- Only the workspace that just finished is summarised.

## [0.4.1] - 2026-08-26

### Added

- A dedicated main agent that launches at boot on Sonnet, with its own folder and standing instruction. It stays out of the graph views and out of packaged builds.
- Delegate finishes are queued and announced, the agent's summary is spoken, and `jarvis_watch` and `jarvis_say` are exposed as tools.
- Speech through ElevenLabs with a fallback to the system voice, configured in settings with an encrypted key.
- Choose the microphone voice listens on, and the Claude model on the terminal launch overlay.

### Changed

- The spoken summary is held to one sentence, and the app stays deaf for a moment after the mouth closes.
- The terminal folds at launch and settings stay pinned on top.

### Fixed

- Only the main agent's workspace gets the jarvis MCP server; it is stripped from the rest.
- The live flag is based on the app's own terminal process, and home counts only the workspaces it renders.

## [0.4.0] - 2026-08-23

### Added

- Voice control for the orchestrator's session: local whisper transcribes microphone speech, a "jarvis" wake word opens a dictation, and a multi-breath command is typed into the session.
- The orchestrator's status message is read aloud.
- A voice toggle button and a voice control setting that is remembered.

### Fixed

- Voice no longer drops commands, speaks stale or self-triggering messages, or misreports the microphone.
- What was said is transcribed correctly, with embedded whitespace collapsed.

## [0.3.6] - 2026-08-13

### Added

- A HUD look: design tokens, a bezel and a scanline overlay.
- Terminal, preview and settings become floating panels that you drag, resize from any edge, minimize to their title bar, and whose positions are remembered.
- The window and every panel scale to the display.
- Hand control can pinch to grab a panel under the hand cursor.
- Subtle idle motion on the HUD, with a reduced-motion fallback.

### Changed

- Closing a workspace terminal closes it instead of folding it to a stub, and home's terminal collapses to an inbox strip.

### Fixed

- Panel stacking, dragging and window resizes no longer restart the graph simulation, and panels stay clear of the header.
- A foreign session no longer blanks a workspace's inbox message.

## [0.3.5] - 2026-08-08

### Added

- Inbox rows expire after 6 hours idle with no live terminal.
- Mission-control card graphs load in parallel.

### Changed

- Ring tiles animate smoothly, and the ring's centre graph waits for the entrance to finish and honours the view filters.

### Fixed

- The ring and fleet refresh storm is gone, and ring rotation no longer rebuilds the centre graph.
- Mission-control cards repaint their highlights, and 3D nodes no longer rebuild on each update.
- A disarmed hand toggle no longer reads as camera-off, and home views keep their gesture map.

## [0.3.4] - 2026-08-05

### Added

- Hand control for the graph: a webcam hand toggle, a fist to disarm and a held palm to arm, a pinch to drag, a two-finger tap to open, and palm roll to orbit.
- Hand control on the 2D, 3D and fleet graphs, and two palms spreading to zoom.
- A setting to turn hand control on, off by default.

### Fixed

- Swipe is fingertip speed at any frame rate, and palm posture survives tracker noise.
- Two-palm mode hands back the one-hand state it froze, and an abandoned bend expires.
- Refresh re-fits and re-centres the ring.

## [0.3.3] - 2026-07-30

_No git tag; dated by its version bump commit._

### Added

- The groundwork for hand control: a webcam hand-landmark tracker over local MediaPipe, a gesture engine, and smoothing filters.
- A ring-view hand toggle that rotates, snaps, steps and opens tiles.

### Changed

- The content security policy allows WASM compilation for hand tracking.

## [0.3.2] - 2026-07-30

### Added

- A ring view, the third home view: tiles rotate around a centre graph that loads once the rotation rests.
- Tiles fly out from the hub when the ring opens, and the centred tile swells as it reaches the front.

### Fixed

- Tile clicks land and the rotation animates to the centred tile.
- Refresh picks up a graph source added after launch, the reindex button names the right tool for each source, a graphify workspace is not offered indexing, and the mouse wheel rotates the ring instead of the 3D camera.

## [0.3.1] - 2026-07-29

_No git tag; dated by its version bump commit._

### Added

- Graphify as the third graph source: a project with a `graphify-out/graph.json` shows file and symbol graphs.

### Changed

- Symbol graphs are loaded through the source registry rather than gitnexus directly.

## [0.3.0] - 2026-07-28

_No git tag; dated by its version bump commit._

### Added

- A graph-source registry (vault and gitnexus), so each workspace resolves its own source and the rail groups workspaces by it.

### Changed

- The renderer no longer routes by workspace kind: one active-graph load path serves every source.

### Fixed

- The full call is readable through a tooltip on mission-control cards.

## [0.2.4] - 2026-07-28

### Added

- An orchestrator: the vault workspace gets an MCP server with `jarvis_list` and `jarvis_send`, so one agent can see and message the others. Inbox and cards show who delegated a session.
- A command center that opens by default, with a Cards or Fleet toggle; Fleet merges every workspace graph into one map, in 2D or 3D, with a refresh button.
- A per-workspace terminal and inbox detail panel, with the last inbox message kept across a restart.
- Per-workspace graph groups and a halo opacity slider.
- The call line names the running skill.

### Changed

- The home terminal is pinned to the cockpit's own repo, and the reply box is gone from the terminal panel.
- The Fleet 3D graph is lighter, with a single blue backdrop.

### Fixed

- The listener is hardened, undelivered orchestrator writes are reported, and prompts are submitted as a separate carriage return.

## [0.2.3] - 2026-07-23

### Added

- An inbox of live sessions with a message detail panel and a reply box that sends your reply into the session.
- The last message of a session is kept in the workspace status.
- A code-only symbol graph level, with a toggle, loaded from gitnexus; highlights resolve to the symbol's file.

### Fixed

- The symbol graph refreshes correctly and shows search match rings.

## [0.2.2] - 2026-07-23

### Added

- Add a project from the workspace rail, and index it from a mission-control card that has no graph.
- A session replay bar: scrub back through a session's events and chapters.
- Hot nodes grow and brighten with deliberate touches, in 2D and 3D.

### Fixed

- Projects with no git history or gitnexus index can be indexed, and a hung gitnexus analyze times out.
- Match rings last as long in 3D as in 2D, and a card's Enter no longer steals the index button's.

## [0.2.1] - 2026-07-22

### Added

- A mission-control home screen: a card grid with a frozen graph thumbnail and a live highlight layer, and a status badge on each rail button.
- Per-workspace status computed in the main process: running, waiting, idle.
- Matched files from Grep and Glob glow in 2D and 3D.
- A dangerous-mode launch button that skips Claude's permission prompts.

### Changed

- The dangerous-mode launch needs a second click, and thumbnail canvases are parked to stay cheap.

### Fixed

- The terminal tab stays off the mission-control screen, and the path list pulled from a tool response is capped.

## [0.2.0] - 2026-07-22

_The merge commit this tag points at says "for v0.3.0" by mistake._

### Added

- A workspace rail: each workspace has its own graph, highlights, preview and docked terminal running Claude in its own process.
- Workspaces come from your vault and the gitnexus registry, and code graphs load from gitnexus.
- Code previews are syntax-highlighted.
- Hook events are routed to the right workspace by folder.

### Changed

- The cockpit layout is responsive, and the terminal panel starts collapsed.
- Hooks are installed into `settings.local.json` instead of the shared settings.

### Fixed

- The terminal refits on window resize, and a failure to load node-pty no longer blocks startup.
- The gitnexus repo name is validated before it is used in a shell command.

## [0.1.1] - 2026-07-22

### Added

- A note preview that renders markdown with Obsidian callouts, inline embeds, and clickable wikilinks and external links.
- Read nodes become a persistent ring with a numbered trail of read-order arrows in 2D and 3D.
- The last-read note opens in a docked preview, and the graph zooms to it. A focus-zoom setting sets how far.
- Refresh the graph from the HUD button or F5.

### Changed

- A hologram look in Tailwind for the graph canvas, HUD, settings and preview, and the menu bar is removed.

### Fixed

- A security policy blocks note content from leaking out, and window navigation is guarded.
- A new prompt closes the preview and resets highlights, and a failed rescan no longer breaks the cached graph.

## [0.1.0] - 2026-07-13

### Added

- The first release: a live graph of your vault that lights up as Claude Code reads, searches and edits notes, driven by hooks.
- Notes appear as nodes linked by wikilinks, markdown links and tags, with a centered preview on a read.
- A hook installer, and a localhost listener that receives the hook events.
- Graph settings: filters, groups with colors, display and force sliders, and your chosen vault folder is remembered.
- A 2D and a 3D graph view, with labels, hover highlights, glow, halos and idle rotation.
