Goal (the Owner's words): "законченная работа — это выехавший workflow и уехавший драйвер" (the work is done when the workflow has arrived and the driver has left).

# Plan of driverout1, phase B

Spec: [SPEC.md](SPEC.md), accepted by the Owner on 22/12/2026 with the recommended answers to its five open questions.
The Owner started phase B on 22/12/2026 with the words "начинай часть Б" (start part B). Task 11 needs a separate yes.
Phase A: [PLAN.md](PLAN.md), built up to commit `537dad91`. This plan covers AC-2 to AC-15 and every line of `## Documents`.

The chat with subagents builds it (ADR 0020 point 5): one subagent, one task, one commit; the chat checks and commits.
A run of the runner cannot build it, because its config guard stops edits of `vitest.config.ts` and similar files. So task
numbers with a letter (4a, 4b) are fine here: no program reads this plan.
Full test groups run only on CI, after the Owner's push. Line numbers and counts are of the tree `537dad91` (read and grep,
22/12). Nothing was run for this plan. A count with "about" is an estimate.

## The order

| Task | What | Criteria | Files (about) | Side of the removal |
| --- | --- | --- | --- | --- |
| B0 | the archive of the raw run records | How to verify | 0 | **done** by the Owner on 22/12, the check printed 294 |
| 1 | run ids, pid check, lock file, lock refusal texts | AC-3, AC-9 | 21 | before |
| 2 | keep awake, signals, leftovers, process watch | AC-3, AC-14 | 22 | before |
| 3 | the config reader of the runner, the last shared types | AC-3, AC-10 | 22 | before |
| 4a | the driver code that guards use, and `globMatch` | AC-3, AC-5 | 22 | before |
| 4b | the driver code that checks use | AC-3, AC-5 | 20 | before |
| 5 | the driver code that roles use | AC-3, AC-5 | 15 | before |
| 6 | the three metrics tables that stay | AC-3, AC-6 | 18 | before |
| 7 | settings and schema without driver keys | AC-7, AC-10 | 18 | before |
| 8 | tests of code that stays leave `tests/run/` | AC-3, AC-5 | 27 | before |
| 9 | eval and harness tests stop needing the driver | AC-3, AC-5 | 25 | before |
| 10 | the wall: no file outside the driver imports `src/run`; the card of CODEMAP | AC-3, AC-4 | 11 | before |
| 11 | **THE REMOVAL COMMIT** | AC-2, AC-6, AC-8 | about 400, nearly all deletes | **waits for the Owner's yes** |
| 12 | the eval runner starts only the runner | AC-13 | 12 | after |
| 13 | hooks and bin of the harness | AC-5, AC-11, AC-12 | 22 | after |
| 14a | Markdown of the harness | none (docs) | 7 | after |
| 14b | the prompt of the implementer | AC-15 | 2 | after |
| 15a | layer rules, clone check, repo scanners, code map | AC-2, AC-3, AC-4 | 22 | after |
| 15b | tests that ask a document for a driver fact | AC-5 | 6 | after |
| 16 | the documents | none (docs) | 11 | after |
| 17 | texts in `src/` and `scripts/`, the closing tests | AC-3, AC-4 | 50 | after |

20 tasks: 11 before the removal, the removal, 8 after it. Can an "after" task go before?

- 12: no. It deletes the driver path of the eval runner, whose tests are whole files that only the removal may delete.
- 13, 14a, 14b: no. The driver still runs with these hooks and texts; a live driver run would be blocked.
- 15a: no. The driver layer rules must hold until the driver is gone, and the clone path would mix driver and runner counts.
- 15b, 16: the text would be false before the removal. 17: its closing tests are green only at the end.

## The layer constraint: the way of each cut

`driver-does-not-use-the-line` (`.dependency-cruiser.cjs:119`) forbids `src/run/` to import a runner folder.
`driver-core-imports-core-only` (`:73`) forbids `src/run/core/` to import `src/adapters`. So three ways exist:

- **(a) own copy.** The home is a runner folder. The runner gets its own cut; the driver file stays unchanged until the
  removal deletes it.
- **(c) move now.** The home is `src/adapters`, `src/shared` or `src/utils`. The names move; the driver file imports them
  from the new home and re-exports them, so driver importers and `tests/run` stay unchanged.
- **(b) move in the removal commit.** Not used: it would hide moved code among about 400 deletes.

| From `src/run/` | New home | Way |
| --- | --- | --- |
| `store.ts`: `newRunId`, `isRunId` | `src/shared/run-id.ts` | c |
| `store.ts`: `pidAlive` | `src/utils/pid-alive.ts` | c |
| `store.ts`: `acquireLock`, `readLock`, `releaseLock`, `takeOverLock` | `src/runner/lock-file.ts` | a |
| `keep-awake.ts` | `src/adapters/process/keep-awake.ts` | c |
| `signals.ts`: `abortOnSignals` | `src/adapters/process/signals.ts` | c |
| `time.ts` | no home: it goes whole with the driver | - |
| `leftovers.ts`, `process-watch.ts`: what the runner calls | `src/adapters/process/{leftovers,process-watch}.ts` | c |
| `types-modules.ts`: `ProcEntry`, `OwnSet`, `CleanupWhen` | `src/adapters/process/proc-types.ts` | c |
| `gates-raw.ts` (15 lines) | `src/shared/gates-raw.ts` | copy, see decision 2 |
| `config.ts`, type `RunConfig` | `src/switchboard/run-config.ts` | a |
| type `Role` / types `Complexity`, `Tier` | `src/adapters/claude/types.ts` / `src/shared/routing-check.ts` | c |
| `globMatch` | `src/utils/glob-match.ts` | c |
| `frozen-config.ts`, `frozen-manifest.ts`, `isTestFile`, `allow-list.ts` | `src/guards/` | a |
| `checks.ts`, `related-files.ts`, `test-files.ts`, `test-timeouts.ts`, `specAcIds`, `neverFails` | `src/checks/` | a |
| schemas, parser, `finding-text.ts`, `listed-changes.ts`, `conflictText` | `src/roles/` | a |
| `evals-table.ts`, `health-table.ts` (no user inside the driver) | `src/journal/` | `git mv` now |
| `csv.ts`, `defects-table.ts`, `clean` | `src/journal/` | a |
| `tests/run/engine-fixture.ts` | goes with the driver; `makeFakeExecutable` goes to `tests/eval/helpers.ts` | c |

**What unblocks the four files that phase A left:** `leftovers.ts` uses `time.ts` only in `cleanupLine` (:203), and only the
driver calls that. So `cleanupLine`, `cleanupRecord`, `cleanupOffLine` and the type `CleanupRecord` stay in the driver, and the
moved half needs neither `time.ts` nor a driver type. `gates-raw.ts` is copied, so the assertion of
`tests/run/gates-raw.test.ts:61-63` stays true until the removal.

**What the scanners say about the copies.** jscpd reads `src/run` and `src/adapters` (`.jscpd.json:2`). The old scanner reads
only `src/run` (`scripts/arch/clones.mjs:43`). Neither reads the runner folders, `src/shared` or `src/utils`. So no copy of way
(a) raises a clone count. `tests/arch/block-tests.test.ts` compares duplicate rule lists over the repository: a copied list
can appear there; then derive the list from one place, or add a baseline entry that the removal takes back. A driver export
that loses its last user in `src/` can appear as a new dead entry (`scripts/arch-baseline.json` `deadEntries`): add it with the
word "driverout1" in the commit body; Task 11 removes it.

**End state before the removal (Task 10):** only `src/cli.ts`, `src/commands/run.ts`, `src/commands/metrics.ts`,
`src/commands/metrics-end.ts`, `src/run/` and `tests/run/` import driver code, plus the test files Task 11 deletes and
`tests/docs/metrics2-readme.test.ts` (it imports the columns of four driver tables until Task 11).

## The way of every task

1. The tree is clean. For a whole-file move use `scripts/move-layers.mjs` as in "The way of every task" of `PLAN.md`
   (map file, dry run, `--write`, put `tests/fixtures/` back). No `rm`, no `git rm`.
2. New tests first, in new files. Each is named `driverout1 AC-<n>: <behaviour>`. They test facts, never wording. They are red
   before the change. A test that makes a temp folder removes it in `afterEach`.
3. **A copied function keeps its body.** Change only imports, and drop only names that nothing outside the driver calls. Copy
   the test cases that pin it with the same titles into the mirror folder.
4. An old test outside `tests/run/` changes only its import paths, unless the task names the assertion.
5. A new file in a runner folder that holds a path, a model or a number needs an entry with a reason in `EXCEPTIONS` of
   `tests/guards/fixed-in-code.test.ts`; run that test in every task (added after Task 1, defect 235).
   No file there may hold a quoted step name (`code`, `checks`, `review`, `related`, `generate`), also not in `"code" in e`:
   run `tests/runner/workflow.test.ts` in every task (added in Task 4b, defect 236).
   Before the commit, each of these exits 0: `pnpm typecheck`, `pnpm check:deps`, `pnpm check:dead`, `pnpm lint`; the
   `Verify:`; each changed or new test file of the fast group by name;
   `pnpm vitest run tests/arch tests/docs tests/runner/layers.test.ts`. Never a whole folder but `tests/arch` and `tests/docs`.
   A changed or new **slow** test file is run by name too, if it does not start the driver. If it starts the driver, only
   `pnpm vitest list <file>` runs here, and CI runs the file.
6. Run `pnpm codemap` after a new or moved file. Before a test that starts `bin/cli.mjs`, the chat runs `pnpm build`:
   an old `dist/` proves nothing.
7. Baselines (`scripts/arch-baseline.json`, `.jscpd-baseline.json`, `.knip-suppressions.json`, `eslint-suppressions.json`): the
   commit body names each changed number before and after. A number may rise only for a temporary copy named in this plan.
8. Must not touch: `.agents/switchboard/`, everything in this repository's `.claude/`, `docs/metrics/*.csv`,
   `docs/metrics/runs/`, `SPEC.md`, `PLAN.md`, and any file the task does not name. If a hook blocks an edit, stop and tell
   the chat; do not write the file another way.
9. One commit: `refactor(driverout1): <title>` (`feat`, `docs` or `test` where it fits). No push.

