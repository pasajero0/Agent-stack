# Plan of onloop1

Goal (the Owner, 23/12/2026): the work stops for the human only in a critical case. At the end the human sees the whole
picture: what was done point by point, the remarks and the decisions.

Spec: [SPEC.md](SPEC.md). Seven tasks, in this order:

1. Task 1: the setting, the hook answer `allow`, and the mode at the session start.
2. Task 2: `accept` and `resume` find out whose yes it is and write it down.
3. Task 3: the roles and the journal say who answered.
4. Task 4: the story report: what is done, what is not proven, how to undo it.
5. Task 5: the story report: the decisions, the questions and the review notes.
6. Task 6: the test "no human from the spec to the report". It is the guard of the goal.
7. Task 7: the documents.

Each code task has new test files; no old test changes. Each test of a criterion is named `onloop1 AC-<n>: <behaviour>`. No
code file under `src/` grows over 300 lines; a function has at most 60 lines and complexity 10. Each new `.ts` file starts with
a header comment. No new dependency. No export that only tests use (`pnpm check:dead`). Hook scripts stay bash 3.2 compatible.
Write no new line with the word "driver" in `src/`, `templates/`, `scripts/` and the config files
(`tests/arch/driverout1-words.test.ts`).

The live check of the spec (probe P1) comes after Task 3: a human builds, updates the harness and sets the list while no run is
stopped. No task waits for it.

## Answers the tasks follow

- **A1. The table of cases.** `tests/fixtures/onloop1-covered.json`: a list of `{ "name", "list", "command", "guaranteed",
  "covered" }`. `list` is the value of `run.operatorAnswers` (or absent), `command` is the words after the name of the CLI,
  `covered` is the expected answer. Task 1 writes it and runs guard-bash against it; Task 2 runs the function of the program
  against the same file. It has at least: each word alone with its command; an absent and an empty list; a word that is
  missing; two decisions with one word missing; `--more-usd` alone and with a covered decision; `--rule-file` alone and with a
  covered decision; `accept` with `guaranteed: false`. The bad lists of A2 are cases of guard-bash only: the program refuses
  them.
- **A2. A bad list covers nothing in the hook.** guard-bash counts the list only when it is an array and each item is one of the
  three words. A string, an object, a list with `more-usd` or another word counts as no list, so the popup opens. The program
  refuses such a list (AC-11).
- **A3. The order of the checks of guard-bash.** It stays the order of `approve1` (answer A2 of its plan): who acts; the whole
  command; the mode; a resume with no decision; the run id and the journal. Two changes only. First: for a command that the
  list covers, the check of the mode refuses only `plan`, and `mode: autonomous` is not checked. So a listed command with a bad
  run id, or a run that is not done, gets the line of the run id or of the journal. For `accept` with `guaranteed: false` the
  whole check of the mode runs after the journal is read, then `ask`. Second: right before `allow`, `cwd` of the hook input is
  compared with the project folder, both as physical paths. Another folder: exit 2 and `Blocked: the list of
  run.operatorAnswers holds only for <project folder>. Run the same command from that folder.` No `cwd` in the hook input: the
  command counts as not covered.
- **A4. The words of a refusal of the program.**
  - AC-11: `gates.json run.operatorAnswers may hold only accept, allow-test and accept-norm; got <the value as JSON>. Money and
    a changed rule file always wait for a human. Fix .claude/gates.json.`
  - AC-12: `--allow-test of the operator needs --comment "<why each old test must change>"`, one line in the list of the
    refusals of `resume`.
- **A5. The lines at the session start (AC-8).** Printed on every source of a session, as the lines of `mode: autonomous` are:

  ```text
  🔁 Human on the loop (.claude/gates.json, run.operatorAnswers): you, the operator chat, answer these yourself: <words, joined with ", ">.
  Take the recommended answer and give your reason. Use the popup form (accept <run-id> --popup, resume <run-id> … --popup): no popup opens.
  Ask the human only for money, a changed rule file, a run with no guarantees, a push to the base branch, merge, tag, publish, delete and the protection settings.
  At the end show one report: what was done point by point, the remarks, your decisions, and how to undo them.
  ```

- **A6. New keys only when they say something.** `"operator": true` of the permission file, `"by": "operator"` of a norm entry,
  `forgotten` of the story state and `operatorAnswers` of the settings are left out when they are false or empty. So old files
  and old comparisons stay as they are. Once `"operator": true` is in a permission file, it stays there.
