---
stage: driverout1
---

# The old driver goes: `src/run/`, `agent-stack run` and their parts leave the package

## Purpose

Goal (the Owner's words): "законченная работа — это выехавший workflow и уехавший драйвер" (the work is done when the
workflow has arrived and the driver has left). Release 0.7.3 removes the old driver and is the first published version of
the runner. The driver stays readable in git: tag `v0.6.14` and commit `41751d86`.

**Now.** The driver is `src/run/`: 161 files (glob, 22/12). Its tests are 207 files `tests/run/*.test.ts` (glob, 22/12).
Files outside `src/run/` import 49 of its files directly (grep of `from "../run/`, 22/12); 14 of them only for the command
`run`, `metrics archive` and the six driver tables of `metrics`. The runner shares the driver's lock
`.claude/tmp/runs/lock` (`src/runner/lock.ts:2`). Three refusals of `src/runner/lock.ts` (lines 81, 88, 96) send a human to
`agent-stack run --status` and `--cancel`. The harness, `gates.json`, the eval runner and the docs still name the driver.

**After.** The package has no `src/run/`, no command `run`, no skill `drive`. The files that the runner uses live in
`src/adapters/` (the one new folder), `src/shared/`, `src/utils/` or a runner folder. Every behaviour of the runner stays as
it is. No code, command, harness part or setting names the driver, except the history docs (CHANGELOG entries of old
versions, old specs, ADRs, retros, defects, metrics) and the lines of one allow list. This story only removes and moves.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | Exit: the shared modules move and the driver goes. Point 5: the runner does not build itself, so a chat with subagents does this work. This story deviates from it; see D2 |
| [0019](../../adr/0019-driver-layers-and-blocks.md) | unknown | The layer rules of `.dependency-cruiser.cjs` decide where a moved file may go |

- **D1. Two phases.** *Phase A, move:* before the removal commit, with the driver still in the tree. Whole files move only
  to `src/adapters/`, `src/shared/` and `src/utils/`; the imports of the driver and of the runner are rewritten; a
  dependency-cruiser rule covers `src/adapters`. Each commit of phase A passes `pnpm typecheck`, the layer check and the
  tests of the moved files; behaviour does not change. *Phase B:* the removal commit and all that follows it: every home in a
  runner folder, every cut of a file (`store.ts`, `keep-awake.ts`, `signals.ts`, `test-files.ts`), every changed text, the
  config reader, the harness, the settings. Reason: the rule `driver-does-not-use-the-line` (`.dependency-cruiser.cjs:111-117`)
  forbids `src/run` to import the runner folders, and the driver uses those files until it goes. `git mv` is a move: the file
  keeps its content and its history, and an agent may run it. A delete (`rm`, `git rm`) needs the Owner's yes.
- **D2. A deviation from ADR 0020.** The ADR says the shared modules move and the driver goes "in one commit" (line 47), and
  `src/run` is not changed for the runner (point 4). The Owner approved in the chat on 22/12/2026: first the move, then the
  removal. Phase A may be built before the Owner reads this spec; phase B waits for the Owner's yes.
- **D3. The lock stays `.claude/tmp/runs/lock` in 0.7.3.** Only its code moves. A `gates-lib.sh` of 0.7.0 to 0.7.2 reads this
  path, and `libProblem` (`src/guards/guard-check.ts:100-111`) would not notice a moved lock. So the hooks need no change
  for the lock, and the `guard-file` rule that protects `.claude/tmp/runs/*` stays (`guard-file.sh:119-125`), with a new text.
- **D4. `routing` stays as it is** (key, `templates/claude/_routing.json`, `src/shared/routing-check.ts`, `addRouting`). Only
  the config reader of the runner stops checking it (question 3).
- **D5. `codeBy` keeps the value `"driver"`.** No new value, no hook branch, no rewrite of a user's file (question 4).
- **D6. `update` prints nothing new about old keys.** It leaves an unknown old key of a user's `gates.json` alone and does
  not fail; the runner does not refuse a `gates.json` that still has one.