## Task 1: run ids, the pid check and the lock file get homes, and lock refusals stop naming the driver
Workflow: task
Criteria: AC-3, AC-9
Text: Cut `src/run/core/run-file/store.ts` (220 lines) for the runner and give `src/runner/lock.ts` its new texts. Follow "The way of every task".
  Move (way c): `newRunId` and `isRunId` with their private id pattern to `src/shared/run-id.ts`; `pidAlive` to `src/utils/pid-alive.ts`. `store.ts` imports them and re-exports them.
  Copy (way a): `acquireLock`, `readLock`, `releaseLock`, `takeOverLock` with their private helpers (`runsRoot`, `lockPath`, `lockTmp`, `isCode`, `checkId`, `isPid`, `parseLock`) to `src/runner/lock-file.ts`. The lock path stays `.claude/tmp/runs/lock` and its content stays `{ id, pid }` (D3). The run file functions stay in `store.ts`.
  Callers to rewrite: `src/runner/lock.ts:8`, `accept.ts:5`, `resume-checks.ts:8`, `story-state.ts:7`, `story-lock.ts:8`, `story-views.ts:8`; `src/guards/acceptance-mark.ts:5`; `src/journal/stats-read.ts:4`; `src/commands/start.ts:9`, `story.ts:9`.
  Texts of `src/runner/lock.ts`: remove `COMMANDS` (:18). The refusals at :81, :88 and :96 become the two lines per case of the table "Refusals of the lock" in the spec, word for word. The cases, their order, the exit code 1 and the check for the run folder of a 0.7.2 driver (:92) stay.
  Old assertions that change (AC-5): `tests/runner/lock.test.ts:90-99,171`, to the new lines only. `tests/runner/lock-hook.test.ts:47` is about the text of `spec-gate` and waits for Task 13.
  Copy test cases with the same titles: the id, pid and lock cases of `tests/run/store.test.ts` to `tests/shared/run-id.test.ts`, `tests/utils/pid-alive.test.ts` and `tests/runner/lock-file.test.ts`.
  New helper `tests/helpers/run-imports.ts`, whole now, used by later tasks: `runImports(paths)` walks the files under each given path and returns sorted `<file>:<line>: <specifier>` for each `from`, `import()`, `vi.mock`, `vi.doMock`, `vi.importActual` and `new URL` specifier that resolves under `src/run/` or `tests/run/`, type imports too. It skips `tests/fixtures/`. A path that does not exist is an error, so a moved folder cannot leave the check in silence.
  Three tests write source files as text, and that text resolves under `tests/run/`: `tests/arch/deps-rules.test.ts:173`, `driverout1-process.test.ts:60,70` and `old-scanners.test.ts:76,85`. The helper has one exported constant with these three files and the exact specifiers, each with the reason "text of a temp tree". Any other specifier in the same files is still reported.
  New test file `tests/arch/driverout1-b-store.test.ts`: `driverout1 AC-3: no file outside the driver takes run ids, the pid check or the lock from src/run`; `driverout1 AC-3: runImports skips only the named fixture texts`; `driverout1 AC-9: a live run of the runner, an unreadable lock, and a lock of a 0.7.2 driver (live and dead pid) are each refused with exit 1, and the lock keeps its bytes`; `driverout1 AC-9: no refusal names a command that src/cli.ts does not define`.
Verify: pnpm vitest run tests/arch/driverout1-b-store.test.ts

## Task 2: keep awake, signals and the cleanup of leftovers move to src/adapters/process
Workflow: task
Criteria: AC-3, AC-14
Text: Move the process code that the runner calls (way c). The driver files stay as thin files that import from the new home and re-export. Follow "The way of every task".
  `src/adapters/process/proc-types.ts`: `ProcEntry`, `OwnSet`, `CleanupWhen`. `src/run/core/types/types-modules.ts` re-exports them as types (a type import is free in every layer rule). `CleanupRecord` stays there: it needs the driver type `Next`.
  `src/adapters/process/leftovers.ts`: `cleanup`, `markCheckOnce`, `ownerValue`, `realProcesses`, `ProcessIo` and the private code they reach (`procKey`, `protectedPids` too). **The memo `markAnswers` (:26) moves together with its four functions**: `markCheckOnce` (:32), `cleanupOn` (:40), `cleanupIsOff` (:43) and `turnCleanupOff` (:49). If one stays, two memos exist and the driver does not see the answer of the check. `MARK_TOKEN` (:60) moves and is exported, because `deadDriverToken` (:82), which stays in the driver file, also uses it.
  In the driver file stay: `deadDriverToken`, `deadDriverSet`, `cleanupRecord`, `cleanupLine`, `cleanupOffLine`. `src/run/core/rules/time.ts` does not change.
  `src/adapters/process/process-watch.ts`: `ownSet` (:16) and `processSet` (:29), both exported; `deadDriverSet` (:24), `ProcessWatch` and `startWatch` (the 2-second watch) stay in the driver.
  `src/adapters/process/keep-awake.ts`: `keepAwake`, `awakeCommand`, `Spawner` and `inhibit` (:24). `inhibit` is exported, because `detachedCommand` (:159), which stays in the driver, also uses it. One text changes: `--why=agent-stack start`. The program and its pid argument stay.
  `src/adapters/process/signals.ts`: `abortOnSignals` with the group kill (`signals.ts:94-119`). It takes two optional hooks, `beforeAbort` and `atEnd`; the driver's `signals.ts` wraps it and passes `readLiveWatches` and `cleanUpLiveWatches`. For the runner both do nothing, because only the driver registers a watch (`child-watch.ts:44`). The behaviour stays: the first signal aborts and kills the live groups and does not exit; a second signal exits 1; `exit` and `uncaughtExceptionMonitor` kill the live groups; `dispose` removes every listener.
  Callers to rewrite: `src/guards/machine.ts:18-20`, `src/commands/line-output.ts:4`, `src/adapters/process/proc-list.ts:9`, `tests/guards/machine-fixtures.ts:3`, `tests/guards/machine-leftovers.test.ts:12`.
  Test cases with the same titles go to `tests/adapters/`: the five keep-awake cases of `tests/run/load-valve-awake.test.ts:91-134`; the cases of `tests/run/leftovers-{cleanup,mark,orphans,read}.test.ts` and `process-watch.test.ts` that call moved names. A file that calls only moved names moves whole.
  New slow test `tests/adapters/signals.test.ts` (add it to `SLOW` in `vitest.config.ts`) with a child script `tests/helpers/signals-child.mjs`, started through `tests/helpers/ts-loader.mjs` as `tests/run/process-group.test.ts` starts its child. The child starts a real group and calls `abortOnSignals` without hooks. Cases: `driverout1 AC-14: the first signal aborts and kills the live groups`; `driverout1 AC-14: a second signal exits 1`; `driverout1 AC-14: dispose removes the listeners`; `driverout1 AC-14: an exit of the process and an uncaught error each kill the live groups`. Each child is waited for or killed in `afterEach`.
  New test file `tests/arch/driverout1-b-process.test.ts`: `driverout1 AC-3: src/guards/machine.ts, src/commands/line-output.ts and src/adapters import nothing from src/run`; `driverout1 AC-14: on macOS the program is caffeinate -i -s -w <pid>, on Linux systemd-inhibit holds tail --pid=<pid> and gives agent-stack start as the reason`; `driverout1 AC-14: the driver file and the new home share one answer of the mark check` (turn the cleanup off through one, read it through the other); `driverout1 AC-14: cleanup kills the marked processes, not the program, and writes no file under .claude/tmp/runs`. The third case goes in Task 11.
Verify: pnpm vitest run tests/arch/driverout1-b-process.test.ts

## Task 3: the runner gets its own config reader, and the last shared types leave the driver
Workflow: task
Criteria: AC-3, AC-10
Text: The runner stops reading keys that only the driver used. Follow "The way of every task".
  New `src/switchboard/run-config.ts` (way a): `loadRunnerConfig(root)`, the type `RunnerConfig` and `DEFAULTS`. It reads only `run.maxTurns`, `stepTimeoutMin`, `checkTimeoutMin`, `checkSilentMin`, `quietTimeoutMin`, `loadWarn`, `maxLoad`, `loadResume`, and `commands`, `lintMatch`, `testGlobs`, `baseBranch`. Take the checks, the default values and the refusal texts unchanged from `src/run/core/config/config.ts:12-27,81-154`. It does not read `run.fuse`, `run.reviewSkip`, `run.attempts`, `run.smallReviewLines`, `run.awakeAtGateMin`, `driverTargets`, `specFlow` or `routing`. `run.allowedCommands` keeps its own reader (Task 4a).
  New `src/shared/gates-raw.ts`: a copy of the 15 lines of `src/run/core/config/gates-raw.ts`. The driver keeps its file until the removal.
  Types: `Role` is defined in `src/adapters/claude/types.ts`; `Complexity` and `Tier` are derived from `COMPLEXITIES` and `TIERS` in `src/shared/routing-check.ts`; `src/run/core/types/types.ts` re-exports the three as types.
  Callers to rewrite: `src/runner/start.ts:3`, `story-plan.ts:7`, `types.ts:4,248`; `src/roles/call-role.ts:4,6`; `src/switchboard/load.ts:5`; `src/adapters/claude/args.ts:8`, `types.ts:5`; `src/shared/routing-check.ts:5`; `tests/adapters/claude.test.ts:11`. `src/checks/norms.ts:8` waits for Task 4b.
  Copy to `tests/switchboard/run-config.test.ts`, with the same titles and pointed at `loadRunnerConfig` and `DEFAULTS`: the cases of `tests/run/config.test.ts` for the keys above; `load-settings.test.ts:28-43` (the three load cases; the limit card at :45 is driver only); `check-silent.test.ts:73-91` (default and refusal of `checkSilentMin`, and its schema default); `q1-quiet-config.test.ts:22-29` (the `quietTimeoutMin` cases; the cases about the run file and the stats are driver only); `generate-commands.test.ts:43-51` (how `commands.generate` is read; the rest is driver only). The three read cases of `tests/run/gates-raw.test.ts` go to `tests/shared/gates-raw.test.ts` (not the case at :44-64).
  New test file `tests/switchboard/driverout1-run-config.test.ts`: `driverout1 AC-10: a gates.json with run.fuse "x", run.attempts 0, driverTargets 5, specFlow "x" and no routing is read without a refusal`; `driverout1 AC-10: a bad value of each key of S1 and of commands is refused with the text of 0.7.2` (write the expected texts in the test; compare nothing with the driver reader); `driverout1 AC-10: start, resume and story do not refuse for a driver key`; `driverout1 AC-3: src/switchboard and src/shared import nothing from src/run`.
Verify: pnpm vitest run tests/switchboard/driverout1-run-config.test.ts

