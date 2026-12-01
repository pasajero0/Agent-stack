---
stage: measure1
---

# The driver measures the branch before gate:accept

## Purpose

Goal (the task, verbatim, first sentence): "Before gate:accept the driver measures the branch itself, after its final
check, in task and quick mode, and the accept card shows each result as a line."

After this stage, before gate:accept, the driver runs three measurements on the final tree: the full test command
(`commands.test`), `.claude/bin/health` and, in task mode, `.claude/bin/trace <stage>`. If one is red, the run stops
at the new measure gate (`gate:measure`). The human sends the result back as a fix task, or accepts it with a reason.
`.claude/bin/health` stops blocking on old debt: a long file that did not grow is listed, not broken.

Why: the accept card said "green" while tests outside the task verifies were red, and health and trace ran only when
someone remembered them.

What exists: the final check before gate:accept and its a/r answers (v04 AC-21, AC-22, AC-61); the accept card and
its source, which a hand edit changes (v04 AC-68); fix tasks F*k* from a gate:accept reject (v04 AC-22, AC-25);
`.claude/bin/trace --terms` after the spec role, which skips a missing script (v04 AC-59); the timeout stop
(v04 AC-60); the refused-command limit gate (allow1 AC-10); `.claude/bin/health` with `--quick`.

Over budget: about 306 lines (limit 300), because the Contract shows health's rows and its jsonl line in full.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, runs the measurements and judges them by exit code |

The human decided these in the grill:
- Quick mode runs the full test command once more, though Q1 ran it: one rule for both modes, and a fix task or a
  hand edit can change the tree after Q1.
- A missing `.claude/bin/health` or `.claude/bin/trace` is "cannot run", like exit 2: the run stops, never green.
- `health` compares with `base_ref` (`origin/<base>`, else `<base>`) also in spec flow branch, so files changed
  before the run count. The human can accept a file that grew before the run, with a reason.
- "On the base branch" means the merge-base of HEAD and `base_ref`, not the tip of the base branch.
- The driver runs all three measurements, then shows every failure on one card.

The author decided these; the human sees them here:
- D1: a file that was at or under the limit on the merge-base and is over it now is broken too. The task names two
  broken cases (new and over; over on base and grown); this third case keeps "no worse than the base" of the
  glossary's quality gate. Without it a file can grow from 390 to 2000 lines with no stop.
- D2: the stop message for a missing script says `agent-stack update`, as the allow-list start check does for a
  missing `.claude/bin/allowed`. The grill said "generate"; `update` is the command that refreshes the harness of a
  repository that has one.
- D3: `health` with any argument exits 2 with a usage line. `--quick` does not silently do a full run.

### Minor decisions

- m1: the gate is `gate:measure`, card gate `measure`, answers `f <text>`, `a <reason>`, `c`. It is in the gate
  types, CARD_GATES, GATES, the transition table and the loop registry.
- m2: one F*k* sequence: `fixComment` maps F*k* to the k-th record that is a gate:measure `fix` or a gate:accept
  `reject`, in the order of the run file's gates list.
- m3: the reason is trimmed, newlines become spaces, an empty reason is refused and asked again; it is the
  `comment` of the gate:measure record.
- m4: the measurements share the accept source: a resume on the same tree does not run them again; a moved HEAD or
  a hand edit does. An accept with a reason holds only for the source it was given on.
- m5: a measurement that times out stops the run as v04 AC-60 does (`timedOutError`), not red, not green; `next`
  stays, so a resume measures again.
- m6: any non-zero exit of the test command, 2 too, is red. Only `health` and `trace` use exit 2 for "cannot run".
- m7: the card shows the failing tests as the tail of the test output (`CheckRun.tail`); no runner output is parsed.
- m8: a red final check keeps its a/r handling on gate:accept; gate:measure covers only the three measurements.
- m9: renames: git rename detection (`-M`, default similarity) on committed and staged changes; an untracked copy
  counts as a new file.
- m10: each `health.jsonl` line adds `sha`, `run` (null outside the driver) and `overLimit`; `health` prints old
  debt as an `oldDebt` row; the glossary gets "Old debt". README.md, `templates/claude/_normative.md` and
  `docs/specs/drive1/SPEC.md` are not edited in this stage. `--quick` leaves only `templates/claude/bin/health`
  (code and usage comment) and `tests/hooks/health.test.ts`. Before a wording change, search the tests that pin
  the old text.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, run file, gate, gate card, quality gate,
