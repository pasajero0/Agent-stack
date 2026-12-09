# Metrics

What the driver runs of this repo cost and where their time went. Kept in git so the numbers survive a lost disk
(until 0.6.1 they lived only in the git-ignored `.claude/tmp/`). Words follow [GLOSSARY](../GLOSSARY.md): run,
step, stop, run archive, metrics tables. For the hook and harness numbers, see
[usage-analytics](../usage-analytics.md); this folder covers runs only.

| File | What | Language |
|---|---|---|
| `runs.csv`, `steps.csv`, `stops.csv`, `gates.csv`, `calls.csv`, `evals.csv`, `defects.csv`, `health.csv`, `tasks.csv` | the nine metrics tables: one row per run, step, limit stop, gate answer, call, eval result, defect, health measure, task | — |
| `measures-2026-11.md` | one row per notable step: time, cost, actions, what took the time and why, the candidate fix | Russian (operator notes) |
| `operator-log-2026-11.md` | the operator's log of runs and gate answers, with the reason for each answer | Russian (operator notes) |
| `runs/runs-<version>.tgz` | the run archive: the raw run records of `.claude/tmp/runs/` at the release | — |

## Commands

```text
agent-stack metrics [--out <dir>]       write the nine tables into docs/metrics/ or <dir>
agent-stack metrics archive <version>   write docs/metrics/runs/runs-<version>.tgz
```

`metrics` leaves a live run out and prints a `left out:` line for it. `metrics archive` exits 1 when it refuses.

## Rules for all three tables

- **Format version.** The first column `format` (now `1`) is the format version. A new column is only added at the
  end; the version does not change for that. A removed, renamed or reordered column, or a changed meaning, raises
  it. One exception: `defects.csv` is at version `2`, since it got the `escaped` column.
- **Empty cell.** A value that is not known is an empty cell, never 0 and never a guess.
- Rows are sorted by run id. Integers are plain decimals. `cost_usd` has six decimals. Times are ISO strings.
- Two `metrics` calls over the same run records write byte-equal files.

## `runs.csv`

One row per run that is not live.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `date` | start of the first step; empty when the run has no step |
| `mode` | the run mode |
| `stage` | the stage name; empty when the run has none |
| `status` | the shown status of the run |
| `tasks` | started tasks |
| `first_pass` | tasks that passed at the first attempt |
| `attempts` | sum of attempts over started tasks |
| `gate_answers` | number of gate answers |
| `stops_attempts` | limit stops with reason `attempts` |
| `stops_blocked` | limit stops with reason `blocked` |
| `stops_review_loop` | limit stops with reason `review-loop` |
| `stops_fuse` | limit stops with reason `fuse` |
| `stops_decision` | limit stops with reason `decision` |
| `stops_test_conflict` | limit stops with reason `test-conflict` |
| `stops_tests_changed` | limit stops with reason `tests-changed` |
| `stops_refused_command` | limit stops with reason `refused-command` |
| `stops_unknown` | limit stops with an unknown reason |
| `quiet_stops` | number of quiet stops |
| `deferred` | number of deferred tasks |
| `calls` | counted calls plus missing calls |
| `work_sec` | seconds of ended steps that are not gates; empty when the run has no step |
| `wait_sec` | seconds of ended gate steps; empty when the run has no step |
| `cost_usd` | cost of the run in USD |
| `cost_unknown_calls` | calls whose cost is not known |
| `cleanup_off` | number of `gate:cleanup-off` answers of the run (cleanup was switched off) |
| `size` | the size class recorded in the run record; empty when not recorded |
| `plan_estimate_sec` | the plan estimate in seconds; empty when the run has none |
| `commits` | number of commits the run made; empty when not known |
| `changed_lines` | insertions plus deletions of the task commits of the run, from git; 0 when none |
| `test_sec` | seconds of ended `base-check`, `checks` and `measure` steps; empty when the run has no step. `measure` is the time gate:measure spends running its measurements; the time the gate then waits for an answer is waiting, not `test_sec` |
| `model_sec` | seconds of ended `implement`, `review`, `spec`, `plan`, `scout` and `clarify` steps; empty when the run has no step |
| `min_per_100_lines` | work minutes divided by `changed_lines`, times 100, two decimals; empty when `changed_lines` is 0 |
| `description` | the description of the run on one line, in CSV quotes when needed |
| `stops_network` | limit stops with reason `network` (a network or proxy failure of a call); last, so no older column moves |
| `stops_load` | limit stops with reason `load` (the load average stayed high before a step); after `stops_network` |
| `cost_per_committed_task` | `cost_usd` of the run divided by its committed tasks (`commits`), so the cost of failed tries is in it; six decimals; empty when no task was committed. A call of unknown cost is not in it, as in `cost_usd`. The last column |

