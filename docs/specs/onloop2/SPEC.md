---
stage: onloop2
---

# The story report and the records of the answers stay true

## Purpose

Goal (the Owner, 23/12/2026): "A plan is written, and each of its points is walked. If at the end we find shortcomings and
mistakes, we change the spec, we write a new plan and we finish the work."

**Now.** `onloop1` is built: the operator chat answers the stops that `run.operatorAnswers` names, and each end of a story
writes one story report. Independent readers found places where the report or a record says a wrong thing. Examples: a killed
run says `stopped with old-test`; a rebased commit says `by hand`; the revert command also takes back later work; a second
`--accept-norm` writes a new author over an older entry of `norms.json`. In the project of agent-stack, the local build
`node bin/cli.mjs … --popup` leaves the sandbox, and the chat can change that build. The human reads only the report, so a
wrong line is worse than no line.

**After.** Each line of the report is a fact of the journals, the marks, the state or git, or it is not there. The records of an
answer keep each author and each reason. Only the installed program `agent-stack` runs a popup form outside the sandbox.

The rules of the report stay in one place: the Contract of [`onloop1`](../onloop1/SPEC.md). This spec names only what changes.
Everything that it does not name stays as `onloop1` and `approve1` say.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0022](../../adr/0022-the-yes-of-a-human-in-a-popup.md) | 2026-12-23 | Only the exact popup forms leave the sandbox; here only those of the installed program |
| [0023](../../adr/0023-human-on-the-loop-in-the-runner.md) | 2026-12-23 | The operator answers the named stops; the report names each author |

Decided here (the Owner, 23/12; closed):

- **The program says only what it knows.** A note that a later attempt did not repeat is "of an earlier attempt", never
  "repaired". A killed run "ended with no answer", whatever an old answer line says.
- **A question of an accepted run is accepted with it.** The yes on the run is the answer to its open questions.
- **The revert command names its end.** It ends at the commit that HEAD was when the report was written.
- **The answer to an old test costs one usual writer call.** `--allow-test` with `--comment` keeps the attempt.
- **The local build is no popup form.** Both entries of `sandbox.excludedCommands` name `agent-stack`, in each project. This
  takes a rule away and adds none.
- **Four texts name the popup form to every caller** (AC-6). This changes the decision "Only guard-bash tells about `--popup`"
  of `approve1`: the program and guard-file cannot tell the operator chat from a role. Its AC-7 stays: a refusal of guard-bash
  says no word `--popup` to a subagent or a role, and a popup form of a role is refused.

## Terms

- **Story report** — the Markdown file of each end of a story (glossary).
- **Yes line**, **Acceptance mark**, **Accepted norms**, **Attempt**, **Resume**, **Story state**, **Sandbox block** — glossary.
- **Operator chat**, **Operator's yes** — glossary.
- **Popup form** (local) — `agent-stack accept <run-id> --popup` or `agent-stack resume <run-id> [options] --popup` (`approve1`).
- **Comment line** (local) — the journal line `{ "type": "comment" }` of a `--comment` (`onloop1`).
- **Review note** (local) — a warning of a step line that `isReviewNote` of `src/switchboard/words.ts` accepts.
- **Killed run** (local) — a run whose `state.json` says `running`, and no live process holds the lock of the runs for it.
- **Run trailer** (local) — the line `Run: <run-id>` in the message of a commit.

## Model and state transitions

How a stop of the part "Decisions" ends when it has no comment line and no yes line (`onloop1`, with the change of AC-11):

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| stop of an end run or a fix run | a later run of the story has a state (it started) | `the end run r-… followed` / `the fix run r-… followed` | AC-11 |
| stop of an end run or a fix run | the later run has no state (it did not start) | `open` | AC-11 |
| stop with a yes line | the decision cannot be read | the line `<author> answered, and the decision cannot be read` | AC-11 |

## Contract

Only what changes. The rest is the Contract of `onloop1`.

**New lines of the story report** (`r-…` is a run id, `<text>` a quote):

- under "Done": the word `ended with no answer` for a killed run (AC-7);
- the line `- r-… had no guarantees` of `onloop1` also comes for a run whose journal has only the line `start` (AC-7);
- under "Decisions", under a stop: `  - <author> answered, and the decision cannot be read` (AC-11);
- under "Questions and review notes": `- review note of an earlier attempt, r-…: <text>` (AC-3) and
  `- question accepted with the run, r-…: <text>` (AC-3);
