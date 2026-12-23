---
stage: findings1
---

# A finding of the reviewer is not lost

## Purpose

Goal (the Owner, 23/12/2026): "И нужно нам разобраться что не закрыто по проверкам" (we must find out what the checks leave
open), and "я диф не читаю сейчас никогда" (I never read the diff now).

**Now.** Only a critical finding, a failed verdict or "the verify does not prove" sends work back. The file of the reviewer does
not say what is critical, so it called wrong behaviour a warning or a suggestion because it is rare, and the code was
committed. After a red review the writer gets only what blocks. In 4 of 7 red reviews since 22/12 that was one line, `spec: fail`
or `the verify does not prove the task`, and the findings that explain it went only to the journal. The next reviewer does not
know what the last one found.

Of 42 defects that got through green checks since 15/12, 15 were in work of the runner. In 6 of these 15 a reviewer had named
the defect (two blind readers and an arbiter; a judgement, not a measure). The Owner does not read the diff, so nobody else
acts on such a finding.

**After.** Wrong behaviour is a critical finding, also in a rare case, so the program sends it back as it does today. The writer
and the next reviewer get all findings. A run whose code only `lint` saw has no guarantees. The reviewer of a whole story hears
which old tests a human allowed a run to change.

**Replay of 5 cases** from the journals (22 and 23/12), if the reviewer had called them critical:

| Run, attempt | What the reviewer said | Then | Now |
| --- | --- | --- | --- |
| `r-20261223-154524`, 1 of 2 | warning: a commit message is refused | committed | back to the writer |
| `r-20261223-155526`, 1 of 2 | warning: a second try adds the money twice | committed | back to the writer |
| `r-20261223-165259`, 3 of 4, red | suggestion: a match by a part of a name; the writer did not hear it | committed | the writer hears it |
| `r-20261223-020327`, 2 of 2 | suggestion: money is written although the resume refuses | committed | stop `attempts-used`; the operator answers |
| `r-20261223-150248`, end run | suggestion: the story prints a command that is refused | story done | red end run, then the fix run |

The sixth case is a copied rule (17/12). It stays a warning.

**The price** is not measured. One return costs 8 to 10 minutes and $0.4 to $1.8 in a single task (a guess from the first
attempts of three runs). The live check counts it.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | What a red step does stays data of the switchboard; no new key |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | A story is a list of usual runs; the facts of the story reach a run in its text |

Decided here, each with its reason:

- **A clear severity, not a new key.** The first draft had a key that sends a warning back. It needs a new rule of the
  switchboard and a change of an old test, and it can use up the attempt that a later red step needs. The program already
  sends a critical finding back; the reviewer only did not know when to say it.
- **A warning is what costs later, not what is wrong now:** a copied rule, a weak test. It stays in the answer of the run. The
  operator reads it and starts a repair or writes down why not.
- **All findings go to the writer, the blocking ones first.** A writer that knows only `spec: fail` guesses. The line above the
  others says when to mend one, so the text around the red text needs no change, also in a fix run.
- **`lint` proves nothing about behaviour.** The new label is true and stops nothing: CI still runs the tests.

### Weak points

1. **The reviewer can be wrong.** A false critical finding costs an attempt, or a stop that the operator answers with
   `resume --comment`. Known so far: one false critical finding (`r-20261223-145443`); this spec removes its cause (AC-3).
2. **No test proves a rule for a model.** The live check counts what the reviewer says.
3. **A defect that no reviewer names is not found by this:** 9 of the 15. The real run (`evidence1`), the planted defects
   (`planted1`) and the hidden acceptance are for them.
4. **`lint` is known by its name.** A type check under another name (`typecheck`) still counts as a proof.

## Terms

- **Step**, **Attempt**, **Red step**, **Run with no guarantees**, **Allowed old test** — glossary.
- **Red text** (local) — the reason of a red review, in the form of the Contract.
- **Review note** (local) — a line of the journal that starts with `review warning:`, `review suggestion:` or `review:`.

## Model and state transitions

No new state. A review ends as today:

