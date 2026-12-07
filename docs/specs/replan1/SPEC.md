---
stage: replan1
---

# Replan at gate:spec-approve: rebuild the sub-tasks not done after a spec change

## Purpose

Goal (the task, verbatim): "When the approved spec changes in the middle of a run, the driver asks the human to
approve the change at gate:spec-approve but never rebuilds the plan, so the sub-tasks of the old plan do not cover a
new or changed criterion and the only way out is to cancel and start the story again."

After this stage the changed-spec card names the criteria that were added, changed or removed and the sub-tasks not
done. A new answer `p <reason>` approves the change like `a <reason>`, then the plan role rebuilds only the sub-tasks
not done. The commits of the done sub-tasks stay. The run goes through gate:plan-approve to the next sub-task.

What exists: gate:spec-approve after a change with `a <reason>`, plain `a`, `r` and `c` (defer1 Contract "Spec
change", AC-4, AC-5, AC-11); deferred tasks and their patch (defer1 AC-1); the plan step and gate:plan-approve
(v04 AC-12 to AC-14); `run --stats` (stats1, JSON `version: 5`). The target design is `docs/architecture.md` section 3,
"When the spec is wrong in the middle of a run".

Why: run `r-20261202-003000` (measure1) was cancelled after a spec change and started again as measure2. A story
costs 96 min of work on average (`docs/metrics/runs.csv`).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, writes tasks.json, the patch, the spec commit and the run file |

The human decided these in the grill (2026-12-04):
- Every added or changed criterion needs a new sub-task, also when a done sub-task covered its old text.
- An open sub-task with work in the tree: the driver saves the work as a patch under `.claude/tmp/<stage>/`, resets
  the tree to the task base, and counts the sub-task as not done. Moved by replan2 (2026-12-07, defect 136): the
  patch is now in the run folder `.claude/tmp/runs/<run id>/`, so another run of the stage cannot reuse its name.
- The answer is `p <reason>` (approve exactly like `a <reason>`, then replan), and plain `p` after a human commit with
  a new `## Changes` entry. The reason has the same check as `a`.
- After gate:plan-approve approves a replanned plan, the run goes to implement of the first new sub-task and skips
  base-check (new event `replanned`).
- `run --stats` counts runs cancelled after a change to the approved spec, and the time from the start of that
  gate:spec-approve step to the start of the next implement step.

### Minor decisions

- m1: the card lists `criteria: added AC-7 · changed AC-3 · removed AC-5` and the sub-tasks not done; "changed" means the criterion text differs after whitespace is normalised.
- m2: deferred sub-tasks keep their record and their patch; the plan role does not rebuild them; the card lists them.
- m3: the driver copies the entries of done sub-tasks into the new tasks.json unchanged; the plan role sees them read-only and must not reuse their ids.
- m4: a removed criterion that a done sub-task covered: that sub-task keeps its commit and its `ac`; the card shows the id as removed.
- m5: the plan card after a replan shows each done sub-task as one line, `T1 done (abc1234)`, with no route and no green-on-base check.
- m6: `r <comment>` at gate:plan-approve after a replan runs the replan again and keeps the done sub-tasks (the replan marker stays until approval).
- m7: the driver keeps the old tasks.json as `tasks.before-replan.json`; if the plan role fails twice, `--resume` tries the replan again. Made at every `p`, not only on a failure: the driver also deletes tasks.json at `p`, so a leftover old plan is never taken for a replanned one.
- m8: a fix sub-task (F*k*) that is not done stays as it is, after the plan sub-tasks; the plan role does not see it. It runs after the last new plan sub-task (AC-6).
- m9: the refusal of `a` when the plan misses a criterion adds `answer p <reason> to rebuild the sub-tasks not done`.
- m10: `p` is offered on every changed-spec card; with no done sub-task the replan rebuilds the whole plan.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): sub-task, plan, verify, gate, driver, run file, spec
flow, deferred task, fix task (F*k*), gate card, role, run stats.

- **Replan** — as in the glossary (added in this change).
- **Done sub-task** (local): a sub-task whose run-file record has `commit` set (a sha or `"empty"`).
- **Open sub-task** (local): the record with a task base set, no commit and not deferred (defer1 "Task base").
- **Criteria change** (local): the AC ids added, changed or removed between two spec blobs. Ids come from
  `specAcIds`; a criterion is changed when its `criterionText` differs after each whitespace run is one space and
  the ends are trimmed.
