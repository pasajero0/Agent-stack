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
gets the report of the last writer in the tag `writer_report`, or `(no report)` when it is empty
(`src/roles/prompt.ts:153-154`). The eval runner (`scripts/eval.mjs`) runs tasks in temp copies, asks before it spends
money, and writes a results file that it never overwrites (`scripts/eval/report.mjs:76-93`). It measures whole runs,
not single checks.

**After.** `agent-stack planted` reads a fixed list of planted defects from the repository. In a temp copy it plants
each defect alone and runs the checks that a task of the line runs. It then gives the reviewer of the line each diff
with a planted defect twice: once with the report of the writer, once without it. It also gives clean diffs. It prints
one table, by type of defect, with tries, shares, intervals, price and time, and writes a results file. The real tree
does not change.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | The measure takes the reviewer role and its model from `roles.json`, and the checks from `gates.json`; it adds no workflow |

No new ADR. Decided here, each with its reason:

- **A command of the CLI, not a script.** The measure must run the same code as the line. The related tests come from
  `directImporters` and `relatedCommand` (`src/checks/related-files.ts:122`, `:168`). The reviewer prompt comes from
  `readerPrompt` (`src/roles/prompt.ts:134`) and the call from the same role call as a run (`src/roles/call-role.ts:154`).
  A script in `scripts/` can reach this code only through `dist/` internals.
- **Reused behaviour of the eval runner and the release check.** The estimate line and the question `[y/N]`, `--yes`,
  and the refusal with no terminal (`scripts/eval.mjs:28-53`). The results file with `wx` and the names `-2`, `-3`
  (`scripts/eval/report.mjs:76-93`). The stop at a money limit (`scripts/release-check/paid.mjs:73-112`). The fields
  `commit`, `dirty` and `agentStack` of a results file (`scripts/eval/report.mjs:99-112`). The plan decides whether shared
  helpers move.
- **The tests part runs what a task of a story runs.** That is `commands.lint`, then `commands.related` with the direct
  importers, and it stops at the first red check. `commands.test` (the fast group, 386 s on 23/12) runs only with
  `--with-test`, and only on the defects that survived.
- **The program decides "caught".** A finding counts only by its file and line, never by its words. No model judges
  another model (the idea "The program decides done", `docs/GLOSSARY.md`).
- **A share has an interval.** Each share has its 95 % Wilson interval. The difference "with the report" against "without
  it" uses the paired counts of the same defects and the exact McNemar test. With 30 defects and one try, a share near
  0.8 has an interval of about ±0.15, so a smaller difference is shown as `no difference shown`.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, role, workflow, story (runner), eval runner, try,
Owner, run mark.

- **Planted defect** (local): one change of the code made on purpose: a file, an exact text to find, its replacement,
  a type, and where it comes from.
- **Planted list** (local): `evals/planted/defects.json` and the bases in `evals/planted/bases/`. It is fixed and in git.
- **Base** (local): one real commit of this repository made by the runner, with the task text, the verify and the report
  of its writer as they were. Its diff is the diff that the reviewer gets.
- **Clean diff** (local): the diff of a base with no planted defect.
- **Measure** (local): one start of `agent-stack planted`, from the copy to the results file.
- **Reviewer call** (local): one call of the reviewer role on one diff, with the report or without it.
- **Caught** (local): for the tests part, a check that was green on the clean copy is red, or stopped at its time limit.
  For the reviewer, a critical finding at the place of the defect.
- **Named** (local): a finding of severity warning at the place of the defect. The line does not stop on it.
- **Stale entry** (local): a planted defect whose text to find is not exactly once in its file at `HEAD`.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| start | the list has a problem, or no yes | refused, exit 1, no copy | AC-8 |
| start | the list is valid and the Owner says yes | copy made | AC-1, AC-2 |
| copy made | a check is red on the clean copy | tests part refused, reviewer part goes on | AC-9 |
| tests part | a defect is planted | caught by lint, related, timeout, or survived | AC-3, AC-13 |
| reviewer part | a reviewer call ends | caught, named, missed or no answer | AC-4, AC-5, AC-12 |
| any | the money or the time limit is reached | incomplete, exit 2 | AC-10 |
| any | a signal or an error | incomplete, exit 2, copy removed | AC-11 |
| all done | — | table printed, results file, exit 0 | AC-7 |

## Contract

- **Command.** `agent-stack planted [--part tests|review] [--with-test] [--yes] [--keep] [--list <dir>]`. With no
  `--part`, both parts run: first tests, then the reviewer. `--list` defaults to `evals/planted`. `--keep` leaves the
  copy and prints its path. Exit 0: complete; 1: refused before the copy; 2: incomplete.
