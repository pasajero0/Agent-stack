---
stage: defer1
---

# Go on after a stop: defer a task, replace a verify, change the spec at a gate

## Purpose

Goal (the task, verbatim): "A stopped run can go on without the stuck task, and with a changed spec or verify
command, with no cancel."

At gate:limit (attempts, blocked, review loop) the human can also defer the stuck task (`d <reason>`) or replace
its verify (`e <command>`). In spec flow `branch`, a spec edited while the run waits needs no commit first:
gate:spec-approve shows the diff; `a <reason>` commits it with a `## Changes` entry; `r` restores it.

Why: three cases ended in a cancel: a task could not pass (27/11, 28/11); a plan verify could never pass, and the
plan file is guarded (28/11); the spec had to change during the run (stop1, 29/11).

What exists: `r`, `v` and `c` at gate:limit (v04 AC-31, AC-91 to AC-95); the commit-first rule of v04 AC-88;
`.claude/bin/verify [ids]`, which runs only the given tasks; the allow list (allow1).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, not a role, writes the plan file, the patch, the spec commit and the `## Changes` entry |

The human decided these in the grill (2026-11-30):
- The final check and F*k* checks run `.claude/bin/verify` with the not-deferred ids; the accept card names the rest.
- Before the reset, the driver saves the task diff (untracked files too) as `deferred-<task>.patch`; the card names it.
- If the changed spec has a criterion no plan task covers, `a` is refused with the uncovered ids; the plan stays.
- `r` restores the approved blob (`specApproved`), not HEAD; if the human committed the change, the driver commits it.

### Minor decisions

- m1: defer is `d <reason>` (reason required, non-empty); replace-verify is `e <command>` (one line).
- m2: `d` and `e` only in task mode and only for a plan task, never for Q1 or F*k*.
- m3: a new verify passes the never-fails check and the allow list (which refuses command substitution).
- m4: a red check after `e` stops at gate:limit again with no attempt (the `v` path); `passes` is set to false.
- m5: a verify can be replaced more than once; the run file keeps each change in order.
- m6: defer order: record in the run file, then save the patch, then reset. Each step can run twice.
- m7: `a <reason>` is new; plain `a` stays valid after a human commit with a new `## Changes` entry; reason is argv.
- m8: on approve the driver commits only `<specsDir>/<stage>/SPEC.md`.
- m9: the places that notice a spec change stay as now: implement, gate:plan-approve, gate:accept.
- m10: `run --stats` counts deferred tasks per run and per reason; an old run file counts zero.

The human confirmed after review 1 (Contract): the spec file is never task work; every plan read checks against
the approved spec; AC-14 covers only commits the driver made.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): task, plan, verify, gate, limit gate, attempt,
driver, run file, spec flow, allow list, deferred task, replaced verify, operator chat, run stats.

- **Deferred task** — as in the glossary (added in this change).
- **Replaced verify** — as in the glossary (added in this change).
- **Task base** (local): `taskBase`, HEAD when the task's first attempt started (v04 "Task diff").
- **Deferral patch** (local): `.claude/tmp/runs/<run id>/deferred-<task>.patch`, the task diff saved before the reset.
- **Spec reason** (local): the one line after `a` at gate:spec-approve after a change; it becomes the `## Changes`
  entry and the commit subject.

## Model and state transitions

No new status, step, gate or limit reason. New rows (task mode):

| `next` | Event | New `next` | Criterion |
| --- | --- | --- | --- |
| gate:limit (attempts, blocked, review loop), plan task | `d <reason>`, a task follows | implement:<next task> | AC-1 |
| gate:limit (same) | `d <reason>`, no task follows | gate:accept | AC-1, AC-2 |
| gate:limit, `--resume`, the stopped task already deferred | (no answer) | the next task's implement, or gate:accept | AC-13 |
| gate:limit (same) | `e <command>`, accepted | checks:<task> (no attempt, no implement call) | AC-3 |
| checks:<task> after `e` | red | gate:limit, same reason, no attempt | AC-10 |
| gate:spec-approve (after a change) | `a <reason>` or plain `a` | `returnTo` | AC-4 |
| gate:spec-approve (after a change) | `r` | `returnTo`, spec restored | AC-5 |