- **Replan marker** (local): `run.replan`, set at `p`, removed when gate:plan-approve approves the replanned plan.
- **Replan patch** (local): `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`, the open sub-task's work saved at `p`;
  `<n>` is the number of `replan` records in the run so far, this one included.
- **Old plan copy** (local): `.claude/tmp/<stage>/tasks.before-replan.json`, tasks.json as it was at `p`.

## Model and state transitions

No new status, step, gate or limit reason. Two new events: `replan` and `replanned`. New rows (task mode, spec flow
`branch`):

| `next` | Event | New `next` | Criterion |
| --- | --- | --- | --- |
| gate:spec-approve (after a change) | `p <reason>` or plain `p` → `replan` | plan (replan); `returnTo` null | AC-2 |
| gate:spec-approve, `--resume`, marker `finished` is false | (no answer) → `replan` | plan (replan) | AC-13 |
| plan (replan) | `planned` | gate:plan-approve | AC-4 |
| gate:plan-approve (replan, `from` is implement or gate:accept) | `a` → `replanned` | implement:<first new sub-task> | AC-6 |
| gate:plan-approve (replan, `from` is gate:plan-approve) | `a` → `approve` | base-check (as today) | AC-14 |
| gate:plan-approve (replan) | `r <comment>` → `reject` | plan (replan again) | AC-7 |
| commit of the last plan sub-task, a fix sub-task not done | `committed` | implement:F*k* | AC-6 |

## Contract

**Changed-spec card** (gate:spec-approve after a change). After today's lines it adds, in this order:
- `criteria: added AC-7 · changed AC-3 · removed AC-5` (empty groups left out), or `criteria: none added, changed or removed`.
  Computed from the approved blob and the working-tree blob.
- `not done: T3, T4` — the ids in tasks.json that are not done and not deferred, in plan order; `not done: none`.
- `deferred (kept): T2` and `fix not done (kept): F1`, each only when there is one.
- `after p: the plan role rebuilds the sub-tasks not done; then gate:plan-approve`.
- the answers `a`, `p` (`follows: "text"`, label `approve, then rebuild the sub-tasks not done against the new spec`), `r`, `c`.

The invalid-answer text after a change becomes `Answer a <reason> (approve, same plan), p <reason> (approve and
rebuild the sub-tasks not done), r (restore the approved spec) or c (cancel).` At the first approval `p` is invalid.

**`p <reason>` and plain `p`.** The checks of `a <reason>` and plain `a` hold, with the same refusal texts, except the
plan check (`planProblem`). One more refusal: if no sub-task is not done and the criteria change has no added or
changed id, then `Nothing to rebuild: every sub-task is done or deferred and no criterion was added or changed. Answer a <reason>.`
Accepted, the driver does, in order:
1. The spec approval of `a`: the `## Changes` entry and the spec commit (or none for plain `p`), `specApproved` set to
   the new blob, the open sub-task's base set to HEAD. A refused commit is handled as defer1 AC-11.
2. It records the gate (`decision: "replan"`, `comment`: the reason or null) and sets the replan marker with
   `finished: false`. If a marker is already there, it keeps its `from` and `before`. It writes the run file. If the
   driver dies before this write, the run resumes at the same card; the spec commit already holds the `## Changes`
   entry, so plain `p` then works.
3. If the old plan copy is missing, it copies tasks.json there (a temp file and a rename). Then it deletes tasks.json.
4. If the open sub-task's diff since its base is not empty, it writes the replan patch once, in the run folder
   `.claude/tmp/runs/<run id>/` (defer1 step 2 rules: untracked files in, `.claude/tmp/` and the spec file out,
   `git diff --binary`); an existing patch at that path is kept.
5. It resets the tree to the open sub-task's base (defer1 step 3) and sets that record's `taskBase` to null.
6. It sets the marker's `finished` to true and returns `replan`: `next` is plan, `returnTo` is null.

**Run file** (optional; an old file loads; a bad value is `run.json is malformed: replan`):

