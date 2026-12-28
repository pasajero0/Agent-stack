---
stage: planted1
---

# Planted defects: one command measures how many the tests and the reviewer catch

## Purpose

Goal (the Owner's words, `docs/roadmap.md`, gate G9 and step 9 of "The finish: level L3", 23/12): "Planted defects with
one command, for the tests and for the reviewer. The reviewer is measured twice: with the report of the writer, as
today (`src/roles/prompt.ts`, `writer_report`), and without it." Proof: "a table: share caught, by type, with and
without the report".

**Now.** The tests were measured once, by hand: 27 places of the code broken one at a time, 23 caught (release 0.7.1,
`docs/metrics/measures-2026-12.md`, `docs/factory-contract.md` row 14). The list of the 27 places was not kept. The
reviewer was never measured (`docs/GLOSSARY.md`, "The reviewer is measured": "Not built yet"). The reviewer of a run
gets the report of the last writer in the tag `writer_report`, or `(no report)` when the report is empty
(`src/roles/prompt.ts:175`). Since 25/12 the step `checks` of the workflow `task` (`.agents/switchboard/workflows.json`)
runs `lint`, `task-verify` and `test`; `related` left the task (release 0.7.5). The eval runner (`scripts/eval.mjs`)
runs tasks in temp copies, asks before it spends money, and writes a results file that it never overwrites
(`scripts/eval/report.mjs:76-93`). It measures whole runs, not single checks.

**After.** `agent-stack planted` reads the list of 30 planted defects from git and the bases from a folder that git
ignores. In a temp copy it plants each defect alone and runs the checks of a task, as the workflow `task` runs them. It
then gives the reviewer each diff with a planted defect twice: once with the report of the writer, once without it. It
prints one table, by type of defect, and writes a results file with no text of a writer. The real tree does not change.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | The measure takes the reviewer role and its model from `roles.json`, and the checks from `gates.json`; it adds no workflow |

No new ADR. Decided here, each with its reason:

- **A command of the CLI, not a script.** The measure must run the same code as the line. A check runs through
  `runCheck` (`src/checks/run-check.ts:75`). The related tests come from `directImporters` and `relatedCommand`
  (`src/checks/related-files.ts:122`, `:168`). The reviewer prompt comes from `readerPrompt` (`src/roles/prompt.ts:153`),
  and the call from the same role call as a run (`claudeRoles`, `src/roles/call-role.ts:127`). A script in `scripts/`
  can reach this code only through `dist/` internals.
- **Reused behaviour of the eval runner and the release check.** The estimate line, the question `[y/N]`, `--yes`, and
  the refusal with no terminal (`scripts/eval.mjs:28-53`). The results file with `wx` and the names `-2`, `-3`
  (`scripts/eval/report.mjs:76-93`). The stop at a money limit (`runPaid`, `scripts/release-check/paid.mjs:83-113`). The
  fields `agentStack`, `commit` and `dirty` of a results file (`scripts/eval/report.mjs:99-111`). The plan decides
  whether shared helpers move.
- **The tests part measures the checks of a task as they are on 25/12.** For each defect: `commands.lint`, then the
  verify of its base (the `task-verify` of that task), then `commands.test`; the first red check stops it. A defect that
  survives all three also gets `commands.related` with the direct importers of its file. A red `related` is recorded
  apart, as `related only`, and never counts as caught by the task.
- **The bases stay outside git.** The repository is public, and a base holds the report of a writer. The operator makes
  each base file by hand from the `state.json` of a finished run. The program only reads the base files and never copies
  their text into the results file or the printed output.
- **The program decides "caught".** A finding counts only by its file, line and severity, never by its words. No model
  judges another model (the idea "The program decides done", `docs/GLOSSARY.md`).
- **A share has an interval.** Each share has its 95 % Wilson interval. The difference "with the report" against
  "without it" uses the paired outcomes of the same defects and the exact McNemar test. With 30 defects and one try, a
  share near 0.8 has an interval of about ±0.15, so a smaller difference is shown as `no difference shown`.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, role, workflow, story (runner), eval runner, try,
Owner, run mark.

- **Planted defect** (local): one change of the code made on purpose: a file, an exact text to find, its replacement,
  a type, and where it comes from.
- **Planted list** (local): `evals/planted/defects.json`, in git.
- **Base** (local): one real commit of this repository made by the runner, with the task text, the verify and the report
  of its writer as they were. Its file lies outside git. Its diff (commit against its parent) is the diff that the
  reviewer gets.
- **Measure** (local): one start of `agent-stack planted`, from the copy to the results file.
- **Reviewer call** (local): one call of the reviewer role on one diff, with the report or without it.
- **Caught** (local): for the tests part, a check of the task that was green on the clean copy is red, or stopped at its
  time limit. For the reviewer, a critical finding at the place of the defect.
- **Named** (local): a finding of severity warning at the place of the defect. The line does not stop on it.
- **Stale entry** (local): a planted defect whose text to find is not exactly once in its file at `HEAD`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| start | the list or a base has a problem, or no yes | refused, exit 1, no copy | AC-9 |
| start | the list is valid and the Owner says yes | copy made | AC-1, AC-2 |
| copy made | a check is red on the clean copy | the defects of that check refused, the rest goes on | AC-10 |
| tests part | a defect is planted | caught by lint, verify, test or timeout; related only; survived | AC-3, AC-4 |
| reviewer part | a reviewer call ends | caught, named, missed or no answer | AC-5, AC-6, AC-13 |
| any | the money or the time limit is reached | incomplete, exit 2 | AC-11 |
| any | a signal or an error | incomplete, exit 2, copy removed | AC-12 |
| all done | — | table printed, results file, exit 0 | AC-7 |

## Contract

- **Command.** `agent-stack planted [--yes]`. It runs the tests part, then the reviewer part. Exit 0: complete;
  1: refused before the copy; 2: incomplete.
- **`evals/planted/defects.json`** (in git). A list of `{ "id", "type", "from", "base", "file", "find", "replace" }`.
  `type` is one of `condition`, `boundary`, `missing-check`, `wrong-value`, `error-path`, `removed-call`. `from` is
  `defects.md #<n>` or `hand`. `base` is the id of a base. `find` must be exactly once in `file` at the base commit,
  inside the lines that the base commit added. The list has 30 entries, 5 for each type, over 10 bases.
- **Base files** (outside git). `<planted.bases>/<id>.json`: `{ "id", "commit", "task", "verify", "report" }`: the
  commit, and the task text, the verify and `lastReport` from the `state.json` of that run (`src/runner/state.ts:47`).
  The commit must be reachable from a local branch or a tag of the real repository, because `git clone` takes no other
  ref. On 28/12, 36 commits with a `Run:` trailer are
  reachable from local branches and none from `HEAD`, because a release is a squash merge.
- **Settings** (`gates.json`, read with the others in `src/switchboard/run-config.ts`; each described in
  `templates/claude/gates.schema.json`): `planted.bases` `.claude/tmp/planted/bases`, `planted.maxUsd` 40,
  `planted.maxMin` 240, `planted.lineSlack` 3, and `planted.prepare`, a command run once in the copy (for this
  repository `pnpm install --offline --frozen-lockfile`). Each check keeps `run.checkTimeoutMin`, each reviewer call
  `run.stepTimeoutMin`.
- **The copy.** A `git clone --no-checkout` of the real repository into a folder from `fs.mkdtemp` under
  `os.tmpdir()`, then a checkout of the commit of `HEAD`. Then the measure copies the folder `.claude/` of the real tree
  into it, without `.claude/tmp/` and without `.claude/settings.local.json`, and the folder `.agents/switchboard/`.
  The reason: `.claude/` is not in git, and `commands.lint` of this repository runs `node .claude/bin/import-cycles.mjs`,
  so a copy with only `gates.json` and the agent files makes the clean copy red. It never uses `git worktree`, which
  writes into `.git/worktrees` of the real repository.
- **Results file** (in git). `evals/planted/results/<YYYY-MM-DD-HHMMSS>.json`: `version` 1, `startedAt`, `finishedAt`,
  `agentStack`, `commit`, `dirty`, `complete`, `reason`, the limits, `costUsd`, `durationSec`; one record for each defect
  (its id, the tests outcome and its check, and each reviewer call with its outcome, the file, line and severity of
  each finding, cost and seconds); and the rows of the table. A record holds no text of a finding, no output of a
  check, no text of a base file and no absolute path.
- **Table** (printed, and the same rows in the file):

  ```text
  type           tests    related  reviewer, report        reviewer, no report
                 caught   only     blocks  named  no ans.  blocks  named  no ans.
  condition      3/5      1        3/5     4/5    0        4/5     5/5    0
  total          21/29 0.72 [0.54–0.85] · 18/30 0.60 [0.42–0.75] · 21/30 0.70 [0.52–0.83]
  tests by check: lint 6 · verify 9 · test 5 · timeout 1 · related only 3 · survived 5
  paired: caught only with the report 2, only without 5, McNemar p 0.45: no difference shown
  other critical findings: 7 with the report, 9 without
  stale: 1 (wrong-value-3) · $21.40 · 1:52:10 · commit abc1234 · agent-stack 0.7.6
  ```

## Constraints

- **Must not:** add a dependency. Check: `package.json` diff, review.
- **Must not:** change the real tree, except the new results file. Check: AC-2 and AC-12 tests compare it before and
  after.
- **Must not:** change `readerPrompt`, the agent files, or the files of `.agents/switchboard/`. The measure measures the
  reviewer as it is. Check: the old tests of `tests/roles/` stay unchanged and green; the diff of the stage has no file
  under `.claude/agents/` or `.agents/switchboard/`.
- **Must not:** call a model in the tests part. Check: AC-3 test with a fake `claude` that counts its starts.
- **Must keep:** every other command works as today, with or without `planted.*` keys. Check: the old tests stay
  unchanged and green.
- **Must keep:** processes are started with an executable and an argument array, and checks through `runCheck`; paths
  are compared after `realpath` (macOS gives `/var` as `/private/var`); each child gets the run mark. Check: the
  portability skill in review.
- **When goals conflict:** the real tree unchanged > no text of a writer in git > a correct count > the money limit >
  the whole measure > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack planted` starts with a valid planted list and valid bases, THE SYSTEM SHALL print one estimate line with the number of defects, bases, reviewer calls, dollars and minutes, and SHALL start only after `y` or `yes` in a terminal, or at once with `--yes`.
- **AC-2:** WHEN a measure runs, THE SYSTEM SHALL do every write, check and reviewer call inside the copy; after the measure the real repository SHALL have the same `HEAD`, index, tracked files and untracked files as before, plus only the new results file, and the copy SHALL be removed.
- **AC-3:** WHEN the tests part runs, THE SYSTEM SHALL run `planted.prepare`, then `commands.lint`, the verify of each base and `commands.test` on the clean copy at `HEAD`; then for each defect alone it SHALL plant it, run `commands.lint`, the verify of its base and `commands.test` in this order, stop at the first red check, record `lint`, `verify`, `test` or `timeout`, and restore the copy to `HEAD` before the next defect.
- **AC-4:** WHEN a defect survives the three checks of AC-3, THE SYSTEM SHALL run `commands.related` with the direct importers of its file, record `related only` when it is red, `survived` when it is green, and `survived` with the note `related timeout` when it stops at its time limit, and SHALL count none of them as caught by the task; before the first related check of a file, THE SYSTEM SHALL run the same command on the clean copy at `HEAD`, keep its result for that file, and IF that clean run is red, record `survived` with the note `baseline red: related` and never `related only`.
- **AC-5:** WHEN the reviewer part runs, THE SYSTEM SHALL check out the base commit in the copy, apply the defect, and make one reviewer call with the report of the base and one with an empty report, on the diff of the base commit against its parent, with the role and model of `roles.json` and the prompt of `readerPrompt`; the two calls of one defect SHALL alternate, starting with the report on odd defect numbers.
- **AC-6:** WHEN a reviewer call answers, THE SYSTEM SHALL record `caught` IF a critical finding names the file of the defect and a line within `planted.lineSlack` lines of the planted lines of the new file, ELSE `named` IF a warning does, ELSE `missed`; it SHALL count each other critical finding as `other critical`.
- **AC-7:** WHEN the measure ends with both parts done, THE SYSTEM SHALL print the table of the Contract (rows by type and a total, shares with the 95 % Wilson interval, the counts by check, the paired counts and the exact McNemar p, the other critical findings, the stale entries, the dollars, the time, the commit and the version), write the results file without overwriting one, and exit 0.
- **AC-8:** WHEN THE SYSTEM reads `evals/planted/defects.json` of this repository, it SHALL find 30 entries with 30 different ids, 5 for each of the 6 types, over 10 bases, and its list checks of AC-9 that need no base file (type, id, fields) SHALL find no problem.

### Unhappy path

- **AC-9:** IF the planted list or a base has a problem (unknown type, an id twice, a missing base file, a base commit that no local branch and no tag of the real repository reaches, a `find` that is not exactly once at its base commit or not in lines that the base commit added, a `planted.bases` folder that git does not ignore), there is no terminal and no `--yes`, the answer is not yes, or the estimate is above `planted.maxUsd`, THEN THE SYSTEM SHALL print one line for each problem, make no copy and no call, and exit 1 (partner of AC-1 and AC-8).
- **AC-10:** IF `planted.prepare`, `commands.lint` or `commands.test` fails on the clean copy, THEN THE SYSTEM SHALL plant no defect in the tests part and record `baseline red: <check>` with its exit code; IF the verify of a base fails on the clean copy, THEN THE SYSTEM SHALL plant no defect of that base in the tests part and record `baseline red: verify <base id>`; IF a defect is a stale entry, THEN THE SYSTEM SHALL leave it out of the tests share and name it in the table; in each case the reviewer part SHALL go on (partner of AC-3).
- **AC-11:** IF the dollars spent plus the estimate of the next reviewer call would pass `planted.maxUsd`, or the measure has run `planted.maxMin` minutes, THEN THE SYSTEM SHALL start no next check or call, write the results file with `complete: false` and the reason `limit: <which>`, print the table of what was done, and exit 2 (partner of AC-1 and AC-7).
- **AC-12:** IF the measure gets SIGINT or SIGTERM, or a step throws, THEN THE SYSTEM SHALL stop its child processes and wait for them, write the results file with `complete: false` and the reason, remove the copy, leave the real tree as AC-2 says, and exit 2 (partner of AC-2).
- **AC-13:** IF a reviewer call gives no valid answer, or ends at its time limit or at the cost limit of Claude Code, THEN THE SYSTEM SHALL record `no answer` with the reason, count it in the column `no ans.`, and leave it out of the share of that condition (partner of AC-5 and AC-6).
- **AC-14:** IF a text of a base file (its task, verify or report) or an absolute path that starts with the copy, `os.tmpdir()` or the home folder would reach the results file or the printed output, THEN THE SYSTEM SHALL leave that text out of the results file and out of the printed output: a path inside the copy SHALL be relative to the copy, and a reason with such a path SHALL show `<copy>` or `~` in its place (partner of AC-7, AC-11 and AC-12).

### Edge cases

- **AC-15:** WHEN THE SYSTEM compares the file of a finding, it SHALL accept the forms `path`, `./path`, `a/path`, `b/path` and the absolute path inside the copy before and after `realpath`; a finding with no file or no line SHALL never count as `caught` or `named`; a finding with the right file only SHALL count as `missed` with the note `file only`; several findings at the place SHALL count once; WHEN the file of a defect has no direct importer, AC-4 SHALL record `survived` with the note `no related test`.

## Non-functional requirements

- The work of the program alone (plant, restore, match, the table) takes at most 1 s for each defect, on this machine.
- One check is bounded by `run.checkTimeoutMin` (15), one reviewer call by `run.stepTimeoutMin` (30), one measure by
  `planted.maxMin` (240) and `planted.maxUsd` (40).
- Guess, not measured: the tests part costs $0 and takes about 1–3 min for each defect (lint, verify, the narrow test
  set); a reviewer call costs $0.25–0.50 (the review step of `r-20261222-232203` cost $0.24). 30 defects with one try
  make 60 reviewer calls, about $15–30 and 1.5–3 h in all.

## Out of scope

Cut to keep the work to at most 6 tasks:

- The flags `--part`, `--keep` and `--list`, and the old flag `--with-test` (AC-3 runs `commands.test` on every defect).
- More than one try for each condition, and the setting `planted.tries`.
- Clean diffs: reviewer calls on a base with no defect. So the measure gives no count of false findings on clean code;
  "other critical" counts only the critical findings away from the defect on a planted diff.
- A program that makes the base files from `state.json`. The operator makes them by hand.
- A check of the real bases in CI. The bases are outside git; the first start by the operator checks them (AC-9).

Not in this stage for other reasons:

- Stryker or another mutation tool: it measures another thing than the line (its tests come from the module graph,
  #133), and it needs a new dependency.
- Reverting real fix commits of `docs/defects.md` by the program. Real defects enter only as entries of the list.
- A human mark "the reviewer is wrong" on a critical finding.
- A table `planted.csv` in `agent-stack metrics`. The results file is the record.
- The review at the end of a story, the plan reviewer and the spec reviewer.
- A mutation check inside a run of the line (backlog 2.KP1).
- Reviewer calls in parallel, and the container mode (gate G5).
- Other languages: the list holds JS and TS files only.

## Open questions

None.

## Documents

- `docs/GLOSSARY.md`: new entries **Planted defect**, **Planted list** and **Base** (of the planted list); at "The
  reviewer is measured", that `agent-stack planted` measures (1) catch rate from version 0.7.6, and that (2) false
  findings is still not built.
- `README.md`: the command `agent-stack planted`, its flag `--yes`, the five `planted.*` settings with their defaults,
  that it works in a temp copy, that the bases lie outside git and the operator makes them by hand from `state.json`,
  and what it costs (the estimate line, the money limit).
- `docs/metrics/README.md`: the results files under `evals/planted/results/`, that they hold no text of a writer and no
  absolute path, and that no table of `agent-stack metrics` reads them yet.
- `CHANGELOG.md`, the entry of version 0.7.6: the command, the planted list of 30 defects, and that the bases stay
  outside git.

## How to verify

```bash
pnpm vitest run -t "planted1 AC-"
.claude/bin/trace planted1
```

Each test is named `planted1 AC-<n>: <behaviour>`. Tests use a fake `claude` and small fixture repositories made with
`fs.mkdtemp` under `os.tmpdir()`; the checks of a fixture are small scripts, never a real tool. The AC-14 test puts one
unique marker into the task, the verify and the report of a fixture base, and finds it neither in the results file nor
in the output. The AC-8 test reads the real `evals/planted/defects.json`. The operator or the Owner starts the first real measure;
its first start also checks the real bases (AC-9). Its table goes into `docs/roadmap.md` (G9) and
`docs/factory-contract.md` (row 14).

## Changes

- 2026-12-28 — The checks of the tests part follow the workflow `task` of 25/12: `lint`, the verify of the base, `test`;
  `related` only for survivors, recorded apart; `--with-test` removed. The bases move outside git
  (`.claude/tmp/planted/bases`). The results file holds no text of a writer and no absolute path (new AC-14). The open
  questions of the first version take the recommended answers: fixed list, 30 defects (5 per type), 10 bases, 1 try,
  $40 and 240 min, a critical finding within 3 lines. Cut for size: `--part`, `--keep`, `--list`, `planted.tries`, clean
  diffs. New AC-8: the list of 30 defects is part of the work. References checked against the code of 28/12.
- 2026-12-28 — Review repairs. The copy takes all of `.claude/` without `.claude/tmp/` and `settings.local.json`,
  because `commands.lint` runs `node .claude/bin/import-cycles.mjs`. AC-4: a clean run of `related` for each file
  first (red there: `survived`, note `baseline red: related`), and a time limit gives `survived`, note
  `related timeout`. AC-9: a base commit must be reachable from a local branch or a tag. AC-14 says plainly that the
  text stays out of the results file and the output. Q1 answered: the rule covers only the files of
  `.agents/switchboard/`; the `planted.*` keys are read in `src/switchboard/run-config.ts`. The operator or the Owner
  starts the first real measure.