## Task 4a: guards get their own files, and globMatch moves to src/utils
Workflow: task
Criteria: AC-3, AC-5
Text: Copy (way a) the driver code that `src/guards/` calls. The driver files stay unchanged but for `globMatch`. Follow "The way of every task".
  To `src/utils/glob-match.ts` (way c): `globMatch` of `src/run/blocks/check/checks.ts`; `checks.ts` re-exports it.
  To `src/guards/`: `frozen-config.ts` (`changedConfigs`, `isCheckConfig`, `isTestFile`, `kindOf`), `frozen-manifest.ts` (`isManifest`, `manifestChanges`, `named`), `allow-list.ts` (`checkAllowed`, `allowedList`, `cleanCommand`). `src/checks/` and `src/roles/` may import `src/guards/`, so the allow list has one copy. Export no name that nobody imports: knip fails for it.
  Callers to rewrite: `src/guards/allowed-tests.ts:9`, `configs.ts:6-8`, `deletions.ts:11-12`, `old-tests.ts:10-11`, `writes.ts:2-3`; `src/roles/prompt.ts:4` (`cleanCommand`); the import of the allow list in `src/checks/commands.ts:5`, `plan-check.ts:8`, `plan-verify.ts:5`.
  Tests outside `tests/run/`, import paths only: `tests/docs/limits-readme.test.ts:5` and each test that a grep of the moved names finds. `tests/docs/allow1-docs.test.ts:26` reads the path of the allow list in CODEMAP.md: it takes `src/guards/allow-list.ts`.
  Copy the pinning cases with the same titles to `tests/guards/`: from `tests/run/frozen.test.ts` and the allow-list cases of `engine-allow-start.test.ts`; the `globMatch` cases of `tests/run/checks.test.ts` to `tests/utils/`. `frozen.test.ts` is in the slow group (`vitest.config.ts:17`): add the copy there if it uses git repositories in the same way.
  New test file `tests/arch/driverout1-b-guards.test.ts`: `driverout1 AC-3: src/guards imports nothing from src/run`; `driverout1 AC-5: each copied file of guards has its test file in tests/guards`.
Verify: pnpm vitest run tests/arch/driverout1-b-guards.test.ts

## Task 4b: checks get their own files
Workflow: task
Criteria: AC-3, AC-5
Text: Copy (way a) the driver code that `src/checks/` calls. The driver files stay unchanged. Follow "The way of every task".
  To `src/checks/`: `run-check.ts` (`runCheck`, `failingText`, `lintRuns`, types `CheckRun`, `CheckResult`, and the private `dashSafe`, `shellQuote`), `test-timeouts.ts`, `related-files.ts` (`cannotAnalyse`, `directImporters`, `relatedCommand`, `relatedSources`), `test-files.ts` (`changedFiles`, `splitFileCommand`), `spec-ids.ts` (`specAcIds`), `never-fails.ts` (`neverFails`). Export no name that nobody imports.
  Callers to rewrite: `src/checks/commands.ts:2-4`, `norms-run.ts:5`, `norms.ts:8`, `plan-check.ts:7`, `plan-verify.ts:4`.
  Tests outside `tests/run/`, import paths only: `tests/claude/installed-line.test.ts:12`, `tests/hooks/trace.test.ts:189`.
  Copy the pinning cases with the same titles to `tests/checks/`: from `tests/run/checks.test.ts`, `check-silent.test.ts` (not the config cases of Task 3), `q1-related.test.ts`, `split-file-command.test.ts`, the `onlyTestTimeouts` cases of `engine-base-rerun.test.ts`, and the `neverFails` cases of `prompts.test.ts` and `taskplan1-brief.test.ts`.
  New test file `tests/arch/driverout1-b-checks.test.ts`: `driverout1 AC-3: src/checks imports nothing from src/run`; `driverout1 AC-5: each copied file of checks has its test file in tests/checks`.
Verify: pnpm vitest run tests/arch/driverout1-b-checks.test.ts

## Task 5: roles get their own answer schemas and parser
Workflow: task
Criteria: AC-3, AC-5
Text: Copy (way a) what `src/roles/` calls, for the roles implement and review only. The driver files stay unchanged. Follow "The way of every task".
  To `src/roles/`: `answer-schemas.ts` (`roleSchemas`, `validateOutput`), `answer-parse.ts` (`parseImplement`, `parseReview`, `isBlocking`, types `Finding`, `ImplementOutput`, `ReviewOutput`), the parts of `finding-text.ts` and `listed-changes.ts` that these reach, the lists of `core/config/lists.ts` that they need (`SEVERITIES`, `IMPLEMENT_STATUSES` and what they reach), and `conflictText` of `adapters/prompts/prompts-task.ts`. The JSON schema objects given to claude keep their bytes: the test below compares them.
  Callers to rewrite: `src/roles/answer.ts:2-4`, `call-role.ts:5`. After it `src/roles/` has no import of `src/run/`.
  Copy the pinning cases with the same titles to `tests/roles/`: the implement, review, `isBlocking` and `validateOutput` cases of `tests/run/schemas.test.ts`; the cases of `tests/run/ac-titles.test.ts` and `engine-listed-*.test.ts` that call `listed-changes` functions directly; the `conflictText` cases of `prompts.test.ts`.
  If `tests/arch/block-tests.test.ts` reports a duplicate rule list, see "What the scanners say about the copies".
  New test file `tests/roles/driverout1-answer-schemas.test.ts`: `driverout1 AC-3: src/roles imports nothing from src/run`; `driverout1 AC-5: the schemas of implement and review are those of 0.7.2` (the expected objects are written in the test, taken once from the driver file by hand); `driverout1 AC-5: an answer with an unknown status or severity is refused as before`.
Verify: pnpm vitest run tests/roles/driverout1-answer-schemas.test.ts

## Task 6: the three metrics tables that stay move to src/journal
Workflow: task
Criteria: AC-3, AC-6
Text: `evals.csv`, `defects.csv` and `health.csv` get their code in `src/journal/`. `agent-stack metrics` still writes nine files after this task. Follow "The way of every task".
  `git mv` (no driver file uses them): `src/run/reports/metrics/evals-table.ts` and `health-table.ts` to `src/journal/`; `tests/run/metrics2-evals.test.ts` and `metrics2-health.test.ts` to `tests/journal/`.
  Copy (way a): `csv.ts` (23 lines), `defects-table.ts`, and `clean` of `reports/stats/format.ts:16-18` to `src/journal/`. The driver keeps its files: `reports/stats/run.ts:4` and `factory.ts:5` use the defects table. Copy the cases of `tests/run/metrics2-defects.test.ts` with the same titles to `tests/journal/defects-table.test.ts`.
  Callers to rewrite: the three imports in `src/commands/metrics.ts:11-23`; `tests/eval/runner-results.test.ts:5`; the imports of the three tables in `tests/docs/metrics2-readme.test.ts:4-10`. The other imports of that test (the columns of the driver tables) stay until Task 11.
  Before the change, write the fixture: a small input (two eval results, three defect rows, two health lines) and the bytes that the three tables give for it now.
  New test file `tests/journal/driverout1-tables.test.ts`: `driverout1 AC-6: evals.csv, defects.csv and health.csv have the bytes of 0.7.2 for the same input`; `driverout1 AC-3: src/journal imports nothing from src/run`.
Verify: pnpm vitest run tests/journal/driverout1-tables.test.ts

## Task 7: generate, update and the schema know no driver key
Workflow: task
Criteria: AC-7, AC-10
Text: A new `gates.json` and the schema lose the driver keys. This is safe before the removal: a missing key means the default, and the driver has the same defaults in its own code. Follow "The way of every task".
  `src/claude/gates.ts:130-149`: `runSettingDefaults()` loses `fuse`, `smallReviewLines`, `attempts`, `awakeAtGateMin`. The re-export of `driverTargetDefaults` (:148-149) stays until the removal, because `tests/run/` uses it.
  `src/claude/update-gates.ts:69,77-88`: `moveSmallReviewLines` goes; with it `runKeyMoved` in `src/claude/types.ts:51` and its line in `src/commands/update.ts:50,104`. `update` must keep a driver key with any value byte for byte and print no line about it (D6).
  `src/commands/update.ts:150`: the text about a missing `codeBy` names `agent-stack start`, not `/drive`; the value `"driver"` stays (D5).
  `src/claude/harness.ts:145`: the implementer line names the runner (`agent-stack start`), not the driver and `/drive`. `tests/claude/routing-texts.test.ts:97-106` asserts this line, so its strings at :101-104 change in this commit.
  `templates/claude/gates.schema.json`: remove `driverTargets` (:232-246) and, under `run`, `fuse`, `attempts`, `reviewSkip`, `smallReviewLines`, `awakeAtGateMin`. The descriptions at :4, :9, :49, :53, :59, :73, :249, :277-279 and :284 say "the runner" or "the program" where they say "the driver"; check in the runner code that each sentence is true of the runner, else shorten it. `codeBy` (:186-188) keeps its two values. The names `routing`, `specFlow`, `specGate`, `mode` and all keys of S1 stay.
  Old assertions that change. AC-5 names `tests/claude/drive1-update-codeby.test.ts:17`. Not named there, see decision 3: `tests/claude/routing-texts.test.ts:101-104`; `tests/hooks/spec-flow.test.ts:8,49-53` imports `SPEC_FLOWS` from `src/run`: it compares the hook list with the schema enum `specFlow`; `tests/claude/q1-run-settings.test.ts` (the cases of the moved key go); `tests/claude/q1-gates-schema.test.ts`: :9 and :120-130 use `loadRunnerConfig`, :10 and :87 compare `specFlow` with the hook list `SPEC_FLOWS` of `gates-lib.sh`, :46 reads `src/switchboard/run-config.ts`, :90 (fuse) goes, :94-99 (driver targets) goes, :114 reads `src/guards/allow-list.ts`, :161 asks that the README names the key, not its whole description (a fact, not a wording). `specFlow` is read by no code of the runner: `readKeys` finds it in the hooks.
  In `tests/run/`, a case that compares a driver key with `runSettingDefaults()` or the schema goes: `time-targets.test.ts:52-60` (schema `driverTargets`) and `keep-awake-run.test.ts:235-237` (`awakeAtGateMin`). `load-settings.test.ts` stays as it is: its keys are of S1.
  New test file `tests/claude/driverout1-gates-keys.test.ts`: `driverout1 AC-7: generate writes no driver key and the schema describes none`; `driverout1 AC-7: the keys of S1, routing and codeBy have the values of 0.7.2`; `driverout1 AC-10: update keeps each driver key with a bad value byte for byte, prints no line about it and exits 0` (values of the spec: `"fuse": "x"`, `"attempts": 0`, `"driverTargets": 5`).