requirement trace, verify, mode, spec flow, allow list, limit gate.

- **Measure gate** — as in the glossary (added in this change).
- **Old debt** — as in the glossary (added in this change).
- **Measurement** (local): one of the three checks the measure gate runs: full tests, health, trace.
- **Measure source** (local): what the measurements ran on, the same value as the accept source of v04 AC-68: the
  HEAD commit, plus a hash of the uncommitted changes outside `.claude/tmp`.
- **Merge-base** (local): `git merge-base HEAD <base_ref>`, the commit where the branch left the base branch.

## Model and state transitions

New fixed step `gate:measure`, in both modes. Changed and new rows:

| `next` | Event | New `next` | Criterion |
| --- | --- | --- | --- |
| commit | committed-last (was: to gate:accept) | gate:measure | AC-1 |
| gate:limit | deferred-last (was: to gate:accept) | gate:measure | AC-1 |
| gate:measure | every measurement green | gate:accept | AC-2 |
| gate:measure | `f <text>` | implement:F*k* | AC-4 |
| gate:measure | `a <reason>` | gate:accept | AC-5 |
| gate:measure | `c` | cancelled | AC-6 |
| gate:measure | refused command | gate:limit (returns to gate:measure) | AC-10 |
| gate:accept | measure source changed, or no measurements kept | gate:measure | AC-9 |

A red measurement does not change `next`: the run waits at gate:measure. "Cannot run" and a timeout exit 1 with
`next` kept (AC-8).

## Contract

**Measurements**, in this order, each through the driver's check runner (`driverCheck`) with `run.checkTimeoutMin`:

| Name | Command | Modes | Red | Cannot run |
| --- | --- | --- | --- | --- |
| tests | `commands.test` | task, quick | exit ≠ 0 | — (empty command: skipped) |
| health | `.claude/bin/health` | task, quick | exit 1 | exit 2, or the script is missing |
| trace | `.claude/bin/trace <stage>` | task | exit 1 | exit 2, or the script is missing |

The final check (v04 AC-61) runs before them, when the mode has one. Only `.claude/bin/…` commands get
`AGENT_STACK_RUN` (v04 AC-89); `commands.test` does not.

**Run file:** new optional field `measures`; an old run file without it stays valid.

```ts
measures?: {
  source: string;                       // the measure source
  final: { cmd: string; exit: number; tail: string } | null;   // the final check, null when none
  results: { name: "tests" | "health" | "trace"; cmd: string; exit: number | null; skipped: boolean; tail: string }[];
}
```

Gate records: `{ gate: "gate:measure", decision: "fix" | "accept" | "cancel", comment: <text> | <reason> | null }`.

**gate:measure card** (`gate: "measure"`): title `Measure: <stage or quick> · <n> red`. One line per measurement,
`<Name>: <cmd> → <exit> green|RED`; under each red one, its output tail (whole, never cut). Prompt "the measurements
failed", answers `f` (fix; a text follows; it becomes a fix task), `a` (accept; a reason follows), `c` (cancel).

**gate:accept card**, new lines after the final check line, one per measurement:

```
Full tests: pnpm test → 0 green
Health: .claude/bin/health → 1 RED
Trace: .claude/bin/trace measure1 → 0 green
Accepted at gate:measure: <reason>          (only after a)
Full tests: skipped (commands.test is empty) (instead of the first line, when empty)
```

**Fix task feedback** (`lastFeedback` of F*k* from `f`): `The human sent the result back at gate:measure: <text>`,
then the red lines and tails of the card.

**`.claude/bin/health`**, usage `.claude/bin/health` (no arguments). Exit 0 within SLOs · 1 an SLO is broken ·
2 cannot run. For each changed code file with *now* lines over `slo.maxFileLines`:

| Lines on the merge-base (*base*) | Status |
| --- | --- |
| none (new file, or no `base_ref`) | broken |
| *base* ≤ limit | broken (D1) |
| *base* > limit and *now* > *base* | broken |
| *base* > limit and *now* ≤ *base* | old debt |

A renamed file reads *base* at its old path. Output rows (the padding is today's `printf` padding and is not
contract: tests match the gaps between fields with `\s+`, as `health.test.ts` does today):

```
  maxFileLines       450    limit 400    BROKEN  src/big.ts
  oldDebt            1      limit —      report  src/legacy.ts
  over limit: src/big.ts base new now 450 limit 400 broken
  over limit: src/legacy.ts base 900 now 880 limit 400 old debt
  over limit: src/b.ts base 300 (src/a.ts) now 420 limit 400 broken
```

