# Plan of budget1

Goal (the Owner's words): "The program counts its own speed and its own errors, so that the operator chat no longer
counts them by hand from the journals."

Spec: [SPEC.md](SPEC.md). Six tasks: five of code and tests, then one of documents. Each code task has one new test
file, and its `Verify:` runs that file. One criterion has one test: one `it` named `budget1 AC-<n>: <behaviour>`.

## Answers the tasks follow

The operator gave these answers. The tasks follow them:

- **Q1.** `cost-limit` is an error stop.
- **Q2.** No stop named "acceptance gate" exists. Only `old-test` and `norms` are rule questions.
- **Q3.** An aborted run (the last answer line has `kind` `aborted`) counts as a killed run, so as an error.
- With an even number of task runs, the median is the mean of the two middle values.
- `errors <n>` under `stops by kind:` counts stops (and killed runs). `error budget: <k>` counts error runs, once per
  run. One code comment says this, once, next to the code of the `error budget:` line.
- The section `## Known limits` of the story report holds only the `Note` kinds `review note` and
  `question accepted with the run`.
- `run.errorBudget` has its own small lenient reader. A bad value prints the warning and gives 4. A bad other key of
  gates.json does not stop `agent-stack stats`.
- `src/commands/stats.ts` reads the lock and passes the id of the live run into `src/journal/`. `src/journal/` gets no
  new import from `src/runner/`. A pid is alive when `process.kill(pid, 0)` does not throw, or throws EPERM
  (`pidAlive` of `src/utils/pid-alive.ts` already does this).

The spec leaves some small choices open. Until a human says otherwise, the tasks follow these answers:

- A valid `stopKind` (`error` or `question`) wins over the stop name. The name gives the kind only when `stopKind` is
  missing or bad (AC-6).
- Each stop name of an unknown kind is its own part `· other <name> <k>`, names A to Z, after the rule questions.
- Work minutes are rounded once, at the end: the mean and the median use the seconds, not rounded minutes.
- The warning of a bad `run.errorBudget` is the line just before the `error budget:` line. When no run is counted
  (`no runs of the runner in …`), gates.json is not read and no warning is printed.
- A `run` key that is not an object counts as "no key": the target is 4, with no warning.
- In `## Known limits`, a line lists each run id once, in the order of the notes. Lines come in the order of the first
  note of each text.
- The doc comment of `hashGitConfig` (a line of `## Documents`) is in `src/guards/watch.ts`, a code file. A `docs` task
  may not write it, so Task 1 changes it, next to the other change of this stage with no criterion.

## Task 1: the answer line of a stop says its kind
Workflow: task
Criteria: AC-3
Text: The runner writes the answer line of a run with `answerLine` in `src/journal/journal.ts`. Give the answer line of a stop a new field `stopKind`.
  - `src/switchboard/words.ts`: next to `STOP_TEXTS`, add `STOP_KINDS: Record<StopName, "error" | "question">`: `attempts-used`, `blocked` and `cost-limit` are `error`; `old-test` and `norms` are `question`. The type `Record<StopName, …>` makes `tsc` refuse a new stop name with no kind.
  - `src/journal/journal.ts`, `answerLine`: when `answer.kind` is `stop`, the line gets `stopKind: STOP_KINDS[answer.name]`. The answer line of `done` and of `aborted` has no `stopKind` key. All other fields stay as they are.
  - Also in this stage, with no criterion. (1) `tests/guards/watch-config-worktree.test.ts`: in `repo()`, after `git init`, set `commit.gpgsign` to `false` in the test repository (`git config commit.gpgsign false`), so the test commit does not depend on the git config of the machine. This is a change of an existing test that the spec orders. (2) `src/guards/watch.ts`, the doc comment of `hashGitConfig`: say that it compares the keys and their values as git reads them, one entry per key, not the bytes of the file; only a file that git cannot read is one entry of its bytes. Change no code of `watch.ts`.
  Tests, in the new file `tests/journal/budget1-stop-kind.test.ts`: one test named `budget1 AC-3: <behaviour>`. It calls `answerLine` with a stop answer for each of the five names and checks `stopKind`, and checks that a `done` answer line has no `stopKind` key.
Verify: pnpm vitest run tests/journal/budget1-stop-kind.test.ts

## Task 2: agent-stack stats prints the work minutes and code passes of task runs
Workflow: task
Criteria: AC-1, AC-2
Text: `agent-stack stats` (`src/commands/stats.ts`, modules `src/journal/stats-*.ts`) gets one new line and two new CSV columns.
  - Words of the spec. A task run: a run whose workflow is `task`. A code pass: one step line of the step `code`. Work minutes: the sum of `seconds` of the step lines of one run, divided by 60.
  - `src/journal/stats-count.ts`, `RunSummary`: add `codePasses` (the step lines with `step` `code`).
  - New file `src/journal/stats-task-runs.ts`, with a one-line `/** ... */` header. It makes the line `task runs: <n>; work per run: mean <a> min, median <b> min; code passes per run: mean <c>` from the summaries of the task runs among the counted runs (after `--since`). `a`, `b`, `c` have one decimal place (`toFixed(1)`). With an even number of task runs, the median is the mean of the two middle values. Round once, at the end. With no task run the line is `task runs: none`.
  - `src/journal/stats-table.ts`: print the line after the `unknown cost:` line (or after the last `cost by model:` line when there is no `unknown cost:`), and before the `skipped line:` and `left out:` lines. Task 3 puts `stops by kind:` before it, Task 4 puts `error budget:` after it.
  - `src/journal/stats-csv.ts`: two new columns at the end of the header and of each line: `work_minutes` (one decimal place) and `code_passes` (a whole number). The first 13 columns stay as they are.
  - Old tests that this task must change, because the spec orders the new line and the new columns: `tests/journal/limit1-output.test.ts` (the header at line 48 ends with `,work_minutes,code_passes`; each `.slice(9)` of a row becomes `.slice(9, 13)`); `tests/journal/runstats1-csv.test.ts` (the expected header and rows at lines 74-79, 95 and 102 get the two new cells at the end); `tests/journal/runstats1-count.test.ts` line 111 (`out.at(-1)` is no longer the `unknown cost:` line: check it with `toContain`); `tests/journal/runstats1-edges.test.ts` lines 75-76 (the two rows of runs with no step line end with `,0.0,0`) and line 119 (the row of a run with one `code` step of 5 seconds ends with `,0.1,1`, so the text ends `...,done,0,5,0,0.00,0,0,0,0,0,0,0.1,1\n`). Change nothing else in them.
  Rules: no new dependency; `src/journal/` gets no new import from `src/runner/`; no code file over 300 lines; no export that only tests use. Each journal is read once per call.
  Tests, in the new file `tests/journal/budget1-task-runs.test.ts`, one test per criterion, named `budget1 AC-<n>: <behaviour>`: AC-1 (four task runs with an even count, so the median is the mean of the two middle values, and code passes; a run of another workflow does not count); AC-2 (the header ends with `work_minutes,code_passes`, and each run has its values). They run `statsCommand` on journals written as text into a temp folder: `mkdtempSync(join(tmpdir(), ...))`, removed with `rmSync` in `afterEach`. Never read `.claude/` of this repo.
Verify: pnpm vitest run tests/journal/budget1-task-runs.test.ts

## Task 3: agent-stack stats prints the stops by kind, with killed runs
Workflow: task
Criteria: AC-4, AC-6, AC-11, AC-14
Text: `agent-stack stats` prints a new part `stops by kind:` and knows killed runs.
  - Words of the spec. An error stop: a stop named `attempts-used`, `blocked` or `cost-limit`. A rule question: a stop named `old-test` or `norms`. A killed run: a run whose last answer line has `kind` `aborted`, or a run with no answer line that is not the run of a live lock (`.claude/tmp/runs/lock` with a live `pid`).
  - `src/journal/stats-read.ts`: an answer line keeps `stopKind` only when it is `"error"` or `"question"`. A missing or bad `stopKind` never makes a line broken and never gives a `skipped line:` (AC-6).
  - New file `src/journal/stats-kinds.ts`, with a one-line `/** ... */` header. The kind of a stop: a valid `stopKind` first; else `STOP_KINDS` of `src/switchboard/words.ts` (Task 1) by name; else the kind is unknown (other). It makes the part `stops by kind:` and one line for each group, as `green at first attempt:` has (each workflow A to Z by its label, then `all`): `  <label>: errors <n> (<name> <k> · …) · rule questions <m> (<name> <k> · …)`. A killed run has no stop name: it is the entry `killed <k>` in the list of errors and adds 1 to `<n>` for each killed run. `<n>` counts error stops plus killed runs; `<m>` counts rule questions. Names are sorted A to Z, `killed` among them. A part with no stop is `—`, for example `errors 0 —`. A stop of an unknown kind is not an error: it is `· other <name> <k>` at the end, one part per name, A to Z (AC-11). Example: `  task: errors 3 (attempts-used 1 · blocked 1 · killed 1) · rule questions 1 (old-test 1)`.
  - `src/journal/stats-count.ts`: `summarize` and `countRuns` take the id of the live run (`string | null`). A run is killed when its last answer line is `aborted`, or it has no answer line and its id is not the live run. `RunSummary` gets `killed: boolean`.
  - `src/commands/stats.ts`: read the lock with `readLock` (`src/runner/lock-file.ts`). If it is not null and `pidAlive(lock.pid)` (`src/utils/pid-alive.ts`) is true, the live run is `lock.id`; else none. Pass it into `src/journal/`. A missing lock, a bad lock, a dead pid, or a lock of another run: the run with no answer line is killed (AC-14).
  - `src/journal/stats-table.ts`: print `stops by kind:` and its lines after the `unknown cost:` line (or the last `cost by model:` line) and before the line `task runs:` of Task 2.
  Rules: the columns `stops` and `no stop`, and all other old lines, keep their text. No new stop name. No new dependency. `src/journal/` gets no new import from `src/runner/`. No code file over 300 lines; no export that only tests use. Each journal is read once per call; no child process.
  Tests, in the new file `tests/journal/budget1-stops-by-kind.test.ts`, one test per criterion, named `budget1 AC-<n>: <behaviour>`: AC-4 (the example line of the Contract, with an aborted run as `killed`, and `errors 0 —` for a group with no stop); AC-6 (stop lines with no `stopKind`, with `stopKind: "bogus"` and with `stopKind: 5` are counted by name, and no `skipped line:` is printed); AC-11 (a stop named `zz-new` with no `stopKind` is `· other zz-new 1` and not in `<n>`); AC-14 (one test with these cases: a task run with no answer line and a lock of it with `process.pid` is not killed; with the pid `2 ** 22 + 12345`, which no system gives, it is killed; with no lock, a lock that is not JSON, and a lock of another run id, it is killed). Write the lock as `{ "id": "<run id>", "pid": <n> }` in `.claude/tmp/runs/lock` of the temp project. Make temp folders with `mkdtempSync(join(tmpdir(), ...))` and remove them with `rmSync` in `afterEach`; never read `.claude/` of this repo.
Verify: pnpm vitest run tests/journal/budget1-stops-by-kind.test.ts

## Task 4: agent-stack stats prints the error budget of the last 20 task runs
Workflow: task
Criteria: AC-5, AC-7, AC-9, AC-10, AC-13, AC-15
Text: `agent-stack stats` prints the line `error budget:`, with the target from `run.errorBudget` of `.claude/gates.json`.
  - Words of the spec. An error run: a task run with at least one error stop, or a killed task run (Task 3); it counts once, however many error stops it has. The window: the 20 newest task runs (the 20 greatest run ids `r-YYYYMMDD-hhmmss`) among the counted runs (after `--since`); with 1 to 20 task runs the window is all of them.
  - `src/switchboard/run-config.ts`: add `errorBudget: 4` to `DEFAULTS`. `runSettingDefaults()` in `src/claude/gates.ts` stays unchanged, so `generate` and `update` do not write the key (`tests/claude/q1-run-settings.test.ts:67` and `tests/claude/driverout1-gates-keys.test.ts:73` compare the generated `run` block and must stay green). Add a new lenient reader `errorBudget(projectDir)`, like `watchedFiles`: it reads `.claude/gates.json` with `readGatesRaw` and only the key `run.errorBudget`. It returns the target and a warning or none. A missing gates.json, a file that is not JSON or not a JSON object, a `run` that is not an object, or no key: target 4, no warning. A value that is not a whole number of 0 or more (for example `-1`, `2.5`, `"4"`, `null`): target 4 and the warning `warning: gates.json run.errorBudget must be a whole number of 0 or more; got <value>; the target is 4`, where `<value>` is `JSON.stringify` of the value. It never throws, and it does not call `loadRunnerConfig`, so a bad other key changes nothing.
  - `templates/claude/gates.schema.json`, under `run.properties`: `errorBudget`, `"type": "integer"`, `"minimum": 0`, `"default": 4`, and a description: the most error runs (task runs stopped by `attempts-used`, `blocked` or `cost-limit`, or killed) among the last 20 task runs that `agent-stack stats` calls "within"; more is "spent".
  - `src/journal/stats-task-runs.ts` (Task 2): the line `error budget: <k> errors in the last <w> task runs, target at most <t>: within`, or `…: spent` when `k > t`. With no task run: `error budget: no task run`. Here write the one code comment: `errors <n>` under `stops by kind:` counts stops, `error budget: <k>` counts error runs, once per run.
  - `src/commands/stats.ts`: when a run is counted, read the target with `errorBudget(projectDir)` and pass it into `src/journal/`. `src/journal/stats-table.ts`: print the warning (if any) and then the `error budget:` line just after the `task runs:` line, before the `skipped line:` and `left out:` lines. Exit 0 in all these cases.
  Rules: no setting for the window size and no stop of a run by the budget. No new dependency; `src/journal/` gets no new import from `src/runner/`. No code file over 300 lines; no export that only tests use. `agent-stack stats` reads only the journals, gates.json and the lock, and starts no child process.
  Tests, in the new file `tests/journal/budget1-error-budget.test.ts`, one test per criterion, named `budget1 AC-<n>: <behaviour>`: AC-5 (an error run with two error stops counts once, a run with only `old-test` does not count; `within` and `spent`); AC-7 (`run.errorBudget: 0` prints target 0; no gates.json, a gates.json `[]`, and no key give 4 with no `warning:` line; a bad other key such as `run.maxTurns: -1` changes nothing); AC-9 (only runs of other workflows: `task runs: none`, `error budget: no task run`, exit 0); AC-10 (`-1`, `2.5` and `"4"` each print the warning line and use 4, exit 0); AC-13 (22 task runs, where the 2 oldest are error runs: they are out of the window, and `w` is 20; with 3 task runs `w` is 3); AC-15 (journals from before this stage, with no `stopKind`: the output with the new lines removed — `stops by kind:` and its `  <label>: errors …` lines, `task runs:`, `error budget:` — equals a fixed list of the old lines, written in the test as text, and the first 13 columns of each CSV line equal a fixed text). They run `statsCommand` on journals and a gates.json written into a temp folder: `mkdtempSync(join(tmpdir(), ...))`, removed with `rmSync` in `afterEach`. Never read `.claude/` of this repo.
Verify: pnpm vitest run tests/journal/budget1-error-budget.test.ts

## Task 5: the story report ends with the known limits
Workflow: task
Criteria: AC-8, AC-12
Text: `agent-stack story` writes the story report (`src/runner/story-report.ts`, text in `src/runner/story-report-text.ts`). Add a new last section `## Known limits`, after `## To undo`.
  - `src/runner/story-report-text.ts`: from `f.notes` (`Note` in `src/runner/story-report-types.ts`) take only the kinds `review note` and `question accepted with the run`. Leave out `review note of an earlier attempt`, `open question` and `answered question`. One line for each kind and text: `- <kind>, <run ids joined by ", ">: <text as a code span>` (use `span` of `src/runner/story-report-span.ts`). A text that the notes name in two runs, or twice in one run, is one line with all its run ids, each id once, in the order of the notes. With no such note, the section is `- none` (AC-12).
  - The section "Questions and review notes" and all other sections stay as they are.
  - Old test that this task must change, because the spec orders the new section: `tests/runner/onloop1-report-decisions.test.ts` line 69, the list of `## ` headings, gets `"## Known limits"` at the end. Change nothing else in it.
  Rules: no new dependency; no code file over 300 lines; no export that only tests use.
  Tests, in the new file `tests/runner/budget1-known-limits.test.ts`, one test per criterion, named `budget1 AC-<n>: <behaviour>`: AC-8 (a story with a review note, a question accepted with the run, an open question and a review note of an earlier attempt: `## Known limits` is the last section and lists only the first two; the same review note text in two runs is one line with both run ids); AC-12 (a story with no such note: `- none` under `## Known limits`). Build the story as `tests/runner/onloop1-report-decisions.test.ts` does, with the fixtures of `tests/runner/story-fixtures.ts` and `tests/runner/role-fixtures.ts`, in a temp folder.
Verify: pnpm vitest run tests/runner/budget1-known-limits.test.ts

## Task 6: the glossary and the changelog name the counted error budget
Workflow: docs
Criteria: none
Text: Write the lines of `## Documents` of the spec about `docs/GLOSSARY.md` and `CHANGELOG.md`. Do not change other parts. (The line about `hashGitConfig` is a code comment: Task 1 did it.)
  - `docs/GLOSSARY.md`, entry **Error budget**: the program now counts the error runs of the window in `agent-stack stats`. An error run is a task run with an error stop (`attempts-used`, `blocked`, `cost-limit`) or a killed task run. The target is `run.errorBudget` of gates.json, default 4. The other two events (a blocker found after "done", a red CI after a push) are still counted by the operator chat. Replace the sentence "The program does not count them yet." with these facts. Add three terms to the glossary, under the entry **Error budget**: **Error stop** (a stop named `attempts-used`, `blocked` or `cost-limit`), **Rule question** (a stop named `old-test` or `norms`), **Killed run** (a run whose last answer line has `kind` `aborted`, or a run with no answer line that is not the run of a live lock `.claude/tmp/runs/lock`). Do not change the rule of the budget.
  - `CHANGELOG.md`, the top entry (0.7.5): add lines for the new lines of `agent-stack stats` (`stops by kind:`, `task runs:`, `error budget:`), the two CSV columns `work_minutes` and `code_passes`, the field `stopKind` of the answer line of a stop, the key `run.errorBudget` (default 4), and the section "Known limits" of the story report.
Verify: grep -q "stopKind" CHANGELOG.md
