---
stage: cycle1
---

# One task cycle: shared attempts, review by default with a review skip, review depth, dry verify

## Purpose

Goal (the task, verbatim, first sentence): "Implement docs/adr/0014-one-task-cycle.md: one task cycle with one set of
rules for a task and a sub-task."

After this stage the driver runs a task (`run quick`) and a sub-task (`run story`) through one task cycle with one set
of rules from `gates.json → run`: the same number of attempts, the same review rule and the same dry verify. A mode
gives the cycle only the work. Every task cycle ends with a review, unless the Owner listed the change as safe in
`run.reviewSkip`. A small diff gets a small review on sonnet; any other diff gets a full review on opus.

Why: a fix to one set of rules had to be made twice, and review by size missed 2 of the 5 red CI runs of 2026-12-04
(small diffs in a shell script). Facts: [ADR-0014](../../adr/0014-one-task-cycle.md) and its amendment of 2026-12-04.

What exists: the shared steps `steps-implement.ts`, `steps-check.ts`, `task-core.ts`; the per-mode rules in
`ModeSteps` (`maxAttempts`, `needsReview`, `startCheck`, `checkItems`); the start check (v04 AC-63); listed changes
(Q1); `isCheckConfig` (v04 AC-66); the review call, always on opus (`judgeCall`).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0014](../../adr/0014-one-task-cycle.md) | 2026-12-04 | One cycle, attempts 2, dry verify; amended 2026-12-04: review by default, `run.reviewSkip`, review depth, no final review |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, decides when to review and counts the attempts |

