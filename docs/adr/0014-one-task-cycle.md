# 0014. One task cycle with one set of rules for a task and a sub-task

- **Status:** Accepted — the Owner's decision in the chat, 2026-12-04, option (1) with a final review
- **Decided:** 2026-12-04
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
    `.github/` or a check config; otherwise when the diff is over `quickReviewLines`.
  - **final review:** before gate:accept of a story, one review of the diff of every sub-task that the cycle did not
    review. A finding becomes a fix task `F<k>`, as at gate:accept. Nothing reaches gate:accept unreviewed.
  - **a retry after a human answer keeps the route** (no move up to opus), as in 0.6.8.
- **Code:** the cycle moves to `src/run/engine/cycle/` (implement, checks, review, commit, retry). `ModeSteps` loses
  `maxAttempts`, `needsReview` and `startCheck`; it keeps `start`, `taskInfo`, `firstTask`, `nextTaskAfter`,
  `finalCheck` and its own handlers.

### How the decision was made

The decision comes from the measures above, not from a preference:

- Review: two options were weighed. (1) by risk, then by size, the same rule for a task and a sub-task; (2) always
  for a sub-task. The Owner chose (1). The gap of (1) — a small safe sub-task left unreviewed — is closed by the
  final review, the Owner's addition: the cycle does not wait for a review of each small step, and nothing reaches
  gate:accept unreviewed. Check: evals stay 24/24; if they drop, go back to (2).
- Attempts: 2, because the third attempt saved 2.3 % of sub-tasks (4 of about 175). It is not useless: those 4
  become stops with a question to the human. Check: if the share of story runs without a stop drops, go back to 3.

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
- A story gets one final review call when some sub-task skipped review: about $0.3–0.6 and 30–60 s (a guess from
  the review calls of 2026-12-04; not measured on a story).
- Tests that pin `maxAttempts` 3 or "review always" for sub-tasks change; they are listed in the story's plan.
- How it is measured: `run --stats` stops by reason and the norm per mode, before and after; evals 24/24.

## Amendments

- 2026-12-04 — **Review by default** (the Owner, during the spec of stage cycle1). It replaces "review by risk, then
  by size" and the final review above:
  - Every task cycle ends with a review, in any repo and in both modes.
  - `gates.json → run.reviewSkip` (`paths`, `maxLines`) is the Owner's list of safe changes. A task skips review only
    when every changed file matches `paths` and the diff is at most `maxLines`. Without the key every task is reviewed.
  - CI files, check configs, dependency manifests and executable files are never skipped (a built-in list).
  - Review depth: a diff of at most 120 lines (`run.quickReviewLines`) with none of those files gets a small review on
    sonnet; any other diff gets a full review on opus.
  - Removed: the final review step, `finalReviewRounds`, `RunTask.reviewed`, `run.reviewPaths`.
  - Kept: one cycle in `src/run/engine/cycle/`, `run.attempts` 2, the dry verify, `ModeSteps` with only the work.
  - Cost: a review call on tasks that review by size skipped (most small quick runs), mostly on sonnet; not measured.
- 2026-12-04 — **State after story cycle1** (cancelled at F1). Done: one cycle in `src/run/engine/cycle/`,
  `run.attempts`, the review rule (`reviewSkip`, never-skip list with `tsconfig*.json` and `.claude/` config, review
  depth) — but review by default is **not wired yet**: quick still reviews by size. Turning it on changed the call
  list of about 20 engine tests that script every model call; five attempts failed on that. It comes back after the
  engine test fixture lets a test script only the calls it checks. An empty diff is always reviewed, also with
  `reviewSkip` (the Owner).
- 2026-12-04 — **Both review depths run on opus** (the Owner). The small review on sonnet above broke the glossary
  idea "Cheapen mechanics, never judgment": a review is judgment, and nothing checks it afterwards. On 2026-12-04 the
  opus review caught three real defects in four quick runs. The depth stays decided and recorded on the task
  (`reviewDepth`); commit `08d3e16`.
