# Inventory: `src/run/flows/gates/` and `src/run/flows/planner/`

Read on 2026-12-15, branch `release/0.6.15`, HEAD `1ded9975`. 25 files, 3,579 lines (`wc -l`).
Read against `.claude/tmp/line-settings-draft.md` (step, stop, cycle) and `docs/architecture.md` §1 to §3.

How to read this file:

- Every claim has `file:line`. A file name without a folder is in `src/run/flows/gates/` or `src/run/flows/planner/`.
- `transitions.ts` is `src/run/core/rules/transitions.ts`. `card.ts` and `common.ts` are in `src/run/blocks/gate/`.
- Line counts per target are estimates from line ranges. They are not measured.
- `N1` to `N21` are the "does not fit" cases. Section 4 lists each one once.
- The four answer actions of the draft are: `continue`, `redo-step`, `end`, go to another step.

## 1. One row per file

### gates/

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `accept.ts` | 146 | Builds the gate:accept card; takes accept, reject, cancel. | STEP `gate:accept` (module gate) ~110; RUNNER (kept card, changed source) ~36 | accept.ts:116, accept.ts:122 a changed spec sends the run to spec approval, before the card and again at the answer.<br>accept.ts:118, accept.ts:124, accept.ts:109-112 measurements missing or taken on another source send the run back to gate:measure.<br>accept.ts:97 same source: the kept card is shown, the final check does not run again.<br>accept.ts:125-128 the source moved while the gate waited: new card, ask again.<br>accept.ts:105 a changed card under `--answer` is refused.<br>accept.ts:138-142 reject with a comment adds a fix task; the run goes to its implement.<br>accept.ts:22-26 lists commands skipped because they are empty.<br>accept.ts:58 shows each check that was green only on its second run.<br>accept.ts:66 warns when the final check ran on uncommitted changes.<br>accept.ts:69 a red final check: reject adds a fix task, accept takes a red result.<br>accept.ts:72 with no final check: shows the all-deferred lines and the fix-skip lines.<br>accept.ts:75-76 shows the reason given at gate:measure for accepted red measurements.<br>accept.ts:78 lists files marked for deletion.<br>accept.ts:48-49 shows the task brief line. | N1, N5, N6, N13 |
| `answers.ts` | 261 | gate:answers: asks each question, the size and the stage id; writes the epic split. | STEP `gate:answers` (module gate) ~195; BRICK stage-id checks ~66 | answers.ts:21 spec folders count as taken on the base ref, or on HEAD in spec flow branch.<br>answers.ts:24-35 used ids are spec folders plus `spec/*` branches.<br>answers.ts:41-51 offered id: letters of the highest id, next number, same width; `A1` when none.<br>answers.ts:67, answers.ts:70-85 an id is refused for bad characters, a pattern miss, an existing spec folder, an existing `spec/<id>` branch or a nested branch.<br>answers.ts:169-175 default id: the kept card's, then `--stage`, then the proposal; an invalid one is replaced by a free id.<br>answers.ts:182-190 each main question: Enter takes the recommended answer.<br>answers.ts:191-219 minor answers: `m<n> text` lines until Enter; a later line replaces an earlier one.<br>answers.ts:220-233 size: task, story or epic; Enter keeps the proposed size.<br>answers.ts:234-241 epic: stores the answers and the size, records `epic`, writes `split.md`, the run finishes.<br>answers.ts:136-138 each part of the split starts as this run did (`run story` or `run plan`).<br>answers.ts:134-135, answers.ts:147 a part with an invalid id gets a note, no command.<br>answers.ts:242-255 the stage prompt loops until the id is valid.<br>answers.ts:256-260 stores answers, size and stage; the run goes to spec.<br>answers.ts:158, answers.ts:177-180 `c` or `cancel` cancels at every prompt.<br>answers.ts:119 with epic the stage prompt is not read. | N2, N9, N10, N17 |
| `cleanup-off.ts` | 115 | Stops before the first step when process cleanup is off; go-on or cancel. | STOP `cleanup-off` (a program finds it: the process list cannot be read) ~25; RUNNER (answer routing, waiting state) ~90 | cleanup-off.ts:2-4 it is not a step of the table; it runs before the loop and `run.next` stays.<br>cleanup-off.ts:56, cleanup-off.ts:25-51 under `--answer`, when another gate's card is kept: the first answer must be `g`; the answers after it go to the waiting gate.<br>cleanup-off.ts:44 that record is pushed without clearing the waiting gate's decisions.<br>cleanup-off.ts:78-81 at a terminal the waiting gate's decisions are kept too, and the card is cleared.<br>cleanup-off.ts:84-89 cancel ends the run as cancelled.<br>cleanup-off.ts:93-97 no input: status waiting, the hint line.<br>cleanup-off.ts:109-112 the answers reach only this gate; the next gate waits for the human. | N6, N7 |
| `final-check.ts` | 42 | Shared by measure and accept: the final check, the source hash, the new fix task. | STEP check `final verify` ~8; BRICK source hash ~22; RUNNER (adds a task) ~12 | final-check.ts:15 the mode names the final check command, or none.<br>final-check.ts:17 a timeout of the final check stops the run.<br>final-check.ts:24-33 the source is HEAD plus a hash of uncommitted and untracked content; `.claude/tmp` is left out.<br>final-check.ts:36-42 the fix task is `fix-<k>`; its first feedback is the human's comment. | N1, N13 |
| `limit-card.ts` | 108 | The question and the answers of gate:limit for each stop reason. | DATA (reason → ask, answers) ~85; STOP card logic ~23 | limit-card.ts:14, limit-card.ts:27-32 defer and new verify are offered only for attempts, blocked, review-loop, in story mode, on a plan sub-task.<br>limit-card.ts:35-36 the retry label names the retry model and effort.<br>limit-card.ts:45-46 a retry after tests-changed keeps the route of the attempt before.<br>limit-card.ts:52 `allow <reason>` at test-conflict is offered only when the card lists test titles.<br>limit-card.ts:39, :41, :44, :50, :59, :64, :69, :76, :90 one question text per reason.<br>limit-card.ts:100-108 refused-command facts: the command, why, the allow list and its source, what to do. | N8 |
| `limit.ts` | 223 | gate:limit: one card and one answer handler for ten stop reasons. | STOP ×10 (see section 2) ~180; RUNNER (returnTo, attempts counter, finish a deferral on resume) ~43 | limit.ts:91-92 a deferral recorded before a kill is finished on resume, with no question.<br>limit.ts:30-35 refused-command: the card reads the allow list as it is now; a failed list check exits 1.<br>limit.ts:36-39 load: the card shows the load and the wait.<br>limit.ts:43-44 the card shows attempts used of `run.attempts` and the last feedback.<br>limit.ts:47-51 where defer is offered: the verify as it is now and each replaced verify.<br>limit.ts:66-79, limit.ts:100-109 fuse: `f <n>` must be above what is used; it sets the run's fuse.<br>limit.ts:110-117 decision: the answer goes to the role; attempts and fuse stay; the role's questions are kept in the record.<br>limit.ts:118-129 test-conflict `a <reason>`: exactly the listed titles are allowed; the run goes to checks; no attempt is counted.<br>limit.ts:130-142 test-conflict `r <text>`: the answer is kept for implement; no attempt is counted.<br>limit.ts:143-151 refused-command `r`: `gates.json` and the plan file are read again; no attempt is counted.<br>limit.ts:152-157 network and load `r`: the same step again; no attempt is counted.<br>limit.ts:164-174 attempts, blocked, review-loop `r`: one more attempt; text after `r` is kept for implement.<br>limit.ts:175-182 `v` (fixed by hand): no implement call, no attempt; the checks run next; a red check stops here again.<br>limit.ts:183-186 `d <reason>` defers the sub-task.<br>limit.ts:187-190 `e <command>` replaces the sub-task's verify.<br>limit.ts:206-212 tests-changed `a`: exactly the listed changes are allowed.<br>limit.ts:213-222 tests-changed `r <comment>`: one more attempt on the same route; the run goes to implement.<br>limit.ts:85-87 the human's answers pile up on the task; checks and review never write them. | N2, N8, N9, N12, N20 |
| `measure-tests.ts` | 148 | Runs one measurement; reuses an earlier green where a rule allows it. | BRICK check with reuse rules ~148 (the STEP `measure` uses it) | measure-tests.ts:32-37 a command already green on this clean tree in this run does not run again.<br>measure-tests.ts:47-53 after a green `commands.test`, every test file the run added or changed runs once with `commands.testFile`.<br>measure-tests.ts:61-81 the full check's green is reused when only documents that no test reads changed since, and the command is the same.<br>measure-tests.ts:87-100 after a red full check that named red test files, those files run first; red again is the result.<br>measure-tests.ts:103-117 the run file keeps the red files and the green commit of the full check.<br>measure-tests.ts:139-146 the tests line is covered by `commands.full`: green when full is green, left out when full is red. | — (the rules sit inside the check module; they need the run's journal of greens) |
| `measure.ts` | 217 | gate:measure: runs final check and measurements; stops only when one is red. | STEP `measure` (module check) ~75; STOP `measure-red` (a program finds it, by exit code) ~70; DATA (commands, labels, answers) ~20; RUNNER (kept results, repeated accept) ~52 | measure.ts:43-58 commands by mode: tests; in a story `commands.full` when set; health; in a story `trace <stage>`.<br>measure.ts:48-50 when `commands.full` runs `commands.test`, only full runs.<br>measure.ts:65 the final check runs first.<br>measure.ts:70-72 a missing harness script is an error, exit 1.<br>measure.ts:76-78 exit 2 of health or trace means "cannot run", not red.<br>measure.ts:80-81 only a red measurement keeps its output tail.<br>measure.ts:159-169 results kept for the same source are not run again; another source measures again.<br>measure.ts:173-176 all green or skipped: on to gate:accept with no stop.<br>measure.ts:177-187, measure.ts:142-156, measure.ts:126-135 the same red health (same files, same line counts) after only fix-task commits keeps the earlier accept; no card.<br>measure.ts:190 a card for a new source under `--answer` is refused.<br>measure.ts:197-204 `f <text>` adds a fix task; its feedback holds the red tails.<br>measure.ts:206-214 `a <reason>` accepts the red result; a blank reason is refused. | N1, N9, N12, N13, N21 |
| `plan-approve.ts` | 290 | gate:plan-approve: card with each sub-task and warnings; approve, reject, cancel. | STEP `gate:plan` (module gate) ~150; STEP check `verify --dry` on the base tree ~12; BRICK plan lint (wide verify, absent file) ~60; RUNNER (source hash, changed card, write order) ~68 | plan-approve.ts:32-40 each verify is checked against the allow list; a failed list check exits 1.<br>plan-approve.ts:80-97, plan-approve.ts:132 warning: a verify runs a whole test folder or the full suite.<br>plan-approve.ts:100-102, plan-approve.ts:133 warning: a verify checks that a file is absent.<br>plan-approve.ts:127-129 the card shows tier, complexity, the model and effort, risky, and why a tier L task was not split.<br>plan-approve.ts:208-218, plan-approve.ts:131 each verify runs once on the base tree; green before any work is a plan defect.<br>plan-approve.ts:137-140 note: implement cannot run a verify with command substitution.<br>plan-approve.ts:142, plan-approve.ts:152-156, plan-approve.ts:261-265 a refused verify: the plan cannot be approved; only reject and cancel are offered.<br>plan-approve.ts:147-150 the card shows a time estimate; a plan run keeps no estimate.<br>plan-approve.ts:159, plan-approve.ts:172-184 after a replan the card shows done and deferred sub-tasks as kept.<br>plan-approve.ts:197-202 the card source is the plan text and the 11 routes, plus the allow list when a verify is refused.<br>plan-approve.ts:231-238, plan-approve.ts:256-260 the plan changed while the gate waited: new card; under `--answer` a refusal.<br>plan-approve.ts:252, plan-approve.ts:255 a changed spec sends the run to spec approval first.<br>plan-approve.ts:271-287 reject: the record holds the plan hash and the refusals; the run file is written before the plan file is deleted. | N2, N5, N6, N8, N13, N21 |
| `plan-finish.ts` | 42 | What approve at gate:plan-approve does in each mode. | STEP git-commit (plan run) ~20; RUNNER (task list from the plan, record undo) ~22 | plan-finish.ts:14-32 plan mode: branch and clean tree checked, approve recorded, spec and plan committed, the run ends with no task.<br>plan-finish.ts:20-27 a refused commit takes the gate record back; the gate waits again.<br>plan-finish.ts:29 a replan before any sub-task: only the marker and the old plan copy are removed.<br>plan-finish.ts:37-41 story mode: the run's tasks become the plan's sub-tasks; a replanned plan keeps done and deferred records. | N2, N3, N14, N17 |
| `spec-approve.ts` | 164 | gate:spec-approve: first approval of the spec, and approval of a changed spec. | STEP `gate:spec` (module gate) ~95; STOP `spec-changed` (a program finds it) ~45; RUNNER (source, changed card) ~24 | spec-approve.ts:41-59 card: purpose, size against the budget, OVER BUDGET with the role's reason, review findings, first line of each criterion, out-of-scope items.<br>spec-approve.ts:60-71 changed spec: diff, newest `## Changes` entry, criteria added, changed, removed, sub-tasks not done, what `a` and `p` do next.<br>spec-approve.ts:73 says when the spec role changed nothing after a reject.<br>spec-approve.ts:81-92, spec-approve.ts:109 two answer sets: first approval, or changed spec (`specApproved` is set).<br>spec-approve.ts:112 the spec file must exist.<br>spec-approve.ts:114 an unfinished replan is finished with no answer.<br>spec-approve.ts:116 the spec was put back while the gate waited: approved again with no question.<br>spec-approve.ts:117-135 the source is the working-tree blob; an edit while the gate waits rebuilds the card.<br>spec-approve.ts:146-151 first approve stores the approved blob and the base commit.<br>spec-approve.ts:156-161 reject stores the comment and HEAD; the run goes back to spec. | N2, N8, N12, N13, N16 |
| `spec-merge.ts` | 36 | gate:spec-merge: waits until the spec is on the base ref; then makes the run branch. | STEP check "spec is on the base ref", then a branch step ~36 | spec-merge.ts:18-28 no answer: each resume checks the base ref again; not there means wait.<br>spec-merge.ts:22-24 with no remote base the local merge is the approval; else push and merge a pull request.<br>spec-merge.ts:30-33 creates `<stage>-<slug>` from the base ref; sets the base commit.<br>spec-merge.ts:34 records `merged` with no answer source. | N11. Also needs a module to create a branch; the draft's list has none (spec-merge.ts:30-33). |