| The review | Attempt left | What follows |
| --- | --- | --- |
| something blocks | yes | red; back to the step of `onRed`, now with the whole red text |
| something blocks | no | stop `attempts-used`; its reason holds the whole red text |
| something blocks, the step has no `onRed` | — | stop `blocked`; in a story the fix run gets the whole red text |
| nothing blocks | — | green; the notes are in the answer |

## Contract

**The red text.** First the blocking items, as today, one per line. When the review has more to say, then the line
`also found, these do not block; mend one only when it explains an item above or is a small change in the same place:`, then
`the verdict on the spec is unclear` when it is, then each other finding as `<severity>: <text> (<file>:<line>)`, in the order of
the reviewer. The place is left out as today when the finding has none.

**The earlier findings.** The last review is the newest record of the same step in this run with the outcome `red` or `ok`. A
record with another outcome (no usable answer, `aborted`, `cost-limit`, `blocked`) is passed over, and the one before it counts.
The prompt of the next reviewer of the step holds, in the data tag `earlier_findings`, the red text of the last review; when it
was green, its review notes, one per line. Outside the tag stands:
`The last review of this step found the items in earlier_findings. Check each one against the diff. Report an item again, with
its severity, when it is still there. Leave out an item that an answer in the task text settles.` With no last review, or with
one that found nothing, the prompt is the prompt of today, byte for byte. After a resume of a review that has no step to go back
to, the reviewer also gets the red text as the feedback, as today; the text then stands there twice.

**The guarantee.** A command that ended with exit 0 counts for the guarantee when its name is not `lint`, `generate`, `norms` or
`plan-check`. The command of the task (`task-verify`) does not count either when its whole text is the text of the command `lint`:
a fix run after a red `lint` gets that text. All else about the place of the command stays: after the last writer, after the last
`generate` that ran, after the last hand change of a human, before the commit. When no command counts, but `lint` ended with
exit 0 at that place, the warning of the run is `only lint ran after the code was written, no test: this run has no guarantees`;
else it is the text of today. `agent-stack switchboard` follows the rule of the names: a workflow with only `lint` after a step
that writes code gets the warning `step "<step>" writes code; only lint after it, no test: this workflow has no guarantees`, and
in the diagram `only lint after "<step>":<br/>this workflow has no guarantees`.

**The story line** about such runs: `no guarantees: <ids>; the warnings of each run say why`.

**The text of the end run of a story** gets, after the list of the tasks, one line for each run of the story with a permission of
a human: `- a human allowed run <id> to change old tests: <paths>`. For a permission file that cannot be read the line is
`- the permission file of run <id> cannot be read`. The lines stand in the order of the runs. When at least one line names paths,
this sentence comes after the last line: `Do not report that these files changed. Report a check that is gone or weaker and that
the spec does not explain.`

**The severity**, in `templates/claude/agents/code-reviewer.md`, item 5 of "How to review":

- `critical`: the program does the wrong thing in a case that can happen, also a rare one; or it loses data, money or an answer
  of a human; or it opens a hole; or a criterion is not met. The finding names the case: the input or the state, and the wrong
  result. With no such case it is not critical. Also critical: a fact that the text of a document task orders and that is missing
  or wrong, and all that a rule below or the prompt calls critical.
- `warning`: the code does the right thing today, and the change costs later: a copied rule, a test that proves little, a wrong
  comment, a wrong document that the task did not order.
- `suggestion`: all else.

## Constraints

- **Must not:** change `isBlocking`, the names of the stops, the exit codes, or the form of the answer of a reviewer. Check:
  `tests/roles/answer-parse.test.ts`, `tests/runner/workflow.test.ts`.
- **Must not:** add a key to the switchboard. Check: the diff of `templates/switchboard/` is empty.
- **Must keep:** every old test green, unchanged. Check: CI.
- **When goals conflict:** no lost finding > fewer attempts > short prompts.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN a review is red and has findings that do not block, or the verdict `unclear`, THE SYSTEM SHALL put the whole red text into the step line of the journal, into the feedback of the next writer, into the reason of the stops `attempts-used` and `blocked`, and into the text of the fix run of a story (partner: AC-6).
- **AC-2:** WHEN a reviewer is called for a step that has a last review with a finding, also after a resume or a kill, THE SYSTEM SHALL give it the earlier findings and the sentence of the Contract (partner: AC-7).
- **AC-3:** WHEN the end run of a story starts and a human allowed old tests in a run of the story, THE SYSTEM SHALL name each such run and its paths in the text of the end run (partner: AC-8).
- **AC-4:** WHEN a story ends done and a run of it has no guarantees, THE SYSTEM SHALL print the story line of the Contract.

