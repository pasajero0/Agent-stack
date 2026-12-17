---
stage: runstats1
---

# Run stats of the runner: `agent-stack stats [--since <date>] [--csv <file>]`

## Purpose

Goal (the human's words): "the command `agent-stack stats` shows how the runner worked, from its journals."

**Now.** Each run of the runner writes `.claude/tmp/workflow-runs/<run-id>/journal.jsonl`: one JSON line per step
(`stepLine`, `src/journal/journal.ts`), one `answer` line each time the run ends or stops (`answerLine`), and a
`start` line when the guard of the switchboard is off (`src/runner/cycle.ts`). Nothing reads these journals
together. `agent-stack run --stats` and `agent-stack metrics` read only the runs of the old driver
(`.claude/tmp/runs/`). The 0.7.0 entry of CHANGELOG.md says so under "Known limits".

**After.** `agent-stack stats` reads every journal of the runner and prints one short table. For each workflow
and for all runs together it shows:
1. the number of runs, and the share that ended `done`;
2. the share of runs with no stop, and the stops counted by name;
3. for each step, the share that was green at the first attempt;
4. the seconds of work, and apart from them the seconds a run waited for a human;
5. the cost of a run and of a commit, also by role and by model.

`--since <date>` takes only the runs from that day on. `--csv <file>` also writes one line per run. The command
changes no journal; it only reads them. With `--csv` it writes that one file, and nothing else.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | unknown | The runner alone writes the journal; `stats` only reads it |

Decided in the task text:
- New code goes to `src/journal/` and `src/commands/stats.ts`. It imports nothing from `src/run/reports/`.
- An unknown cost stays unknown and is said in words. It is never counted as 0.
- A broken journal line is named and left out. It never stops the command.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, workflow, runner, step, role, attempt, resume, green at first attempt.

- **Journal** (local): `.claude/tmp/workflow-runs/<run-id>/journal.jsonl`, as the runner writes it today.
- **Run folder** (local): a folder `.claude/tmp/workflow-runs/<run-id>/` whose name has the form `r-YYYYMMDD-hhmmss`.
  The date in the name is the local day the run started (`newRunId`).
- **Counted run** (local): a run folder with a journal that has at least one valid line. Only counted runs give
  numbers. A journal with only a `start` line is a counted run whose end is `open`.
- **Workflow of a run** (local): the `workflow` of its first line that has one; `unknown workflow` when no line has one.
- **Valid line** (local): a journal line that is JSON and has the fields of its type in the Contract.
- **Broken line** (local): any other line, also a half-written last line. AC-11.
- **Stop** (local): an `answer` line with `kind: "stop"`. Its name is the field `name`
  (`attempts-used`, `old-test`, `blocked`, `norms` today).
- **End of a run** (local): the `kind` of the last `answer` line: `done`, `stop` or `aborted`; `open` when the
  journal has no `answer` line.
- **Work seconds** (local): the sum of `seconds` of the step lines.
- **Wait seconds** (local): for each stop that has a later valid line, the start of that next line minus the
  `time` of the stop. The start of a step line is its `time` minus its `seconds`, because the runner writes a step
  line when the step ends. The start of any other line is its `time`.
- **Attempt field** (local): the field `attempt` of a step line is the number of the round of the whole run (`run.attempt` in `src/runner/cycle.ts`), not of the step. A step that first runs in round 2 has `attempt` 2 and may still be green at its first run.
- **Unknown cost step** (local): a step line with a role (`role` not null) whose `cost` or `calls` is null. A step
  line with no role has no call and costs $0.00. This is the rule of `totalText` today.

## Model and state transitions

`stats` has no state. It maps the last `answer` line of a journal to the end of a run:

| Last `answer` line | End of a run | Criterion |
| --- | --- | --- |
| `kind: "done"` | done | AC-1 |
| `kind: "stop"` | stop | AC-2 |
| `kind: "aborted"` | aborted | AC-1 |
| none | open | AC-1 |

## Contract

**CLI** (`src/cli.ts` gets the entry; the code is in `src/commands/stats.ts` and `src/journal/`):

```text
agent-stack stats [--since <YYYY-MM-DD>] [--csv <file>]    exit 0; exit 1 on a bad option or a CSV that cannot be written
```

**Fields read.** A valid `step` line has: `type`, `time` (ISO date), `workflow`, `step` (strings), `attempt`
(integer ≥ 1), `seconds` (number ≥ 0), `outcome` (string), `role`, `model`, `commit` (string or null), `cost`,
`calls` (number or null). A valid `answer` line has `type`, `time`, `workflow`, and `kind` (`done`, `stop` or
`aborted`); a stop also has `name` (string). A valid `start` line has `type` and `time`, and may have `workflow` (a string; another kind makes the line broken). Other fields are not read.

**Text output.** Column widths are free; the fields, their order and the words are fixed:

```text
runs of the runner: 7 since 2026-12-01
workflow  runs  done        no stop     stops                        work   wait   cost/run         cost/commit
docs      2     2/2 (100%)  2/2 (100%)  —                            410s   0s     $0.40            $0.40
task      5     3/5 (60%)   3/5 (60%)   attempts-used 1 · blocked 1  2310s  5400s  at least $1.10   at least $1.38
all       7     5/7 (71%)   5/7 (71%)   attempts-used 1 · blocked 1  2720s  5400s  at least $0.90   at least $1.05
green at first attempt:
  docs: write 2/2 (100%) · review 2/2 (100%) · commit 2/2 (100%)
  task: implement 3/5 (60%) · task-verify 4/5 (80%) · review 4/4 (100%) · commit 4/4 (100%)
  all: commit 6/6 (100%) · implement 3/5 (60%) · review 6/6 (100%) · task-verify 4/5 (80%) · write 2/2 (100%)
cost by role:
  task: implementer at least $0.62/run · at least $0.78/commit · reviewer $0.21/run · $0.26/commit
  ...
cost by model:
  ...
unknown cost: 1 step (r-20261203-101500 implement)
skipped line: r-20261205-090000/journal.jsonl:14: not JSON
left out: r-20261206-120000 — no journal.jsonl
```

- Rows: one per workflow, A to Z, then `all`. `—` when a column has nothing to count. A workflow that is itself named `all` is printed as `all (workflow)`, so it is never taken for the row of all runs; the CSV keeps its real name.
- A share is `<k>/<n> (<p>%)`, the percent rounded to a whole number.
- A cost is `$` with 2 decimals. Cost per run is the cost of the group divided by its runs. Cost per commit is the
  cost of the group divided by its commits: the distinct non-null `commit` values of its step lines.
- A step list follows the order of the first counted run of the workflow; the `all` list is A to Z.

**CSV** (`--csv <file>`): a header and one line per counted run, oldest first, comma-separated, LF line ends:

```text
run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits
r-20261203-101500,task,done,0,512,0,unknown,1,1
```

`stops` is the number of stops. `cost_usd` has 2 decimals, or the word `unknown` when the run has an unknown cost
step. A field with a comma, a quote or a line end is in double quotes, and each quote in it is doubled (RFC 4180).

## Constraints

- **Must not:** import from `src/run/reports/`; add a dependency; write any file under
  `.claude/tmp/workflow-runs/`. Check: review, and `grep -rn "run/reports" src/journal src/commands/stats.ts` finds
  nothing; AC-14.
- **Must keep:** the output of `agent-stack run --stats` and of `agent-stack metrics`; the journal format
  (`stepLine`, `answerLine`). Check: their existing tests pass unchanged.
- **When goals conflict:** correct counts > a short table > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack stats` runs and counted runs exist, THE SYSTEM SHALL print the table of the Contract: per workflow and `all`, the number of runs and the share whose end of a run is `done`; and exit 0.
- **AC-2:** WHEN a journal has stops, THE SYSTEM SHALL count each stop once under its name, and count the run in `no stop` only when its end is `done` and its journal has no stop (k = such runs, n = all runs); a run that stopped and then ended `done` after a resume, an aborted run and an open run are not `no stop`.
- **AC-3:** WHEN step lines exist, THE SYSTEM SHALL print for each workflow and step `<step> g/r (p%)`, where r is the runs with a line of that step and g the runs whose first line of that step has `outcome` `ok` (`attempt` is not read); the `all` line joins steps of the same name.
- **AC-4:** WHEN a run has stops, THE SYSTEM SHALL print its work seconds and its wait seconds apart, by the rules of Terms; a stop with no later line adds 0 wait seconds.
- **AC-5:** WHEN all step lines of a group have a known cost, THE SYSTEM SHALL print cost per run and cost per commit for each workflow and `all`, and the same two numbers for each role and each model (a null `model` of a role step counts as `unknown model`).
- **AC-7:** WHEN `--since 2026-12-01` is given, THE SYSTEM SHALL count only run folders whose date in the name is 2026-12-01 or later, and print `since 2026-12-01` in the first line.
- **AC-9:** WHEN `--csv <file>` is given, THE SYSTEM SHALL print the table, then write the CSV of the Contract to that file (it replaces an older file), and print `csv: <file> (<n> runs)`.

### Unhappy path

- **AC-6:** IF a group has an unknown cost step, THEN THE SYSTEM SHALL print its costs as `at least $x.xx` (only the known costs), print `unknown (1 step)` or `unknown (<k> steps)` when no cost of the group is known, name each unknown cost step in the line `unknown cost:` (`1 step`, `<k> steps`), and write `unknown` in `cost_usd` of its run (partner of AC-5).
- **AC-8:** IF `--since` is not a real date `YYYY-MM-DD`, THEN THE SYSTEM SHALL print `error: --since needs a date like 2026-12-17`, print no table, write no CSV, and exit 1 (partner of AC-7).
- **AC-10:** IF the CSV file cannot be written, or its folder is `.claude/tmp/workflow-runs/` or inside it (folders are compared by device and inode, so a link or another case of the name does not get past), or the target is a symbolic link (dangling or not), or an older file there may not be written by this user (root may write a read-only file, so it is not refused there), THEN THE SYSTEM SHALL still print the table, print `error: csv not written: <reason>`, change no file, and exit 1 (partner of AC-9). A good write goes to a temp file in the same folder and is renamed onto the target, so a failed write leaves the older file whole, and the new file keeps the mode of the older one.
- **AC-11:** IF a journal line is not JSON, lacks a field of the Contract, or has a `type` other than `step`, `answer` or `start`, THEN THE SYSTEM SHALL print `skipped line: <run-id>/journal.jsonl:<line number>: <reason>`, count the other lines of that journal, and exit 0; lines end with LF or CRLF.

### Edge cases

- **AC-12:** IF `.claude/tmp/workflow-runs/` is missing or no counted run is left after `--since`, THEN THE SYSTEM SHALL print the `skipped line:` and `left out:` lines it has, then one line, `no runs of the runner in .claude/tmp/workflow-runs/` (with ` since <date>` when given), write no CSV, and exit 0. IF `.claude/tmp/workflow-runs` is a file and not a folder, THEN it is like a missing one, and a line `left out: .claude/tmp/workflow-runs — not a folder` comes first.
- **AC-13:** IF a folder under `.claude/tmp/workflow-runs/` has a name not of the form `r-YYYYMMDD-hhmmss`, has no `journal.jsonl`, has a `journal.jsonl` that is no regular file (a folder, a FIFO) or cannot be read, is a symbolic link, or has no valid line, THEN THE SYSTEM SHALL leave it out and print `left out: <name> — <reason>`, and never crash or hang. A plain file in the runs folder is ignored.
- **AC-14:** WHEN the command ends in any way, THE SYSTEM SHALL have changed no file under `.claude/tmp/workflow-runs/`: same files, same bytes, same modification times.

## Non-functional requirements

- 500 counted runs with 40 lines each: the command ends in under 3 seconds on the development laptop.
- The table has at most 3 lines more than the number of workflows, before the step, cost and warning lines.

## Out of scope

- Grouping by week, by month or by harness version.
- `--json` output.
- The runs of the old driver (`.claude/tmp/runs/`): `run --stats` and `metrics` keep them.
- Counting tokens, turns, tools or denials of the journal.
- A wait that the journal cannot show: the time between an `aborted` answer and a resume is neither work nor wait.

## Open questions

- **Q1. Where a wait ends.** The task says "to the next line after `resume`". A step line is written when its step
  ends, so its `time` includes the work of that step. Recommended: the wait ends at the start of the next line
  (`time` − `seconds`), as Terms says. The other choice is the `time` of the next line, which counts that step twice.
- **Q2. Cost by role and by model.** Recommended: cost per run and per commit for each role and model, as in the
  Contract. The other choice is one total sum for each role and model.

## Documents

- `README.md`, section "The runner: `agent-stack start`": the command `agent-stack stats`; the five things it shows; `--since <YYYY-MM-DD>` takes the runs from that day on; `--csv <file>` writes one line per run; it only reads the journals; an unknown cost is printed as words, never as 0.
- `CHANGELOG.md`, entry 0.7.0: a line for `agent-stack stats` with its two options; the "Known limits" line says that `agent-stack stats` reads the runs of the runner and `run --stats` still does not.

## How to verify

```bash
pnpm vitest run -t "runstats1 AC-"
pnpm typecheck
```

Each test is named `runstats1 AC-<n>: ...`.

## Changes

- **2026-12-17** (review of the whole story, first real run of the runner). Same intent, tighter edges:
  - AC-10: any symbolic link as the target is refused; an older file that cannot be written is refused; folders are compared by device and inode; the write is a temp file and a rename, with the older mode kept. Reason: proved live that a case change of the folder name and a dangling link wrote into the runs folder.
  - AC-12: the `skipped line:` and `left out:` lines come before the one line; a runs folder that is a file. Reason: a run folder with only broken lines hid its reasons.
  - AC-13: a symbolic link, a journal that is no regular file or cannot be read, and a journal with only a `start` line (now a counted run, end `open`). Reason: ENOTDIR and EISDIR crashes with a stack; a FIFO hung the command.
  - AC-6: `1 step` and `<k> steps`, never `step(s)` or `1 steps`.
  - Contract: a `start` line may have `workflow`; `unknown workflow`; the label `all (workflow)`; CSV fields quoted by RFC 4180. Reason: a workflow named `all` gave two rows `all`.
  - AC-2: `no stop` is k/n with k = runs that ended `done` and have no stop. Reason: an aborted or open run was counted as `no stop`, which flattered the number. Approved by the human on 2026-12-17.
  - AC-3: green is the `outcome` of the first line of the step; `attempt` is not read. Reason: `attempt` is the round of the whole run, so `norms`, `review` and `commit` showed 0/3 after a red `checks`, though each passed the first time it ran. Approved by the human on 2026-12-17. The Contract example still fits.
