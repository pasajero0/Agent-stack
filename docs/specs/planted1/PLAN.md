# Plan of planted1

Goal (the Owner's words, `docs/roadmap.md`, gate G9): "Planted defects with one command, for the tests and for the reviewer.
The reviewer is measured twice: with the report of the writer, as today (`src/roles/prompt.ts`, `writer_report`), and without
it." Proof: "a table: share caught, by type, with and without the report".

Spec: [SPEC.md](SPEC.md). The places of the tasks were read in the code of commit `ceefb4d6` (28/12/2026).

1. Task 1: the planted settings, and the checks of the planted list and of the bases.
2. Task 2: the planted list of 30 defects.
3. Task 3: the pure parts: the match of a finding, the statistics and the table.
4. Task 4: the copy, the tests part and the reviewer part.
5. Task 5: the command `agent-stack planted`.
6. Task 6: the documents.

Rules for every task:

- Each test of a criterion is named `planted1 AC-<n>: <behaviour>`; `.claude/bin/trace` finds no other form. Each task writes its
  tests in its own new file under `tests/planted/`.
- New code goes into the new folder `src/planted/`, plus the command file `src/commands/planted.ts`, one line in `src/cli.ts`, and
  the settings reader in `src/switchboard/run-config.ts`. `src/planted/` is in no layer arrow, like `src/commands/`; do not change
  `.dependency-cruiser.cjs` (a task may not change a check config). No file under `src/runner`, `src/guards`, `src/checks`,
  `src/journal` or `src/roles` changes, so no old file there names a step.
- Each new file starts with a one-line `/** ... */` header (the codemap reads it). No code file grows over 300 lines
  (`slo.maxFileLines`). Pure logic (list checks, the match of a finding, the statistics, the table, the redaction, the estimate)
  lives in files that start no process and touch no file system. Files that start processes are separate.
- No import cycle, also no type-only cycle. `src/planted/` may import `src/roles`, `src/checks`, `src/switchboard`,
  `src/adapters`, `src/utils`, `src/shared`, and types (only `import type`) of `src/runner/types.ts`. Nothing outside
  `src/commands/planted.ts` imports `src/planted/`.
- Processes: git through `git()` of `src/adapters/git/git.ts` (an executable and an argument array); checks only through
  `runCheck` of `src/checks/run-check.ts`; each child gets the run mark `AGENT_STACK_RUN`. Paths are compared after `realpath`.
  Follow the portability skill.
- Tests: no test imports `node:child_process`; tests take `execFileSync`, `spawnSync` and `spawn` from `tests/child-env.ts`.
  Fixture repositories come from `fs.mkdtemp` under `os.tmpdir()`; their checks are small `node` scripts, never a real tool. A
  model call is a fake `claude`: `tests/helpers/fake-claude.mjs`, given as `AGENT_STACK_CLAUDE` in the env of the measure. Each
  test stays below 5 seconds (do not change `vitest.config.ts`: a task may not change it, so the new tests stay in the fast
  project). Do not use the words "driver" and "quick" in new files: `tests/arch/driverout1-words.test.ts` and
  `tests/docs/glossary-words.test.ts` count them.
- No old test changes. No new dependency. No file under `.claude/agents/` or `.agents/switchboard/` changes. `readerPrompt`
  does not change.

## Answers the tasks follow

These are open in the spec. The tasks follow these answers until a human says otherwise.

- **A1. The estimate.** The estimate line takes $0.50 for each reviewer call, 3 minutes for each defect in the tests part and 2
  minutes for each reviewer call. For 30 defects: 60 calls, $30.00, 210 minutes. For AC-11, the estimate of the next reviewer call
  is $0.50 until a call has ended, then the highest cost of a reviewer call so far in this measure. The three numbers are named
  constants in `src/planted/estimate.ts` (a guess, not a limit, so no `gates.json` key).
- **A2. `planted.prepare`.** Its default is the empty command: nothing runs (`runCheck` skips an empty command). The operator puts
  `pnpm install --offline --frozen-lockfile` into `.claude/gates.json` of this repository; that file is not in git, so no task
  writes it.
- **A3. Shared helpers of the eval runner.** They do not move. `src/planted/` gets small TypeScript versions of the `wx` write with
  `-2`, `-3` and of the `commit` and `dirty` fields. `scripts/` stays unchanged. If `pnpm check:clones` reports a clone, make the
  new code smaller; do not change `scripts/`.
- **A4. The findings of a reviewer call.** `RoleAnswer` holds no findings. The measure reads them from the record of the call that
  `callClaude` writes: `<calls>/<n>-review.json`, field `result.structured_output`, parsed with `parseReview` of
  `src/roles/answer-parse.ts`. No file of `src/roles` or `src/runner` changes.
- **A5. The reviewer role.** The reviewer is the role of the step of workflow `task` (`.agents/switchboard/workflows.json`) whose
  role writes nothing (`writes: []`); today `code-reviewer`, model `opus`. The step name passed to the call is the name of that
  step. The name `task` is one constant in `src/planted/`.
- **A6. Limit reasons.** The reason of AC-11 is `limit: planted.maxUsd` or `limit: planted.maxMin`.
- **A7. A path in a reason (AC-14).** A path under the copy (before or after `realpath`) becomes `<copy>`, then a path under
  `os.tmpdir()` (before or after `realpath`) becomes `<copy>`, then a path under the home folder becomes `~`.
- **A8. The table.** `blocks` is caught / answered calls. `named` is (caught + named) / answered calls, so `named` is never below
  `blocks`. `no ans.` is the count of calls with no answer. The tests share counts lint, verify, test and timeout as caught; its
  denominator leaves out stale entries and defects that a red clean check kept from being planted. The total row has the tests
  share, then the share of `blocks` with the report, then without it, each with its 95 % Wilson interval. The McNemar test uses
  only defects whose two calls both answered. p below 0.05 prints `difference shown`, else `no difference shown`.
- **A9. Ids of the planted list.** An id is `<type>-<n>`, n from 1 to 5, for example `wrong-value-3`.
- **A10. A clean related run that stops at its time limit** counts as red (decided by the operator): the defect gets `survived`
  with the note `baseline red: related`.

## Task 1: the planted settings, and the checks of the planted list and of the bases
Workflow: task
Criteria: AC-9
Text: Add the five `planted.*` settings, and the checks of AC-9 that read the planted list and the base files. The command itself comes in Task 5.
  - Settings. In `src/switchboard/run-config.ts` add `plantedSettings(projectDir)`. It returns `{ bases, maxUsd, maxMin, lineSlack, prepare, related }`. Defaults, kept in `DEFAULTS` of the same file: `bases` `.claude/tmp/planted/bases`, `maxUsd` 40, `maxMin` 240, `lineSlack` 3, `prepare` "" (answer A2). `related` is `commands.related`, read with the existing `str(cmds, "related", "", "commands.related")`. Read the object with `obj(parsed, "planted", false)`: `tests/claude/q1-gates-schema.test.ts` finds the top key `planted` by the form `(parsed, "planted"`. Keep the planted object in a variable named `planted`, never `parsed`, `run` or `cmds`, so the schema test does not count its keys as `run` or `commands` keys. A bad value (not a positive number; `lineSlack` not a whole number of 0 or more; `bases` or `prepare` not a string) is a `RunError` with exit 1, and its message names `planted.<key>`, not `run.<key>`. `loadRunnerConfig` does not change. The file stays below 300 lines.
  - Schema. In `templates/claude/gates.schema.json` add the top-level property `planted`: `type` `object`, `x-group` `run`, a description, and `properties` `bases`, `maxUsd`, `maxMin`, `lineSlack`, `prepare`, each with `type`, `description` and the same `default` as `DEFAULTS`. Do not add `planted` to `buildGatesConfig` of `src/claude/gates.ts`: `generate` does not write it.
  - List checks (pure), new file `src/planted/list.ts`: the six types `condition`, `boundary`, `missing-check`, `wrong-value`, `error-path`, `removed-call` as one list; the type of an entry `{ id, type, from, base, file, find, replace }`; `listProblems(value)` gives one line for each problem: not a list, an entry with a missing or empty field or a field that is not a string, an unknown type, an id twice, `from` that is not `defects.md #<n>` or `hand`, a `file` that is not `.ts`, `.js` or `.mjs`. It needs no base file and no git.
  - Base checks, new file `src/planted/bases.ts`: read `<planted.bases>/<id>.json` for each base id of the list, as `{ id, commit, task, verify, report }` (all strings). One problem line for: a missing or invalid base file; a base `id` that is not its file name; a commit that no local branch and no tag of the real repository reaches (`git for-each-ref --contains <commit> refs/heads refs/tags` gives nothing); a `find` that is not exactly once in `file` at the base commit (`git show <commit>:<file>`); a `find` whose lines are not all inside the lines that the base commit added to that file (`git diff -U0 <commit>^ <commit> -- <file>`); a `planted.bases` folder that git does not ignore (`git check-ignore -q`). Put the pure parts (count of a text, the line span of a text, the added line numbers of a `-U0` diff) in a pure file `src/planted/place.ts`; Task 3 and Task 4 use it too. A problem line names the base id, the defect id and the file, never a text of a base file.
  - Tests, new file `tests/planted/planted1-list.test.ts`, each named `planted1 AC-9: <behaviour>`: each problem kind of `listProblems` gives its line; a valid list gives none. On a fixture git repository with one base commit on a branch and a git-ignored bases folder: a valid base gives no problem; each base problem above gives its line (missing file, commit on no branch or tag, `find` twice, `find` in lines the commit did not add, a bases folder that git does not ignore). Settings: a `gates.json` with no `planted` key gives the defaults, and they equal the `default` values of the schema; `planted.maxUsd: -1` is refused with a message that names `planted.maxUsd`.
Verify: pnpm vitest run tests/planted/planted1-list.test.ts

## Task 2: the planted list of 30 defects
Workflow: task
Criteria: AC-8
Text: Write `evals/planted/defects.json`: a JSON list of 30 entries `{ "id", "type", "from", "base", "file", "find", "replace" }`, in git.
  - The 10 bases, with their base ids and commits (all are runs of the runner, each with a `Run:` trailer): `report-decisions` d4bc0aa8, `report-lines` e48e96eb, `decisions-text` 413d67a0, `records` b50bd139, `installed` 9c4b77f8, `watched-files` c0d9f5de, `task-runs` 2d8b2540, `stops-by-kind` bd40ae6b, `error-budget` ba975895, `code-passes` 48cdb987. The `base` field holds the base id. The commit is not in the list: it is in the base file, which the operator makes outside git.
  - Exactly 3 defects for each base and exactly 5 for each of the 6 types. A spread that fits: types in turn over the bases, base 1 `condition`, `boundary`, `missing-check`; base 2 `wrong-value`, `error-path`, `removed-call`; base 3 the first three again, and so on. Swap types between bases when the code of a base fits another type better, as long as each type keeps 5.
  - Ids `<type>-<n>` (answer A9). `from` is `hand`, or `defects.md #<n>` when the defect copies an entry of `docs/defects.md`.
  - `file`: a `.ts`, `.js` or `.mjs` file that the base commit changed, not a test file and not a `.sh` file. Read the files of each commit with `git show --stat <commit>`.
  - `find` stands exactly once in `file` at the base commit (`git show <commit>:<file>`), and all its lines are lines that the base commit added (`git show <commit> -- <file>`). Where possible, `find` also stands exactly once in the file at `HEAD`, so that few entries are stale.
  - Each defect changes behaviour that a user or a caller can see: a wrong count, a wrong line of output, a refusal that no longer happens, a missed case. It compiles at the base commit and at `HEAD`. It carries no comment and no name that shows it is planted. `replace` differs from `find`.
  - Tests, new file `tests/planted/planted1-defects.test.ts`, named `planted1 AC-8: <behaviour>`: it reads the real `evals/planted/defects.json`; it finds 30 entries, 30 different ids, 5 for each of the 6 types, 3 for each base, and the base ids are exactly the 10 ids above; `listProblems` of Task 1 finds no problem. The test runs no git: the base commits are reachable only from local branches, so a clean clone in CI does not have them (spec, Contract). The real bases are checked by AC-9 at the first real start by the operator.
Verify: pnpm vitest run tests/planted/planted1-defects.test.ts

## Task 3: the pure parts: the match of a finding, the statistics and the table
Workflow: task
Criteria: AC-6, AC-7, AC-13, AC-15
Text: Write the parts that decide and count, with no process and no file system. Task 4 and Task 5 use them.
  - New file `src/planted/match.ts`. `sameFile(findingFile, defectFile, copy, copyReal)` accepts `path`, `./path`, `a/path`, `b/path`, and an absolute path inside the copy before or after `realpath` (both forms are given as arguments, so the function reads no file). `plantedLines(text, find, replace)` gives the first and last line of the replacement in the new file (use `src/planted/place.ts` of Task 1). `callOutcome(findings, defect, lines, lineSlack)` gives `caught` when a critical finding names the file and a line within `lineSlack` lines of the planted lines; else `named` when a warning does; else `missed`, with the note `file only` when a finding names the right file but no line in reach. A finding with no file or no line never counts as `caught` or `named`. Several findings at the place count once. Each other critical finding counts as `other critical`. A finding keeps only its file (relative to the copy), line and severity, never its text.
  - New file `src/planted/stats.ts`. `wilson(k, n)` gives the share and its 95 % Wilson interval (z = 1.96). Example: 18/30 gives 0.60 [0.42–0.75]; 21/29 gives 0.72 [0.54–0.85]. `mcnemar(b, c)` gives the exact two-sided p: `min(1, 2 · Σ_{i=0..min(b,c)} C(b+c, i) / 2^(b+c))`, and 1 when b + c = 0. Example: b 2, c 5 gives 0.45.
  - New file `src/planted/table.ts`. From the records of the defects it builds the rows (one for each type, and the total) and the printed lines in the form of the table of the spec (Contract): the header of two lines; a row for each type with `tests caught`, `related only`, and for each reviewer condition `blocks`, `named`, `no ans.`; the total line with the shares and their intervals; `tests by check: lint · verify · test · timeout · related only · survived` (with `baseline red` when there is one); `paired: caught only with the report <b>, only without <c>, McNemar p <p>: <difference shown | no difference shown>`; `other critical findings: <n> with the report, <m> without`; and the last line with `stale: <count> (<ids>)`, the dollars, the time `h:mm:ss`, the short commit and the version. Answer A8 says how each share is counted. A call with `no answer` counts only in `no ans.` and is left out of the share of its condition (AC-13). Stale entries are left out of the tests share and named in the last line.
  - Put the shared types of the records of the measure in `src/planted/types.ts`.
  - Tests, new file `tests/planted/planted1-match.test.ts`, each named `planted1 AC-<n>: <behaviour>`: AC-6 (critical within the slack is `caught`, at slack + 1 it is not; a warning is `named`; other critical findings are counted); AC-15 (each of the five file forms matches; no file or no line is never `caught` or `named`; the right file only is `missed` with `file only`; two findings at the place count once); AC-13 (a `no answer` call is in `no ans.` and out of the share); AC-7 (the Wilson and McNemar examples above; the printed lines for a small set of records have the form of the spec table).
Verify: pnpm vitest run tests/planted/planted1-match.test.ts

## Task 4: the copy, the tests part and the reviewer part
Workflow: task
Criteria: AC-2, AC-3, AC-4, AC-5, AC-10, AC-13, AC-15
Text: Write the parts that start processes. Task 5 joins them into the command.
  - New file `src/planted/copy.ts`. `makeCopy(realDir)`: a folder from `fs.mkdtemp(join(os.tmpdir(), "agent-stack-planted-"))`; inside it `repo/` from `git clone --no-checkout <realDir> repo`, then `git checkout --detach <sha of HEAD of realDir>`; then copy `.claude/` of the real tree without `.claude/tmp/` and without `.claude/settings.local.json`, and `.agents/switchboard/` (`fs.cpSync` with a filter). The call records go to `calls/` beside `repo/`, never inside it: `taskDiff` adds untracked files to the diff. Never use `git worktree`. `restore(copy, ref)`: `git reset --hard <ref>` and `git clean -fd` (no `-x`: `node_modules` and the copied `.claude/` stay). `removeCopy(copy)` removes the folder. Nothing writes into the real tree.
  - New file `src/planted/tests-part.ts`. With `loadRunnerConfig(repo)` and `plantedSettings(repo)` of the copy: run `planted.prepare` once, then on the clean copy at `HEAD` `commands.lint`, the verify of each base, `commands.test`. Each check through `runCheck` with `run.checkTimeoutMin` and the env `{ AGENT_STACK_RUN: <run id> }`. Then for each defect alone: plant it at `HEAD` (replace the one `find` in `file`), run `commands.lint`, the verify of its base, `commands.test` in this order, stop at the first red check, and record `lint`, `verify`, `test`, or `timeout` (a check with `timedOut`). Restore the copy to `HEAD` before the next defect.
  - AC-4: a defect that survives the three checks gets `commands.related` with `relatedCommand(related, directImporters(repo, [file], testGlobs))` of `src/checks/related-files.ts`. Red: `related only`. Green: `survived`. Stopped at its time limit: `survived` with the note `related timeout`. None of them counts as caught. Before the first related check of a file, run the same command on the clean copy at `HEAD` and keep its result for that file. If that clean run is red or stops at its time limit (answer A10), the defect gets `survived` with the note `baseline red: related`, never `related only`. A file with no direct importer gets `survived` with the note `no related test` (AC-15).
  - AC-10: a red `planted.prepare`, `commands.lint` or `commands.test` on the clean copy plants no defect in the tests part; each defect records `baseline red: <check>` with the exit code. A red verify of a base on the clean copy plants no defect of that base; they record `baseline red: verify <base id>`. A defect whose `find` is not exactly once in its file at `HEAD` is a stale entry: it is not planted and records `stale`. In each case the reviewer part still runs.
  - New file `src/planted/reviewer-part.ts`. For each defect: `git checkout --detach <base commit>` in the copy, apply the defect, and make two reviewer calls on the diff of the base commit against its parent: one with the report of the base, one with an empty report (`readerPrompt` shows `(no report)`). Use `claudeRoles({ projectDir: repo, runId, callsDir: <copy>/calls, env })` of `src/roles/call-role.ts`; the request has the role and its name of answer A5, `task: { text, verify }` of the base file, `base: <commit>^`, `report` (the base report or ""), `attempt: 1`, `feedback: null`, `ran: []`, `afterWriter: true`, and the abort signal. Defect number n counts from 1 in list order: odd n calls with the report first, even n without it first. Read the findings as answer A4 says and decide with `callOutcome` of Task 3. A call that ends `blocked`, `aborted` or `cost-limit`, or with a record whose output does not parse, is `no answer` with its reason (AC-13). Record the cost and the seconds of each call. Restore the copy before the next defect.
  - Tests, new file `tests/planted/planted1-parts.test.ts`, each named `planted1 AC-<n>: <behaviour>`. A fixture repository: a small `src/` file, a test file that imports it, a `.gitignore` with `.claude/`, `.agents/switchboard/` from `defaultFiles` of `src/claude/switchboard-default.ts`, a `.claude/gates.json` whose `commands.lint`, `commands.test`, `commands.related` and `planted.prepare` are small `node` scripts that turn red when a marker text is in the source, one base commit on a branch, and base files in an ignored folder. Prove: AC-2 (the copy is under `os.tmpdir()` after `realpath`; after `removeCopy` the real `HEAD`, index, tracked and untracked files are as before, and the copy is gone); AC-3 (the order of the checks on the clean copy and for each defect; the first red check stops; the copy is back at `HEAD` before the next defect; the fake `claude` is started 0 times, counted by its log `FAKE_CLAUDE_LOG`); AC-4 (`related only`, `survived`, `related timeout`, `baseline red: related`, using a small `run.checkTimeoutMin` for the timeout case); AC-15 (`no related test`); AC-10 (each baseline red case, and a stale entry, while the reviewer part still runs); AC-5 (two calls per defect, the order for odd and even defects, the prompt with the report and with `(no report)`, read from the log of the fake `claude`); AC-13 (a fake answer that does not parse gives `no answer`).
Verify: pnpm vitest run tests/planted/planted1-parts.test.ts

## Task 5: the command `agent-stack planted`
Workflow: task
Criteria: AC-1, AC-2, AC-7, AC-9, AC-11, AC-12, AC-14
Text: Join the parts into one measure and wire the command `agent-stack planted [--yes]` in `src/cli.ts`. Exit 0: complete; 1: refused before the copy; 2: incomplete.
  - New file `src/planted/estimate.ts` (pure): the estimate line with the number of defects, bases, reviewer calls, dollars and minutes (answer A1), for example `planted: 30 defects, 10 bases, 60 reviewer calls, about $30.00 and 210 min (limits $40, 240 min)`.
  - New file `src/commands/planted.ts`: read the settings, the list and the bases (Task 1). Each problem prints one line; then exit 1 with no copy and no call. Print the estimate line. An estimate above `planted.maxUsd` is refused, also with `--yes`. With `--yes` start at once. Else, with a terminal (`process.stdin.isTTY`), ask `Start? [y/N]` with `askHuman` of `src/utils/ask-human.ts`, and start only on `y` or `yes`. No terminal and no `--yes`, or another answer: print `not started`, exit 1. The ask and the terminal test are parameters, so a test gives them. Wire `abortOnSignals` of `src/adapters/process/signals.ts` to the abort signal of the measure.
  - New file `src/planted/measure.ts`: make the copy, run the tests part, then the reviewer part, then build the table. AC-11: before each check and each reviewer call, if the spent dollars plus the estimate of the next call (answer A1) would pass `planted.maxUsd`, or `planted.maxMin` minutes have passed, start nothing more: write the results file with `complete: false` and `reason: limit: planted.maxUsd` or `limit: planted.maxMin` (answer A6), print the table of what was done, exit 2. The clock is a parameter (`now`), so a test needs no wait. AC-12: on the abort signal or a thrown error, stop the child processes and wait for them (`runCheck` and the role call end on the signal), write the results file with `complete: false` and the reason, remove the copy, exit 2. The copy is removed on every path (`finally`).
  - New file `src/planted/results.ts`: the results file `evals/planted/results/<YYYY-MM-DD-HHMMSS>.json` (local time) in the real repository, written with the flag `wx`; a taken name moves on to `-2`, `-3`. Fields: `version` 1, `startedAt`, `finishedAt`, `agentStack` (`toolVersion()`), `commit` (short sha of `HEAD` of the real repository), `dirty` (the real tree has changes), `complete`, `reason`, the limits, `costUsd`, `durationSec`, one record for each defect (id, the tests outcome and its check or note, each reviewer call with its outcome, reason, the file, line and severity of each finding, cost and seconds), and the rows of the table. Print the table and `results: evals/planted/results/<name>.json` (a relative path).
  - New file `src/planted/redact.ts` (pure), AC-14: before a line is printed or the results file is written, remove each text of a base file (its task, verify and report, and each of their non-empty lines) and replace paths as answer A7 says. A path inside the copy is written relative to the copy. A record holds no text of a finding, no output of a check, no text of a base file and no absolute path.
  - Tests, new file `tests/planted/planted1-measure.test.ts`, each named `planted1 AC-<n>: <behaviour>`. Use the fixture of Task 4 (copy its small builder into this file or a new helper under `tests/planted/`; do not change the test file of Task 4) and the fake `claude`. Prove: AC-1 (the estimate line; a `y` answer starts; `--yes` starts with no question); AC-9 (no terminal and no `--yes`, an answer `n`, an estimate above `planted.maxUsd`, and a list problem: one line each, exit 1, no copy under `os.tmpdir()`, 0 starts of the fake `claude`); AC-2 (after a whole measure, the real `HEAD`, index, tracked and untracked files are as before plus only the new results file, and the copy is gone); AC-7 (a complete measure prints the table and writes the results file, a second measure in the same second writes `-2`, exit 0); AC-11 (a small `planted.maxUsd` and a fake clock each stop the measure with `complete: false`, `limit: planted.maxUsd` or `limit: planted.maxMin`, exit 2); AC-12 (an abort during a check gives `complete: false`, exit 2, the copy removed, the real tree as AC-2 says); AC-14 (one unique marker in the task, the verify and the report of a fixture base is found neither in the results file nor in the output, and the output and the file hold no path under the copy, `os.tmpdir()` or the home folder).
Verify: pnpm vitest run tests/planted/planted1-measure.test.ts

## Task 6: the documents
Workflow: docs
Criteria: none
Text: Write the documents of the spec (`## Documents`). English, short sentences, the words of `docs/GLOSSARY.md`.
  - `docs/GLOSSARY.md`: new entries **Planted defect** (one change of the code made on purpose: a file, an exact text to find, its replacement, a type, and where it comes from), **Planted list** (`evals/planted/defects.json`, in git) and **Base** (of the planted list: one real commit of this repository made by the runner, with the task text, the verify and the report of its writer; its file lies outside git). At "The reviewer is measured": `agent-stack planted` measures (1) catch rate from version 0.7.6; (2) false findings is still not built.
  - `README.md`: the command `agent-stack planted` and its flag `--yes`; the five settings with their defaults: `planted.bases` `.claude/tmp/planted/bases`, `planted.maxUsd` 40, `planted.maxMin` 240, `planted.lineSlack` 3, `planted.prepare` (empty by default; for this repository `pnpm install --offline --frozen-lockfile`); that it works in a temp copy and does not change the real tree, except the new results file; that the bases lie outside git and the operator makes them by hand from `state.json`; what it costs: it prints an estimate line first, and it stops at `planted.maxUsd`.
  - `docs/metrics/README.md`: a section on the results files under `evals/planted/results/`: they hold no text of a writer and no absolute path, and no table of `agent-stack metrics` reads them yet.
  - `CHANGELOG.md`, the entry `0.7.6 — in work`: the command `agent-stack planted`, the planted list of 30 defects over 10 bases, and that the bases stay outside git.
Verify: grep -q "planted.lineSlack" README.md