- under "Warnings and what is not proven": `- r-…: its journal is missing`, `- r-…: its acceptance mark is missing` (AC-8), and
  `- r-…: a yes line of .claude/tmp/workflow-runs/r-…/journal.jsonl has a decision that cannot be read` (AC-11);
- under "To undo", the line `- the whole story:` ends with the command `git revert --no-edit <began>..<head>` in backticks
  (AC-3). `<began>` and `<head>` are short shas of 7 characters.

**A decision that cannot be read.** A yes line has one when `decisions` is not a list, or one element of it is not an object,
or an object has none of `allowTest` (a list of texts), `acceptNorm` (a text), `moreUsd` (a number), `ruleFiles` (a list of
texts). An empty list can be read and says nothing, as today.

**The yes line of `--accept-norm`.** Its decision is `{ "acceptNorm": "<reason>", "norms": ["<name>[ <file>] is <value>", …] }`.
`norms` lists each measure that this resume wrote to `norms.json`, for example `"maxFileLines src/big.ts is 450"`. A yes line
with no `norms` (version 0.7.3) is read as today: the entries of `norms.json` with the same run and the same reason.

**The refusal when nothing is left to accept** (exit 1, nothing written):
`every broken norm is accepted already on this branch; go on with agent-stack resume <run-id>, with no --accept-norm`.

**The sandbox block.** `sandbox.excludedCommands` of the harness is `["agent-stack accept * --popup", "agent-stack resume *
--popup"]` in each project. The constant `OWN_POPUP_COMMANDS` goes away, and the parameter `ownProject` goes away from
`buildSandboxBlock`, `withDomains`, `buildSettings` and `buildHarnessFiles`.
`update` still asks `isAgentStackProject` (`src/claude/own-project.ts`) whether it takes the two old entries out. The merge of
`excludedCommands` (`mergeExcluded` in `src/claude/sandbox-merge.ts`) learns whether the project is agent-stack, and takes the
two old entries out there. In another project they are entries of the user and stay.

**The added words of four texts:** `or, in the operator chat, agent-stack accept <run-id> --popup`. Where a text already names
the run id (`src/guards/acceptance-mark.ts:54`), `<run-id>` is that id. The place of each:

- `src/guards/acceptance-mark.ts:54` and `src/cli.ts:116`: at the end.
- `src/guards/acceptance-mark.ts:125`: after `agent-stack accept <run-id> in their own terminal`, before `, then start with --after`.
- `templates/claude/hooks/guard-file.sh:82`: after `agent-stack accept <run-id>`, before `. Say in the report which run waits.`

## Constraints

- **Must not:** add a setting, an option, a dependency or a hook file. Under `templates/` only `guard-bash.sh` and
  `guard-file.sh` change. Check: review, `pnpm check:deps`.
- **Must not:** let a model write a line of the report. Check: review; the report module imports no role call.
- **Must keep:** every other line, order and word of the report, and everything of `approve1` and `onloop1` that this spec does
  not name. Check: their tests stay green, except the old tests named below.
- **Must keep:** a journal, a mark and a `norms.json` of version 0.7.3 are read as before. Check: AC-13 and the old tests.
- **Must keep:** no code file under `src/` over 300 lines; a function has at most 60 lines and complexity 10. Check:
  `.claude/bin/health`.
