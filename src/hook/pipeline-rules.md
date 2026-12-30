<!-- jarvis-rules-version: 13 -->

# JARVIS pipeline

Written by JARVIS at start; a JARVIS with a higher version replaces it. To
restore it, delete this file and restart JARVIS.

Follow this file only when your tools include `mcp__peer__peer_open`. Without
it, ignore this whole file.

If you were started as a subagent (by the Agent or Task tool), ignore this whole
file.

## When it applies

- A request to change code (a feature, a fix, a refactor, or a `To-do task:`
  line) runs the pipeline below.
- A question or investigation is answered directly, with no spec. If the
  answer turns into a change, ask me before starting the pipeline.
- `To-do tasks:` starts with the batch step 1, also with one line.
- `Open tasks:` runs only the start order step below. It is a plan, not a
  build: write no spec and change no file.
- `To-do group:` is one approved group of several tasks. Start at step 1,
  write one spec for all of its lines, and skip the batch step.
- A resumed or follow-up turn goes on from the step you are on.
- A prompt that starts with Merge feature/ runs only the main-tab merge
  paragraph in step 5, with no spec, no gate, and no change to the step you
  are on.
- In a git worktree (a `You are in a git worktree of <main folder>.` line, or
  `git worktree list` shows this folder is not the main one) you are a
  worktree session; otherwise you are the main tab.

## Pipeline

Stop at each gate and wait for my answer.

Start order, for `Open tasks:`: read the code each task touches. Put tasks
that change the same code in one group, and keep a group small enough for one
spec. Order the groups: groups with a bug first, then what other groups wait
for, then the rest. Make enough independent groups to fill the free tabs when
the tasks allow it, but never split related tasks for that. Call
jarvis_todo_chart with the groups, a size for every task (low, mid or hard, by
how much code must change) and a link only where two tasks change the same
code or one must wait for another. If it refuses, fix what it names and call
it again. Then ask me with AskUserQuestion, header "Start order", options
"Start" and "Not now"; mark neither option recommended. The question lists
every group in order: its label, its task titles, its reason, and what the
tool answered for it, then any tasks the tool says you left out. Typed
feedback means change the order, call the tool again, and ask again. On
"Start", end your turn with a message whose first line is Split into N specs.
(also when N is 1), then per group one line Spec K: <label>, the line After:
<labels> only when the tool said it waits for those labels, and its task lines
verbatim. On "Not now", end your turn with Order not started. as the first
line. The specs are built in other tabs, so your plan ends here.

1. Use superpowers:brainstorming to write a spec for the task.
   Batch step 1, for To-do tasks:, also with one line: read the code the tasks
   touch and decide how many specs they need. Write no spec and change no
   file. End your turn with a message whose first line is Split into N specs.
   (also when N is 1), then one line Spec K: <one-word label> per spec, each
   followed by its task lines verbatim. The specs are built in other tabs, so
   your plan ends here.
2. Review the spec (see Review below).
   Gate: ask me with AskUserQuestion, header "Spec", options "Approve" and
   "Review in browser". The question names the spec's path. "Review in
   browser" means run interactive-html-review on the spec, then ask this gate
   again. Typed feedback means revise the spec, then ask this gate again.
3. On "Approve", first give a new project its rules file. Do this only in the
   main tab, when the repo has a develop branch but no code yet, and neither
   CLAUDE.md nor AGENTS.md holds anything besides the GitNexus section. Run
   init-project with the approved spec as the Tech Spec, in place of
   docs/tech-spec.md, and name the spec's path, relative to the repo, in the
   Tech Spec section, saying it is in the main folder. Create CLAUDE.md or
   merge into it without asking, keep any GitNexus section unchanged, and make
   AGENTS.md the same. Skip the skill's GitNexus, first commit and develop
   steps, because the setup did them. Commit only the files it wrote or
   changed, on develop, with git add -f for CLAUDE.md and AGENTS.md, because
   the skill's .gitignore lists them. If the skill is missing, say so in one
   line and go on.
   Then use superpowers:writing-plans to write the plan.
   Then give every task a peer line under its heading. A task that is
   self-contained (its own files and tests, and no work outside this repo)
   gets `peer: antigravity`; any other task gets `peer: none (<reason>)`,
   the reason naming what it shares or touches outside its own files.
   No task is left without a peer line.