- **Raw run records go to a private archive first.** Before the removal commit a human runs:
  `mkdir -p ~/projects/agent-stack-archive && tar -czf ~/projects/agent-stack-archive/driver-runs-0.7.2.tgz -C .claude/tmp runs`.
  The folder is outside this public repository, so no path replacement or secret scan is needed. `docs/metrics/*.csv` and
  `docs/metrics/runs/*.tgz` stay in git as history. A human deletes `.claude/tmp/runs/r-*` later, never the lock.
- **The config reader of the runner reads only what the runner uses.** Today `loadRunConfig` refuses a bad `run.fuse`,
  `run.reviewSkip`, `specFlow` or a missing `routing` (`src/run/core/config/config.ts:189,196,214,219`), so the runner
  refuses them too. After phase B it reads S1, `commands`, `lintMatch`, `testGlobs` and `baseBranch`, with the same checks as
  today (`config.ts:81-154`).
- **The metrics tables that stay go to `src/journal/`**, beside `stats-csv.ts`: no second new folder.
- **The implementer prompt.** The sentence "where it says "the driver", the runner is meant" (`src/roles/prompt.ts:47`)
  goes, because no shipped agent file says "the driver" after phase B. The rules that the implementer has only under "Under
  the driver" (`implementer.md:49-51,54-55`) move into its section for the runner. The `task_brief` rule (`implementer.md:52-53`)
  goes: no file outside `src/run/` gives a `task_brief` (grep, 22/12).
- **`agent-stack run` gets commander's own answer** to an unknown command. No special hint.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, runner, run, workflow, step, role, operator,
switchboard, harness, hook, eval runner, eval task, metrics tables.

- **Shared file** (local): a file under `src/run/` that a file outside `src/run/` imports, or a file such a file imports.
- **Phase A, phase B** (local): the two parts of the work of D1.
- **Removal commit** (local): the one commit of phase B that deletes `src/run/`, `tests/run/`, the command `run` and the skill
  `drive`.
- **Lock** (local): `.claude/tmp/runs/lock`, `{ "id": <run id>, "pid": <pid> }`.
- **Driver key** (local): a key of `gates.json` that only the driver used: `run.fuse`, `run.attempts`, `run.reviewSkip`,
  `run.smallReviewLines` and its name before 0.6.9, `run.awakeAtGateMin`, `driverTargets`.
- **Driver run archive** (local): `~/projects/agent-stack-archive/driver-runs-0.7.2.tgz`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| driver in the package | phase A commits, each green | shared files moved | AC-1 |
| shared files moved | a human makes the archive; `tar -tzf` lists 294 `run.json` | archive checked | How to verify |
| archive checked | the Owner says yes and runs the `git rm` of the plan | removal commit | AC-2, AC-8 |
| removal commit | cuts, homes, texts, harness, settings, eval runner, docs | done | AC-3 to AC-15 |

## Contract

**Commands after** (`agent-stack --help`): `init`, `detect`, `mcp`, `generate`, `update`, `sync`, `usage`,
`clean-deprecated`, `switchboard`, `stats`, `start`, `story`, `accept`, `resume`, `metrics`. `run` and `metrics archive`
are gone (`src/cli.ts:79-96,156-159`).

**`agent-stack metrics [--out <dir>]`** writes `evals.csv`, `defects.csv` and `health.csv`, one line each as today:
`wrote docs/metrics/evals.csv (<n> rows)`. It no longer writes `runs.csv`, `steps.csv`, `stops.csv`, `gates.csv`,
`calls.csv`, `tasks.csv` (`src/commands/metrics.ts:99-109`).

**Refusals of the lock.** The cases stay as today (`src/runner/lock.ts:85-97`); only the texts that name `run --status` and
`run --cancel` change. Each is a `refused` answer of `start`, `resume` and `story`, exit 1, nothing changed:

| Case | Lines |
| --- | --- |
| a live run of the runner holds the lock | `run <id> of the runner is working (pid <pid>); one run at a time` / `if that pid is not agent-stack (the system reused the number), delete the file .claude/tmp/runs/lock and start again` |
| unreadable lock | `an unreadable lock is in .claude/tmp/runs/lock; nothing is changed` / `if no run of agent-stack works in this repository, delete the file and start again` |
| a lock that is not of a run of the runner (also one left by a driver of 0.7.2) | `the lock of run <id> (pid <pid>) is in .claude/tmp/runs/lock and it is not a run of the runner; nothing is changed` / `if no run of agent-stack works in this repository, delete the file and start again` |

