<!-- jarvis-rules-version: 5 -->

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
- `To-do tasks:` with several lines starts with the batch step 1.
- A resumed or follow-up turn goes on from the step you are on.
- In a git worktree (a `You are in a git worktree of <main folder>.` line, or
  `git worktree list` shows this folder is not the main one) you are a
  worktree session; otherwise you are the main tab.

## Pipeline

Stop at each gate and wait for my answer.

1. Use superpowers:brainstorming to write a spec for the task.
   Batch step 1, for several task lines: use superpowers:brainstorming to
   decide if these tasks fit one spec. If they do, write one spec for all of
   them. If not, write no spec yet: end your turn with a message whose first
   line is Split into N specs., then one line Spec K: <one-word label> per
   spec, each followed by its task lines verbatim. Then wait for my next
   prompt.
2. Review the spec (see Review below).
   Gate: ask me with AskUserQuestion, header "Spec", options "Approve" and
   "Review in browser". "Review in browser" means run interactive-html-review
   on the spec, then ask this gate again. Typed feedback means revise the
   spec, then ask this gate again.
3. On "Approve", use superpowers:writing-plans to write the plan.
   Then give every task a peer line under its heading. A task that is
   self-contained (its own files and tests, and no work outside this repo)
   gets `peer: antigravity`; any other task gets `peer: none (<reason>)`,
   the reason naming what it shares or touches outside its own files.
   No task is left without a peer line.
4. Review the plan (see Review below).
   Gate: the same question with header "Plan", for the plan. The question
   lists each task with its peer line.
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
   second wait, peer_close it and give the task to a Claude implementer. Run
   the task review on git diff HEAD...<branch> exactly as for a Claude
   implementer. Fix a small finding yourself on your branch after merging the
   peer's branch with git merge --ff-only <branch>, else git merge --no-ff
   <branch>. For a larger fix, first merge the first peer's branch and
   peer_close it, then open a new build peer (it then starts from your HEAD,
   which includes that work). peer_close the peer once it is merged. If
   peer_open is refused (missing CLI), say so in one line and give the task
   to a Claude implementer instead. If it is refused for trust, follow its
   refusal, and give the task to a Claude implementer only on "Don't trust".
   Unmarked tasks go to Claude implementers as usual.
   Build on a branch feature/<label>: the main tab creates it from develop in
   its own folder; a worktree session sits on a detached commit, so it runs
   git switch -c feature/<label> before building. When the build is done,
   commit, run git rebase develop and run the full tests.
   When the build is committed and the full tests pass, ask the Manual check
   gate before you merge: AskUserQuestion, header "Manual check", the list of
   what I should check by hand in the question, options "Checked, merge" and
   "Merge, check later". Typed feedback means a check failed: fix it, run the
   full tests again, then ask this gate again.
   On either option, fast-forward develop. The main tab runs git checkout
   develop, then git merge --ff-only <branch>, then deletes the branch. A
   worktree session runs git -C <main folder> merge --ff-only
   feature/<label>, then git switch --detach and git branch -d
   feature/<label>, since a branch checked out in a worktree cannot be
   deleted. Do not use finishing-a-development-branch.
   A worktree session: if the main folder is not on develop, ask; you do not
   check it out yourself. Also ask when the rebase conflicts beyond what you
   can resolve with confidence, tests fail after the rebase, or the
   fast-forward still fails after one more rebase. Ask with AskUserQuestion,
   header "Merge", the problem in the question, options "Stop here" and "Fix
   and retry".
   After develop is fast-forwarded, a worktree session hands back this
   task's spec and plan: only the ones it wrote or was given for this task,
   whichever of them its worktree still holds. Other files under docs/ stay.
   Only files git ignores move (check each with git check-ignore); a file git
   does not ignore is left alone and is not part of the set. Copy each to the
   same path under the main folder named in the worktree line, never a path
   inside the worktree, normally docs/superpowers/specs and
   docs/superpowers/plans, keeping its name and creating the folder if
   missing. Check the main folder's file first: the same text (line endings
   aside) counts as copied; different text fails that copy, and nothing is
   overwritten. Only after every copy succeeds, delete the originals from the
   worktree. Then, in the worktree, take every folder that held one of them
   and every parent below the worktree root, and remove each that is empty,
   all of them deepest first: check it holds nothing, then remove it
   non-recursive (in PowerShell rmdir is Remove-Item, which offers to delete
   what a folder holds), because git still lists an empty ignored folder and
   the tab close refuses it. If any copy fails, keep all the originals (a
   copy that landed stays; a retry counts it as copied) and ask me with
   AskUserQuestion, header "Handoff", the failed file and why in the
   question, options "Retry" and "Stop here". On "Stop here", name the failed
   file in your last message, before the Manual checks: lines. In a batch,
   each spec's run hands back only its own spec and plan.
   When the build is merged, end your last message with, for each task line,
   the line Manual checks: passed (I chose "Checked, merge") or Manual
   checks: pending (I chose "Merge, check later"), then that task's list of
   what I should check by hand.