- **A7. The author of a comment.** `prepareResume` sets it from the environment that the check of a human reads (`call.human`):
  `notAHuman(call.human)` is true (one of `CLAUDECODE`, `AGENT_STACK_RUN` and `AGENT_STACK_OWNER` is set): `operator`; else
  `human`. A plan of a resume with no author means `human`. Neither the list nor `--popup` matters.

## Task 1: guard-bash answers for the operator, and the session start says the mode
Workflow: task
Criteria: AC-1, AC-2, AC-8, AC-9, AC-10, AC-11, AC-14, AC-15
Text: The Owner names in `run.operatorAnswers` of `.claude/gates.json` which popup forms the operator chat may answer itself. For these guard-bash prints `allow`, so no popup opens. This task changes the schema, the reader of the settings and two hooks; the records of the program are Task 2.
  - `templates/claude/gates.schema.json`: `run.properties.operatorAnswers`: an array with unique items, each one of `accept`, `allow-test`, `accept-norm`, with a description that says what each word lets the operator do and what always waits for a human. No default. `generate` and `update` do not write the key (`runSettingDefaults` stays as it is).
  - `src/switchboard/run-config.ts`: `RunnerConfig` gets the optional key `operatorAnswers?`, a list of the three words. It is left out when the key is absent or the list is empty, as `commands.generate` is, because `tests/switchboard/run-config.test.ts` compares the whole settings. Read it with a function called as `<name>(run, "operatorAnswers")`: `tests/claude/q1-gates-schema.test.ts` finds the keys by that form. A value that is not an array, or an item that is not one of the three words, is a `RunError` with the text of answer A4.
  - `templates/claude/hooks/gates-lib.sh`: one helper that prints the words of the list, one per line, and nothing when the list is not valid (answer A2). Both hooks below use it.
  - `templates/claude/hooks/guard-bash.sh`: `popup_input` also reads `cwd`, in its one jq call. `popup_try` finds out, after the words of the command are read, whether the list covers the command (the rule of a covered command in the Contract), and follows answer A3. For a covered command it ends with `permissionDecision: "allow"` and the reason of the Contract instead of `ask`. Everything else stays: a subagent, a role, a wrong form, a bad run id and a run that is not done are refused as today. A command that is not a popup form starts no new process.
  - `templates/claude/hooks/guard-bash.sh`, defect 255: `popup_ours` finds a name by its edges, not by a list of characters. For our name: `grep -Eiq '(^|[^[:alnum:]_.-])agent-stack([^[:alnum:]_./-]|$)'`. For the two words: `grep -Eq '(^|[^[:alnum:]_.-])(accept|resume)([^[:alnum:]_.-]|$)'`. Today `{agent-stack,accept,<id>,--popup}` passes in each project; `agent-stack>/dev/null accept …`, `$'agent-stack' accept …` and `Agent-Stack accept …` (macOS finds the file in any case) pass in a project that is not agent-stack.
  - `templates/claude/hooks/guard-bash.sh`, defect 254: take `rg` out of `POPUP_RUNS_RE`, and name it in the comment above, next to `sort` and `git grep`: `--pre` runs a program that the command names. Today `echo '<the popup form>' > x; rg --pre sh . x` passes.
  - `templates/claude/hooks/session-start-context.sh`: the lines of answer A5 when the list is not empty and `AGENT_STACK_RUN` is not set, next to the lines of `mode: autonomous`.
  Rules: change only the templates of the hooks; `.claude/hooks/` of this repository changes only when a human runs `update`. Every message that guard-bash prints today stays word for word; the code around it may change where answer A3 needs it. Every old test stays green.
  Tests: the table of answer A1, and the new file `tests/hooks/onloop1-policy.test.ts` with `deployHarness`, `patchGates`, `runHook`, `bash` and `write` of `tests/hooks/fixture.ts`. Give the hook input `permission_mode` and `cwd` yourself, and `{ AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" }` for the operator chat. Prove: each case of the table (`allow` or `ask`); the bad lists of A2 ask; the exact reason of a covered `accept` and of a covered `resume` with two decisions and more than 600 characters; `allow` also in `bypassPermissions`, `dontAsk`, with no mode and with `mode: autonomous`; `plan` is refused; `agent_id` and each run variable are refused with a full list; a listed command with a bad run id and with a run that is not done get the lines of today; a run with no guarantees asks in `auto` and is refused in `dontAsk`; a `cwd` in another project is refused, a `cwd` through a symbolic link to the project is `allow`, no `cwd` asks; `generate` writes no key; `loadRunnerConfig` gives the list, no key for an absent and an empty list, takes each word of the enum of the schema, and refuses each bad value with the text of A4; in a project named `someone-else`: the form with `$'agent-stack'`, with `$"agent-stack"`, with `agent-stack>/dev/null`, with `Agent-Stack` and as `{agent-stack,accept,<id>,--popup}` is refused, the last one also in the agent-stack project; `my-agent-stack accept x --popup` still passes there; three commands where only a `$`, only a parenthesis or only a brace outside quotes makes point (b) of `approve1` AC-16 refuse; a file with the popup form and then `rg --pre sh` is refused, and `grep` for the popup form in a document still passes; the lines of the session start with a list, none with no list, none with a bad list, none with `AGENT_STACK_RUN` set.