### planner/

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `from-plan.ts` | 92 | Start of `run story --from-plan`: reads the committed spec and plan. | OTHER (command entry, not a step) ~60; STEP check "plan is committed and valid" ~20; BRICK working plan copy ~12 | from-plan.ts:27-34 spec and plan must be committed on HEAD.<br>from-plan.ts:36-41 the title is the spec's first heading without the stage id.<br>from-plan.ts:47-55 spec flow branch stays on the current branch; merge flow makes `<stage>-<slug>`; a branch the run did not make is refused.<br>from-plan.ts:61-63 the stage id has the same shape as at gate:answers.<br>from-plan.ts:68-69 the plan is checked here, because no gate:plan-approve follows.<br>from-plan.ts:72 the run starts at base-check with the plan's tasks.<br>from-plan.ts:76-79 it fills `specApproved`, a made-up clarify proposal and `fromPlan`.<br>from-plan.ts:86-92 the committed plan becomes the working copy; old leftovers are removed. | N18 |
| `plan-commit.ts` | 84 | Commits the spec with the plan, and the task brief. | STEP git-commit ×2 (spec and plan; brief) ~84 | plan-commit.ts:17 the tracked plan is next to `SPEC.md`.<br>plan-commit.ts:19 commit header `docs(<stage>): spec and plan`.<br>plan-commit.ts:28-43 the one commit takes in the run's own spec commits: `docs(<stage>)` subject, one parent, spec paths only, not on the base ref, not on a remote.<br>plan-commit.ts:57 a kill after the commit: it is not made again.<br>plan-commit.ts:64-68 a refused commit puts HEAD, index and tree back.<br>plan-commit.ts:69 the run's base commit becomes the commit below.<br>plan-commit.ts:76-84 the brief commit is `docs(task): plan for <run-id>`; refused: HEAD and index go back, the file stays. | — (the commit module must also rewrite the run's own earlier commits) |
| `plan-helpers.ts` | 47 | Task info from a plan entry; the allow list; the model route. | BRICK ~47 | plan-helpers.ts:18 a task is risky when its text or a criterion matches the risky rule.<br>plan-helpers.ts:19 the check command of a sub-task is `.claude/bin/verify <id>`.<br>plan-helpers.ts:23 a broken allow list check exits 1 and keeps `next`.<br>plan-helpers.ts:38-47 route order: retry (an attempt after the first, not counting kept routes), then risky, then the tier × complexity cell. | N15, N21 |
| `replan.ts` | 276 | The replan: answer `p`, the marker, the patch, the merged task list, the plan checks. | STOP `spec-changed`, answer `replan` ~100; RUNNER (task list rebuild) ~30; STEP `plan` in replan mode (prompt input, check after the role) ~146 | replan.ts:32-43 `p` is refused: reason over 120 characters; plain `p` with no committed `## Changes` entry; nothing to rebuild.<br>replan.ts:46-55 the old plan copy is written once; then the plan files are deleted.<br>replan.ts:73-77 `p` approves the spec as `a` does; the one record is `replan`; the open task gets HEAD as base.<br>replan.ts:79-83 the marker keeps where the run was and the spec before the first `p`; a second `p` keeps both.<br>replan.ts:91-94 patch path `replan-<n>-<task>.patch`; `<n>` counts replan records.<br>replan.ts:101-125 steps 3 to 6 can run again on resume; HEAD must be above the task base; the patch is never overwritten; the tree goes back to the base; the open sub-task is not done.<br>replan.ts:128 kept means done (a commit) or deferred.<br>replan.ts:137-156 after approve: kept plan records, kept fix records, new sub-tasks, then fix records not done (reset, id and feedback kept).<br>replan.ts:145-155 from implement or gate:accept the run goes to the first new sub-task, with no base-check; from gate:plan-approve, base-check runs.<br>replan.ts:149 a replanned plan with no new sub-task is an error.<br>replan.ts:192-209 the plan step gets: done entries, deferred entries, kept ids, the criteria change.<br>replan.ts:239-255 the new sub-tasks may not reuse a kept id or name a criterion the spec lacks; each added or changed criterion needs a new sub-task; the whole plan covers the spec.<br>replan.ts:258 plan file order: done, deferred, new.<br>replan.ts:264-276 a leftover plan file is kept only when it starts with the kept entries, unchanged. | N2, N3, N9, N16 |
| `spec-change.ts` | 240 | Finds a changed approved spec; approves or restores the change. | STOP `spec-changed` (check ~25, card facts ~50, answers ~115) ~190; BRICK blob and section helpers ~44; RUNNER (remember where to return) ~6 | spec-change.ts:40-45 a change counts only in story or plan mode, spec flow branch, after an approval; committed or not.<br>spec-change.ts:57-67 a section is found by the start of its heading, as the shell gate does.<br>spec-change.ts:70-75 plain `a` needs a human commit with a new `## Changes` entry and nothing uncommitted.<br>spec-change.ts:78-79 the card shows at most 200 diff lines; a reason is at most 120 characters.<br>spec-change.ts:100-108 a changed spec is refused when the plan no longer covers it; the text points to `p`.<br>spec-change.ts:117-125 the entry goes right after the `## Changes` heading.<br>spec-change.ts:131-151 the record is written first, then the file, then a commit of the spec file only; a refused commit takes the record back and restores file and index.<br>spec-change.ts:157-160 entry text and commit header `docs(<stage>): spec — <reason>`.<br>spec-change.ts:166-174 after `a` or `r` the open task gets HEAD as its base, so a spec commit is never task work.<br>spec-change.ts:184-197 restore writes the approved blob back; it commits when the human had committed the change, else it resets the index.<br>spec-change.ts:206-230 approve of a changed spec returns the run to where it was.<br>spec-change.ts:236-240 the step that found the change is stored in `returnTo`. | N2, N6, N9, N14 |
| `spec-criteria.ts` | 85 | Compares criteria of two spec texts; lists sub-tasks not done. | BRICK ~85 | spec-criteria.ts:24-32 a criterion is changed when its text differs after whitespace is normalised.<br>spec-criteria.ts:58-67 not done: no commit and not deferred; ids in plan order; without a plan file, the run's tasks without fix tasks.<br>spec-criteria.ts:76-85 a fix task is never in "not done"; it has its own line. | — |
| `spec-findings.ts` | 100 | Reads, writes and summarises the spec review findings file. | BRICK ~100 | spec-findings.ts:14, spec-findings.ts:83 the card says "full pass N of 3"; the loop itself is in the spec skill (spec-findings.ts:3).<br>spec-findings.ts:30 the form of one finding line.<br>spec-findings.ts:51-56 review files of an earlier attempt are removed before each spec call.<br>spec-findings.ts:70-79 the driver writes the review files from the role's answer; the findings file only after one full pass.<br>spec-findings.ts:85-92 open critical findings show as NOT CLEAN.<br>spec-findings.ts:93-98 warnings are listed; suggestions are counted. | — |
| `spec-helpers.ts` | 81 | Spec budget, run branch, spec role bounds, small run-file readers. | BRICK ~62; DATA (budget numbers, bounds paths) ~19 | spec-helpers.ts:20-23 budget: a task 150 lines and 8 criteria, a story 300 and 15.<br>spec-helpers.ts:26-29 an epic or unknown size has the story budget.<br>spec-helpers.ts:32-35 the role's reason line is `Over budget: <why>`.<br>spec-helpers.ts:53-67 a run branch is created on a clean tree, or checked out when this run made it; another existing branch is refused.<br>spec-helpers.ts:73-75 the spec role may change the stage's spec folder, the ADR folder and the glossary.<br>spec-helpers.ts:78-81 the newest spec-approve record, when it is a reject. | — |
| `steps-brief.ts` | 182 | Task mode plan step: the plan role returns a brief; the driver commits it. | STEP `brief` (role, check after it, git-commit) ~140; RUNNER (resume by what is on disk) ~42 | steps-brief.ts:28 the brief file is `docs/tasks/<run-id>.md`; the driver writes it.<br>steps-brief.ts:42-47 a role that asks a human and gives no brief goes to gate:limit; it is not a schema miss.<br>steps-brief.ts:50-59 the brief's verify must be on the allow list and must be able to fail.<br>steps-brief.ts:62-65 the prompt gets the human's feedback, the last problems and the program's feedback.<br>steps-brief.ts:83-92 later steps read the brief from its commit, never from the working tree.<br>steps-brief.ts:74-76 a committed brief that cannot be used stops the run; cancel is the only way out.<br>steps-brief.ts:95-99 HEAD is the brief commit when it changes only the brief path and equals the file.<br>steps-brief.ts:105-128 resume: committed → go on; valid file → commit it; invalid file → delete it and call the role.<br>steps-brief.ts:139-141 the role starts on the run branch with a clean tree; only the brief file may be dirty.<br>steps-brief.ts:154 the role may change no path.<br>steps-brief.ts:178 two failed rounds stop the run at plan. | — |
| `steps-plan.ts` | 136 | Story mode plan step: the plan role returns sub-tasks; the driver writes the plan file. | STEP `plan` (role, check after it) ~100; RUNNER (leftover file on resume) ~36 | steps-plan.ts:26-32 the last plan-approve reject gives its comment to the role.<br>steps-plan.ts:40-58 a plan file left by a killed call is kept when valid; the rejected plan (by hash, or by file time) and an invalid one are deleted.<br>steps-plan.ts:53 the decisions of the newest plan call are restored for the card.<br>steps-plan.ts:61-67 the driver writes `subtasks.json`; the role has no write tool.<br>steps-plan.ts:70-77 check: a valid plan against the spec; in a replan, the replan checks.<br>steps-plan.ts:89-91 the role starts on the run branch with a clean tree.<br>steps-plan.ts:98-107 prompt input: stage, title, reject comment, scout map, allow list, the refusals of the last plan, the replan block.<br>steps-plan.ts:113 the role may change no path.<br>steps-plan.ts:131 after a failed round the plan file is deleted.<br>steps-plan.ts:132 two failed rounds stop the run at plan. | N16 |
| `steps-scout.ts` | 250 | Scout step: one role call, entry checks, writes the scout map. | STEP `scout` (role) ~45; BRICK entry checks, map writer and reader ~205 | steps-scout.ts:41-44 at most 100 items checked, 30 kept, 300 code points a path.<br>steps-scout.ts:47-57, steps-scout.ts:92 unsafe characters and a backtick drop an item.<br>steps-scout.ts:61, steps-scout.ts:72-76 a path must stay inside the project and outside `.git`.<br>steps-scout.ts:79-86 a bad line range never drops the entry.<br>steps-scout.ts:131-135 duplicates are dropped.<br>steps-scout.ts:150-155 a reason is cleaned and cut at 200 code points.<br>steps-scout.ts:181-195 the reader takes at most 30 entry lines and ignores every other line.<br>steps-scout.ts:216-219 a map that is already there makes no new call.<br>steps-scout.ts:220-224 one attempt on `routing.scout`.<br>steps-scout.ts:225 the fuse stops it, as any call step.<br>steps-scout.ts:226-241, steps-scout.ts:246-250 any scout problem prints one line and the run goes on to clarify. | N19 (not sure) |
| `steps-spec.ts` | 119 | Story mode spec step: the spec role writes SPEC.md; the driver checks and commits. | STEP `spec` (role, check `trace --terms`, git-commit) ~119 | steps-spec.ts:31-37 `trace --terms <stage>` runs after the role; exit 1 is a problem; a missing script or another exit is no check.<br>steps-spec.ts:46-48 spec flow branch: commit on the run branch, then gate:spec-approve; else on `spec/<stage>`, then gate:spec-merge.<br>steps-spec.ts:51 nothing out of bounds may be dirty before the role.<br>steps-spec.ts:57-61 a kill after the spec commit: no second commit; the rejected commit does not count.<br>steps-spec.ts:67 prompt input: stage, title, description, answers, scout map, budget, stage folder.<br>steps-spec.ts:74 review files of an earlier attempt are cleared before each call.<br>steps-spec.ts:77-91 check: SPEC.md exists; the terms check; a refused trace command undoes the role's out-of-bounds paths and stops.<br>steps-spec.ts:93-102 after a reject, a re-run that left SPEC.md unchanged commits nothing.<br>steps-spec.ts:105 the review files go to the stage folder, outside the commit.<br>steps-spec.ts:106-111 a refused commit drops this call's decisions and exits 1.<br>steps-spec.ts:115 two failed rounds stop the run at spec. | — (the two spec flows are two lines in a line file) |
| `steps-story.ts` | 95 | The clarify step; story mode's step list, task info and task order. | STEP `clarify` (role) ~12; RUNNER (start, first task, next task) ~30; DATA (step list) ~10; BRICK (task info, final check rule) ~43 | steps-story.ts:29 clarify prompt input: description, used stage ids, scout map.<br>steps-story.ts:31-32 the fuse stops clarify; a valid output is stored as the proposal.<br>steps-story.ts:37 the story's step list.<br>steps-story.ts:43-45 a story starts at scout, with no branch; `--stage` pre-fills the id.<br>steps-story.ts:49-54 a fix task: its text is the human's comment; M · medium, never risky; its check is every verify, or only those not deferred.<br>steps-story.ts:58 sub-tasks are read against the approved spec, not an edit that waits for approval.<br>steps-story.ts:59 a sub-task missing from the plan file is an error.<br>steps-story.ts:73-79 next task: the next plan sub-task; after the last, the first fix task not done; a fix task has no next.<br>steps-story.ts:85-93 final check: skipped with one plan sub-task and after a fix task; deferred sub-tasks are left out. | N4, N21 |

## 2. Every gate: question, answers, what comes next

"As data" means: `ask` plus `answers: { word: continue | redo-step | end | go to another step }`.
Every gate also has: no input → the run waits (`common.ts` `NO_INPUT`; `transitions.ts:41`). `cancel` at a gate → status cancelled (`transitions.ts:125`).

### gate:answers (`answers.ts:164-261`)

Not one question. It has one prompt per main question, a loop for minor answers, a size prompt and a stage-id prompt (`answers.ts:114-120`).

| Prompt | Answer | What it does next |
| --- | --- | --- |
| each main question (`answers.ts:182-190`) | free text, or Enter | stored in `run.answers`; Enter stores the recommended answer |
| minor (`answers.ts:191-219`) | `m<n> <text>` lines, Enter ends | stored with `group: minor`, `changed: true` |
| size (`answers.ts:220-233`) | task, story | go on to the stage prompt |
| size | epic | record `epic`, write `split.md`, event `epic` → finished (`answers.ts:234-241`; `transitions.ts:109`) |
| stage id (`answers.ts:242-255`) | an id, or Enter | a program checks it (`answers.ts:70-85`); refused → asked again; valid → record `confirm`, event `answered` → spec (`answers.ts:256-260`; `transitions.ts:108`) |
| any prompt | `c` or `cancel` | record `cancel` → cancelled (`answers.ts:177-180`) |

As data: no. Only the size prompt has answer words. Needs more than the four actions: free-text answers stored as data (N10), the stage id checked by a program (N9), epic writes a file and ends as finished, not cancelled (N2, N17).

### gate:spec-approve, first approval (`spec-approve.ts:92`, `:146-161`)

Question: "approve the spec".

| Answer | What it does next | As data |
| --- | --- | --- |
| approve (a) | record; `specApproved` = the spec blob on HEAD; `baseCommit` = HEAD; → plan (`spec-approve.ts:146-151`; `transitions.ts:114`) | `continue`, plus it stores two values (N2) |
| reject (r) + comment | record with comment and HEAD; → spec (`spec-approve.ts:156-161`; `transitions.ts:115`) | yes: go to step `spec` with the answer as feedback |
| cancel (c) | → cancelled (`spec-approve.ts:152-155`) | yes: `end` |

The spec changed while the gate waited: new card, asked again (`spec-approve.ts:131-135`).

### gate:spec-approve after a change — today's stop `spec-changed` (`spec-approve.ts:81-91`)

A program finds it: the spec blob differs from the approved one (`spec-change.ts:40-45`). It is checked at gate:plan-approve (`plan-approve.ts:252`, `:255`), at gate:accept (`accept.ts:116`, `:122`) and at implement (`transitions.ts:118`; `implement.ts` not read).
Question: "approve the changed spec".

| Answer | What it does next | As data |
| --- | --- | --- |
| approve (a) + reason, or plain a | checks the reason, the `## Changes` entry and that the plan covers the spec; writes the entry; commits the spec; stores the new blob; moves the open task's base; → back where the run was (`spec-approve.ts:136-139`; `spec-change.ts:206-230`; `transitions.ts:116`) | no: code runs before `continue` (N2, N9) |
| replan (p) + reason, or plain p | approves as `a`; sets the marker; keeps the old plan copy; deletes the plan file; saves the open sub-task's work as a patch; resets the tree; → plan (`spec-approve.ts:140-143`; `replan.ts:61-125`; `transitions.ts:117`) | no: code runs before "go to plan" (N2, N3) |
| restore (r) | writes the approved spec back; commits or resets the index; moves the open task's base; → back where the run was (`spec-approve.ts:145`; `spec-change.ts:184-197`) | no: code runs before `continue` (N2) |
| cancel (c) | → cancelled | yes: `end` |

With no answer: an unfinished replan is finished (`spec-approve.ts:114`); a spec that is back as approved is approved again (`spec-approve.ts:116`) (N12).

### gate:spec-merge (`spec-merge.ts:12-36`)

No question and no answer words (`spec-merge.ts:27`, `prompts: []`).

| State on resume | What it does next |
| --- | --- |
| the spec file is not on the base ref | card with the merge instructions; the run waits (`spec-merge.ts:18-28`) |
| the spec file is on the base ref | create or enter `<stage>-<slug>`, record `merged` → plan (`spec-merge.ts:30-35`; `transitions.ts:111`) |

As data: no answers to write. It is a check that each resume runs again (N11). Not sure how a cancel reaches this gate; the file takes no answer.

### gate:plan-approve (`plan-approve.ts:247-290`)

Question: "approve the plan; each verify runs as written" (`plan-approve.ts:156`). With a refused verify: "reject the plan (refused verify commands cannot be approved), or cancel" (`plan-approve.ts:155`).

| Answer | What it does next | As data |
| --- | --- | --- |
| approve (a), story | record; the run's tasks become the plan's sub-tasks; → base-check (`plan-finish.ts:37-41`; `transitions.ts:120`) | `continue`, plus it writes the task list for each-task (N2) |
| approve (a), plan run | record; commit spec and plan; → finished (`plan-finish.ts:14-32`; `transitions.ts:121`) | `continue` to a commit step in another cycle; the record is taken back when the commit fails (N14) |
| approve (a), after a replan | rebuild the task list; → implement of the first new sub-task, or → base-check (`replan.ts:137-156`; `transitions.ts:122`, `:120`) | no: the target depends on where the run was (N3) |
| approve (a), with a refused verify | refused; asked again (`plan-approve.ts:261-265`) | no: the answer is not allowed in this state (N8) |
| reject (r) + comment | record with plan hash and refusals; write the run file; delete the plan file; → plan (`plan-approve.ts:271-287`; `transitions.ts:123`) | yes if the plan step deletes the old plan itself: go to step `plan` with feedback |
| cancel (c) | → cancelled (`plan-approve.ts:267-270`) | yes: `end` |

Before any answer: a changed spec → gate:spec-approve (`plan-approve.ts:252`). A changed plan file → new card (`plan-approve.ts:256-260`).

### gate:measure (`measure.ts:158-217`)

Opens only when a measurement is red (`measure.ts:173-176`). A program finds it by exit code.
Question: "the measurements failed" (`measure.ts:106`).

| Answer | What it does next | As data |
| --- | --- | --- |
| fix (f) + text | record `fix`; add a fix task with the red tails as feedback; → implement of the fix task (`measure.ts:197-204`; `transitions.ts:104`) | no: it adds a task (N1) |
| accept (a) + reason | a blank reason is refused; record `accept`; → gate:accept (`measure.ts:206-214`; `transitions.ts:101`) | yes: `continue`, with a required text (N9) |
| cancel (c) | → cancelled (`measure.ts:192-195`) | yes: `end` |

With no answer: the same red health as at the last accept keeps that accept (`measure.ts:177-187`) (N12).

### gate:accept (`accept.ts:114-146`)

Question: "accept the result" (`accept.ts:87`).

| Answer | What it does next | As data |
| --- | --- | --- |
| accept (a) | record → finished (`accept.ts:130-133`; `transitions.ts:103`) | yes: `continue` (the line ends) |
| reject (r) + comment | record; add a fix task; → implement of the fix task (`accept.ts:138-143`; `transitions.ts:104`) | no: it adds a task (N1) |
| cancel (c) | → cancelled (`accept.ts:134-137`) | yes: `end` |

Before the card, and again at `a` or `r`: a changed spec → gate:spec-approve (`accept.ts:116`, `:122`); missing or old measurements → gate:measure (`accept.ts:118`, `:124`); a moved source → new card (`accept.ts:125-128`) (N5, N13).

### gate:limit (`limit.ts:89-195`, texts in `limit-card.ts:34-92`)

One gate for every unplanned stop. Before the card: a deferral that was recorded is finished with no question (`limit.ts:91-92`).
"Who finds it" comes from a grep of `toLimit(`; the task-cycle files were not read in full.

| Reason | Who finds it | Question (`limit-card.ts`) | Answer → what it does next | As data |
| --- | --- | --- | --- | --- |
| attempts | a program: attempts used (`task-cycle/retry.ts:22`) | `:76` | `retry` (r) [text]: attempts + 1, text kept for implement → `returnTo` (`limit.ts:164-174`). `fixed` (v): hand-fix flag, → checks of the task (`limit.ts:175-182`). `defer` (d) + reason and `edit` (e) + command: a story sub-task only (`limit.ts:183-190`). | r: yes, `redo-step` with feedback. v: go to step `checks`, plus a flag (N2). d, e: no (N2) |
| blocked | the role reports it (`task-cycle/implement.ts:202`; `docs/architecture.md:205`) | `:76` | as attempts | as attempts |
| review-loop | `task-cycle/review.ts:113`; not sure who finds it | `:76` | as attempts | as attempts |
| fuse | a program: calls or dollars used up (`role-bounds.ts:143`; `steps-story.ts:31`; `steps-scout.ts:225`) | `:39` | `limit` (f) + number: checked above what is used; sets the fuse → `returnTo` (`limit.ts:66-79`, `:100-109`) | no: `continue` plus a new setting from the answer (N2, N9) |
| decision | the role reports `needsHumanDecision` and its output failed the check (`role-bounds.ts:150-153`) | `:41` | `retry` (r) + text: record with the role's questions → `returnTo`; the spec or plan role gets the text (`limit.ts:110-117`; `common.ts` `humanFeedback`) | yes: `redo-step` with feedback |
| tests-changed | a program: the task's diff changed tests (`task-cycle/checks.ts:174-188`) | `:44` | `allow` (a): the listed changes join the allowed list → `returnTo` (checks) (`limit.ts:206-212`). `retry` (r) + comment: attempts + 1, same route, → implement (`limit.ts:213-222`). | a: `continue` plus a write to the allowed list (N2). r: go to step `implement` with feedback (N20) |
| test-conflict | the role's status (`task-cycle/implement.ts:208`) or a program (`task-cycle/checks.ts:184`) | `:50` | `allow` (a) + reason, only with titles on the card: titles join the allowed list, → checks (`limit.ts:118-129`). `retry` (r) + text: answer kept for implement → `returnTo` (`limit.ts:130-142`). | a: no (N2, N8). r: yes, `redo-step` with feedback, no attempt counted (N20) |
| refused-command | a program: a check command is not on the allow list (`flows/runner/loop.ts:94-95`) | `:59` | `retry` (r): `gates.json` and the plan file are read again → `returnTo` (`limit.ts:143-151`) | yes if the runner reads the settings again on resume: `redo-step` |
| network | `task-cycle/implement.ts:178`; not read | `:64` | `retry` (r): the same call again (`limit.ts:152-157`) | yes: `redo-step` |
| load | a program: the load guard (`adapters/load/load-guard.ts:86`) | `:69` | `retry` (r): the same step, the load is read again (`limit.ts:152-157`) | yes: `redo-step` |
| any other | — | `:90` | `retry` (r): attempts + 1 → `returnTo` | yes: `redo-step` |
| every reason | | | `cancel` (c) → cancelled (`limit.ts:96-99`) | yes: `end` |

What `defer` does (`task-cycle/defer.ts:150-170`, `:119-137`): record, mark the sub-task deferred, save its diff as a patch, reset the tree to the task base, go to the next sub-task or to gate:measure (`transitions.ts:134-135`).
What `edit` does (`task-cycle/replace-verify.ts:73-93`): check the command (allow list, can fail), record, write the new verify into the plan file, set the hand-fix flag, → checks.

### gate:cleanup-off (`cleanup-off.ts:54-115`)

A program finds it: the driver cannot read the process list (`cleanup-off.ts:59`). Question: "go on without cleanup" (`cleanup-off.ts:68`).

| Answer | What it does next | As data |
| --- | --- | --- |
| go-on (g) | record with the reason; clear the card; the loop starts (`cleanup-off.ts:76-83`, `:114`; `flows/runner/drive.ts:186-187`) | yes: `continue` |
| cancel (c) | record; end the run as cancelled (`cleanup-off.ts:84-90`) | yes: `end` |

The answers fit. The place does not: it fires before the first step, at a start or a resume (N6), and it can sit on top of another waiting gate (N7).

### Summary of section 2

Answers that fit the four actions: every `cancel`; accept at gate:accept; reject at the first spec approval; reject at gate:plan-approve; accept at gate:measure (text required); go-on at cleanup-off; retry at decision, refused-command, network, load, attempts, blocked, review-loop and test-conflict.

Answers that need more: epic at gate:answers; approve at the first spec approval (stores the blob); approve, replan and restore at a changed spec; approve at gate:plan-approve (writes the task list; three targets); fix at gate:measure; reject at gate:accept; at gate:limit: fuse `limit`, `fixed`, `defer`, `edit`, both `allow` answers, retry after tests-changed.

## 3. The planner: plain steps, and logic a line file cannot say

### Plain steps (a role call with a check after it)

| Step | Role call | Check after it | Then | Where |
| --- | --- | --- | --- | --- |
| scout | one call on `routing.scout`, one attempt | entry checks on each path (a program) | the driver writes `scout.md` | `steps-scout.ts:214-244`, `:118-139` |
| clarify | one call, schema check inside the call block | none after it | the output is stored as `run.proposal` | `steps-story.ts:28-34` |
| spec | bounded role, 2 rounds, feedback on the second | SPEC.md exists; `trace --terms` exit 1 is a problem; paths in bounds | the driver writes the review files and commits | `steps-spec.ts:40-117`; `role-bounds.ts:132-161` |
| plan (story) | bounded role, 2 rounds; the role may change no path | the tasks are a valid plan against the spec | the driver writes `subtasks.json` | `steps-plan.ts:85-134`, `:70-77` |
| plan (task brief) | bounded role, 2 rounds; the role may change no path | the brief passes `checkBrief` (allow list, verify can fail) | the driver writes the brief file and commits it | `steps-brief.ts:135-180` |
| commit of spec and plan | no role | none | one commit | `plan-commit.ts:51-70` |

These fit as steps: `uses: role`, a `check`, a `git-commit`. The two rounds are a retry of 1 with feedback. "The role asks instead of delivering" is a stop raised by the role (`role-bounds.ts:150-153`; `steps-brief.ts:42-47`).

The step name `plan` has two handlers today: the story plan and the task brief (`steps-plan.ts:136`; `steps-brief.ts:182`). In a line file they are two steps.

### Logic inside these steps that a line file cannot say as it is

| What | Where | Why it is not a setting |
| --- | --- | --- |
| The plan step has a replan mode: another prompt block, other checks, a merged plan file | `steps-plan.ts:94`, `:106`, `:70-77`; `replan.ts:192-258` | One step, two behaviours by a marker in the run file (N16) |
| After a replan the run goes on at the first new sub-task, or at base-check | `replan.ts:145-155` | The target depends on where the run was when the stop opened (N3) |
| A replan merges the task list: kept, new, fix not done | `replan.ts:137-156` | The each-task list changes in the middle of the cycle (N3) |
| The model of a role call is computed per task and attempt | `plan-helpers.ts:38-47` | A fixed `model:` on the step cannot say it (N15) |
| A resume acts by what it finds in git and on disk | `steps-spec.ts:57-61`; `steps-brief.ts:105-128`; `steps-plan.ts:40-58`; `steps-scout.ts:216-219`; `plan-commit.ts:57` | Each rule is task knowledge inside its module: "the rejected commit has the same subject", "the rejected plan by its hash" |
| The driver writes the role's output to a file in a fixed form | `steps-plan.ts:61-67`; `steps-brief.ts:172-173`; `spec-findings.ts:70-79`; `steps-scout.ts:231-232` | Each step has its own format code; the role module is not usable as it is |
| The prompt takes its input from many run-file fields and gate records | `steps-spec.ts:67`; `steps-plan.ts:98-107`; `steps-story.ts:29` | It needs the `in` data of section 5; the draft has no data design yet (draft line 98) |
| After a reject, a spec run that changed nothing commits nothing, and the card says so | `steps-spec.ts:93-102`; `spec-approve.ts:73` | A rule between a gate record and the next run of the step |
| The spec flow (branch or merge) picks the branch and the gate after the spec | `steps-spec.ts:46-54` | Fits as two lines; it is a choice of line, not a setting of a step |
| A scout problem never stops the run | `steps-scout.ts:226-241` | Not sure: the draft names no setting for a step whose failure lets the line go on (N19) |
| A run from a committed plan starts at base-check with made-up planner output | `from-plan.ts:72-80` | A cycle that starts in the middle needs the data of the steps it skips (N18) |
| The whole changed-spec path: find, approve with a commit, restore, replan | `spec-change.ts:40-45`, `:184-230`; `replan.ts:61-125` | Answers that run code (N2); a stop checked before a step (N6) |

## 4. Totals

### Lines per target (estimates)

| Target | Lines | Share |
| --- | --- | --- |
| STEP | 1,367 | 38 % |
| BRICK | 894 | 25 % |
| STOP | 633 | 18 % |
| RUNNER | 491 | 14 % |
| DATA | 134 | 4 % |
| OTHER | 60 | 2 % |
| DROP | 0 | 0 % |
| **All** | **3,579** | |

By folder: `gates/` 1,792 lines, `planner/` 1,787 lines.

Of the 3,579 lines, about 780 (22 %) hold "does not fit" logic. This is a guess from the line ranges in the list below. These lines are counted inside the targets above, mostly STOP and RUNNER.

DROP is 0: I found no file or block that the code alone shows as not needed.

### All "does not fit" cases

| # | Case | Where | One sentence |
| --- | --- | --- | --- |
| N1 | An answer adds a task to the task list | `accept.ts:138-142`; `measure.ts:197-204`; `final-check.ts:36-42`; `transitions.ts:104` | Reject at gate:accept and fix at gate:measure create `fix-<k>` and send the run to its implement; none of the four actions adds an item to each-task. |
| N2 | An answer runs task code before the line goes on | `limit.ts:100-109`, `:118-129`, `:175-190`, `:206-212`; `spec-change.ts:184-230`; `replan.ts:61-125`; `plan-approve.ts:271-287`; `plan-finish.ts:37-41`; `spec-approve.ts:146-151`; `answers.ts:234-241` | Raise the fuse, allow test changes, hand fix, defer, new verify, approve or restore a changed spec, replan, write the task list, store the approved spec, write `split.md`: each is code tied to one answer word. |
| N3 | The task list is rebuilt in the middle of each-task | `replan.ts:137-156`; `plan-finish.ts:29`, `:39` | A replan keeps done and deferred records, adds new sub-tasks, resets fix tasks not done, and picks the next step from where the run was. |
| N4 | The order of each-task is a rule | `steps-story.ts:73-79`; `task-cycle/defer.ts:135-136` | Next is the next plan sub-task, then the first fix task not done; a deferred sub-task is skipped by an answer. |
| N5 | A gate goes to another step before it asks | `accept.ts:116-118`; `plan-approve.ts:252` | gate:accept jumps to gate:measure or to gate:spec-approve by a computed condition, with no question. |
| N6 | A stop is checked before a step, not after one, and returns to that step | `spec-change.ts:236-240`; `plan-approve.ts:252`; `accept.ts:116`; `transitions.ts:116`, `:118`; `cleanup-off.ts:2-4`; `flows/runner/drive.ts:184-187` | The changed-spec stop opens at the entry of a step and stores `returnTo`; cleanup-off opens before the first step of a start or a resume. Not sure: it fits if `continue` means "go on at the step that was interrupted". |
| N7 | Two stops are open at once | `cleanup-off.ts:25-51` | Under `--answer` the first answer goes to cleanup-off and the next ones to the gate that was already waiting; the draft says one stop at a time. |
| N8 | The answer list depends on the state | `limit-card.ts:27-32`, `:52`, `:80-85`; `plan-approve.ts:152-156`, `:261-265`; `spec-approve.ts:81-92` | Defer and edit only for a story sub-task; allow only with titles on the card; approve is removed when a verify is refused; gate:spec-approve has two answer sets. |
| N9 | A program checks the answer's text and refuses it | `answers.ts:249-254`; `limit.ts:66-79`; `measure.ts:206-211`; `replan.ts:32-43`; `spec-change.ts:212-223`; `task-cycle/defer.ts:43-48`; `task-cycle/replace-verify.ts:29-41` | A stage id, a fuse number, a reason length, a required reason, a verify command: each has its own rule and its own refusal text. |
| N10 | A gate with several prompts whose free-text answers are data | `answers.ts:182-258` | gate:answers asks N questions, minor answers, a size and a stage id; the texts go to the spec step. |
| N11 | A gate with no answer | `spec-merge.ts:18-28` | gate:spec-merge waits until a file is on the base ref; each resume checks again. |
| N12 | A stop answers itself | `measure.ts:177-187`; `limit.ts:91-92`; `spec-approve.ts:114`, `:116` | A repeated red health keeps the earlier accept; a recorded deferral and an unfinished replan are finished on resume; a restored spec is approved again. |
| N13 | A card has a source; a changed source rebuilds the card and refuses a blind answer | `final-check.ts:24-33`; `accept.ts:93-106`, `:125-128`; `plan-approve.ts:197-202`, `:231-238`, `:256-260`; `spec-approve.ts:117-135`; `measure.ts:159-169`, `:190` | Each gate names what it decides on (tree hash, plan text and routes, spec blob); the draft's card has no source. |
| N14 | A gate record is taken back when the action after it fails | `plan-finish.ts:18-27`; `spec-change.ts:137-150` | A refused commit removes the record, restores the human decisions and sets the run to waiting. |
| N15 | The model of a role step is computed per task and attempt | `plan-helpers.ts:38-47`; `plan-approve.ts:127` | Retry route, risky route, or the tier × complexity cell; the draft's step has one fixed `model:`. |
| N16 | One step has two behaviours by a marker | `steps-plan.ts:94`, `:106`, `:70-77`; `spec-approve.ts:109` | The plan step in a replan; gate:spec-approve after a change. Both fit if they become two objects in the line file. |
| N17 | An answer can end the run as finished, not only as cancelled | `answers.ts:238-240`; `plan-finish.ts:31`; `transitions.ts:109`, `:121`, `:125` | Epic and a committed plan end the run as finished; the draft's `end` is used for cancel only. |
| N18 | A run that starts in the middle of the line | `from-plan.ts:72-80` | `--from-plan` fills by hand what scout, clarify, the gates and the plan step would have written. |
| N19 | A step whose failure lets the line go on (not sure) | `steps-scout.ts:226-241`, `:246-250` | A scout problem prints one line and the run goes to clarify; the draft names no such setting. |
| N20 | `redo-step` with or without a counted attempt, on the same or the retry model (not sure) | `limit.ts:111`, `:131`, `:145-146`, `:153`, `:169`, `:216-217`; `limit-card.ts:45-46` | A retry counts an attempt for attempts and tests-changed, and counts none for decision, test-conflict, refused-command, network and load; may be a flag on the answer. |
| N21 | A check command takes arguments from the run state (not sure) | `steps-story.ts:53`, `:89-92`; `measure.ts:56`; `plan-approve.ts:214`; `plan-helpers.ts:19` | `verify <ids not deferred>`, `trace <stage>`, `verify --dry <id>`: the draft's `run:` has no parameters. |

## 5. Data between steps

"grep" marks a reader or writer found by a search in a file that was not read in full.

### Files

| Name | Writer | Reader |
| --- | --- | --- |
| scout map `.claude/tmp/runs/<id>/scout.md` | scout `steps-scout.ts:231-232` | clarify `steps-story.ts:29`; spec `steps-spec.ts:67`; plan `steps-plan.ts:102` |
| `SPEC.md`, committed | spec `steps-spec.ts:106` | gate:spec-approve card `spec-approve.ts:40`; plan `steps-plan.ts:93`; gate:plan-approve card `plan-approve.ts:117`; task info `steps-story.ts:60` |
| review files `spec-findings.md`, `spec-excerpts.md` in the stage folder | spec `steps-spec.ts:99`, `:105` through `spec-findings.ts:70-79` | gate:spec-approve card `spec-approve.ts:50` |
| plan file `.claude/tmp/<stage>/subtasks.json` | plan `steps-plan.ts:127`; from-plan `from-plan.ts:86-92`; gate:limit `edit` `task-cycle/replace-verify.ts:90` | gate:plan-approve `plan-approve.ts:222-223`; task info `steps-story.ts:58`; commit `plan-commit.ts:55`; changed-spec card `spec-criteria.ts:45-55`; plan check `spec-change.ts:100-108` |
| tracked plan `docs/specs/<stage>/subtasks.json`, committed | `plan-commit.ts:61-63` | a later run: `from-plan.ts:65-66` |
| old plan copy `tasks.before-replan.json` | `replan.ts:46-55` | plan step in a replan `replan.ts:177-186`; removed at `replan.ts:154`, `from-plan.ts:89` |
| replan patch `replan-<n>-<task>.patch` | `replan.ts:112-117` | the human; named on the card `plan-approve.ts:144` |
| brief file `docs/tasks/<run-id>.md`, committed | brief step `steps-brief.ts:172-174` | `committedBrief` `steps-brief.ts:83-92` → gate:accept card `accept.ts:48-49`; implement, review (`task-cycle/steps-task.ts:35`, grep) |
| `split.md` in the run folder | gate:answers `answers.ts:150-151` | the human only |

### Run-file fields

| Name | Writer | Reader |
| --- | --- | --- |
| `run.proposal` (questions, size, stage id and title, split) | clarify `steps-story.ts:32`; from-plan `from-plan.ts:78` | gate:answers `answers.ts:166`; spec `steps-spec.ts:44`; plan `steps-plan.ts:100`; gate:spec-merge `spec-merge.ts:30` |
| `run.stagePrefill` | start `steps-story.ts:44` | gate:answers `answers.ts:170` |
| `run.answers` | gate:answers `answers.ts:235`, `:256` | spec prompt `steps-spec.ts:67` |
| `run.size` | gate:answers `answers.ts:236`, `:257` | spec budget `steps-spec.ts:67`; card `spec-approve.ts:46` |
| `run.stage` | gate:answers `answers.ts:258`; from-plan `from-plan.ts:75` | every later planner step and gate through `spec-helpers.ts:44-47`; trace `measure.ts:56` |
| `run.branch`, `run.createdBranches` | spec `steps-spec.ts:55`; gate:spec-merge `spec-merge.ts:32`; `spec-helpers.ts:65` | plan `steps-plan.ts:89`; brief `steps-brief.ts:139`; plan commit `plan-finish.ts:16`; cards `accept.ts:47`, `plan-approve.ts:145` |
| `run.specApproved` (blob id) | gate:spec-approve `spec-approve.ts:148`; `spec-change.ts:227`; `replan.ts:76`; from-plan `from-plan.ts:76` | changed-spec check `spec-change.ts:42-44`; plan read `plan-approve.ts:222`, `steps-story.ts:58`; replan `replan.ts:199` |
| `run.baseCommit` | `spec-approve.ts:149`; `spec-merge.ts:33`; `plan-commit.ts:69` | accept card diff `accept.ts:50`; changed test files `measure-tests.ts:48` |
| `run.humanDecisions` | role steps `steps-spec.ts:100`, `:112`; `steps-plan.ts:53`, `:128`; `steps-brief.ts:175`; `role-bounds.ts:152` | every card through `card.ts` `decisionFacts`; gate:limit keeps them as `asked` `limit.ts:115`; `recordGate` clears them (`common.ts`) |
| `run.tasks` (one record per task) | gate:plan-approve `plan-finish.ts:40`; replan `replan.ts:152`; fix task `final-check.ts:40`; from-plan `from-plan.ts:72` | task order `steps-story.ts:63-79`; accept card `accept.ts:41-61`; measure `measure.ts:130` |
| `run.estimateSec` | gate:plan-approve `plan-approve.ts:149` | time report (`adapters/env/timing.ts:110`, grep) |
| `run.replan` marker (from, before, task, patch, finished) | `replan.ts:82`, `:113-123` | `spec-approve.ts:114`; plan step `steps-plan.ts:94` through `replan.ts:192`; card `plan-approve.ts:143`, `:159`, `:173`; approve `plan-finish.ts:29`, `:39`; `replan.ts:137-156` |
| `run.returnTo` | `spec-change.ts:237`; `to-limit.ts`; `limit.ts:125`, `:179`, `:220` | `transitions.ts:116`, `:133`; `replan.ts:79`; cards `spec-approve.ts:69`, `limit.ts:24-25` |
| `run.limitReason` | `core/rules/to-limit.ts` (every step that stops) | gate:limit `limit.ts:26` and each branch |
| `run.refused` | `flows/runner/loop.ts:94` (grep) | gate:limit card `limit.ts:30-34` |
| `run.loadStop` | the load guard (`adapters/load/load-guard.ts:84`, grep) | gate:limit card `limit.ts:36-39` |
| `run.fuse` | gate:limit `limit.ts:106` | the call block (not read) |
| `run.handFix` | gate:limit `limit.ts:178`; `task-cycle/replace-verify.ts:87` | checks `task-cycle/checks.ts:157-160` (grep) |
| `run.measures` (source, final check, results) | gate:measure `measure.ts:170` | gate:accept `accept.ts:103-104`, `:109-112`; gate:measure `measure.ts:161` |
| `run.greenRuns`, `fullGreenCommit`, `fullGreenCmd`, `fullRed` | `measure-tests.ts:39`, `:98`, `:106-115`, `:144` | `measure-tests.ts:32`, `:64`, `:88`; base-check reads `greenRuns` (`measure.ts:174`, a comment) |
| `run.briefCommit` | brief step `steps-brief.ts:117`, `:122`, `:174` | `steps-brief.ts:84`, `:109`; implement and review (`task-cycle/steps-task.ts:35`, grep) |
| `run.card` (the kept card, its source and defaults) | `card.ts` `showCard` | every gate on resume: `accept.ts:95-97`; `answers.ts:169`; `plan-approve.ts:233-234`; `spec-approve.ts:122-123`; `measure.ts:168`; `cleanup-off.ts:56`, `:72` |

### Fields of one task record

| Name | Writer | Reader |
| --- | --- | --- |
| `attempts` | gate:limit `limit.ts:169`, `:216`; the task cycle (not read) | route `plan-helpers.ts:41`; card `limit.ts:43`, `accept.ts:56` |
| `keptRoute` | gate:limit `limit.ts:217`; `task-cycle/retry.ts:19` (grep) | route `plan-helpers.ts:41` |
| `humanAnswers` | gate:limit `limit.ts:86` | implement and review prompts (`task-cycle/implement.ts:146`, `task-cycle/review.ts:94`, grep) |
| `pendingChanges`, `conflictChanges` | checks (`task-cycle/checks.ts:174`, `:181`, grep) | gate:limit `limit.ts:46`, `:121-124`, `:208-209` |
| `allowedChanges` | gate:limit `limit.ts:123`, `:208` | checks (`blocks/check/task-changes.ts:15`, `:32`, grep); accept card (`task-cycle/accept-card.ts:58`, grep) |
| `deferred` | gate:limit `defer` `task-cycle/defer.ts:167` | `limit.ts:91`; `steps-story.ts:77`; `accept.ts:55`; `spec-criteria.ts:64-65`; `replan.ts:128` |
| `verifyChanges` | gate:limit `edit` `task-cycle/replace-verify.ts:86` | card `limit.ts:50` |
| `lastFeedback` | fix task `final-check.ts:39`; the task cycle (not read) | card `limit.ts:44`; replan keeps it `replan.ts:151` |
| `taskBase`, `leftHead` | implement (`task-cycle/implement.ts:49`, `:142`, `:153`, grep); `spec-change.ts:170-172`; `replan.ts:120` | `replan.ts:81`, `:107`; `task-cycle/defer.ts:120`, `:158` |
| `commit` | the task cycle (not read) | `accept.ts:41`, `:56`; `measure.ts:130`; `plan-approve.ts:179`; `spec-criteria.ts:64` |

### Gate records (`run.gates`) that a later step reads

| Record | Writer | Reader |
| --- | --- | --- |
| gate:spec-approve `reject` (comment, head) | `spec-approve.ts:159` | spec prompt through `common.ts` `humanFeedback`, `steps-spec.ts:68`; `steps-spec.ts:60`, `:97`; card `spec-approve.ts:72-73` |
| gate:plan-approve `reject` (comment, plan hash, refusals) | `plan-approve.ts:277-280` | plan step `steps-plan.ts:29-32`, `:45-47`, `:101`, `:105` |
| gate:limit `retry` for decision (comment, asked) | `limit.ts:115` | spec, plan and brief prompts through `humanFeedback`: `steps-spec.ts:68`; `steps-plan.ts:108`; `steps-brief.ts:63` |
| gate:accept `reject` and gate:measure `fix` (comment) | `accept.ts:141`; `measure.ts:200` | the fix task's text through `common.ts` `fixComment`, `steps-story.ts:50` |
| gate:measure `accept` (reason) | `measure.ts:212`, `:182` | accept card `accept.ts:75-76`; repeated accept `measure.ts:143-155` |
| gate:spec-approve `replan` (count) | `replan.ts:74-75` | patch name `replan.ts:92` |
| gate:limit `replace-verify` (command) | `task-cycle/replace-verify.ts:85` | finish after a kill `task-cycle/replace-verify.ts:60-67` |

## 6. Not read, and not decided

Read in full: the 25 files of the two folders; `.claude/tmp/line-settings-draft.md`; `docs/architecture.md` lines 1 to 282 (§1 to §3).

Read in full as imports: `src/run/blocks/gate/card.ts`, `src/run/blocks/gate/common.ts`, `src/run/blocks/role/role-bounds.ts`, `src/run/core/rules/transitions.ts`, `src/run/core/rules/to-limit.ts`, `src/run/flows/task-cycle/defer.ts`, `src/run/flows/task-cycle/replace-verify.ts`.

Read only in part (search hits, or one range): `src/run/flows/runner/drive.ts` (lines 150 to 260), `src/run/flows/runner/loop.ts`, `src/run/flows/task-cycle/implement.ts`, `checks.ts`, `review.ts`, `retry.ts`, `accept-card.ts`, `steps-task.ts`, `src/run/core/config/lists.ts`.

Not read: `src/run/blocks/check/*`, `src/run/blocks/role/call.ts` (`judgeCall`, `oneCall`), `src/run/adapters/run/plan-file.ts` (the rules of a valid plan), `src/run/adapters/prompts/*`, `src/run/core/rules/brief.ts`, `src/run/adapters/git/*`, any test, `docs/architecture.md` §4 and §5, the ADRs.

Not decided:

- The line counts per target are estimates. A file's split is by line ranges, by eye.
- DROP: none found. Not sure whether the spec flow `merge` (gate:spec-merge, `spec/<stage>` branches) is still used; the code alone does not say.
- Who finds `review-loop`, `network` and `blocked`: taken from one search hit each, not from reading the files.
- How a cancel reaches gate:spec-merge: the gate takes no answer.
- Whether `continue` in the draft means "the next step" or "go on at the step the stop interrupted". N6 depends on it.
- Whether a reject at a gate is `redo-step` or "go to another step". It depends on whether a gate belongs to the step before it.
- N19, N20 and N21 may be settings and not a fourth kind of object. They are marked "not sure".
- Whether the retry inside `judgeCall` (schema miss) is a third retry level: not read.