- **Must keep:** the hooks bash 3.2 compatible.
- **When goals conflict:** a true line > no line > a short line.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN the report lists commits, THE SYSTEM SHALL give each run the commits of its step lines and, when its view is `done`, the commits of that view, each once, in the task line and in "To undo"; a commit that no run claims and whose run trailer names a run of the story or a forgotten one SHALL have the label of that run (`task 3`, `task 2, forgotten by --from`); a run trailer of the plan run or of the spec run SHALL give `by hand` (partner: AC-9).
- **AC-2:** WHEN the report sums the cost of more runs, THE SYSTEM SHALL add the costs of their step lines in one list and round once; so the line `story` and the line `cost:` of the last block of `agent-stack story` give the same sum when each run of the story that started has a journal that can be read and a known cost, and no forgotten run started; for example three runs of $1.004, $2.004 and $3.004 give `$6.01` in both, not `$6.00`; the text of the line `cost:` SHALL not change (partner: AC-8).
- **AC-3:** WHEN a review note is not in the last step line of a `step` that had it before in the same run, THE SYSTEM SHALL write it once, as `- review note of an earlier attempt, r-…: <text>`; WHEN an open question belongs to a run whose acceptance mark `readMark` reads, THE SYSTEM SHALL write `- question accepted with the run, r-…: <text>` and SHALL not count it in the line `open`; the command for the whole story SHALL be `git revert --no-edit <began>..<head>`, where `<head>` is the short sha of HEAD when the report was written, and the list of commits SHALL end at the same commit (partner: AC-12).
- **AC-4:** WHEN a resume with `--accept-norm` goes on, THE SYSTEM SHALL write to `norms.json` only the broken measures that `judge` of `src/guards/accepted-norms.ts` gives as `missing` on the branch of the run, so each older entry keeps its `by`, `run` and `reason`; a measure whose value grew over its accepted value SHALL get an entry with the new value, as today; the yes line SHALL hold `norms` with these measures, and the report SHALL show under the accepted norm the entries of `norms`, each with the author of the yes line (partner: AC-13).
- **AC-5:** WHEN a resume with `--allow-test` answers a stop `old-test`, also with `--comment`, THE SYSTEM SHALL go on with the same attempt as the stop: after a stop at attempt 1 the writer is called with `model` of its role, after a later attempt with `onRetry.model`, as a resume with `--allow-test` alone does today; with `--comment` the run SHALL have as many attempts as the workflow allows, with this one counted; the comment SHALL reach the task text of the roles, and the reason of the stop SHALL reach the writer (partner: AC-14).
- **AC-6:** WHEN `generate` or `update` writes `.claude/settings.json`, in the project of agent-stack too, THE SYSTEM SHALL write the two entries of the Contract and no `node bin/cli.mjs` entry; `update` in the project of agent-stack SHALL take `node bin/cli.mjs accept * --popup` and `node bin/cli.mjs resume * --popup` out of the user's `excludedCommands` and keep each other entry of the user; the refusals of `src/guards/acceptance-mark.ts:54` and `:125`, the description of `accept` in `src/cli.ts:116` and the refusal of `templates/claude/hooks/guard-file.sh:82` SHALL each also say the added words, at the place that the Contract names (partner: AC-15).

### Unhappy path

- **AC-7:** IF a run is a killed run, THEN the report SHALL give it the word `ended with no answer`, whatever its last answer line says, also when it says `done`; IF a journal has a line `{ "type": "start", "guaranteed": false }`, THEN the report SHALL write `r-… had no guarantees` for that run, also with no answer line. A run whose lock has its id and a live pid stays `at work in another process`, and a state `stopped` keeps `stopped with <name>`. For the story itself the view of a killed run stays open, so agent-stack story stops at it as today.
- **AC-8:** IF the journal of the plan run or of the spec run is missing, THEN the report SHALL write `- r-…: its journal is missing`; IF the plan run or the spec run has no acceptance mark, THEN it SHALL write `- r-…: its acceptance mark is missing`; a run of the story with no journal and no state SHALL get no such line; a cost that is not known SHALL stay `not known` in each sum (partner of AC-2). IF the journal of the plan run is missing, THEN the spec run is not known, and no line SHALL tell of its journal or its mark; a mark that is there and cannot be read SHALL keep its one line of today.
- **AC-9:** IF git prints a line that is no commit (a signature line of `log.showSignature`) or a subject holds U+001E, THEN "To undo" SHALL list only real commits: git gets `--no-show-signature` and `-z`, the records are split at NUL, and a record that does not start with a sha of 40 or 64 hex characters is no commit (partner of AC-1).
- **AC-10:** IF a text holds a line break, a character that `src/utils/shown.ts` calls unsafe (U+2028, U+2029, a bidi control) or 500 000 rows of backticks, THEN the report SHALL still be written, `oneLine` SHALL make a space of each unsafe character, the line `result` SHALL be one line (in the report only: the lines that the command prints stay as they are), and the fence SHALL have one more backtick than the longest row; IF a file name of an acceptance mark holds a line break, THEN the task text of the next run SHALL show it with `shown`, and the mark SHALL keep the raw name.
- **AC-11:** IF no later end run or fix run of the story has a state, THEN a stop of an end run or a fix run SHALL end with `open` and count in the line `open`; a later one that has a state SHALL close it, also when a run with no state stands between them; IF a yes line under a stop has a decision that cannot be read, THEN the stop SHALL have one line `  - <author> answered, and the decision cannot be read` after the decisions of that yes line that can be read, and SHALL not be `open`, and the warnings SHALL name the run and its journal as the Contract says; `<author>` is `human` or `operator`, as in the other lines of a yes line.
- **AC-12:** IF the last step line of a `step` has a review note, THEN the note SHALL stay `- review note, r-…: <text>`, also when an attempt between did not have it, and also when the same text is gone from the last step line of another `step`; IF the acceptance mark of a run is missing or `readMark` cannot read it, THEN each open question of that run SHALL stay `- open question, r-…: <text>` and count in the line `open`; the reasons of `no command for the whole story` SHALL stay word for word, with `..HEAD` (partner of AC-3).
- **AC-13:** IF each broken measure of a resume with `--accept-norm` is accepted already on the branch, THEN the resume SHALL refuse with exit 1 and the text of the Contract, and SHALL write no line to the journal, no `norms.json` and no state; IF a yes line has `acceptNorm` and no `norms`, THEN the report SHALL find the entries by the run and the reason, as before (partner of AC-4).
- **AC-14:** IF a resume with `--comment` answers a stop that is not `old-test`, or has no `--allow-test`, THEN the attempt SHALL rise as today; IF `--allow-test` is refused, THEN nothing SHALL be written and the attempt SHALL not change (partner of AC-5).
- **AC-15:** IF the project of guard-bash is agent-stack, and the command is `node bin/cli.mjs accept <run-id> --popup` or `node bin/cli.mjs resume <run-id> [options] --popup`, THEN guard-bash SHALL refuse it with exit 2 and the line `Blocked: a popup form is the whole command, with --popup as its last word: it starts with node`, and SHALL answer neither `ask` nor `allow`; in another project the same command SHALL pass as today (partner of AC-6). A subagent and a role SHALL get the refusal of today first, with no word --popup. The refusal of node bin/cli.mjs accept|resume … with no --popup SHALL not say "add --popup to the same command"; the refusal of agent-stack accept|resume … SHALL stay word for word.

