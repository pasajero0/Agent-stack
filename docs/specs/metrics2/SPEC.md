---
stage: metrics2
---

# More metrics tables: gates, calls, evals, defects, health, and new runs.csv columns

## Purpose

`agent-stack metrics` writes three CSV files today (metrics1, [SPEC](../metrics1/SPEC.md)). Other numbers the
runs and the repo produce stay in JSON or markdown: the gate answers, each role call, the eval results, the
defect log, the health lines. A release cannot be measured before and after from them without hand work.

After this stage:
- The driver records who answered each gate (the operator chat or the human) and on what ground (the Owner's
  policy or the human's word). The drive skill tells the operator chat how to pass it.
- `agent-stack metrics` writes five more files next to `runs.csv`: `gates.csv`, `calls.csv`, `evals.csv`,
  `defects.csv`, `health.csv`. `runs.csv` gets four new columns at the end.
- `templates/claude/bin/health` writes the limit of each measure on its line.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver alone writes the run file; metrics only reads it |

Leonid decided these in the grill (2026-12-02):
- **D1 Answer source by flags.** `run --resume` takes `--by chat|human` and `--ground policy|human`. They apply to
  every gate record that an `--answer` of that resume makes. A terminal answer records `human`/`human`. An
  `--answer` without the flags records neither. The driver never guesses.
- **D2 The limit comes from the health line.** `health` writes a `limits` map on each new line. An old line has
  no limit, so its `limit` cell is empty; today's `gates.json` is never read for it.
- **D3 `commits`** counts task commits (`commit` is a sha, not `"empty"`, not null). The spec commit is left out.
- **D4 `cleanup_off`** is the number of `gate:cleanup-off` records (0 when none), not a yes/no.
- **D5 One stage** for all seven parts: one writer, one command, one set of rules.

The spec author added these (not asked in the grill):
- **D6 `has_comment` of gate:cleanup-off is empty.** Its `comment` holds the driver's reason, not an answer text.
- **D7 `tries`, not `attempts`, in evals.csv.** The glossary: a try is not an attempt.
- **D8 `--by` and `--ground` need `--answer`.** Without an `--answer` they have no record to mark, so they are
  refused. Answers from `AGENT_STACK_GATE_INPUT` record neither field: the driver cannot tell who wrote the file.
- **D9 calls.csv has one row per call file `readCalls` counts** (stats1), so its outcome counts equal
  `run --stats`. Two files with one number give two rows.

### Minor decisions

- m1: calls.csv `outcome` keeps the CallKind names: ok, schema, max-turns, exec-error, budget, infra, killed,
  unreadable.
- m2: `model` and `effort` come from the call file's `argv` (`--model`, `--effort`); `effort` is empty when absent.
- m3: a missing call file gives no calls.csv row.
- m4: calls.csv `step_no` and `step` come from the head-line link of steps.csv; empty when no link is found.
- m5: gates.csv `asked` is the start of the gate entry (Terms); `wait_sec` = `answered` − `asked`; both empty for
  gate:cleanup-off.
- m6: gates.csv writes only `has_comment` (yes/no), never the comment text.
- m7: evals.csv has one row per results file, sorted by `startedAt`, with a `k` column; a file that is not JSON or
  has an unknown `version` gives a `skipped:` line.
- m8: defects.csv: release = the version at the start of 'Closed by', else empty; guarded = yes when 'Test' starts
  with `yes`, else no; class = the first word; date as written.
- m9: a health line that is not valid JSON gives a `skipped:` line; a missing source gives a header-only file.
- m10: free text from a source goes through `clean` (`src/run/stats/format.ts`) before `csvCell`.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, step, gate, operator chat, Owner, cleanup, size,
role, route, effort, metrics tables, eval runner, try, pass@1, pass^k, cause, **answer source** (new in this
change). The metrics1 local terms *format version*, *step entry*, *step window*, *head line* and *linked call* keep
their metrics1 meaning here.

- **Gate entry** (local): for a gate record, the step entry whose `step` equals the record's `gate` and whose step
  window holds the record's `at`. gate:cleanup-off has no step, so it never has one.
- **Results file** (local): one `*.json` file directly in `evals/results/`, written by the eval runner.
- **Health line** (local): one line of `.claude/tmp/health.jsonl`, written by `.claude/bin/health`.
- **Defect row** (local): a line of the first table of `docs/defects.md` whose header starts `| # | Date |`.

## Model and state transitions

`metrics` has no state. A gate record gets its answer source once, when the driver writes it; nothing changes it.

## Contract

**CLI**

```text
agent-stack run --resume [id] --answer <line> ... [--by chat|human] [--ground policy|human]
agent-stack metrics [--out <dir>]    write the eight files into docs/metrics/ or <dir>; exit 0
```

**Run file.** A gate record may hold `by` (`"chat"` or `"human"`) and `ground` (`"policy"` or `"human"`). Both are
optional; a run file without them is valid.

**Output of `metrics`**, in this order: `left out:` and `skipped:` lines for runs (metrics1); then
`skipped: <source> — <reason>` per bad source entry (AC-13); then `wrote <path> (<n> rows)` for runs.csv,
steps.csv, stops.csv, gates.csv, calls.csv, evals.csv, defects.csv, health.csv.

**CSV form** as metrics1 (format 1). Yes/no cells are `yes` or `no`. Each new table sorts its own way (below).

**`runs.csv`**, four columns after `cost_unknown_calls`: `cleanup_off` (D4), `size` (`size`; empty when null),
`plan_estimate_sec` (`estimateSec`; empty when null), `commits` (D3).

**`gates.csv`** — one row per `gates` record of each row of runs.csv; sorted by run id, then record order:

| Column | Value |
| --- | --- |
| `format`, `run_id`, `gate`, `answer` | the format version; the run id; the record's `gate`; its `decision` |
| `asked` | the `start` of the gate entry; empty when there is none (m5) |
| `answered` | the record's `at` |
| `wait_sec` | `max(0, round((answered − asked) / 1000 ms))`, as `times` counts; empty when `asked` is empty |
| `has_comment` | `yes` when `comment` is a non-empty string, else `no`; empty for gate:cleanup-off (D6, m6) |
| `by`, `ground` | the record's `by` and `ground`; empty when absent (D1) |

**`calls.csv`** — one row per call file `readCalls` counts in each row of runs.csv (D9); sorted by run id, call
number, then file name:

| Column | Value |
| --- | --- |
| `format`, `run_id`, `call_no`, `role` | the format version; the run id; N and the role from `<N>-<role>.json` |
| `step_no`, `step` | the step entry the head line of call N links to (m4); empty without a link |
| `model`, `effort` | the `argv` item after `--model`, after `--effort`; empty when absent (m2) |
| `outcome` | the CallKind `readCalls` gives this file (m1) |
| `turns` | `result.num_turns` |
| `duration_ms` | `result.duration_ms` |
| `cost_usd` | `result.total_cost_usd`, six decimals |
| `input_tokens` … `cache_write_tokens` | the four `result.usage` fields of steps.csv (metrics1 m1) |
| `denials` | the length of `result.permission_denials` |

**`evals.csv`** — one row per results file; sorted by `startedAt` as a time, then by file name; a `startedAt` that
is not a time sorts last:

| Column | Value |
| --- | --- |
| `format`, `file` | the format version; the file name |
| `started_at`, `release`, `commit`, `dirty` | `startedAt` as written; `agentStack`; `commit`; `dirty` (yes/no) |
| `k`, `tasks`, `tries` | `k`; `totals.tasks`; `totals.tries` (D7) |
| `pass1`, `pass_k` | `totals.pass1`, `totals.passK` as the file holds them |
| `cost_usd`, `cost_unknown_calls`, `duration_sec` | `totals.costUsd` (six decimals); `totals.costUnknownCalls`; `totals.durationSec` |

**`defects.csv`** — one row per defect row; sorted by `number`, then file order:
`format`, `number` (`#`), `date` (as written, m8), `cause`, `class` (first word), `guarded` (yes/no, m8),
`release` (m8). Cells are split on `|`; leading and trailing spaces are removed.

**`health.csv`** — one row per key of a health line's `metrics` map; lines in file order, keys sorted by name:

| Column | Value |
| --- | --- |
| `format`, `at`, `commit`, `run_id` | the format version; the line's `at`; `sha`; `run` (empty when absent or null) |
| `measure`, `value` | the key; its number (empty when null) |
| `limit` | `limits[<key>]` when a number; empty when null or absent (D2) |
| `broke` | `yes` when `broken` holds the key, `no` when it does not; empty when `broken` is not an array |

**Health line:** `health` adds `limits: { <name>: <max> | null }` with every name that `metrics` has. A measure
with no limit is `null`.

## Constraints

- **Must not:** add a dependency, write to `.claude/tmp/runs/`, change a source file (`evals/results/`,
  `docs/defects.md`, `health.jsonl`), take the lock or start Claude. Check: review of `package.json`; the AC-14
  test hashes every file before and after.
- **Must not:** touch `CHANGELOG.md` or the version in `package.json`. Check: review of the diff.
- **Must keep:** one reader of runs (`collectStats`) and one call classifier (the one `readCalls` uses). Check: the
  AC-5 test compares outcome counts with `run --stats --json`; review.
- **Must keep:** the run file contract: the two new fields are optional, other fields unchanged. Check: AC-12 tests.
- **Must keep:** columns only grow at the end; `format` comes from `METRICS_FORMAT`. Check: AC-1 and AC-10 tests
  read the column lists from code.
- **When goals conflict:** a true number > a complete number > speed. An unknown value is an empty cell, never 0
  or a guess.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `agent-stack metrics` runs, THE SYSTEM SHALL write the eight files of the Contract into
  `docs/metrics/` (or `--out <dir>`), each by temp file and rename as metrics1 AC-1, print the Contract's lines in
  its order, and exit 0.
- **AC-2:** WHEN `run --resume` passes `--answer` lines with `--by` and/or `--ground`, THE SYSTEM SHALL write the
  given values into `by` and `ground` of every gate record the answers of that resume make, gate:cleanup-off
  included (D1).
  - A gate answer typed at a terminal SHALL record `by: "human"` and `ground: "human"`.
  - An `--answer` without the flags, and an answer from `AGENT_STACK_GATE_INPUT`, SHALL record neither (D8).
  - Only the given flag is written: `--by chat` alone records `by` and no `ground`.
- **AC-3:** THE SYSTEM SHALL ship `templates/claude/skills/drive/SKILL.md` step 3 telling the operator chat: add
  `--by chat --ground human` when it passes the human's reply; add `--by chat --ground policy` when it answers by
  the Owner's policy without asking; the flags are optional and a run without them stays valid. A test finds
  both flag pairs in the text.
- **AC-4:** WHEN metrics writes `gates.csv`, THE SYSTEM SHALL fill each row as the Contract says (m5, m6, D6).
  - The rows of a run SHALL equal its `gate_answers` in runs.csv.
  - A test with a gate:limit answered at a resume checks `asked`, `answered` and `wait_sec`.
- **AC-5:** WHEN metrics writes `calls.csv`, THE SYSTEM SHALL fill each row as the Contract says (m1–m4, D9).
  - Per run and per role, the count of each `outcome` SHALL equal `run --stats --json`'s outcome counts.
  - The `step_no` and `step` SHALL match the steps.csv row whose linked calls hold N.
- **AC-6:** WHEN metrics writes `evals.csv`, THE SYSTEM SHALL write one row per results file as the Contract says,
  in its sort order (m7).
- **AC-7:** WHEN metrics writes `defects.csv`, THE SYSTEM SHALL write one row per defect row as the Contract says
  (m8). On fixture rows:
  - `0.4.1 \`ed2c760\`` → release `0.4.1`; `hotfix 0.4.4 \`19d7190\`` and `spec \`37ad384\`` → empty;
  - `env (was design: test infra)` → class `env`; Test `yes (text)` → `yes`, `—` → `no`; date `19/11` → `19/11`.
  - The later tables of the file (Summary, the `env` class) SHALL give no rows.
- **AC-8:** WHEN `health` appends a line, THE SYSTEM SHALL write a `limits` map with every measure name of `metrics`
  (D2); WHEN metrics writes `health.csv`, THE SYSTEM SHALL write one row per measure of each line as the Contract
  says.
- **AC-9:** WHEN metrics writes a runs.csv row, THE SYSTEM SHALL fill `cleanup_off`, `size`, `plan_estimate_sec`
  and `commits` as the Contract says (D3, D4); all earlier columns stay as metrics1 writes them.
- **AC-10:** THE SYSTEM SHALL ship `docs/metrics/README.md` naming the eight files and every column of each with
  one line of meaning, and the glossary entry *Metrics tables* naming the eight files. The test SHALL read the
  column names from the code constants and find each in the README.

### Unhappy path

- **AC-11:** IF `--by` or `--ground` has another value, or comes without `--resume` and at least one `--answer`,
  THEN THE SYSTEM SHALL print `--by takes chat or human`, `--ground takes policy or human`, or
  `--by and --ground need --resume with --answer`, change no file, and exit 1 (partner of AC-2) (D8).
- **AC-12:** IF a run file has no `by` or `ground`, a null `size` or `estimateSec`, no gate:cleanup-off record or no
  task commit, THEN THE SYSTEM SHALL load it as before and write empty cells (`by`, `ground`, `size`,
  `plan_estimate_sec`) or `0` (`cleanup_off`, `commits`) (partner of AC-2, AC-4, AC-9). Also empty, never a guess (partner of AC-4, AC-5):
  - a record with no gate entry: `asked`, `wait_sec`;
  - a call file without a usable value: that cell (`turns`, `duration_ms` not a non-negative integer; cost not a
    finite number; a token field as metrics1 AC-7; `permission_denials` not an array: `denials`);
  - `argv` not an array of strings: `model`, `effort`; no readable `progress.log`: `step_no`, `step`.
  - A gate record whose `by` or `ground` holds another value SHALL make the run a skipped run (stats1 AC-9).
- **AC-13:** IF a source is missing, THEN THE SYSTEM SHALL write that table with only its header row; IF a source
  entry is bad, THEN THE SYSTEM SHALL print one `skipped:` line for it, leave it out, and write all other rows and
  tables (partner of AC-6, AC-7, AC-8) (m7, m9). The lines:
  - `skipped: evals/results/<file> — not JSON` and `— unknown version` (`version` is not 1);
  - `skipped: docs/defects.md:<line> — not a defect row` (not 9 cells, or `#` not a whole number);
  - `skipped: .claude/tmp/health.jsonl:<line> — not a health line` (not JSON, not an object, or `metrics` not an
    object); an empty line is no line and prints nothing;
  - `skipped: <path> — cannot read` for a source that exists but cannot be read.
  - A missing field of a results file (no `totals`, `commit` null) SHALL give empty cells, not a skip.

### Edge cases

- **AC-14:** WHILE `metrics` runs, THE SYSTEM SHALL change no file under `.claude/tmp/runs/` and no source file;
  WHEN it runs twice with no record or source changed, THE SYSTEM SHALL write byte-equal files (metrics1 AC-12,
  AC-14). A test hashes the runs folder and the three sources before and after.
- **AC-15:** WHEN a free-text cell (`gate`, `answer`, `model`, `release`, `commit`, `cause`, `class`, `measure`,
  `date`, `started_at`) holds a control character, a comma, a `"`, a CR or an LF, THE SYSTEM SHALL pass it through
  `clean` (each control character becomes `?`), then quote it as RFC 4180 (m10). A test with an ANSI colour code in
  a cause gets `?[31m…` back from a CSV reader.

## Non-functional requirements

- `metrics` over the metrics1 NFR fixture (100 run folders with 40 call files each) plus 50 results files, a
  200-row defect table and a 5000-line `health.jsonl` ends in under 4 s on the developer's laptop. A vitest test
  fails above 4 s.

## Out of scope

- The comment text of a gate answer (m6); the `Escaped?`, `Defect` and `Found by` columns of the defect log; the
  `branch`, `stage` and `overLimit` of a health line; per-task rows of a results file.
- An answer source for gate records made without an answer: gate:spec-merge `merged` on a plain `--resume`.
- Filling `by` or `ground` in old run files; reading today's `gates.json` limits for old health lines (D2).
- A year in a defect date (the table has none); a release from a 'Closed by' cell that does not start with one.
- `CHANGELOG.md`, the version in `package.json`, `metrics archive`, charts, sending metrics anywhere.

## How to verify

```bash
pnpm test -- -t "metrics2 AC-"    # every criterion, on fixture runs and sources in temp dirs (no real claude)
pnpm test                         # metrics1, stats1 and health tests stay green
pnpm typecheck
.claude/bin/trace --terms metrics2
# Manual, on this repo:
pnpm build && node bin/cli.mjs metrics --out "$(mktemp -d)"    # eight files; run it again and diff
```

## Changes
