<p align="center">
  <img src="assets/icon.png" alt="JARVIS arc reactor icon" width="128" />
</p>

<h1 align="center">JARVIS</h1>

<p align="center"><strong>See and check what your coding agents did.</strong></p>

A desktop app that runs Claude Code, Codex and Antigravity side by side. It lights up the files they touch, and shows what a finished build changed and which affected files it did not read.

[![Watch the 45-second demo: agents at work, a review of the plan, and the file a build did not read](assets/demo-poster.png)](assets/demo.mp4)

**[Download for Windows](https://github.com/sam9525/JARVIS/releases/latest/download/JARVIS-Setup.exe)** · [Install steps](#install) · [What JARVIS changes on your computer](#what-jarvis-changes-on-your-computer)

## See, check, review

### See

- **Live graph.** Each project is drawn as a graph of its files. A search pulses, the files it matched glow for a few seconds, and an edited file stays marked until your next prompt.
- **Read trail.** When JARVIS sees an agent read a file, the file gets a ring, and arrows show the order.
- **Session replay.** Drag a slider to see the graph at any earlier point of the current session.
- **Status cards.** The home screen has one card per project, so you can see which agent is working, which one waits for you, and which one is idle.

**Needs:** the graph, the read trail and the replay of a code project need a GitNexus or Graphify index. Without one, the project still has its card, its status and its terminals. A folder of notes needs nothing.

### Check

When a build is ready for you to check, press **Review** on its row in the Progress panel. The Review panel shows:

- the files the build changed, with a count of the changed test files;
- the files that import them and that the build did not read. Click one to open it. When very many files import one changed file, you see a count instead;
- the checks to do by hand.

**Needs:** a git repo with a `develop` branch, and the superpowers plugin for Claude Code. The list of unread files also needs a GitNexus index. See [To get the Review panel](#to-get-the-review-panel).

### Review

- **Second opinions.** Codex, Antigravity and Claude open as read-only review peers. They comment on a spec or a plan before the build starts, and you choose which findings to fix.
- **Build peers.** A peer can also build one task on its own branch. The session that opened it reviews and merges the work.

**Needs:** a Claude Code session in a project opens the peers. The review of each spec and plan comes with the superpowers plugin. Codex and Antigravity are separate installs, each with its own sign-in. A peer that is not installed is skipped.

## Install

### Windows

You need Windows 10 or 11.

1. Install [Node.js](https://nodejs.org/en/download) 22 or newer, [Git](https://git-scm.com/downloads/win) and [Claude Code](https://code.claude.com/docs/en/setup). Run `claude` once in a terminal and sign in.
2. Optional: install [Codex](https://github.com/openai/codex#readme) and the [Antigravity CLI](https://antigravity.google/docs/cli/install). Run `codex` or `agy` once and sign in. For Codex, use its PowerShell installer: JARVIS looks for `codex.exe`, which the npm package does not put on your `PATH`.
3. Download [`JARVIS-Setup.exe`](https://github.com/sam9525/JARVIS/releases/latest/download/JARVIS-Setup.exe) and run it. The installer is not signed, so Windows may show "Windows protected your PC". Click **More info**, then **Run anyway** to continue.
4. When JARVIS asks for a folder, pick a folder of Markdown notes. An empty folder works.
5. Open the **Orchestrator** panel at the top right and click **Raw terminal**. Claude asks there if you trust the folder of the main agent, which JARVIS made in its app data. Choose **Yes, I trust this folder**. A project that Claude has not seen before asks the same in its own terminal.
6. Click **+** on the rail at the left and pick the folder of a project. Open the project and click **Launch Claude**.
7. To see the project's graph, index it with [GitNexus](https://github.com/abhigyanpatwari/GitNexus). It needs Node.js 22.18 or newer in version 22, or 24.11 or newer.

   ```bash
   npm install -g gitnexus
   ```

   Then click **Index with GitNexus** in the project. It runs `gitnexus analyze`, which also writes a section to the project's `AGENTS.md` and `CLAUDE.md` and adds skill files. To skip that, run `gitnexus analyze --index-only` in the project folder yourself.

Read [What JARVIS changes on your computer](#what-jarvis-changes-on-your-computer) before the first start.

The installed app has no voice, spoken replies or 3D head. They run [from source only](#voice-from-source-only).

### To get the Review panel

1. In Claude Code, install the [superpowers](https://github.com/obra/superpowers) plugin:

   ```text
   /plugin install superpowers@claude-plugins-official
   ```

2. In your project, make the `develop` branch if it has none. JARVIS starts builds from it and merges them into it.

   ```bash
   git branch develop
   ```

3. For the list of unread files, index the project with GitNexus, as in step 7 of the [Windows install](#windows).

Then open a new Claude session in the project and ask for a code change. JARVIS tells the session to write a spec, then a plan, then build. The **Review** button shows when the build reaches its manual check.

### macOS and Linux, from source

macOS is supported from source. Linux is not tested. Install Node.js 22 or newer, Git and Claude Code first, then:

```bash
git clone https://github.com/sam9525/JARVIS.git
cd JARVIS
npm install
npm start
```

The same commands work on Windows.

### Voice, from source only

```bash
npm run voice:assets
npm start
```

The first command downloads the Whisper speech model (about 760 MB) and the files it runs on into `public/voice/`. Voice does not start without them. Then turn on **Voice control** in settings.

## Agents

| Agent       | How a tab opens                                                                  | What lights the graph                                                                        | What it may do without asking                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code | **Launch Claude**, the `+` tab, the main agent, or a peer                        | Its read, search and edit tools                                                              | What your Claude Code settings allow. It asks for the rest, unless you click **Launch without permission prompts**. A Claude build peer never asks.                                                                |
| Codex       | Ask the main agent for a Codex tab, or a Claude project session opens a peer     | File reads and searches found in its shell commands, and the files its patches change        | Everything: it runs commands and edits files without asking. Set **Codex sandbox** to **Workspace only** in settings to let new tabs write only in their folder and in temp folders. Build peers keep full access. |
| Antigravity | Ask the main agent for an Antigravity tab, or a Claude project session opens one | Its file read, edit and write tools, and file reads and searches found in its shell commands | Everything: it runs commands and edits files without asking. JARVIS has no setting to limit it.                                                                                                                    |

Reads that Codex and Antigravity make through shell commands are found on a best-effort basis, so some can be missed. A search in their tabs pulses, but the files it matched do not glow.

Review peers are read-only for all three agents: Claude and Antigravity run in plan mode, and Codex runs in its read-only sandbox. You pick the model of each review peer in settings. If a Codex peer says that your account does not support its model, pick another one there.

The question panel, permission cards and status line work in Claude tabs only. When Codex or Antigravity asks something, its tab shows the terminal and you answer there.

## What JARVIS changes on your computer

JARVIS starts agents, so it writes some settings for them. It writes them again when it needs them, so undo a change after you stop using JARVIS.

### In each project

- **Hooks and status line.** When a Claude session starts, JARVIS adds its hooks to `.claude/settings.local.json` in that session's folder. It also adds a status line there if that file has none; it still prints your own status line from `settings.json`. In your notes folder it also adds a rule that lets Claude run `session-tail.mjs`, a JARVIS script that prints the last messages of a session, without asking.
  - Undo: delete the hook entries that run `forward.mjs`, the `statusLine` entry that runs `statusline.mjs`, and the permission rule with `session-tail.mjs`. If JARVIS made the file, delete the file. Do this before you uninstall JARVIS: the entries point into its install folder, so without it Claude can show hook errors in those projects. An update moves that folder too. Start a Claude session in the project from JARVIS once, and the entries are right again.
- **Old JARVIS entries.** JARVIS removes the hooks an early version left in `.claude/settings.json`. It also removes a server named `jarvis`, and its own old `peer` server, from the project's `.mcp.json`.
  - Undo: restore the file from git. If you have your own MCP server named `jarvis`, give it another name.
- **Git exclude list.** When JARVIS makes a worktree, it adds `.worktrees/` and `.claude/settings.local.json` to the repo's `.git/info/exclude`.
  - Undo: delete those two lines.
- **Worktrees and branches.** Extra tabs work in their own git worktree under `.worktrees/`. Peers get a branch that starts with `peer/`.
  - Undo: run `git worktree remove <folder>`, and `git branch -D <branch>` for a branch you do not want.
- **Worktree clean-up at start.** Every project in the GitNexus list (`~/.gitnexus/registry.json`) appears in JARVIS by itself. At each start, JARVIS removes the worktrees under `.worktrees/` in all its projects that no session uses, that have no uncommitted work, and whose commits are all in `develop` (or in the current commit when there is no `develop`). This includes worktrees you made there yourself. These do not count as work and are deleted with the worktree: loose files in `.playwright-mcp/`, changes to line endings only, new GitNexus counts in `CLAUDE.md` or `AGENTS.md`, and the ignored items `node_modules/`, `out/`, `dist/`, `build/`, `.vite/`, `.gitnexus/`, `.claude/` and `.mcp.json`. Any other ignored file keeps the worktree.
  - Undo: a removed worktree does not come back, but its commits are in the branch it was merged into. Keep your own worktrees outside `.worktrees/`. To take a project off the GitNexus list, run `gitnexus remove <name>`, which deletes its index.

### In your home folder

- **Pipeline rules.** At start, JARVIS writes `~/.claude/rules/jarvis-pipeline.md`. It changes how every Claude session in a JARVIS project answers a request to change code: Claude writes a spec and a plan first, builds and commits on its own branch, and asks you at each step. After your OK it merges into `develop` and deletes the branch. It opens up to three review peers for the spec and again for the plan, and may open more to check findings or to build tasks. The peers use the quota of their own accounts. Claude sessions outside JARVIS are told to ignore the file.
  - Undo: delete the file. JARVIS writes it again at its next start. To keep it off while you use JARVIS, replace its whole text with the line `<!-- jarvis-rules-version: 9999 -->`.
- **Trusted folders.** When you answer that you trust a repo for Codex, JARVIS adds it to `~/.codex/config.toml`. For Antigravity it adds the repo to `~/.gemini/antigravity-cli/settings.json`. When an Antigravity tab opens in a worktree of a trusted repo, JARVIS adds that worktree too, and removes the entries of that repo's worktrees that no longer exist. JARVIS does not write Claude Code's own trust list.
  - Undo: delete the repo's `[projects.'<path>']` block from the Codex file, and its paths from `trustedWorkspaces` in the Antigravity file.
- **App data.** JARVIS keeps its settings, your to-do list and its hook files for Antigravity in `%APPDATA%\jarvis` on Windows and `~/Library/Application Support/jarvis` on macOS.
  - Undo: delete the folder. This also deletes your to-do list, `main-agent/TODO.md`.

### While it runs

- **Codex and Antigravity run without asking.** Tabs that are not read-only start with `--dangerously-bypass-approvals-and-sandbox` (Codex) or `--dangerously-skip-permissions` (Antigravity).
  - Undo: for Codex, set **Codex sandbox** to **Workspace only** in settings. Its commands can then write only in the tab's folder and in temp folders, and it asks for the rest. MCP tools are not limited, and build peers keep full access. For Antigravity there is no such setting.
- **Codex hook check.** Each Codex tab starts with `--dangerously-bypass-hook-trust`, so Codex does not ask you about the JARVIS hooks. It does not ask about your other Codex hooks in that tab either.
  - Undo: nothing is saved. Codex asks as usual outside JARVIS.
- **Daily MCP updates.** On the first start of each day, JARVIS updates the MCP servers in your Claude, Codex and Antigravity settings that are installed as global npm packages (Windows only) or uv tools and whose command is a full path to that install. It skips a server that is running. Servers started with `npx` or `uvx` are left alone.
  - Undo: install the version you want again, for example `npm install -g <package>@<version>` or `uv tool install <package>==<version>`. A uv tool installed from git needs its old commit instead. There is no setting to turn the update off, so the next daily update can replace it.
- **Git pull in your notes.** Only with the [daily briefing](#daily-briefing) on: JARVIS runs `git pull --ff-only` in the daily notes folder before a briefing.
  - Undo: click **Clear** under **Daily notes** in settings to turn the briefing off.
- **Short calls to Claude.** JARVIS runs `claude -p --model haiku` in the background to shorten a question, to sum up the work that led to it, and to give a long to-do task a title. The calls send that question, up to the last 20,000 characters of the agent's text, or the task to Claude, and they use your Claude quota.
  - Undo: nothing is saved in your projects. There is no setting to turn the calls off.

### Privacy

- The hook listener accepts connections from your own computer only. The routes that control agents need a custom header, so a web page cannot call them.
- Hand control reads the webcam on your computer. The hand model ships with the app.
- **From source only:** voice recognition runs on your computer, and your speech is not sent anywhere. Spoken replies do send their text: to ElevenLabs if you set a key, else to Microsoft Edge's read-aloud service. If both fail, your system voice speaks. The Edge service is undocumented and not meant for other apps, so it can stop working at any time.

## Features

- **Many workspaces.** A rail on the left switches between your notes and your repos. Each has its own graph, terminal and status.
- **Several sessions per workspace.** One tab each. See [Sessions](#sessions).
- **Three home views.** `Cards`, `Ring` and `Fleet` show the same projects in different ways.
- **2D and 3D graphs.** Notes graph their `[[wikilinks]]`, Markdown links and tags. Code repos graph files and imports. See [Graph sources](#graph-sources).
- **Main agent.** One extra Claude Code session starts with JARVIS and sits above the projects. It lists them, sends work into their sessions, hears when they finish, and keeps your to-do list. See [MCP tools](#mcp-tools).
- **Hand control (optional).** Webcam gestures pan, orbit, zoom and open items. See [Gestures](#gestures).
- **Voice (optional, from source only).** Say "Jarvis …" and the command is typed for the main agent. You still press Enter. Replies are read aloud, with a wireframe head and waveform.
- **Inbox.** A list at the top of the terminal panel with one row per workspace: its status, and the last message or the current tool call. It is read-only.
- **Desktop alerts.** When a tab finishes, asks a question or needs a permission while JARVIS is not in focus, a system notification says so. Click it to open that tab. On macOS this needs a code-signed build.
- **To-do list.** The main agent keeps your tasks in `TODO.md`, grouped by project. A task in progress is marked `- [/]`. Checks you leave for later are listed under the task, and the task closes when they are all ticked.
- **Daily briefing (optional).** A summary of your newest daily note. See [Daily briefing](#daily-briefing).
- **Auto-answer (optional).** The `A` button beside the settings button answers a Claude project session's questions for you: `Approve` for a spec or a plan, the recommended review findings, `Merge, check later` for the manual check, and any other question that has exactly one option marked `(Recommended)`. Trust questions, opening peers, the start order, merge problems, failed hand-offs and usage limits still wait for you. It is off after each restart.
- **Floating panels.** You can drag, resize and collapse the panels.

## How it works

JARVIS watches the agents. It does not search or edit code itself.

1. JARVIS starts each agent in a terminal, with hooks. Claude Code reads them from `.claude/settings.local.json`, Codex gets them on its command line, and Antigravity loads them from a folder in the JARVIS app data.
2. Each hook runs `src/hook/forward.mjs` with Node.js, which sends the event to a local listener on port `4599`.
3. JARVIS maps each event to files in the graph (what lights up) and to a status (what the session is doing).

The graph comes from the files on disk, never from search results.

## MCP tools

The main agent has 10 tools. Project sessions never get them.

| Tool                  | What it does                                                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `jarvis_list`         | Lists every live session, and every workspace with none, with agent, status, current tool call, last message, label and worktree.           |
| `jarvis_send`         | Sends a prompt into a session of another workspace. With `fresh`, it opens a new session, also a Codex or Antigravity one, and sends there. |
| `jarvis_launch`       | Opens a new session for a workspace, or resumes a closed one, with an optional label and prompt.                                            |
| `jarvis_trust`        | Passes on your answer when an agent asks whether you trust a folder.                                                                        |
| `jarvis_close`        | Closes a session. Refused while it is working, asking or blocked.                                                                           |
| `jarvis_watch`        | Waits until another workspace finishes a turn, then returns its last message.                                                               |
| `jarvis_say`          | **From source only.** Speaks a short summary aloud, up to 500 characters. In the installed app it answers that the voice is off.            |
| `jarvis_preview`      | Shows a text file in the preview panel.                                                                                                     |
| `jarvis_todos`        | Opens your to-do list on screen and returns the file path to edit.                                                                          |
| `jarvis_todo_details` | Writes the details of a new project task: a read-only tab reads the code, then the app fills in the task and its place in the chart.        |

The main agent does not need to poll. When a session finishes, JARVIS types a short line into the main agent's terminal so it can read the result.

Claude Code sessions in a project get 6 tools from a second server, `peer`. Peers do not get them.

| Tool                | What it does                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------- |
| `peer_open`         | Opens a Claude, Codex or Antigravity peer, to review (read-only) or to build on its own branch.           |
| `peer_wait`         | Waits for the peer to finish and returns its last message. Up to 10 minutes for a review, 30 for a build. |
| `peer_close`        | Closes the peer. A build branch that is not merged is kept.                                               |
| `peer_trust`        | Trusts the repo for Antigravity, only after you answered "Trust".                                         |
| `jarvis_todo_add`   | Proposes a follow-up task. You approve or reject it in the to-do panel.                                   |
| `jarvis_todo_chart` | Saves the start order of the project's open tasks.                                                        |

## Sessions

A workspace holds any number of live sessions, shown as tabs in its terminal panel. The `+` tab opens another Claude Code session. To open Codex or Antigravity, ask the main agent.

- **Worktrees.** In a git repo, the `main` session runs in your folder. Every other session runs in its own git worktree at `<repo>/.worktrees/<label>`, cut from `develop` (or `HEAD` without it). A peer starts from the commit of the session that opened it. Closing a tab removes its worktree only when nothing in it would be lost. Your notes and folders that are not git repos share the folder.
- **Coming back.** If you reopen JARVIS within an hour, the project sessions that were open continue. Review peers do not.
- **Tabs close by themselves.** A project tab with no work and no typing for 60 minutes closes, also one you opened. A tab with its own worktree closes once its branch is merged. A tab stays open while it works, waits for your answer, waits on background work, holds unsent text, has a helper tab in use, or has a worktree with work that would be lost. Ask the main agent to resume a closed Claude tab. A closed Codex or Antigravity tab cannot be resumed.
- **Max tabs.** A setting limits how many tabs the main agent runs at once in one project.
- **Scratch.** A `Scratch` workspace takes the main agent's jobs that belong to no project: anything that needs files, the web, code, or more than a short answer. It shows as a `SCRATCH` tab beside `MAIN AGENT`.
- **Notes lookup.** Before a project task, the main agent asks the session in your notes folder for related notes, then passes the answer on.
- **Trust.** If a session that the main agent opened asks whether you trust its folder, the main agent asks you.

## Graph sources

Each workspace uses the first source that matches:

| Source   | Detected by                                                            | Graph                                          |
| -------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Notes    | the folder of Markdown notes you picked                                | notes, links and tags                          |
| GitNexus | a [GitNexus](https://www.npmjs.com/package/gitnexus) index in the repo | files and `IMPORTS` edges, plus a symbol level |
| Graphify | `graphify-out/graph.json`                                              | files and symbols by community                 |

A repo with no index shows an **Index with GitNexus** button. Install GitNexus first; see step 7 of the [Windows install](#windows).

In a repo with a GitNexus index, JARVIS refuses a Claude session's first edit of an existing code file if the session has not asked GitNexus what the change affects. The second try goes through. Tests and docs are not checked.

## Daily briefing

To turn it on, open settings and click **Choose** under **Daily notes**. Pick the folder where you keep your daily notes. **Clear** turns the briefing off.

On the first start of a day after 7:00, JARVIS asks the main agent for a briefing. The main agent does not read the note itself. It passes the newest daily note to the session in your notes folder, and opens that session if there is none. That session writes one summary: what was finished, what is already in hand, what to watch out for, and which threads are still open. You read it in that session's terminal or in the inbox.

Some details:

- The newest note is the `.md` file with the latest `YYYY-MM-DD` date in its name. If several files have that date, such as `2026-10-12.md` and `2026-10-12-Mac.md`, all of them are used. Files with no date in the name are not used.
- The briefing runs at most once a day. A start before 7:00 skips it, and the next start after 7:00 gives it.
- It needs an earlier conversation with the main agent, so the very first start has no briefing.
- Before it picks the note, JARVIS runs `git pull --ff-only` in the daily notes folder. If the pull fails or takes more than 15 seconds, it uses the local copy.
- JARVIS waits for the main agent's terminal to go quiet before it asks. If the terminal stays busy for 60 seconds, the briefing waits for the next start.
- The first time, Claude Code may ask your permission to read the daily notes folder.

## Gestures

Turn on the webcam with the ✋ button at the top right, or in settings. Gestures act on the view under the hand cursor. The Cards view takes no gestures.

| Gesture                                   | Action                                              |
| ----------------------------------------- | --------------------------------------------------- |
| Pinch and move                            | Pans the graph, or drags the panel you grab         |
| Two fingers up, flick left or right       | Steps to the previous or next item                  |
| Two fingers up, bend and straighten twice | Opens the item, like a double click                 |
| Open palm, roll the hand                  | Orbits the camera. It keeps spinning and slows down |
| Two open palms, move apart or together    | Zooms in or out                                     |
| Fist, hold 1 second                       | Pauses hand control. The camera stays on            |
| Open palm, hold 1 second                  | Turns hand control back on                          |

A click on the dashed ✋ button also turns hand control back on.

## Configuration

Every value is optional. From source, copy `.env.example` to `.env`. The installed app does not read a `.env` file; set `VAULT_PATH` or `JARVIS_PORT` as an environment variable instead.

| Variable             | Purpose                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `ELEVENLABS_API_KEY` | **From source only.** Uses ElevenLabs for the spoken voice. Without it, speech falls back.    |
| `VAULT_PATH`         | The notes folder. Skips the folder picker.                                                    |
| `JARVIS_PORT`        | Hook listener port (default `4599`). The hook scripts read it from their own environment too. |

Settings, panel layout, colours and the inbox are saved as JSON files in the [app data folder](#in-your-home-folder). There is no database, and the event log is not saved.

If your Claude Code status line command uses [`jq`](https://jqlang.org), install it yourself. On Windows, sessions find it through the stored Machine and User `PATH` or the WinGet Links folder, not through a `PATH` that only a shell profile sets.

## Scripts

| Command                | What it does                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `npm start`            | Runs the app in development mode                                                         |
| `npm run make`         | Builds installers into `out/make/`. The Linux `.deb` and `.rpm` packages are not tested. |
| `npm test`             | Runs the Vitest suite                                                                    |
| `npm run typecheck`    | Runs `tsc --noEmit`                                                                      |
| `npm run lint`         | Runs ESLint                                                                              |
| `npm run voice:assets` | **From source only.** Downloads the voice model and runtime. A package leaves them out.  |

The Windows installer is about 172 MB.

## Project layout

```
src/
  main/      Electron main: hook listener, event and status mappers, graph sources,
             PTY manager, orchestrator, settings, text-to-speech
  renderer/  React UI: graph, home, terminal, preview, session replay, voice,
             hands, to-dos, and the panel shell
  shared/    Types shared by both processes
  hook/      Plain Node scripts that the agents run: hook forwarder, installer,
             status line, MCP servers
tests/       Vitest suite, mirrors src/
```

## License

[MIT](LICENSE)
