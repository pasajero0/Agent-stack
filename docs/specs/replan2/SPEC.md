---
stage: replan2
---

# Replan patch name unique per run (defect 136)

## Purpose

Goal (the task, verbatim): "Make the replan patch file name unique per run by adding the run id, so a stage run again
with --from-plan never reuses or loses an old replan patch file".

Now the driver writes the replan patch at `.claude/tmp/<stage>/replan-<n>-<task>.patch`. The name has no run id.
`<n>` counts the `replan` records of one run only. So a second run of the same stage (`run story --from-plan`)
can reach the same `<n>` and task. Then `finishReplan` finds the old file and keeps it as this run's patch. The new
work is not saved, and the reset after it removes the work (defect 136 in `docs/defects.md`).

After this stage the driver writes the replan patch in the run folder: `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`,
next to the deferred patch `deferred-<task>.patch` (defer1). Only this run's own file can match the name.

What exists: the replan `p <reason>` and its patch (replan1 Contract "`p <reason>` and plain `p`", steps 4 to 6, AC-3,
AC-13); `writePatch` (defer1 step 2); `run story --from-plan` (CHANGELOG 0.6.11).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, writes the patch and the run file |

The human decided these in the grill (2026-12-07):
- The replan patch moves to the run folder, as the deferred patch. `runDir` checks the run id, so `../` cannot reach
  the path. Each run keeps its own patches together.
- `--from-plan` leaves replan patches of earlier runs untouched. It does not delete or move them, as it does the old
  plan copy: they may hold the only copy of unfinished work.
- The replan1 spec is changed in place (the Replan patch term, Contract step 4, AC-3), with a `## Changes` entry
  that cites replan2. This spec holds the fix and its test. The spec role may write only this file, so the plan's
  first sub-task makes the replan1 edit, before any code change.

### Minor decisions

- m1: `finishReplan` keeps its keep-if-exists rule: if this run's own patch is there (`--resume` after the write), the run uses it. The run id in the name means only this run's file can match.
- m2: `<n>` stays the count of `replan` records in this run, this one included; no change.
- m3: a 0.6.x run file whose `replan.patch` holds an old `.claude/tmp/<stage>/…` path loads and is used as written; no migration. `patch` is already a free string (`strOrNull`); the RunFile type does not change.
- m4: the plan-approve card keeps the text `work of <task> saved in <marker.patch>`; it shows the new path with no code change. Only the regex in `engine-replan-plan-card.test.ts` changes.
- m5: a regression test for defect 136 in `tests/run/engine-replan-patch.test.ts`: a file at the old stage-folder name and one in another run's folder, same `<n>` and task, are not used and keep their bytes.
- m6: update `docs/architecture.md` (replan flow), close defect 136 in `docs/defects.md`, add a CHANGELOG 0.6.11 entry.
- m7: no glossary entry; Replan patch stays a (local) term.
- m8: `writePatch` does not change: it still writes through a temp file and a rename.
- m9: no new dependency, run file field or config option.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, run file, replan, deferred task, gate card, driver.

- **Replan patch** (local): as in replan1 Terms, now at `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`.
- **Run folder** (local): `.claude/tmp/runs/<run id>/`, the folder of one run's run file (`runDir` in `store.ts`).
- **Old-name patch** (local): a file at the 0.6.x name `.claude/tmp/<stage>/replan-<n>-<task>.patch`.

## Model and state transitions

No new state, event, gate or step. replan1's rows stay as they are.

## Contract

Step 4 of `p` (replan1 Contract) builds the replan patch path from the run id:

| | Path (relative to the project) |
| --- | --- |
| Now | `.claude/tmp/<stage>/replan-<n>-<task>.patch` |
| After | `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch` |

Example: run `r-20261207-101500`, first `p`, open sub-task T3 → `.claude/tmp/runs/r-20261207-101500/replan-1-T3.patch`.

- The rest of step 4 is unchanged: an existing file at this path is kept and named in `replan.patch`; an empty diff
  gives `patch: null` and no file; `writePatch` writes it.