## Contract

**gate:limit answers** (reasons attempts, blocked, review loop; task mode; the stopped task is a plan task):

| Answer | Card label |
| --- | --- |
| `d <reason>` | `defer this task (its work is saved as a patch and reset; the next task starts)` |
| `e <command>` | `replace this task's verify (the checks run again; no attempt is counted)` |

The card's facts add `<task> verify: <command>` (never cut) and one line per earlier change:
`verify replaced <at>: <from> → <to>`. The invalid-answer text names `d` and `e` only where they apply.

**Defer** (`d <reason>`): the reason is the text after `d`, trimmed, 1–200 characters, no control character.
Refusals (invalid answer):
- no reason: `Answer d and the reason for deferring the task.`;
- too long or a control character: `The reason must be one line of at most 200 characters.`;
- the task base is not an ancestor of HEAD: `HEAD is not above <task>'s base <sha7>; move the branch back, then answer again.`

`d`, `e` where they do not apply are invalid; the invalid text then stays as today. Where they apply it is
`Answer r (retry, text may follow), v (fixed by hand), d <reason> (defer), e <command> (new verify) or c (cancel).`
1. The driver records the gate (`decision: "defer"`, `comment`: the reason, `reason`: the limit reason), sets the
   task's `deferred` (`patch`: the path, or null for an empty task diff), and writes the run file.