Verify: pnpm vitest run tests/claude/driverout1-gates-keys.test.ts

## Task 8: the tests of code that stays leave tests/run
Workflow: task
Criteria: AC-3, AC-5
Text: Some files of `tests/run/` hold the only tests of code that stays. Without this task the removal deletes that coverage. Change only tests. Follow "The way of every task".
  Move whole files where every import is kept code; else copy the named cases with the same titles. The kept names are in brackets.
  `process-group.test.ts` moves **whole** to `tests/adapters/`, with its child `tests/run/driver-hup.mjs` to `tests/helpers/`. Its cases cover `runCheck` (:67-126), `callClaude` (:128-175), SIGHUP (:177-206) and `killGroup` (:208-224). The test and the child then import `src/checks/run-check.ts` and `src/adapters/process/signals.ts`. Only this test uses the child. `SLOW` (`vitest.config.ts:21`) takes the new path.
  `fake-claude-roles.test.ts` goes to `tests/helpers/`, because it tests `tests/helpers/fake-claude.mjs`: its `FAKE` import from `engine-fixture` becomes a `new URL`; its last describe (:98-113, about `reviewSkip`) is driver only and is not taken.
  To `tests/adapters/`: `load-guard.test.ts` (`realLoad`), `progress.test.ts` (`parseResult`, `lineSplitter`, `toolLine`, `toolLines`), `q1-tool-loop.test.ts` (`trackRepeat`), `q1-test-file.test.ts`, `skill-tool.test.ts` and `scout-call.test.ts` (`buildArgs`, `allowedCommandLines`), `engine-network.test.ts` (`classify`), `prompts.test.ts` (`loadAgent`, `loadSkill`), `prompts-data-tags.test.ts` (`dataTag`), `workers-prompts.test.ts` (`codemapBlocks`).
  To `tests/shared/`: `env.test.ts` and `engine-env.test.ts` (`toolVersion`), `scout-routing.test.ts` (`checkRouting`), `skip-marks.test.ts` (`SKIP_MARKS`, `CHEAT_PATTERNS`; the comment `src/shared/skip-marks.ts:4` takes the new path). A copy of an `engine-*` file gets a name without `engine-`.
  To `tests/commands/` (new folder): `clean-deprecated-delayed.test.ts`, and from `metrics-command`, `metrics2-command` and `metrics-tasks` the cases of a failed write and of temp file plus rename, for the three tables that stay.
  `normaliseHeader`: copy the case `task-ids.test.ts:43-47` to `tests/adapters/`, because `src/runner/steps.ts:96` uses it. `commitLines`: do not copy its cases; its one user is `runs.csv` (`src/commands/metrics.ts:100`), and Task 11 removes it.
  Added after Task 2: the 13 parser cases of `tests/run/leftovers-read.test.ts` (`procName`, `etimeToAgeSec`, `parseMacList`, `psFailure`, `markReason`, `parseLinuxStat`) go to `tests/adapters/leftovers-read.test.ts` with the same titles. They test `src/adapters/process/proc-list.ts`, which stays. `pnpm check:dead` then names up to 7 exports that only these tests use: import the names from `proc-list.ts` and add each to the baseline `deadEntries`, listed in the commit body. Do not drop the tests.
  First check: `pnpm vitest list` with the new files shows each title in the group it had; `SLOW` gets the new path of each moved slow test. `scripts/arch-baseline.json` `testsLeakTemp` and `eslint-suppressions.json` follow a moved file.
  If another export of kept code turns out to have only driver users, do not copy its tests. List it in the commit body: the export goes in Task 11.
  New test file `tests/arch/driverout1-b-kept-tests.test.ts`: `driverout1 AC-5: each source file of src/adapters and src/shared that tests/run tested on 22/12 has a test outside tests/run that imports it` (the table of file pairs is in the test); `driverout1 AC-3: tests/adapters, tests/shared, tests/helpers and tests/commands import nothing from src/run or tests/run`.
Verify: pnpm vitest run tests/arch/driverout1-b-kept-tests.test.ts

## Task 9: the eval tests and the harness tests stop needing the driver
Workflow: task
Criteria: AC-3, AC-5
Text: After this task the removal deletes whole test files and rewrites few tests. Change only tests and test helpers. Follow "The way of every task".
  `makeFakeExecutable` moves from `tests/run/engine-fixture.ts` to `tests/eval/helpers.ts` (`FAKE` is there, :10); `engine-fixture.ts` imports it back. Rewrite the import in `tests/eval/{answers,cell,effort1-tasks,fake-runs,report,run,runner-e2e,signals}.test.ts`.
  Eval cases. Read each case of `tests/eval/{answers,cell,cleanup-off,signals,run,cli,report,effort1-tasks,fake-runs,task-set}.test.ts`. A case about the eval runner itself (copy, prepare, check, report, results file, signals) passes `--runner` and uses the stub of `tests/eval/runner-helpers.ts`; its title stays. If `runner-*.test.ts` already has the same fact, do not port it: name both titles in the commit body. A case about the driver only (`run --resume`, `--answer`, `cell`, `gate:cleanup-off`, "unexpected driver state") goes to the new file `tests/eval/driver-tries.test.ts` or stays in `answers`, `cell` or `cleanup-off`; Task 11 deletes these four files.
  Harness cases that read the skill `drive` or `bin/run-status`, in files that stay: `tests/claude/harness.test.ts:85`, `routing-texts.test.ts:108-113`, `skill-files.test.ts:169`; `tests/docs/defer1-docs.test.ts:97-100`, `grill1-docs.test.ts:18` (only this line), `hitl-docs.test.ts:9-23` (four cases; the glossary case :25-29 stays), `run-mode-docs.test.ts:27-60,84-92` (the glossary cases :62-82 stay); `tests/hooks/runner-run.test.ts:158-179`. Move each such case, or its drive assertion, to one new file `tests/claude/drive-skill-cases.test.ts`, which Task 11 deletes. A case that tests a list of all skills or bin files stays, and Task 11 removes its one line.
  Must not change: `scripts/eval/` (Task 12), `templates/`, `tests/claude/routing-texts.test.ts:97-106` (done in Task 7).
  New test file `tests/arch/driverout1-b-eval-tests.test.ts`: `driverout1 AC-3: no test outside tests/run and the files of the removal imports src/run or tests/run` (the list of files the removal deletes is in the test, plus `tests/docs/metrics2-readme.test.ts` until Task 11; the test accepts that a listed file is gone later); `driverout1 AC-5: no eval test outside the four driver files starts the run command`.
Verify: pnpm vitest run tests/arch/driverout1-b-eval-tests.test.ts

## Task 10: the wall, and the code map that points at the runner folders
Workflow: task
Criteria: AC-3, AC-4
Text: Prove that nothing outside the driver needs it. Follow "The way of every task".
  `.dependency-cruiser.cjs`: `LINE_FILES` becomes `[]` and `run/adapters` leaves the `pathNot` and the comment of `lineFolderRules()` (:12, :16, :33, :36). The driver rules stay until Task 15a. `pnpm codemap` then changes the lines `CODEMAP.md:20-25`, because `### Layers` is made from these comments.
  `tests/runner/layers.test.ts`: the cases that allow a file of `src/run/` go or turn into a refusal: :103-107 (AC-5 names :106), :110-113, :116-118, :127, :130-135.
  `scripts/codemap.mjs:102-124` (`CARD_ROWS`) must name existing paths, because `checkCardRows` throws for a missing one: check is `src/checks/`; role is `src/roles/` with `ROLE_TOOLS` of `src/adapters/claude/args.ts`; setting is `src/switchboard/` with `DEFAULTS` of `run-config.ts`; report is `src/journal/`; type and constant are the folder that uses them, else `src/shared/`; stop reason is `STOP_NAMES` of `src/switchboard/words.ts`; the gate row goes. The blocks section (:159-175) stays: it is skipped when `src/run/blocks` is missing.
  Change `tests/arch/card-tree.ts:5-23` and `tests/arch/taskplan1-card.test.ts:71-96` in step with the rows. `taskplan1-card.test.ts:55-69` copies the real `src/run/blocks` and `src/run` with `cpSync`: rewrite both cases to temp trees of `seedCardTree` with one folder, or one name, taken out, so they need no driver file. The titles stay. Lines :38-39 wait for Task 11, lines :35 and :46 for Task 15a. Run `pnpm codemap`.
  New test file `tests/arch/driverout1-b-wall.test.ts`: `driverout1 AC-3: outside src/run and tests/run only cli.ts, run.ts, metrics.ts and metrics-end.ts, metrics2-readme.test.ts and the test files of the removal import driver code` (uses `runImports` over `src/` and `tests/`; the allow list may only be a superset, so the test stays green after the removal); `driverout1 AC-3: a runner folder that imports src/run as a value breaks the layer check` (temp tree, as in `tests/runner/layers.test.ts`); `driverout1 AC-4: each path in the rows of "Where a new thing goes" exists and none is under src/run`. The last test reads only that table: `### Layers` (:13-19) still names the driver until Task 15a, and `### Blocks and entry functions` (:42-44) until Task 11.
Verify: pnpm vitest run tests/arch/driverout1-b-wall.test.ts