| Field | Type |
| --- | --- |
| `RunFile.replan` | `{ from: Next; before: string (blob id); at: ISO time; task: string \| null; patch: string \| null; finished: boolean }` |

`from` is the `returnTo` at the first `p`; `before` is `specApproved` before the first `p`; `task` is the open
sub-task's id; `patch` is the patch path, or null when there was no work.

**Plan step in replan** (marker set). The prompt adds, after the allow list:
- `This is a replan.` Then the done sub-tasks, one line each: `<id> [<ac ids>] done: <desc>; verify: <verify>`.
  They are read-only: do not return them and do not reuse their ids.
- the deferred ids (kept, not returned, ids not reused);
- the criteria change between `before` and `specApproved`;
- `Return only new sub-tasks. Put every added or changed criterion into the ac of a new sub-task.`

The driver checks the role's output and refuses it, as a bounds problem (undo and re-run once, v04 AC-45), when:
- the new sub-tasks are not a valid fresh plan by themselves, apart from the coverage rule (`parsePlan` rules);
- a new id equals the id of a done or deferred sub-task: `task <id> is done or deferred; use a new id`;
- a new sub-task names an id the spec does not have: `task <id> covers <ac>, which the spec does not have`;
- an added or changed id is in no new sub-task: `no new sub-task covers <ids>, which were added or changed`;
- the whole plan below misses an id of the spec (`parsePlan(…, fresh = false)`).

The driver writes tasks.json: the done entries from the old plan copy unchanged (`passes` too), then the deferred
entries unchanged, then the new sub-tasks (`passes: false`), each group in its order. Failing twice keeps the
message of today; the marker and the old plan copy stay, and `--resume` runs the replan again. In replan,
`keepLeftover` keeps a tasks.json that passes these checks and deletes any other; it never touches the old plan copy.

**gate:plan-approve after a replan.** Title `Plan <stage>: replan · <n> new, <d> done`. A done sub-task is one line,
`T1 done (abc1234)` (`(empty)` for an empty commit); a deferred one is `T2 deferred (kept)`; neither gets a route or
the green-on-base check. New sub-tasks show as today. The card names the replan patch when there is one:
`work of <task> saved in <path>`. On `a` the driver sets `run.tasks`: the done and deferred records unchanged, a new
record per new sub-task, then the fix records not done (each reset as a new record, id kept). It removes the marker
and the old plan copy.

**Next sub-task.** After the last plan sub-task commits, the next is the first fix sub-task that is not done; with none,
gate:measure as today.

**`--stats`** (JSON `version: 6`). A **spec change record** is a gate:spec-approve record after the run's first
gate:spec-approve `approve` record. A run is **cancelled after a change** when its status is cancelled and it has one.
An **edit wait** is a `gate:spec-approve` entry of `steps` that starts after the first `plan` entry, measured from its
start to the start of the next `implement:*` entry; with no such entry it is not counted.
- text, a totals line after `deferred tasks:`:
  `  spec changes: runs <r> · cancelled after a change <c> · edit to next sub-task <n> (median <m:ss>)`; `median —` when `n` is 0.
- JSON: each run gains `specChange: { records, cancelledAfter, toNextSubTaskSec: number[] }`; `totals` gains
  `specChange: { runs, cancelledAfter, toNextSubTask: { count, medianSec } }` (`medianSec` null when `count` is 0).

## Constraints

- **Must not:** add a dependency, a status, a step, a gate or a limit reason; only the events `replan` and `replanned`.
  Check: review of `package.json`, `types.ts`, `transitions.ts`.
- **Must not:** undo, amend or move a commit of a done sub-task; let the plan role write tasks.json. Check: AC-3 and
  AC-4 tests compare the commit list before and after.
- **Must not:** pass the reason through a shell; git gets it as argv. Check: AC-10 test with `$(touch x)` in the reason.
- **Must not:** delete a replan patch or the old plan copy before the replanned plan is approved. Check: AC-11, AC-13 tests.
- **Must keep:** `a`, plain `a`, `r` and `c` as defer1 defines them, apart from the AC-9 text; an old run file (0.6.x)
  loads; existing tests stay green. Changed assertions: the changed-spec card lines, the invalid text, the
  `planProblem` text, stats `version` 5 → 6 and the pinned totals block. Check: `pnpm test`, review of the test diff.
