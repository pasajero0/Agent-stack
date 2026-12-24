---
stage: onloop1
---

# Human on the loop: the operator answers, the human reads one report

## Purpose

Goal (the Owner, 23/12/2026): the work stops for the human only in a critical case. At the end the human sees the whole
picture: what was done point by point, the remarks and the decisions. Then a part is repaired, or the spec changes and
the cycle starts again.

**Now.** Three answers always wait for a human: `accept`, `resume --allow-test` and `resume --accept-norm`. On 23/12 the
work stood 2 h 08 min at 11 requests, and the runner worked 4 h 05 min. The Owner gave each yes without reading. ADR 0005
says that the operator answers the gates with the recommended answer, but the runner does not know it. A story that
ends prints counts; it does not say what was decided.

**After.** The Owner names in `.claude/gates.json` → `run.operatorAnswers` the answers that the operator chat gives
itself. For these, guard-bash answers `allow` instead of `ask`: no popup opens, and the work goes on. The records call
each such answer the operator's, never a human's. At each end of a story the program writes one report. The human reads
it, then merges or asks for a change.

**Always a human, whatever the setting says:** more money, a changed rule file, `accept` of a run with no guarantees, a
push to the base branch, merge, tag, publish, delete, and the protection settings.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0005](../../adr/0005-operator-closes-gates.md) | 2026-11-27 | The operator answers the gates with the recommended answer; hard stops stay with the human |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | A decision lives in `.agents/accepted/`, never only in the state of a run |
| [0022](../../adr/0022-the-yes-of-a-human-in-a-popup.md) | 2026-12-23 | Only the exact popup forms of `accept` and `resume` leave the sandbox |

Decided here, each with its reason:

- **A list of named answers, not one switch.** The three answers carry different risk, so the Owner opens each one alone.
  Only the Owner edits `gates.json`; no chat and no role can widen the list.
- **The same popup form.** The operator runs the command of `approve1`, with `--popup`. No new form leaves the sandbox.
- **The hook decides, and the program decides again.** guard-bash opens the popup or not. The program writes the records, so
  it finds out itself whose yes it is. Both read the same key by the same rule, and one table of cases tests both.
- **The operator gives a reason for an old test.** An old test is the guard that a writer could make weak. So
  `--allow-test` of the operator needs `--comment`, and the reviewer checks each lost check against that reason.
- **The roles are told the truth.** "A human allowed" gives an answer more weight than an answer of the operator has.
- **One flag for the old tests of a run, not one name for each file.** When the operator allowed one of them, the roles hear
  about all of them as the operator's. The reviewer is then too strict, never too soft. The report names each author.
- **The report needs no setting.** A human in the loop reads it too.
- **The session start tells the chat the mode.** ADR 0005 was lost when the runner was built again, because it lived only in
  documents. Now a hook reads the key, so each new chat knows it.

### Weak points

1. **The operator can accept weak work.** Its yes is no second pair of eyes. What holds: another role reviewed each accepted
   run, CI runs on the pull request, only a human merges, and the report names each such yes and how to undo the commits.
2. **One rule in two languages** (bash and TypeScript). The table of cases is one file, and it runs against both.
3. **A wrong line in the report is worse than no line.** So facts come only from the journals, the marks and git. A text of a
   role or of the operator is shown as a quote.
4. **A resume with only `--comment` is open to each caller.** So `operator` in a comment line means "a call from Claude Code or
   from a run". It does not prove that the operator chat made the call. `human` means only that no variable of Claude Code or of a
   run was set: a caller that takes them away is written down as a human. So the report does not say `human` for it, but
   `answered from outside Claude Code`.

### Live probe

- **P1 — open.** Does a hook answer `allow` run the popup form with no question and outside the sandbox, in `auto` mode? On
  23/12 the same form ran outside the sandbox after `ask` and a yes (`approve1`, fact F1); with `allow` it is not checked. The
  operator checks P1 after a human updated the harness. If a question still opens, the Owner adds two `permissions.allow` rules
  for the popup forms.

## Terms