`maxFileLines` measures the longest changed code file that is not old debt (0 when none). With a null limit no file
is over it: no `over limit:` lines, `oldDebt` 0. Each `health.jsonl` line adds:

```json
{ "sha": "<HEAD sha, or null with no commit>", "run": "<AGENT_STACK_RUN, or null>",
  "overLimit": [{ "file": "src/big.ts", "base": null, "now": 450, "status": "broken" },
                { "file": "src/legacy.ts", "base": 900, "now": 880, "status": "oldDebt" },
                { "file": "src/b.ts", "base": 300, "now": 420, "status": "broken" }],
  "metrics": { "oldDebt": 1 } }
```

`overLimit[].status` is `broken` or `oldDebt`; `base` is a number or null.

## Constraints

- **Must not:** add a dependency, a new script under `templates/claude/bin/`, or a new run status. Check: review of
  `package.json` and the diff.
- **Must not:** edit `README.md`, `templates/claude/_normative.md` or `docs/specs/drive1/SPEC.md` (m10). Check:
  `git diff --stat <base>` names none of them.
- **Must keep:** `health` and `trace` run on bash 3.2 (no `declare -A`, no `mapfile`). Check: review; the hook tests.
- **Must keep:** an old run file without `measures` loads, and its run reaches gate:accept through gate:measure.
  Check: the run-file tests.
- **Must keep:** the final check's a/r on gate:accept (m8), and the allow-list check before each measurement
  (allow1 AC-10). Check: the existing engine tests stay green.
- **When goals conflict:** never a false green > the human's time > the run's time.

## Acceptance criteria (EARS)

### Driver

#### Happy path

- **AC-1:** WHEN the last task is committed or deferred, THE SYSTEM SHALL set `next` to gate:measure, run the
  final check of the mode (if any), then the test command once, `.claude/bin/health`, and in task mode
  `.claude/bin/trace <stage>`, in this order, on the same tree (ADR-0001).
  - Quick mode runs the test command here, though Q1 ran it.
  - `health` and `trace` get `AGENT_STACK_RUN=<run id>`; the test command does not.
- **AC-2:** WHEN every measurement is green or skipped, THE SYSTEM SHALL go on to gate:accept with no stop, and the
  accept card SHALL show one line per measurement in the Contract form, without running any of them again.
- **AC-3:** WHEN one or more measurements are red, THE SYSTEM SHALL run the rest first, then stop at gate:measure
  with one card that names every red measurement with its output tail:
  - tests: the tail of the test output (m7);
  - health: its rows, with each `over limit:` line (file, *base*, *now*, limit);
  - trace: its output, which names the criteria without tests.
- **AC-4:** WHEN the human answers `f <text>` at gate:measure, THE SYSTEM SHALL record a gate:measure `fix` with the
  text, add fix task F*k* (one sequence with gate:accept rejects, m2) whose feedback is the Contract text, and set
  `next` to implement:F*k*. After F*k* is committed, the run reaches gate:measure again (AC-1).
- **AC-5:** WHEN the human answers `a <reason>` at gate:measure, THE SYSTEM SHALL record a gate:measure `accept`
  with the reason as its comment (trimmed, newlines turned into spaces), go to gate:accept, and show the red lines
  and `Accepted at gate:measure: <reason>` on the accept card.
- **AC-6:** WHEN the human answers `c` at gate:measure, THE SYSTEM SHALL record a gate:measure `cancel` and end the
  run as cancelled (v04 AC-28).

#### Unhappy path

- **AC-7:** IF the reason after `a` is empty or only spaces, THEN THE SYSTEM SHALL refuse it, record nothing and ask
  again (partner of AC-5).
  - `f` with no text asks for the text, as `r` does at gate:accept (partner of AC-4).
  - Any other answer prints `Answer f (fix, then a text), a (accept, then a reason) or c (cancel).` and asks again.
- **AC-8:** IF `.claude/bin/health` or `.claude/bin/trace` exits 2 or is missing, or any measurement times out,
  THEN THE SYSTEM SHALL exit 1 with `next` kept at gate:measure, show no card and record no result as green
  (partner of AC-1).
  - Exit 2: the message names the script and shows its output.
  - Missing: `The harness has no .claude/bin/<name>: run agent-stack update, then commit .claude/.` (D2).
  - Timeout: the v04 AC-60 message (m5).
  - The driver writes no `measures` on such a stop, so a resume runs the final check and all measurements again.
  - "Cannot run" and a timeout win over red: the driver stops at the first one, the measurements after it do not
    run, and no gate:measure card is shown even if an earlier measurement was red (AC-3 holds only when all ran).