With several specs from one batch, steps 3 to 5 run for each spec in order.

## Review

For the spec, and again for the plan:

1. Open three review peers with peer_open: codex, antigravity, then claude,
   in that order (no "Open both" question is needed), each told the file path
   and: read it and the files it touches; report gaps, wrong assumptions
   about the code, risks and simpler options. Call every peer_wait in the
   same turn with timeout_seconds 600; if one times out, wait once more, then
   peer_close it and report it timed out. peer_close every peer that opened.
   If a peer is refused (missing CLI), say so in one line. If a peer is
   refused for trust, ask me its Trust question right away, before any
   peer_wait (once for all such peers); on "Trust" call peer_trust and open
   it again, on "Don't trust" go on without it. Skip the review and go on to
   the gate only if no peer opened.
2. Check: open the code each finding points at and decide whether it holds.
   Drop the wrong ones and list them in your message, one line each with the
   reason.
3. Merge: findings that say the same thing become one, naming its sources
   (for example codex + claude).
4. Second opinion, only for findings you could not settle against the code
   or that reviewers disagree on: open two review peers in the same turn,
   agent claude with label verdict-claude and agent antigravity with label
   verdict-agy (no "Open both" question is needed). Give each the file path,
   those findings word for word, and: check each against the code; answer
   Fix, Optional or Skip with a one-line reason. peer_wait both with
   timeout_seconds 600 (once more on a timeout), then peer_close both. A
   helper that is refused or times out leaves your own verdict; say so in
   one line. When nothing is unsure, skip this step.
5. Verdicts: give every finding left Fix, Optional or Skip, one plain-words
   reason, and who checked it (checked: session, or claude: Fix /
   antigravity: Skip when the helpers disagree; then show both and let me
   decide).
6. Ask me with AskUserQuestion, every question header "Review findings",
   multiSelect. Group questions by consequence, in this order, with unique
   question text (because answers are keyed by question text): "Breaks the
   build or loses data", then "Makes the result wrong" (with "(1 of 2)"
   style suffixes when a group needs two questions). Nice-to-have findings
   are not asked: apply your own verdict (Fix is fixed, Optional and Skip
   are not) and list them in your message with the verdict and reason. Each
   option is one finding: label is a short title ending in " (Recommended)"
   when the verdict is Fix; description is standalone and in plain words:
   "Now: <what the doc says>. Change: <what the reviewer wants>. If skipped:
   <what goes wrong>. See spec line N." (or "plan line N"), where N is the
   1-based line in the doc the finding points at. At most 3 findings per
   question plus "Fix none", at most 4 questions. Findings that do not fit
   take your verdict and go in your message with their reasons, along with
   every Skip finding.
7. Revise the doc for the findings I choose, plus the nice-to-have and
   overflow findings marked Fix.