- **`evals/planted/defects.json`.** A list of
  `{ "id", "type", "from", "base", "file", "find", "replace" }`. `type` is one of `condition`, `boundary`,
  `missing-check`, `wrong-value`, `error-path`, `removed-call`. `from` is `defects.md #<n>` or `hand`. `base` is the id of
  a base. `find` must be exactly once in `file` at the base commit, inside the lines that the base commit added.
- **`evals/planted/bases/<id>.json`.** `{ "id", "commit", "run", "task", "verify", "report" }`: the commit, the run id,
  and the task text, verify and `lastReport` from `state.json` of that run (`src/runner/state.ts:47`).
- **Settings** (`DEFAULTS`, `src/switchboard/run-config.ts:7`; each described in `templates/claude/gates.schema.json`):
  `planted.tries` 1 (1 to 5), `planted.maxUsd` 40, `planted.maxMin` 240, `planted.lineSlack` 3, and
  `planted.prepare`, a command run once in the copy (for this repository `pnpm install --offline --frozen-lockfile`).
  Each check keeps `run.checkTimeoutMin`, each reviewer call `run.stepTimeoutMin`.
- **The copy.** A `git clone` of `HEAD` into a folder from `fs.mkdtemp` under `os.tmpdir()`. Then the measure copies
  `.claude/gates.json`, `.claude/agents/` and `.agents/switchboard/` of the real tree into it, because `.claude/` is not
  in git. It never uses `git worktree`, which writes into `.git/worktrees` of the real repository.
- **Results file.** `evals/planted/results/<YYYY-MM-DD-HHMMSS>.json`: `version` 1, `startedAt`, `finishedAt`,
  `agentStack`, `commit`, `dirty`, `complete`, `reason`, `k`, the limits, `costUsd`, `durationSec`, one record for each
  defect (tests outcome and check, each reviewer call with its findings, cost and seconds), one record for each clean
  diff, and the rows of the table.
- **Table** (printed, and the same rows in the file):

  ```text
  type           tests    reviewer, report        reviewer, no report
                 caught   blocks  named  no ans.  blocks  named  no ans.
  condition      5/6      3/6     4/6    0        4/6     5/6    0
  total          23/29 0.79 [0.62–0.90] · 18/30 0.60 [0.42–0.75] · 21/30 0.70 [0.52–0.83]
  paired: caught only with the report 2, only without 5, McNemar p 0.45: no difference shown
  clean diffs: 10 × 2 calls · critical findings: 3 with the report, 4 without
  stale: 1 (wrong-value-3) · $27.40 · 1:52:10 · k 1 · commit abc1234 · agent-stack 0.7.5
  ```

## Constraints

- **Must not:** add a dependency for the recommended source (Q1). Check: `package.json` diff, review.
- **Must not:** change the real tree, except the new results file. Check: AC-2 and AC-11 tests compare it before and
  after.
- **Must not:** change `readerPrompt`, the agent file of the reviewer or `roles.json` for the measure. The measure
  measures the reviewer as it is. Check: the old tests of `tests/roles/` stay unchanged and green.
- **Must not:** call a model in the tests part. Check: AC-3 test with a fake `claude` that counts its starts.
- **Must keep:** processes are started with an executable and an argument array; paths are compared after `realpath`
  (macOS gives `/var` as `/private/var`); each child gets the run mark. Check: the portability skill in review.