Verify: pnpm vitest run tests/hooks/onloop1-policy.test.ts tests/claude/q1-gates-schema.test.ts tests/switchboard/run-config.test.ts

## Task 2: accept and resume write whose yes it is
Workflow: task
Criteria: AC-3, AC-4, AC-9, AC-10, AC-11, AC-12, AC-15
Text: The program finds out itself whether the operator was allowed to give the yes, by the rule of a covered command in the Contract, and writes it down. Today every `--popup` call writes `"by": "popup"`.
  - One pure function for the rule, in the new file `src/guards/operator-yes.ts`: from `operatorAnswers` of the settings and what the call decides (`accept` with or without guarantees, or the options of `resume`) it says whether the command is covered. Run it against the table `tests/fixtures/onloop1-covered.json`.
  - `resume`: `prepareResume` of `src/runner/resume-checks.ts` finds `by` from `run.config.operatorAnswers` and the options, and puts it into the plan: `operator` for a covered `--popup` call, `popup` for another `--popup` call, else `terminal`. `Run.config` takes the new key. The line of AC-12 is one of its refusals. `src/commands/resume.ts` takes `by` from the plan.
  - `accept --popup`: first the check of the caller (`popupProblem`), then the settings are read and a bad list is refused with exit 1, also for a run that is already accepted, then the rest as today. `prepareAccept` also says whether the run has guarantees. Only a `--popup` call reads the settings.
  - `Mark.by`, `ResumePlan.by` and `yesLine` take the third word. `acceptedLine` of `src/guards/acceptance-mark.ts` says `accepted by the operator` for a mark by the operator, else `accepted by a human`. A good mark that is already there stays as it is.
  Rules: the refusals of a role, a subagent and a call without `CLAUDECODE` stay word for word. Nothing is written when one refuses. `src/runner/resume-checks.ts` has 259 lines: add only what the plan of the resume needs. In `src/runner`, `src/guards` and `src/journal` write no new string with `.claude` or `.agents` in it (`tests/guards/fixed-in-code.test.ts` counts them). Every old test stays green: they call as a human or in a project with no list.
  Tests, in the new file `tests/runner/onloop1-operator-yes.test.ts`, with the fixtures of `tests/runner/` (`gate-fixtures.ts`, `resume-fixtures.ts`, `resume-more-fixtures.ts`). Give the environment yourself, never `process.env`. Prove: the table of cases; a covered `accept` writes `"by": "operator"`, asks nothing, and a gated run after it gets `accepted by the operator`; a mark by a human that is already there does not change; a run with no guarantees writes `popup`; a covered resume writes the yes line with `operator`; a resume with a word that is missing in the list writes `popup`; AC-12 with no comment and with spaces, next to another refusal, and nothing changes in `.agents` and the run folder; a bad list is refused by `resume --popup`, `accept --popup`, `start` and `story` with the text of A4 and writes nothing; a call with `AGENT_STACK_RUN` set is refused with a full list.
Verify: pnpm vitest run tests/runner/onloop1-operator-yes.test.ts