## Task 10b: kept tests hold the rules that only driver tests held
Workflow: task
Criteria: AC-5, AC-14
Text: Added after the review of the tests of tasks 1 to 10 (120 small breaks of kept code in a copy without the driver; 36 stayed green). Tests only, no change of `src/`. Each new case is proved: break the named line, see the case fail for that reason, put the line back. The proof never breaks code of `src/adapters/process/` or a stop, kill or signal line.
  Must be there before Task 11:
  1. `tests/adapters/claude.test.ts`: `callClaude` with a small `quietMs` and the `quietAfterToolsMs` of the fake: a closed Read gives `quiet`; an open Bash gives `ok`; a closed Bash gives `quiet` (the last one has no test today).
  2. A `claudeRoles` case with a small `quietTimeoutMin` and one with a small `stepTimeoutMin`: `src/roles/call-role.ts:122-123` pass both.
  3. `tests/roles/answer-parse.test.ts`: `verifyProves: false` with no criteria does not block.
  4. The runner stops a silent check at `checkSilentMin` and the reason names that key (pattern: "9: a command over the time limit" in `tests/runner/workflow-safety.test.ts`).
  5. A red check that prints `FAIL x` and then 60 lines: the reason for the next attempt contains `FAIL x`.
  6. `commitPaths(["a.txt"])` with `b.txt` staged: only `a.txt` is in the commit.
  Short cases, one each: `related-files.ts` a failed `git ls-files` throws; `allow-list.ts` exit 1 with no `refused: ` line is a failed check; `lock-file.ts` a malformed run id, and a link error other than EEXIST; `answer-schemas.ts` the types of `needsHumanDecision` and `finding.line`; `answer.ts` the note of an unclear spec; `frozen-manifest.ts` `peerDependencies`; `frozen-config.ts` `tox.ini`, a glob entry, a `../` entry; `routing-check.ts` an unknown key inside a tier.
  Repairs of tests: `tests/adapters/progress.test.ts:23` gets a second result event, so its title is true; the `killGroup` case for pid 1 uses a spy on `process.kill`, so a broken guard cannot signal the processes of the user; `tests/adapters/strip-frontmatter.test.ts:10` and `tempDir` of `tests/eval/helpers.ts:34` remove their temp folders.
  If a new case is red on the code as it is, stop and report: that is a defect, not a test to change.
Verify: pnpm vitest run tests/adapters/claude.test.ts

## Task 11: THE REMOVAL COMMIT, the driver leaves the package (waits for the Owner's yes)
Workflow: task
Criteria: AC-2, AC-6, AC-8
Text: One commit, as close to "only deletes" as it can be. **The Owner must say yes in the chat first; `git rm` is run only after it.** No message of an agent is that yes. Follow "The way of every task", but steps 1 and 5 as written here.
  Before asking: Tasks 1 to 10 are committed, pushed by the Owner and green on CI; the archive check printed 294 (done 22/12). The chat shows the Owner the list below with `git ls-files | grep -c` counts, and the diff of the few edited lines.
  Whole paths that go: `src/run/` (143 files on 22/12, 141 after Task 6); `tests/run/` (197 test files on 22/12, less the ones Tasks 2, 6 and 8 move, plus its helpers); `src/commands/run.ts`; `src/commands/metrics-end.ts`; `src/utils/driver-targets.ts`; `templates/claude/skills/drive/SKILL.md`; `templates/claude/bin/run-status`; `tests/claude/drive1-{chat-mode,docs,parts}.test.ts`, the fourth `drive1-*` file that the spec names, `specs-drive1.test.ts`, `drive-skill-cases.test.ts`; `tests/docs/metrics2-drive-skill.test.ts`, `metrics1-readme.test.ts` (it reads the README text of `metrics archive` and the driver tables); `tests/hooks/{run-status,awake-leftover}.test.ts`; `tests/eval/{answers,cell,cleanup-off,driver-tries}.test.ts`. `signals.test.ts` stays with its ported cases.
  `awake-leftover.test.ts` tests `session-start-context.sh:114-150`, which Task 13 removes; between the two commits those lines have no test.
  Edited files, deletes of lines unless said: `src/cli.ts:10,79-96,156-159`, `:18` (one name) and `:152-153` (the text names three files); `src/commands/metrics.ts` (six tables, `:88-92`, `:99-109`, `metricsArchiveAction` :133-136); `src/claude/gates.ts:148-149`; `src/adapters/git/git.ts:160` (`commitLines`); `vitest.config.ts` (`tests/run` entries of `SLOW` :10-29, `PROCS` :54-59, its uses :75 and :83 and the project :85-88); `package.json:22`; `.github/workflows/ci.yml:78-80`; the `src/run` and `tests/run` keys of `.knip-suppressions.json`, `eslint-suppressions.json` (60 keys on 22/12) and `scripts/arch-baseline.json` (`deadEntries`, `testsLeakTemp`, `dupLists`, `blocksWithoutTest`; `clones` 36 becomes 0); `.jscpd-baseline.json`, and `.jscpd.json` loses `src/run` if jscpd fails for a missing path; `scripts/arch/entry.mjs` only if its scan fails for a missing file; `tests/docs/glossary-words.test.ts:68-69,74,81-82,95-100,104,107-111` and its baseline; `tests/docs/one-name.test.ts:34`; `tests/docs/metrics2-readme.test.ts` (the imports of the driver tables become a written list: the README of `docs/metrics` still names nine tables); `tests/claude/installed-line.test.ts:182,190-197` (the half that reads the driver prompt file; :187 waits for Task 13); `tests/arch/driverout1-b-process.test.ts` (the case "share one answer"); `tests/arch/codemap.test.ts:96`; `tests/arch/taskplan1-card.test.ts:38-39` (the blocks section is empty now); `CODEMAP.md` by `pnpm codemap`.
  `pnpm check:dead` can name exports of kept code that only the driver used, for example `cleanupOn`, `cleanupIsOff`, `turnCleanupOff`, `MARK_TOKEN`, `inhibit`, `processSet`, and the list of Task 8: remove `export`, or the function with its tests, and list each in the commit body.
  Added after the review of tasks 1 to 10 (a trial removal in a copy):
  - The three comments that name `src/run` in kept files change in this commit, not in Task 17: `src/guards/acceptance-mark.ts:28`, `src/guards/machine.ts:4`, `src/roles/diff.ts:19` with its line in `tests/docs/one-name.test.ts:33`. Else the source map in `dist` names them and the `grep` below fails.
  - `endRun` leaves `SHARED_BLOCKS` in `scripts/arch/block-tests.mjs`.
  - `.jscpd.json` loses `src/run`: jscpd fails for a missing path (proved).
  - `src/commands/metrics.ts` takes `clean` from `src/journal/clean.ts`; its header comment and the unused `now` of `MetricsIo` follow.
  - Exports of kept code that lose their last user. knip names 18 and 3 types: besides the examples below `cutTarget`, `markedCardLines`, `commitSubject`, `codemapCard`, `loadSkillRules`, `mapSection`, `METRICS_DIR`, and `MID`, `TIERS`, `COMPLEXITIES`, `parseRoute`, `show`, `Tier`, `Complexity`, `Route` of `src/shared/routing-check.ts`. For each: used in its own file, then only the word `export` goes; used nowhere, then it goes. The old scanner names 43; those that knip does not name get an entry in `deadEntries` here, and Task 11b removes them.
  Added in Task 9: the line of `drive-skill-cases.test.ts` leaves `SLOW`; the scripts of `test-conflict` and `auth-boundary` in `tests/eval/scripts/` have no user after `driver-tries.test.ts` is gone, so they go too, after a grep.
  Stays: `tests/helpers/allowed-memo.ts`, its test and `allowed-memo.setup.ts` with its line in `vitest.config.ts:83`. After the removal the memo does nothing, because no `engine-*` test is left. But the phase A test `driverout1-env-prompts.test.ts:11-13` asserts that the three files exist, and AC-1 stays proved by it. A later cleanup removes all of them together.
  Must not be in this commit: hooks, harness Markdown, the driver rules of `.dependency-cruiser.cjs`, `docs/` texts, `scripts/eval/`.
  New test file `tests/arch/driverout1-removed.test.ts`: `driverout1 AC-2: the seven paths of the driver are not in the tree`; `driverout1 AC-2: there is no vitest project procs, no script test:procs and no CI step that runs it`; `driverout1 AC-8: agent-stack run and agent-stack metrics archive end with exit 1, an error of commander on stderr and no new file` (parse with the built CLI helper `tests/built-cli.ts`; then the file belongs to the slow group, so add it to `SLOW`); `driverout1 AC-8: --help lists no run`; `driverout1 AC-8: tsup cleans its output folder before a build`; `driverout1 AC-6: metrics writes only three files and leaves the bytes of the six driver tables`.
  Checks before asking and again before the commit: the four static checks; this Verify; `pnpm vitest run tests/arch tests/docs` (also the six phase A files `driverout1-*.test.ts`); each edited test by name; `pnpm build`, then `grep -rl "src/run/" dist` prints nothing; `git diff --cached --stat -- docs/metrics` is empty; `git diff --cached --numstat` shows added lines only in the files named above.
  Commit message: `refactor(driverout1)!: remove the old driver src/run and the run command`. Body: what went, the number of files and lines, the archive path, "the last version with the driver: tag v0.6.14, commit 41751d86", the Owner's yes with its date, each baseline before and after.
Verify: pnpm vitest run tests/arch/driverout1-removed.test.ts

## Task 11b: kept files lose the functions that only the driver called
Workflow: task
Criteria: AC-2
Text: Added after the review of tasks 1 to 10. The Owner sees the list of this task together with the list of Task 11, and one yes covers both. A function of kept code with no caller in `src/`, only in tests, goes with the test cases that call only it. Known: `baseRef`, `branchExists`, `checkout`, `createBranch`, `diffLines`, `diffStat`, `restorePaths`, `slugify`, `softReset` of `src/adapters/git/git.ts`; `loadSkill` of `prompt-load.ts`; `requireHarness` of `src/shared/command.ts` (then its text leaves Task 17). Also `commands.related` and `commands.full` of `src/switchboard/run-config.ts:144-145`: no kept code reads the two values; confirm it with a grep before they go. An export that a test needs to reach code that runs stays, with its entry in `deadEntries` (for example `metricsCommand`, the parsers of `proc-list.ts`). The commit body names each function and each test title that goes.
Verify: pnpm check:dead

## Task 12: the eval runner starts only the runner
Workflow: task
Criteria: AC-13
Text: `node scripts/eval.mjs` has one path. Push this commit together with Task 11: between the two, an eval without `--runner` calls a command that does not exist. Follow "The way of every task".
  `scripts/eval/try.mjs`: `driverTry` (:94-106), `readOutcome` (:48-86) and `DRIVER_COMMIT` (:17-20) go; :123 and :132 always use `runnerTry` (:108-113). `scripts/eval/checks.mjs:10,13,108,173,203`, `common.mjs:19-24`, `report.mjs:58,96,108-109` and `scripts/eval.mjs:2,55` lose their driver parts. A results file of an old driver try stays readable (`tests/eval/runner-results.test.ts:27`). `--runner` stays accepted and changes nothing, so `scripts/release-check.mjs` stays as it is. The keys `mode`, `answers`, `cell` and the top `expect` of `evals/tasks/*/task.json` stay valid and are not read. If a task has no `runner` object, the eval names the task and fails (all 8 have one today).
  `tests/eval/runner-flag.test.ts:45-46` (the driver half of the case) goes.
  Added in Task 9: `runner-flag.test.ts` "22.1: with no flag..." and `runner-results.test.ts` "22.7: a run of the driver has no program key" also start a try without `--runner`; the first turns into the case of one path, the second reads a stored results file instead. Then the list `NO_RUNNER` of `tests/arch/driverout1-b-eval-tests.test.ts` goes.
  New test file `tests/eval/driverout1-one-path.test.ts` with the stub of `runner-helpers.ts`: `driverout1 AC-13: an eval with and without --runner calls agent-stack start with the same arguments`; `driverout1 AC-13: no file of scripts/eval starts agent-stack run`.