- **When goals conflict:** the real tree unchanged > a correct count > the money limit > the whole measure > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack planted` starts with a valid planted list, THE SYSTEM SHALL print one estimate line with the number of defects, bases, reviewer calls, dollars and minutes, and SHALL start only after `y` or `yes` in a terminal, or at once with `--yes`.
- **AC-2:** WHEN a measure runs, THE SYSTEM SHALL do every write, check and reviewer call inside the copy, and after the measure the real repository SHALL have the same `HEAD`, index, tracked files and untracked files as before, plus only the new results file; the copy SHALL be removed unless `--keep` is given.
- **AC-3:** WHEN the tests part runs, THE SYSTEM SHALL run `planted.prepare`, `commands.lint` and the related check on the clean copy at `HEAD`, then for each defect alone: plant it, run `commands.lint`, then `commands.related` with the direct importers of its file, stop at the first red check, record `lint`, `related`, `timeout` or `survived`, and restore the copy to `HEAD` before the next defect.
- **AC-4:** WHEN the reviewer part runs, THE SYSTEM SHALL check out the base commit in the copy, apply the defect, copy in the reviewer files of the real tree, and make `planted.tries` reviewer calls with the report of the base and `planted.tries` without it, with the role and model of `roles.json` and the prompt of `readerPrompt`; the calls of one defect SHALL alternate, starting with the report on odd defect numbers.
- **AC-5:** WHEN a reviewer call answers, THE SYSTEM SHALL record `caught` IF a critical finding names the file of the defect and a line within `planted.lineSlack` lines of the planted lines of the new file, ELSE `named` IF a warning does, ELSE `missed`; other critical findings SHALL be counted as `other critical`.
- **AC-6:** WHEN the reviewer part runs, THE SYSTEM SHALL also make `planted.tries` calls with the report and `planted.tries` without it on the clean diff of each base, and record the number of critical findings of each call.
- **AC-7:** WHEN the measure ends with all parts done, THE SYSTEM SHALL print the table of the Contract (rows by type and a total, shares with the 95 % Wilson interval, the paired counts and the exact McNemar p, the clean-diff counts, the stale entries, the dollars, the time, `k`, the commit and the version), write the results file without overwriting one, and exit 0.

### Unhappy path

- **AC-8:** IF the planted list has a problem (unknown type, an id twice, a missing base, a `find` that is not exactly once at its base commit or not in lines that the base commit added), there is no terminal and no `--yes`, the answer is not yes, or the estimate is above `planted.maxUsd`, THEN THE SYSTEM SHALL print one line for each problem, make no copy and no call, and exit 1 (partner of AC-1).
- **AC-9:** IF `planted.prepare` fails or a check is red on the clean copy, THEN THE SYSTEM SHALL plant no defect in the tests part, record `baseline red: <check>` with its exit code, and go on with the reviewer part; IF a defect is a stale entry, THEN THE SYSTEM SHALL leave it out of the tests share and name it in the table (partner of AC-3).
- **AC-10:** IF the dollars spent plus the estimate of the next reviewer call would pass `planted.maxUsd`, or the measure has run `planted.maxMin` minutes, THEN THE SYSTEM SHALL start no next check or call, write the results file with `complete: false` and the reason `limit: <which>`, print the table of what was done, and exit 2 (partner of AC-1 and AC-7).
- **AC-11:** IF the measure gets SIGINT or SIGTERM, or a step throws, THEN THE SYSTEM SHALL stop its child processes and wait for them, write the results file with `complete: false` and the reason, remove the copy unless `--keep`, leave the real tree as AC-2 says, and exit 2 (partner of AC-2).
- **AC-12:** IF a reviewer call gives no valid answer, ends at its time limit or at the cost limit of Claude Code, THEN THE SYSTEM SHALL record `no answer` with the reason, count it in the column `no ans.`, and leave it out of the share of that condition (partner of AC-4, AC-5 and AC-6).

### Edge cases

- **AC-13:** WHEN the file of a defect has no direct importer, THE SYSTEM SHALL record `survived` with the note `no related test`; WHEN `--with-test` is given, THE SYSTEM SHALL run `commands.test` on each defect that survived and record `test` when it is red.
- **AC-14:** WHEN THE SYSTEM compares the file of a finding, it SHALL accept the forms `path`, `./path`, `a/path`, `b/path` and the absolute path inside the copy before and after `realpath`; a finding with no file or no line SHALL never count as `caught` or `named`, a finding with the right file only SHALL count as `missed` with the note `file only`, and several findings at the place SHALL count once.
- **AC-15:** WHEN `planted.tries` is more than 1, THE SYSTEM SHALL count each try as one sample in the shares and the intervals, and SHALL print `no difference shown` when the McNemar p is 0.05 or more, or when no defect has a different outcome in the two conditions.

## Non-functional requirements

- The work of the program alone (plant, restore, match, the table) takes at most 1 s for each defect, on this machine.
- One check is bounded by `run.checkTimeoutMin` (15), one reviewer call by `run.stepTimeoutMin` (30), one measure by
  `planted.maxMin` (240) and `planted.maxUsd` (40).
- Guess, not measured: the tests part costs $0 and takes about 1–2 min for each defect (lint and related); a reviewer
  call costs $0.25–0.50 (the review step of `r-20261222-232203` cost $0.24). 30 defects and 10 bases with one try make
  80 reviewer calls, about $20–40 and 1.5–3 h.

## Out of scope

- Stryker or another mutation tool (Q1 may bring it in later).
- Reverting real fix commits of `docs/defects.md` by the program. Real defects enter only as entries of the list.
- A human mark "the reviewer is wrong" on a critical finding. The measure counts critical findings on clean diffs; it
  does not judge them, so that count is an upper bound of the false findings.
- A table `planted.csv` in `agent-stack metrics`. The results file is the record.
- The review at the end of a story, the plan reviewer and the spec reviewer.
- A mutation check inside a run of the line (backlog 2.KP1).
- Reviewer calls in parallel, and the container mode (gate G5).
- Other languages: the list holds JS and TS files only.

## Open questions

Each has a recommendation. The spec is written with the recommendation; an answer of "no" changes the named criteria.

- **Q1. Where the defects come from.** Recommended: a fixed list in the repository, its first entries taken from real
  code defects of `docs/defects.md`, the rest written by hand for the six types. Changes AC-3, AC-8, AC-9 if not.

  | Source | Good | Bad |
  | --- | --- | --- |
  | Fixed list (recommended) | no dependency; the same defect for both parts, so the parts compare; types by meaning; pinned to a base, so the reviewer side never goes stale | own code (about the size of the eval runner); we choose the defects, so a bias is possible; tests-side entries go stale when the code changes |
  | Stryker (StrykerJS, vitest runner) | the standard tool; mutation score is common practice; fresh mutants at each `HEAD` | a new devDependency (needs the Owner's yes); it picks tests by the module graph, which is wider than the line's direct importers (#133), so its score is not the score of the line; its mutants are one-token changes and are no diffs for the reviewer, so the reviewer part still needs the list; support of vitest 5 and of the two projects `fast` and `slow` not checked |
  | Real defects only | the most real; each one is a known miss | 248 rows, but how many are code defects with a fix commit that still reverts on `HEAD` is not counted; a row with "Test: yes" has a test by construction, so the tests share is biased up |

  The project prefers a standard tool, but here the standard tool measures another thing than the line. Other way:
  Stryker for the tests part (with the Owner's yes) and the list for the reviewer part, in two tables.
- **Q2. How many defects and tries.** Recommended: 30 defects (5 for each type), 10 bases, `planted.tries` 1: 80
  reviewer calls, an interval of about ±0.15. Raise to 2 tries only if the first table says `no difference shown`.
  Other way: 60 defects or 2 tries from the start, about twice the price. Changes the Non-functional numbers.
- **Q3. The limits of one measure.** Recommended: `planted.maxUsd` 40 and `planted.maxMin` 240. Other way: other
  numbers. Changes the Contract defaults only.
- **Q4. What counts as caught by the reviewer.** Recommended: a critical finding at the file and ±3 lines; a warning
  there is shown as `named`, apart. Other way: a warning also counts, or a model judges the words (against "the program
  decides"). Changes AC-5, AC-14.
- **Q5. Which checks count in the tests part.** Recommended: `lint` and `related`, as a task of a story; `commands.test`
  with `--with-test`. Other way: `commands.test` on every defect, about 386 s more each (about 3 h for 30). Changes AC-3,
  AC-13.
- **Q6. Writer reports in a public repository.** A base keeps the real report of a writer in git. Recommended: a human
  copies each report from `state.json` once and removes home paths and names before the commit. Other way: keep the
  bases outside git, so the measure cannot be repeated on another machine. Changes AC-4, AC-8. Not counted: how many of
  the 23 `state.json` files on this machine (23/12) belong to code tasks with a commit; if fewer than 10, Q2 changes.

## Documents

- `docs/GLOSSARY.md`: new entries **Planted defect**, **Planted list**, **Base** (of the planted list) and **Clean diff**;
  at "The reviewer is measured", that `agent-stack planted` measures (1), and that (2) counts critical findings on clean
  diffs with no human mark.
- `README.md`: the command `agent-stack planted`, its flags, the five `planted.*` settings with their defaults, that it
  works in a temp copy, and what it costs (the estimate line, the money limit).
- `docs/metrics/README.md`: the results files under `evals/planted/results/`, and that no table of `agent-stack metrics`
  reads them yet.
- `CHANGELOG.md`, the entry of the version in work: the command and the planted list.

## How to verify

```bash
pnpm vitest run -t "planted1 AC-"
.claude/bin/trace planted1
```

Each test is named `planted1 AC-<n>: <behaviour>`. Tests use a fake `claude` and small fixture repositories made with
`fs.mkdtemp` under `os.tmpdir()`; the checks of a fixture are small scripts, never a real tool. The first real measure
is a run by the Owner; its table goes into `docs/roadmap.md` (G9) and `docs/factory-contract.md` (row 14).

## Changes

None yet.
