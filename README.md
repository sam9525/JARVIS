<p align="center">
  <img src="assets/icon.png" alt="JARVIS arc reactor icon" width="128" />
</p>

<h1 align="center">JARVIS</h1>

A desktop cockpit for [Claude Code](https://claude.com/claude-code). Each workspace — an Obsidian vault or a code repo — gets its own force-graph and its own embedded Claude Code terminal. As Claude reads, searches and edits files, the matching nodes light up live: a real-time X-ray of what the AI is doing.

One extra session, the **main agent**, sits above the fleet. It can list every workspace, send work into their terminals, hear when they finish, keep your to-do list, and talk back to you.

## Features

- **Live highlight layer.** Reads leave a persistent ring and a trail of arrows in read order. Searches pulse, and the files a search matched glow for a few seconds. Edited files stay marked for the whole session.
- **Many workspaces.** A rail on the left switches between vaults and repos. Each has its own graph, terminal and status.
- **Several sessions per workspace.** A workspace runs any number of Claude Code sessions, one tab each. See [Sessions](#sessions).
- **Mission control.** The home screen shows every workspace as a card with its status: running, waiting on you, or idle. `Ring` and `Fleet` give two other views of the same fleet.
- **2D and 3D graphs.** Vaults graph their `[[wikilinks]]`, Markdown links and tags. Code repos graph files and imports.
- **Session replay.** A scrubber rebuilds the highlight state at any earlier point of the current session.
- **Orchestrator.** The main agent drives the fleet through seven MCP tools. See [MCP tools](#mcp-tools).
- **Voice (optional).** Say "Jarvis …" and the command is typed into the main agent's terminal. You still press Enter. Replies are read aloud, with a wireframe head and waveform.
- **Hand control (optional).** Webcam gestures pan, orbit, zoom and open panels. See [Gestures](#gestures).
- **Inbox.** A list at the top of the terminal panel with one row per workspace. Each row shows the status and the last message from Claude, or its current tool call while it runs. It is read-only: you reply in the terminal.
- **Desktop alerts.** When a tab finishes, asks a question or needs a permission while JARVIS is not in focus, a system notification says so. Click it to open that tab. On macOS this needs a code-signed build.
- **To-do list.** The main agent keeps your tasks in `TODO.md`, grouped by project. Double-click a task to read it in full, then edit or delete it. A task a workspace is working on is marked `- [/]` and shows in its own WORKING section. Before a merge, the workspace asks you to check its work by hand. If you checked it, the merge closes the task. Checks you leave for later are listed under the task, and the task closes when its manual checks are ticked. The main agent also checks a task off when you say it is done.
- **Review panel.** At the manual check, press Review on a tab's Progress row to see the files its build changed, the files that import them and no agent read, and the checks to do by hand. It needs a GitNexus index for the affected files.
- **Daily briefing (optional).** On the first launch of the day, the main agent asks your vault workspace to summarise your newest daily note, project by project. See [Daily briefing](#daily-briefing).
- **Auto-answer (optional).** The `A` button beside the settings button makes JARVIS answer a session's question for you: `Approve` on a Spec or Plan gate, or the one option marked `(Recommended)`. It also merges a finished build into `develop` and lists its manual checks under the matching to-do for later. A failed test or a merge conflict still waits for you. Any other question waits for you.
- **Floating panels.** The terminal, preview, settings and to-do list are panels that you can drag, resize and collapse.

## How it works

JARVIS writes no AI logic of its own. It is a passive observer:

1. Before a terminal starts, JARVIS installs Claude Code hooks into that workspace's `.claude/settings.local.json`.
2. Each hook runs `src/hook/forward.mjs`, which POSTs the event JSON to a local listener on port `4599`.
3. The app maps each event to graph nodes (what lights up) and to a workspace status (what the session is doing).

The graph itself is static. It comes from the files on disk, never from search results.

## MCP tools

Only the main agent gets these tools. Delegate sessions never do, so a delegate cannot send work back up the chain.

| Tool                  | What it does                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `jarvis_list`         | Lists every live session, and every workspace with none, with status, current tool call, last message, session label and worktree.   |
| `jarvis_send`         | Types a prompt into a session of another workspace and returns at once. With `fresh`, it opens a new session and sends there.        |
| `jarvis_launch`       | Opens a new Claude Code session for a workspace, with an optional label.                                                             |
| `jarvis_close`        | Closes a session you named. Refused while it is working, asking or blocked.                                                          |
| `jarvis_todo_details` | Writes the details of a new project task: a read-only tab reads the code, then the app fills in the task and its place in the chart. |
| `jarvis_watch`        | Waits until another workspace finishes a turn, then returns its last message.                                                        |
| `jarvis_say`          | Speaks a short summary aloud, up to 500 characters.                                                                                  |
| `jarvis_todos`        | Opens your to-do list on screen and returns the file path to edit.                                                                   |

The main agent does not need to poll. When a delegate finishes, JARVIS types a short nudge into the main agent's terminal so it can read the result.

## Sessions

A workspace holds any number of live Claude Code sessions, shown as tabs in its terminal panel. The `+` tab opens another.

- **Worktrees.** In a code repo, the `main` session runs in your folder and is yours. Every other session runs in its own git worktree at `<repo>/.worktrees/<label>`, cut from `develop` (or `HEAD` without it). JARVIS adds `.worktrees/` to the repo's `.git/info/exclude`. Closing a tab removes its worktree only when it is clean and merged into `develop`; otherwise the folder stays and the close message names it. Vaults and folders that are not git repos share the folder.
- **Fresh task, fresh session.** `jarvis_send` with `fresh` opens a new session for a new spec or task. A follow-up goes to the session that did the work.
- **Scratch.** A `Scratch` workspace (hidden from the rail) takes the jobs the main agent should not do itself: anything that needs files, the web, code, or more than a short spoken answer. It shows as a `SCRATCH` tab beside `MAIN AGENT`.
- **Vault lookup.** Before a project task, the main agent asks your vault workspace (found by its kind, not its name) for related notes, then passes the answer to the new session as `Notes context:`.
- **Trust.** If a new session asks Claude Code to trust its folder, the main agent asks you. JARVIS never writes `~/.claude.json`.

## Graph sources

Each workspace uses the first source that matches:

| Source   | Detected by                                                            | Graph                                          |
| -------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Vault    | a folder of Markdown notes                                             | notes, links and tags                          |
| GitNexus | a [GitNexus](https://www.npmjs.com/package/gitnexus) index in the repo | files and `IMPORTS` edges, plus a symbol level |
| Graphify | `graphify-out/graph.json`                                              | files and symbols by community                 |

A repo with no index shows a button that runs `npx gitnexus analyze` for you.

## Requirements

- Node.js 22 or newer
- [Claude Code](https://docs.claude.com/en/docs/claude-code) on your `PATH` as `claude`
- Windows 10/11 (primary target) or macOS
- Linux: `npm run make` builds `.deb` and `.rpm` packages, but nobody has tested them.
- Optional: `gitnexus` for code-repo graphs
- Optional: [`jq`](https://jqlang.org), if your Claude Code status line command uses it. JARVIS does not install it. On Windows, sessions find it through the stored Machine and User `PATH` or the WinGet Links folder, not through a `PATH` that only a shell profile sets.

## Getting started

```bash
git clone <this repo>
cd jarvis
npm install
npm run voice:assets   # only if you want voice
npm start
```

On first launch, JARVIS asks for your vault folder. Add code repos from the rail.

`npm run voice:assets` downloads the Whisper speech model (about 760 MB) and the ONNX runtime into `public/voice/`. The app's content security policy blocks fetching them at runtime, so they must be on disk first. Voice does not start without them.

## A first run

You run `npm start`. JARVIS asks for your Obsidian vault, and you pick it. The cockpit animates in: the workspace rail, then the mission-control cards, then a terminal. That terminal is the main agent, a Claude Code session that JARVIS starts for you.

You click **+** on the rail and add the repo you work on. JARVIS installs its hooks there and draws the repo's files as a graph. You open the repo and start its terminal.

Back on the home screen, you type to the main agent: _"Ask my-app to find why the login test fails."_ The main agent calls `jarvis_send`. The my-app card turns to **running**. You open my-app and watch Claude work: a search pulses across the graph, the matched files glow, and each file it reads gets a ring and an arrow from the one before.

When my-app goes idle, JARVIS nudges the main agent. The main agent reads that one result with `jarvis_watch` and sums it up in a sentence or two. JARVIS reads the first sentence of each paragraph aloud.

## Daily briefing

To turn it on, open settings and click **Choose** under **Daily notes**. Pick the folder where you keep your daily notes. **Clear** turns the briefing off.

The main agent resumes its last conversation each time JARVIS starts, except a start that rewrites its guide, which begins a new conversation; a guide change overwrites any hand edits to the guide. On the first launch of a day, after 7:00, JARVIS also asks it for a briefing. The main agent does not read the note itself. It sends every `.md` file in that folder with the latest `YYYY-MM-DD` date in its name to your vault workspace with `jarvis_send`, and calls `jarvis_launch` first if that workspace has no session. When each machine writes its own note for a day, such as `2026-10-12.md` and `2026-10-12-Mac.md`, all of them go. The vault workspace writes one summary with one paragraph for each project the notes mention: what moved and what is still open. If the notes are not from yesterday, it says which day it is from. You read that summary in the vault workspace's terminal or the inbox. When the vault workspace finishes, JARVIS wakes the main agent the normal way, and the main agent says its usual one or two sentences about it.

Some details:

- The briefing runs at most once a day. A launch before 7:00 skips it, and the next launch after 7:00 gives it.
- It needs an earlier main-agent conversation, so the very first launch has no briefing. A start that rewrites the guide begins a new conversation but still briefs.
- Before it picks the note, JARVIS runs `git pull --ff-only` in the notes folder, so a vault behind its remote still gets the latest note. If the pull fails or takes more than 15 seconds, it briefs from the local copy. Notes with no date in the file name are not picked.
- JARVIS waits for the main agent's terminal to go quiet before it asks. If the terminal stays busy for 60 seconds, that day is skipped.
- The first time, Claude Code in the vault workspace may ask your permission to read the notes folder.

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

Copy `.env.example` to `.env`. Every value is optional.

| Variable             | Purpose                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `ELEVENLABS_API_KEY` | Uses ElevenLabs for the spoken voice. Without it, speech falls back.                          |
| `VAULT_PATH`         | Skips the vault folder picker on first launch.                                                |
| `JARVIS_PORT`        | Hook listener port (default `4599`). The hook scripts read it from their own environment too. |

Settings, panel layout, workspace colours and the inbox are saved as JSON in Electron's `userData` folder. There is no database, and the event log is not saved.

## Scripts

| Command                | What it does                          |
| ---------------------- | ------------------------------------- |
| `npm start`            | Runs the app in development mode      |
| `npm run make`         | Builds installers into `out/make/`    |
| `npm test`             | Runs the Vitest suite                 |
| `npm run typecheck`    | Runs `tsc --noEmit`                   |
| `npm run lint`         | Runs ESLint                           |
| `npm run voice:assets` | Downloads the voice model and runtime |

A packaged build is about 680 MB. Almost all of it is the Whisper model.

## Project layout

```
src/
  main/      Electron main: hook listener, event and status mappers, graph sources,
             PTY manager, orchestrator, settings, text-to-speech
  renderer/  React UI: graph, home, terminal, preview, session replay, voice,
             hands, to-dos, and the panel shell
  shared/    Types shared by both processes
  hook/      Plain Node scripts that Claude Code runs: hook forwarder, installer,
             MCP server
tests/       Vitest suite, mirrors src/
```

## Privacy and caveats

- JARVIS writes its hooks into each workspace's `.claude/settings.local.json`, which Claude Code keeps out of git. To revert, delete the hook entries whose command runs `forward.mjs`, or delete the file if JARVIS created it.
- The hook listener binds to localhost only. Orchestrator routes require a custom header, so a web page cannot call them.
- Voice recognition runs locally. Nothing you say leaves the machine.
- Spoken replies try ElevenLabs first (if a key is set), then Microsoft Edge's read-aloud service, then the system voice. The Edge service is undocumented and not meant for third-party apps, so it can stop working at any time.

## License

[MIT](LICENSE)