## `tasks.csv`

One row per task of each run in `runs.csv`, in the order of the run record. A task of a plan that never started has a
row too. The driver measures nothing new for this table. Calls and check lines belong to a task through its step
entries (`implement`, `checks`, `review`, `commit`), as in `steps.csv`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `task` | the task id, as the run record has it (old runs keep their old ids) |
| `kind` | `task` (`task-1`, old `Q1`), `fix` (`fix-N`, old `FN`) or `subtask` (every other id) |
| `attempts` | attempts of the task |
| `first_pass` | 1 when the first attempt was committed, else 0. An empty diff makes no commit, so it gives 0, while `first_pass` of `runs.csv` counts it |
| `committed` | 1 when the task has a commit, else 0 |
| `work_sec` | seconds of the ended step entries of the task; empty when the run has no step |
| `checks_sec` | seconds of the ended `checks` entries of the task; empty when the run has no step |
| `cost_usd` | cost of the calls of the task; empty when a cost is not known |
| `cost_implement_usd` | cost of its `implement` calls |
| `cost_review_usd` | cost of its `review` calls |
| `cost_other_usd` | cost of its calls of any other role |
| `models` | the distinct models of its calls, in the order of first use, joined by `+` |
| `check_reruns` | how many red checks of the task the driver ran again; empty when the progress log has no check line for it |
| `review_blocks` | how many of its review calls blocked |

## `gates.csv`

One row per gate answer of each run in `runs.csv`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `gate` | the gate name, for example `gate:cleanup-off` |
| `answer` | the answer given |
| `asked` | time the gate was asked; empty when the gate has no step entry |
| `answered` | time the gate was answered |
| `wait_sec` | seconds between asked and answered, never below 0; empty when not known |
| `has_comment` | `yes` when the answer has a comment, else `no` (the comment text is not copied) |
| `by` | who answered: `chat` or `human` |
| `ground` | on what ground: `policy` or `human` |

## `calls.csv`

One row per call file the run counts, so the outcome counts equal `run --stats`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `call_no` | the number of the call in the run, from 1 |
| `role` | the role that made the call |
| `step_no` | the step entry linked by the head line; empty when not linked |
| `step` | the name of the linked step |
| `model` | the model of the call |
| `effort` | the effort level of the call |
| `outcome` | how the call ended |
| `turns` | number of turns |
| `duration_ms` | duration in milliseconds |
| `cost_usd` | cost of the call in USD |
| `input_tokens` | input tokens |
| `output_tokens` | output tokens |
| `cache_read_tokens` | cache-read tokens |
| `cache_write_tokens` | cache-write tokens |
| `denials` | number of refused commands in the call |

## `evals.csv`

One row per `*.json` file directly in `evals/results/`, as `scripts/eval/report.mjs` writes it. Sorted by `started_at`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `file` | the results file name |
| `started_at` | start time of the eval |
| `release` | the agent-stack version that ran it |
| `commit` | the commit of the repo |
| `dirty` | `yes` when the working tree had changes, else `no` |
| `k` | tries allowed per task |
| `tasks` | number of tasks |
| `tries` | number of tries made |
| `pass1` | tasks that passed at the first try |
| `pass_k` | tasks that passed within `k` tries |
| `cost_usd` | total cost in USD |
| `cost_unknown_calls` | calls whose cost is not known |
| `duration_sec` | total duration in seconds |