- **When goals conflict:** never lose the human's work > never lose a done commit > keep the run going > fewer answers.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN gate:spec-approve shows a changed spec, THE SYSTEM SHALL add the Contract's lines: the criteria
  change, the sub-tasks not done, the deferred and fix sub-tasks kept, and the answer `p`.
  - A criterion whose text changes only in whitespace SHALL not be listed as changed.
  - Test: a spec with AC-7 added, AC-3 reworded and AC-5 removed, T1 done, T2 deferred, T3 and T4 not done gives
    `criteria: added AC-7 · changed AC-3 · removed AC-5`, `not done: T3, T4`, `deferred (kept): T2`.
- **AC-2:** WHEN gate:spec-approve after a change is answered `p <reason>`, THE SYSTEM SHALL approve the spec exactly
  as `a <reason>` does, record `replan`, set the replan marker, keep the old plan copy, delete tasks.json, and go to
  plan with `returnTo` null.
  - Plain `p` SHALL work when the human committed the change with a new `## Changes` entry, as plain `a` does.
  - `p` SHALL work at a terminal and with `--resume --answer`.
- **AC-3:** WHEN `p` is answered while the open sub-task has work in the tree, THE SYSTEM SHALL save that work as the
  replan patch in the run folder (`.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`), reset the tree to the task
  base, and count the sub-task as not done.
  - Test: at implement of T3 with a changed file and an untracked file, after `p` the tree is clean, `git apply` of
    the patch on T3's base gives the work back, and the commits of T1 and T2 are on the branch unchanged.
  - An empty diff SHALL give `patch: null` and no file.
- **AC-4:** WHILE the replan marker is set, THE SYSTEM SHALL run the plan role with the done sub-tasks (read-only),
  the deferred ids and the criteria change. It SHALL write tasks.json as the done entries unchanged, the deferred
  entries, then the new sub-tasks, and go to gate:plan-approve.
  - The final check SHALL still run the verify of each done sub-task.
- **AC-5:** WHEN gate:plan-approve shows a replanned plan, THE SYSTEM SHALL show each done sub-task as one line
  `<id> done (<sha7>)`, each deferred one as `<id> deferred (kept)`, and the new ones as today. It SHALL run the
  green-on-base check only for the new ones, and name the replan patch when there is one.
- **AC-6:** WHEN gate:plan-approve approves a replanned plan whose marker `from` is implement or gate:accept, THE
  SYSTEM SHALL keep the done and deferred records, add a record per new sub-task, remove the marker and the old plan
  copy, and go to implement of the first new sub-task with no base-check.
  - After the last plan sub-task commits, a fix sub-task not done SHALL run next; with none, gate:measure follows.
- **AC-7:** WHEN gate:plan-approve after a replan is answered `r <comment>`, THE SYSTEM SHALL run the replan again with
  the comment and the same done sub-tasks, and never a full new plan.
- **AC-8:** WHEN `run --stats` reads the runs, THE SYSTEM SHALL count per run and in total the spec change records,
  the runs cancelled after a change, and each edit wait, in the text line and in JSON `version: 6`.
  - Test: a run with a change cancelled at the change card counts 1 cancelled; a run with `p` at 10:00 and the next
    `implement:T3` at 10:07 counts one wait of 420 s.
- **AC-9:** WHEN gate:spec-approve after a change is answered `a`, plain `a`, `r` or `c`, THE SYSTEM SHALL behave as
  defer1 AC-4, AC-5 and AC-11 say. The refusal for a plan that misses a criterion SHALL read
  `The changed spec cannot be approved with this plan: no task covers <ids> of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done, or cancel.`

### Unhappy path

- **AC-10:** IF `p` comes with a reason over 120 characters or a control character, plain `p` comes with no recorded
  change, there is nothing to rebuild, or it comes at the first approval, THEN THE SYSTEM SHALL refuse it as an
  invalid answer with the Contract's text; no file, commit or record changes, and the gate keeps waiting (partner of
  AC-2).
  - IF the spec commit of `p` is refused, THEN THE SYSTEM SHALL act as defer1 AC-11 says and set no marker.
