# Inventory: `src/run/flows/task-cycle/` and `src/run/flows/runner/`

Date: 2026-12-15. Branch `release/0.6.15`, HEAD `1ded9975`. Read-only inventory against the design in
`.claude/tmp/line-settings-draft.md` (step, stop, cycle). 23 files, 2,271 lines (`wc -l`). Every file was read in full.

How to read the targets:

- `STEP` — a step of the line; the module is in brackets (`role`, `check`, `gate`, `git-commit`).
- `STOP` — a rule that stops the line and asks the human. "program" = a program finds it. "role" = the role reports it.
- `RUNNER` — a duty of the generic engine (order, retry, resume, state, card, lock).
- `BRICK` — a reusable module, usable as it is.
- `DATA` — becomes settings in the line file.
- `DROP` — not needed in the new design.
- `OTHER` — not part of the line.

Line counts per target are estimates from line ranges, about ±10 lines for a file. In the columns, a bare `:N` means a
line of the file of that row.

## 1. Table

### `src/run/flows/task-cycle/`

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `accept-card.ts` | 67 | Pure functions: the lines gate:accept shows about deferred tasks, fix tasks, test changes. | STEP `gate:accept` (gate), card text: 67 | A fix task is not a plan sub-task `:9`.<br>The final check runs only the plan tasks that are not deferred `:15`.<br>Every plan task deferred: no final check `:18-21`, `:38-39`.<br>After a fix task the final check is skipped; the card names the fix task's own checks instead `:46-51`.<br>Three kinds of test change go on the card: allowed by the human, listed by the role, passed config changes `:57-61`.<br>The scope text names the deferred ids left out `:64-67`. | The card reads the records of all tasks of the run (§3 case 10, case 14). The skip rule at `:46-51` depends on which task ran last. |
| `checks.ts` | 226 | The checks step: runs test files, verify or test, lint; decides the next step. | STEP `checks` (check): 150<br>STOP `tests-changed` (program) and `test-conflict` by a pinned test (program): 30<br>RUNNER (fail an attempt, pick the next step): 46 | A red check runs once more; the last run decides `:40`, `:85-94`.<br>A skipped, timed-out or aborted check never runs again `:43-45`.<br>Only `commands.test` is narrowed to the failing files on the rerun; a verify reruns whole `:67-71`.<br>A split file command runs part after part; a rerun runs all parts `:80-89`.<br>A check green only on its rerun keeps its first exit for gate:accept `:94`, `:136`.<br>The first red check ends the checks; the rest are printed as "not run" `:98-106`, `:127-130`.<br>A timed-out check is red; its verify lock is dropped `:125`; the feedback says "Fix what makes it hang" `:146`.<br>A command green on its first run is marked green for the tree, only if the checks changed no file `:140-142`.<br>The feedback of a red verify comes from `verify.log`, not the command tail `:25-33`.<br>Before any check: a changed frozen test or check config stops at `tests-changed`, and the answer returns to checks `:174`, `:186-189`.<br>A change the role listed with a reason does not stop `:173-176`.<br>A listed test that names an acceptance criterion stops as `test-conflict`, back to implement `:178-185`.<br>A test runner config that only lists new test files passes `:191-193`.<br>A half-written verify replacement is finished before the checks `:194`.<br>Order: build, changed test files, the task's check command, lint `:198-204`.<br>The check command is called "verify" when it starts with `.claude/bin/verify`, or is empty in story mode `:202`.<br>After the human's hand fix a red check goes back to gate:limit and counts no attempt `:157-161`, `:219`.<br>After a hand fix a HEAD the run did not leave is recorded as the human's commit `:210-215`.<br>The hand-fix mark stays until the related step, when that step has files to run `:216-218`.<br>A listed test change always gets a review `:221`.<br>The review rule decides from the diff; with no review the next step is related or commit `:223-225`. | The hand-fix mark `:157-161`, `:207-219` (§3 case 1).<br>No attempt counted after a hand fix `:157-161` (case 6).<br>The stop at `:173-174` reads the role's output (case 14). |
| `commit.ts` | 54 | The commit step: commits the task diff with a normalised header. | STEP `commit` (git-commit): 54 | The header comes from the implement output; the scope is the stage in story mode, else "task" `:26-27`.<br>A HEAD that already has this header is recorded, no second commit `:29-32`.<br>The spec file is never in a task commit `:33-35`.<br>The human's hand commit is the task's commit when nothing is left to commit and it lies between base and HEAD `:38-43`.<br>The diff is taken against HEAD, not the base `:44-45`.<br>An empty diff is recorded as `"empty"` `:46-49`.<br>A commit git refuses is a failed attempt `:51`.<br>After the commit: the next task, or "last" `:22-25`. | — (reads the implement output, §4) |
| `defer.ts` | 170 | gate:limit answer `d`: record the deferral, save a patch, reset the tree, go on. | STOP answer handling (`attempts`, `blocked`, `review-loop`): 105<br>BRICK (git helpers: tree index, patch, reset; also used by `replan.ts` per `:82`, `:92`, `:105`): 65 | `d` is allowed only at the reasons attempts, blocked, review-loop `:21`, `:151-152` (`core/config/lists.ts:4`).<br>The reason is one line, at most 200 characters, no control characters `:22-24`, `:43-48`.<br>The patch path is `.claude/tmp/runs/<id>/deferred-<task>.patch` `:51`.<br>The task diff leaves out `.claude/tmp/` and the stage's spec file `:54-57`.<br>Order: record first, then patch, then reset, so a resume can finish `:3-4`, `:164-169`.<br>The patch is written once `:125`.<br>HEAD must be above the task base `:122`, `:159-161`.<br>An empty diff makes no patch `:163`, `:166`.<br>A resume at gate:limit with the task already deferred finishes without asking `:140-144`.<br>After a defer: the next task, or "deferred-last" `:135-136`. | The answer `d` is not continue, redo-step or end (§3 case 1).<br>The answer is a three-phase action a resume must finish `:28-37`, `:119-137` (case 2). |
| `generate.ts` | 22 | Runs `commands.generate` after each implement call; red is a failed attempt. | STEP `generate` (check): 22. Today it is called inside implement (`implement.ts:211`), not a step of its own. | It runs after implement, before the checks `:1`.<br>The first non-zero exit is a failed attempt, with its output as feedback `:18-19`.<br>A timeout throws; it is not a failed attempt `:17`. | — |
| `implement.ts` | 247 | The implement step: guards, the role call, undo of role commits, status handling. | STEP `implement` (role): 97<br>STEP `start-check` (check), before the first attempt only: 16<br>STOP: 100 — branch moved outside the run (program; today exit 1, no card) `:40-65`; role committed or switched branch (program; today auto-undo, no question) `:72-108`; spec changed (program) `:129`; network (program) `:174-179`; fuse (program) `:183-189`; BLOCKED (role) `:200-203`; TEST_CONFLICT (role) `:204-209`<br>RUNNER (read a stored step output): 34 `:214-247` | Every attempt starts from the approved spec; a changed spec goes to gate:spec-approve `:129`.<br>The hand-fix mark is removed at implement `:132`.<br>The call starts only on the run's branch `:134`.<br>The task's verify must be on the allow list before every call `:137`.<br>The task base is HEAD at the first attempt `:138-143`.<br>Start check: `verify --dry` once before the first attempt; green adds a note, not a stop `:119-125`; none in task mode or with an empty verify `:121`.<br>Attempts start at 1 `:144`.<br>The prompt gets the feedback, the human's answers, the commands, the brief `:145-146`.<br>A HEAD the driver did not leave stops the run; the next resume accepts that HEAD; if it no longer holds the base, it becomes the base `:40-65`.<br>The model and effort come from the routing table `:149`.<br>A commit by the role is soft-reset, a branch switch is undone, and the attempt fails `:72-108`, `:199`.<br>The undo runs also when the call threw `:162-172`.<br>A network failure counts no attempt and stops at gate:limit `:174-179`; its feedback line is added once `:176-177`.<br>A budget stop in the middle of a call keeps the edits `:183-189`.<br>An early end is a failed attempt; an execution error with no stray commit keeps the model route `:190-197`.<br>Items the role wants a human to decide are added to the run `:198`.<br>BLOCKED stops at gate:limit, back to implement `:200-203`.<br>TEST_CONFLICT stops, counts no attempt, keeps the edits `:204-209`.<br>The generate commands run after DONE `:210-211`.<br>The newest `calls/<n>-<role>.json` is "the output" of a role `:218-237`. | Guards before the step `:129`, `:134`, `:137`, `:148` (§3 case 3).<br>Jump to gate:spec-approve and back `:129` (case 5).<br>No attempt for network and test conflict `:174-179`, `:204-208`; route kept `:196` (case 6).<br>Model by task and attempt `:149` (case 7).<br>Undo that runs when the call threw `:155-172` (case 8).<br>Once-only start check inside a retried cycle `:138-143` (case 9). |
| `related.ts` | 55 | The related step: runs `commands.related` on tests that import changed files. | STEP `related` (check): 55 | It runs after the review, right before the commit `:1-5`.<br>The command runs on test files that import a changed source file directly `:37`.<br>If the imports cannot be analysed, it runs on the changed source files `:32-36`.<br>No such test file: the check is skipped with a log line `:39`.<br>The build runs first again `:47-48`.<br>Its records join those of the checks step `:51`.<br>The hand-fix mark is used and removed here `:52-54`.<br>Red is a failed attempt; every step runs again `:43`, `:54`. | The hand-fix mark `:52-54` (§3 case 1). |
| `replace-verify.ts` | 93 | gate:limit answer `e`: write a new verify into the plan file, then run checks. | STOP answer handling: 93 | `e` is allowed only at attempts, blocked, review-loop, and only with a stage `:75-76`.<br>The command is one line, at most 500 characters `:20`, `:31`.<br>The same command as now is refused `:32`.<br>A verify that cannot fail is refused `:33-34`.<br>The command must pass the allow list `:35-37`.<br>Order: run file first, then the plan file `:84-90`.<br>The task's `passes` is set to false `:48`.<br>The checks run next with no implement call and no attempt `:87-88`, `:91`.<br>A kill between the two writes is repaired before the next checks `:60-67`. | The answer `e` edits the task's input and goes to checks (§3 case 1).<br>Two-phase write a resume must finish `:60-67` (case 2). |
| `retry.ts` | 23 | A failed attempt: store feedback, then a new attempt or gate:limit. | RUNNER (retry count): 23. The limit `run.attempts` is DATA (`retry: 2` in the draft). | One limit, `run.attempts`, in both modes `:16`.<br>Attempts used: gate:limit "attempts", back to implement `:22`.<br>A failure that is not the model's weakness is counted apart, so the retry keeps the model `:19`. | The count by cause `:19` (§3 case 6). |
| `review-rule.ts` | 126 | Decides from the task diff: skip the review or not, and its depth. | BRICK (a condition module for `skip-when`): 91<br>DATA (the never-skip list `:16-50`; `reviewSkip`, `smallReviewLines`): 35 | Never skip: CI files, dependency manifests, tsconfig, `.claude/gates.json`, `.claude/settings*.json`, `.claude/agents/*` `:16-50`.<br>Never skip: check configs `:102`.<br>Never skip: executable files (git mode 100755, `.sh`, execute bit, `#!`) `:100-105`.<br>Skip only when `reviewSkip` is set, a file changed, no never-skip file, no listed change, lines at most `maxLines`, every file matches a glob `:118-124`.<br>An empty diff is reviewed `:120`.<br>Depth "small" only with no never-skip file and lines at most `smallReviewLines` `:125`.<br>The stage's spec file is not a changed file `:113`. | — (needs the count of listed changes from implement, `:112`, `:122`; §4). It gives two answers (skip, depth); a module with an exit code gives one. |
| `review.ts` | 116 | The review step: builds the diff text, calls the reviewer, judges blocking. | STEP `review` (role): 100<br>STOP `review-loop` (program) `:107-114` and fuse (program) `:100`: 16 | The stage's spec file is never task work: out of the review diff `:29-31`, `:35`.<br>Untracked files go in full, cut at 20,000 characters `:23`, `:36-46`.<br>Unplanned files are listed only for task-1 with a brief, never for a fix task `:53-59`.<br>The review always runs on opus, at both depths `:84-86`, `:99`.<br>The depth is decided again at every review `:98`.<br>The start-check note outlives the review's notes `:102`.<br>Warnings, suggestions and "unclear" become notes for the gate `:67-71`.<br>"Verify does not prove the criteria" blocks, except for a story plan task with no criteria `:77`, `:104`.<br>A pass goes to related when it has files, else to commit `:106`.<br>A blocking count that did not fall stops at gate:limit "review-loop" `:108-114`.<br>Any other blocking review is a failed attempt `:115`. | The `review-loop` stop compares with the attempt before `:108-111` (§3 case 14). |
| `steps-common.ts` | 85 | The base-check step, and the map of task step names to handlers. | STEP `base-check` (check): 75<br>RUNNER (name → module lookup `:78-85`): 10 | The tree must be clean before base-check `:38`.<br>A green run of the same command on the same tree, from an earlier run, is reused `:42-53`.<br>It is reused also when only generated metrics tables differ `:46-47`.<br>A red with only test time limits runs once more, after the load settles; no attempt `:55-64`.<br>A red base ends with exit 1; the step stays `next` `:65-71`. There is no card.<br>A green base is noted for the tree `:74`.<br>After green: a task run goes to the brief step, a story run to its first task `:31`. | Reuse of a green from another run `:42-53` (§3 case 14).<br>The load pause may return a stop in the middle of the step `:61-62` (case 3). |
| `steps-task.ts` | 48 | Task mode: start values, branch name, what task-1 and a fix task are. | DATA (the `task` cycle: starts at base-check, one task, no next; check = `commands.test`): 15<br>OTHER (the task's input and the branch name): 33 | In spec flow `branch` a task run makes no branch `:19`.<br>Else the branch is `task/<slug>`; an existing one is refused `:20-26`.<br>The run starts at base-check with one task `:19`, `:27`.<br>A fix task's description is built from the human's reject comment `:32-34`.<br>The brief is read from its commit `:36`.<br>The size cell: the run file's, else the brief's, else M·medium `:39`.<br>The check is `commands.test`; the verify is the brief's `:41-42`.<br>Never risky, no criteria `:42`.<br>No next task `:47`. | The model comes from the task's size cell `:39` (§3 case 7).<br>Fix tasks join the list during the run `:31-34` (case 10).<br>Branch creation at start has no module `:17-28` (case 13). |

### `src/run/flows/runner/`

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `cancel.ts` | 47 | `run --cancel`: marks the run cancelled, frees the lock. | RUNNER (state, lock): 47 | A lock with no run folder is removed `:23-27`.<br>A live run is not cancelled `:35-37`.<br>A cancel removes the refused command `:40`.<br>Leftover keep-awake processes are stopped `:18`, `:42`. | — (`:40` knows one stop's own field) |
| `drive.ts` | 244 | Shared by start, resume, cancel: context, prompter, keep-awake, cleanup check, lock texts. | RUNNER: 185<br>STOP `cleanup-off` (program) `:80-129`, `:185-188`: 52<br>DATA (mode → steps map `:28-29`, `:74-78`): 7 | A plan run uses the story mode's steps `:28-29`.<br>`--answer` wins over the environment and the terminal `:145-146`.<br>Who answered: terminal is human/human; `--answer` takes only its flags `:147-148`.<br>The cleanup check runs at every start and resume, before the first step `:81-87`, `:179`.<br>A stale cleanup-off card: `c` still cancels; `g` is dropped; any other answer is refused `:89-119`.<br>Keep-awake: on during a step, time-limited at a gate, off at the end `:166-168`, `:195-200`.<br>Leftover keep-awake holds stop after an overlap `:170-175`.<br>The dirty-tree refusal ignores the approved spec file `:224-228`. | A stop that fires at start or resume, not after a step `:86-129`, `:185-188` (§3 case 4).<br>Keep-awake around every step and gate `:166-200` (case 11). |
| `end-run.ts` | 24 | One end of a run: close step, save, free lock, end step, end text. | RUNNER (state, lock, end): 24 | The end step (metrics) runs on finished and on cancelled `:12`, `:18`.<br>Its failure never changes how the run ends `:19-22`. | A step that runs also on cancel and may fail without effect `:17-22` (§3 case 8). |
| `end-texts.ts` | 34 | The texts printed when a run is cancelled or finished. | RUNNER (end message): 22<br>DATA (the end text of a plan run `:27-29`): 12 | A cancelled run keeps branches and commits; the text lists them `:12-23`.<br>A plan run with a stage says "the spec and the plan are committed" `:27-29`.<br>A finished run counts commits and names deferred tasks `:30-33`.<br>"Nothing was pushed" in every finished text `:28`, `:33`. | — |
| `index.ts` | 135 | `startRun`: start refusals, the new run file, the lock, the branch. | RUNNER (run file, run folder, lock): 95<br>OTHER (start refusals, owner-only warning, from-plan wiring): 40 | An empty description is refused, unless `--from-plan` `:37`.<br>The allow list is checked before the run folder exists `:40`.<br>An old harness is refused `:42`. A missing portability skill is refused `:44`.<br>A custom stage pattern is refused in plan and story mode `:45-47`.<br>A detached HEAD is refused `:50`.<br>Spec flow `branch` never runs on the base branch `:52-54`.<br>A dirty tree is refused `:55`.<br>A committed plan takes the place of the planner steps `:59-60`.<br>`baseCommit` is set for a new branch, a task run, or from-plan `:78`.<br>The estimate is set at start for a task run or from-plan `:98`.<br>The size cell is kept only for a task run `:93`.<br>Order: folder and run file, then the lock; a lost lock removes the folder `:102-107`.<br>The branch is created after the lock `:109-114`.<br>The working plan copy is written after the lock `:116`.<br>A warning names `.claude/` paths in the description `:123-129`. | Refusals and set-up before any step `:37-55`, `:109-116` (§3 case 13). |
| `loop.ts` | 159 | The engine loop: run the handler of `next`, apply the transition, save. | RUNNER: 132<br>STOP `refused-command` (program) `:74-96`; spec flow changed (program, exit 1, no card) `:59-60`; load (program) `:72-73`: 20<br>DATA (step name → handler map `:48-54`): 7 | An edit of the spec flow in gates.json stops the run before the next step `:59-60`.<br>The load guard runs before every step that is not a gate `:72-73`.<br>A refused check command stops at gate:limit, back to this step `:75`, `:94-95`.<br>Under `--answer` a gate applies all answers or nothing `:41-45`, `:68-69`, `:99-106`.<br>A gate whose card changed keeps the new card, measures and steps `:80-88`.<br>A failed deferral is not rolled back `:79`.<br>Answers reach only one gate `:112-119`; an `unseen` event keeps them `:112`.<br>A gate that found a changed spec reads no answer `:113-115`.<br>After gate:limit, or a re-approved or replanned spec, `returnTo` and the reason are cleared `:125-128`.<br>After gate:limit the refused command and the load stop are removed `:130-133`.<br>The waiting line lists the answer keys; a gate with several prompts does not, except minor prompts `:31-39`. | Guards before a step `:59-60`, `:72-73` (§3 case 3).<br>Event names of single gates inside the engine `:79-88`, `:112-133` (case 5, case 12).<br>Step timing around each step `:63-64`, `:121` (case 11). |
| `owner-only.ts` | 23 | Finds `.claude/` paths in a task description; builds a warning line. | OTHER (a check of the input text; a warning, no stop): 23 | Roles cannot edit files under `.claude/` `:1-3`, `:22`.<br>`.claude/tmp/` paths are not reported `:14`. | — |
| `resume.ts` | 95 | `run --resume`: checks lock, branch, tree, then continues at `next`. | RUNNER (resume, lock): 80<br>DATA (per-step resume rules `:35`, `:37`): 15 | A missing work branch the driver made is created again from `baseCommit` `:26-32`.<br>In spec flow `branch` the driver never creates the branch `:28`.<br>A clean tree is needed to resume at gate:spec-merge, gate:spec-approve, gate:plan-approve, base-check `:35`, `:78`.<br>`--answer` needs a run waiting at a gate that takes an answer; gate:spec-merge takes none `:53-56`.<br>At gate:spec-merge the branch is not checked `:64`.<br>The plan file is checked on resume `:71`.<br>After an approval in spec flow `branch` the spec file may be dirty `:72-78`.<br>An unfinished replan decides which step's clean rule holds `:76-77`.<br>An interrupted implement runs again with no new attempt and a feedback line `:37`, `:84-90`.<br>Processes of a dead driver are cleaned before the first step `:93`. | Resume rules by step name `:35`, `:54`, `:64`, `:84-90` (§3 case 12).<br>Interrupted step counts no attempt `:84` (case 6). |
| `status.ts` | 71 | `run --status`: prints the run as text or JSON, changes nothing. | RUNNER (state report): 71 | The card is shown only while the run waits `:28`.<br>gate:cleanup-off is not a step, so `next` does not name it; the card does `:61-64`.<br>Attempts per task are reported `:24`, `:68`.<br>The limit reason and the return step are printed `:67`. | — (shows case 4 at `:61-64`) |
| `watch.ts` | 107 | `run --watch`: a live read-only view of the run folder. | OTHER (a viewer): 107 | A gate's time is the human's, not work time `:39-40`.<br>Five lines of the progress log under the step in progress `:14`. | — |

## 2. Totals

| Target | Lines | Share |
| --- | --- | --- |
| RUNNER | 769 | 34 % |
| STEP | 636 | 28 % |
| STOP | 416 | 18 % |
| OTHER | 203 | 9 % |
| BRICK | 156 | 7 % |
| DATA | 91 | 4 % |
| DROP | 0 | 0 % |
| **Sum** | **2,271** | |

STEP by step: `checks` 150, `review` 100, `implement` 97, `base-check` 75, `gate:accept` card text 67, `related` 55,
`commit` 54, `generate` 22, `start-check` 16.

STOP by place: `implement.ts` 100, `defer.ts` 105, `replace-verify.ts` 93, `drive.ts` 52, `checks.ts` 30, `loop.ts` 20,
`review.ts` 16. Of the 416 lines, 198 (defer, replace verify) are the handling of two answers, not the finding of a stop.

DROP is 0: no whole file and no clear block is unneeded. The three hard-coded name maps (`steps-common.ts:78-85`,
`loop.ts:48-54`, `drive.ts:28-29`) are counted as RUNNER or DATA. `legacyAwake` (`drive.ts:208-221`) is a shim for
tests; it is counted in RUNNER.

## 3. All "does not fit" cases

The draft gives a stop three answers: `continue`, `redo-step`, `end`. It runs stops after a step. It gives a cycle one
`retry` number and a step one `model`.

1. **Stop answers that are not continue, redo-step or end.**
   - `d` defer: `defer.ts:119-137`, `:150-170`. It ends the work on one task without a commit, saves a patch, resets the
     tree, and the list of tasks goes on.
   - `e` new verify: `replace-verify.ts:73-93`. It edits the task's verify in the plan file, then goes to checks without
     implement.
   - `v` hand fix: `checks.ts:157-161`, `:207-219`; `related.ts:52-54`; `implement.ts:132`. It goes to checks without
     implement, and a red check returns to the same stop with no attempt counted. The mark `run.handFix` lives across
     two steps. (The answer itself is read in `gates/limit.ts:175-181`, outside this part.)
2. **An answer that is an action in several phases, finished by a resume.** `defer.ts:3-4`, `:28-37`, `:140-144`;
   `loop.ts:79` (the engine names `DeferFailed`); `replace-verify.ts:60-67` with `checks.ts:194`. The draft's resume
   knows only continue, redo-step, end.
3. **Checks that run before a step, not after one.** `implement.ts:129` (spec changed), `:134` (run's branch), `:137`
   (verify on the allow list), `:148` (branch moved); `loop.ts:59-60` (spec flow changed), `:72-73` (load guard before
   every step); `steps-common.ts:38` (clean tree), `:61-62` (load pause inside the step). On a resume no step has just
   ended, so a stop "after a step" has no place to run.
4. **A stop outside any step.** gate:cleanup-off: `drive.ts:86-129`, `:185-188`; `status.ts:61-64`; `resume.ts:53`. It
   fires at start and at resume. It is not a value of `next`. When its cause is gone, the old card has its own answer
   rules.
5. **A stop that sends the run to another gate and back, or to another part of the line.** `implement.ts:129` goes to
   gate:spec-approve; `loop.ts:113-115`, `:125-128` handle `spec-changed`, `reapproved`, `replan`, `replanned`;
   `resume.ts:72-77`. A replan jumps from the task cycle to the plan step. (The logic is in
   `planner/spec-change.ts`, outside this part.)
6. **Retries counted by cause.** `retry.ts:14-19` (a failure that keeps the model route); `implement.ts:174-179`
   (network: no attempt), `:196` (execution error keeps the route), `:204-208` (test conflict: no attempt);
   `checks.ts:157-161` (after a hand fix: no attempt); `steps-common.ts:55-64` (time-limit red: one free rerun);
   `resume.ts:84` (interrupted: no attempt). One `retry: 2` does not hold these rules.
7. **Step settings that depend on the task and on the attempt.** `implement.ts:149`; `steps-task.ts:39`. The model and
   effort come from the task's size cell, the risk flag and the attempt number (`planner/plan-helpers.ts:38-41`,
   outside this part). The draft has one fixed `model` for a step.
8. **Work that must run when a step failed or the run was cancelled.** `implement.ts:155-172`: the undo of the role's
   commit runs also when the call threw. `end-run.ts:17-22`: the end step runs on finished and cancelled, and its
   failure is ignored. `implement.ts:72-108`: the undo is an automatic repair with no question, so it is not a stop.
9. **A step that runs once inside a cycle that retries.** `implement.ts:138-143`: the start check and the task base
   are set only at the first attempt. It fits only if a cycle can wrap the retried cycle (the draft allows a cycle in
   a cycle); as a step of the retried cycle it does not fit.
10. **The list of tasks changes during the run.** A reject at gate:accept adds a fix task (`steps-task.ts:31-34`;
    `accept-card.ts:9`; created in `gates/final-check.ts:36-42`, outside this part). A deferred task leaves the final
    check (`accept-card.ts:15`, `:38-39`). After a fix task the final check is skipped (`accept-card.ts:46-51`).
    `each-task` over a fixed list does not hold this.
11. **Services around every step.** Keep-awake `drive.ts:166-200`; load guard `loop.ts:72-73`; step timing and
    progress `loop.ts:63-64`, `:121`; process cleanup `drive.ts:179`, `resume.ts:93`; abort on a signal `loop.ts:58`.
    They are not a step, a stop or a cycle, and the draft's list of runner duties does not name them.
12. **Rules by step name or gate name inside the engine.** `resume.ts:35` (clean tree at four named steps), `:54`,
    `:64` (gate:spec-merge), `:84-90` (implement); `loop.ts:79-88` (`GateChanged` keeps the new card, measures and
    steps), `:112` (`unseen`), `:125-133` (gate:limit clean-up of `refused`, `loadStop`); `cancel.ts:40`.
13. **Set-up and refusals before a run exists.** `index.ts:37-55` (eight refusals, no card, no run file);
    `index.ts:109-116` and `steps-task.ts:17-28` (branch creation, working plan copy). The draft's modules (`role`,
    `check`, `gate`, `git-commit`) have none for creating a branch.
14. **Stops and skip rules that need data from another step, another attempt or another run.** The draft says data
    between steps is not designed (its open decision 5). Cases here: `checks.ts:173-174` (the `tests-changed` stop
    reads the role's output); `review-rule.ts:112`, `:122` (the skip rule needs the count of listed changes);
    `review.ts:108-111` (the `review-loop` stop compares with the attempt before); `checks.ts:140-142` and
    `steps-common.ts:42-53` (a green is reused by a later step and by a later run); `accept-card.ts:9-67` (the gate
    card reads every task's record). Full list in §4.

## 4. Data between steps

"Outside" = the line is outside the two folders; found by search, the file was not read in full.

### Written by a role call, read by later steps

| Name | Writer | Reader | Where |
| --- | --- | --- | --- |
| implement output, `calls/<n>-implement.json` | the implement role call | checks: `testChanges` | call `implement.ts:161`; read `checks.ts:173`; helper `implement.ts:218-247` |
| | | review: `report` | `review.ts:91` |
| | | commit: `commit.type`, `commit.subject` | `commit.ts:26-27` |
| `run.humanDecisions` | implement | gate cards (outside: `blocks/gate/card.ts:108`, `gates/limit.ts:114-115`) | write `implement.ts:198` |

### Fields of one task's record (`CycleRecord`, `core/types/types.ts:65-101`)

| Name | Writer | Reader | Where |
| --- | --- | --- | --- |
| `taskBase` | implement, first attempt | checks, review, related, commit (through `baseOf`), defer | write `implement.ts:142`, `:49`; read `checks.ts:199`, `:223`; `review.ts:90`, `:92`, `:98`; `commit.ts:21`; `defer.ts:120`, `:158` |
| `lastFeedback` | failed attempt, checks, review, implement, resume; gate:accept reject (outside) | the next implement prompt; the gate:limit card (outside `gates/limit.ts:44`) | write `retry.ts:15`; `checks.ts:159`, `:183`, `:187`; `review.ts:112`; `implement.ts:172`, `:177`, `:187`, `:201`, `:207`; `resume.ts:88`; read `implement.ts:146` |
| `humanAnswers` | gate:limit (outside `gates/limit.ts:86`) | implement prompt, review prompt | `implement.ts:146`; `review.ts:94` |
| `attempts` | implement, failed attempt | failed attempt, the model route (outside `planner/plan-helpers.ts:39`), accept card, status | write `implement.ts:144`, `retry.ts:17`; read `retry.ts:16`, `accept-card.ts:34`, `status.ts:24`, `:68` |
| `keptRoute` | failed attempt; gate:limit (outside `gates/limit.ts:217`) | the model route (outside `planner/plan-helpers.ts:39`) | write `retry.ts:19` |
| `leftHead` | implement; checks after a hand fix | the next implement; checks | write `implement.ts:153`, `:157`, `checks.ts:214`; read `implement.ts:41`, `checks.ts:213` |
| `movedHead` | implement (the stop for a moved branch) | the next implement, after a resume | write `implement.ts:52`; read `:48`; removed `:154` |
| `handCommit` | checks | commit | write `checks.ts:213`; read `commit.ts:38` |
| `listedChanges` | checks (from the implement output) | checks, review, accept card | write `checks.ts:175-176`; read `checks.ts:221`, `review.ts:94`, `:98`, `accept-card.ts:59` |
| `pendingChanges` | checks | checks; gate:limit (outside `gates/limit.ts:208-209`) | write `checks.ts:174`, `:182`; read `checks.ts:186-187` |
| `conflictChanges` | checks | gate:limit (outside `gates/limit.ts:121-138`) | write `checks.ts:181`; removed `implement.ts:206` |
| `allowedChanges` | gate:limit (outside `gates/limit.ts:208`) | the next checks (outside `blocks/check/task-changes.ts:15`, `:32`); accept card | read `accept-card.ts:58` |
| `passedChanges` | checks | accept card | write `checks.ts:192`; read `accept-card.ts:60` |
| `checks` (results) | checks, related | accept card; gate:accept (outside `gates/accept.ts:58`) | write `checks.ts:206`, `related.ts:51`; read `accept-card.ts:49` |
| `notes` | start check, review | gate:accept (outside `gates/accept.ts:59`) | write `implement.ts:124`, `review.ts:102` |
| `blockingCount` | review | the next review of the same task | write `review.ts:109`; read `review.ts:108` |
| `reviewDepth` | review | no reader found in `src/run` (only the run file parser, `core/run-file/run-file.ts:58`) | write `review.ts:98` |
| `verifyChanges` | answer `e` | review prompt; the repair before checks; gate:limit (outside `gates/limit.ts:50`) | write `replace-verify.ts:86`; read `review.ts:94`, `replace-verify.ts:64` |
| `deferred` | answer `d` | resume of the defer, accept card, end text | write `defer.ts:167`; read `defer.ts:143`, `accept-card.ts:12-34`, `end-texts.ts:31` |
| `commit` | commit | end texts, status | write `commit.ts:30`, `:41`, `:47`, `:52`; read `end-texts.ts:14-16`, `:30`, `status.ts:68` |

### Fields of the run

| Name | Writer | Reader | Where |
| --- | --- | --- | --- |
| `limitReason`, `returnTo` | every step that stops (through `toLimit`, `core/rules/to-limit.ts:8-12`); answer `e` | the loop's transition, answers `d` and `e`, status | write e.g. `checks.ts:160`, `:184`, `:188`, `implement.ts:178`, `:188`, `:202`, `:208`, `review.ts:100`, `:113`, `retry.ts:22`, `loop.ts:95`, `replace-verify.ts:88`; read `loop.ts:122`, `defer.ts:141`, `:151`, `replace-verify.ts:75`, `status.ts:67`; cleared `loop.ts:126-127` |
| `handFix` | answer `v` (outside `gates/limit.ts:178`); answer `e` | checks, related | write `replace-verify.ts:87`; read `checks.ts:208`, `related.ts:52`; removed `implement.ts:132`, `checks.ts:218`, `related.ts:53` |
| `refused` | the loop, on a refused check command | gate:limit card (outside `gates/limit.ts:30-34`) | write `loop.ts:94`; removed `loop.ts:131`, `cancel.ts:40` |
| `loadStop` | the load guard (outside `adapters/load/load-guard.ts`) | gate:limit (outside) | removed `loop.ts:132` |
| `greenRuns` (through `noteGreen`) | checks, base-check | base-check of this run and of later runs (`earlierGreenRun`); gate:measure (outside, not read) | write `checks.ts:141`, `steps-common.ts:51`, `:74`; read `steps-common.ts:44` |
| `gates` (gate records) | answers `d`, `e`; stale cleanup-off cancel | the repair before checks; a fix task's description | write `defer.ts:165`, `replace-verify.ts:85`, `drive.ts:100`; read `replace-verify.ts:62-63`, `steps-task.ts:33` |
| `card` | the gates (outside) | loop, drive, resume, status, watch | read `loop.ts:32`, `:81`, `:120`; `drive.ts:90`, `:102`, `:120`; `resume.ts:53`; `status.ts:28`, `:62`; `watch.ts:42` |
| `cleanupOff` | the cleanup check at start | status; gate:cleanup-off (outside) | write `drive.ts:125`; removed `drive.ts:122`; read `status.ts:64` |
| `cell` | start | task mode's task info, then the model route | write `index.ts:93`; read `steps-task.ts:39` |
| `steps` (step times) | the loop | watch | write `loop.ts:64`, `:121`; read `watch.ts:35-46` |
| `next`, `status` | the loop, start, resume, cancel, end | everything | `loop.ts:134`, `:139`; `index.ts:68-69`; `resume.ts:91`; `cancel.ts:38`; `end-run.ts:13` |

### Files

| Name | Writer | Reader | Where |
| --- | --- | --- | --- |
| plan file `subtasks.json`: `verify`, `passes` | answer `e`; `.claude/bin/verify` (per `docs/architecture.md:97`, not read) | task info of each step (`ctx.mode.taskInfo`) | write `replace-verify.ts:45-52`, `:66`, `:90` |
| task brief (a commit) | the brief step (outside `planner/steps-brief.ts`) | implement prompt, review prompt, task info | read `steps-task.ts:36`, `implement.ts:146`, `review.ts:92-94` |
| deferral patch `deferred-<task>.patch` | answer `d` | the human (the accept card names the path) | write `defer.ts:93-103`, `:125`; named `accept-card.ts:33` |
| `progress.log` | every step (`ctx.progress.line`) | watch | read `watch.ts:17-26` |
| the git tree and HEAD | implement (edits), generate, commit, answer `d` (reset) | checks, review (diff), related, commit | e.g. `review.ts:34-47`, `commit.ts:45`, `defer.ts:106-112` |

## 5. Not read, not decided

Not read in full (only the lines named, to understand a file of this part):

- `core/rules/transitions.ts` (lines 1-40 only; the table itself was not read).
- `adapters/run/context.ts` (the `ModeSteps`, `TaskInfo`, `CheckItem` types only).
- `core/types/types.ts` (the `CycleRecord` type and a search for run fields).
- `core/rules/to-limit.ts` (read in full, 12 lines).
- `gates/limit.ts:170-181`, `gates/accept.ts:54-62`, `gates/final-check.ts:30-42`, `gates/measure.ts:168-178`,
  `planner/plan-helpers.ts:30-45`, `core/config/lists.ts` (search only).
- Nothing in `blocks/` (check, role, gate), `adapters/`, `planner/` was read. Readers and writers marked "outside" in
  §4 come from a search for the field name; their meaning was not checked.
- `docs/architecture.md` sections 4 and 5.

Not sure:

- Line counts per target. They are estimates; the split inside `implement.ts`, `checks.ts`, `drive.ts`, `loop.ts` can
  be off by 10 to 20 lines.
- Whether the undo of a role's commit (`implement.ts:72-108`) is a STOP. It asks no human; it repairs and fails the
  attempt. It is counted as STOP here.
- Whether a red base-check (`steps-common.ts:65-71`), a moved branch (`implement.ts:40-65`) and a changed spec flow
  (`loop.ts:59-60`) are stops. Today each ends with exit 1 and no card; the resume is the answer.
- Whether `accept-card.ts` belongs to the step `gate:accept` or to the runner's duty "writing a card". It is counted
  as STEP.
- Whether `taskInfo` in `steps-task.ts:30-43` is DATA or OTHER. It is the task's input, not the order of steps;
  counted as OTHER.
- Whether keep-awake, the load guard and step timing are RUNNER duties or a "does not fit". They are counted as
  RUNNER lines and also listed as case 11.
- Whether `redo-step` in the draft counts an attempt. The draft does not say. The code has both kinds (case 6).
- Whether a `skip-when` module may read a step's output. The draft leaves it open (its open decision 5).
- Whether `reviewDepth` has a reader outside `src/run` (for example the metrics scripts). Not searched.

Seen on the way: `docs/architecture.md:66` and code comments (`checks.ts:165`, `replace-verify.ts:5`, `retry.ts:3`,
`steps-common.ts:3`) name the folder `cycle/`. The folder of this part is `flows/task-cycle/`.
