---
stage: notes1
---

# Five open notes of the code reviewer from 25/12

## Purpose

Goal, in the words of the Owner: "repair five open notes of the code reviewer from the work of 25/12". Real product
code in `src/`, `scripts/` and tests; the output of the program stays the same byte for byte.

- **Now:**
  1. One call of `agent-stack stats --csv` counts each run three times: `countRuns` (`src/journal/stats-count.ts:162`),
     `tableLines` (`src/journal/stats-table.ts:44`) and `lineOf` (`src/journal/stats-csv.ts:31`) each call `summarize`.
  2. `tableLines` has one parameter `live` that carries both `liveId` and the error budget (`stats-table.ts:29`).
  3. The doc comment of `lenientValue` (`src/switchboard/run-config.ts:158`) does not say why the helper exists.
  4. Two pieces of code group a text with the ids of its runs: `warnedOf` (`src/runner/story-report.ts:137`) for the
     warnings and `limits` (`src/runner/story-report-text.ts:67`) for the known limits.
  5. Two pieces of code drop the `GIT_*` variables: `scripts/arch/dup-lists.mjs:43` and the `git` helper of
     `tests/arch/dup-lists-tracked.test.ts:19`. No test proves that dup-lists throws when git fails.
- **After:** each run is counted once for one call; `tableLines` gets the budget as its own parameter; the comment
  says why `lenientValue` exists; one helper groups texts with run ids; one function in `scripts/arch/core.mjs` drops
  the `GIT_*` variables, and a test proves the throw.

## Decisions

No ADR. These are repairs of the code; no rule of the harness changes.

## Terms

- **`agent-stack stats`**, **Error budget**, **Known limit**, **Story report**, **Ratchet** — as in the glossary.
  No new term. "The run of a live lock" means what it means in `docs/specs/budget1/SPEC.md`.

## Model and state transitions

Not used: no state changes.

## Contract

- `countRuns(runs, liveId)` gives the groups and one summary for each run, in the order of `runs`.
- `tableLines` takes the summaries from `countRuns` and the error budget `{ target, warning? }` as its own parameter.
- `writeCsv` takes the summaries from `countRuns` next to the runs; it reads the token cells from the runs as now.
- The CLI, the lines of `agent-stack stats`, the CSV and the story report do not change.

## Constraints

- **Must not:** add a dependency, a rule file, a check config, a hook, or a file under `.agents/` or `.claude/`.
  Check: review of the diff.
- **Must not:** name a step of a workflow in the code of `src/journal`, `src/runner`, `src/guards`, `src/checks`.
  Check: review.
- **Must keep:** every line of `agent-stack stats`, of the CSV and of the story report, byte for byte. Check: the
  existing tests named in AC-2, AC-3 and AC-4.
- **Must keep:** a test starts a child process only through `tests/child-env.ts`. Check: `tests/child-env.test.ts`.
- **When goals conflict:** the same output > fewer lines of code.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `writeCsv` gets the summary of a run from `countRuns`, THE SYSTEM SHALL write the cells
  `stops`, `work_seconds`, `wait_seconds`, `cost_usd` and `code_passes` of that run from that summary, not from a
  new count of the run. A test gives a summary whose `work` differs from the step lines and finds its value.
- **AC-2:** WHEN `agent-stack stats` prints the table, THE SYSTEM SHALL take the error budget from a parameter
  `budget` of its own, and no parameter of `tableLines` carries both the live run id and the budget. The output is
  proven unchanged by the tests `budget1 AC-5`, `budget1 AC-7`, `budget1 AC-9`, `budget1 AC-14` and `runstats1 AC-1`.
- **AC-3:** WHEN two runs carry the same warning, or the same review note or accepted question, THE SYSTEM SHALL
  print one line with the ids in the order it met them, each id once, and one helper makes both groups. The output
  is proven unchanged by `onloop1 AC-6` (the same warning of two runs is one line) and `budget1 AC-8`.
- **AC-4:** WHEN dup-lists reads a git work tree, THE SYSTEM SHALL start git with the environment that one function
  of `scripts/arch/core.mjs` gives, with no `GIT_*` variable. The output is proven unchanged by "a list in a file that
  git does not track makes no pair" in `tests/arch/dup-lists-tracked.test.ts`.

### Unhappy path

- **AC-5:** IF a run has no answer line and is the run of a live lock, THEN `agent-stack stats --csv` SHALL write
  the same CSV bytes as for the same run with no lock (partner of AC-1: the CSV has no column for a killed run).
- **AC-6:** IF the folder has a `.git` file that points to a folder that does not exist, THEN `scanDupLists` SHALL
  throw an error whose message starts with `dup-lists: git ls-files failed in <folder>` (partner of AC-4).

### Edge cases

- Covered by AC-5 (the run of a live lock) and AC-6 (git fails). A run that holds the same warning twice keeps its
  id once, as now: `runFact` keeps each warning of a run once (`src/runner/story-run-facts.ts:68`).

## Non-functional requirements

Not used: no limit or speed changes. Each run is counted once for one call (AC-1); this is no measured limit.

## Out of scope

- The ban list of `tests/child-env.ts` (`isBanned`, which also drops `GIT_*`) stays as it is: it guards every test,
  not dup-lists.
- No new line, column or section in the stats, the CSV or the story report.
- Other notes of the code reviewer.

## Open questions

- After AC-1, `tableLines` no longer needs the live run id: the summaries already say which run is killed. The
  story names two parameters, `liveId` and `budget`. Recommended: `tableLines` keeps only `budget`, and `liveId`
  goes only to `countRuns`, so no parameter is left unused. Do you accept this instead of an unused `liveId`?

## Documents

- `src/switchboard/run-config.ts`, the doc comment of `lenientValue` (a code comment, no behaviour): the helper
  exists because the test of the gates schema (`tests/claude/q1-gates-schema.test.ts`, Q1 AC-4) finds a read of a
  key by the call form `(run, "key")`; a read as `run["errorBudget"]` would not be found.

## How to verify

```bash
pnpm test -- -t "notes1 AC-"
pnpm test -- tests/journal tests/runner tests/arch/dup-lists-tracked.test.ts
pnpm typecheck
```

Tests named `notes1 AC-1`, `notes1 AC-5` and `notes1 AC-6` are new. AC-2, AC-3 and AC-4 are refactors; the existing
tests named in them prove them.

## Changes
