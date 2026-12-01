# Metrics

What the driver runs of this repo cost and where their time went. Kept in git so the numbers survive a lost disk
(until 0.6.1 they lived only in the git-ignored `.claude/tmp/`). Words follow [GLOSSARY](../GLOSSARY.md): run,
step, stop, run archive, metrics tables. For the hook and harness numbers, see
[usage-analytics](../usage-analytics.md); this folder covers runs only.

| File | What | Language |
|---|---|---|
| `runs.csv`, `steps.csv`, `stops.csv` | the metrics tables: one row per run, per step, per limit stop | — |
| `measures-2026-11.md` | one row per notable step: time, cost, actions, what took the time and why, the candidate fix | Russian (operator notes) |
| `operator-log-2026-11.md` | the operator's log of runs and gate answers, with the reason for each answer | Russian (operator notes) |
| `runs/runs-<version>.tgz` | the run archive: the raw run records of `.claude/tmp/runs/` at the release | — |

## Commands

```text
agent-stack metrics [--out <dir>]       write runs.csv, steps.csv, stops.csv into docs/metrics/ or <dir>
agent-stack metrics archive <version>   write docs/metrics/runs/runs-<version>.tgz
```

`metrics` leaves a live run out and prints a `left out:` line for it. `metrics archive` exits 1 when it refuses.

## Rules for all three tables

- **Format version.** The first column `format` (now `1`) is the format version. A new column is only added at the
  end; the version does not change for that. A removed, renamed or reordered column, or a changed meaning, raises
  it.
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