- **AC-11:** IF the plan role's replan output breaks a Contract check (a reused done or deferred id, an id the spec
  lacks, an added or changed id in no new sub-task, a criterion not covered), THEN THE SYSTEM SHALL undo it and run
  the role once more with the problem. IF it fails twice, THEN THE SYSTEM SHALL exit 1 as today, keep the marker and
  the old plan copy, and `--resume` SHALL run the replan again (partner of AC-4).
- **AC-12:** IF a run file has no `replan` (0.6.x), THEN THE SYSTEM SHALL load and resume it as today and count it in
  `--stats` from its gates and steps. IF `replan` is malformed, THEN it SHALL refuse the file with
  `run.json is malformed: replan` (partner of AC-8).

### Edge cases

- **AC-13:** WHEN the driver dies after the run-file write of step 2 of `p`, THE SYSTEM SHALL on `--resume` finish
  the rest with the same result: at gate:spec-approve with the marker's `finished` false it repeats steps 3 to 6 with
  no answer and goes to plan. It SHALL not overwrite an existing patch or old plan copy.
  - The resume clean check SHALL then use the kind of the marker's `from`, as for a changed spec, so task work in
    the tree does not stop the resume. Test: the driver dies after step 2 with a changed and an untracked file;
    `--resume` writes the patch, cleans the tree and reaches plan.
  - IF the driver dies before that write, THEN `--resume` SHALL show the same card, and plain `p` SHALL work.
  - WHILE the marker's `finished` is true, a spec put back while gate:spec-approve waits SHALL give `reapproved`, as today.
- **AC-14:** THE SYSTEM SHALL handle these replan cases:
  - with no done sub-task, the replan rebuilds the whole plan (m10);
  - IF the marker `from` is gate:plan-approve (no plan was approved before), THEN approval goes to base-check as today;
  - IF the spec changes again before the replanned plan is approved and `p` is answered, THEN the marker keeps its
    `from` and `before`, so the first change still needs its new sub-tasks;
  - a removed criterion that a done sub-task covered stays in that sub-task's `ac`, and its commit stays (m4).

**Docs to update (a done checklist, not a criterion: tests check facts, never doc wording):** each merged spec gets
a `## Changes` entry (date, what, why: replan1):
- `docs/architecture.md` section 3: the replan moves from "Target" to "Now";
- `docs/GLOSSARY.md`: the new entry Replan; the Plan entry says a replan also changes it;
- v04 state table rows (AC-88 rows), defer1 AC-11 (the refusal text), stats1 (JSON `version: 6`);
- the drive skill (`templates/claude/skills/drive/SKILL.md`; the repo copy follows by `update`): `p <reason>`.
- `.claude/bin/trace v04`, `trace defer1` and `trace stats1` pass.

## Non-functional requirements

- `p` makes 0 Claude calls before the plan step; the replan makes at most 2 plan calls per round, as today.
- The criteria line lists every changed id; the diff on the card stays at most 200 lines. A `p` reason is at most
  120 characters.

## Out of scope

- Linking a cancelled run to the run that started the story again; the stats count the proxy in AC-8.
- Replan in spec flow `merge`, in quick mode, or at gate:limit (the change is seen at the next implement,
  gate:plan-approve or gate:accept, as today).
- Applying a replan patch (the human runs `git apply`); a commit the human made above the open sub-task's base
  (it stays on the branch).
- Undoing a done sub-task whose criterion was removed or changed; rebuilding a deferred or a fix sub-task.
- CHANGELOG.md and the version (the release commit does those).

## How to verify

```bash
pnpm typecheck && pnpm vitest run -t "replan1 AC-" && pnpm test
.claude/bin/trace --terms replan1 && .claude/bin/trace replan1
.claude/bin/trace v04 && .claude/bin/trace defer1 && .claude/bin/trace stats1
```

## Changes

- 2026-12-07 — The replan patch moved from `.claude/tmp/<stage>/` to the run folder `.claude/tmp/runs/<run id>/`
  (Terms, Decisions, Contract step 4, AC-3). Why: replan2, defect 136 — the old name had no run id, so a second run of
  the stage could keep an old patch as its own and lose the new work.
- 2026-12-04 — AC-15 removed: the doc updates became a done checklist under the criteria, because tests check facts
  a doc takes from the code, never its wording (rule of 02/12). Why: T10 of the plan would add a test that reads doc
  text.

First version.