- **Operator chat** — the main Claude Code chat of the human (glossary). Not a subagent, not a role of a run.
- **Run modes** — how much of a run the human decides (glossary); this spec builds "human on the loop".
- **Acceptance mark** — `.agents/accepted/<run-id>.json` (glossary).
- **Yes line** — the journal line of a resume with a decision (glossary).
- **Popup form** (local) — the whole command `agent-stack accept <run-id> --popup` or `agent-stack resume <run-id> [options]
  --popup`, as `approve1` defines it.
- **Operator's yes** (local) — a yes that the operator chat gives itself, because `run.operatorAnswers` names the decision.
- **Covered command** (local) — a popup form that an operator's yes is enough for; the rule is in the Contract.
- **Comment line** (local) — one journal line `{ "type": "comment" }` for the `--comment` of a resume.
- **Story report** (local) — the Markdown file that the program writes at each end of a story.

## Contract

**The key.** `.claude/gates.json` → `run.operatorAnswers`: a list with any of the words `accept`, `allow-test`,
`accept-norm`. No key and an empty list mean the same: a human answers. Another word or another type is a mistake.

**The rule of a covered command.** All of these hold:

1. It is a popup form of the operator chat, and the permission mode is not `plan`.
2. `accept`: the list has `accept`, and `guaranteed` of the last answer line of the run is not `false`.
3. `resume`: it has `--allow-test` or `--accept-norm`; the list has the word of each of these two that is given; there is no
   `--more-usd` and no `--rule-file`.

For a covered command guard-bash does not check the other permission modes and not `mode: autonomous`: there is no popup to
show. It prints `{ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason } }`
and ends with exit 0. The reason is the text of the popup (`approve1` AC-1, AC-2) without its sentence "Yes writes the
acceptance mark …", then ` The operator answers: run.operatorAnswers in .claude/gates.json names <words>.` `<words>` are the
words that cover this command, in the order `accept`, `allow-test`, `accept-norm`, joined with `, `. This sentence comes after
the cut to 600 characters.

**The list is read at each call.** A changed `gates.json`, or a new acceptance mark, while a run is stopped is a changed rule
file: the next resume of that run waits for a human. So the Owner sets the list, and the operator accepts runs, when no run is
stopped.

**The records:**

- acceptance mark and yes line: `by` is `popup`, `terminal` or `operator`;
- `.agents/accepted/<run-id>.tests.json`: a new optional key `"operator": true`, when the operator allowed one of `paths`;
- `.agents/accepted/norms.json`: a new optional key `"by": "operator"` of an entry. `--accept-norm` accepts only the broken
  norms that no entry accepts yet, so an older entry keeps its author and its reason. The yes line of `--accept-norm` is
  `{ "acceptNorm": "<reason>", "norms": ["<name>[ <file>] is <value>", …] }`, and the report takes the entries from `norms`.
  A yes line with no `norms` (version 0.7.3) is read by the run and the reason. When each broken norm is accepted already, the
  resume refuses with `every broken norm is accepted already on this branch; go on with agent-stack resume <run-id>, with no --accept-norm`;
- comment line: `{ "type": "comment", "time", "run", "by": "human" | "operator", "text" }`, the text as given.

A file with no new key is read as before: the decision is a human's.

**The texts for the roles and the warnings**, when the operator decided. A human's texts stay word for word:

| Human | Operator |
| --- | --- |
| `accepted by a human` | `accepted by the operator` |
| `A human allowed this task to change these old test files: <paths>` | `The operator, not a human, allowed this task to change these old test files: <paths>` |
| `A human answered after a stop: <text>` | `The operator answered after a stop: <text>`; each line break of the text is a space here |
| `old test files changed with the permission of a human: <paths>` | `old test files changed with the permission of the operator: <paths>` |
| `a human accepted a broken norm: …`, `norm accepted by a human: …` | `the operator accepted a broken norm: …`, `norm accepted by the operator: …` |
| the text of the end run of a story (`findings1`): `- a human allowed run <id> to change old tests: <paths>` | `- the operator, not a human, allowed run <id> to change old tests: <paths>` |
| the prompt of a reader: `A human accepted these norms on this branch. They are decided: do not report them.` | for the entries of the operator: `The operator, not a human, accepted these norms on this branch. Report one when its reason does not hold.` |

