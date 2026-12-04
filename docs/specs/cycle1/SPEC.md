---
stage: cycle1
---

# One task cycle: shared attempts, review by risk then size, dry verify, final review before gate:accept

## Purpose

Goal (the task, verbatim, first sentence): "Implement docs/adr/0014-one-task-cycle.md: one task cycle with one set of
rules for a task and a sub-task."

After this stage the driver runs a task (`run quick`) and a sub-task (`run story`) through one task cycle with one set
of rules from `gates.json → run`: the same number of attempts, the same review rule (by risk, then by size) and the
same dry verify. A mode gives the cycle only the work. Before gate:accept of a story, the driver reviews every
sub-task the cycle did not review; a finding becomes a fix task F*k*.

Why: a fix to one set of rules had to be made twice, and review by size missed 2 of the 5 red CI runs of 2026-12-04
(small diffs in a shell script). Facts: [ADR-0014](../../adr/0014-one-task-cycle.md).

What exists: the shared steps `steps-implement.ts`, `steps-check.ts`, `task-core.ts`; the per-mode rules in
`ModeSteps` (`maxAttempts`, `needsReview`, `startCheck`, `checkItems`); the start check (v04 AC-63); fix tasks F*k*
(v04 AC-22, measure2 AC-4); gate:measure (measure2); listed changes (Q1); `isCheckConfig` (v04 AC-66).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0014](../../adr/0014-one-task-cycle.md) | 2026-12-04 | One cycle, attempts 2, review by risk then size, dry verify, final review before gate:accept |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, decides when to review and counts the attempts |

The human decided these in the grill:

- D1: final review is a new step `final-review` (in `StepKind`, the transition table and `CALL_STEPS`). It comes after
  the last commit and before gate:measure: `commit committed-last → final-review → gate:measure`. With a finding it
  goes to `implement:F<k>`, so a fix task F*k* passes the final check and the measurements too. gate:accept does not
  change.
