# Plan of findings1

Goal (the Owner, 23/12/2026): find out what the checks leave open; the Owner never reads the diff, so a finding of the reviewer
must reach the one who can act on it.

Spec: [SPEC.md](SPEC.md). Three tasks, in this order:

1. Task 1: all findings of a review reach the next writer and the next reviewer.
2. Task 2: a run that only `lint` checked has no guarantees, and the end reviewer hears the permissions of a human.
3. Task 3: the severity in the file of the reviewer, and the documents.

Each code task has new test files; no old test changes. Each test of a criterion is named `findings1 AC-<n>: <behaviour>`. No code
file under `src/` grows over 300 lines; a function has at most 60 lines and complexity 10. Each new `.ts` file starts with a
header comment. No new dependency, no export that only tests use. Write no new line with the word "driver" in `src/`,
`templates/`, `scripts/` and the config files.

## Task 1: all findings of a review reach the next writer and the next reviewer
Workflow: task
Criteria: AC-1, AC-2, AC-6, AC-7
Text: After a red review the writer gets only what blocks, and the next reviewer knows nothing of the last review. This task gives both the whole red text of the Contract.
  - `src/roles/answer.ts`: `readerAnswer` builds the red text of the Contract: the blocking items as today, then the line `also found, …` of the Contract, the unclear verdict and the other findings, each with `line`. With nothing more to say the text stays as it is today. The notes in `warnings` do not change. The stops, the journal line and the text of a fix run take the reason as it is, so they need no change; prove it.
  - `src/runner/types.ts`, `src/runner/steps.ts`: `RoleRequest` gets an optional text with the findings of the last review. For a role that reads, `roleStep` takes it from `run.records`: the newest record of the same step with the outcome `red` or `ok`; its `reason` when it was red, else its review notes (`isReviewNote`), one per line. No such record, no findings, a reason that is no text, or notes that are no list of texts: the key is absent. The state reader does not check these fields, so check them here: a record that somebody changed must not stop the review. The records are in the state of the run, so a resume and a killed run need nothing new.
  - `src/roles/prompt.ts`: `readerPrompt` prints the tag `earlier_findings` and the sentence of the Contract after the diff, and names the tag in the notice about data tags. A writer does not get it: it has the feedback.
  Rules: `tests/roles/roles.test.ts:581-629` and `tests/roles/reader-story.test.ts:22-27` need the prompt of today, byte for byte, when there are no earlier findings.
  Tests, in the new file `tests/roles/findings1-all-findings.test.ts`, with `reviewWith` and `doneWith` of `tests/runner/role-fixtures.ts`. Prove: the exact red text of a review with `spec: fail`, one critical finding, one warning with a place, one suggestion with no place; the same with the unclear verdict; a red review with only a critical finding gives the text of today; the reason in the journal line of the red review; the feedback in the prompt of the next writer; the reason of `attempts-used` and of `blocked`; the text of the fix run of a story holds a warning of the red end review; the second reviewer of a run gets the red text of the first; after a green review with a warning and a red step after it, the next reviewer gets the note; after a resume with a comment the reviewer gets the findings; after a run that was killed while the second review was at work, the resumed review gets the findings of the first; a red review, then a review call with no usable answer, then a resume: the reviewer gets the red text of the first; a state whose review record has a number as `reason`, or `call.warnings` that is no list of texts: no tag, and the review runs; a first review has no tag; a writer never gets the tag.
Verify: pnpm vitest run tests/roles/findings1-all-findings.test.ts tests/roles/roles.test.ts tests/roles/reader-story.test.ts tests/roles/answer-parse.test.ts tests/runner/story-end.test.ts

## Task 2: a run that only lint checked has no guarantees, and the end reviewer hears the permissions
Workflow: task
Criteria: AC-3, AC-4, AC-5, AC-8
Text: On 23/12 a fix run of a story changed code, only `lint` ran, and the run said `guaranteed: true`. The same day the reviewer of a whole story called a change of an old test critical, although a human had allowed it. This task gives a run the right label and tells the end reviewer of the permissions.
  - `src/switchboard/words.ts`: next to `isCheck` one more rule, a command that can prove behaviour: a check whose name is not `lint`. `src/guards/unchecked.ts` asks this rule for the guarantee, and gives the second text of the Contract when only `lint` ran green. The command of the task does not count when its whole text is the text of the command `lint`; `isTheVerify` of `src/checks/step-commands.ts` already makes this comparison, so write no second one (move it to a place that both folders may import, if the rules of the layers ask for it). `src/switchboard/rules.ts` follows the rule of the names for its static warning, with both texts of the Contract, the line and the short text of the diagram.
  - `src/runner/story-lines.ts`: the story line of the Contract about runs with no guarantees.
  - `src/runner/story-text.ts`: `EndFacts` gets the permissions of the runs; `endText` prints the lines of the Contract after the list of the tasks, in the order of the runs, and nothing new when there are none. `src/commands/story.ts` fills them with `readAllowed` for each run of the story state.
  Rules: the text `no check ran after the code was written: this run has no guarantees` stays word for word. `src/commands/story.ts` stays under 300 lines.
  Tests, in the new file `tests/runner/findings1-labels.test.ts`, with the fixtures of `tests/runner/` (`cycle-fixtures.ts`, `story-fixtures.ts`). Prove: code, then `lint` green, then commit: done, `guaranteed: false`, the exact warning; `lint` and a green verify: guaranteed; `lint` and `related` that found no file: not guaranteed; a green verify whose text is the text of `lint`: not guaranteed; only documentation changed: guaranteed; `agent-stack switchboard` with a workflow that has only `lint`: the warning, the short text in the diagram, and exit 0; the story line; the text of an end run with two runs that have a permission, with one of three files that cannot be read, with only a file that cannot be read (no sentence after it), and with none (the text of today).
Verify: pnpm vitest run tests/runner/findings1-labels.test.ts tests/checks/empty-command.test.ts tests/checks/norms.test.ts tests/runner/story-repairs.test.ts tests/runner/story-end.test.ts tests/runner/story-command.test.ts tests/runner/story-stops.test.ts

## Task 3: the severity of the reviewer and the documents
Workflow: docs
Criteria: none
Text: Write the documents of the spec, part "Documents", and nothing else. In `templates/claude/agents/code-reviewer.md` item 5 of "How to review" becomes the severity of the Contract, word for word, with its three words as a list; the rest of the file stays. In `docs/GLOSSARY.md` change **Run with no guarantees** (a command named `lint` does not count) and **Review as triage** (the program sends a critical finding back, the operator acts on a warning, the human reads the report and not the diff). In `docs/architecture.md` say in at most four sentences what a review sends back and to whom. In `README.md` name `lint` where it explains "no guarantees". In `CHANGELOG.md` add three lines to the entry of the version in `package.json`. Use the words of the glossary.
Verify: pnpm vitest run tests/docs tests/claude/changelog-effort1.test.ts tests/claude/harness.test.ts tests/claude/q1-os-checklist.test.ts