2. It writes the deferral patch once: the task diff since the task base (tracked changes, commits above the base,
   untracked files; `.claude/tmp/` and the stage's spec file left out), in the `git diff --binary` form, so
   `git apply` on the task base gives the work back. It writes a temp file and renames it. An existing patch is kept.
3. It resets: HEAD is the task base, the task diff is empty, `.claude/tmp/` is unchanged.

If step 2 or 3 fails (a git error, a full disk), the driver exits 1 with the error and the resume hint; the
deferral stays recorded. On `--resume` at gate:limit with the stopped task already deferred, the driver repeats
steps 2 and 3 without asking and goes on.

**Replace verify** (`e <command>`): the command is the text after `e`, trimmed. Refusals, in this order, through
the gate's invalid answer (the gate keeps waiting):
- empty: `Answer e and the new verify command.`;
- over 500 characters or a control character: `The verify must be one line of at most 500 characters.`;
- the same as the task's verify in tasks.json: `<task>'s verify is already this command; answer v to run the checks again.`;
- `neverFails`: `The new verify cannot fail (<pattern>); give a command that can fail.`;
- allow list refused: `The new verify is refused by the allow list (<why>). Add an entry to run.allowedCommands by hand, or give another command.`;
- allow list check failed: allow1's `The allow list check failed: <why>. …` (exit 1, the run keeps waiting).

Accepted: the driver records the gate (`decision: "replace-verify"`, `comment`: the new command, `reason`), adds
`{ from, to, at }` to the task's `verifyChanges`, sets `handFix` to the limit reason and `returnTo` to
`checks:<task>`, and writes the run file. Then it writes tasks.json: that task's `verify` is the new command and its
`passes` is false; nothing else changes. When the checks step finds that the newest gate record is this
replacement and tasks.json does not hold its `to`, it writes tasks.json again first.

The review prompt adds, per change, oldest first:
`A human replaced this task's verify at gate:limit: \`<from>\` → \`<to>\`.`

**Final check and fix tasks.** With no deferred task, both stay as today. With one or more, the final check runs
`.claude/bin/verify <ids>` (not-deferred plan tasks, plan order; only when the plan has 2+ tasks and one is not
deferred); an F*k* verify item is the same command, or empty and skipped when every task is deferred (`steps-check.ts:75`).

**gate:accept card** with deferred tasks: title `Accept: <stage> · <n> task(s), <d> deferred`; per deferred task,
in place of its usual line, `<task>: deferred (<limit reason>): <reason>; attempts <a>; patch <path>` (or
`…; no changes to keep`); `Final check: .claude/bin/verify <ids> (left out, deferred: <ids>) → <exit>`, or
`Final check: none (every task is deferred)`. The finished line adds `; deferred: <ids>` after the commit count.

**Spec change** (spec flow `branch` only; `specChanged` is unchanged). `toSpecApprove` and gate:spec-approve no
longer require a commit or a new `## Changes` entry. After a change, the card adds:
- `changed since the approval: +<a> −<d> lines; uncommitted: yes|no`;
- the diff of the approved blob against the working-tree spec, at most 200 lines, then `… <m> more lines`;
- answers `a <reason>` (`approve; the driver writes the ## Changes entry and commits the spec`), `r` (`restore the approved spec`), `c`.

The card's `source` is the blob id of the working-tree file, so an edit while the gate waits rebuilds the card.
- `a <reason>`: 1–120 characters, no control character. The driver checks tasks.json against the changed spec by
  `parsePlan(…, fresh = false)`. Then it records the gate (`approve`, `comment`: the reason). It writes
  `- <YYYY-MM-DD> — <reason> (approved at gate:spec-approve, run <id>)` right after the `## Changes` heading and one
  blank line; any text already there stays below it. If that section is missing, it adds the section at the end.
  It commits only the spec file: `normaliseHeader("docs", <stage>, "spec — <reason>")` (cut to 100 characters).
  `specApproved` becomes the new HEAD blob.
- plain `a`: today's rule. The spec has no uncommitted change, and its `## Changes` differs from the approved one.
  The plan check above applies too.
- `r` (text after it is kept as the record's comment): records `decision: "restore"`. It writes the approved blob
  into the spec file. If HEAD's spec differs from that blob, it commits only the spec file as
  `docs(<stage>): restore the approved spec`.
- At the first approval, text after `a` stays invalid, as today.
- If a commit of `a` or `r` is refused, the driver removes its gate record, puts the spec file back as it was before
  the answer, and exits 1 with `The spec commit was refused:\n<git output>\nFix the cause, then <resume hint>.`
- If the spec file is missing in the working tree, the gate exits 1: `<file> is missing. Restore it, then <resume hint>.`

**The spec file is never task work.** `<specsDir>/<stage>/SPEC.md` is never in a deferral patch, a reset or a
task commit. After `a` or `r` at gate:spec-approve, the open task (task base set, no commit) gets HEAD as its base.

**The plan is checked against the approved spec.** Every read of the plan (`--resume`, checks, review, `v`, `e`)
checks it against the `specApproved` blob, never the working tree.

**Run file** (all optional; an old file loads; a bad value is `run.json is malformed: <field>`):

| Field | Type |
| --- | --- |
| `RunTask.deferred` | `{ reason: string (1–200); limitReason: "attempts" \| "blocked" \| "review-loop"; at: ISO time; patch: string \| null }` |
| `RunTask.verifyChanges` | `{ from: string; to: string; at: ISO time }[]` (non-empty strings) |

New gate decisions: `defer`, `replace-verify` (gate:limit), `restore` (gate:spec-approve).

**`--stats`**: a totals line after `limit stops:`:
`  deferred tasks: <n> (attempts <a> · blocked <b> · review-loop <r>)`. `--stats --json` becomes `version: 4`.
Each run and `totals` gain `deferred: { total, byReason: { attempts, blocked, "review-loop" } }`.

## Constraints

- **Must not:** add a dependency, a status, a step, a gate or a limit reason. Check: review of `package.json`, `types.ts`.
- **Must not:** let a role write tasks.json; the driver writes one task's `verify` and `passes`. Check: AC-3 test.
- **Must not:** pass a reason or a command through a shell; git gets them as argv. Check: review; AC-11 test with
  `$(touch x)` in the reason.
- **Must not:** commit any file but the spec file at gate:spec-approve. Check: AC-4 test with another dirty file.
- **Must not:** write a deferral patch outside `.claude/tmp/runs/<id>/`, delete one, or put patch text into the run
  file. Check: AC-1 test; review.
- **Must keep:** an old run file (0.6.x) loads and goes on; the existing tests stay green. Changed assertions: v04
  AC-88 messages, the attempts/blocked/review-loop labels, stats `version` 3 → 4, the pinned totals block. Check:
  `pnpm test`, review of the test diff.
- **When goals conflict:** never lose the human's work > keep the run going > fewer answers.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN gate:limit (attempts, blocked or review loop) for a plan task is answered `d <reason>`, THE SYSTEM
  SHALL record the decision, write the deferral patch, reset the tree to the task base, and go to the next task's
  implement, or to gate:accept after the last task. Test: defer T1 of a two-task plan; T2 commits; the patch applies
  with `git apply` on T1's base; no commit holds T1's work.
- **AC-2:** WHEN the run reaches gate:accept with deferred tasks, THE SYSTEM SHALL run the final check with the ids of
  the tasks not deferred, and show the Contract's card lines (each deferred task, its reason, its patch, the left-out
  ids). An F*k* task SHALL run the same verify command.
  - With every task deferred, the run SHALL still reach gate:accept, with `Final check: none (every task is deferred)`.
- **AC-3:** WHEN gate:limit (same reasons, plan task) is answered `e <command>` and the command passes every check,
  THE SYSTEM SHALL keep the old command in `verifyChanges` and write the new one into tasks.json. It SHALL run the
  task's checks with no implement call and no attempt; green goes on to review and commit.
  - The review prompt SHALL say that a human replaced the verify.
  - A second `e` on the same task SHALL add a second entry, in order.
- **AC-4:** WHEN, in spec flow `branch`, the spec changed since its approval (committed or not) and gate:spec-approve
  is answered `a <reason>`, THE SYSTEM SHALL write the `## Changes` entry and commit only the spec file. It SHALL set
  `specApproved` to the new blob, and go to `returnTo` with the same plan; done tasks stay done. Before it, the
  driver SHALL show the card with the diff, and SHALL ask for no commit or entry first.
  - A plain `a` SHALL work as today when the human committed the change with a new `## Changes` entry.
  - IF the diff is over 200 lines, THEN the card SHALL show 200 lines, then `… <m> more lines`.
  - Test, the stop1 case: the spec changes at implement of attempt 2; after `a <reason>` the open task's base is
    the spec commit, and implement does not undo that commit.
- **AC-5:** WHEN gate:spec-approve after a change is answered `r`, THE SYSTEM SHALL write the approved blob back
  into the spec file, record `restore`, and go to `returnTo`. IF HEAD's spec differs from the approved blob (the
  human committed the change), THEN it SHALL commit the restore as `docs(<stage>): restore the approved spec`.
  The next check SHALL find the spec unchanged.