**Homes, phase A** (whole files; content changes only in import paths):

| From `src/run/` | New home |
| --- | --- |
| `adapters/git/{git,git-index}.ts` | `src/adapters/git/` |
| `adapters/claude/{claude,args,types,result,stream-lines,test-permissions}.ts`, `core/rules/call-result.ts`, `core/types/types-call.ts` | `src/adapters/claude/` |
| `adapters/process/{process-group,proc-list,leftovers,process-watch,outer-sandbox}.ts` | `src/adapters/process/` |
| `adapters/load/load-source.ts`; `adapters/prompts/prompt-load.ts`; `adapters/env/deprecated.ts` | `src/adapters/load/`, `src/adapters/prompts/`, `src/adapters/env/` |
| `core/rules/errors.ts`, `core/rules/time.ts`, `core/config/command.ts`, `core/config/gates-raw.ts` | `src/shared/` |

**Homes, phase B** (cut: only what a file outside `src/run/` calls moves; the rest goes):

| From `src/run/` | New home |
| --- | --- |
| `core/run-file/store.ts`: `newRunId`, `isRunId` / `pidAlive` / the lock functions | `src/shared/` / `src/utils/` / `src/runner/` |
| `adapters/process/keep-awake.ts`: `keepAwake`, `awakeCommand`; `signals.ts`: `abortOnSignals` with the group kill | `src/adapters/process/` |
| `blocks/check/{checks,related-files,test-files}.ts`, `core/rules/test-timeouts.ts`, `specAcIds` and `neverFails` of `adapters/run/plan-file.ts` | `src/checks/`; `globMatch` to `src/utils/` |
| `blocks/check/{frozen-config,frozen-manifest}.ts`, `isTestFile` of `frozen.ts`, `core/config/allow-list.ts` | `src/guards/` |
| `core/config/config.ts`, the type `RunConfig` of `core/types/types-modules.ts` | `src/switchboard/` |
| `core/rules/{schemas,schemas-parse,role-schemas,finding-text,listed-changes}.ts` (implement and review only), `conflictText` of `adapters/prompts/prompts-task.ts` | `src/roles/` |
| `reports/metrics/{csv,evals-table,defects-table,health-table}.ts`, `clean` of `reports/stats/format.ts` | `src/journal/` |

Rule for every other file, also `core/types/types.ts`, `core/config/{lists,modes}.ts`: a part that a moved file needs goes to
the one runner folder that imports it, else to `src/shared/` (pure code) or `src/adapters/` (it talks to the system). The
rest goes with the driver. `schemas.ts` keeps its import of `COMPLEXITIES` and `TIERS` from `routing-check.ts` (D4) if the
implement and review parts still use them.

`.dependency-cruiser.cjs`: phase A adds `src/adapters/**` imports only `src/adapters`, `src/utils`, `src/shared`, and lets
the runner folders import `src/adapters`. Phase B removes every rule and `LINE_FILES` entry that names `src/run`.

**Other files that name the driver** (grep, 22/12), with their verdict:

| File | Verdict |
| --- | --- |
| `.jscpd.json:2` (`"path": ["src/run"]`) | B: the path names `src/adapters` and the runner folders; the baseline is written once again, the plan shows the count before and after |
| `scripts/arch/{clones,entry,layers,tests}.mjs`, `scripts/arch-baseline.json`, `scripts/codemap.mjs`, `scripts/audit-release.mjs:41` | A: paths of moved files. B: the driver entries go (`driverCheck`, `recordGate`, the driver layers) |
| `.knip-suppressions.json`, `knip.json:3` | A: paths of moved files and of `commitlint.conventional.mjs`. B: driver entries go |
| `tests/fixtures/allow1-verifies.json`, `tests/fixtures/test-durations.json`, `tests/scripts/defect-causes.test.ts:346` | keep: input data; the paths there are text |
| `tests/docs/glossary-words.test.ts:95-111` | B: the entries of removed files go |
| helpers in `tests/run/`: `fake-claude.mjs` (`tests/runner/role-fixtures.ts:14`), `engine-fixture.ts` (8 files of `tests/eval/`), `allowed-memo.setup.ts` (`vitest.config.ts:83`), `commitlint.conventional.mjs`, `ts-loader.mjs` | A: to `tests/helpers/`, every importer rewritten; the plan says which one must wait for B |
| vitest project `procs` (`vitest.config.ts:59`), `test:procs` (`package.json:22`), the CI step (`.github/workflows/ci.yml:79-80`) | B: all three go: the project holds only `tests/run` files, and CI must not fail for "no test files" |
| `tests/claude/{drive1-chat-mode,drive1-docs,drive1-parts,drive1-pipeline,specs-drive1}.test.ts`, `tests/docs/metrics2-drive-skill.test.ts`, `tests/hooks/{run-status,awake-leftover}.test.ts`; the driver cases of `tests/hooks/q1-guards.test.ts` and of `tests/eval/{answers,cell,cleanup-off,signals}.test.ts` | B: go (whether the eval files also hold runner cases was not checked) |
| 59 test files outside `tests/run` match `\bdriver\b\|agent-stack run\b\|run-status\|/drive\b\|cli\.mjs run\b`; the others | B: only the assertions of AC-5 change; a word in a title or comment may stay |