- D2: final review runs only in task mode (a story, and clarify's size task). Quick mode keeps review by risk then
  size and has no final review: a final review would add a call (about $0.3, 30 s) to almost every small quick run.
- D3: each round of final review looks only at the tasks with `reviewed` false. At most 2 rounds in a row; a third
  round stops at gate:limit with the reason `review-loop`. The fuse (calls) stays the second guard.
- D4: a final review finding is only a blocking one: spec fail, quality fail, a critical finding. All blocking findings
  of a round go into one fix task F*k*, listed per task (`<id>: <text> (<file>:<line>)`). Warnings, suggestions, spec
  `unclear` and `verifyProves` false go to the task's notes on the gate:accept card: each task's verify already passed.
- D5: `checkItems` leaves `ModeSteps`. The mode gives the check command through a new `TaskInfo.checkCmd`; the cycle
  adds the test files and lint. `TaskInfo.verify` (the plan's verify text for review and implement) stays as it is.
- D6: this spec replaces criteria of closed specs. Each spec below gets one "## Changes" line that names these
  criteria and this spec (m10); its criteria text is not edited:
  - v04: AC-20 (review always), AC-25 (review only by size in quick mode), AC-33 (3 attempts in task mode), AC-46 (an
    empty diff reviewed in task mode), AC-63 (the start check only for a plan task).
  - measure2: AC-1 ("the last task committed or deferred → gate:measure": now through `final-review`, AC-7, AC-15);
    AC-4 and A2 (F*k* maps to the k-th human gate record: now only F*k* without `fixText` map, AC-15).
  - replan1: AC-6 sub-point ("with none, gate:measure follows": now through `final-review`, AC-7).
  - defer1: AC-3 ("green goes on to review and commit"): after `e <command>` the review follows AC-3..AC-5 like any
    checks. In task mode a task committed without review is covered by the final review, whose prompt names the
    replaced verify (`verifyChanges`) as the cycle's review prompt does.

The author decided these; the human sees them here:

- A1: the round count of D3 restarts when the human makes a fix task (gate:measure `f`, gate:accept `r`). Otherwise
  the second human reject of a story would stop at gate:limit at once.
- A2: `r` at the D3 stop allows one more round; `v`, `d` and `e` are not offered there, because no task is stopped.
- A3: the final review answers with one verdict per task (Contract). An output that misses a reviewed task or names
  another task is invalid output, handled as any invalid role output.

### Minor decisions

- m1: new keys `run.attempts` (whole number ≥ 1, default 2) and `run.reviewPaths` (array of globs);
  `quickReviewLines` keeps its name and default 120. Both keys are in `templates/claude/gates.schema.json`,
  `src/claude/gates.ts` and `DEFAULTS` in `src/run/config.ts`; a bad value is a `RunError`.
- m2: (overridden) the default `reviewPaths` is `bin/*`, `*/bin/*`, `hooks/*`, `*/hooks/*`, `*.sh`,
  `templates/claude/*`, `.github/*`. Reason: `globMatch` uses bash `case` rules (`*` crosses `/`), so `**/bin/**`
  would miss a root `bin/` file. The intent is the same. Check configs come from `isCheckConfig`, not from this list.
- m3: review by risk reads the diff's paths. `RISK_WORDS` / `isRisky` (words in the task text) stay only for the risky
  route and do not decide a review.
- m4: `RunTask.reviewed?: boolean`; a run file without it means reviewed, so a resumed 0.6.8 run gets no final review.
- m5: final review skips a task with commit `"empty"`, a deferred task and a task without a commit.
- m6: the final review diff is each task's `taskBase..commit`, one after another, each under the task's id and its
  criteria, each cut at 20 000 characters with a cut mark. One call of the review role, with its own prompt.
- m7: the text of a final review fix task is in the task (`RunTask.fixText`), not in `run.gates`.
- m8: a run in flight with `attempts` 3 (above the new limit 2) goes to gate:limit `attempts` at its next failure; the
  card shows "attempts 3 of 2".
- m9: a listed change always leads to review; an empty diff with no review path is not reviewed (sub-task too).
- m10: GLOSSARY: "Task cycle" loses "Today: split …", "Attempt" says 2 from `run.attempts`, "Final review" is new.
  The plan lists the tests that pin 3 attempts or "review always" (engine-task, engine-plan-resume, engine-quick).

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): task cycle, sub-task, task, story, attempt, verify, listed
change, deferred task, limit gate, measure gate, fuse, route, mode, run file, final review.

- **Review path** (local): a path of the task diff that matches a glob of `run.reviewPaths` or is a check config
  (`isCheckConfig`).
- **Round** (local): one final review call and what follows from it.

## Model and state transitions

New and changed rows; every other row of `src/run/engine/transitions.ts` stays.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| checks:X | green, a review path, a listed change, or diff lines > `quickReviewLines` | review:X | AC-3, AC-5 |
| checks:X | green, none of these | commit:X | AC-5, AC-6 |
| commit:X | `committed-last` | final-review | AC-7 |
| gate:limit | `deferred-last` | final-review | AC-7 |
| final-review | `reviewed` (no blocking finding, nothing to review, or quick mode) | gate:measure | AC-8, AC-15 |
| final-review | `finding` (a new F*k*) | implement:F*k* | AC-9 |
| final-review | `limit` (a third round in a row) | gate:limit (`review-loop`) | AC-10 |
| final-review | `fuse` | gate:limit (`fuse`) | AC-11 |
| gate:limit (returnTo final-review) | `resume` | final-review | AC-10, AC-11 |

## Contract

`gates.json → run`, two new keys (schema, generated defaults, `RunConfig`):

```json
{ "run": { "attempts": 2, "reviewPaths": ["bin/*", "*/bin/*", "hooks/*", "*/hooks/*", "*.sh", "templates/claude/*", ".github/*"] } }
```

`ModeSteps` keeps only `handlers`, `start`, `taskInfo`, `firstTask`, `nextTaskAfter`, `finalCheck`. It has no
`maxAttempts`, `needsReview`, `startCheck` or `checkItems`. `TaskInfo` gets `checkCmd: string`:

| Task | `checkCmd` |
| --- | --- |
| Q1, a quick F*k* | `commands.test` |
| a sub-task `T…` | `.claude/bin/verify <id>` |
| a task-mode F*k* | the verify of every task that is not deferred, as today (defer1 AC-2); `""` when all are deferred |

Run file (all optional, so an older file stays valid):

- `RunTask.reviewed?: boolean` — true when the cycle's review passed before the commit, or a final review round
  covered the task; false when the cycle committed without a review. Absent means reviewed.
- `RunTask.fixText?: string` — the findings of a final review fix task F*k*.
- `RunFile.finalReviewRounds?: number` — final review rounds in a row since the last human fix task; absent means 0.

The final review output (the review role's structured output for this prompt):

```json
{ "tasks": [{ "id": "T2", "spec": "pass|fail|unclear", "quality": "pass|fail", "verifyProves": true,
  "findings": [{ "severity": "critical|warning|suggestion", "text": "…", "file": "src/a.ts", "line": 12 }] }] }
```

The F*k* text, one line per blocking item: `T2: quality fail`, `T3: critical: <text> (src/a.ts:12)`.

## Constraints

- **Must not:** add a dependency, a role, a new limit reason or a new gate. The final review uses the review role,
  its routing and the `code-reviewer` agent's rules (one source of rules). Check: review of the diff; `pnpm typecheck`.
- **Must keep:** an old `gates.json` (no new keys) and an old run file run and resume; `quickReviewLines` keeps its
  name; gate:accept and its answers do not change; `fixComment` stays the source of a human fix task's text. Check:
  `pnpm test` (AC-12, AC-13, AC-14).
- **Must keep:** the cycle lives in `src/run/engine/cycle/` (implement, checks, review, commit, retry); mode files do
  not decide attempts, review or the dry verify. Check: `grep -nE "maxAttempts|needsReview|startCheck|checkItems"
  src/run/engine/steps-*.ts src/run/engine/context.ts` prints nothing.
- **When goals conflict:** nothing reaches gate:accept of a story unreviewed > fewer model calls > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN a task's implement returns DONE, THE SYSTEM SHALL run, in this order, the test files the task added
  or changed (`commands.testFile`), the task's `checkCmd`, and lint, in both modes (ADR-0014).
  - An empty `checkCmd` is a skipped entry, as an empty command is today.
- **AC-2:** WHEN a task's first attempt starts and its `TaskInfo.verify` is not empty, THE SYSTEM SHALL run
  `.claude/bin/verify --dry <id>` once before the implement call, in both modes; green there adds the start note of
  v04 AC-63 (ADR-0014).
  - Q1 and every F*k* have an empty `verify`, so no dry verify runs for them.
- **AC-3:** WHEN the checks are green and the task diff (tracked and untracked, without `.claude/tmp/`) has a review
  path, THE SYSTEM SHALL run the review before the commit, whatever the diff size, in both modes (ADR-0014).
  - Example: a 3-line change of `templates/claude/bin/verify` in a quick run is reviewed.
  - A task with a listed change is reviewed too, whatever its paths (Q1 rule, unchanged).
- **AC-5:** WHEN the checks are green, the diff has no review path and no listed change, THE SYSTEM SHALL review only
  when the diff lines are above `run.quickReviewLines`, in both modes; otherwise it commits with no review and sets
  `reviewed` false (ADR-0014).
  - An empty diff (0 lines) is not reviewed: commit `"empty"`, in task mode too.
  - Words in the task text (`isRisky`) change only the route, never this decision.
- **AC-6:** WHEN the review passes and the commit follows, THE SYSTEM SHALL set the task's `reviewed` true.
- **AC-7:** WHILE the run is in task mode, WHEN the last commit is made (`committed-last`) or the last task is deferred
  (`deferred-last`), THE SYSTEM SHALL go to `final-review` and make one review call over every task with `reviewed`
  false, a commit sha (not `"empty"`, not null) and no deferral (ADR-0014).
  - The prompt holds each task's diff `taskBase..commit`, in plan order, under its id and criteria; each is cut at
    20 000 characters with a cut mark. The stage's spec file is left out, as in the cycle's review.
- **AC-8:** WHEN the final review has no blocking item, THE SYSTEM SHALL set `reviewed` true on each task it covered,
  add its warnings, suggestions, `unclear` spec verdicts and `verifyProves` false to that task's notes (prefix
  `final review`), and go to gate:measure.
- **AC-9:** WHEN the final review has a blocking item (spec fail, quality fail, a critical finding), THE SYSTEM SHALL
  set `reviewed` true on each task it covered, add one fix task F*k* whose `fixText` lists every blocking item per task,
  and go to `implement:F<k>` (ADR-0014).
  - F*k* runs the same cycle: its checks are the verify of every task that is not deferred plus lint; its review
    follows AC-3..AC-5. After its commit the run goes to `final-review` again.
  - The final review makes no gate record: `run.gates` keeps only human and operator answers.

### Unhappy path

- **AC-4:** IF the dry verify times out, THEN THE SYSTEM SHALL exit 1 as v04 AC-60 does, with no attempt counted and
  `taskBase` still null, so a resume runs it again; IF the allow list refuses it, THEN THE SYSTEM SHALL stop at
  gate:limit `refused-command` (allow1 AC-10) (partner of AC-2).
- **AC-10:** IF a third final review round in a row has tasks to review, THEN THE SYSTEM SHALL make no call and stop
  at gate:limit with reason `review-loop` and `returnTo` `final-review` (partner of AC-9).
  - The card names the tasks with `reviewed` false and shows the last F*k*'s `fixText`. It offers `r` (one more
    round) and `c`; `v`, `d` and `e` are not offered.
  - A human fix task (gate:measure `f`, gate:accept `r`) sets the round count to 0.
