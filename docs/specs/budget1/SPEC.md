---
stage: budget1
---

# The program counts its own speed and its own errors

## Purpose

Goal, in the words of the Owner: "The program counts its own speed and its own errors, so that the operator chat no
longer counts them by hand from the journals."

- **Now:** `agent-stack stats` prints work seconds and stops by name, with no split into errors and rule questions. The
  operator chat counts the error budget by hand from the journals (`docs/roadmap.md`, state of 24/12). The story report
  lists review notes and questions in "Questions and review notes", but has no list of known limits.
- **After:** `agent-stack stats` prints the minutes and the code passes of a task run and the stops by kind. It also
  prints the errors of the last 20 task runs next to the target `run.errorBudget`. Each stop line of the journal says
  its kind. The story report ends with a section "Known limits".

## Decisions

No ADR. The rule of the error budget is the glossary entry **Error budget** (Owner, 24/12/2026). This stage counts one
of its three events, the stops of task runs by an error. It does not change the rule.

## Terms

- **`agent-stack stats`**, **Error budget**, **Known limit**, **Story report**, **Workflow**, **Step** — as in the glossary.
- **Task run** (local): a run of the runner whose workflow is `task`.
- **Code pass** (local): one step line of the step `code` in the journal of a run.
- **Work minutes** (local): the sum of `seconds` of the step lines of one run, divided by 60.
- **Error stop** (local): a stop with the name `attempts-used`, `blocked` or `cost-limit`.
- **Rule question** (local): a stop with the name `old-test` or `norms`.
- **Killed run** (local): a run whose last answer line has `kind` `aborted`, or a run with no answer line that is not
  the run of a live lock (`.claude/tmp/runs/lock` with a live `pid`).
- **Error run** (local): a task run with at least one error stop, or a killed task run. It counts once, however many
  error stops it has.
- **Window** (local): the 20 newest task runs among the runs that `agent-stack stats` counts (after `--since`).

## Model and state transitions

Not used: the kind of a stop follows from its name, and no new state exists.

## Contract

- **Journal, answer line of a stop:** a new field `stopKind`, `"error"` or `"question"`. Other answer lines have no
  such field.
- **`agent-stack stats`, new lines.** They come after the line `unknown cost:` (or after the last `cost by model:`
  line) and before the `skipped line:` and `left out:` lines, in this order:
  - `stops by kind:`, then one line for each group, as in "green at first attempt":
    `  <label>: errors <n> (<name> <k> · …) · rule questions <m> (<name> <k> · …)`, and `· other <name> <k>` when a
    stop has an unknown kind. A part with no stop is `—`, for example `errors 0 —`.
    - A killed run has no stop name. It is the entry `killed <k>` in the list of errors, and each killed run adds 1
      to `<n>`.
    - `<n>` counts error stops plus killed runs; `<m>` counts rule questions. Names are sorted A to Z, `killed` among
      them, as in the column `stops`.
    - Example: `  task: errors 3 (attempts-used 1 · blocked 1 · killed 1) · rule questions 1 (old-test 1)`.
  - `task runs: <n>; work per run: mean <a> min, median <b> min; code passes per run: mean <c>`. `a`, `b` and `c` have
    one decimal place. With an even number of task runs, the median is the mean of the two middle values.
  - `error budget: <k> errors in the last <w> task runs, target at most <t>: within` or `…: spent` (spent when
    `k > t`). `<k>` counts error runs, once per run; it is not the `<n>` of `stops by kind:`, which counts stops.
- **`agent-stack stats --csv`:** two new columns at the end of each line, `work_minutes` (one decimal place) and
  `code_passes` (a whole number).
- **gates.json:** the key `run.errorBudget`, a whole number of 0 or more, default 4. Its description goes into
  `templates/claude/gates.schema.json`, its default into `DEFAULTS` of `src/switchboard/run-config.ts`.
  - `agent-stack stats` does not call `loadRunnerConfig`, because that loader stops with exit 1 at a bad value. A new
    lenient reader in `src/switchboard/run-config.ts` reads only `run.errorBudget`, like `watchedFiles` does.
  - `agent-stack stats` reads no other key. A bad other key changes nothing. If gates.json is missing, is not JSON,
    or is not a JSON object, the target is 4 and no warning is printed.
- **Lock:** `src/commands/stats.ts` reads the lock with `readLock` (`src/runner/lock-file.ts`) and checks the `pid`
  with `pidAlive` (`src/utils/pid-alive.ts`: `process.kill(pid, 0)`; EPERM counts as alive). It passes the id of
  the live run, or none, to the code in `src/journal/`, so `src/journal/` does not import `src/runner/`.
- **Story report:** a new last section `## Known limits`, after `## To undo`. One line for each text:
  `- <kind>, <run ids joined by ", ">: <text as a code span>`, where `<kind>` is `review note` or
  `question accepted with the run`. The section leaves out the `Note` kinds `review note of an earlier attempt`,
  `open question` and `answered question` (`src/runner/story-report-types.ts`).

## Constraints

- **Must not:** add a dependency, a stop name, a stop of a run by the budget, or a setting for the window size.
  Check: review, `pnpm check:deps`.
- **Must not:** break the layers of the architecture card; `src/journal/` does not import `src/runner/`.
  Check: `pnpm check:deps`.
- **Must keep:** each existing line and column of `agent-stack stats`, of its CSV, and of the story report keeps its
  place relative to the others and its meaning. Check: AC-15 and the existing tests.
- **Must keep:** a journal from before this stage reads as before; a missing or bad `stopKind` never skips a line.
  Check: AC-6.