In the text of the end run the last sentence is `Do not report that these files changed. Report a check that is gone or weaker and
that the spec does not explain.` for both.

When a human allowed one old test of a run and the operator another, the roles hear one line with all paths, once: the
operator's. A reader of a run with `"operator": true` also gets this rule outside the task text, because the task text is data for it:
`The operator, not a human, allowed changes of old tests. A check that is gone or weaker is a critical finding, unless the
operator's reason names that check and says why it must change.`

A `--comment` is a human's only when none of `CLAUDECODE`, `AGENT_STACK_RUN` and `AGENT_STACK_OWNER` is set; else it is the
operator's. This does not depend on the list.

**The story report:** `.claude/tmp/workflow-runs/story-<plan-run-id>.report.md`, in English. Each end of a story writes it
again as a whole. It is about the spec run, the plan run and each run of the story, also a run that `--from` forgot: the story
state keeps the entry of such a run in the optional key `forgotten`. Its form, with each kind of line once (this is not one real
story):

```markdown
# Report of the story r-20261223-152604

- result: story done
- branch: feat/x; the runner did not push it
- tasks: 2 of 4 done, 1 of them by hand
- story: 28.8 min, $6.06, 6 runs, 1 of them forgotten by --from
- plan run r-20261223-152604: 13.2 min, $5.59; spec run r-20261223-150422: 9.6 min, $3.80
- open: 1 question, 1 stop

## Done, point by point

- task 1, `<title>`: done; criteria AC-1, AC-2; commits b413335; 10.0 min, $1.79; runs r-…
- task 2, `<title>`: done by hand; criteria AC-3
- task 3, `<title>`: stopped with old-test; criteria AC-4; 1.5 min, $0.38; runs r-…
- task 4, `<title>`: not started; criteria AC-5
- end run r-…: done; 1.5 min, $1.07

## Decisions

- r-… (spec), accepted: operator
- r-… (task 1), stop `blocked`: `<reason>`
  - operator answered: `<comment>`
  - operator answered, and the decision cannot be read
- r-… (task 1), stop `old-test`: `<reason>`
  - operator answered: `<comment>`
  - operator allowed old tests: `a.test.ts`, `b.test.ts`
- r-… (task 2), stop `attempts-used`: `<reason>`
  - answered from outside Claude Code: `<comment>`
- r-… (task 2), stop `old-test`: `<reason>`; forgotten by --from
- r-… (task 3), ended with no answer line
  - human added money: $2.00
- r-… (task 3), stop `old-test`: `<reason>`; open
- r-… (end run), stop `blocked`: `<reason>`; the fix run r-… followed

## Questions and review notes

- open question, r-…: `<text>`
- answered question, r-…: `<text>`
- review note, r-…: `<text>`
- review note of an earlier attempt, r-…: `<text>`
- question accepted with the run, r-…: `<text>`

## Warnings and what is not proven

- no step of the end workflow runs: test; CI decides
- the last end run did not run: build
- r-… had no guarantees
- task 2 was done by hand: no run checked it
- r-…: 1 line of its journal cannot be read
- r-…: its journal is missing
- r-…: its acceptance mark is missing
- r-…: a yes line of .claude/tmp/workflow-runs/r-…/journal.jsonl has a decision that cannot be read
- warning, r-…, r-…: `<text>`

## To undo

- the whole story: `git revert --no-edit <began>..<head>`
- 4c4f16c `<subject>`: task 3
- abbbb94 `<subject>`: by hand
- before the story: plan run 880d1b9; spec run 99781c0
```

The rules of the report:

- All five headings are always there, in this order. An empty part says `none`.
- `result` is `story done`, or `stopped: ` and the first line of the stop without `story stop: `.
- The minutes and the cost of a run come from its step lines. With no step line, or with a step line that has no number of
  seconds or an unknown cost, the value is `not known`, never 0. With no known spec run it says `spec run: not known`.
- The line `story` gives the minutes, the cost and the number of the same runs: the runs of the story and the forgotten ones that
  started. The plan run and the spec run are not in it; they have the next line.