- **AC-11:** IF the fuse is reached before the final review call, THEN THE SYSTEM SHALL stop at gate:limit with reason
  `fuse` and `returnTo` `final-review`; IF the output misses a covered task or names another one, THEN THE SYSTEM SHALL
  treat it as invalid role output (partner of AC-7).
- **AC-12:** IF a check is red, the review blocks, or the commit is refused, THEN THE SYSTEM SHALL count a new attempt
  while `attempts` < `run.attempts`, else stop at gate:limit with reason `attempts`, in both modes (partner of AC-1,
  ADR-0014).
  - The gate:limit card says `attempts <n> of <run.attempts>`.
  - The kept route (Q1) does not change: a retry after a human answer keeps its route.
- **AC-13:** IF `run.attempts` is not a whole number ≥ 1, or `run.reviewPaths` is not an array of strings, THEN THE
  SYSTEM SHALL refuse the run with a `RunError` (exit 1) that names the key and the value (partner of AC-3, AC-12).

### Edge cases

- **AC-14:** WHEN a run file from 0.6.8 is resumed, THE SYSTEM SHALL read a task without `reviewed` as reviewed and a
  run without `finalReviewRounds` as 0; a task with `attempts` above `run.attempts` stops at gate:limit `attempts` at
  its next failure, and the card says, for example, `attempts 3 of 2`.