- **When goals conflict:** a true count > old output unchanged > shorter code.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack stats` counts task runs, THE SYSTEM SHALL print the line `task runs:` with the mean and the median of their work minutes and the mean of their code passes.
- **AC-2:** WHEN `agent-stack stats --csv` writes the file, THE SYSTEM SHALL end the header with `work_minutes,code_passes` and give each run its work minutes and its number of code passes in those columns.
- **AC-3:** WHEN the runner writes the answer line of a stop, THE SYSTEM SHALL write `stopKind` `error` for `attempts-used`, `blocked` and `cost-limit`, and `question` for `old-test` and `norms`.
- **AC-4:** WHEN `agent-stack stats` counts runs with stops, THE SYSTEM SHALL print under `stops by kind:` for each group the error stops and the killed runs (as `killed <k>`) as errors and the rule questions apart, each by name with its count, as in the example line of the Contract.
- **AC-5:** WHEN `agent-stack stats` counts task runs, THE SYSTEM SHALL print the line `error budget:` with the number of error runs in the window, the window size, the target, and `within` or `spent`.
- **AC-6:** IF an answer line of a stop has no `stopKind`, or a value other than `error` or `question`, THEN THE SYSTEM SHALL take the kind from the stop name and count the line, with no `skipped line:` for it.
- **AC-7:** WHEN `.claude/gates.json` sets `run.errorBudget` to a whole number of 0 or more, THE SYSTEM SHALL print that number as the target; with no gates.json, a gates.json that is not a JSON object, or no key, the target is 4 with no warning.
- **AC-8:** WHEN `agent-stack story` writes the story report, THE SYSTEM SHALL end it with `## Known limits` that lists each review note and each question accepted with the run, and no note of another kind.

### Unhappy path

- **AC-9:** IF the counted runs hold no task run, THEN THE SYSTEM SHALL print `task runs: none` and `error budget: no task run`, and exit 0 (partner of AC-1 and AC-5).
- **AC-10:** IF `run.errorBudget` is not a whole number of 0 or more, THEN THE SYSTEM SHALL print `warning: gates.json run.errorBudget must be a whole number of 0 or more; got <value>; the target is 4`, use 4, and exit 0 (partner of AC-7).
- **AC-11:** IF a stop name is none of the five names of AC-3 and its line has no valid `stopKind`, THEN THE SYSTEM SHALL count it as `other <name> <k>` and not as an error (partner of AC-4).
- **AC-12:** IF the story has no review note and no question accepted with the run, THEN THE SYSTEM SHALL write `- none` under `## Known limits` (partner of AC-8).

### Edge cases

- **AC-13:** WHEN more than 20 task runs are counted, THE SYSTEM SHALL count the errors of the 20 newest only (the 20 greatest run ids `r-YYYYMMDD-hhmmss`); with 1 to 20 task runs the window is all of them, and its size is printed as that number.
- **AC-14:** WHEN a task run has no answer line and the lock names it with a live `pid`, THE SYSTEM SHALL not count it as a killed run; with a dead `pid`, a missing or bad lock, or another run in the lock it is a killed run.
- **AC-15:** WHEN `agent-stack stats` reads journals from before this stage, THE SYSTEM SHALL print each old line with the same text and in the same order relative to the other old lines, and the first 13 CSV columns unchanged.

A text that the story report names in two runs, or twice in one run, is one line with all its run ids (part of AC-8;
its test names AC-8).

## Non-functional requirements

- `agent-stack stats` reads only files (the journals, `.claude/gates.json`, `.claude/tmp/runs/lock`) and starts 0
  child processes for the new lines.
- Each journal is read at most once per call of `agent-stack stats`.

## Out of scope

- A change of the rule of the error budget, a setting for the window size, and any stop of a run by the budget.
- The two other events of the rule: a blocker found after "done" and a red CI after a push. The program sees neither.
- The stops of runs of other workflows in the window: only task runs count toward the budget.
- A change of the section "Questions and review notes" of the story report.

## Also in this stage (no criterion)

- `tests/guards/watch-config-worktree.test.ts`: its test repository sets `commit.gpgsign` to `false`, so the test
  commit does not depend on the git config of the machine. This is a change of an existing test that this story
  orders.

## Documents

- `src/guards/watch.ts`, the doc comment of `hashGitConfig`: it compares the keys and their values as git reads them,
  one entry per key, not the bytes of the file; only a file that git cannot read is one entry of its bytes.
- `docs/GLOSSARY.md`, entry **Error budget**: the program counts the error runs of the window in `agent-stack stats`
  (with the names of AC-3 and killed runs); the target is `run.errorBudget`, default 4; the other two events are still
  counted by the operator chat. The terms Error stop, Rule question and Killed run move from (local) to the glossary.
- `CHANGELOG.md`: the new lines of `agent-stack stats`, the two CSV columns, the field `stopKind`, the key
  `run.errorBudget`, and the section "Known limits" of the story report.

## Open questions

1. `cost-limit` as an error. The glossary entry **Error budget** names only `attempts-used`, `blocked` and a failed
   step; the story names `cost-limit` and a killed run too. This spec counts them, as the story says. Is that right,
   or does `cost-limit` count as a rule question?
2. "An acceptance gate" as a rule question. No stop of the runner has that name (`STOP_NAMES` holds five). This spec
   counts only `old-test` and `norms` as rule questions. Which event is meant?
3. An `aborted` run (a human pressed Ctrl-C, or SIGTERM came) counts here as a killed run, so as an error. Is that
   right?

## How to verify

```bash
pnpm test -- -t "budget1 AC-"
pnpm typecheck && pnpm check:deps
```

## Changes