Verify: pnpm vitest run tests/eval/driverout1-one-path.test.ts

## Task 13: the hooks and bin files of the harness know only the runner
Workflow: task
Criteria: AC-5, AC-11, AC-12
Text: Change the harness source in `templates/claude/`, never the installed `.claude/`. All scripts stay bash 3.2 compatible. Follow "The way of every task".
  `hooks/gates-lib.sh`: `driver_run_on_branch` (:334-364) goes. `runner_run_on_branch` (:319-332) keeps its body. The branch of `active_stage` that reads a driver run file (:261-262, :266-272) goes. Comments :241 and :316 name no driver file.
  `hooks/spec-gate.sh`: :46 and :73 call `runner_run_on_branch`. This is the behaviour of today for the runner, because the old function asked it first for every mode but task. The block text (:52) says that only a run of the runner edits code here and names `agent-stack start <workflow> "<task>"`; the reasons `$why` (:47-51), the value `"driver"` and the emergency exit stay. Comments :11, :14-16, :38-39, :72 follow.
  `hooks/guard-bash.sh`: these go: `DRIVER` (:37-39), `cmd_unquoted` (:43, its only user is the joined-command rule), `DRIVER_READONLY`, `driver_readonly` and the joined-command rule (:117-129), and the absolute `cli.mjs` rule (:238-265). **These stay:** `cmd_trim` (:41-42, used at :61 and :200), `STX` and `expand_word` (:160-169, used by `cli_ours`), and the rule that only a human runs `accept` and similar commands (:132-136). Comments :40, :44, :59, :132, :136 name neither the driver nor `cmd_unquoted`.
  `hooks/guard-file.sh:119-125`: the rule for `.claude/tmp/runs/*` stays (D3); its text says that only `agent-stack start` and `resume` write the lock there.
  `hooks/session-start-context.sh`: the keep-awake block (:114-150) goes. In :95 the words "(gate:spec-approve)" go: the text ends "then the human approves it."
  `bin/verify`, `bin/trace`, `bin/allowed`: only comment and hint lines change (H10). The hint of `bin/verify:214` becomes: "→ $id failed twice: escalate — a retry runs on the model of `routing.retry` in .claude/gates.json (see /plan)." The assertion `routing-texts.test.ts:92` stays green.
  Old tests. AC-5 names: `tests/hooks/runner-run.test.ts:111`, `run-hooks.test.ts:211,216,272,301,329,365`, `codeby-default.test.ts:80`, `tests/runner/lock-hook.test.ts:47`, `tests/e2e/generate.test.ts:53`. Not named there, see decision 3:
  - `run-hooks.test.ts`: the helper `writeRun` (:44-51) writes a run of the runner, `.claude/tmp/workflow-runs/<id>/run.json` with id, status and branch. So the cases of a live run keep their facts: no variable, a malformed id, a dead pid, a pid of 0, -1, "123", 1.5 or null, another branch, a detached HEAD, a status that is not working (:76-81, :90-97, :99-154, :163-178, :333-338, :422-430). :208-217 and :260-273 stay without the mode field. Only the cases of old mode words and of the old name scheme go: :83-88, :156-161, :193-206, :219-258, :275-312 (with :301, which AC-5 names). Texts change at :329, :365, :416.
  - `codeby-default.test.ts`: the helpers (:57-65, :173) write a run of the runner; the loop :135-150 loses its modes and stays; :167-198 stay. :152-164 runs without `AGENT_STACK_RUN` under each `codeBy`. Its first half (code is "not merged" without a spec) becomes one case with `codeBy` "anyone": under the other values `spec-gate` now stops earlier with its own text. Its second half (a live run skips the stage checks) stays for each value.
  - `codeby-open.test.ts`: the helper :59-67 goes. :198-213 runs without `AGENT_STACK_RUN` and becomes one case with `codeBy` "anyone": writes of the spec and the glossary pass, a code edit gives "not merged". The other values stay covered by :216-232.
  - `spec-flow.test.ts`: :39-45 and :156-170 take the stage from the driver run file: these cases go. :70-71 take the new text of `session-start-context.sh:95`.
  - `runner-run.test.ts:51`: the helper calls `runner_run_on_branch`; the driver half of :123-140 goes. In `q1-guards.test.ts` the two describes of the driver rules go (:91-205); every case there runs the old command.
  - `tests/docs/glossary-words.test.ts:70-73,88-94`: entries of removed lines go.
  Tests that pin the implementer or grill sections, so that Task 14a can change them: `tests/claude/grill1-templates.test.ts:17,25-27`, `tests/claude/installed-line.test.ts:185-188` (only the line about "Under the driver"), `tests/docs/portability-docs.test.ts:60` (it asks for a next heading, not for its name). `tests/docs/grill1-docs.test.ts:16` reads an old CHANGELOG entry and stays.
  New test file `tests/hooks/driverout1-harness.test.ts` (slow group by its folder; one file, so that one Verify covers both criteria): `driverout1 AC-12: a live run of the runner on this branch passes spec-gate in each specGate mode`; `driverout1 AC-12: the same run passes with the gates-lib.sh of 0.7.2` (copies of the old `gates-lib.sh` and `spec-gate.sh` under `tests/fixtures/`, taken before the edit; if `tests/docs/glossary-words.test.ts` counts an old word in them, add an entry with this reason); `driverout1 AC-12: with no live run the block names agent-stack start and not /drive or agent-stack run`; `driverout1 AC-12: a run file of the old driver opens nothing`; `driverout1 AC-11: update deletes an unchanged skill drive and bin/run-status, and keeps and names a changed one` (`src/claude/update-plan.ts:204-216` needs no change; this case may be green before the task).
  These start no driver, so run them by name before the commit: `tests/hooks/{run-hooks,runner-run,codeby-default,codeby-open,spec-flow}.test.ts`, `tests/hooks/q1-guards.test.ts`, `tests/runner/lock-hook.test.ts`, `tests/e2e/generate.test.ts`. The last one needs `pnpm build` if it starts `bin/cli.mjs`.
Verify: pnpm vitest run tests/hooks/driverout1-harness.test.ts

## Task 14a: the agents, skills and shared rules of the harness name the runner
Workflow: docs
Criteria: none
Text: Change only Markdown of `templates/claude/`. No file may hold the word "driver", `/drive`, `run-status` or `agent-stack run` after it, except the value `"driver"` of `codeBy` in quotes. Find the lines with a grep of these words.
  `agents/implementer.md`: the section "Under the driver" (:44-55) goes. Its rules move into "Under the runner (`agent-stack start`)": run only the commands the prompt lists and never `.claude/bin/verify`; run the task's verify, "never the full test command" (these exact words; `Verify:` looks for them), because the runner runs that; answer with `status` DONE, BLOCKED or TEST_CONFLICT (then `conflict` with the test, the criterion and the reason), `testChanges`, a report, a commit type and a subject. The `task_brief` rule goes. The lines "Two programs call you" and the two bullets (:59-62) go, and the sentence about "the driver" in :64 goes. The rules at :66 and :67 stay word for word. The rule at :68 says "You do not run them" about the checks; change it so that it does not contradict the new rule: the role runs the task's verify; the runner runs the checks, the review and the commit. :9 also names the driver.
  The description of `implementer.md` (:3) becomes: "The runner (`agent-stack start`) runs it with the model of its role in the switchboard; in a chat, .claude/gates.json → routing picks its model and effort." The assertion `tests/claude/routing-texts.test.ts:94` needs ".claude/gates.json → routing" there.
  `skills/plan/SKILL.md`: the skill and `subtasks.json` stay; only its driver lines go (:29, :49, :54, :58, :63, :66, :74-77, :101). The sentence at :75 becomes exactly: "If a task fails `verify` twice, use the model of `routing.retry` for the next attempt (`.claude/bin/verify` prints the hint)." The assertion `routing-texts.test.ts:93` reads it and stays unchanged.
  `skills/spec/SKILL.md` (:39, :78, :103-104, :120), `skills/grill/SKILL.md` (its section "Under the driver", :53), `_normative.md` (:28, :46, :52, :77-79): the driver lines say what the runner or a human in the chat does; if a line has no meaning without the driver, it goes.
  `agents/spec-reviewer.md` and `agents/line-spec-reviewer.md` (:3): both stay; each description says who uses it without the driver (the skill `spec` uses the first, the workflow `spec` of the runner the second).
  Added in Task 8: `skills/plan/SKILL.md` names the forms of a verify that cannot fail. The one test that compared this list with the code goes with `tests/run/prompts.test.ts:192-202`. Write it again in `tests/checks/never-fails.test.ts`: each form that the skill names is refused by `neverFails` of `src/checks/never-fails.ts`. The other cases about texts of agents and skills pin only wording and are not kept.
  Added in Task 7: no code of the runner reads the key `language` of `gates.json`; only the driver and the skill `drive` did. The key stays in 0.7.3, as `routing` does. The report names each kept text that still uses it, or says that there is none.
  Check: `pnpm vitest run tests/claude/harness.test.ts tests/claude/skill-files.test.ts tests/claude/routing-texts.test.ts tests/claude/grill1-templates.test.ts tests/claude/installed-line.test.ts tests/docs`.
Verify: grep -q "never the full test command" templates/claude/agents/implementer.md

## Task 14b: the prompt of the implementer has the rules of the runner and no driver word
Workflow: task
Criteria: AC-15
Text: The agent file of Task 14a says "the runner" everywhere, so the prompt no longer translates it. Follow "The way of every task".
  `src/roles/prompt.ts:47`: the words `where it says "the driver", the runner is meant` go. If the sentence has no other content, the whole sentence goes. Nothing else in the prompt changes.
  New test file `tests/roles/driverout1-implement-prompt.test.ts`: `driverout1 AC-15: the prompt of implement from the shipped implementer.md has the three rules, no heading "Under the driver" and no word driver`. Test the facts by their names in backticks (`.claude/bin/verify`, `DONE`, `BLOCKED`, `TEST_CONFLICT`, `testChanges`), not by whole sentences.