- **AC-15:** WHILE the run is in quick mode, or WHEN no task is left to review, THE SYSTEM SHALL leave `final-review`
  for gate:measure with no call (event `reviewed`).
  - A human fix task's text stays the human's: `fixComment` maps a human F*k* to its gate record also when final
    review fix tasks came before it (example: F1 from final review, F2 from gate:accept `r ok`; F2's text is `ok`).
    A final review F*k* takes its text from `fixText`.

## Non-functional requirements

- Final review: at most 2 review calls in a row without a human answer (AC-10).
- Final review prompt: at most 20 000 characters of diff per task, plus a cut mark (AC-7).
- The review decision (AC-3..AC-5) makes no model call and reads the diff with at most 2 git commands per task.

## Out of scope

- A final review in quick mode (D2).
- A rename of `quickReviewLines`, of `run quick` / `run story`, or of the code's "task" for a sub-task.
- A change to `RISK_WORDS`, the risky route or the routing table.
- Measuring the effect (evals 24/24, `run --stats` before and after): ADR-0014 "How it is measured", after the release.
- A final review of a deferred task's saved patch.

## How to verify

```bash
pnpm typecheck
pnpm test -- -t "cycle1 AC-"
pnpm test
grep -nE "maxAttempts|needsReview|startCheck|checkItems" src/run/engine/steps-*.ts src/run/engine/context.ts  # prints nothing
.claude/bin/trace cycle1
```

## Changes