### Unhappy path

- **AC-5:** IF a run changed code and no command that counts for the guarantee ended with exit 0 at the place that counts, THEN the answer SHALL say `guaranteed: false` with the warning of the Contract; IF a workflow has only `lint` after a step that writes code, THEN `agent-stack switchboard` SHALL print the warning of the Contract and end with exit 0.
- **AC-6:** IF a red review has nothing besides the blocking items, THEN the red text SHALL be the text of today, with no line `also found` (partner of AC-1).
- **AC-7:** IF there is no last review of the step, or it found nothing, or its reason or its notes are no texts, THEN the prompt SHALL have no tag `earlier_findings`, and the review SHALL run (partner of AC-2).
- **AC-8:** IF a permission file of a run of the story cannot be read, THEN the text of the end run SHALL say so and the end run SHALL start (partner of AC-3).

## Non-functional requirements

- No new model call and no new process.

## Out of scope

- A return for a warning, and a key for it: the operator acts on the warnings that are left.
- The end run after a fix run gets no findings of the end run before it: the fix run got them, and the diff is read again.
- A run that `story --from` forgot: its permission is not named. The task line already says `done by a human, by hand`.
- A permission of the operator (`onloop1`): its line in the text of the end run belongs to that story.
- A list of accepted violations (`eslint-suppressions.json`, a baseline) that a writer makes longer: no such case was seen. Backlog.
- The model of the reviewer when the writer has the same one after a retry, and the report of the writer in the prompt of the
  reviewer: `planted1` measures both first.

## Old tests

No old test changes. These old tests limit how the code may be written:

- `tests/roles/roles.test.ts:139-144`: the notes of a red review stay in `call.warnings`; `:581-629` and
  `tests/roles/reader-story.test.ts:22-27`: a prompt with no new fact stays byte for byte.
- `tests/checks/empty-command.test.ts:192-196`, `tests/checks/norms.test.ts:198-205`: a `generate` after the test takes the
  guarantee away; the text of the warning when no check ran.
- `tests/runner/story-repairs.test.ts:157`: the start of the story line about runs with no guarantees.
- `tests/runner/story-end.test.ts:32`: a fix run leaves out the commands of `atEnd`.
- `tests/runner/workflow.test.ts:171-178`: no name of a step in quotes in `src/runner`, `src/guards`, `src/checks`, `src/journal`.

## How to verify

```bash
pnpm vitest run -t "findings1 AC-"
pnpm typecheck
.claude/bin/trace findings1
```

Live, by the operator, after the harness here has the new file of the reviewer: the next 10 runs of `task`. Count the red reviews,
the critical findings that were wrong, and the warnings in done runs that say wrong behaviour. The numbers go to `docs/metrics/`.

## Documents

- `templates/claude/agents/code-reviewer.md`: item 5 of "How to review", the text of the Contract.
- `docs/GLOSSARY.md`: changed **Run with no guarantees** (what counts) and **Review as triage** (the program acts on a critical
  finding, the operator on a warning; the Owner reads the report, not the diff).
- `docs/architecture.md`: what a review sends back, and to whom.
- `README.md`: "no guarantees" also when only `lint` ran.
- `CHANGELOG.md`: the entry of the release.

## Open questions

None.

## Changes

- 2026-12-23 — First version, by the operator, from the analysis of the escaped defects.
- 2026-12-23 — After a point check by three readers: which review is the last one; the line above the findings that do not block says
  when to mend one; a wrong fact in a document task stays critical; `task-verify` with the text of `lint`; the texts of the diagram
  and of an unreadable permission file.
- 2026-12-23 — After three reviews: the key `backOnWarning` is gone. It broke an old test and could turn a done run into a stop; a
  clear severity gives the same return with no code. The lists of accepted violations went to the backlog.