## Task 3: the roles and the journal say who answered
Workflow: task
Criteria: AC-4, AC-5, AC-15
Text: A decision of the operator is told to the roles as the operator's, and the comment of a resume gets its own line in the journal. Today each text says "a human".
  - The permission file: `addAllowed` of `src/guards/allowed-tests.ts` writes `"operator": true` when the operator allowed the paths or the file has it already; `readAllowed` gives it (answer A6). `allowedLine` and `allowedWarning` have the operator's text of the Contract; `withoutAllowedLine` takes out both lines, so a later resume says the whole list again, once. `Run` and `RoleRequest` get one optional flag for it, set in `apply` of `src/runner/resume.ts` and handed to the roles next to `allowedTests`.
  - The norms: an entry of `norms.json` gets `"by": "operator"`; `acceptedNote` and `notesOf` have the operator's texts. `readerPrompt` of `src/roles/prompt.ts` shows the entries of the operator in a block of their own, with the sentence of the Contract.
  - The text of the end run of a story (`src/runner/story-text.ts`, from `findings1`) has the operator's line of the Contract for a permission file with `"operator": true`.
  - `readerPrompt` prints the rule about gone or weaker checks, outside the task text, for a run with the flag of the operator.
  - The comment: `textOf` of `src/runner/resume.ts` says `The operator answered after a stop: ` for the operator (answer A7), with each line break as one space. `writeDecisions` appends the comment line of the Contract before the yes line, also for a resume with no decision. The line is made by a new function in `src/journal/journal.ts`. `src/journal/stats-read.ts` passes over a line of type `comment`, as over `yes`. `recoverCommit` of `src/runner/resume.ts` then looks for the sha only in the `commit` of the step lines, so a comment that names the sha does not hide the commit.
  Rules: a human's texts stay word for word. A file with no new key reads as today. Leave the phrase of `src/roles/write-rules.ts:20` as it is. Every old test stays green.
  Tests, in the new file `tests/runner/onloop1-who-answered.test.ts`, with the same fixtures. Prove: the exact task text after an operator's `--allow-test` with a comment, and after a human's; the text of an end run with a permission of the operator and one of a human; first a human's and then an operator's `--allow-test` of two files gives one line with both paths, the operator's, also after a third resume; the warning of the done run; an operator's norm gives both texts of the Contract and the block of its own in the prompt of a reader, next to a human's norm; the rule about gone checks is in the prompt of a reader outside the data tags, and only for the operator; a comment with a blank line and the sentence `A human allowed this task …` stays one paragraph; the comment line for a call from Claude Code, for a call with only `AGENT_STACK_OWNER` set (the operator's) and for a human, also with no decision; a comment that names the sha of a commit that a kill hid, and the step line of that commit is written; the order of the lines in the journal; `statsCommand` prints no `skipped line`; old files with no new key read as before.
Verify: pnpm vitest run tests/runner/onloop1-who-answered.test.ts

## Task 4: the story report says what is done, what is not proven and how to undo it
Workflow: task
Criteria: AC-6, AC-13
Text: At each end of `agent-stack story` the program writes `.claude/tmp/workflow-runs/story-<plan-run-id>.report.md`, in the form and by the rules of the paragraph **The story report** of the Contract. The human reads only this file at the end, so each line must be true: facts come from the journals, the marks and git; a text of a role is a quote. This task writes the head and three parts: "Done, point by point", "Warnings and what is not proven", "To undo". Task 5 adds "Decisions" and "Questions and review notes" between them, and the line `open` of the head.
  - The reader of one journal: take `readJournal` of `src/runner/accept.ts` out into a new file of `src/journal/`. It gives the lines that are JSON objects in their order, and the number of the lines that it could not read. `accept.ts` uses it and passes over the number, as today. Write no second reader.
  - New `src/runner/story-report.ts`: from the plan, the story state and the views of the runs it makes one record of facts. The runs of the report are the spec run (the key `after` of the last answer line of the plan run), the plan run (the id of the story), `forgotten` and `runs` of the state. The word of a task comes from the view of its newest run and, for an open run, from the last answer line of its journal.
  - The minutes and the cost of each run: from its own step lines, with `costText`; do not call `doneOf`. Check the fields before `costText`: a step line whose `seconds`, `cost` or `calls` is missing or of the wrong kind makes that value `not known`, and so does an answer of `costText` that is no dollar amount. The hand-made journals of the fixtures have such lines.
  - The commands that did not run: `notRun` of the story, and `notRunOf` with the step lines of the last end run (an empty list when there is none).
  - The commits: `git log <began>..HEAD`, matched with the commits in the step lines. Ask `commitInHistory` for `began` first, and look for a merge commit in the range: git does not fail in these two cases. A run with no journal and no state did not start: say that, not that its journal cannot be read.
  - New `src/runner/story-report-text.ts`: pure, from the record to the Markdown text.
  - `src/runner/story-state.ts`: the optional key `forgotten`, a list of run entries, checked like `runs`; `next` and `storyOfRun` never read it. `withFrom` of `src/commands/story.ts` adds the runs that `--from` takes out to the runs that are already there. `applyFrom` answers as today.
  - `src/commands/story.ts` (278 lines, at most 300): `finish` and the stop of the money limit write the report with `writeAtomic`, print `report: <path>` or the warning of AC-13, and then print their last block of lines as today. A refusal before the first run and the line `aborted: no later run was started` write none.
  - Nothing thrown while the report is made leaves the function: a journal, a line, a mark or a git call that fails becomes one line in the report, or the warning of AC-13.
  Rules: the last lines and the exit code of the story stay as they are. No model call. Every old test stays green.
  Tests, in the new file `tests/runner/onloop1-report.test.ts` with the fixtures of `tests/runner/story-fixtures.ts`. Compare the lines of one part, never the whole report or the list of its headings: Task 5 adds two parts and one line, and no test of this task may change then. Prove: a done story of two tasks (the counts, the minutes and the cost of each run and of the story, the commits newest first with their tasks, a commit by hand between two runs); a story that stopped at task 1 (`stopped with <name>`, `not started` for task 2, the commands that did not run); a killed run, a run with a lost commit and a run that did not start each have their own word; a red end run and the fix run after it; a stop of the money limit; a task by hand; runs forgotten by two calls with `--from`; a run with no known cost says `not known`; no guarantees; the same warning in two runs is one line; `began` that is not in the history of HEAD, and a merge commit in the range: no command for the whole story, and why; a title with a line break, `## Decisions`, `<!--` and backticks stays one code span; a journal with one bad line and one with only bad lines; a report path that is a folder gives the warning, the same exit code and the same last block; `agent-stack stats` prints nothing about the report file.