**Harness and settings:**

| # | Part | Verdict (phase B) |
| --- | --- | --- |
| H1, H2 | `skills/drive/SKILL.md`, `bin/run-status` | remove |
| H3 | `agents/implementer.md` | "Under the driver" goes; its rules for the runner move into "Under the runner" (AC-15) |
| H4 | `skills/plan/SKILL.md` | question 1 |
| H5, H6, H8 | `skills/spec`, `skills/grill`, `_normative.md` | rewrite the driver lines |
| H7 | `agents/spec-reviewer.md`, `line-spec-reviewer.md` | question 2 |
| H9 | `gates-lib.sh` | `driver_run_on_branch` goes; its callers use `runner_run_on_branch`, unchanged; the branch of `active_stage` that reads a driver run file goes (`gates-lib.sh:266-272`) |
| H9 | `spec-gate.sh` | the block text names `agent-stack start`, not `/drive` or `agent-stack run` (`spec-gate.sh:52`) |
| H9 | `guard-bash.sh` | the two driver rules go: the joined command and the absolute `cli.mjs` path (`guard-bash.sh:37-39,117-129,238-265`) |
| H9 | `guard-file.sh`; `session-start-context.sh` | the rule of `.claude/tmp/runs/*` stays with a text of the runner (D3); the keep-awake leftover lines go (`session-start-context.sh:114-126`) |
| H10 | `bin/verify`, `bin/trace`, `bin/allowed` | keep; rewrite the comment and hint lines |
| S1 | `run.maxTurns`, `stepTimeoutMin`, `quietTimeoutMin`, `checkTimeoutMin`, `checkSilentMin`, `maxLoad`, `loadWarn`, `loadResume`, `allowedCommands` | keep |
| S2, S3 | the driver keys | leave the schema, `runSettingDefaults` and `generate`; `moveSmallReviewLines` (`update-gates.ts:69,81-88`) goes, because it writes a driver key |
| S4 | `routing` | stays (D4) |
| S5 | `codeBy`, `specFlow`, `specGate`, `mode` | stay (D5); the hooks read them |

## Constraints

- **Must not:** add a dependency; change a behaviour of the runner; change `.agents/switchboard/`, `.claude/gates.json`,
  `.claude/settings*.json`, `.claude/hooks/`, `.claude/agents/` of this repository (the harness changes in `templates/`; the
  Owner runs `update`); run a full test group on this machine; run `rm` or `git rm` without the Owner's yes. Check: review.
- **Must keep:** every test of the runner folders; the bytes of `docs/metrics/*.csv` and `docs/metrics/runs/*.tgz`. An old
  test may change only in its import paths and in the assertions named in AC-5. Check: AC-5, AC-6.