- **AC-9:** IF the measure source differs from the kept `measures.source` when gate:measure or gate:accept
  shows its card or takes an answer, THEN THE SYSTEM SHALL run the final check and the measurements again before
  it takes any answer (m4).
  - Same source on a resume: nothing runs again; the kept card is shown.
  - An `--answer` given while the source changed is refused as v04 AC-68 does; nothing is recorded.
  - An accept with a reason does not carry over: a red measurement on the new source stops at gate:measure again.
  - An old run file at gate:accept with no `measures` goes to gate:measure first.

#### Edge cases

- **AC-10:** IF the allow list refuses a measurement command, THEN THE SYSTEM SHALL stop at gate:limit with reason
  `refused-command` (allow1 AC-10), and `r` there SHALL return to gate:measure.
  - An empty `commands.test` is skipped, shown as `Full tests: skipped (commands.test is empty)`, never red.
  - A test command that exits 2 is red, not "cannot run" (m6).

### Health

#### Happy path

- **AC-11:** WHEN `slo.maxFileLines` is a number, THE SYSTEM SHALL judge each changed code file over the limit by
  the table in the Contract, with *base* counted on the merge-base of HEAD and `base_ref`:
  - a new file over the limit is broken, exit 1;
  - an old long file edited without growth is old debt: in the `oldDebt` row, not in the `maxFileLines` value, exit 0;
  - an old long file that grew is broken, exit 1;
  - a file at or under the limit on the merge-base and over it now is broken, exit 1 (D1);
  - a file the branch did not change is not measured (as today).
- **AC-12:** WHEN a changed file is a rename (committed or staged, `git diff -M`), THE SYSTEM SHALL count its
  *base* at the old path and print `base <n> (<old path>)` (m9).
  - An untracked copy of a long file counts as a new file.
- **AC-13:** WHEN `health` finishes with exit 0 or 1, THE SYSTEM SHALL append one `health.jsonl` line with `sha`,
  `run` and `overLimit` as in the Contract, besides today's fields, and `metrics.oldDebt`.

#### Unhappy path

- **AC-14:** IF `health` gets any argument (`--quick` too), or runs outside a git repository, or `base_ref` exists
  but has no merge-base with HEAD, THEN THE SYSTEM SHALL print one line on stderr and exit 2, and append no
  `health.jsonl` line (partner of AC-11, AC-13; D3).
  - The usage comment of `templates/claude/bin/health` has no `--quick`; `tests/hooks/health.test.ts` has no
    `--quick` case.

## Non-functional requirements

- For a set of measurements that all finished, the test command runs at most 1 time per measure source at
  gate:measure (0 when it is empty); resumes and kept cards do not run it again. A stop under AC-8 or AC-10 keeps
  no result, so the next resume runs all of them again. The final check is not counted here.
- `health` runs at most 1 `git show` per changed code file over the limit, and none for files under it.
- Each measurement is bounded by `run.checkTimeoutMin` (default from gates.json); no new timeout setting.

## Out of scope

- Run stats (`run --stats`) do not count gate:measure records yet.
- `newDependencies` keeps reading the tip of `base_ref`; only the file-size rule uses the merge-base.
- The allow-list start check (allow1 AC-7) does not add `.claude/bin/health` or `.claude/bin/trace <stage>`; a
  refusal shows at gate:measure (AC-10).
- No parsing of test runner output (m7); no measurement in chat work without the driver.
- README.md, `_normative.md` and drive1's `health --quick` text: a later release (m10).

## How to verify

```bash
pnpm test -- -t "measure1 AC-"
pnpm test tests/hooks/health.test.ts tests/run/
pnpm typecheck
.claude/bin/trace measure1
```

Tests: `tests/hooks/health.test.ts` runs `health` in temp repos (new file over the limit, old long file edited
without growth, old long file grown, a rename, exit 2). Engine tests with the fake Claude cover both answers of
gate:measure, the accept card lines, AC-8, AC-9, and a red test outside the task verifies (a fixture repo whose
`commands.test` fails while every verify passes).

## Changes