Verify: pnpm vitest run tests/roles/driverout1-implement-prompt.test.ts

## Task 15a: the layer rules, the clone check, the scanners and the code map forget src/run
Workflow: task
Criteria: AC-2, AC-3, AC-4
Text: Clean the tools of this repository. Follow "The way of every task".
  `.dependency-cruiser.cjs`: the seven driver rules (:72-125), `DRIVER_FILE` (:10), `LINE_FILES` (:12) and their comments go. The rules of the runner folders, of the shared kernel and of `src/adapters` stay. The rule `installer-does-not-use-the-driver` (:66-71) stays for `src/commands/`: its target becomes `^src/commands/`, its name `installer-does-not-use-the-commands`, its comment says the same. `scripts/arch/layers.mjs:23` has the same rule under its old name and follows.
  `tests/arch/deps-rules.test.ts`: the cases of the driver layers go (:91-163, :264-270) with their tables (:73-88). The cases that test how depcruise reads an import (type-only, both kinds, re-export, many lines, dynamic, a path that leaves and re-enters, :210-262) are not about the driver: they keep their titles and use `src/adapters` importing `src/commands`. The case :165-181 keeps the `src/claude` half with the new rule name and loses the `src/run` half; then remove `deps-rules.test.ts` from the constant of `tests/helpers/run-imports.ts`.
  `scripts/codemap.mjs`: the blocks section (:159-175) and the driver entries of `ENTRY_GUARDS` go; the text at :96 says "Regression task set for the runner". Run `pnpm codemap`: `### Layers` (`CODEMAP.md:12-19`) has no driver line then. `tests/arch/taskplan1-card.test.ts:35,46` (the driver layer line, and `## Blocks` with `driverCheck`) and `tests/arch/codemap.test.ts` change in step.
  Added in Task 10: `tests/runner/layers.test.ts:103-107` asserts the rule `driver-does-not-use-the-line`; the case goes with the rule. `LINE_FILES` is an empty list since Task 10. The `layers` rules about `src/run` and the driver keys in this repository's own `.claude/gates.json` are the Owner's to remove: the chat prepares the whole new file and one `cp` command.
  Clone check: `.jscpd.json` `path` becomes `src/adapters` and the six runner folders (`runner`, `guards`, `checks`, `roles`, `switchboard`, `journal`); the ignore of `transitions.ts` goes. Write the baseline once again: `pnpm exec jscpd --baseline .jscpd-baseline.json --update-baseline`. The commit body gives the count before (14 fingerprints on 22/12, less those the removal took) and after (measured). The number may rise, because six folders are read for the first time. Do not fix clones here.
  `scripts/arch/entry.mjs` (`driverCheck`, `recordGate` and their file lists), `layers.mjs:28-45`, `clones.mjs:2,18,43`, `tests.mjs:21-22`, `block-tests.mjs`, `scripts/audit-release.mjs:41,45,49`, `scripts/arch-baseline.json`: the driver entries go. The old scanners themselves stay (see "Technical defaults"): if one has no folder left to read, point it at the paths of `.jscpd.json`. Tests in step: `tests/arch/arch-scan.test.ts:90-114`, `layers.test.ts`, `old-scanners.test.ts`, `block-tests.test.ts`, `clones-tool.test.ts:2-3`.
  New test file `tests/arch/driverout1-tools.test.ts`: `driverout1 AC-2: no rule of .dependency-cruiser.cjs names src/run` (read the rule objects: their paths, names and comments); `driverout1 AC-3: .dependency-cruiser.cjs, .jscpd.json, knip.json, .knip-suppressions.json, vitest.config.ts, package.json and scripts/arch name no path under src/run or tests/run`; `driverout1 AC-3: the clone check reads src/adapters and the six runner folders, and each path exists`; `driverout1 AC-4: each path of the whole card in CODEMAP.md exists and none is under src/run` (now with `### Layers`; Task 10 covered only one table).
Verify: pnpm vitest run tests/arch/driverout1-tools.test.ts

## Task 15b: no test asks a document for a driver fact
Workflow: task
Criteria: AC-5
Text: Free the document tests, so that Task 16 can change the texts. Remove or change only the named assertion; every other case keeps its title. Follow "The way of every task".
  `tests/docs/defer1-docs.test.ts:91-95`: the README sentence about the limit at a gate goes. `tests/docs/review1-docs.test.ts:54-61`: the "Under the driver" sentences of glossary entries go. `tests/docs/metrics2-readme.test.ts:51-58`: the glossary entry Metrics tables names three files; the case :47-49 keeps nine names, because `docs/metrics/README.md` still describes the six frozen tables. `tests/claude/specs-effort1.test.ts:146-148`: the words "routing cell" of the glossary entry Eval task go. `tests/claude/docs-sandbox-linux.test.ts:36-46`: it finds the README item by a sentence about the driver; it finds it by "token file" instead.
  No change, because they assert no driver fact of a document that Task 16 changes: `grill1-docs`, the glossary cases of `run-mode-docs` (:62-82), `preflight.test.ts:370`, `docs-probe`, `docs-sandbox1`, `permissions-channels`, the glossary case of `routing-texts`. `causes-docs`, `contributing` and `rename-by-mark` were read only in part: read them, and change one only if it asserts a driver line of README, CONTRIBUTING, GLOSSARY or `docs/architecture.md`. A test that reads an old spec or an old CHANGELOG entry stays.
  New test file `tests/arch/driverout1-doc-tests.test.ts`: `driverout1 AC-5: no test asks a document for a driver fact`. It holds a table of the five test files and the string that each asserted before, and checks that the string is gone from the file. It is red before the task.
Verify: pnpm vitest run tests/arch/driverout1-doc-tests.test.ts

## Task 16: the documents say that the driver is gone
Workflow: docs
Criteria: none
Text: Change only the files below. Old CHANGELOG entries, old specs, retros, `docs/defects.md` and other ADRs stay as history. Use the words of the glossary.
  `README.md`: no part about `agent-stack run`, `/drive`, `run-status`, `metrics archive`, the SLO or `driverTargets`; `metrics` writes three tables; the last version with the driver is `v0.6.14` (commit `41751d86`). The table of settings has the keys and descriptions of the new schema.
  `CONTRIBUTING.md`: no driver step; the eval runner runs only through the runner; no `test:procs`.
  `CODEMAP.md`: regenerated by `pnpm codemap`, never by hand.
  `docs/architecture.md`: the runner folders with `src/adapters/`; the lock stays `.claude/tmp/runs/lock`; no driver part.
  `docs/GLOSSARY.md`: **Runner** names `src/adapters/`; the driver words move under one heading "Old driver (removed in 0.7.3)"; **Metrics tables** names three tables; **Run archive** says that no new archive is made. Old specs link to these terms, so no term is deleted. The glossary cases of `tests/docs/run-mode-docs.test.ts:62-82` and `hitl-docs.test.ts:25-29` read some of these entries: keep their facts.
  `docs/adr/0001-pipeline-driver.md` and `docs/adr/0004-chat-writes-no-code.md`: the status line says that the driver was removed in 0.7.3. `docs/adr/0020-switchboard-holds-the-workflow.md`: the deviation of D2, first the move and then the removal, approved by the Owner on 22/12/2026.
  `docs/metrics/README.md`: the six tables of the driver are frozen history; three tables are still written.
  `CHANGELOG.md`, entry 0.7.3: what went; where the driver stays readable (tag `v0.6.14`, commit `41751d86`); `update` removes the skill `drive` and `bin/run-status`; a `statusLine` that names `run-status` in `settings.local.json` must be removed by hand; the driver keys of `gates.json` are no longer read.
  The same CHANGELOG entry warns about an edited hook: if a user changed `.claude/hooks/spec-gate.sh`, `update` keeps that old file. It calls `driver_run_on_branch`, which the new `gates-lib.sh` does not have, so it blocks each edit of the runner (it fails closed; nothing opens by mistake). The way to fix it: move the file aside (`mv .claude/hooks/spec-gate.sh .claude/hooks/spec-gate.sh.old`), run `agent-stack update`, then put the own change back into the new file. Or replace `driver_run_on_branch` by `runner_run_on_branch` in the old file by hand.
  Check: `pnpm vitest run tests/docs` and `tests/claude/{causes-docs,contributing,docs-probe,docs-sandbox1,docs-sandbox-linux,permissions-channels,rename-by-mark,specs-effort1,routing-texts}.test.ts`. A red test here means a lost fact of the runner: put the fact back; do not change the test.
Verify: grep -q "Old driver (removed in 0.7.3)" docs/GLOSSARY.md

## Task 17: no text of the code names the driver, and the closing tests hold it
Workflow: task
Criteria: AC-3, AC-4
Text: Texts, comments and the tests that keep the driver out. Follow "The way of every task".
  Texts that a user can see: `src/adapters/process/outer-sandbox.ts:65`, `src/adapters/process/proc-list.ts:131`, `src/shared/command.ts:109` (gone, if Task 11b removed `requireHarness`), and `src/checks/run-check.ts:165` ("the driver quotes it"; added after the review of tasks 1 to 10). They say "agent-stack". Find the tests that pin each text with a grep and change only that text there; `tests/shared/command.test.ts:113,120` pins the third one ("this driver needs"). See decision 3.
  Comments: about 45 lines in `src/` (grep of the word `driver`), among them `src/adapters/**`, `src/checks/commands.ts:16,53`, `src/claude/gates.ts:13-32,127`, `src/claude/update-gates.ts:99`, `src/guards/{acceptance-mark.ts:28,configs.ts:12,machine.ts:3-15,work-tree.ts:2}`, `src/roles/diff.ts:19`, `src/runner/{lock.ts:2,91,104,steps.ts:95}`, `src/shared/**`, `src/switchboard/load.ts:90`; and the comments of 13 files in `scripts/`. A comment that explains a behaviour keeps the reason and loses the driver. `src/roles/diff.ts` and `tests/docs/one-name.test.ts:33` change together. Two rules that say "merge when the old driver goes" (`acceptance-mark.ts:28`, `configs.ts:12`) lose the note; the merge is not part of this story.
  The value `kind: "driver"` in `scripts/eval/child.mjs:81`, `scripts/eval/try.mjs:111` and `scripts/release-check/paid.mjs:87` becomes `"cli"`, with every place that compares it (`try.mjs:97` left in Task 12). No test and no stored file names the value (grep, 22/12).
  New test file `tests/arch/driverout1-words.test.ts`: `driverout1 AC-3: no line of the package, the scripts and the config files names a command or a path of the driver` (the regular expression and the file list of AC-3); `driverout1 AC-3: the word driver is only on the lines of the allow list`: each entry has a reason and must still match a line; it holds the value `"driver"` of `codeBy` (`src/claude/gates.ts`, `src/commands/update.ts`, the schema, `spec-gate.sh`, `scripts/` if any) and the check of a 0.7.2 run folder (`src/runner/lock.ts:92`); `driverout1 AC-3: no file under tests imports src/run`; `driverout1 AC-4: each agent-stack command and each src path in README, CONTRIBUTING, CODEMAP, docs/architecture.md and templates/claude is in src/cli.ts or in the tree` (a path with `<` or `*` is a pattern, not a path).