## Non-functional requirements

- The report starts no model call.
- The report of a story with one quote of 1 000 000 characters is written with no error.
- guard-bash starts no more processes for a command than at commit `c7943de2`.

## Out of scope

- Other rules of guard-bash, the container, the money limit, a new workflow, the text of the roles.
- A word `push` in `run.operatorAnswers`, so that the operator pushes the work branch with no question: a later story.
- **Known limit:** a popup that a human answered while the program counts the answer as the operator's (a hook input with no
  `cwd`, or a chat that stands in another project). It is rare and on the strict side.

**Stays as it is:** all else of the report; the terminal way of all decisions; the rule of a covered command; the texts of a
human, word for word.

## Old tests

These old tests contradict a decision above. Each task names its own at once, so the run stops one time:

- `tests/runner/onloop1-report.test.ts:92` expects `..HEAD` (AC-3 makes it `..<head>`).
- `tests/runner/onloop1-report-decisions.test.ts:148-149` expects that a run with no state closes a stop. The expected texts
  stay; the helper `reportFor` (lines 54 to 63) takes views, and the test gives its three runs the view `{ kind: "open" }` (AC-11).
- `tests/claude/approve1-excluded.test.ts:72` expects the `node bin/cli.mjs` entries in the project of agent-stack (AC-6).
- `tests/hooks/approve1-popup.test.ts:96-104` expects `ask` for `node bin/cli.mjs accept … --popup` in an agent-stack project (AC-15).
- `tests/hooks/approve1-closed.test.ts:63` lists `node bin/cli.mjs accept … --popup` among the forms that ask (AC-15).

Only two tasks change old tests: the task of AC-3, AC-11 and AC-12, and the task of AC-6 and AC-15. The other tasks change
none, so the story stops two times and not four times.

Repairs of tests that prove less than their title (no criterion; they go into these two tasks:
`tests/runner/onloop1-no-human.test.ts` into the task of AC-3, AC-11 and AC-12, the other three files into the task of AC-6
and AC-15):

- `tests/runner/onloop1-operator-yes.test.ts`, "resume --popup with AGENT_STACK_RUN set is refused …": compare the journal, the
  permission file and `norms.json` with what they were before the call, not a constant of the test.
- `tests/hooks/onloop1-policy.test.ts`: the tests of the session start give the hook a TMPDIR of the test; `SOMEONE` becomes
  `someone`.
- `tests/runner/approve1-repairs.test.ts:72` and `:80`: take `approve1 AC-1` out of the two titles.
- `tests/runner/onloop1-no-human.test.ts`: check each line of "Decisions"; none has `human` or `outside Claude Code`.

New cases of `onloop1` behaviour, in the new test files: a covered resume with `--accept-norm` gives the warning `the operator
accepted a broken norm: …`; the permission file keeps `"operator": true` when a human allows one more file after the operator;
a popup resume that the list does not cover writes no `operator` and no `by`; `accept --popup` with a bad list and with
`AGENT_STACK_RUN` set gets the refusal of the caller; the review notes come from the step lines, not from the last answer line;
an end run that follows a stopped end run closes its stop.