- **AC-6:** WHEN `run --stats` reads runs with deferred tasks, THE SYSTEM SHALL count them per run and per reason,
  in the text line and in JSON `version: 4`.
- **AC-7:** THE SYSTEM SHALL list `d` and `e` on the gate:limit card only for the reasons attempts, blocked and
  review loop, in task mode, for a plan task. Every new answer SHALL work at a terminal and with
  `--resume --answer`, and each SHALL be recorded in `run.gates` with its text.

### Unhappy path

- **AC-8:** IF `d` has no reason, a reason over 200 characters or with a control character, or comes for another
  reason, Q1 or F*k*, THEN THE SYSTEM SHALL refuse it as an invalid answer: nothing written, nothing reset, the
  gate keeps waiting (partner of AC-1, AC-7).
  - IF HEAD is not above the task base, THEN `d` SHALL be refused with the Contract's text, and nothing reset.
- **AC-9:** IF the new verify is empty, too long, not one line, the same as now, cannot fail, or is refused by the
  allow list, THEN THE SYSTEM SHALL refuse it with the Contract's text. tasks.json and the run file SHALL stay as
  they were, and the gate keeps waiting. A failed allow-list check SHALL exit 1 (partner of AC-3).
- **AC-10:** IF the checks after `e` are red, THEN THE SYSTEM SHALL stop at gate:limit again with the same reason
  and the check output, and count no attempt (partner of AC-3).