The Owner decided these after the grill (they replace the grill's main answers 1 to 4):

- D1: every task cycle ends with a review by default, in any repo and in both modes. `run.reviewSkip` (`paths`,
  `maxLines`) is a list of safe changes; without the key every task is reviewed. A never-skip file is never skipped.
- D2: review depth: a diff of at most 120 lines (`run.quickReviewLines`) with no never-skip file gets a small review on
  sonnet; any other diff gets a full review on opus.
- D3: there is no final review step, no `finalReviewRounds`, no `RunTask.reviewed` and no `run.reviewPaths`.

The human decided these in the grill:

- D4: `checkItems` leaves `ModeSteps`. The mode gives the check command through a new `TaskInfo.checkCmd`; the cycle
  adds the test files and lint. `TaskInfo.verify` (the plan's verify text for review and implement) stays as it is.
- D5: this spec replaces criteria of v04 and effort1. Each of the two specs gets one "## Changes" line that names them
  and this spec (m10); its criteria text is not edited:
  - v04: AC-20 (review always), AC-25 (review only by size in quick mode, 2 attempts), AC-33 (3 attempts in task
    mode), AC-46 (an empty diff reviewed in task mode), AC-63 (the start check only for a plan task).
  - effort1: AC-13, only its "the same `--model` as before" for the review role: AC-5 picks the review model now.
    "No `--effort`" for the review stays.

The author decided these; the human sees them here:

- A1: the 120 of D2 is `run.quickReviewLines` (default 120), so an old gates.json keeps its meaning and no key is added.
- A2: small and full review use the same review prompt and output; only the model differs. The two models are fixed
  in code, not in `routing`: `checkRouting` refuses an unknown routing key, so a new key would break old gates.json.
- A3: the review step decides the depth from the diff at that moment, so a resume or a retry decides it again.

### Minor decisions

- m1: (overridden in part) `run.attempts` (whole number ≥ 1, default 2) as answered; `run.reviewPaths` is not added
  (D3); the new key is `run.reviewSkip`. `quickReviewLines` keeps its name and default 120; it is the line limit of a
  small review now (A1). The keys are in `templates/claude/gates.schema.json`, `src/run/config.ts`; `attempts` also in
  `runSettingDefaults` (`src/claude/gates.ts`). A bad value is a `RunError`.
- m2: (overridden) no default path list: the built-in never-skip list (Contract) takes its place (D1). Check configs
  come from `isCheckConfig`, not from a copy.
- m3: the review decision reads the diff's paths and lines. `RISK_WORDS` / `isRisky` (words in the task text) stay only
  for the risky route.
- m4: (overridden) no `RunTask.reviewed` field (D3).
- m5: (overridden) no final review, so nothing to skip (D3).
- m6: (overridden) no final review prompt (D3).
- m7: (overridden) no `RunTask.fixText` (D3); a fix task F*k* comes only from a human, as today.
- m8: a run in flight with `attempts` 3 (above the new limit 2) goes to gate:limit `attempts` at its next failure; the
  card shows "attempts 3 of 2".
- m9: (overridden in part) a listed change always leads to review (holds). An empty diff is reviewed by default, in
  both modes; only `run.reviewSkip` skips it (D1).
- m10: (overridden in part) GLOSSARY: "Final review" is removed; "Review skip" and "Review depth" are added. v04 gets
  the line of D5. The plan lists the tests that pin 3 attempts or the old review rule (engine-task,
  engine-plan-resume, engine-quick, engine-network, engine-route, q1-limit-answers).

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): task cycle, sub-task, task, story, attempt, verify, listed
change, limit gate, fuse, route, mode, run file, review skip, review depth.

- **Never-skip file** (local): a changed file that is a CI file, a check config, a dependency manifest or an
  executable file, by the built-in list in Contract.

## Model and state transitions

Changed rows; every other row of `src/run/engine/transitions.ts` stays.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| checks:X | green, not skipped by `run.reviewSkip` | review:X | AC-3, AC-5 |
| checks:X | green, skipped by `run.reviewSkip` | commit:X | AC-4 |

## Contract

`gates.json → run`, two new keys (schema, `RunConfig`):

```json
{ "run": { "attempts": 2, "reviewSkip": { "paths": ["docs/*", "*.md"], "maxLines": 40 } } }
```

- `attempts`: whole number ≥ 1; absent means 2. `generate` writes it; `update` adds it to a gates.json that lacks it.
- `reviewSkip`: optional object with exactly the keys `paths` (array of strings, globs by `globMatch`, where `*`
  crosses `/`) and `maxLines` (whole number ≥ 1). Absent means no skip. `generate` and `update` never write it.

The built-in never-skip list, one constant in `src/run/engine/cycle/` (a pattern with `/` matches the whole path,
any other the file name in any folder, as `isCheckConfig` does):

| Kind | Match |
| --- | --- |
| CI file | `.github/*`, `.gitlab-ci.yml`, `.circleci/*`, `Jenkinsfile`, `azure-pipelines.yml` |
| Check config | `isCheckConfig(path)` |
| Dependency manifest | `package.json`, `pnpm-lock.yaml`, `package-lock.json`, `yarn.lock`, `requirements*.txt`, `pyproject.toml`, `poetry.lock`, `uv.lock`, `Pipfile`, `Pipfile.lock`, `go.mod`, `go.sum`, `Cargo.toml`, `Cargo.lock`, `Gemfile`, `Gemfile.lock`, `composer.json`, `composer.lock`, `pom.xml`, `build.gradle*`, `settings.gradle*` |
| Executable file | git mode `100755` at the task base or in the work tree, a name ending `.sh`, or a first line starting `#!` |

The changed files of a task: `taskDiffPaths(dir, taskBase)` (tracked and untracked, without `.claude/tmp/`), without
the stage's spec file. The diff lines: `diffLines(dir, taskBase)`.

`ModeSteps` keeps only `handlers`, `start`, `taskInfo`, `firstTask`, `nextTaskAfter`, `finalCheck`. It has no
`maxAttempts`, `needsReview`, `startCheck` or `checkItems`. `TaskInfo` gets `checkCmd: string`:

| Task | `checkCmd` |
| --- | --- |
| Q1, a quick F*k* | `commands.test` |
| a sub-task `T…` | `.claude/bin/verify <id>` |
| a task-mode F*k* | the verify of every task that is not deferred, as today (defer1 AC-2); `""` when all are deferred |

The run file does not change.

## Constraints

- **Must not:** add a dependency, a role, a step, a gate, a limit reason or a routing key. The small review uses the
  review role, its prompt and the `code-reviewer` agent's rules (one source of rules). Check: review of the diff;
  `pnpm typecheck`.
- **Must keep:** an old `gates.json` (no new keys) and an old run file run and resume; `quickReviewLines` keeps its
  name; gate:accept and gate:measure do not change. Check: `pnpm test` (AC-10, AC-12).
- **Must keep:** the cycle lives in `src/run/engine/cycle/` (implement, checks, review, commit, retry); mode files do
  not decide attempts, review or the dry verify. Check: `grep -nE "maxAttempts|needsReview|startCheck|checkItems"
  src/run/engine/steps-*.ts src/run/engine/context.ts` prints nothing.
- **When goals conflict:** no task commits unreviewed unless the Owner listed it as safe > fewer model calls > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN a task's implement returns DONE, THE SYSTEM SHALL run, in this order, the test files the task added
  or changed (`commands.testFile`), the task's `checkCmd`, and lint, in both modes (ADR-0014).
  - An empty `checkCmd` is a skipped entry, as an empty command is today.
  - The first red check ends the checks (0.6.10). The driver shows each later command as `not run`. A check that is
    green on its rerun is not red.
- **AC-2:** WHEN a task's first attempt starts and its `TaskInfo.verify` is not empty, THE SYSTEM SHALL run
  `.claude/bin/verify --dry <id>` once before the implement call, in both modes; green there adds the start note of
  v04 AC-63 (ADR-0014).
  - Q1 and every F*k* have an empty `verify`, so no dry verify runs for them.
- **AC-3:** WHEN the checks are green, THE SYSTEM SHALL review the task before its commit, in both modes and for any
  diff size, unless AC-4 skips it (ADR-0014).
  - An empty diff (0 lines) is reviewed too, then committed as `"empty"`.
  - Example: with no `run.reviewSkip`, a 1-line change of `README.md` in a quick run is reviewed.
  - Words in the task text (`isRisky`) change only the implement route, never this decision.
- **AC-4:** WHERE `run.reviewSkip` is set, WHEN the checks are green, every changed file matches a glob of
  `reviewSkip.paths`, no changed file is a never-skip file, the task has no listed change, and the diff lines are at
  most `reviewSkip.maxLines`, THE SYSTEM SHALL commit with no review (ADR-0014).
  - Example: `{"paths": ["docs/*"], "maxLines": 40}` and a 12-line change of `docs/guide.md`: commit, no review.
  - An empty diff matches vacuously: with `run.reviewSkip` set it commits `"empty"` with no review.
- **AC-5:** WHEN a review runs, THE SYSTEM SHALL make a small review (the review role on sonnet) if the diff lines are
  at most `run.quickReviewLines` and no changed file is a never-skip file, and a full review (on opus) otherwise
  (ADR-0014).
  - Both use the same prompt and output; only the review call's `--model` differs: `sonnet` (small) or `opus` (full).
  - Example: 200 lines in `src/` → opus; 30 lines in `src/` → sonnet; 3 lines in `templates/claude/bin/verify`
    (mode `100755`) → opus.

### Unhappy path

- **AC-6:** IF the dry verify times out, THEN THE SYSTEM SHALL exit 1 as v04 AC-60 does, with no attempt counted and
  `taskBase` still null, so a resume runs it again; IF the allow list refuses it, THEN THE SYSTEM SHALL stop at
  gate:limit `refused-command` (allow1 AC-10) (partner of AC-2).
- **AC-7:** IF a changed file is a never-skip file, THEN THE SYSTEM SHALL review the task, also when the file matches
  `reviewSkip.paths` and the diff is within `reviewSkip.maxLines` (partner of AC-4).
  - Example: `{"paths": ["*"], "maxLines": 500}` and a 3-line change of `templates/claude/bin/verify`: reviewed.
  - A task with a listed change is reviewed too, whatever its paths (Q1 rule, unchanged).
- **AC-8:** IF the diff lines are above `reviewSkip.maxLines`, or one changed file matches no glob of
  `reviewSkip.paths`, THEN THE SYSTEM SHALL review the task (partner of AC-4).
- **AC-9:** IF a check is red, the review blocks, or the commit is refused, THEN THE SYSTEM SHALL count a new attempt
  while `attempts` < `run.attempts`, else stop at gate:limit with reason `attempts`, in both modes (partner of AC-1,
  ADR-0014).
  - The gate:limit card says `attempts <n> of <run.attempts>`.
  - Exception, unchanged (spec Q1, `run.handFix`): after `v` at gate:limit, a red check stops at gate:limit again
    with its output, and no attempt is counted.
  - A blocking small review counts the same as a blocking full review; a review whose blocking count does not drop
    stops at gate:limit `review-loop`, as today (v04 AC-39). The next review decides its depth again (AC-5).
  - The kept route (Q1) does not change: a retry after a human answer keeps its route.
- **AC-10:** IF `run.attempts` is not a whole number ≥ 1, or `run.reviewSkip` is not an object with exactly `paths`
  (an array of strings) and `maxLines` (a whole number ≥ 1), THEN THE SYSTEM SHALL refuse the run with a `RunError`
  (exit 1) that names the key and the value (partner of AC-4, AC-9).
- **AC-11:** IF the fuse is reached before a review call, at either depth, THEN THE SYSTEM SHALL stop at gate:limit
  with reason `fuse` and `returnTo` `review:<id>`, as today (partner of AC-5).

### Edge cases

- **AC-12:** WHEN a run file from 0.6.8 is resumed, THE SYSTEM SHALL use the rules of this spec with no migration.
  - A task with `attempts` above `run.attempts` stops at gate:limit `attempts` at its next failure; the card says, for
    example, `attempts 3 of 2`.
  - A run waiting at `review:<id>` makes a small or full review by AC-5.
  - A gates.json with neither new key runs with 2 attempts and reviews every task.

## Non-functional requirements

- The skip decision (AC-3, AC-4, AC-7, AC-8) and the depth decision (AC-5) make no model call. Each decision runs at
  most 6 git commands, the same number for 1 and for 20 changed files. Check: a unit test of each decision counts the
  git calls with 1 and with 20 changed files.

## Out of scope

- A final review before gate:accept (D3).
- A rename of `quickReviewLines`, of `run quick` / `run story`, or of the code's "task" for a sub-task.
- A change to `RISK_WORDS`, the risky route or the routing table; the review models in `routing`.
- An effort level for the review call.
- Measuring the effect (evals 24/24, `run --stats` before and after): ADR-0014 "How it is measured", after the release.

## How to verify

```bash
pnpm typecheck
pnpm test -- -t "cycle1 AC-"
pnpm test
grep -nE "maxAttempts|needsReview|startCheck|checkItems" src/run/engine/steps-*.ts src/run/engine/context.ts  # prints nothing
.claude/bin/trace cycle1
```

## Changes

- 2026-12-04 — D1..D3, AC-3..AC-5, AC-7, AC-8, AC-11: review by default with `run.reviewSkip` and review depth replace
  review by risk then size, `run.reviewPaths` and the final review — the Owner's change of the review rule
  (ADR-0014, Amendments).