- **Done.** The word of a task, an end run or a fix run comes from what git and the state say of its newest run: `done`;
  `stopped with <name>`; `aborted`; `ended with no answer` (killed, whatever its last answer line says); `did not start`; `at work in another process`;
  `not counted: <why>` (a lost commit, a difference, a state that cannot be used). A journal that says `done` is not enough.
- **Decisions** are in the order of time. Under a stop comes each comment line and yes line before the next answer line, with its
  author. A stop with no such line ends with the first of these that is true: `went on with no recorded answer` (its journal has
  more step or answer lines); `forgotten by --from`; `the end run r-… followed` or `the fix run r-… followed` (a later run of the
  story came after a stop of an end run or a fix run); `open`. Only this last word counts in the line `open` of the head. A
  later end run or fix run closes such a stop only when it started (it has a state). A yes line whose decision cannot be read
  gives the line `  - <author> answered, and the decision cannot be read`, and the stop is not `open`.
- A comment line or a yes line that follows no stop stands under `r-… (task n), aborted` or `r-… (task n), ended with no answer
  line`. Added money and changed rule files of a yes line are decisions too. An accepted norm shows its reason and its entries in
  `norms.json`.
- An author is `operator`; or `human` for `popup`, `terminal` and a mark with no `by`. A comment line with `human` says `answered
  from outside Claude Code`. Another value is told under "Warnings and what is not proven", with its file.
- A question is open when the last answer line of its run has it (in `questions`, or in `warnings` with the prefix of a
  question), or a step line after that answer line has it, and no comment line comes after. In a journal with no answer line each
  step line counts. Each question is told once for a run, without the prefix. A question of a run whose acceptance mark can be
  read is `question accepted with the run`: it is not counted in `open`.
- The review notes come from the step lines, each once for a run, so a comment does not hide them. A note that is not in the
  last step line of a `step` that had it before is `review note of an earlier attempt`.
- The same warning of more runs is one line with the ids of the runs.
- The plan run and the spec run get `its journal is missing` and `its acceptance mark is missing` when the file is not there.
- The commands that did not run: `no step of the end workflow runs: <names>; CI decides` for the names of `atEnd` that the end
  workflow has not; `the last end run did not run: <names>`, or `no end run ran: <names>`, for the commands of the end workflow.
- The commits of a run are those of its step lines and, for a view `done`, those of the view, each once.
- "To undo" lists the commits of `<began>..<head>`, the newest first; `<head>` is the short sha of HEAD when the report was
  written, and the command for the whole story ends there. A commit of no run is `by hand`. A commit whose message has the
  trailer `Run: <run-id>` of a run of the story or a forgotten one gets the label of that run; of the plan run or the spec run
  it is `by hand`; of a run that is not in this story it says `run r-…, not of this story`. When `began` is not in the
  history of HEAD, or the range has a merge commit, there is no command for the whole story: the part says why, and lists only the
  commits of the runs that are in the history of HEAD.
- A quote is one code span on one line: each line break, control character, U+2028, U+2029 and bidi control is a space, and the fence has one more backtick
  than the longest row of backticks in the text. Nothing is cut.

**The story command** prints `report: <path>` before its last block of lines, at each end that prints such a block. A refusal
before the first run, and the line `aborted: no later run was started`, write no report.

**The session start hook** prints four lines when the list is valid and not empty (AC-8).

## Constraints

- **Must not:** open `.agents/accepted/`, the run folders or `gates.json` to Edit, Write, a role or a subagent. Check:
  `tests/hooks/accepted-guard.test.ts`, the sandbox tests.
- **Must not:** change the sandbox block, add a hook file, add a dependency. Check: review, `pnpm check:deps`.
- **Must keep:** everything of `approve1` for a command that is not covered, except the author of a comment (AC-5). Check: its
  tests stay green.