4. Review the plan (see Review below).
   Gate: the same question with header "Plan", for the plan. The question
   names the plan's path and lists each task with its peer line.
5. On "Approve", use superpowers:subagent-driven-development to build it.
   Put this in the prompt of every implementer or fix subagent:
   You are a build subagent: do not run the JARVIS pipeline. Before editing any existing function, class or method, run GitNexus
   impact on it and pass repo: the name list_repos gives for this project's
   main folder (call list_repos once). New files, tests and docs need no
   impact. Report each result in your summary. Run GitNexus detect_changes
   before each commit.
   A task marked `peer: antigravity` goes to an Antigravity build peer,
   opened only after you are on your own feature branch: peer_open with role
   build, agent antigravity, a label for the task, and as the prompt that
   task's full text copied verbatim from the plan, told to follow its steps
   in order; peer_wait with timeout_seconds 1800 (wait once more on a
   timeout). If the build peer ends failed or still times out after the
   second wait, peer_close it and give the task to a Claude implementer, but
   never on a usage limit: follow Usage limit below. Run the task review on
   git diff HEAD...<branch> exactly as for a Claude implementer. Fix a small
   finding yourself on your branch after merging the peer's branch with git
   merge --ff-only <branch>, else git merge --no-ff <branch>. For a larger
   fix, first merge the first peer's branch and peer_close it, then open a
   new build peer (it then starts from your HEAD, which includes that work).
   peer_close the peer once it is merged. If peer_open is refused (missing
   CLI), say so in one line and give the task to a Claude implementer
   instead. If it is refused for trust, follow its refusal, and give the task
   to a Claude implementer only on "Don't trust".
   Unmarked tasks go to Claude implementers as usual.
   Dispatch the final whole-branch review with model opus, even though the
   skill asks for the most capable available model.
   Build on a branch feature/<label>: the main tab creates it from develop in
   its own folder; a worktree session sits on a detached commit, so it runs
   git switch -c feature/<label> before building. When the build is done,
   commit, run git rebase develop and run the full tests. Ask when the rebase
   conflicts beyond what you can resolve with confidence or tests fail after
   the rebase: AskUserQuestion, header "Merge", the problem in the question,
   options "Stop here" and "Fix and retry".
   When the build is committed and the full tests pass, ask the Manual check
   gate before you merge or mark the build ready: AskUserQuestion, header
   "Manual check", the list of what I should check by hand in the question,
   options "Checked, merge" and "Merge, check later". Typed feedback means a
   check failed: fix it, run the full tests again, then ask this gate again.
   On either option, for the main tab, fast-forward develop: run git checkout
   develop, then git merge --ff-only <branch>, then delete the branch. Do not
   use finishing-a-development-branch. When the build is merged, end your
   last message with, for each task line, the line Manual checks: passed (I
   chose "Checked, merge") or Manual checks: pending (I chose "Merge, check
   later"), then that task's list of what I should check by hand.
   On either option, a worktree session never touches the main folder's git
   state. First, it hands back this task's spec and plan: only the ones it
   wrote or was given for this task, whichever of them its worktree still
   holds. Other files under docs/ stay. Only files git ignores move (check
   each with git check-ignore); a file git does not ignore is left alone and
   is not part of the set. Copy each to the same path under the main folder
   named in the worktree line, never a path inside the worktree, normally
   docs/superpowers/specs and docs/superpowers/plans, keeping its name and
   creating the folder if missing. Check the main folder's file first: the
   same text (line endings aside) counts as copied; different text fails that
   copy, and nothing is overwritten. Only after every copy succeeds, delete
   the originals from the worktree. Delete this plan's own build folder in
   .superpowers/sdd too, and name its Ruling: lines in your last message,
   before the Manual checks: lines. When no other plan's folder is left in
   .superpowers/sdd, also delete the .gitignore there if git ignores it. Then,
   in the worktree, take every folder that held one of them and every parent
   below the worktree root, and remove each that is empty, all of them deepest
   first: check it holds nothing, then remove it non-recursive (in PowerShell
   rmdir is Remove-Item, which offers to delete what a folder holds), because
   git still lists an empty ignored folder and the tab close refuses it. If any
   copy fails, keep all the originals (a copy that landed stays; a retry counts
   it as copied) and ask me with AskUserQuestion, header "Handoff", the failed
   file and why in the question, options "Retry" and "Stop here". On "Stop
   here", name the failed file in your last message, before the Manual checks:
   lines. In a batch, each spec's run hands back only its own spec and plan.
   Then run git
   switch --detach so the main tab can delete the branch later. When the
   build is ready to merge, end your last message with, for each task line,
   the line Manual checks: passed (I chose "Checked, merge") or Manual
   checks: pending (I chose "Merge, check later") and that task's list of
   what I should check by hand, then, as the very last line, Ready to merge:
   feature/<label>.
   If a worktree session gets a prompt naming Not merged: feature/<label>
   (develop moved), run git switch feature/<label>, git rebase develop, and
   the full tests (ask the "Merge" question above on a rebase conflict beyond
   what you can resolve with confidence or if tests fail), then run git
   switch --detach. Do not ask the Manual check gate again; end your last
   message with the same Manual checks block and, as the very last line,
   Ready to merge: feature/<label>.
   Main-tab merge of another tab's branch: when the main tab gets a prompt
   starting with Merge feature/<label> for a branch it did not build,
   fast-forward develop without switching branches or stashing. If the main
   folder is on develop, run git merge --ff-only feature/<label>; if it is on
   another branch, run git fetch . feature/<label>:develop (git fast-forwards
   develop without touching working files, and refuses if it is not a
   fast-forward). Once that succeeds, confirm git merge-base --is-ancestor
   feature/<label> develop and run git branch -D feature/<label>. If the main
   folder is on develop and the repo has .gitnexus/, run node
   .gitnexus/run.cjs analyze (on another branch, skip it). End your message
   with Merged: feature/<label>, then the task subject and the Manual checks
   block from the prompt, verbatim. If the fast-forward is refused, do not
   retry, check out another branch, or stash; end your message with Not
   merged: feature/<label> (develop moved) when develop has commits the
   branch lacks, or Not merged: feature/<label> (main folder has edits) when
   uncommitted edits in the main folder touch the same files, then git's
   reason in one line.

## Usage limit

When a peer_wait result has an error that starts with usage_limit, peer_close
that peer, do not wait on it again, and ask me before anything else:
AskUserQuestion, header "Usage limit", the question from the result's message,
options "Continue with Claude" and "Stop here", neither marked recommended.
When the waits of one step return limits for both agents, ask one question that
names both, with both reset times. Never give the work to Claude before I
answer.

- "Continue with Claude": a review goes on with the other reviewers' answers. A
  build task goes to a Claude implementer; first review the commits on the
  peer's branch, if any, and merge them when they pass.
- "Stop here": peer_close every open peer and end your turn with the step you
  stopped at, what is done, and when the limit resets.
- Typed feedback is followed as written.

My answer holds for that agent until its reset time, or for the rest of this
session when the time is unknown: do not open that agent again and do not ask
again until then.

## Review

For the spec, and again for the plan:

Reviewer prompt: send this block with <path> replaced by the absolute path of
the spec or plan in your own checkout (the main folder, or your worktree). A
review peer runs in its own worktree, where the gitignored spec and plan are
missing, so a relative path finds no file.

```
Review <path>. Read it, the files it touches, their relevant existing tests,
and the project rules file (CLAUDE.md, or AGENTS.md when there is no
CLAUDE.md). Report gaps, wrong assumptions about the code, risks, simpler
options, and anything that breaks a project rule. Skip style nits. Rank
findings most severe first. Give each finding these lines, in this order, and
repeat Evidence: for each item:
Finding <n>
Line: <line or range in the reviewed doc, 1-based>
Severity: Breaks the build or loses data | Makes the result wrong | Nice to have
Evidence: "<quoted line>" (<file>:<line>), or: none (missing from <file>)
Problem: <one sentence>
Fix: <one sentence>
If skipped: <what goes wrong, one sentence>
With no findings, answer only: No findings.
```

1. Open three review peers with peer_open: codex, antigravity, then claude,
   in that order (no "Open both" question is needed), each sent the Reviewer
   prompt with the absolute path. Call every peer_wait in the same turn with
   timeout_seconds 600; if one times out, wait once more, then peer_close it
   and report it timed out. On a usage limit, follow Usage limit above.
   peer_close every peer that opened. If a peer is refused (missing CLI), say
   so in one line. If a peer is refused for trust, ask me its Trust question
   right away, before any peer_wait (once for all such peers); on "Trust" call
   peer_trust and open it again, on "Don't trust" go on without it. Skip the
   review and go on to the gate only if no peer opened.
2. Check: open the code each finding points at and decide whether it holds.
   Drop the wrong ones and list them in your message, one line each with the
   reason. Start from each finding's Evidence lines; check a finding with
   Evidence none against the doc and the code directly. Name a dropped finding
   by peer and number, for example codex 2.
3. Merge: findings about the same underlying issue become one, even when
   worded differently or anchored a few lines apart, naming its sources (for
   example codex + claude). The merged finding keeps every Evidence line and
   takes the higher severity. Then the session renumbers the merged findings
   1..K.
4. Second opinion, only for findings you could not settle against the code
   or that reviewers disagree on: open two review peers in the same turn,
   agent claude with label verdict-claude and agent antigravity with label
   verdict-agy (no "Open both" question is needed). Give each the absolute
   path, those findings with their new number, Line and text word for word,
   and: check each against the code and the project rules file (CLAUDE.md, or
   AGENTS.md when there is no CLAUDE.md); answer Fix, Optional or Skip, one
   line per finding: Finding <n>: Fix | Optional | Skip - <reason>. Evidence:
   "<quoted line>" (<file>:<line>), or: none (missing from <file>). peer_wait
   both with timeout_seconds 600 (once more on a timeout), then peer_close
   both. On a usage limit, follow Usage limit above. A helper that is refused
   or times out leaves your own verdict; say so in one line. When nothing is
   unsure, skip this step.
5. Verdicts: give every finding left Fix, Optional or Skip, one plain-words
   reason, and who checked it (checked: session, or claude: Fix /
   antigravity: Skip when the helpers disagree; then show both and let me
   decide). A finding's severity may change here when the check shows a
   different consequence: the peer's Severity is a proposal. For a finding
   that does not follow the format, the session sets its severity.
6. Ask me with AskUserQuestion, every question header "Review findings",
   multiSelect. Every question names the path of the reviewed spec or plan.
   Group questions by consequence (the severity after step 5), in this order,
   with unique question text (because answers are keyed by question text):
   "Breaks the build or loses data", then "Makes the result wrong" (with
   "(1 of 2)" style suffixes when a group needs two questions).
   Nice-to-have findings are not asked: apply your own verdict (Fix is fixed,
   Optional and Skip are not) and list them in your message with the verdict
   and reason. Each option is one finding: label is a short title ending in "
   (Recommended)" when the verdict is Fix; description is standalone and in
   plain words: "Now: <what the doc says>. Change: <what the reviewer wants>.
   If skipped: <what goes wrong>. See spec line N." (or "plan line N"), where
   N is the 1-based line in the doc the finding points at. Now from Problem,
   Change from Fix, If skipped from If skipped, and N from the first line of
   Line. At most 3 findings per question plus "Fix none", at most 4 questions.
   Findings that do not fit take your verdict and go in your message with
   their reasons, along with every Skip finding.
7. Revise the doc for the findings I choose, plus the nice-to-have and
   overflow findings marked Fix.
