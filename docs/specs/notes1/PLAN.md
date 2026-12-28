# Plan of notes1

Goal (the Owner's words): "repair five open notes of the code reviewer from the work of 25/12".

Spec: [SPEC.md](SPEC.md). Four tasks of code and tests, one behaviour each. Each task writes one new test file. Its
`Verify:` runs that file and the old test files that the spec names as the proof of the same output.

## Answers the tasks follow

The operator gave these answers. The tasks follow them:

- **Open question of the spec.** `tableLines` keeps only `budget`. `liveId` goes only to `countRuns`. No parameter is
  left unused.
- The CSV bytes are proven by `runstats1 AC-9` (`tests/journal/runstats1-csv.test.ts`,
  `tests/journal/runstats1-edges.test.ts`), `budget1 AC-2` (`tests/journal/budget1-task-runs.test.ts`) and
  `budget1 AC-15` (`tests/journal/budget1-error-budget.test.ts`). The verify of Task 1 names them.
- `writeCsv` takes pairs of a run and its summary: `{ run, summary }`.
- The `git` helper of `tests/arch/dup-lists-tracked.test.ts` drops its own `GIT_*` filter, because
  `tests/child-env.ts` already removes every `GIT_*` variable.
- The shared grouping helper takes a key and keeps each run id once.

The spec leaves some small choices open. Until a human says otherwise, the tasks follow these answers:

- `countRuns(runs, liveId)` returns `{ groups, summaries }`. `summaries` has one `RunSummary` for each run, in the
  order of `runs`.
- `tableLines(counted, found, since, budget)`: `counted` is the result of `countRuns`; `budget` is
  `{ target: number; warning?: string }`.
- After Task 2, only `countRuns` calls `summarize`, so `summarize` loses its `export` (`pnpm check:dead` flags an
  export that no file imports).
- The grouping helper is the new file `src/runner/runs-by-key.ts`. Both users are in `src/runner/`, so it does not go
  to `src/shared/`.
- The function that drops the `GIT_*` variables is `gitEnv(base = process.env)` in `scripts/arch/core.mjs`.
- The line of `## Documents` (the doc comment of `lenientValue`) is a comment in `src/switchboard/run-config.ts`, a
  code file. A `docs` task may not write it, so Task 2 writes it. budget1 did the same with `hashGitConfig`. So this
  plan has no `docs` task.
- `.claude/bin/trace notes1` needs a test named `notes1 AC-<n>` for each criterion. So Tasks 2, 3 and 4 also write a
  small new test for AC-2, AC-3 and AC-4. The old tests that the spec names stay the proof that the output did not
  change.

## Task 1: the CSV takes its cells from the summaries of countRuns
Workflow: task
Criteria: AC-1, AC-5
Text: Today `agent-stack stats --csv` counts each run again for the CSV: `lineOf` in `src/journal/stats-csv.ts` calls `summarize(run, null)`. After this task the CSV uses the summary that `countRuns` already made.
  - AC-1: when `writeCsv` gets the summary of a run from `countRuns`, it writes the cells `stops`, `work_seconds`, `wait_seconds`, `cost_usd` and `code_passes` (and the other cells that come from the summary: `run`, `workflow`, `end`, `unknown_cost_steps`, `commits`, `work_minutes`) from that summary, not from a new count.
  - AC-5: if a run has no answer line and is the run of a live lock, `agent-stack stats --csv` writes the same CSV bytes as for the same run with no lock. The CSV has no column for a killed run.
  - `src/journal/stats-count.ts`: `countRuns(runs, liveId)` returns `{ groups: Group[]; summaries: RunSummary[] }`. It calls `summarize` once per run, as now, and keeps each summary in the order of `runs`. The groups stay exactly as they are.
  - `src/journal/stats-csv.ts`: `writeCsv(file, runs, projectDir)` becomes `writeCsv(file, rows, projectDir)`, where `rows` is `Array<{ run: StatsRun; summary: RunSummary }>`. `lineOf` takes one row and reads its summary. `tokenCells` still reads the token cells from `run`, as now. Remove the import of `summarize`. The header and the order of the cells stay as they are.
  - `src/commands/stats.ts`: call `countRuns` once. Pass `counted.groups` to `tableLines` (its parameters do not change in this task; Task 2 changes them). Pass the rows to `writeCsv`: each run of `found.runs` with the summary of the same index. Use no `as` cast and no `!`. The line `csv: <file> (<n> runs)` stays as it is.
  - This task changes no old test. No old test calls `countRuns` or `writeCsv`; they all call `statsCommand`.
  Rules: no new dependency; `src/journal/` gets no new import from `src/runner/`; no step name of a workflow in the code; no code file over 300 lines; no export that only tests use.
  Tests, in the new file `tests/journal/notes1-csv.test.ts`, one test per criterion, named `notes1 AC-<n>: <behaviour>`. AC-1: write one journal with step lines into a temp folder, read it with `readRuns`, call `countRuns`, change the summary (for example `work: 600` and two `stops`), call `writeCsv` with that row; the CSV line has `work_seconds` 600, `work_minutes` 10.0 and `stops` 2. AC-5: one run with a start line and step lines and no answer line. Call `statsCommand` with `--csv` twice: once with a lock `{ "id": "<run id>", "pid": process.pid }` in `.claude/tmp/runs/lock`, once with no lock. The two CSV files are equal byte for byte. The table of the first call has no `killed`, the table of the second call has `killed 1`, so the two summaries really differ. Make temp folders with `mkdtempSync(join(tmpdir(), ...))` and remove them with `rmSync` in `afterEach`. Never read `.claude/` of this repo. The test starts no child process.
Verify: pnpm vitest run tests/journal/notes1-csv.test.ts tests/journal/runstats1-csv.test.ts tests/journal/runstats1-edges.test.ts tests/journal/budget1-task-runs.test.ts tests/journal/budget1-error-budget.test.ts

## Task 2: tableLines takes the error budget as its own parameter
Workflow: task
Criteria: AC-2
Text: Today `tableLines` in `src/journal/stats-table.ts` has one parameter `live` with both `liveId` and the error budget, and it counts each run again (`summarize(r, liveId)`, line 44).
  - AC-2: when `agent-stack stats` prints the table, it takes the error budget from a parameter `budget` of its own. No parameter of `tableLines` carries both the live run id and the budget.
  - `src/journal/stats-table.ts`: the new form is `tableLines(counted, found, since, budget)`. `counted` is the result of `countRuns` (Task 1): `{ groups, summaries }`. `budget` is `{ target: number; warning?: string }`. Use `counted.summaries` for `taskRunsLine` and `errorBudgetLine`. Remove the call of `summarize` and its import. `tableLines` gets no `liveId`.
  - `src/journal/stats-count.ts`: `summarize` loses its `export`, because only `countRuns` calls it now.
  - `src/commands/stats.ts`: `liveId` goes only to `countRuns`. Pass `counted` and `errorBudget(projectDir)` to `tableLines`.
  - Every line of `agent-stack stats` stays the same, in the same order.
  - Also in this stage, with no criterion (the line of `## Documents` of the spec): in `src/switchboard/run-config.ts`, change the doc comment of `lenientValue` (line 158). Say why the helper exists: the test of the gates schema (`tests/claude/q1-gates-schema.test.ts`, Q1 AC-4) finds a read of a key by the call form `(run, "key")`; a read as `run["errorBudget"]` would not be found. Keep "Never throws". Change no code of `run-config.ts`.
  - This task changes no old test. No old test calls `tableLines`.
  Rules: no new dependency; `src/journal/` gets no new import from `src/runner/`; no step name of a workflow in the code; no code file over 300 lines; no export that only tests use.
  Tests, in the new file `tests/journal/notes1-table.test.ts`, one test named `notes1 AC-2: <behaviour>`. Write two task runs (their lines have `workflow` `task`) into a temp folder: one with no answer line, one done. Read them with `readRuns`, call `countRuns(found.runs, <id of the run with no answer line>)`, and call `tableLines(counted, found, undefined, { target: 0, warning: "warning: test" })`. The line `warning: test` comes just before the `error budget:` line, and that line ends with `target at most 0: within`: the run of the live id is not killed, so `tableLines` used the summaries of `countRuns`. Make temp folders with `mkdtempSync(join(tmpdir(), ...))` and remove them with `rmSync` in `afterEach`. The test starts no child process.
Verify: pnpm vitest run tests/journal/notes1-table.test.ts tests/journal/budget1-error-budget.test.ts tests/journal/budget1-stops-by-kind.test.ts tests/journal/runstats1-stats.test.ts tests/journal/runstats1-edges.test.ts

## Task 3: one helper groups the texts of the story report with their run ids
Workflow: task
Criteria: AC-3
Text: Today two pieces of code group a text with the ids of its runs: `warnedOf` in `src/runner/story-report.ts` (line 137, the warnings) and `limits` in `src/runner/story-report-text.ts` (line 67, the known limits).
  - AC-3: when two runs carry the same warning, or the same review note or accepted question, the story report prints one line with the ids in the order it met them, each id once. One helper makes both groups.
  - New file `src/runner/runs-by-key.ts`, with a one-line `/** ... */` header. It exports one function, for example `runsByKey<T>(items: Iterable<T>, keyOf: (item: T) => string, runOf: (item: T) => string): Array<{ item: T; runs: string[] }>`. The groups come in the order their key is first met. Each group keeps its first item and each run id once, in the order met.
  - `src/runner/story-report.ts`, `warnedOf`: make one item for each warning of each id (`{ text, run }`), group them by the text with the helper, and return `{ text, runs }` as now.
  - `src/runner/story-report-text.ts`, `limits`: keep only the kinds `review note` and `question accepted with the run`, as now. Group them with the helper by the key `JSON.stringify([kind, text])`, as now. The lines and `- none` stay the same.
  - Every line of the story report stays the same. A run that holds the same warning twice keeps its id once, as now (`runFact` keeps each warning of a run once, `src/runner/story-run-facts.ts:68`).
  - This task changes no old test.
  Rules: no new dependency; no step name of a workflow in the code; no code file over 300 lines; no export that only tests use.
  Tests, in the new file `tests/runner/notes1-runs-by-key.test.ts`, one test named `notes1 AC-3: <behaviour>`. Call the helper with items of the keys and runs `a/r1`, `b/r2`, `a/r2`, `a/r1`: the result is two groups, `a` with runs `r1, r2` and then `b` with run `r2`. The test starts no child process.
Verify: pnpm vitest run tests/runner/notes1-runs-by-key.test.ts tests/runner/onloop1-report.test.ts tests/runner/budget1-known-limits.test.ts

## Task 4: one function of core.mjs gives git its environment, and dup-lists throws when git fails
Workflow: task
Criteria: AC-4, AC-6
Text: Today two pieces of code drop the `GIT_*` variables: `trackedFiles` in `scripts/arch/dup-lists.mjs` (line 43) and the `git` helper of `tests/arch/dup-lists-tracked.test.ts` (line 19). No test proves that dup-lists throws when git fails.
  - AC-4: when dup-lists reads a git work tree, it starts git with the environment that one function of `scripts/arch/core.mjs` gives, with no `GIT_*` variable.
  - AC-6: if the folder has a `.git` file that points to a folder that does not exist, `scanDupLists` throws an error whose message starts with `dup-lists: git ls-files failed in <folder>`. The code already does this; this task adds the test.
  - `scripts/arch/core.mjs`: add and export `gitEnv(base = process.env)`. It returns a copy of `base` with no variable whose name starts with `GIT_`. Add a one-line doc comment.
  - `scripts/arch/dup-lists.mjs`, `trackedFiles`: use `gitEnv()` in place of its own filter. The spawn, its arguments and the error message stay as they are.
  - Old test that this task must change, because the operator orders it: `tests/arch/dup-lists-tracked.test.ts`, the `git` helper (lines 17-22). Remove its own `GIT_*` filter and its `env` option, because `spawnSync` of `tests/child-env.ts` already removes every `GIT_*` variable. Change its doc comment to say that. Change nothing else in it.
  - Leave `isBanned` of `tests/child-env.ts` as it is: it guards every test, not dup-lists.
  Rules: no new dependency; no step name of a workflow in the code; `scripts/arch/core.mjs` and `dup-lists.mjs` stay plain ESM JavaScript.
  Tests, in the new file `tests/arch/notes1-dup-lists-git.test.ts`, one test per criterion, named `notes1 AC-<n>: <behaviour>`. Import the scripts as `tests/arch/dup-lists-tracked.test.ts` does (`await import(new URL(...).href)`). Start git only with `spawnSync` of `tests/child-env.ts`. AC-4: (1) `gitEnv({ GIT_DIR: "x", GIT_WORK_TREE: "y", PATH: "/bin", HOME: "/h" })` equals `{ PATH: "/bin", HOME: "/h" }`; (2) make two temp repositories with `git init -q`; in both, write `src/a.ts` and `.claude/gates.json` with the same list; the second tracks both files (`git add -f`); the first tracks only `src/a.ts`; set `GIT_DIR` to the `.git` of the second with `vi.stubEnv`; `scanDupLists(<first>).count` is 0, so git did not read the second repository (with `GIT_DIR` passed on, the count would be 1). AC-6: write a `.git` file with `gitdir: <temp folder>/missing` into a temp folder; `scanDupLists(<temp folder>)` throws, and the message starts with `dup-lists: git ls-files failed in <temp folder>`. Make temp folders with `mkdtempSync(join(tmpdir(), ...))`; remove them with `rmSync` and call `vi.unstubAllEnvs()` in `afterEach`.
Verify: pnpm vitest run tests/arch/notes1-dup-lists-git.test.ts tests/arch/dup-lists-tracked.test.ts
