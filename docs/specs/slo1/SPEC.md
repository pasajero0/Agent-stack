---
stage: slo1
---

# Driver SLO, throughput and rework in `run --stats`

## Purpose

After this stage `agent-stack run --stats` shows whether the driver meets its targets, as a service level
objective does (glossary: Driver SLO, Throughput). For the last 20 runs of each mode it prints five measures,
each with its target and a verdict, the call outcomes per role, the throughput, where the work time and the cost
went by step kind, the share of rework, and one error-budget line. `--stats --json` carries the same data.

What exists today: `run --stats` sums every run (spec [stats1](../stats1/SPEC.md)); `metrics` links calls to
step entries by `progress.log` (spec [metrics1](../metrics1/SPEC.md), D2). The targets and the window are decision
§2.5 of `.claude/tmp/drift-plan.md`. Today nobody compares the numbers with a target, so the "fix the driver
first" rule is only words.

This stage only reads, as stats1 does. It extends the stats1 Contract and does not edit the stats1 spec. This
spec overrides these earlier rules: the JSON `version` of stats1 AC-7 and defer1 AC-6 rises from 4 to 5 (by
stats1's own rule: a changed shape raises it); the stats1 AC-1 text gains the SLO blocks between the totals and
the `skipped:` lines; the `--stats` help text changes (Contract). Every other stats1 and defer1 criterion stays.

Over budget: about 325 lines for 300 — the text and JSON examples must show all seven blocks of a mode.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver alone writes the run file; run stats only reads it |

Leonid decided these in the grill (2026-12-02):
- **D1 In-progress runs.** The window leaves out `running` and `waiting` runs: a waiting run can still finish.
  An `interrupted` run counts as not finished: its work is lost.
- **D2 A stop is a limit stop.** "Without a stop" means zero limit stops as stats1 AC-4 counts them, the open stop
  too. Quiet stops and deferred tasks are not stops.
- **D3 One set of targets** for both modes, the §2.5 example values. The window is per mode; the targets are not.
- **D4 Link by `progress.log`.** The cost split reuses `stepLinks` of `steps.csv` (metrics1 D2), so `--stats` and
  `steps.csv` agree. A run whose split cannot be known shows as unknown, never as 0.
- **D5 Entry order.** Rework is counted on step entries, not attempts: step entries keep no attempt number, so
  their order is the only source. Every entry of a task from its second `implement:<id>` entry on is rework. A
  second `implement` entry with no new attempt (a resume after an interrupt, a gate:limit raise or a retry that
  adds no attempt) counts as rework too; rework time can be larger than the attempts show.

The spec author added these (not asked in the grill):
- **D6 Exact verdict.** The verdict compares the exact value (counts summed, then divided), not the printed
  rounded value. So `75%` can show `below` against 75 % when the value is 0.746.
- **D7 Not written by `generate`.** `generate` and `update` do not write `driverTargets`; a missing key means
  the defaults. The schema documents the defaults.
- **D8 Calls linked to a gate entry** go to `not linked`: gate entries are waiting time, outside the split (m9).

### Minor decisions

- m1: targets under a new top-level key `driverTargets` (`firstPass`, `finished`, `noStop`, `attemptsPerTask`,
  `costPerTask`) in gates.json, gates.schema.json and the schema test; `slo` stays as it is; defaults in code
  next to `runSettingDefaults()`.
- m2: a wrong type or a value out of range gives a `warning:` line, the default, and exit 0 (the `readLanguage`
  pattern), for the `driverTargets` key of m1. (overridden) A missing key or field gives the default with no
  warning: `generate` never writes the key (D7), and `readLanguage` is silent on a missing key too.
- m3: the window is fixed at 20 runs per mode; no setting.
- m4: `--json` rises to `"version": 5` with one new top-level `slo` object; every v4 key stays as it is.
- m5: every measure sums counts first, then divides; a measure with nothing to count shows `—`, with no verdict.
- m6: cost per task is known cost / started tasks, with the unknown-cost note; judged on the known cost.
- m7: tasks per hour is committed tasks / hours of work time; minutes waited is waiting time / runs with times;
  runs without `steps` are left out and named in a note.
- m8: plan estimate against actual uses only runs with both `estimateSec` and `steps`, with their count.
- m9: step kinds outside the six go into `other`; gate entries stay waiting time, outside the split.
- m10: one error-budget line per mode; `based on N runs` below 20 runs, still judged; 0 runs prints `no runs`.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run stats, driver SLO (with error budget), throughput,
rework, first-pass success, iterations per task, step, mode. Words of stats1 keep their meaning here: started
task, committed, shown status, counted run, limit stop, call outcome, work time, waiting time, warning.

- **Window** (local): per mode, the last 20 counted runs by run id whose shown status is `finished`, `cancelled`
  or `interrupted` (D1). Fewer when the mode has fewer such runs.
- **Window run** (local): a run in the window.
- **Measure** (local): one of five numbers over the window: first pass, finished, without a stop, attempts per
  task, cost per task (AC-2).
- **Target** (local): the value a measure is judged against, from `driverTargets` (AC-3).
- **Verdict** (local): `ok`, `below`, or none when the measure has nothing to count (AC-2, AC-11).
- **Step kind** (local): the bucket of a step entry for the split: `spec`, `plan`, `implement`, `checks`,
  `base-check`, `review`, or `other` (scout, clarify, commit). Gate entries have no step kind.
- **Linked call** (local): a call that a head line of `progress.log` links to a step entry (metrics1 D2, Terms).
- **Unknown split** (local): a window run whose `steps` is empty or whose `progress.log` cannot be read. Its
  calls are in no step kind and in no rework cost.
- **Fix task** (local): a task whose id matches `^F[0-9]+$`, made by a gate:accept reject or a gate:measure fix.

## Model and state transitions

No state of its own. The window uses the shown status of stats1:

| Shown status | In the window | Counts as finished | Criterion |
| --- | --- | --- | --- |
| finished | yes | yes | AC-1, AC-2 |
| cancelled | yes | no | AC-1, AC-2 |
| interrupted | yes | no | AC-1, AC-2 |
| waiting | no | — | AC-1 |
| running | no | — | AC-1 |

## Contract

**CLI** — unchanged flags. The `--stats` help text becomes `print counts and the driver SLO over every run in
this repo; change nothing`.

**Config** — `.claude/gates.json`, new top-level key, all fields optional:

```json
"driverTargets": { "firstPass": 0.75, "finished": 0.9, "noStop": 0.6, "attemptsPerTask": 1.3, "costPerTask": 2 }
```

Valid values: `firstPass`, `finished`, `noStop` — a number from 0 to 1; `attemptsPerTask` — a number ≥ 1;
`costPerTask` — a number ≥ 0 (dollars). The key is in `gates.schema.json` (group `run`, each field with its
`default`), and its description is in the README settings table (Q1 AC-5).

**Read order** — stats1's read order per run folder, then `progress.log` of each window run with `steps`; then
`.claude/gates.json` once.

**Text output** — the stats1 output, with one SLO block per mode, `quick` first, after the totals block and
before the `skipped:` and `warning:` lines. Column widths are free; the fields, their order and the words are
fixed:

```text
driver SLO · quick · 20 runs
  first pass 71% (12/17) · target ≥ 75% · below
  finished 80% (16/20) · target ≥ 90% · below
  without a stop 35% (7/20) · target ≥ 60% · below
  attempts per task 1.35 (23/17) · target ≤ 1.30 · below
  cost per task $1.76 (17 tasks) · 2 calls with unknown cost · target ≤ $2.00 · ok
  role implement: ok 90% (18/20) · schema 1 · max-turns 1
  role review: ok 100% (6/6) · schema 0 · max-turns 0
  throughput: 7.50 tasks per hour · $1.76 per task · waited 3:30 per run · estimate 46:30 → actual 52:10 (4 runs) · 2 runs without times
  time by step: spec 0:00 · plan 0:00 · implement 83:20 · checks 21:40 · base-check 3:20 · review 10:00 · other 1:40
  cost by step: spec $0.00 · plan $0.00 · implement $20.10 · checks $0.00 · base-check $0.00 · review $4.00 · other $1.00 · not linked $0.40 · 1 call with unknown cost · 3 runs with unknown split
  rework: 20% of work time (24:00) · 22% of cost ($5.40)
  error budget: spent — first pass, finished, without a stop, attempts per task below target; new features wait
driver SLO · task · 7 runs (fewer than 20)
  …
  error budget: ok — every measure meets its target · based on 7 runs
```

- Counts in brackets: `(good/of)` for a share, `(sum of attempts/started tasks)` for attempts per task.
- Rounding as stats1: percent `Math.round(share * 100)`, 2-decimal values, dollars `toFixed(2)`, times `m:ss`.
- A value with nothing to count is `—`, and its line ends at the target, with no verdict (AC-11).
- The notes `· k calls with unknown cost`, `· k runs without times` and `· k runs with unknown split` appear only
  when k > 0, with `call`/`run` when k = 1.
- `role` lines: one per role with at least one call in the window, in the stats1 role order; none → `roles: no
  calls`.
- The `error budget:` line names the measures below target in measure order.

**JSON output** — `"version": 5`. Every v4 key stays as it is; one new top-level key `slo`:

```json
"slo": {
  "targets": { "firstPass": 0.75, "finished": 0.9, "noStop": 0.6, "attemptsPerTask": 1.3, "costPerTask": 2 },
  "modes": {
    "quick": {
      "window": 20, "runs": 20,
      "measures": {
        "firstPass":       { "good": 12, "of": 17, "value": 0.71, "verdict": "below" },
        "finished":        { "good": 16, "of": 20, "value": 0.8,  "verdict": "below" },
        "noStop":          { "good": 7,  "of": 20, "value": 0.35, "verdict": "below" },
        "attemptsPerTask": { "sum": 23,  "of": 17, "value": 1.35, "verdict": "below" },
        "costPerTask":     { "sum": 29.92, "of": 17, "value": 1.76, "costUnknownCalls": 2, "verdict": "ok" }
      },
      "roles": { "implement": { "calls": 20, "ok": 18, "okShare": 0.9, "schema": 1, "maxTurns": 1 } },
      "throughput": { "committed": 15, "workSec": 7200, "tasksPerHour": 7.5, "waitSecPerRun": 210,
                      "runsWithoutTimes": 2, "estimate": { "runs": 4, "estimateSec": 2790, "actualSec": 3130 } },
      "split": { "byKind": { "implement": { "workSec": 5000, "costUsd": 20.1 } },
                 "notLinkedCostUsd": 0.4, "costUnknownCalls": 1, "runsUnknownSplit": 3 },
      "rework": { "workSec": 1440, "workShare": 0.2, "costUsd": 5.4, "costShare": 0.22 },
      "budget": { "spent": true, "below": ["firstPass", "finished", "noStop", "attemptsPerTask"], "basedOn": 20 }
    },
    "task": { "…": "the same shape" }
  }
}
```

- Every key above is always present; `roles` always has the six stats1 roles; `byKind` always has the seven step
  kinds; `modes` always has `quick` and `task`. `window` is always 20.
- `targets` are the values used, after AC-10. `verdict` is `"ok"`, `"below"` or null.
- Null, never 0, for a value with nothing to count: `value`, `okShare`, `tasksPerHour`, `waitSecPerRun`,
  `estimate` (no run with both), the shares of `rework`, and every `costUsd` of `byKind` and `rework` when every
  window run has an unknown split. `budget.spent` is null with 0 window runs.
- `value`, `okShare`, `tasksPerHour` and the rework shares use stats1's 2-decimal rounding; `sum` and `costUsd`
  are not rounded; seconds are whole.

## Constraints

- **Must not:** write, move or remove any file, take the lock or start a process; no new dependency; no new field
  in `run.json`, the call files or `progress.log`. Check: stats1 AC-8 test with a gates.json and a
  `progress.log` in the fixture; review of `package.json` and `RunFile`.
- **Must keep:** every stats1 and defer1 criterion except the rules this spec overrides (Purpose), and every v4
  JSON key and text line. Check: the stats1 and defer1 tests stay green with these changes only: the `version`
  value goes from 4 to 5 (also `tests/run/defer1-stats.test.ts`, "defer1 AC-6"), and the stats1 AC-1 text test
  (`tests/run/stats-format.test.ts`) compares the totals block only up to its `cost:` line.
- **Must keep:** one rule per number. First pass, attempts, limit stops and call outcomes come from stats1
  (`countRun`, `limitStops`, `readCalls`); seconds from `runTime`; call links and call cost from `stepLinks` and
  `readCallValues` (`src/run/metrics/steps-table.ts`). Check: review; the AC-6 test compares with `steps.csv`.
- **Must keep:** the gates.json `slo` key and its meaning. Check: the Q1 schema test.
- **When goals conflict:** a true number > a complete number > speed. A number run stats cannot know is `—`,
  null or `unknown`, never 0. Check: review; the AC-11, AC-12 and AC-13 tests.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `run --stats` runs and at least one run is counted, THE SYSTEM SHALL print, after the stats1
  totals block, one SLO block for `quick`, then one for `task`, over each mode's window, as the Contract shows.
  - The window SHALL hold the last 20 counted runs of the mode by run id with shown status `finished`,
    `cancelled` or `interrupted`; `running` and `waiting` runs SHALL be left out (D1).
  - A run of one mode SHALL never count in the other mode's block.
- **AC-2:** WHEN the SLO block is built, THE SYSTEM SHALL count five measures over the window runs, summing counts
  first, then dividing (m5):
  - first pass: stats1 first pass / started tasks; target direction ≥;
  - finished: `finished` runs / window runs; ≥;
  - without a stop: runs with zero limit stops (stats1 AC-4, open stop included) / window runs; ≥ (D2);
  - attempts per task: sum of `attempts` / started tasks; ≤;
  - cost per task: sum of `costUsd` / started tasks; ≤ (m6).

  The verdict SHALL be `ok` when the exact value meets the target in its direction, else `below` (D6).
- **AC-3:** THE SYSTEM SHALL take the targets from `gates.json → driverTargets`, each field apart, and use the
  default for a missing field: firstPass 0.75, finished 0.9, noStop 0.6, attemptsPerTask 1.3, costPerTask 2 (D3).
  - The defaults SHALL live in one function next to `runSettingDefaults()`; the Q1 schema test SHALL check that
    the schema `default` of each field equals it.
- **AC-4:** WHEN the SLO block counts roles, THE SYSTEM SHALL give per role, over the call files of the window
  runs: calls, ok calls, ok share (ok / calls), `schema` calls and `max-turns` calls, by the stats1 call outcome.
- **AC-5:** WHEN the SLO block counts throughput, THE SYSTEM SHALL give, over the window runs with `steps` (m7):
  - tasks per hour: committed tasks of those runs / (their work seconds / 3600);
  - cost per task: the cost-per-task measure;
  - waited per run: their waiting seconds / their number, as `m:ss`;
  - estimate against actual: over the runs that also have `estimateSec` not null, the sum of `estimateSec` and
    the sum of work seconds, with the count of those runs (m8).
- **AC-6:** WHEN the SLO block splits work, THE SYSTEM SHALL give per step kind the seconds of its step entries,
  by the stats1 AC-6 rule (an open entry of a window run counts 0), and the cost of the calls linked to its entries
  (D4, m9).
  - The calls linked to a step entry SHALL be the calls `steps.csv` counts in that entry's `calls` cell. A linked
    call with a known cost adds that cost; a linked call with an unknown cost adds 0 and counts in AC-13's split
    note (so a kind can differ from `steps.csv`, which leaves such a row's `cost_usd` empty).
  - The seconds of the seven step kinds SHALL add up to the work time of the window runs with `steps`.
  - A linked call with a known cost on a gate entry, or a call with a known cost and no link, SHALL count in
    `not linked` (D8).
- **AC-7:** WHEN the SLO block counts rework, THE SYSTEM SHALL mark as rework each step entry of a task from its
  second `implement:<id>` entry on, and every entry of a fix task (D5). It SHALL give:
  - rework seconds and their share of the work time of the window runs with `steps`;
  - the cost of calls linked to rework entries and its share of the cost linked to step kinds, over the window
    runs without an unknown split.
- **AC-8:** WHEN the SLO block ends, THE SYSTEM SHALL print one `error budget:` line: `spent — <measures> below
  target; new features wait` when any verdict is `below`, else `ok — every measure meets its target`.
- **AC-9:** WHEN `run --stats --json` runs, THE SYSTEM SHALL print the stats1 object with `"version": 5` and the
  Contract's `slo` key, holding the same numbers as the text output (m4).

### Unhappy path

- **AC-10:** IF `driverTargets` is present and is not an object (null and an array are not objects), or a field
  is present and has a wrong type or is out of the Contract's range,
  THEN THE SYSTEM SHALL use the default for that field (all five when not an object), add a warning
  `gates.json → driverTargets.<field> <value> is not valid; using <default>` (or
  `gates.json → driverTargets is not an object; using the defaults`), and exit 0 (partner of AC-3; m2).
  - A missing or unreadable gates.json, one that is not JSON, a missing `driverTargets` key or a missing field
    SHALL give the defaults with no warning.
  - These warnings SHALL come before the run warnings, in text and in the JSON `warnings` list.
- **AC-11:** IF a measure has nothing to count (its `of` is 0: 0 started tasks for first pass, attempts and cost), THEN THE SYSTEM SHALL show `—`, give null in
  JSON, give no verdict, and leave it out of the error budget (partner of AC-2, AC-4).
  - IF a role has 0 calls in the window, THEN the text SHALL print no `role` line for it (Contract), and its JSON
    `okShare` SHALL be null.
  - IF a mode has 0 window runs, THEN its block SHALL be one line `driver SLO · <mode> · no runs in the window`,
    and its JSON `budget.spent` SHALL be null (m10).
  - IF no run is counted at all, THEN the text SHALL be as stats1 AC-11, with no SLO block; the JSON SHALL carry
    `slo` with both modes at 0 runs.
- **AC-12:** IF a window run has no `steps` (an old run file), THEN THE SYSTEM SHALL leave it out of every time
  measure, count it in `runs without times`, and count it as an unknown split (partner of AC-5, AC-6).
  - IF no window run has `steps`, THEN tasks per hour, waited per run, time by step and the rework time share
    SHALL be `—`.
  - IF a window run's `progress.log` cannot be read, THEN its calls SHALL count in no step kind, in no rework cost
    and not in `not linked`; it counts in `runs with unknown split`. IF every window run has an unknown split,
    THEN `cost by step:` SHALL be `unknown (<k> runs with unknown split)` and the rework cost `—`.
  - IF no window run has both `steps` and `estimateSec`, THEN the estimate part SHALL be `estimate —`.
- **AC-13:** IF window runs have `costUnknownCalls` k > 0 in sum, THEN THE SYSTEM SHALL add
  `· k calls with unknown cost` to the cost-per-task line and still judge the known cost (partner of AC-2; m6).
  - The split has its own note. IF a call number from 1 to `calls` of a window run without an unknown split has an
    unknown cost (no `total_cost_usd`, unreadable, missing, or more than one file with its number), THEN it SHALL
    add 0 to the split and count in `· k calls with unknown cost` on the `cost by step:` line and in
    `split.costUnknownCalls`, linked or not. This k is not the run files' `costUnknownCalls`.

### Edge cases

- **AC-14:** WHEN a mode has 1 to 19 window runs, THE SYSTEM SHALL print `<n> runs (fewer than 20)` (`1 run` for
  one) in the block header, judge every measure as usual, and end the `error budget:` line with
  `· based on <n> runs` (m10).
- **AC-15:** WHEN `run --stats` reads gates.json and `progress.log`, THE SYSTEM SHALL still change nothing (stats1
  AC-8), and SHALL print a value from a file or `progress.log` in text only through the stats1 AC-22 control
  character rule.

## Non-functional requirements

- The stats1 NFR holds with the SLO block: 100 run folders with 40 call files of about 20 KB each and a
  `progress.log` of 2,000 lines each end in under 3 s. The stats1 NFR test gains the `progress.log` files.

## Out of scope

- Per-mode targets: later, if quick is flagged when nothing is wrong (D3).
- A window setting, or a window in days (m3).
- Level 2 permission denials and level 3 human defects of §2.5: stats1 already prints denials; defects are
  `metrics`' `defects.csv`.
- Rework before the plan: a spec or plan re-run after a reject is not rework here.
- Freezing features by itself: the budget line only reports; the human decides.
- `pass^k` (§2.5 "later"): evals only.

## How to verify

```bash
pnpm test -- -t "slo1 AC-"        # fixtures: all ok, one below, mixed modes, fewer than 20, in progress, old run files
pnpm test -- -t "stats1 AC-"      # stats1 stays green (version 5)
pnpm test -- -t "Q1"              # driverTargets in the schema, defaults match the code
pnpm typecheck
.claude/bin/trace --terms slo1
# Manual: on this repo (compare with the §2.5 table: 53 runs, docs/metrics/runs.csv)
pnpm build && node bin/cli.mjs run --stats && node bin/cli.mjs run --stats --json | jq '.version, .slo.modes.task.budget'
git status --porcelain            # the same before and after
```

## Changes
