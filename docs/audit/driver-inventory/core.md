# Inventory: `src/run/core/` against the line file design

Date: 2026-12-15. Branch `release/0.6.15`. HEAD was `1ded9975` at the start and `18b28f7a` at the end; the commit
between them changed only files under `docs/` (no file in `src/`, not `docs/architecture.md`). It added
`docs/line-settings.md` (120 lines), which I did not read; I read the draft in `.claude/tmp/`.
Read-only work; this file is the only file written.

Read fully: all 41 `.ts` files of `src/run/core/` (3,567 lines by `wc -l`), `.claude/tmp/line-settings-draft.md`
(119 lines), `docs/architecture.md` §1 to §3 (lines 1 to 280).

How to read the references:

- In section 1, `:93` means line 93 of the file in the same row. Other references give the file name.
- "draft" means `.claude/tmp/line-settings-draft.md`.
- Line counts per target are rough. I split each file by reading it, not by a tool. Each split sums to the file's
  `wc -l` number.
- "Who writes" and "Who reads" in section 3 come from `grep` over `src/`, not from a full read of those files.

Targets: `RUNNER` (generic engine duty), `STEP`, `STOP`, `BRICK` (reusable as it is), `DATA` (becomes settings in the
line file), `DROP`, `OTHER`.

## 1. Files

### `config/` (10 files, 706 lines)

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `allow-list.ts` | 132 | Calls `.claude/bin/allowed` for one command; checks all config commands at the start. | BRICK 92 (`checkAllowed`, `allowedList`, `cleanCommand`, `listSource`, :1-90); RUNNER 40 (`requireAllowedAtStart`, :92-132) | The matcher is the script, 10 s limit, no shell :17-18, :29-42. Exit 0 allowed, 1 refused with a `refused: ` line, else failed :51-59. A shown command is cut to 500 characters :76-79. The driver's own commands `.claude/bin/verify subtask-1` and `.claude/bin/trace --terms x` are checked in story and plan mode only :93, :118. `commands.full` is checked in story and plan mode only :114. `{file}` and `{files}` are filled with `'./f'` :96, :117. | The start check refuses the run with exit 1, before the run file exists, with no card :99-103, :119-131. A stop writes a card and can resume. This is neither. |
| `command.ts` | 111 | Finds the command name for hints; refuses a harness older than the floor. | OTHER 81 (`commandName`, :17-81); RUNNER 30 (`requireHarness`, :83-111) | `HARNESS_FLOOR = "0.6.0"` :15. The name is `node bin/cli.mjs` when the running script is the project's own (defect 137) :50-66. The harness version is read from `.claude/.harness.json → templateVersion` :99-100. | `requireHarness` is a refusal before any step, exit 1, no card :95-110. |
| `config.ts` | 266 | Reads `.claude/gates.json`, fills defaults, refuses bad values. | BRICK 210 (the reader and its checks); DATA 20 (`DEFAULTS`, default fuse, :12-30); OTHER 36 (`readLanguage`, :238-266) | Defaults :12-27. Default fuse `{calls: 40}` :30. Fuse is `{calls}`, `{usd}` or `"off"` :38-46. `reviewSkip` must be exactly `{paths, maxLines}` :58-79. `loadResume` must be below `maxLoad`; `loadWarn` not above `maxLoad` :89-100. For `awakeAtGateMin`, 0 means 12 hours; for `checkSilentMin`, 0 means off :102-113. The old key `quickReviewLines` is read when the new key is absent :123-126. Routing is checked after all other keys :186, :223-229. Glossary default `docs/GLOSSARY.md` :217. `readSpecFlow` is read before every step :231-236. Language never refuses :247-248. | — |
| `gates-raw.ts` | 15 | The one raw read of `gates.json`; never throws. | BRICK 15 | The path is `.claude/gates.json` :9. | — |
| `lists.ts` | 65 | Constant lists: limit kinds, sizes, roles, modes, role enums, step names, brief limits. | DATA 30 (`DEFER_LIMITS`, `ROLES`, `RUN_MODES`, `TASK_STEPS`, `STEP_KINDS`); STEP 30 (`SIZES`, role enums, brief limits); OTHER 5 (`AWAKE_OVERLAP_MS`) | A task can be deferred or get a new verify only for `attempts`, `blocked`, `review-loop` :4. Sizes task, story, epic :8. Six roles :12. Three run modes :16. Implement statuses DONE, BLOCKED, TEST_CONFLICT :25. Five task steps :33. Seventeen step names in a closed list :37-51. A brief names at most 20 files :55, a goal of at most 200 characters :58. Nine kinds of "new thing" :61. Keep-awake overlap 5000 ms :65. | — |
| `modes.ts` | 5 | Says which modes run the planner. | DROP 5. A mode becomes a cycle in the line file; the cycle's list says if it has planner steps. | `story` and `plan` run the planner :5. | — |
| `plan-path.ts` | 17 | Gives the path of a story's plan file. | STEP 17 (the plan step's data) | Plans live in `.claude/tmp/<stage>` :5. The file is `subtasks.json` :7. The old name `tasks.json` is read when the new file is absent, never renamed :9, :13-17. | Not sure. The plan file is the list the task loop runs over. The draft's `each-task` does not say where its list comes from (draft:50, draft:98). |
| `routing.ts` | 21 | Builds the 9 routing cell names and parses one. | STEP 21 (model choice of a role step) | A cell is tier × complexity, 9 cells :11, :14-21. | The model of a step is not one fixed value. See case F3 in section 5. |
| `spec-flow.ts` | 34 | Names the two spec flows; refuses a run whose flow changed. | DATA 23; DROP 11 (`requireSameFlow`, :24-34), not sure | Flow `merge`: the spec is on `spec/<stage>`, a merge approves it. Flow `branch`: gate:spec-approve approves it :4-5. Default `merge` :15. A run keeps the flow it started with; checked on resume and before every step :24-33. The shell copy in `gates-lib.sh` is held equal by a test :3. | `requireSameFlow` is a refusal with exit 1 and no card :28-33. The draft replaces it with a copy of the line file per run (draft:108-109). |
| `targets.ts` | 40 | Reads `driverTargets` (report targets) with ranges. | OTHER 40 (reports, not the runner) | Shares are 0..1, attempts ≥ 1, cost ≥ 0, work minutes > 0 :9-18. A bad value gives the default and a warning; it never refuses :21-22. | — |