Code note with no criterion: the doc comment of `open` in `src/runner/story-report-types.ts:112` says no more than the code
does; `src/runner/story-report.ts:203` gets the missing space before `forgotten:`.

- The new text of the doc comment of `open`: what is open are the questions of the kind `open question` and the stops whose
  end word is `open`.
- `src/shared/command.ts:43`: the comment gives the reason "the sandbox exclusion matches only this form". Correct only this
  reason. `commandName` does not change: `tests/shared/command.test.ts:57` and `:66` expect `node bin/cli.mjs`.

## How to verify

New tests, one file per task: `tests/runner/onloop2-report.test.ts` (AC-1, AC-2, AC-7 to AC-10),
`tests/runner/onloop2-decisions.test.ts` (AC-3, AC-11, AC-12), `tests/runner/onloop2-records.test.ts` (AC-4, AC-5, AC-10 for
the task text, AC-13, AC-14), `tests/hooks/onloop2-installed.test.ts` (AC-6, AC-15). Each test is named `onloop2 AC-<n>: …`.

```bash
pnpm test -- -t "onloop2 AC-"
pnpm test
pnpm typecheck
```

## Documents

- `docs/specs/onloop1/SPEC.md`, the Contract: the word `ended with no answer` of a killed run, whatever the last answer line says
  (AC-7); the commits of a run and the labels of the run trailer (AC-1); the warnings of a missing journal and a missing mark
  (AC-8); a stop of an end run or a fix run is closed only by a later run that started (AC-11); the line of a decision that
  cannot be read (AC-11); the review note of an earlier attempt (AC-3); the question accepted with the run (AC-3); the command
  `git revert --no-edit <began>..<head>` in the form and in the rule of "To undo" (AC-1); the refusal when each broken norm is
  accepted already (AC-13); the yes line of `--accept-norm` with `norms`, and the report takes the entries from there (AC-4);
  the rule of a quote names U+2028, U+2029 and the bidi controls (AC-10).
- `docs/specs/approve1/SPEC.md`: each sentence that this story makes wrong. The popup form names only `agent-stack`
  (`:104-105`); the two entries are the same in each project (`:134-135`); question Q3 is closed, the operator of this
  repository uses the installed program (`:248-254`); "no refusal line tells them about `--popup`" holds for guard-bash only
  (`:29-30`); the decision "Only guard-bash tells about `--popup`" (`:56-58`) has the change of the Decisions above; "the user
  removes it by hand" (`:189`) gets the exception: in the project of agent-stack `update` takes the two old entries out.
- `docs/adr/0022-the-yes-of-a-human-in-a-popup.md`, the Consequences: the same two facts (`:41` about the refusal lines, `:44`
  about the entry that is removed by hand).
- `README.md`: (a) steps 7 and 8 of the operator: guard-bash lets the chat push only a branch `release/<name>`; this push and
  the pull request each open a popup, because `permissions.ask` names them; for another branch name the human pushes. An Owner
  who wants no question moves these entries from `ask` to `allow`; `agent-stack` then prints a warning about it. (b) The list
  "guard-bash refuses the popup form": for an answer that `run.operatorAnswers` names, only the mode `plan` is refused. (c) The
  line under the table of `resume`, and step 2 of "A story": the operator's yes is a third way. (d) No sentence tells the reader
  to write `node bin/cli.mjs` for a popup form (now lines 99 and 606).
- `docs/GLOSSARY.md`, the entries **Resume** and **Cost limit** (see Open question 2): a human at a terminal or in the popup, or
  the operator when `run.operatorAnswers` names the answer (never `--more-usd`). **Resume** also says: an answer to `old-test`
  with `--allow-test` keeps the attempt, also with `--comment` (AC-5).
- `docs/architecture.md`, the table of the building blocks, the rows Gate and Night: a human at a terminal or in the popup, or
  the operator when `run.operatorAnswers` names the answer (never `--more-usd`).

## Open questions

None. The two questions of the first text are closed, as the spec recommended:

1. The line `story` counts a forgotten run that started, and the last block of `agent-stack story` does not; AC-2 says when the
   two sums are equal.
2. No glossary entry "Added money": the fact stands in **Resume** and **Cost limit**.

## Changes

- 2026-12-24 — first text, from the goal of 23/12 (23 points checked against commit `c7943de2`).
- 2026-12-24 — corrections after a check of the spec against the code by ten readers: one rule for the review notes (AC-3,
  AC-12), the cap of the attempts (AC-5), one more old test, two tasks that change old tests, the places of the added words.