- **AC-11:** IF `a` cannot be taken, THEN THE SYSTEM SHALL refuse it as an invalid answer and change no file
  (partner of AC-4):
  - the plan does not cover the changed spec: `The changed spec cannot be approved with this plan: no task covers <ids> of the spec. Remove the criterion, answer p <reason> to rebuild the sub-tasks not done, or cancel.`;
  - plain `a` with an uncommitted change or no new entry: `Answer a and one line on why the spec changed; the driver writes the ## Changes entry and commits the spec.`;
  - a reason over 120 characters or with a control character.
  - IF the git commit of `a` or `r` is refused, THEN the driver SHALL remove its record, put the spec file back as
    before the answer, keep waiting, and exit 1 with the git output.
  - IF the spec file is missing at gate:spec-approve, THEN the gate SHALL exit 1 with the Contract's text.
  - IF the spec was given a criterion no task covers while gate:limit waited, THEN `--resume` SHALL still reach
    gate:spec-approve (at the next implement or gate:accept), and the refusal SHALL come there.
- **AC-12:** IF a run file has no `deferred` or `verifyChanges` (0.6.x), THEN THE SYSTEM SHALL load it, resume it,
  and count 0 deferred. IF either field is malformed, THEN it SHALL refuse the file with
  `run.json is malformed: <field>` (partner of AC-6).

### Edge cases

- **AC-13:** WHEN the driver dies after any defer step or after the `e` run-file write, THE SYSTEM SHALL on
  `--resume` finish the step with the same result. An existing patch SHALL not be overwritten; a missing tasks.json
  write SHALL be made before the checks.
- **AC-14:** WHEN the deferred task's diff holds untracked files or commits the driver made above the task base,
  the patch SHALL hold them, and the reset SHALL remove them from the tree and the branch. An empty diff SHALL give
  `patch: null` and the card text `no changes to keep`.
  - The spec file SHALL stay out of the patch, the reset and a task commit after `v` or `e` (Contract); the next
    implement or gate:accept shows it for approval.
  - IF the patch write or the reset fails, THEN the driver SHALL exit 1 with the deferral recorded, and `--resume`
    SHALL finish it.
- **AC-15:** THE SYSTEM SHALL update the docs, each merged spec with a `## Changes` entry (date, what, why: defer1).
  - v04: state table rows, AC-31, AC-88 (the commit-first rule replaced).
  - stats1: the totals line, JSON `version: 4`.
  - docs/GLOSSARY.md: Deferred task, Replaced verify.
  - README.md:200: `d` and `e`.
  - The drive skill (`templates/claude/skills/drive/SKILL.md`; the repo copy follows by `update`): how the chat passes `d <reason>`, `e <command>`, `a <reason>` and `r`.
  - The test checks each file for these words; `.claude/bin/trace v04` and `trace stats1` pass.

## Non-functional requirements

- `d`, `e`, `a <reason>` and `r` make 0 Claude calls. `d` writes at most one patch.
- The diff on the spec-approve card is at most 200 lines. A defer reason is at most 200 characters, a spec reason
  120, a new verify 500.

## Out of scope

- A second run or a fix run while a run waits (the lock stays); continuing a cancelled stage.
- Changing a task's text or criteria at gate:limit; a new plan after a spec change.
- Applying a deferral patch (the human runs `git apply`); a size limit for it.
- A later task that needs the deferred one: it fails its checks, and the human may defer it too.
- A commit the human made above the task base: AC-14 promises nothing for it.
- A spec edited while gate:limit waits: it is seen at the next implement or at gate:accept (m9). After `v` or `e`
  the checks, review and commit of that task run first; the commit leaves the spec file out (AC-14).
- Spec flow `merge`: spec-gate's own rules hold.
- `d` and `e` for the reasons fuse, decision, test conflict, tests changed, refused command.
- The process cleanup; other models; CHANGELOG.md and the version (the release commit does those).

## How to verify

```bash
pnpm typecheck && pnpm vitest run -t "defer1 AC-" && pnpm test
.claude/bin/trace --terms defer1 && .claude/bin/trace defer1
.claude/bin/trace v04 && .claude/bin/trace stats1
```

## Changes

- 2026-12-04 — AC-11: the refusal text for a plan that misses a changed criterion now says `answer p <reason> to
  rebuild the sub-tasks not done`. Why: replan1 adds the answer `p` at gate:spec-approve.

First version.
