# 0014. One task cycle with one set of rules for a task and a sub-task

- **Status:** Proposed — waits for the Owner's decision
- **Decided:** —
- **Recorded:** 2026-12-04
- **Applies to:** the driver's implement → checks → review → commit steps (`src/run/engine/`)
- **Supersedes:** —

## Context

- The glossary names the **task cycle** as the smallest unit of work and says: "Today: split between
  `steps-quick.ts` and `steps-task.ts`". The steps themselves are already shared (`steps-implement.ts`,
  `steps-check.ts`, `task-core.ts`). What differs are four rules in `ModeSteps` (`src/run/engine/context.ts`):

  | Rule | Task (`run quick`) | Sub-task (`run story`) |
  | --- | --- | --- |
  | attempts | 2 | 3 |
  | checks | the `test` command + lint | `.claude/bin/verify <id>` + lint |
  | review | only when the diff is over `quickReviewLines` (120) | always, an empty diff too |
  | check before the work | none | `verify --dry <id>` |

- Facts (run files `.claude/tmp/runs/*/run.json`, 2026-12-04):
  - the third attempt of a sub-task committed 4 of about 175 started sub-tasks (2.3 %); 3 sub-tasks failed after
    it as well;
  - review by size missed 2 of the 5 red CI runs of 2026-12-04: the `mktemp` lock in `templates/claude/bin/verify`
    (defect #102) and the lock rename, both small diffs in a shell script;
  - stops of sub-tasks, 2026-11-20 to 2026-12-04: test-conflict 32, tests-changed 26, unknown 14, blocked 9,
    review-loop 6, attempts 4 (`run --stats`). The rules for a test change are already one rule (rule (a)).
- Two sets of rules mean that a fix to one (for example review by risk) must be made twice, and a measure of one
  mode says nothing about the other.

## Decision

- **One task cycle, one set of rules.** A mode gives the cycle only *the work*: the task text, its criteria and its
  verify command. The rules come from one place, `gates.json → run`, the same for a task and a sub-task:
  - **attempts: 2.** The third attempt saved 2.3 % of sub-tasks. After two, the stop at gate:limit with `r`, `v`,
    `e`, `d` is the better next step: the human gives the missing fact.
  - **checks:** the task's verify plus lint. A task's verify is the `test` command; a sub-task's verify is the one
    the plan wrote.
  - **check before the work:** `verify --dry` whenever the task has its own verify.
  - **review by risk, then by size:** always when the diff touches `bin/`, `hooks/`, `*.sh`, `templates/claude/`,
    `.github/` or a check config; otherwise when the diff is over `quickReviewLines`. **Open for the Owner:**
    see the question below.
  - **a retry after a human answer keeps the route** (no move up to opus), as in 0.6.8.
- **Code:** the cycle moves to `src/run/engine/cycle/` (implement, checks, review, commit, retry). `ModeSteps` loses
  `maxAttempts`, `needsReview` and `startCheck`; it keeps `start`, `taskInfo`, `firstTask`, `nextTaskAfter`,
  `finalCheck` and its own handlers.

### Question for the Owner

Review of a sub-task: (1) **by risk, then by size**, the same rule as a task — faster, but a small safe sub-task is
not reviewed; or (2) **always for a sub-task**, by risk and size for a task — the review rule stays different.
Recommendation: (1), with the eval score as the check: if evals drop below 24/24, go back to (2).

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Keep two sets of rules | Every fix of the cycle is made twice; the 0.6.8 review gap stays in quick mode. |
| Merge the modes into one | Task and story differ in what comes before the cycle (questions, spec, plan); that part stays per mode. |
| Three attempts for both | +1 model call on a failing task for a 2.3 % gain; the stop with a human answer was more useful. |

## Consequences

- A measure of the cycle (first pass, attempts, review time) is comparable between task and story.
- A task touching a shell script is always reviewed: about +$0.3 and +30 s per such run (0.6.8 review calls; a
  guess for the average).
- Tests that pin `maxAttempts` 3 or "review always" for sub-tasks change; they are listed in the story's plan.
- How it is measured: `run --stats` stops by reason and the norm per mode, before and after; evals 24/24.