Verify: pnpm vitest run tests/arch/driverout1-words.test.ts

## Risks

| Risk | Task that handles it |
| --- | --- |
| A path that the type check does not see (`vi.mock`, `new URL`, a source file read as text) | 1 (helper `runImports`), 9, 10; `installed-line.test.ts:182` in 11 |
| Two memos of the mark check after the move | 2: the memo moves with its four functions, and a test reads it through both files |
| A moved test file that no vitest group collects | 8: `pnpm vitest list` shows each title in its group; `SLOW` gets the new paths |
| A changed slow test is red only on CI | step 5 of the way: run it here by name if it does not start the driver |
| CI is red for "no test files" in `procs` | 11: project, script and CI step go in the same commit |
| knip or the old dead scanner names an export after a cut | each cut exports only used names; 11 removes the exports that only the driver used |
| Clone counts change | 11 (`clones` 36 to 0), 15a (new path, count before and after in the commit body) |
| Coverage of kept code is lost with `tests/run/` | 8, with a table test |
| `scripts/eval.mjs` breaks after the removal | 9 and 12; push 11 and 12 together |
| `scripts/release-check.mjs` breaks | 12 keeps `--runner`; hand step 6 runs it live |
| `agent-stack metrics` writes other bytes | 6 pins the bytes; 11 pins the untouched six tables |
| A user's old `gates.json` is refused or changed | 3 (runner), 7 (`update`) |
| A lock left by a 0.7.2 driver | 1: refused with a text that helps, for a live and a dead pid |
| A project with an old `gates-lib.sh` | 13: a case with the file of 0.7.2 |
| A project with an edited `spec-gate.sh` and the new `gates-lib.sh`: the runner's edits are blocked | 16: the CHANGELOG says how to fix it |
| A stale `dist/` gives a false green | step 6 of the way; `pnpm build` before tests that start `bin/cli.mjs` |
| Two copies of one function drift between Task 3 and Task 11 | no other change of `src/run/` until the removal |

## Needs a human decision (needsHumanDecision)

**Decided:** on 22/12/2026 the Owner said yes to all three decisions below, in the chat. The yes for Task 11 is separate and
is not given yet.

1. **Cuts before the removal.** D1 puts every cut and every home in a runner folder after the removal commit. This plan
   changes that order: it makes them before it, with temporary copies. → Yes: the removal is then only deletes, and each step
   is green. The copies live from Task 1 to Task 11. The other way is an exception in the rule `driver-does-not-use-the-line`:
   fewer copied lines, but a weaker layer rule.
2. **Four rows of the homes table differ.** `leftovers.ts` and `process-watch.ts` are cut, not moved whole; `time.ts` gets no new
   home, because only the driver uses it; `gates-raw.ts` is copied; `engine-fixture.ts` goes with the driver and only
   `makeFakeExecutable` stays. → Yes, and the Owner amends the table by his word.
3. **The list of AC-5 is too short.** → A case that tests only the driver goes; any other case keeps its title and changes only
   the named fact. The Owner amends AC-5 with this full list:

   | Test file | Lines | Task |
   | --- | --- | --- |
   | `tests/claude/routing-texts.test.ts` | 101-104; 108-113 leave with the skill `drive` | 7, 9 |
   | `tests/claude/q1-run-settings.test.ts` | the cases of the moved key | 7 |
   | `tests/claude/q1-gates-schema.test.ts` | 9-10, 46, 87, 90, 94-99, 114, 120-130, 161 | 7 |
   | `tests/claude/drive1-chat-mode.test.ts` | 42: the text of `harness.ts` that Task 7 changes (added in Task 7, after the Owner's yes; the file goes in Task 11) | 7 |
   | `tests/hooks/spec-flow.test.ts` | 8, 49-53 / 39-45, 70-71, 156-170 | 7 / 13 |
   | `tests/claude/harness.test.ts`, `skill-files.test.ts` | 85 / 169 | 9 |
   | `tests/docs/{defer1,grill1,hitl,run-mode}-docs.test.ts` | 97-100 / 18 / 9-23 / 27-60, 84-92 | 9 |
   | `tests/eval/{run,cli,report,signals,effort1-tasks,fake-runs,task-set}.test.ts` | driver cases, listed by Task 9 | 9 |
   | `tests/eval/{start,runner-outcome}.test.ts` | `start` ran the driver and was not named: its cases pass `--runner` now, with the estimate of the runner; `runner-outcome` only gained cases (added in Task 9, after the Owner's yes) | 9 |
   | `tests/eval/{runner-flag,runner-results}.test.ts` | 45-46 and "22.1: with no flag" / "22.7: a run of the driver" (the last two added in Task 9, after the Owner's yes) | 12 |
   | `tests/runner/workflow-safety.test.ts` | 12-13, 24-25: the refusal of a missing `routing`, which AC-10 removes (found by Task 3, added after the Owner's yes) | 3 |
   | `tests/runner/layers.test.ts` | 103-135 | 10 |
   | `tests/docs/allow1-docs.test.ts` | 26, 31: the new folder of `allow-list.ts` (found by the review, after the Owner's yes) | 4a |
   | `tests/run/cycle-attempts.test.ts` | 58: a new `gates.json` has no `run.attempts` (red on CI, after the Owner's yes; the file goes in Task 11) | 7 |
   | `tests/child-env.test.ts` | 15: the new path of a moved test (found by the review, after the Owner's yes) | 8 |
   | `tests/guards/fixed-in-code.test.ts` | new exceptions for the constants that moved out of `src/run`, each with its reason (found by the review, after the Owner's yes) | 3-6 |
   | `tests/claude/q1-gates-schema.test.ts` | the exemption `top.add("language")`: no code of the runner reads the key (found by the review, after the Owner's yes) | 7 |
   | `tests/claude/q1-run-settings.test.ts` | "cycle1 AC-12: update adds run.attempts and never reviewSkip" is gone and DEFAULTS has no driver keys (found by the review, after the Owner's yes) | 7 |
   | `tests/arch/taskplan1-card.test.ts` | 55-69, 71-96 / 38-39 / 35, 46 | 10 / 11 / 15a |
   | `tests/docs/metrics1-readme.test.ts` | the whole file goes | 11 |
   | `tests/docs/{metrics2-readme,glossary-words,one-name}.test.ts` | entries of the driver | 11, 13, 15b, 17 |
   | `tests/claude/installed-line.test.ts` | 182, 190-197 / 185-188 | 11 / 13 |
   | `tests/hooks/run-hooks.test.ts` | 44-51, 76-178, 193-312, 333-338, 416, 422-430 | 13 |
   | `tests/hooks/runner-run.test.ts` | 158-179 / 51, 123-140 | 9 / 13 |
   | `tests/hooks/codeby-default.test.ts` | 57-65, 135-198 (with 152-164) | 13 |
   | `tests/hooks/codeby-open.test.ts` | 59-67, 198-213 | 13 |
   | `tests/hooks/q1-guards.test.ts` | 91-205 (the spec names these cases, without lines) | 13 |
   | `tests/claude/grill1-templates.test.ts`, `tests/docs/portability-docs.test.ts` | 17, 25-27 / 60 | 13 |
   | `tests/arch/{deps-rules,arch-scan,layers,old-scanners,block-tests,codemap,clones-tool}.test.ts` | driver entries | 11, 15a |
   | `tests/docs/{defer1,review1}-docs.test.ts`, `tests/claude/{specs-effort1,docs-sandbox-linux}.test.ts` | 91-95 / 54-61 / 146-148 / 36-46 | 15b |
   | tests that pin the four texts of Task 17 | found by grep; `tests/shared/command.test.ts:113,120` is one | 17 |

**A separate yes:** Task 11 deletes files. The Owner gives this yes in the chat when he sees its list, not with this plan.

## Technical defaults (no decision needed)

- **One release.** The Owner decided on 19/12 that no tag comes before the driver is gone. All tasks go into 0.7.3.
- **The old scanners of `scripts/arch/` stay** in this story, though jscpd, knip and dependency-cruiser are to replace them. Only
  their driver entries go. Their removal is another task.

## Hand steps of the Owner

1. B0, the archive: **done** on 22/12, the check printed 294.
2. After Task 10: push the branch (`git push origin release/0.7.3`) and wait for a green CI.
3. The yes for Task 11, in the chat, after reading its list and the diff of the edited lines.
4. After Task 12, and again after Task 17: push and wait for a green CI.
5. After Task 17, in this repository: `pnpm build`, then `node bin/cli.mjs update`. The chat reads the diff of `.claude/`, then
   commits it. If `.claude/settings.local.json` has a `statusLine` that names `run-status`, remove that key by hand.
6. `node scripts/release-check.mjs`; both parts pass.
7. Optional, later: delete `.claude/tmp/runs/r-*`, never `.claude/tmp/runs/lock`.

No task needs an edit of `.claude/gates.json`: its driver keys and its rules for `src/run` do nothing after the removal. Its
allowed command `pnpm test:procs` can go when the Owner next edits the file.

## Not checked

- Nothing was run: no test, build, lint, knip, jscpd or dependency-cruiser.
- Whether knip, jscpd and eslint fail for a path or a suppression that no longer exists (Task 11 says what to do).
- Which cases of the mixed eval tests are about the driver only: titles were read, not every body (Task 9).
- That commander 15.1.0 refuses the surplus argument of `metrics archive`: the test of Task 11 proves it.
- The clone count after the new path (Task 15a), and the exact number of files that Task 11 deletes.
- Whether the test cases that Tasks 4a, 4b, 5 and 8 name cover each copied function; the subagent checks it per function.
- `causes-docs`, `contributing` and `rename-by-mark` in full (Task 15b).