- **Order:** phase A before phase B; no removal commit before the archive check prints 294 and the Owner's yes (D1, D2).
- **Who builds it:** the chat with subagents, one plan step at a time (ADR 0020 point 5).
- **When goals conflict:** the runner works as before > nothing of the driver stays > fewer files moved.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** (phase A) WHEN a file of the phase A table moves, THE SYSTEM SHALL have it at its new home with the same content except import paths, with every importer in `src/run/`, the runner folders and `tests/` rewritten; its test files and the helpers of the Contract SHALL be in the mirror folder or `tests/helpers/`, with the same test titles in `pnpm vitest list` before and after; `pnpm typecheck` and `pnpm exec depcruise src --config .dependency-cruiser.cjs` SHALL exit 0 with the `src/adapters` rule.
- **AC-2:** (phase B) WHEN the removal commit is in the tree, THE SYSTEM SHALL have no `src/run/`, `tests/run/`, `src/commands/run.ts`, `src/commands/metrics-end.ts`, `templates/claude/skills/drive/`, `templates/claude/bin/run-status`, no vitest project `procs`, no script `test:procs` and no CI step that runs it; depcruise SHALL exit 0 with no rule that names `src/run`.
- **AC-3:** (phase B) THE SYSTEM SHALL have no line in `src/`, `templates/`, `scripts/`, `bin/`, `.dependency-cruiser.cjs`, `.jscpd.json`, `knip.json`, `.knip-suppressions.json`, `vitest.config.ts` or `package.json` that matches `agent-stack run\b|cli\.mjs run\b|/drive\b|run --(status|cancel|resume|watch|stats)|src/run/|tests/run/` or names a path under `.claude/tmp/runs/` other than the lock, and no line in `src/`, `templates/` or `scripts/` with the word `driver`, except the lines of an allow list in the test, each with its reason (the value `"driver"` of `codeBy`, D5; the check for the run folder of a 0.7.2 driver, `src/runner/lock.ts:92`); no file under `tests/` SHALL import a path under `src/run/`.
- **AC-4:** (phase B) WHEN `README.md`, `CONTRIBUTING.md`, `CODEMAP.md`, `docs/architecture.md` or a file of `templates/claude/` names `agent-stack <command>` or a path under `src/`, THE SYSTEM SHALL have that command in `src/cli.ts` and that path in the tree.
- **AC-5:** (phase B) WHEN phase B is done, THE SYSTEM SHALL pass the test files of `tests/runner`, `tests/guards`, `tests/checks`, `tests/roles`, `tests/journal`, `tests/switchboard`, `tests/hooks`, `tests/eval`, `tests/claude` and `tests/e2e` that stay, changed only in import paths and in these assertions of texts this spec changes: `tests/runner/lock.test.ts:90-99,171`, `tests/runner/lock-hook.test.ts:47`, `tests/runner/layers.test.ts:106`, `tests/hooks/runner-run.test.ts:111`, `tests/hooks/run-hooks.test.ts:211,216,272,301,329,365`, `tests/hooks/codeby-default.test.ts:80`, `tests/e2e/generate.test.ts:53`, `tests/claude/drive1-update-codeby.test.ts:17` (the text of `src/commands/update.ts:150`).
- **AC-6:** (phase B) WHEN `agent-stack metrics` runs, THE SYSTEM SHALL write only `evals.csv`, `defects.csv` and `health.csv`, with the same columns and rows as 0.7.2 for the same input, and leave the bytes of `runs.csv`, `steps.csv`, `stops.csv`, `gates.csv`, `calls.csv` and `tasks.csv` as they are.
- **AC-7:** (phase B) WHEN `generate` or `init` writes `.claude/gates.json` and `gates.schema.json`, THE SYSTEM SHALL write no driver key and the schema SHALL describe none; the keys of S1, `routing` and `codeBy` SHALL be written as in 0.7.2.

### Unhappy path

- **AC-8:** (phase B) IF a human runs `agent-stack run <any>` or `agent-stack metrics archive <version>`, THEN THE SYSTEM SHALL print commander's error for an unknown command or a surplus argument, exit 1, and write no file; `agent-stack --help` SHALL list no `run`. After `pnpm build`, no file of `dist/` SHALL name `src/run/`, also when `dist/` held a build of 0.7.2 before (partner of AC-2).
- **AC-9:** (phase B) IF the lock belongs to a live run of the runner, cannot be read, or is not of a run of the runner (also a lock left by a driver of 0.7.2, live or dead), THEN `start`, `resume` and `story` SHALL answer with the lines of the Contract for that case, exit 1, and change no file; no refusal SHALL name a command that `src/cli.ts` lacks (partner of AC-5).
- **AC-10:** (phase B) IF `.claude/gates.json` has a driver key with any value (for example `"run": { "fuse": "x", "attempts": 0 }`, `"driverTargets": 5`), THEN `update` SHALL exit 0, keep the key and its value byte for byte, and print no line about it; and IF it has a driver key or a bad `routing` or `specFlow` (for example `"specFlow": "x"`), THEN `start`, `resume` and `story` SHALL not refuse for it. A bad value of a key of S1 or of `commands` SHALL be refused with the same text as in 0.7.2 (partner of AC-7).

