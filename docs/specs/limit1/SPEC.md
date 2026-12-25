---
stage: limit1
---

# A money limit for each run and each story, and tokens in `stats --csv`

## Purpose

Goal (the Owner's words): "нужно добавить ориентировочный лимит" (an approximate money limit of a run of the runner) and
"токенов в таблицах метрик давай добавим" (tokens in the metrics tables).

**Now.** The runner gives no money limit to a role call: `budgetUsd: null` (`src/roles/call-role.ts:40`). The adapter of
Claude Code can pass one (`--max-budget-usd`, `src/adapters/claude/args.ts:108`), but nobody fills it. A run is bounded
by attempts (2 or 3 per workflow), 2 calls per step, turns and minutes per call, and 1 fix per story; none of these is in
dollars. The journal records `cost` and `tokens` per step (`src/journal/journal.ts:38,42`), but `stats --csv` writes no
tokens (`src/journal/stats-csv.ts:9`).

**After.** `workflows.json` holds a `limitUsd` per workflow, and `story.json` holds one for a whole story. Before each role
call the runner sums what the run spent and starts the call only when money is left. It gives the call what is left, and
Claude Code ends the call at that sum. At the limit the run stops with the new stop `cost-limit`. A human goes on with
`agent-stack resume <run-id> --more-usd <n>`. A story checks its own limit before it starts each run. `stats --csv` gets
four token columns.

Release 0.7.3 (the story `driverout1`) removed the old driver `src/run/` and moved its shared files. The paths and line
numbers here are those of 0.7.4.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | The limits are data in the switchboard; only a human changes them |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | A story is a list of usual runs; `resume` answers a money stop of each run |

No new ADR. Decided here, each with its reason:

- **The unit is the dollar by the list price.** Facts measured by the operator on 21/12/2026 (not checked by this spec):
  the call record of Claude Code says `"costBasis": "list"`, and one call recomputed from its four token counts gave the
  same number to 7 digits. Under a subscription nobody is billed this sum. The Owner decided: the limit and the metrics use
  this dollar, named "computed price, not a bill"; the raw tokens are stored too.
- **No key means no limit, and one line of `agent-stack switchboard`.** A default in the code would be a second source of
  the number (ADR 0020). A switchboard of 0.7.2 then works as before. `generate` and `init` write the defaults; `update`
  changes no file of an existing switchboard except `schema/` (story1 AC-4).
- **The limit is insurance for the rare case.** The old driver's limit stopped 0 of 287 runs. Past cost
  (`docs/metrics/runs.csv`, old driver): task median $0.96, 4 of 256 above $5, max $11.61; story median $15.47, 0 of 26
  above $40, max $31.74; plan median $5.75, 1 of 5 above $10. Runner (`agent-stack stats`, 6 runs): task $1.01 a run,
  plan $1.75, spec $1.43, docs $0.28.
- **The story limit is checked only between runs.** A role call sees only the limit of its run. So a story may pass its
  limit by at most the limit of one run, and a stop of a run is always answered at the run. A human raises the story limit
  by editing `limitUsd` in `story.json`. This is the smallest rule that never leaves a story unable to go on.
- **Added money lives in `.agents/accepted/`, not in the state of a run.** A decision of a human never comes from the state
  (GLOSSARY, **State of a run**); roles cannot write `.agents/accepted/` (`templates/claude/hooks/guard-file.sh:78-81`).
- **A call that Claude Code ended at the limit is not made again.** Today a call that is not `ok` gets a second call
  (`src/roles/call-role.ts:155-158`); `error_max_budget_usd` is the kind `budget` (`src/adapters/claude/call-result.ts:64`).
- **A run forgotten by `--from` no longer counts for its story.** `--from` drops such runs from the story state
  (`src/commands/story.ts:226`); it is the human's choice to start again. AC-14 proves it.
- **`--more-usd` has no upper bound.** Only a human at a terminal gives it and sees the number; a bound in the code would be
  a second limit with no source.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, workflow, runner, step, role, story (runner), story state,
state of a run, switchboard, resume, acceptance mark.

- **Computed price** (local): tokens × the public list price, as Claude Code reports it in `total_cost_usd`. Not a bill.
- **Added money** (local): the sum of each `--more-usd <n>` a human gave for one run.
- **Cost limit** (local): for a run, `limitUsd` of its workflow plus the added money of the run; for a story, `limitUsd` of
  `story.json`.
- **Journal** (local): `.claude/tmp/workflow-runs/<run-id>/journal.jsonl`, one line per step and one per answer.
- **Unknown-cost step** (local): a role step whose `cost` or `calls` is null (`src/journal/journal.ts:63`): a killed call,
  a call with no result, or a step that threw after its call. A call of the step at work with no cost counts the same way.
- **Spend** (local): of a run, the sum of `cost` of the role steps in its journal, plus the cost of the calls of the step at
  work, plus the counted cost of each unknown-cost step or call (AC-12). Of a story, the sum of the spends of the runs that
  the story state lists.
- **Money unit** (local): one hundredth of a cent ($0.0001). Each cost is rounded to the nearest whole unit; sums and
  comparisons use whole units, so $0.01 left is exactly 100 units. Texts show dollars with 2 decimals.
- **Remainder** (local): cost limit − spend, in money units.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| run at work, remainder ≥ 100 units | a role call is next | call at work with `--max-budget-usd <remainder>` | AC-2, AC-3 |
| run at work, remainder < 100 units | the first call of a step is next | stopped `cost-limit`, no call, no step line | AC-2, AC-5 |
| call at work | Claude Code ends it at the limit | stopped `cost-limit`, step line, edits kept | AC-4, AC-5 |
| first call of a step ended | the check before the second call fails | stopped `cost-limit`, step line, edits kept | AC-4, AC-5 |
| run at work, any remainder | a step with no role is next | the step runs | AC-2 |
| stopped `cost-limit` | `resume --more-usd <n>` by a human | at work at the step that stopped | AC-6 |
| stopped `cost-limit` | `resume` refused | stopped `cost-limit`, nothing written | AC-10 |
| story between runs, story remainder < 100 units | next run is due | story stop, exit 3, no run | AC-14 |
| run of a story stopped `cost-limit` | the story ends its call | story stop, exit 3 | AC-15 |

## Contract

`workflows.json` and `story.json` (the default values are the answer of Open question 1):

```json
{ "task": { "attempts": 2, "limitUsd": 5, "steps": [ ... ] } }
```

```json
{ "after": ["plan"], "atEnd": ["test"], "end": "story-end", "fix": "task", "fixes": 1, "limitUsd": 40 }
```

| Key | Required | Meaning |
| --- | --- | --- |
| `limitUsd` of a workflow | no | the cost limit of one run of it, in dollars of computed price; a number, 0.01 or more |
| `limitUsd` of `story.json` | no | the cost limit of all runs of one story together; a number, 0.01 or more |

**Command:**

```text
agent-stack resume <run-id> --more-usd <n>
```

`n` is a plain decimal number above 0 with at most 2 decimals: `2`, `2.5` and `0.50` are accepted; `.5`, `05`, `5.`,
`1e3`, `-1`, `0` and `0.00` are refused. A human at a terminal gives it. It may come with `--comment`; by itself it gives
no new attempts.

**Output of a run stop** (the words are fixed; the numbers are one example):

```text
stop: cost-limit
reason: the run spent $5.12 of its limit $5.00 (computed price, not a bill); the step "review" did not start
next: agent-stack resume r-20261222-101500 --more-usd <n>
journal: .claude/tmp/workflow-runs/r-20261222-101500/journal.jsonl
```

Other ends of `reason`: `; Claude Code ended the call of the step "code" at the limit`; `; the second call of the step
"code" did not start`. With unknown-cost steps the sum reads `at least $5.12 (2 steps of unknown cost counted as $1.40
each)`.

**Answer line of the journal** for this stop adds three keys to the usual ones: `"spentUsd": 5.12, "limitUsd": 5,
"unknownCostSteps": 0`.

**Fixed refusal texts of `resume`:**

```text
--more-usd needs a number above 0 with at most 2 decimals, such as 2 or 2.50
--more-usd needs a run that is at its money limit; this run has $<r> left
--more-usd <n> is not enough: the run spent $<s> of its limit $<l>; give at least --more-usd <m>
the run stopped at its money limit ($<s> of $<l>); go on with: agent-stack resume <run-id> --more-usd <n>
```

The refusal outside a terminal is the line of `--allow-test` and `--accept-norm` (`src/runner/resume-checks.ts:102-107`),
with `--more-usd` added to the names.

**Added money file:** `.agents/accepted/<run-id>.usd.json`:
`{ "version": 1, "run": "<run-id>", "added": [{ "usd": 3, "time": "<ISO time>" }] }`.

**Story stop at its limit:**

```text
story stop: the story spent $40.31 of its limit $40.00 (computed price, not a bill); no run was started
next: raise "limitUsd" in .agents/switchboard/story.json, then: agent-stack story <plan-run-id>
```

**`stats --csv` header:**
`run,workflow,end,stops,work_seconds,wait_seconds,cost_usd,unknown_cost_steps,commits,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens`.
The four names are those of `docs/metrics/steps.csv`.

**The new stop name `cost-limit`** goes last in `STOP_NAMES` (`src/switchboard/words.ts:4`), with a text in `STOP_TEXTS`
(`words.ts:9`): `the money limit of the run is reached; a human adds money`. The diagram lists it by itself
(`src/switchboard/diagram.ts:53`). The copy of the list in `scripts/eval/runner.mjs:8` gains it too; the test
`tests/eval/runner-tasks.test.ts:52` compares both lists.

## Constraints

- **Must not:** add a dependency; add an environment variable that turns off a limit; change `scripts/release-check.mjs`
  and its `--limit-usd`; change a role, `roles.json` or the review step; write `.agents/switchboard/`, `.claude/gates.json`,
  settings or hooks of this repository. Check: review; `git diff --stat` names none of these paths.
- **The switchboard of this repository gets its limits after the release 0.7.4 (the Owner, 2026-12-23).** The published
  runner 0.7.3, which builds 0.7.4, refuses the unknown key `limitUsd`. So the default files of
  `templates/switchboard/default/` get the limits now, and the Owner adds them to `.agents/switchboard/` after the
  release. Until then `tests/claude/switchboard-default.test.ts` leaves out two things on both sides: the key `limitUsd`
  of a workflow, and the name `test` in the checks step of `task`, which the Owner sets there by hand (`ec3a0530`).
- **Old tests that change, and nothing else in `tests/`:**
  - `tests/journal/runstats1-csv.test.ts`: the header and each expected CSV line gain the four token cells.
  - `tests/switchboard/switchboard.test.ts:12` and `:181`: the expected lines gain the one warning line of AC-9 for
    `task`. If the builder finds another test that compares the whole output of `agent-stack switchboard` for a board with
    no `limitUsd`, it gains the same line and the plan names it.
  - Allowed by the Owner on 2026-12-23 (`--allow-test`, run `r-20261223-022715`): `tests/claude/switchboard-default.test.ts`
    (the two things above); `tests/switchboard/story.test.ts` (the default story has `limitUsd` 40);
    `tests/journal/runstats1-edges.test.ts` (two expected CSV lines gain the four token cells).
  - Unchanged: `tests/runner/cycle-fixtures.ts:35-37` (a run with no limit prints nothing new),
    `tests/switchboard/diagram.test.ts:64` (it checks the
    start of the list), `tests/eval/runner-tasks.test.ts:52`.
- **Must keep:** `start`, `resume` and `story` behave as in 0.7.2 for a switchboard with no `limitUsd`; journals of 0.7.2
  are read; the first nine CSV columns keep their names and order; `--comment`, `--allow-test` and `--accept-norm` keep
  their rules. Check: the unchanged tests above; review of the diff of `tests/`.
- **Each switch has one name and one behaviour:** `--more-usd` only adds money to one run.
- **When goals conflict:** the runner spends nothing past the limit > no work is lost (edits stay) > the numbers are right >
  speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN a workflow or `story.json` has `limitUsd`, THE SYSTEM SHALL accept it in the schema and the shape check, and `generate` and `init` SHALL write the default limits of Open question 1 into the default `workflows.json` and `story.json` (ADR-0020).
- **AC-2:** WHEN a role call is about to start, THE SYSTEM SHALL compute the spend and the remainder of the run in money units and start the call only when the remainder is 100 units or more; before the first call of a step it SHALL else start no call, write no step line, stop the run with `cost-limit` and keep the state at that step. A step with no role (commands, the commit) runs whatever the spend.
- **AC-3:** WHEN THE SYSTEM starts a role call of a run with a cost limit, it SHALL pass `--max-budget-usd <remainder>` in dollars (at most 4 decimals) to Claude Code; for a run with no cost limit it SHALL pass no such argument, as today.
- **AC-4:** WHEN Claude Code ends a call at the limit (result `subtype` `error_max_budget_usd`), or the check of AC-2 fails before the second call of a step, THE SYSTEM SHALL make no further call, write the step line with the cost and tokens of the calls made, leave the edits of the role in the work tree, judge them by the rules of writes (a stop of those rules wins), and else end the step with outcome `cost-limit` and stop the run with `cost-limit` (partner of AC-3).
- **AC-5:** WHEN a run stops with `cost-limit`, THE SYSTEM SHALL print the lines of the Contract, write the answer line with `spentUsd`, `limitUsd` and `unknownCostSteps`, exit 3, and `agent-stack stats` SHALL count the stop by its name `cost-limit`.
- **AC-6:** WHEN a human at a terminal runs `agent-stack resume <run-id> --more-usd <n>`, THE SYSTEM SHALL add `n` to the added money file of the run before it reads the rule files, then go on at the step that stopped, with no new attempts unless `--comment` is given. Each later `--more-usd` adds to the earlier sum.
- **AC-7:** WHEN `agent-stack stats --csv <file>` writes a run, THE SYSTEM SHALL write the four token columns of the Contract: the sums of `tokens` of its role steps; `0` for a run with no role step; `unknown` in all four when any role step of the run has no `tokens`.

### Unhappy path

- **AC-8:** IF `limitUsd` is not a number, or is below 0.01 (0 or negative included), THEN THE SYSTEM SHALL name it in one mistake line `<file>: <workflow>.limitUsd: must be a number` or `... must be 0.01 or more` (`limitUsd: ...` for `story.json`), and `start`, `resume` and `story` SHALL be refused as for each mistake of the switchboard (partner of AC-1).
- **AC-9:** IF a workflow or `story.json` has no `limitUsd`, THEN THE SYSTEM SHALL set no cost limit for it, and `agent-stack switchboard` SHALL print one line `warning: <file>: no limitUsd in <names>: the runner sets no money limit for them; add "limitUsd": <dollars>` for the workflows, and one such line for `story.json` (partner of AC-1).
- **AC-10:** IF `resume` gets `--more-usd` from inside Claude Code or a run, with no terminal, with a value not of the Contract form, while the added money file cannot be read, while the run has 100 units or more left, or with an `n` that still leaves less than 100 units; or IF a run stopped with `cost-limit` gets a `resume` with no `--more-usd` while it has less than 100 units left (also when a human lowered `limitUsd` below the spend), THEN THE SYSTEM SHALL refuse with the fixed texts of the Contract, one line per reason, write nothing and make no call (partner of AC-6).
- **AC-11:** IF the added money file of a run is there but cannot be read or has not the shape of the Contract when a role call is checked, THEN THE SYSTEM SHALL stop the run with `cost-limit`, name the file and say to repair or remove it; it never reads such a file as 0 added (partner of AC-2).
- **AC-12:** IF the spend has unknown-cost steps or calls (also a first call of the step at work with no cost), THEN THE SYSTEM SHALL count each one as the highest known cost of a role step of the same run, or, when no role step of the run has a known cost, as `limitUsd` of the workflow without the added money; never as 0. The `reason` says `at least` and how each was counted (partner of AC-2).
- **AC-13:** IF a step line has no `tokens` key, or a value that is not null or four whole numbers of 0 or more, THEN THE SYSTEM SHALL still read the line (its cost, seconds and stop count as before, no `skipped line`) and treat its tokens as unknown (partner of AC-7).

### Edge cases

- **AC-14:** IF a story is about to start a run (a task, an end run or a fix run) and the spend of the runs that its story state lists leaves less than 100 units of the limit of `story.json`, THEN THE SYSTEM SHALL start no run, print the story stop of the Contract and exit 3. A run that `--from` forgot is not in the story state and does not count.
- **AC-15:** WHEN a run of a story stops with `cost-limit`, THE SYSTEM SHALL end the story with exit 3 and print the stop lines of the run: for a task or a fix run as story1 AC-16 does, then `next: agent-stack resume <run-id> --more-usd <n>`; for an end run as story1 AC-27 does (no fix run follows), then `next: agent-stack resume <end-run-id> --more-usd <n>, then agent-stack story <plan-run-id>`.

## Non-functional requirements

- The check before a role call adds at most 200 ms for a run of 40 step lines; the check of a story adds at most 200 ms
  for 30 runs of 20 step lines each, on the development laptop.
- Numbers: a call starts only with 100 money units ($0.01) or more left; costs are counted in whole money units.
- Not checked: how far Claude Code lets one call go past `--max-budget-usd` (it may check only between turns). The spend may
  pass the limit by that much. A story may pass its limit by at most one run's limit (Decisions).
- Not checked: that a role cannot write the journal where the sandbox is off; the gap is the same as for the state of a run.

## Out of scope

- A limit for a whole night or a queue: no queue exists.
- The quota of a subscription; a line "it would cost this on one senior model" (the Owner decided not to build it).
- Any change of roles, of `roles.json` or of the review step; `scripts/release-check.mjs`.
- `agent-stack stats` on the screen: it stays as it is, apart from the new stop name.
- `agent-stack metrics` and `docs/metrics/*.csv`: they already have token columns.
- Added money for a story, and a switch of `story` for it: a human edits `limitUsd` in `story.json`.
- A per-run warning for a workflow with no `limitUsd`, and a warning for a story limit below a run limit.
- The money fuse of the old driver (`src/run/blocks/role/call-limits.ts`): release 0.7.3 (`driverout1`) removed it with
  `src/run/`.

## Open questions

None is open: the Owner accepted this spec on 2026-12-22 with the recommended answers below. The Owner named the limits
of a task ($5), of a spec and a plan ($10) and of a story ($40); the other three were accepted with the spec.

1. **Default limits that `generate` writes.** Recommended: task $5, docs $2, spec $10, plan $10, epic $10, story $40, and
   `story-end` $5. The value for `story-end` is a guess: no measured cost of an end run exists.
2. **An unknown-cost step or call.** Recommended: the rule of AC-12. Why: a killed call may have run 30 minutes; counting it
   as 0 hides the case the limit is for. Cost: a run whose only role call was killed (also by Ctrl-C) needs `--more-usd` to
   go on; the added money is not eaten by the count, because it uses `limitUsd` without it.
3. **A switchboard with no `limitUsd`.** Recommended: no limit and one line of `agent-stack switchboard` (AC-9). The other
   way, a default in the code, is a second source of the number.
4. **The name of the switch.** Recommended: `--more-usd <n>` on `resume`.

## Documents

- `README.md`, section of the runner: the key `limitUsd` in the tables of `workflows.json` and `story.json`, with the defaults;
  the dollar is a computed price by the list price, not a bill; no key means no limit; the stop `cost-limit` and how to go on
  with `resume --more-usd <n>`; the story checks its limit only between runs, and a human raises it in `story.json`; the
  four token columns of `--csv` and `unknown`.
- `CHANGELOG.md`, entry 0.7.4: the cost limit, the stop `cost-limit`, `--more-usd`, the token columns of `stats --csv`.
- `docs/GLOSSARY.md`: entries **Cost limit** and **Computed price**; at **Resume** the switch `--more-usd`; at
  **Story (runner)** its cost limit.

## How to verify

```bash
pnpm typecheck
pnpm vitest run tests/runner/limit1-*.test.ts tests/journal/limit1-*.test.ts tests/switchboard/limit1-*.test.ts
pnpm vitest run tests/journal/runstats1-csv.test.ts tests/switchboard/switchboard.test.ts tests/eval/runner-tasks.test.ts
.claude/bin/trace limit1
```

Each test is named `limit1 AC-<n>: ...`. Tests use a fake claude (`AGENT_STACK_CLAUDE`) that reports a cost and
`error_max_budget_usd`. The test of AC-14 makes a story state with a run forgotten by `--from` and shows that its cost does
not count. Full test groups run only on CI. Live, once, in the Owner's terminal: a throwaway project with
`"limitUsd": 0.05` for `task`; `agent-stack start task "<text>"` stops with `cost-limit`; `agent-stack resume <id>
--more-usd 2` ends `done`.

## Changes

- 2026-12-22: after the independent review. The unknown-cost count uses `limitUsd` without the added money; a failed check
  before the second call writes the step line; the story limit is checked only between runs, with no story money file and
  no `story --more-usd`; no per-run warning; money in whole units of $0.0001; the order of the build and the old tests that
  change are named; criteria for an unreadable added money file, a plain `resume`, an end run at the limit and `--from`.
- 2026-12-22: the Owner accepted the spec; the default limits are decided (Open question 1).
- 2026-12-22: the Owner moved the build of this spec from 0.7.3 to 0.7.4. Until then a run has no money limit.
- 2026-12-23: paths and line numbers brought up to date with 0.7.4, after release 0.7.3 removed `src/run/`; no criterion,
  decision, number of the Contract, output text or answer changed.
- 2026-12-23: decisions of the Owner during the build: the limits of `.agents/switchboard/` come after the release 0.7.4,
  and three more old tests may change. After the end review: a journal that exists but cannot be read stops the story, no
  run starts, and the second line is `next: repair the file <file>, then: agent-stack story <plan-run-id>`.