- **Must keep:** the exit code and the last lines of `agent-stack story`. Check: `tests/runner/story-*.test.ts`.
- **Must keep:** the hooks bash 3.2 compatible.
- **When goals conflict:** a human for the critical case > no stop for the rest > short texts.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN the operator chat runs a covered `accept <run-id> --popup`, THE SYSTEM (guard-bash) SHALL answer `allow` with exit 0 and the reason of the Contract, and SHALL open no popup (partner: AC-9).
- **AC-2:** WHEN the operator chat runs a covered `resume <run-id> … --popup`, THE SYSTEM (guard-bash) SHALL answer `allow` with exit 0 and a reason that names each decision and each word of the list that covers it (partner: AC-9).
- **AC-3:** WHEN a covered `accept --popup` runs, THE SYSTEM SHALL write the acceptance mark with `"by": "operator"`, and a run started after it SHALL get the text `accepted by the operator`; a good mark that is already there SHALL stay as it is (partner: AC-9).
- **AC-4:** WHEN a covered `resume --popup` runs, THE SYSTEM SHALL write the same decisions as a popup resume, the yes line with `"by": "operator"`, the new keys of the two files, and the operator's texts of the Contract (partner: AC-9, AC-12).
- **AC-5:** WHEN a resume with `--comment` goes on, THE SYSTEM SHALL write one comment line to the journal and give the roles the comment with its author (`The operator` or `A human`, by the rule of the Contract); `agent-stack stats` SHALL pass over the line and print no `skipped line` for it.
- **AC-6:** WHEN a call of `agent-stack story` ends with a done story or with a stop, also with the stop of the money limit, THE SYSTEM SHALL write the story report of the Contract and print `report: <path>` before its last block of lines (partner: AC-13).
- **AC-7:** WHEN `run.operatorAnswers` holds the three words, THE SYSTEM SHALL let a spec run, a plan run and a story with a stop `old-test` go to a done story with calls of the operator chat only: no terminal, no typed `yes`, no `ask` of guard-bash; the report SHALL name the two accepted runs, the allowed old test and the comment as decided by the operator, and SHALL name no decision of a human.
- **AC-8:** WHEN a session starts, `run.operatorAnswers` is a valid list that is not empty, and `AGENT_STACK_RUN` is not set, THE SYSTEM (session-start-context) SHALL print the mode "human on the loop", the words of the list, the popup form, and what always waits for the human; in any other case it SHALL print nothing of this.

### Unhappy path

- **AC-9:** IF a popup form is not covered (a word is not in the list, `--more-usd` or `--rule-file` is given, or the run of `accept` has no guarantees), THEN guard-bash SHALL answer as `approve1` says, with its checks of the mode, and the program SHALL write `"by": "popup"` and the texts of a human for the decisions (partner of AC-1 to AC-4).
- **AC-10:** IF the caller is a subagent (`agent_id`) or a role (`AGENT_STACK_RUN` or `AGENT_STACK_OWNER` is set), or the permission mode is `plan`, THEN guard-bash SHALL refuse the popup form with exit 2 and the line of `approve1`, whatever the list holds; with a run variable the program SHALL refuse too and write nothing (partner of AC-1, AC-2).
- **AC-11:** IF `run.operatorAnswers` is not a list, or holds another word (also `more-usd` or `rule-file`), THEN `start`, `story`, `resume` and `accept --popup` SHALL refuse with exit 1, write nothing, and name the key, the value and the three words; guard-bash SHALL count no command as covered (partner of AC-1 to AC-4).
- **AC-12:** IF a covered resume has `--allow-test` and no `--comment`, or a comment of spaces only, THEN THE SYSTEM SHALL refuse with exit 1, write nothing, and say that the operator gives the reason in `--comment` (partner of AC-4).
- **AC-13:** IF a journal, a line of a journal or a mark that the report needs cannot be read, THEN the report SHALL name it under "Warnings and what is not proven" and hold the rest; IF the report cannot be written, THEN the story SHALL print one line `warning: the story report was not written: <why>`; in both cases the exit code and the last block of lines SHALL be the same as without the report (partner of AC-6).
- **AC-14:** IF the list covers a popup form, and the folder of the call (`cwd` of the hook input) is not the project folder of guard-bash, THEN guard-bash SHALL refuse with exit 2 and name the project folder to run it from; IF the hook input has no `cwd`, THEN it SHALL answer as `approve1` says. So it never answers `allow` by the list of another project (partner of AC-1, AC-2).