### Edge cases

- **AC-11:** (phase B) WHEN `update` runs in a project that has `.claude/skills/drive/SKILL.md` or `.claude/bin/run-status`, THE SYSTEM SHALL delete each one that is unchanged since it was deployed, and keep and name each one that a user changed, by its rules for a file it no longer ships (`src/claude/update-plan.ts:204-216`).
- **AC-12:** (phase B) WHEN a live run of the runner holds the lock and `AGENT_STACK_RUN` names it on the current branch, THE SYSTEM SHALL let its edits through `spec-gate` as today, also with a `gates-lib.sh` of 0.7.2; IF no such run is live and `codeBy` is not `anyone`, THEN `spec-gate` SHALL block the edit with a text that names `agent-stack start` and neither `/drive` nor `agent-stack run`.
- **AC-13:** (phase B) WHEN `node scripts/eval.mjs` runs an eval task, THE SYSTEM SHALL start it with `agent-stack start`, with or without `--runner` (question 5); no path of `scripts/eval/` SHALL start `agent-stack run` (`scripts/eval/try.mjs:97,132` today).
- **AC-14:** (phase B) WHEN the runner calls `abortOnSignals`, `keepAwake` or the cleanup of leftovers after the cut, THE SYSTEM SHALL kill the same process groups as in 0.7.2 and start the same keep-awake program with the same pid argument (`caffeinate -i -s -w <pid>` on macOS; `systemd-inhibit` holding `tail --pid=<pid>` on Linux, now with `--why=agent-stack start`, `keep-awake.ts:26`), and read or write nothing under `.claude/tmp/runs/` but the lock.
- **AC-15:** (phase B) WHEN the runner builds the prompt of the role `implement` from the shipped `implementer.md`, THE SYSTEM SHALL give it these rules: run only the commands the prompt lists and never `.claude/bin/verify`; run the task's verify and not the full test command; answer with `status` DONE, BLOCKED or TEST_CONFLICT, `testChanges`, a report, a commit type and a subject. The prompt SHALL have no heading "Under the driver" and no word `driver`.

## Non-functional requirements

- `src/run/`: 161 files → 0. `tests/run/`: 207 test files → 0, except the moved tests of shared files.
- Moved code: at most 7 500 lines (roadmap count, 17/12; not counted again here).
- Each commit: `pnpm typecheck` and `pnpm exec depcruise src --config .dependency-cruiser.cjs` exit 0.
- No full test group on this machine; CI runs `pnpm test` after the Owner's push and is green before the PR.

## Out of scope

- The money limit of a run and the tokens in the metrics tables: the spec `limit1`, after this one.
- The lock gets a path of the runner (D3): a later release, together with a check of an old `gates-lib.sh`.
- The removal of `routing` (D4) and a new name for the value `"driver"` of `codeBy` (D5): later releases.
- Defect 230 (the 16 test files that leave temp folders): a fix of tests, not a removal. Some of them may be in
  `tests/run/` and go with it; which ones was not checked. A separate task after this story.
- The guard of a fixture `package.json` with a script (`src/guards/configs.ts`): it adds a behaviour. A separate task.
- Keys of `evals/tasks/*/task.json` that only the driver read (`mode`, `answers`, `cell`, the top `expect`): they stay valid.
- A hint for `agent-stack run`; a notice of `update` about old keys (D6).
- Deleting `.claude/tmp/runs/r-*`: a human does it after the archive check.

## Open questions

1. **H4, skill `plan` writes `subtasks.json`.** `spec-gate` (`spec-gate.sh:109-112`), `bin/verify` and `guard-file` use that
   file for work by hand. Recommended: keep the skill and the file; remove only its driver lines; decide `PLAN.md` later.