Verify: pnpm vitest run tests/runner/onloop1-report.test.ts

## Task 5: the story report says what was decided and asked
Workflow: task
Criteria: AC-6, AC-13
Text: The report of Task 4 gets its two last parts, "Decisions" and "Questions and review notes", and the line `open` of the head, in the form and by the rules of the Contract. The five headings then stand in the order of the Contract.
  - The facts of these parts in a new file of `src/runner/`, from the lines of each journal in their order (the reader of Task 4), the acceptance marks and `norms.json`: the stops with their answers, the decisions that follow no stop, the questions with open or answered, the review notes. `src/runner/story-report-text.ts` only turns them into text; split it when it grows over 300 lines.
  - The words that end a stop with no answer are in the order of the Contract: `went on with no recorded answer`, `forgotten by --from`, `the end run r-… followed` or `the fix run r-… followed`, `open`. A later run of the story leaves no line in the journal of the run that it replaces, so take the order of the runs from the story state.
  - A yes line, a comment line, a mark or an entry of `norms.json` with a missing or strange `by` never makes the report fail: no `by` is a human, another value is told under "Warnings and what is not proven" with its file.
  Rules: the lines of Task 4 stay as they are, and its test file does not change. No model call. Every old test stays green.
  Tests, in the new file `tests/runner/onloop1-report-decisions.test.ts` with the same fixtures. Prove: the five headings in their order, and `none` in an empty part; an open question and an open stop, counted in the head; a stop with a review note, answered with a comment: the note and the answer are there; a plain resume with no comment: `went on with no recorded answer`; a resume with a comment that was killed before its answer line: the question is answered; a killed run that asked a question in a step line and has no answer line: the question is open; a decision given to a killed run and to an aborted run; a stopped end run, then a commit by hand and a new end run: the stop is not open; a red end run and the fix run after it; a stop of a run that `--from` forgot; a decision of a human and then of the operator in one run, each with its author; a comment from outside Claude Code; added money and a changed rule file; a norm with its entry and its reason; an unknown `by`; a comment with a line break, `## Decisions`, `<!--` and backticks stays one code span.
Verify: pnpm vitest run tests/runner/onloop1-report-decisions.test.ts tests/runner/onloop1-report.test.ts