### `rules/` (17 files, 1,589 lines)

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `ac-titles.ts` | 287 | Finds changed tests that pin a criterion, from a diff of one test file. | BRICK 287 (a check program for a stop) | A test pins a criterion if its title names `AC-n` or `AC_n` :2-3, :24. A change is a removed or changed title, or a removed or changed expect or assert :3-4. Fixtures and comments are not a change :4. The file extension picks the language: js, py, bats, ruby :10-22. An unknown extension is read as JS :245. A moved or re-indented test is no change; a new assertion is no change :265-267. | — |
| `brief.ts` | 138 | Checks the task brief's content; writes and reads the brief file. | STEP 138 (the brief step) | A text field is one line and holds no backtick, pipe, `<` or `>` :17-22. A path is not absolute, has no `..`, is not under `.git/` or `.claude/` :25-32. Goal at most 200 characters :49. 1 to 20 files :50-51. No file twice :56-57. Verify must pass the allow list and must be able to fail :65-70. The file format :75-100, :102-105. A file must read back equal to what the driver writes :137. | — |
| `call-result.ts` | 95 | Classifies how one Claude call ended. | BRICK 95 (part of `uses: role`) | A denial line is at most 120 characters :9, :13-25. A network failure is `API Error:` plus a connection word, at 1 turn or less :27-33, :66-68. An error at 0 turns is `infra` :69-72. The subtype map :73-94. In the stats `turns` is `max-turns`; `timeout`, `aborted`, `quiet` are `killed` :39-50. | — |
| `errors.ts` | 10 | The error class with the process exit code. | RUNNER 10 | Exit codes 1 and 3 only :5. | — |
| `finding-text.ts` | 12 | Cleans the text of a spec finding. | STEP 12 (the spec step) | Drops control characters, folds whitespace :7-11. | — |
| `fuse-text.ts` | 9 | Gives the text of a fuse. | STOP 9 (the budget stop's card text) | `off`, `calls n`, `usd n` :6-9. | — |
| `listed-changes.ts` | 53 | Parses the test changes the implementer lists; builds review prompt lines. | STEP 53 | `testChanges` is `{test, reason}[]`, both non-empty :27-36. The review is told when a human replaced the verify at gate:limit :43. The review is told to check each listed change; a change the task does not order is a critical finding; a listed test covers its whole file :47. | Data between steps: the implement output and a gate:limit answer feed the review prompt :39-52. The draft has no design for this yet (draft:98, draft:118-119). |
| `role-schemas.ts` | 207 | Holds the JSON schemas of the six role outputs. | STEP 207 (the output contract of each role step) | Clarify: at most 5 questions :25, at most 10 minor :34. Spec: `fullPasses` 0..3 :71. Plan task fields :99; `passes` must be false :108. The brief is inside the plan schema :113-137. Scout has no item limit :140. `conflict` goes only with TEST_CONFLICT :160-166. Seven commit types :12-14. Review verdicts :189-191. | — |
| `schemas-parse.ts` | 150 | Parses each role output into a typed value. | STEP 150 | The plan role has two contracts by mode: a task run needs `brief` and empty `tasks`; story and plan refuse `brief` :99-113. Minor questions become one line :53. | — (two steps in the new design: `brief` and `plan`, as in draft:48-49) |
| `schemas.ts` | 275 | Validates role outputs by hand; counts blocking review results. | STEP 275 | Clarify limits :158-174; an epic needs `split` :173. TEST_CONFLICT needs `conflict`, and only it :183-185. Findings need `fullPasses` of at least 1 :230. Blocking count = critical findings + spec fail + quality fail + "verify does not prove"; the last is ignored when the task has no criteria :260-271. | — |
| `task-ids.ts` | 30 | Names the driver's own tasks; says when a task is done. | RUNNER 12 (done rule, :21-27); STEP 18 (ids) | The one task of a task run is `task-1` :7. A fix task is `fix-<k>` :13. Old ids `Q1`, `F<k>` are still read :8-10, :16. A commit value `"empty"` means done but is not a commit :21-27. A plan sub-task cannot use a reserved id :30. | Fix tasks exist because gate:accept `reject` adds a new item to the task list during the run. See case F2. |
| `task-step.ts` | 13 | Parses `<step>:<task id>`. | DROP 13 (the position format; not sure, the runner needs some position format) | The position of a task step is the step name plus the task id :4-12. | — |
| `test-timeouts.ts` | 40 | Says if a red vitest run is red only by test timeouts. | BRICK 40 (a check helper; vitest only) | Reads the vitest `Failed Tests N` section :7-13. In doubt the answer is no :3, :17, :37. | — |
| `time.ts` | 25 | Sums work time and wait time from the step times. | RUNNER 25 | A step whose name starts with `gate:` is wait time :7, :19. | — |
| `to-limit.ts` | 12 | Records why a stop fired and where to return. | RUNNER 12 (raising a stop) | Reason `fuse` gives the event `fuse`; every other reason gives `limit` :11. | — |
| `transitions.ts` | 217 | The table `(step, event) → next` and its lookup. | DATA 51 (the table, :86-136); DROP 166 (event types, targets, `parseNext`, `taskNext`, `transition`) | See section 2. | See section 2. |
| `unplanned.ts` | 16 | Lists added files the brief does not name. | BRICK 16 (a check program for a stop) | A changed or deleted brief file is unplanned too :8-9, :14. | — |

### `run-file/` (7 files, 768 lines)

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `run-file-changes.ts` | 20 | Validates a task's test change lists. | STOP 20 (state of the tests-changed stop) | Five lists: allowed, pending, listed, passed, conflict :8, :14-18. | — |
| `run-file-fields.ts` | 72 | Field checks for run file validation. | BRICK 42 (`oneOf`, `str`, `int`, `arr`, `isoTime`, `gitId`, …); DROP 30 (`LIMITS`, `next`) | Ten limit reasons in a closed list :17. A task id is `[A-Za-z0-9._-]+` :18. `next` accepts only the 17 step names :19-45. A git id is 40 or 64 hex characters :69-72. | — |
| `run-file-load.ts` | 18 | Validates the load guard fields. | STOP 18 (state of the load stop) | A load value is a finite number, 0 or more :6-8. | — |
| `run-file-measure.ts` | 51 | Validates the fields gate:measure writes. | STEP 51 (state of the measure step and of the check cache) | `greenTree` and `greenTestCmd` are read but no longer written :23-25. | — |
| `run-file-records.ts` | 259 | Validates the records inside a run file. | RUNNER 110 (gate record, card, step time, env, cleanup); STEP 95 (check, verify change, answer, measures, quiet stop, cell); STOP 30 (deferred, replan, refused); DATA 24 (gate names and answer words, :117-126) | Answer source: `by` is chat or human, `ground` is policy or human :47-48. A defer reason is 1 to 200 characters :64. Eight card gates :117. Answer words by letter and gate :120-126. At spec-approve, `r` is `reject` in the first prompt and `restore` in the "again" prompt; `p` is `replan` there only :128-140. Four measure names :189. A cleanup record has count > 0 and at most 20 killed entries :242, :247. Only a task run may hold a cell :256-259. | A card can hold more than one prompt, and an answer can be followed by text or a number :142-160 (`types.ts:143-157`, `types.ts:171`). The draft says one question and a one-word answer (draft:20, draft:59). See case F5. |
| `run-file.ts` | 128 | Builds a checked `RunFile` from parsed JSON. | RUNNER 60; STEP 68 (the task record and task-specific fields) | Old mode words are mapped: quick → task, task → story :36, :72. The word set marker is `names: "jira"` :34. A run file without `specFlow` reads as `merge` :78. Many fields are optional so that old run files load :45-62, :97-126. | — |
| `store.ts` | 220 | Reads and writes run files; holds the run lock. | RUNNER 220 (usable as it is) | Run id is `r-<yyyymmdd>-<hhmmss>` in local time :25-34. Run folder is `.claude/tmp/runs/<id>` :32, :44-47. The write is temp file then rename :92-98. One lock per project folder :49. Lock create by hard link :114-133. Lock takeover by rename, compare, create :135-169. Six lock states :15, :209-220. | — |

### `types/` (7 files, 504 lines)

| File | Lines | What it does | Target | Task knowledge inside | Does not fit |
| --- | --- | --- | --- | --- | --- |
| `types-call.ts` | 15 | The outcome type of one Claude call. | BRICK 15 (role brick) | Nine outcome kinds :3-15. After a `network` outcome the engine waits and calls again :6. A `quiet` call was stopped for silence :8. | Not sure. "Wait and call again" is a retry inside one step, not the cycle's retry :6. It fits if it stays inside the role brick. |
| `types-load.ts` | 20 | Load guard types. | STOP 10 (`LoadStop`); DATA 10 (`LoadSettings`) | Above `maxLoad` before a step the driver cleans up and waits; it waits until the load is below `loadResume` :16-19. The stop record holds the seconds waited :9. | The load check runs before a step and first waits without a human :16-19. See case F6. |
| `types-measure.ts` | 30 | Measurement types. | STEP 30 (the measure step) | Four measurements: tests, full, health, trace :5. A result can be reused from the last green check on the same tree :15-18, or covered by another command :19-20. The measure source is HEAD plus a hash of uncommitted changes outside `.claude/tmp` :25-26. | — |
| `types-modules.ts` | 118 | Types of the run config, routing, env, spec output, cleanup, processes. | DATA 55 (`Fuse`, `RunConfig`, `SpecFlow`, `Routing`, :8-56); STEP 18 (`SpecOutput`, `SpecReviewFinding`); BRICK 45 (`RunEnv`, cleanup record, process entry, own set) | Attempts are shared by every kind of failure :25-26. `reviewSkip` is paths plus a line limit :29-30. `commands.generate` runs after each implement call :32. Test files are frozen at a task's base :34-35. Routing has 9 cells plus `retry`, `risky`, `scout` :56. Spec review makes 0..3 full passes :72-73. Five cleanup moments: call, check, end, resume, load :87. | Routing :56. See case F3. |
| `types-replan.ts` | 17 | The replan marker of a run. | OTHER 17 | The marker is set at `p` on gate:spec-approve and removed when gate:plan-approve approves the new plan :4. It holds the step the run was at, the old spec blob, the open sub-task, a patch path :6-16. | The replan is a jump out of the task loop to the plan step and back with a new list. See case F1. |
| `types-steps.ts` | 22 | The closed list of step names as a type. | DROP 22 (names come from the line file) | 12 fixed names and 5 names that carry a task id :5-22. | — |
| `types.ts` | 282 | The run file type and its records. | RUNNER 110 (status, gate record, card, step time, generic run fields); STEP 120 (check result, task record, task-specific run fields); STOP 52 (limit reasons, deferred, verify change, stop data) | See section 3. Ten limit reasons :36. A check can be red then green on one rerun :42-43. `StepTime` has a name `measure` that is never a position :180. Eight card gates :159, but only seven gate positions (`types-steps.ts:8-17`): `cleanup-off` has a card and no position. | Cases F1 to F8 in section 5 cite this file. |

## 2. The transition table

Source: `src/run/core/rules/transitions.ts`. The file declares 36 event types (:16-53) and 40 table rows (:86-136).
One event type, `no-input`, has no row (:38). Three event types have rows with different meanings: `limit` (3 rows),
`reject` (3 rows), `approve` (2 rows).

Groups used in the last column:

- **order**: plain order of a cycle (the next step in the list).
- **retry**: retry of a cycle.
- **stop**: a stop with its answers (the stop fires, or the answer resumes).
- **gate**: a gate answer.
- **loop**: a loop over tasks.
- **does not fit**, with the reason.

| # | Event | From step → to step | What it means | In the new design |
| --- | --- | --- | --- | --- |
| 1 | `green` | base-check → implement:‹first task› (:88) | The tests are green before any change. | order. It is the entry into the task loop. |
| 2 | `brief` | base-check → plan (:90) | Task run only: the plan step writes the task brief. | order. The same step has two followers by mode (rows 1 and 2), so two cycles. |
| 3 | `briefed` | plan → implement:task-1 (:91) | Task run: the brief is valid and committed. | order |
| 4 | `done` | implement → checks:‹same› (:92) | The implementer said DONE. | order |
| 5 | `review` | checks → review:‹same› (:93) | Checks are green and a review is needed. | order |
| 6 | `commit` | checks, related → commit:‹same› (:94) | No review left and no related check, or the related check is green. | order. From checks it is order with two skipped steps (`skip-when`). |
| 7 | `pass` | review → commit:‹same› (:95) | The review does not block; no related check to run. | order, with `related` skipped (`skip-when`). |
| 8 | `related` | checks, review → related:‹same› (:97) | `commands.related` has files to run. | order. From checks it is order with `review` skipped. |
| 9 | `committed` | commit → implement:‹next task› (:98) | The commit is made (or the diff is empty); a task follows. | loop |
| 10 | `committed-last` | commit → gate:measure (:100) | The commit is made and no task follows. | loop (the loop ends; the next step of the outer list runs). |
| 11 | `measured` | gate:measure → gate:accept (:101) | Every measurement is green or skipped. | order. gate:measure stops only when red (`docs/architecture.md:65`); that is a stop (answers `fix`, `accept`: `run-file-records.ts:123`). |
| 12 | `remeasure` | gate:accept → gate:measure (:102) | The measure source changed, or measures are missing. | does not fit. The run steps back one step with no human answer. The event also carries `unseen`: the waiting answer is kept and the next gate refuses it (:59-60). Not sure: a retry of a small cycle `[measure, gate:accept]` may cover it. |
| 13 | `accept` | gate:accept → finished (:103) | The human accepts. | gate (`continue`; the list ends). |
| 14 | `reject` | gate:accept, gate:measure → implement:‹new fix task› (:104) | The human rejects; the driver adds a fix task. | does not fit. The answer adds a new item to the task list and enters the task cycle again. Draft answers are `continue`, `redo-step`, `end` (draft:59-60). |
| 15 | `reject` | gate:spec-approve → spec (:115) | The human rejects the spec. | gate (`redo-step` with the answer as feedback). |
| 16 | `reject` | gate:plan-approve → plan (:123) | The human rejects the plan. | gate (`redo-step` with the answer as feedback). |
| 17 | `scouted` | scout → clarify (:106) | The scout map is written or was there. | order |
| 18 | `clarified` | clarify → gate:answers (:107) | Clarify output is valid and stored. | order |
| 19 | `answered` | gate:answers → spec (:108) | Size task or story and a valid stage id are confirmed. | gate (`continue`). The card holds several questions; see case F5. |
| 20 | `epic` | gate:answers → finished (:109) | Size epic is confirmed; `split.md` is written. | gate (`end`). The status is `finished`, not `cancelled` (:196-198). |
| 21 | `spec-done` | spec → gate:spec-merge (:110) | Flow `merge`: SPEC.md is committed on `spec/<stage>`. | order |
| 22 | `spec-committed` | spec → gate:spec-approve (:113) | Flow `branch`: SPEC.md is committed on the run's branch. | order. Rows 21 and 22 are two followers of one step by `specFlow`, so two cycles or `skip-when`. |
| 23 | `merged` | gate:spec-merge → plan (:111) | The spec is on the base ref; the work branch is created. | gate (`continue`) |
| 24 | `approve` | gate:spec-approve → plan (:114) | The human approves the spec. | gate (`continue`) |
| 25 | `approve` | gate:plan-approve → base-check (:120) | The human approves the plan. | gate (`continue`) |
| 26 | `planned` | plan → gate:plan-approve (:119) | A valid plan in bounds. | order |
| 27 | `plan-committed` | gate:plan-approve → finished (:121) | Plan mode: the spec and the plan are committed; the run ends. | gate (`continue`; the `plan` cycle's list ends here). |
| 28 | `spec-changed` | implement, gate:plan-approve, gate:accept → gate:spec-approve (:118) | The spec changed since its approval; the handler set `returnTo`. | stop. It fires on entry to a step, not after a step. See case F6. |
| 29 | `reapproved` | gate:spec-approve → ‹returnTo› (:116) | The changed spec is approved again. | stop (answer `continue`: back where the run was). |
| 30 | `replan` | gate:spec-approve → plan (:117) | `p`: the changed spec is approved and the replan marker is set. | does not fit. The answer jumps from inside the task loop to the plan step. See case F1. |
| 31 | `replanned` | gate:plan-approve → implement:‹first new sub-task› (:122) | A replanned plan is approved. | does not fit. The same gate has two `continue` targets (rows 25 and 31); the marker picks one. It skips base-check. See case F1. |
| 32 | `cancel` | any gate → cancelled (:125) | The human cancels. | gate (`end`) |
| 33 | `retry` | any task step → implement:‹same› (:126) | A failed attempt with attempts left. | retry |
| 34 | `limit` | any task step → gate:limit (:127) | Attempts used, BLOCKED, TEST_CONFLICT, review loop, a decision, changed tests. | stop |
| 35 | `limit` | spec, plan → gate:limit (:129) | A planner step stops for the human (AC-57). `types.ts:120-121` names the case: the role asked a decision. Other causes: not sure. | stop |
| 36 | `limit` | base-check, gate:measure, gate:accept → gate:limit (:132) | A check command is refused by the allow list. | stop. Here a gate raises a stop while it runs a check. It fits if `measure` is a step, as in draft:48-50. |
| 37 | `fuse` | any role step → gate:limit (:128) | The fuse is reached before a call. | stop (the `budget` stop of draft:35-37). |
| 38 | `resume` | gate:limit → ‹returnTo› (:133) | Retry, or raise the fuse. | stop (answer). The target is `returnTo`, which the handler set; it is not always the step that stopped. See case F4. |
| 39 | `deferred` | gate:limit → implement:‹next task› (:134) | `d <reason>`: the task is deferred; a task follows. | does not fit. The answer leaves this item unfinished and moves to the next item. That is none of `continue`, `redo-step`, `end`. |
| 40 | `deferred-last` | gate:limit → gate:measure (:135) | `d <reason>`: the task is deferred; no task follows. | does not fit. Same as row 39, at the end of the loop. |
| 41 | `no-input` | no row (:38) | A gate has no input; the loop sets `waiting` and exits with code 3. | A runner duty (wait at a card, draft:57-58). Not an order rule. |

### Counts

By table row (40 rows):

| Group | Rows | Row numbers |
| --- | --- | --- |
| order | 14 | 1-8, 11, 17, 18, 21, 22, 26 |
| retry | 1 | 33 |
| stop | 7 | 28, 29, 34-38 |
| gate | 10 | 13, 15, 16, 19, 20, 23-25, 27, 32 |
| loop | 2 | 9, 10 |
| does not fit | 6 | 12, 14, 30, 31, 39, 40 |

By event type (36 types):

| Group | Types | Event types |
| --- | --- | --- |
| order | 14 | `green`, `brief`, `briefed`, `done`, `review`, `commit`, `pass`, `related`, `measured`, `scouted`, `clarified`, `spec-done`, `spec-committed`, `planned` |
| retry | 1 | `retry` |
| stop | 5 | `limit`, `fuse`, `spec-changed`, `resume`, `reapproved` |
| gate | 7 | `accept`, `cancel`, `answered`, `epic`, `merged`, `approve`, `plan-committed` |
| loop | 2 | `committed`, `committed-last` |
| does not fit | 5 | `remeasure`, `replan`, `replanned`, `deferred`, `deferred-last` |
| mixed | 1 | `reject`: 2 rows are a gate answer, 1 row does not fit |
| not in the table | 1 | `no-input` (runner duty) |

Other facts of the table:

- Of the 14 "order" types, 3 exist only because a step is skipped: `commit` from checks, `pass`, `related` from
  checks (:94-97).
- The targets `implement:<event>` and `<returnTo>` take their value from outside the table: the handler gives the
  task id in the event (:57-58, :202-203) or sets `returnTo` in the run file (:199-201).
- `finished` and `cancelled` are run statuses, not steps; `next` stays where it was (:196-198).
- An unknown pair throws; the code treats it as an engine bug (:190).
- The event `limit` hides 10 reasons (`types.ts:36`): `attempts`, `blocked`, `review-loop`, `fuse`, `decision`,
  `test-conflict`, `tests-changed`, `refused-command`, `network`, `load`. In the new design each is one stop. The
  table does not show them, so their answers are not in section 2. The answer words of gate:limit are `allow`,
  `retry`, `limit` (raise), `fixed`, `defer`, `edit` (`run-file-records.ts:125`).

## 3. The run state

Source: `RunFile` in `src/run/core/types/types.ts:195-276`, checked by `toRunFile`
(`src/run/core/run-file/run-file.ts:67-128`). The run is created in `src/run/flows/runner/index.ts:62-94`.
Paths in "Who writes" and "Who reads" are under `src/run/`. They come from `grep`; "many" means I did not list them.

### Top-level fields (47)

| Field | What it holds | Who writes | Who reads | Generic or task-specific |
| --- | --- | --- | --- | --- |
| `id` | Run id `r-<date>-<time>`. | created at start | many | generic |
| `names` | The word set marker `"jira"`; not in the type. | `core/run-file/store.ts:96` | `core/run-file/run-file.ts:72` | generic (format version) |
| `description` | The request text. | created at start | many | generic |
| `mode` | `task`, `story` or `plan`. | created at start | many | generic as "which cycle runs"; the three values are task-specific |
| `specFlow` | `merge` or `branch`, copied from gates.json at start. | created at start (`index.ts:66`) | `flows/gates`, `flows/planner`, `flows/runner` | task-specific |
| `specApproved` | Git blob id of the approved spec, or null. | `flows/gates/spec-approve.ts`, `flows/planner/spec-change.ts`, `replan.ts` | `flows/gates`, `flows/planner`, `flows/runner`, `adapters/run` | task-specific |
| `status` | `running`, `waiting`, `finished`, `cancelled`. | `flows/runner/loop.ts`, `resume.ts`, `end-run.ts`, `drive.ts`, `cancel.ts`; `flows/gates/cleanup-off.ts`, `plan-finish.ts`; `flows/planner/spec-change.ts` | many | generic |
| `next` | The step the run is at. | `flows/runner/loop.ts` | many | generic |
| `returnTo` | The step a stop returns to, or null. | `core/rules/to-limit.ts:10`; `flows/gates/limit.ts`; `flows/runner/loop.ts`; `flows/planner/spec-change.ts`; `flows/task-cycle/replace-verify.ts` | `flows/gates`, `flows/planner`, `flows/runner`, `flows/task-cycle`, `adapters/run` | generic |
| `limitReason` | Why gate:limit is open, or null. | `core/rules/to-limit.ts:9`; `flows/runner/loop.ts` | `flows/gates`, `flows/runner`, `flows/task-cycle`, `reports/stats` | generic as "which stop fired"; the 10 values are task-specific |
| `proposal` | Clarify output (questions, size, stage, split), unchecked JSON. | `flows/planner/steps-story.ts` | `flows/planner` | task-specific (output of one step, read by a later gate) |
| `stage` | The confirmed stage id, or null. | `flows/gates/answers.ts` | many | task-specific |
| `stagePrefill` | `--stage`: the id gate:answers proposes. | created at start (`index.ts:74`) | `flows/gates/answers.ts:170` | task-specific |
| `size` | `task`, `story`, `epic`, or null. | `flows/gates/answers.ts` | `flows/gates`, `flows/planner`, `reports/metrics` | task-specific |
| `branch` | The run's git branch. | start; `flows/planner/steps-spec.ts`; `flows/gates/spec-merge.ts` | `flows/gates`, `flows/planner`, `flows/runner`, `flows/task-cycle` | task-specific (git) |
| `baseCommit` | The commit the run's diff starts at, or null. | start; `flows/planner/plan-commit.ts`; `flows/gates/spec-merge.ts`, `spec-approve.ts` | `flows/gates`, `flows/planner`, `flows/runner` | task-specific (git) |
| `tasks` | One record per task, sub-task or fix. | start; `flows/gates/plan-finish.ts`, `final-check.ts`; `flows/planner/replan.ts` | many | generic as "the items of the loop"; most fields inside are task-specific (next table) |
| `createdBranches` | Branches this run created. | `flows/runner/index.ts`, `resume.ts`; `flows/planner/spec-helpers.ts` | `flows/planner`, `flows/runner` | task-specific (git) |
| `gates` | Every gate answer: gate, time, decision, comment, who answered. | `blocks/gate/common.ts`; `flows/gates/cleanup-off.ts` | many | generic |
| `answers` | The answers to the clarify questions. | `flows/gates/answers.ts` | not sure | task-specific |
| `humanDecisions` | Lines a role or a gate left for the human. | `blocks/role/call.ts`, `role-bounds.ts`; `blocks/gate/common.ts`; several `flows/planner`, `flows/gates`, `flows/task-cycle` files | `blocks/gate`, `blocks/role`, `flows/gates`, `flows/planner`, `flows/task-cycle` | task-specific |
| `costUsd` | Dollars spent on calls with a known cost. | `blocks/role/call-attempt.ts` | `blocks/gate`, `blocks/role`, `flows/gates`, `flows/runner`, `reports` | generic |
| `costUnknownCalls` | Calls with an unknown cost. | `blocks/role/call-attempt.ts` | same as `costUsd` | generic |
| `calls` | Number of Claude calls. | `blocks/role/call-attempt.ts` | many | generic |
| `fuse` | The budget of this run; a gate answer can raise it. | start (`index.ts:91`); `flows/gates/limit.ts` | `blocks/gate`, `blocks/role`, `flows/gates`, `flows/runner` | generic |
| `card` | The card of the gate the run waits at, or null. | `blocks/gate/card.ts`; `flows/runner/loop.ts`, `drive.ts`; `flows/gates/cleanup-off.ts` | `blocks/gate`, `flows/gates`, `flows/runner` | generic |
| `steps` | Start and end time of every step, with the highest load. | `adapters/env/timing.ts`; `flows/runner/loop.ts` | many (reports, `core/rules/time.ts`) | generic |
| `estimateSec` | Estimated work time. | `flows/runner/index.ts`; `flows/gates/plan-approve.ts` | `adapters/env`, `flows/gates`, `flows/runner`, `reports` | task-specific (report) |
| `cell` | `run task --cell`: the routing cell of task-1. | created at start (`index.ts:93`) | `flows/task-cycle`, `reports/stats` | task-specific |
| `fromPlan` | True when the run started from a committed plan. | `flows/planner/from-plan.ts:79` | not sure | task-specific |
| `refused` | The refused command of a `refused-command` stop. | `flows/runner/loop.ts`; `flows/runner/cancel.ts` | `blocks/gate`, `flows/gates`, `flows/runner` | task-specific (data of one stop) |
| `loadStop` | The numbers of a `load` stop. | `adapters/load/load-guard.ts`; `flows/runner/loop.ts` | `adapters/load`, `flows/gates`, `flows/runner` | task-specific (data of one stop) |
| `handFix` | Set by `v` at gate:limit; a red checks run then stops again with no attempt counted. | `flows/gates/limit.ts`; `flows/task-cycle/checks.ts`, `implement.ts`, `related.ts`, `replace-verify.ts` | `flows/gates`, `flows/task-cycle` | task-specific. See case F4. |
| `cleanups` | Each cleanup that killed leftover processes. | `adapters/process/signals.ts`, `child-watch.ts`; `adapters/load/load-guard.ts` | `adapters/load`, `adapters/process` | generic (machine care, not order) |
| `cleanupOff` | Why process cleanup is off for this run. | `adapters/process/child-watch.ts`; `flows/runner/drive.ts` | `adapters/process`, `flows/runner` | generic (machine care) |
| `quietStops` | Each call stopped for silence and started again. | `blocks/role/call-attempt.ts` | `blocks/role`, `reports` | task-specific (log of the role brick) |
| `interruptedBy` | `"stop"` when the user stopped the run. | no writer found in `src/` | no reader found in `src/` | generic. Not sure it is still used. |
| `env` | Platform, Node, agent-stack and `claude` versions at start. | `flows/runner/index.ts` | not sure (the grep is noisy) | generic |
| `measures` | The last final check and measurements, with their source. | `flows/gates/measure.ts`; `flows/runner/loop.ts` | `flows/gates`, `flows/runner` | task-specific (output of the measure step) |
| `greenTree` | Deprecated; read, never written (`types.ts:257-258`). | nobody | nobody | drop |
| `greenTestCmd` | Deprecated; read, never written (`types.ts:259-260`). | nobody | nobody | drop |
| `greenRuns` | Commands that exited 0 on a clean tree; a later run's base-check reads them too (`types.ts:261-265`). | `blocks/check/test-files.ts` | `blocks/check` | task-specific (cache of the check brick) |
| `fullGreenCommit` | The commit `commands.full` last ran green on. | `flows/gates/measure-tests.ts` | `flows/gates` | task-specific (check cache) |
| `fullGreenCmd` | The `commands.full` text that ran green. | `flows/gates/measure-tests.ts` | `flows/gates` | task-specific (check cache) |
| `fullRed` | The red test files of the last red full check. | `flows/gates/measure-tests.ts` | `flows/gates` | task-specific (check cache) |
| `replan` | The replan marker. | `flows/planner/replan.ts` | `flows/gates`, `flows/planner`, `flows/runner` | task-specific. See case F1. |
| `briefCommit` | The commit of the task brief file. | `flows/planner/steps-brief.ts` | `flows/planner` | task-specific |

Count: 20 generic, 25 task-specific, 2 to drop.

### Fields of one task record (`CycleRecord`, `types.ts:65-101`; 21 fields)

A new record is made by `newTask` in `src/run/adapters/run/context.ts:123-125`.

| Field | What it holds | Who writes | Generic or task-specific |
| --- | --- | --- | --- |
| `id` | Task id. | `newTask` | generic |
| `attempts` | Attempts used. | `flows/task-cycle/retry.ts`, `implement.ts`; `flows/gates/limit.ts` | generic (retry count) |
| `lastFeedback` | The text the next attempt gets. | `flows/task-cycle/implement.ts`, `checks.ts`, `review.ts`, `retry.ts`; `flows/runner/resume.ts`; `flows/gates/final-check.ts` | generic (feedback of a redo, draft:60) |
| `humanAnswers` | The human's answers at gate:limit for this task. | `flows/gates/limit.ts` | generic |
| `commit` | Sha, `"empty"`, or null before the commit. | `flows/task-cycle/commit.ts` | generic as the "done" mark (`task-ids.ts:27`); the value is git |
| `taskBase` | The commit the task's diff starts at. | `flows/task-cycle/implement.ts`; `flows/planner/spec-change.ts`, `replan.ts` | task-specific (git) |
| `leftHead` | HEAD as the driver left it; another HEAD means the branch moved outside the run. | `flows/task-cycle/implement.ts`, `checks.ts`; `flows/planner/spec-change.ts` | task-specific |
| `movedHead` | The HEAD a moved-branch stop named. | `flows/task-cycle/implement.ts` | task-specific |
| `handCommit` | The human's hand-fix commit found by `v` or `e`. | `flows/task-cycle/checks.ts` | task-specific |
| `keptRoute` | Retries that were not the model's weakness; the retry model does not count them. | `flows/task-cycle/retry.ts`; `flows/gates/limit.ts` | task-specific. See case F3. |
| `blockingCount` | Blocking results of the last review. | `flows/task-cycle/review.ts` | task-specific |
| `checks` | Each check: command, exit, skipped, first exit. | `flows/task-cycle/checks.ts`, `related.ts` | task-specific (output of the checks step) |
| `notes` | Notes shown at gate:accept. | `flows/task-cycle/review.ts`, `implement.ts` | task-specific |
| `allowedChanges` | Test changes the human allowed at gate:limit. | `flows/gates/limit.ts` | task-specific. See case F4. |
| `pendingChanges` | The test changes a tests-changed card listed. | `flows/task-cycle/checks.ts`; `flows/gates/limit.ts` | task-specific |
| `conflictChanges` | Test titles shown on a test-conflict card. | `flows/task-cycle/checks.ts`, `implement.ts`; `flows/gates/limit.ts` | task-specific |
| `listedChanges` | Test changes the implementer listed with a reason. | `flows/task-cycle/checks.ts` | task-specific |
| `passedChanges` | Test runner config changes that passed without a stop. | `flows/task-cycle/checks.ts` | task-specific |
| `reviewDepth` | `small` or `full`, decided from the diff. | `flows/task-cycle/review.ts` | task-specific |
| `deferred` | Reason, limit reason, time and patch of a deferred task. | `flows/task-cycle/defer.ts` | task-specific. See case F4. |
| `verifyChanges` | Each verify command the human replaced. | `flows/task-cycle/replace-verify.ts` | task-specific. See case F4. |

Count: 5 generic, 16 task-specific.

### Records inside the run state

- `GateRecord` (`types.ts:113-131`): `gate`, `at`, `decision`, `comment`, `by`, `ground` are generic. `planSha256`,
  `asked`, `reason`, `head`, `refused` each serve one gate or one stop.
- `GateCard` (`types.ts:162-176`): all 9 fields are generic. `source` binds the card to the content it was shown for
  (a plan file hash, a HEAD commit); the draft has no such field.
- `StepTime` (`types.ts:179-185`): generic.

## 4. The settings

Source: `loadRunConfig`, `readSpecFlow`, `readLanguage` in `src/run/core/config/config.ts`; `readDriverTargets` in
`targets.ts`; `listSource` in `allow-list.ts`. `grep` finds no other reader of `gates.json` in `src/run/`: every read
goes through `readGatesRaw` (`gates-raw.ts:8`), and only files in `core/config/` call it.

| Key | What it controls | Read at | Would move to the line file? |
| --- | --- | --- | --- |
| `run.maxTurns` (60) | Turns of one role call. | `config.ts:188` | yes (a setting of a role step) |
| `run.fuse` (`{calls: 40}`) | The budget of a run: calls, dollars or off. | `config.ts:48-56, 189` | yes (the `budget` stop, draft:35-37) |
| `run.stepTimeoutMin` (30) | Time limit of one role call. | `config.ts:190` | yes (draft:113: every step has a time limit) |
| `run.checkTimeoutMin` (15) | Time limit of one check. | `config.ts:191` | yes |
| `run.checkSilentMin` (0 = off) | Minutes a check may print nothing. | `config.ts:192` | yes |
| `run.quietTimeoutMin` (5) | Minutes a call may print nothing. | `config.ts:193` | yes |
| `run.smallReviewLines` (120); old `run.quickReviewLines` | Diff size above which the review is full. | `config.ts:123-126, 194` | yes (a setting of the review step) |
| `run.attempts` (2) | Attempts one task may use. | `config.ts:195` | yes (`retry` of the cycle, draft:47) |
| `run.reviewSkip` (absent) | Paths and line limit of a diff that needs no review. | `config.ts:58-79, 196` | yes (`skip-when` of the review step, draft:43) |
| `run.loadWarn` (20), `run.maxLoad` (40), `run.loadResume` (20) | The load guard: warn, wait, go on. | `config.ts:89-100, 198` | not sure (machine care; see case F6) |
| `run.awakeAtGateMin` (20) | Minutes the machine stays awake at a gate. | `config.ts:199` | no (machine care) |
| `run.allowedCommands` | The allow list. The driver reads only if the key is present; the script `.claude/bin/allowed` reads the list. | `allow-list.ts:85-90` | no (security; the script owns it) |
| `commands.test`, `commands.lint`, `commands.testFile`, `commands.related`, `commands.full`, `commands.generate` | The check commands of the project. | `config.ts:200-208` | not sure. A step can name a check (draft:42); the command text is project data. |
| `lintMatch` | Which files lint runs for. | `config.ts:209` | not sure |
| `testGlobs` | Which files are tests (frozen at a task's base). | `config.ts:210` | no. The draft's stop refers to it by name (draft:28). |
| `specsDir` (`docs/specs`), `adrDir` (`docs/adr`) | Where specs and ADRs live. | `config.ts:211-212` | no (project layout) |
| `baseBranch` (`main`) | The base branch. | `config.ts:213` | no (project) |
| `specFlow` (`merge`) | How a human approves a spec. | `config.ts:165-170, 214, 232-236` | yes (it picks the steps after `spec`: rows 21-25 of section 2) |
| `stagePattern` | The format of a stage id. | `config.ts:215` | not sure |
| `glossary` (`docs/GLOSSARY.md`) | The glossary the spec role may edit. | `config.ts:217` | not sure |
| `routing.{S,M,L}.{low,medium,high}` (9 cells), `routing.retry`, `routing.risky`, `routing.scout` | Model and effort of a call. | `config.ts:223-229` | not sure. See case F3. |
| `language.chat`, `language.terms` | Language of the operator chat. | `config.ts:250-266` | no |
| `driverTargets.*` (8 keys) | Targets for the reports. | `targets.ts:9-18, 24-40` | no |

Count: 32 keys by name (the whole `routing` block counted as one, the load guard as three, the commands as six, the
two directories as two, the two language keys as two, `driverTargets` as one, the old `quickReviewLines` not counted).
Yes: 10. No: 9. Not sure: 13.

Not a `gates.json` key, but read by the config code: `.claude/.harness.json → templateVersion`
(`command.ts:99-100`).

Keys present in this repo's `gates.json` that the core config code does not read: `$schema`, `cheatGuard`,
`cheatPatterns`, `codeBy`, `docsLayout`, `forbiddenPackageManagers`, `installPatterns`, `layers`, `mode`, `openPaths`,
`packageManager`, `preflight`, `protectedGlobs`, `slo`, `specGate`. I did not check who reads them.

## 5. Totals and "does not fit" cases

### Lines per target (rough)

| Target | Lines | Share |
| --- | --- | --- |
| STEP | 1,303 | 37 % |
| BRICK | 857 | 24 % |
| RUNNER | 629 | 18 % |
| DROP | 247 | 7 % |
| DATA | 213 | 6 % |
| OTHER | 179 | 5 % |
| STOP | 139 | 4 % |
| Total | 3,567 | |

The STEP number is large because the role output contracts are here: `role-schemas.ts`, `schemas.ts`,
`schemas-parse.ts`, `brief.ts` hold 770 lines.

### All "does not fit" cases

**F1. Replan: an answer jumps out of the task loop and comes back with a new list.**
`transitions.ts:117` (`replan`: gate:spec-approve → plan), `transitions.ts:122` (`replanned`: gate:plan-approve →
implement of the first new sub-task, base-check skipped), `types-replan.ts:4-16` (the marker), `types.ts:272-273`,
`run-file-records.ts:73-85`. One gate (plan-approve) has two `continue` targets; a marker in the state picks one.

**F2. Fix task: a gate answer adds a new item to the loop.**
`transitions.ts:104` (`reject` at gate:accept or gate:measure → implement of a new fix task), `task-ids.ts:10-19`
(ids `fix-<k>`). The list of the loop grows during the run. The draft's `each-task` has a fixed list (draft:49-50).

**F3. The model of a step depends on the task and on the attempt.**
`types-modules.ts:56` (routing: 9 cells by tier × complexity, plus `retry`, `risky`, `scout`), `routing.ts:11-21`,
`types.ts:79-80` (`keptRoute`: some retries do not count for the retry model), `types.ts:232-236` (`cell` overrides
the cell for one run). The draft writes one fixed `model:` on a step (draft:40-43) and has no expression language
(draft:118-119).

**F4. Stop answers do more than `continue`, `redo-step`, `end`.**
The draft has three resume actions (draft:59-60). gate:limit has six answer words
(`run-file-records.ts:125`). In core I see these effects:

- `defer`: leave the item unfinished, save a patch, go to the next item. `transitions.ts:134-135`,
  `types.ts:46-55`, `lists.ts:3-4` (allowed for 3 of 10 reasons only).
- `edit`: replace the task's verify command, then go on from checks. `types.ts:57-62`, `types.ts:69-70`,
  `docs/architecture.md:207`.
- `fixed`: go on from checks (`docs/architecture.md:207`); a red checks run then stops again with no attempt
  counted. `types.ts:243-244`.
- `allow`: record the listed test changes as allowed. `types.ts:87-90`.
- raise the fuse: change the budget in the run state. `config.ts:29`, `types.ts:225`.
- `resume` goes to `returnTo`, which the handler chose. `transitions.ts:133`, `to-limit.ts:8-11`.
- `restore` at spec-approve (undo the spec edit). `run-file-records.ts:128-137`.

Each needs either a new resume action, or an answer that changes the state before it resumes.

**F5. A card with several prompts, and answers that carry text or a number.**
`types.ts:143-157` (`follows: "text" | "number"`), `types.ts:171` (`prompts: CardPrompt[]`),
`run-file-records.ts:128-140` (two different prompts at spec-approve), `role-schemas.ts:23-41` (up to 5 main and 10
minor questions for gate:answers). The draft says one question and one word (draft:20, draft:59).

**F6. Stops that fire before a step, or at a start or a resume, not after a step.**
The draft runs stops when a step ends (draft:55).

- `spec-changed`: checked on entry to implement, gate:plan-approve, gate:accept. `transitions.ts:118`.
- `fuse`: reached before a call. `transitions.ts:23`, `transitions.ts:128`.
- `load`: checked before a step; the driver first waits with no human. `types-load.ts:16-19`.
- `cleanup-off`: a card with no step position. `types.ts:159` lists 8 card gates; `types-steps.ts:8-17` has 7 gate
  positions. `docs/architecture.md:249` says it opens at a start or a resume.

**F7. A step back with no human answer.**
`transitions.ts:102` (`remeasure`: gate:accept → gate:measure), `transitions.ts:59-60` (`unseen`: the waiting answer
is kept and refused). Not sure: a retry of a small cycle may cover it.

**F8. Refusals before the run exists: exit 1, no card, no resume.**
`command.ts:95-110` (harness floor), `allow-list.ts:99-131` (allow list at start), `config.ts:223-229` (routing),
`spec-flow.ts:28-33` (the flow changed; also checked before every step). These are neither a step nor a stop.

**Open, named in the draft itself: data between steps (draft:98, draft:118-119).**

- `listed-changes.ts:39-52`: the implement output and a gate answer feed the review prompt.
- `types.ts:207-208`: `proposal` carries the clarify output to gate:answers.
- `plan-path.ts:5-17`: the plan file is the list of the task loop.
- `types.ts:261-271`: the check cache lives across steps, and `greenRuns` across runs.
- `types.ts:172`: a card's `source` binds an answer to the content the card showed.

## 6. Not read, or not decided

- I read no file outside `src/run/core/` fully, except the two documents named at the top. "Who writes" and "Who
  reads" in section 3 are `grep` results. They can miss a write through another variable name, and the reader lists
  are by folder only.
- I did not read `src/shared/routing-check.ts` (94 lines), `src/shared/stage-pattern.ts` (4), or
  `src/utils/driver-targets.ts` (26). `config.ts` and `targets.ts` use them. The routing key names in section 4 come
  from the type `Routing` (`types-modules.ts:56`) and this repo's `gates.json`.
- I did not read `docs/architecture.md` §4 and §5, the ADRs, or `factory-contract-draft.md`.
- The answers of each gate are not in core. Core holds only the answer words by letter
  (`run-file-records.ts:120-126`). The full list of answers per stop reason is in `src/run/flows/gates/`, not read.
- `interruptedBy` (`types.ts:251-252`): `grep` finds no writer and no reader in `src/`. I do not know if it is dead.
- The line counts per target are my reading of each file, not a measurement. The per-file numbers sum to 3,567.
- Not decided: `task-step.ts` and the `<step>:<task>` position format (DROP or RUNNER); `requireSameFlow` (DROP only
  if the runner keeps a copy of the line file per run); whether `commands.*`, `lintMatch`, `glossary`,
  `stagePattern` and `routing` move to the line file; whether F7 is a real case or a retry.
- Not decided: whether the "wait and call again" after a network failure (`types-call.ts:6`) and the one rerun of a
  red check (`types.ts:42-43`) count as retries the line file must name, or stay inside the role and check bricks.