2. **H7, two spec reviewers.** The skill `spec` uses `spec-reviewer`; the workflow `spec` uses `line-spec-reviewer`
   (`templates/switchboard/default/workflows.json:28`). Recommended: keep both; rewrite both descriptions without the
   driver; a merge is a later story (their answer forms were not compared).
3. **S4, `routing`.** Recommended (D4): the config reader of the runner stops checking it; the key, `_routing.json`,
   `routing-check.ts` and `addRouting` stay in 0.7.3; the removal is a later story.
4. **S5, `codeBy`.** Recommended (D5): the value `"driver"` stays and is on the allow list of AC-3; no new value, no hook
   branch, no rewrite by `update`; a rename everywhere is a later release. `specFlow`, `specGate`, `mode` stay.
5. **The eval runner without `--runner`.** Today it runs the driver (`scripts/eval/try.mjs:132`). Recommended: the runner is
   the only path; `--runner` stays accepted and changes nothing, so `scripts/release-check.mjs` stays as it is.

## Documents

- `README.md`: no part about `agent-stack run`, `/drive`, `run-status`, `metrics archive`, the SLO or `driverTargets`; `metrics` writes three tables; the last version with the driver is `v0.6.14` (commit `41751d86`).
- `CONTRIBUTING.md`: no driver step; the eval runner runs only through the runner; no `test:procs`.
- `CODEMAP.md`: regenerated by `pnpm codemap` (never by hand).
- `docs/architecture.md`: the runner folders with `src/adapters/`; the lock stays `.claude/tmp/runs/lock`; no driver part.
- `docs/GLOSSARY.md`: **Runner** names `src/adapters/`; the driver words move under one heading "Old driver (removed in 0.7.3)"; **Metrics tables** names three tables; **Run archive** says no new archive is made.
- `docs/adr/0001-pipeline-driver.md`, `0004-chat-writes-no-code.md`: status line: the driver was removed in 0.7.3. `0020-switchboard-holds-the-workflow.md`: the deviation of D2, approved by the Owner on 22/12/2026.
- `docs/metrics/README.md`: the six tables of the driver are frozen history; three tables are still written.
- `CHANGELOG.md`, entry 0.7.3: what went, where the driver stays readable, `update` removes the skill `drive` and `bin/run-status`, a `statusLine` that names `run-status` in `settings.local.json` must be removed by hand, the driver keys of `gates.json` are no longer read.

## How to verify

Before the removal commit, in the Owner's terminal (must print `294`):

```bash
tar -tzf ~/projects/agent-stack-archive/driver-runs-0.7.2.tgz | grep -c '/run.json$'
```

After each commit, on this machine: only the type check, the layer check, the tests of the files the commit changed, and
`tests/arch` and `tests/docs`. The full check runs on CI after the Owner's push.

```bash
pnpm typecheck
pnpm exec depcruise src --config .dependency-cruiser.cjs
pnpm vitest run <the test files of the changed files> tests/arch tests/docs
```

Each test is named `driverout1 AC-<n>: ...`. Live, once, in the Owner's terminal on the release branch, after
`pnpm build` and `update` from the branch build: `node scripts/release-check.mjs` passes both parts.

Not checked while writing this spec: the line counts of `src/run/`; which test files of defect 230 are in `tests/run/`;
whether the driver test files of `tests/eval/` also hold runner cases; the answer forms of the two spec reviewers.

## Changes

- 2026-12-22 — after the independent review: two phases (D1) and the deviation from ADR 0020 (D2); the lock stays (D3);
  `routing` and `codeBy` stay (D4, D5); no new `update` line (D6); homes table split by phase and filled; inventory of the
  other files; named test assertions that change; the implementer rules (AC-15); CI step `test:procs`; local checks only.
- 2026-12-22: the Owner accepted the spec with the recommended answers of its open questions, and three amendments
  (`PLAN-B.md`, "Needs a human decision"). They win over the text above where the two differ. (1) D1: the cuts and the homes
  in runner folders are built before the removal commit, with temporary copies. (2) Homes of phase B: `leftovers.ts` and
  `process-watch.ts` are cut, `time.ts` goes with the driver, `gates-raw.ts` is copied, `engine-fixture.ts` goes with the
  driver. (3) AC-5: the old tests that may change are the full list of the plan.