## Task 6: no human from the spec to the report
Workflow: task
Criteria: AC-7
Text: One test goes the whole way with calls of the operator chat only: a spec run, a plan run and a story with a stop, up to the report. It is the guard of the goal: a new stop that needs a human makes it red. The mode was lost once because no test held it.
  - The new file `tests/runner/onloop1-no-human.test.ts`. Start from `roleRepo` of `tests/runner/role-fixtures.ts` with the workflows `spec`, `plan`, `task` and `story-end`, the gate `plan` after `spec`, a `story.json`, and one committed old test. Give it a role that writes only `docs` and use this role in `spec` and `plan`: the usual writer of the fixtures may write no document, so its run stops as `blocked`. These two runs write only SPEC.md and PLAN.md, so they keep their guarantees. Copy `guard-bash.sh` and `gates-lib.sh` of the templates into its `.claude/hooks/`, and add `run.operatorAnswers` with the three words to its `gates.json`. Do not use `storyRepo` (it accepts a plan by hand at a terminal) or `resumeRun` (it has the environment of a human).
  - The environment of each call is `{ CLAUDECODE: "1" }`, there is no terminal, and `ask` throws. Call `startCommand` for the spec, `acceptCommand` with `popup`, `startCommand` for the plan with `after`, `acceptCommand` with `popup`, `storyCommand` that stops with `old-test`, `resumeCommand` with `allowTest`, `comment` and `popup`, and `storyCommand` to `story done`. Read each run id from the printed lines. Set the clock with a fake `Date`, so that two starts get two ids.
  - Before each popup call the same command, as text, goes through `guard-bash.sh` of that project, with `permission_mode: "auto"` and its `cwd`, and must answer `allow`.
  - Then check the report as AC-7 says: the two accepted runs, the allowed old test and the comment are the operator's, and no line names a decision of a human.
  - A second test: the same way with an empty list. guard-bash answers `ask` for the first `accept`. So the first test proves the setting, not the fixture.
  Rules: change code of `src/` or `templates/` only when this test finds a defect of Tasks 1 to 5; then name the defect in the report. Every old test stays green.
Verify: pnpm vitest run tests/runner/onloop1-no-human.test.ts

## Task 7: the documents name the human on the loop
Workflow: docs
Criteria: none
Text: Write the five documents of `## Documents` of the spec, and nothing else. Facts come from the spec and from the code of Tasks 1 to 6; check each against the code. Short sentences, words of `docs/GLOSSARY.md`.
  - New `docs/adr/0023-human-on-the-loop-in-the-runner.md`, in the form of ADR 0022, decided 2026-12-23 by the Owner. Context: ADR 0005 was accepted for the program before the runner and was not carried over; on 23/12 the work stood 2 h 08 min at 11 requests, and no answer of the Owner to them changed the work. Decision: `run.operatorAnswers`; the three words; the same popup forms; what always waits for a human; the story report. Rejected: one switch for all answers (they differ in risk); no popup for anything (money and rule files stay with the human); an answer by a model inside the runner. Its row in `docs/adr/README.md`. ADR 0005 stays as it is.
  - `docs/GLOSSARY.md`: new entries **Operator's yes** and **Story report**. **Run modes**, "Human on the loop": the runner keeps five decisions for a human, except the ones that `run.operatorAnswers` names (`accept`, `--allow-test`, `--accept-norm`); more money and a changed rule file always wait. Keep the sentences "The operator chat closes the gates." and "the Owner sets the policy" word for word (`tests/docs/run-mode-docs.test.ts`). **Popup yes**, **Yes line**, **Acceptance mark**, **Allowed old test**: `by` can be `operator`, and the operator gives its reason in `--comment`. **Operator chat**: with the list it answers the named stops itself.
  - `docs/architecture.md`, "Who answers": the setting instead of "The mode is the operator's rule, not a runner setting."; the picture stays.
  - `README.md`: a row `run.operatorAnswers` in the settings table; in the limits, remove "A run has no money limit yet" (0.7.4 has one) and say in its place what the money limit does not cover; a new section "Human on the loop" after the popup part, with the setting and the steps of the operator: 1. start `spec`; 2. read the spec, its questions and the notes of its review, then `accept … --popup`; 3. `plan`, the same; 4. `story`; 5. answer a stop with the recommended answer and a reason; 6. ask the human only for what always waits; 7. read the story report, push the work branch, open the pull request; 8. repair a red CI with a new `task` run and push again; 9. show the human one report; 10. the human merges, or asks for a change: a small one is a `task` run, a changed spec starts the cycle again. Say two limits: the Owner sets the list, and the operator accepts runs, while no run is stopped, because a changed rule file waits for a human; `start`, `story` and a resume with only `--comment` leave the sandbox of the chat only with `excludedCommands` entries that the Owner adds by hand (`agent-stack start *`, `agent-stack story *`, `agent-stack resume *`).
  - `CHANGELOG.md`, entry 0.7.4: `run.operatorAnswers`, `"by": "operator"`, the comment line in the journal, the story report, the lines at the session start.
  Do not use the phrases "cannot leave the sandbox" and "cannot escape the sandbox" in README.md (`tests/claude/docs-sandbox1.test.ts` forbids them).
Verify: grep -q "operatorAnswers" README.md