- `RunFile.replan.patch` keeps its type (`string | null`); it holds the new path.
- The driver never reads, writes, moves or deletes a replan patch at any other path.

## Constraints

- **Must not:** add a dependency, a run file field, a config option, a state or an event. Check: review of
  `package.json`, `types.ts`, `run-file-records.ts`.
- **Must not:** delete or change a replan patch of another run or an old-name patch; `--from-plan` included.
  Check: AC-3, AC-4 tests compare the bytes.
- **Must keep:** an old run file (0.6.x) loads; `writePatch` as it is; replan1 AC-3 and AC-13 behaviour.
  Changed assertions: only the patch path in `engine-replan-patch.test.ts` and the regex in
  `engine-replan-plan-card.test.ts`. Check: `pnpm test`, review of the test diff.
- **When goals conflict:** never lose the human's work > keep the run going.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `p` is answered while the open sub-task has work in the tree, THE SYSTEM SHALL write the replan patch
  at `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch` and set `replan.patch` to that path.
  - Test: at implement of T3 with a changed and an untracked file, after `p` the file is in the run folder, `git apply`
    of it on T3's base gives the work back, and `.claude/tmp/B1/` holds no `replan-*.patch`.
- **AC-2:** WHEN gate:plan-approve shows a replanned plan with a replan patch, THE SYSTEM SHALL name it as
  `work of <task> saved in <replan.patch>`, the path as the run file holds it.
  - Test: for a patch written by this version the line ends in `.claude/tmp/runs/<run id>/replan-1-T3.patch`.

### Unhappy path

- **AC-3:** IF a replan patch with the same `<n>` and task exists at the old name or in another run's folder when `p`
  is answered, THEN THE SYSTEM SHALL write this run's own patch as AC-1 says and leave those files with the same bytes
  (defect 136; partner of AC-1).
  - Test: put `.claude/tmp/B1/replan-1-T3.patch` and `.claude/tmp/runs/r-20000101-000000/replan-1-T3.patch` before
    `p`; after `p`, `replan.patch` is this run's path, it gives T3's work back, and both old files are unchanged.
- **AC-4:** IF `run story --from-plan <stage>` starts while old-name patches or earlier runs' replan patches exist,
  THEN THE SYSTEM SHALL leave them in place with the same bytes; it still removes the old plan copy (partner of AC-1).

### Edge cases

- **AC-5:** IF a run file from 0.6.x has a `replan.patch` with an old-name path, THEN THE SYSTEM SHALL load it, and
  gate:plan-approve SHALL name that path as written (partner of AC-2).
  - `--resume` with `finished: false` and this run's own patch already in the run folder keeps it (replan1 AC-13).

## Non-functional requirements

- `p` makes 0 Claude calls before the plan step and 0 extra git calls, as in replan1.
- The patch path grows by at most 23 characters (`runs/`, the 17-character run id, `/`, less the stage folder).

## Out of scope

- Moving, renaming or deleting old-name patches of 0.6.x runs (the human applies or deletes them by hand).
- A second `p` for the same sub-task in one run: `<n>` gives a new name, as in replan1; not tested again here.
- A change to `metrics archive`. It packs every file of a new run folder, so now the replan patch too, as it packs
  the deferred patch. It only reads the runs folder and never removes a file; a secret in a patch refuses the archive.
- The version number (the release commit sets it).

## How to verify

```bash
pnpm typecheck && pnpm vitest run -t "replan2 AC-" && pnpm vitest run -t "replan1 AC-" && pnpm test
.claude/bin/trace --terms replan2 && .claude/bin/trace replan2 && .claude/bin/trace replan1
```

**Docs to update (a done checklist, not a criterion):** replan1 SPEC (Terms, Decisions, Contract step 4, AC-3, and a
`## Changes` entry); `docs/architecture.md` "When the spec is wrong in the middle of a run": one line with the patch
path; `docs/defects.md` 136 closed with replan2; CHANGELOG 0.6.11 entry.

## Changes

First version.