## `defects.csv`

One row per row of the table in `docs/defects.md`. Sorted by `number`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `number` | the defect number |
| `date` | the date of the defect |
| `cause` | the cause |
| `class` | the defect class |
| `guarded` | whether a guard now stops it |
| `release` | the release that fixed it |
| `escaped` | `yes` when the `Escaped?` column of the defect starts with yes, else `no` |

## `health.csv`

One row per measure of each line in `.claude/tmp/health.jsonl`, measures sorted by name.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `at` | time of the health check |
| `commit` | the commit of the check |
| `run_id` | the run id of the check |
| `measure` | the name of the measure |
| `value` | the measured value |
| `limit` | the limit of the measure; empty when it has none |
| `broke` | `yes` when the measure broke its limit, else `no`; empty when not known |

## Sources and skipped lines

- `runs.csv`, `steps.csv`, `stops.csv`, `gates.csv`, `calls.csv`, `tasks.csv` come from the run records in
  `.claude/tmp/runs/`.
- `evals.csv` comes from `evals/results/*.json`; `defects.csv` from `docs/defects.md`; `health.csv` from
  `.claude/tmp/health.jsonl`.
- A file or line that cannot be read is skipped. `metrics` prints a `skipped:` line with the file (and line number)
  and the reason, and never writes a row for it. A source that does not exist gives an empty table, with no message.
- An empty cell means unknown, in every table.

## `steps.csv`

One row per step entry of each run in `runs.csv`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `step_no` | the number of the entry in the run, from 1 |
| `step` | the step name |
| `task` | the task id of a task step; empty for other steps |
| `start` | start time of the entry |
| `seconds` | seconds of the entry; empty while the entry is open |
| `calls` | calls linked to the entry by their head lines in its time window |
| `cost_usd` | summed cost of the linked calls |
| `input_tokens` | summed input tokens of the linked calls |
| `output_tokens` | summed output tokens of the linked calls |
| `cache_read_tokens` | summed cache-read tokens of the linked calls |
| `cache_write_tokens` | summed cache-write tokens of the linked calls |
| `reads` | `Read` lines in the progress log inside the window of the entry |

## `stops.csv`

One row per limit stop of each run in `runs.csv`.

| Column | Meaning |
|---|---|
| `format` | the format version |
| `run_id` | the run id |
| `task` | the task the stop belongs to; empty when not known |
| `reason` | why the driver stopped |
| `answer` | the human's answer (`retry`, `raise`, `cancel`, `defer`, …); empty for an open stop |
| `time` | start of the limit gate step of the stop |

## Run archive

`agent-stack metrics archive <version>` packs run folders for the public repo. `<version>` looks like `1.2.3`
or `1.2.3-rc.1`.

- **Only new run folders.** It packs only new run folders: those under `.claude/tmp/runs/` whose run id no earlier
  `docs/metrics/runs/*.tgz` holds. A live run stops the command. An existing target file stops it too.
- **Paths replaced.** In a temporary copy, the repo path becomes `<repo>`, temp folders become `<tmp>`, and the home
  folder becomes `~`. The runs folder itself is only read.
- **Five hit kinds.** The command then scans the copy. Each hit is one of `home path`, `api key`, `github token`,
  `private key` or `e-mail`. A hit prints the file, the line and the kind, never the text.
- **Allowed addresses.** An e-mail is not a hit when it uses a reserved test domain (`example.com`, `example.org`,
  `example.net`, and names ending in `.example`, `.invalid`, `.test` or `.localhost`) or is a service address
  (`noreply@anthropic.com`, `noreply@github.com`, `git@github.com`, `*@users.noreply.github.com`).
- **No override.** One hit refuses the whole archive: no override, no flag, no file written. Fix the source and run
  again.

The archive still holds the full prompts and answers of the roles (this repo is public, and so is its code). Every
number in the notes can be counted again from the archive, for example with `agent-stack run --stats --json`
after unpacking it into `.claude/tmp/`.