### Edge cases

- **AC-15:** WHILE `run.operatorAnswers` is absent or empty, THE SYSTEM SHALL behave as `approve1` says, except the author of a comment (AC-5); `generate` and `update` SHALL write no key `operatorAnswers`.

## Non-functional requirements

- guard-bash starts at most one more process for a popup form than today; for every other command, none.
- The report starts no model call.

## Out of scope

- Push, pull request and the repair of a red CI by the program. The operator does them; the documents say how.
- `--more-usd` and `--rule-file` in the list. A push to the base branch, merge, tag, publish and delete.
- An answer by a model inside the runner, with no chat.
- `start`, `story` and a resume with only `--comment` outside the sandbox: the Owner adds their `excludedCommands` entries by
  hand (`agent-stack start *`, `agent-stack story *`, `agent-stack resume *`). README says it.
- A plan only for the difference after a changed spec; a field `Old tests:` in the plan; one command from the goal to the
  report; the waiting minutes in `stats`; a required recommendation in each question; the false alarm "a rule file changed"
  for the branch keys of `.git/config`. They are in the backlog.

**Stays as it is:** the terminal way of all decisions; the sandbox entries; the line "A human allowed you to change these old
test files" in the prompt of a writer (`src/roles/write-rules.ts:20`, pinned by `tests/claude/installed-line.test.ts:195`): it
says what the writer may do, and the task text above it says who allowed it. Old tests pin two more texts: `done by a human, by
hand` in the text of an end run (`src/runner/story-text.ts:36`), and `came before the last answer of a human` in the card of
`accept` (`src/runner/accept.ts:60`). The story report names the author of each answer.

## Old tests

No old test changes. These old tests limit how the code may be written:

- `tests/switchboard/run-config.test.ts:38-73` compares the whole settings, so the new key is left out when it is absent or empty.
- `tests/claude/q1-gates-schema.test.ts` finds the keys of `run` by the form of the read in `run-config.ts`.
- `tests/runner/story-next.test.ts:186-203` compares the whole answer of `applyFrom`, so `forgotten` is made outside it.
- `tests/runner/story-repairs.test.ts:48` lists the run folder after a first call that wrote the report.
- `tests/runner/resume-go-on.test.ts`, `tests/runner/gated-start.test.ts`, `tests/runner/resume-answered-notes.test.ts`: the texts
  of a human, word for word.
- `tests/hooks/approve1-popup.test.ts`, `tests/hooks/approve1-named.test.ts`: projects with no list, and a hook input with no `cwd`.

## How to verify

```bash
pnpm test -- -t "onloop1 AC-"
pnpm test
pnpm typecheck
```

The live part is checked by the operator on the Mac of the Owner, after the Owner updated the harness and set the list, and
while no run is stopped: one covered `accept` and one covered `resume` in `auto` mode (probe P1), one resume with only a
comment, and one `accept` of a run that is not covered.

## Documents

- `docs/adr/0023-human-on-the-loop-in-the-runner.md`: carries ADR 0005 to the runner, names the three answers, repeats the
  hard stops, and says why a list and why no new command form.
- `docs/GLOSSARY.md`: new entries **Operator's yes** and **Story report**; changed: **Run modes**, **Popup yes**, **Yes line**,
  **Acceptance mark**, **Allowed old test**, **Operator chat**.
- `docs/architecture.md`, "Who answers": the setting, and what always waits for a human.
- `README.md`: the row `run.operatorAnswers` in the settings; a section "Human on the loop" with the steps of the operator:
  start, read, answer, story, push of the work branch, pull request, repair of a red CI, one report, the next cycle.
- `CHANGELOG.md`: the 0.7.4 entry.

## Open questions

None. The Owner may change each point of "Decided here" after the report.

## Changes

- 2026-12-23 — first text, after a review by five readers and one skeptic (53 findings held) and a point check by three readers (16
  more findings). All are in the text.
- 2026-12-23, after a review of Tasks 2 and 3 by four readers — `--accept-norm` accepts only what no entry accepts yet (defect 260).
  Tasks 8 and 9 of the plan hold the repairs.
