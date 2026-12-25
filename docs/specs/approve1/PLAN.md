# Plan of approve1

Goal (the Owner, 23/12/2026): when they are away from the computer, they must be able to confirm from the phone through
Remote Control. A yes that only a terminal accepts is not acceptable.

Spec: [SPEC.md](SPEC.md). Four tasks, in this order:

1. Task 1 changes the hook guard-bash only. It comes first, so the operator checks fact F1 below live, early.
2. Task 2 teaches `accept` and `resume` the flag `--popup`. Tasks 1 and 2 add new test files only. Every old test stays green.
3. Task 3 writes the two `excludedCommands` entries. It is the one task that changes old tests, so a human allows them once,
   with one `--allow-test` command. After it, the operator checks fact F2 live.
4. Task 4 writes the documents. It comes last, because its text names the entries that F2 checks.

Each code task has one new test file. Its `Verify:` runs that file with `pnpm vitest run <file>`. Each test of a criterion is
named `approve1 AC-<n>: <behaviour>`; `.claude/bin/trace` finds no other form. No code file under `src/` grows over 300 lines.
Hook scripts stay bash 3.2 compatible and may be longer (`health` counts no `.sh` file).

## Two facts that are not checked

- **F1. Does the hook input carry `permission_mode`?** The operator checks it after Task 1. A human runs `pnpm build`, then
  `node bin/cli.mjs update` in a terminal, so the new guard-bash is in `.claude/hooks/`. Then the operator chat runs
  `node bin/cli.mjs accept <a done run id> --popup`, and the human answers no in the popup.
  - If the popup opens, the field is there. Task 2 can follow.
  - If guard-bash refuses and names no mode, the field is missing. Then guard-bash refuses every popup form (AC-8), so the
    whole story gives nothing. The operator stops the story for a decision of the Owner. Tasks 2 to 4 wait.
- **F2. Does an `excludedCommands` entry with `*` in the middle match?** The operator checks it after Task 3. A human runs
  `pnpm build`, then `node bin/cli.mjs update`, so `.claude/settings.json` holds `node bin/cli.mjs accept * --popup`. Then
  the operator chat runs `node bin/cli.mjs accept <a done run id> --popup`, and the human answers yes on the phone. This
  also checks P3: `accept` outside the sandbox.
  - If `.agents/accepted/<run-id>.json` is written with `"by": "popup"`, the entry matches. Task 4 can follow.
  - If the command is refused because it cannot write `.agents/accepted/`, the entry does not match. Nothing is written.
    The operator stops the story for a decision of the Owner. **What changes then:** Tasks 1 and 2 stay as they are. The
    Contract of the spec and Task 3 change: the entries need another form. The only forms that match are wider (such as
    `node bin/cli.mjs accept *`), and the Owner rejected a wider entry in Q2. So the spec changes first, then Task 3 and its
    tests. Task 4 waits, because README, CHANGELOG and ADR 0022 name the entries.

## Answers the tasks follow

The spec leaves some small choices open. Until a human says otherwise, the tasks follow these answers:

- **A1. Q3.** No new popup form. In this repository the operator runs `node bin/cli.mjs … --popup` after `pnpm build`.
  guard-bash accepts `node bin/cli.mjs` only in an agent-stack project (`agent_stack_project` of guard-bash), and the plain
  name `agent-stack` everywhere. `pnpm dlx …`, `npx …` and `./bin/cli.mjs` are no popup forms.
- **A2. The order of the checks of guard-bash for a popup try.** (1) a subagent or a role (AC-7); (2) `--popup` on `init`,
  `generate`, `update` or `sync`, and the whole command (AC-13); (3) the mode (AC-8); (4) a resume with no decision (AC-9);
  (5) the run id, and for `accept` the journal (AC-13); then the popup.
- **A3. The words of a popup form.** `accept`: exactly `<name> accept <run-id> --popup`. `resume`: `<name> resume <run-id>`,
  then only the options `--comment`, `--allow-test`, `--accept-norm`, `--more-usd` and `--rule-file`, each with one value
  (`--x value` or `--x=value`), then `--popup` as the last word. A value may be in single or double quotes. Inside double
  quotes, `$`, a backtick and a backslash are refused. Any other word is refused with exit 2 and names the word. The run id
  of `resume` must also be of the form `r-<yyyymmdd>-<hhmmss>`, because the reason shows it uncut (AC-15).
- **A4. The terminal command in a refusal line.** It is the command without `--popup` and without each `--rule-file <path>`.
  So no refusal line of guard-bash holds the word `--popup`, except the hint of AC-10 and the lines of AC-9 and AC-13.
- **A5. The texts of the refusals of guard-bash.** Each starts with `Blocked: `.
  - AC-7: the old line `Blocked: only a human runs this, in their own terminal: it writes <what>. Ask the human to run: <terminal command>`.
  - AC-8, a mode: `Blocked: the popup asks only in the permission modes default, acceptEdits and auto; this chat is in <mode>. Ask the human to run, in their own terminal: <terminal command>`.
    When the field is missing, `<mode>` is `no mode`.
  - AC-8, autonomous: `Blocked: autonomous mode opens no popup. Record it under NEEDS HUMAN DECISION and move on.`
  - AC-9: `Blocked: this resume carries no decision of a human: run it without --popup`.
  - AC-10: the old line, then a space and `or, in the operator chat, add --popup to the same command`.
  - AC-13: `Blocked: a popup form is the whole command, with --popup as its last word: <reason>`. The reasons: `it holds ;`,
    `it holds &&`, `it holds ||`, `it holds |`, `it holds a newline`, `it holds $(`, `it holds a backtick`,
    `it holds a redirect`, `it starts with <word>`, `a word comes after --popup`, `the word <word> is not an option of
    <verb> --popup`. For the other cases of AC-13: `Blocked: --popup is only for accept and resume`,
    `Blocked: the run id <id> is not of the form r-<yyyymmdd>-<hhmmss>`,
    `Blocked: run <id> has no journal that can be read: <path>`,
    `Blocked: run <id> is not done (its last answer is <kind>); only a done run can be accepted`.
- **A6. The reason of a popup `accept` (AC-1).** `Accept run <id> of the workflow <workflow>.` Then ` NO GUARANTEES.` when
  `guaranteed` is false. Then ` Open questions: <n>.` Then ` Yes writes the acceptance mark: a workflow gated after this
  run may start.` `<n>` counts the different warnings of the last answer line that start with `question for a human: `
  (as `openQuestions` of `src/runner/accept.ts`).
- **A7. The reason of a popup `resume` (AC-2, AC-15).** `Resume run <id>.` Then one sentence per kind of decision, in this
  order, each only when its option is given:
  - `The run may change this old test: <list>.`
  - `The norms that .claude/bin/health finds broken now are accepted on this branch, with the reason: <reason>.`
  - `Yes adds $<n> to the money limit.` (`<n>` as typed; the program checks its form.)
  - `The run goes on with this changed rule file: <list>.`

  `<list>` is the shown paths, joined by `, `. When paths of the kind are not shown, ` and N more` follows; when no path
  of the kind is shown, the list is `N more`. So one sentence per kind always stays, also when the 600-character cut
  removes every path of a kind. `--comment` is not in the reason.
- **A8. Who is the operator chat for the program.** `CLAUDECODE` is set, and `AGENT_STACK_RUN` and `AGENT_STACK_OWNER`
  are not set (an empty value counts as not set, as in `src/guards/human.ts`).
- **A9. The texts of the refusals of the program (AC-11, AC-6).** Exit 1, and each is one `- ` line after
  `refused: the run did not go on, and nothing is changed` (for `resume`) or one `refused: ` line (for `accept`).
  - A run variable is set: the old line of `ownTerminal` (`src/guards/human.ts:17`) for the command without `--popup`.
  - `CLAUDECODE` is not set: `--popup is for the operator chat of Claude Code; in your own terminal, run the same command without --popup and --rule-file`.
  - `--rule-file` without `--popup`: `--rule-file goes only with --popup; in your own terminal, run the resume without --rule-file and answer yes to the changed rule files`.
  - AC-6: `the changed rule files are not the --rule-file paths; run: <command>`. `<command>` is
    `<commandName()> resume <id>`, then the options as given (`--comment`, each `--allow-test`, `--accept-norm`,
    `--more-usd`), then one `--rule-file <path>` per changed file in sorted order, then `--popup`. Each value is quoted
    with `shellWord` of `src/shared/shell-word.ts`. When no rule file changed and `--rule-file` is given, the same refusal
    has no `--rule-file` in `<command>`.
- **A10. The yes line.** `resume` writes it last in `writeDecisions` of `src/runner/resume.ts`, after the other decisions.
  The decisions are in this order: `allowTest`, `acceptNorm` (the trimmed reason, as written to the accepted norms),
  `moreUsd` (the number of dollars), `ruleFiles` (the changed rule files that the human said yes to). A resume with none of
  them writes no yes line. A `--popup` call with no decision is not refused by the program: guard-bash refuses it (AC-9).
- **A11. `stats` and the yes line.** `src/journal/stats-read.ts` passes over a line of type `yes`: it is no run line and no
  `skipped line`. Without this, the yes line would be a skipped line ("type is not step, answer or start"), and the spec
  says that `stats` ignores it.
- **A12. The `excludedCommands` entries in `customSettings`.** The lines `sandbox.excludedCommands: <entry>` come after the
  `sandbox.network.allowedDomains` entries. The line `replaced sandbox.excludedCommands … it was not a list` comes after
  the other `replaced` lines of lists.
- **A13. The manifest does not record `excludedCommands`** (`generatedSandbox` and `src/claude/sandbox-read.ts` do not
  change). So every user entry is kept as the user's. An entry that an older harness wrote stays; the user removes it by
  hand (Out of scope of the spec).

## Task 1: guard-bash asks for a popup form in the operator chat
Workflow: task
Criteria: AC-1, AC-2, AC-7, AC-8, AC-9, AC-10, AC-12, AC-13, AC-15
Text: Change only `templates/claude/hooks/guard-bash.sh` (no new hook file, no change to `gates-lib.sh` unless a small helper is needed there). The popup form is the whole command `agent-stack accept <run-id> --popup`, or `agent-stack resume <run-id> [options] --popup`, with `--popup` as the last word; `node bin/cli.mjs` instead of `agent-stack` only in an agent-stack project (answers A1 and A3). In an allowed mode, guard-bash answers `ask`, so Claude Code shows its permission popup; the yes then runs the command.
  - Where: the loop over the parts of the command that refuses `init`, `generate`, `update`, `sync`, `accept` and the `resume` decisions today (the `MUTATE_*` patterns, about line 215). A popup try is a part that these patterns hit and that holds the word `--popup`. Also look inside the text of `bash -c '…'`, `sh -c`, `zsh -c` and `eval '…'`, opened as the first `sed` line of `delete_command` opens it: today the quote cut hides that text, and AC-13 must refuse it. A text in quotes that only names the command (a commit message) still passes.
  - The checks, in the order of answer A2, with the texts of answer A5. Who acts comes first (AC-7): `agent_id` in the hook input, or `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` set, gives the old line with the terminal command of answer A4, exit 2. Then the whole command (AC-13): refuse any `;`, `&&`, `||`, `|`, newline, `$(…)`, backtick, redirect (`>`, `<`), a prefix (`env`, `bash -c`, `sudo`, a package runner, anything before the name), a word after `--popup`, `--popup` on `init`, `generate`, `update` or `sync`, and a word that answer A3 does not allow. Then the mode (AC-8): `.permission_mode` of the hook input must be `default`, `acceptEdits` or `auto`; a missing field, `bypassPermissions`, `dontAsk`, `plan` or another word is a refusal; `gates.json` → `mode` `autonomous` is a refusal with NEEDS HUMAN DECISION. Then AC-9: a popup `resume` with none of `--allow-test`, `--accept-norm`, `--more-usd`, `--rule-file`. Then AC-13: the run id of the form `r-<yyyymmdd>-<hhmmss>`; for `accept`, the file `.claude/tmp/workflow-runs/<run-id>/journal.jsonl` must be a readable file, and its last line of type `answer` must have `kind` `done`.
  - The popup: print `{ "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "ask", "permissionDecisionReason": <reason> } }` with `jq -n --arg` on stdout, exit 0. The reason of `accept` is answer A6 (AC-1): read the journal with one `jq` call (`jq -R -s`, each line with `fromjson?`, so a broken line is passed over, as `src/runner/accept.ts` does), and take `workflow`, `guaranteed` and the questions of the last answer line. The reason of `resume` is answer A7 (AC-2).
  - AC-15, the cut: each text of the human (a path, the norm reason, the workflow name) longer than 120 characters becomes its first 119 characters and `…`. At most 10 paths of a kind are shown, then `and N more`. If the reason is still over 600 characters, remove the last shown path of `--rule-file`, then of `--allow-test`, one at a time, and count each in `and N more` of its kind, until the reason is at most 600 characters. The run id, the norm reason, the amount and the sentence of each kind stay (answer A7).
  - AC-10: the old forms in the operator chat. `accept` and a `resume` with `--allow-test`, `--accept-norm` or `--more-usd`, without `--popup`, are refused with exit 2 and the old line. Add `more-usd` to the options of `resume` in `MUTATE_END` (today only `allow-test` and `accept-norm`). When the hook input has no `agent_id` and no run variable is set, the line ends with ` or, in the operator chat, add --popup to the same command`. `init`, `generate`, `update` and `sync` get no such words.
  - AC-12: guard-bash writes no file for a popup try (`remember_delete` is only for a deletion of a role).
  - The NFR of the spec: read the command once in bash (no process per word; use `[[ =~ ]]` and `BASH_REMATCH` to take the words one by one) and the journal once. Bash 3.2: no `declare -A`, no `${x,,}`, no `mapfile`.
  Rules: the deployed hook is `.claude/hooks/guard-bash.sh` of a project; this repository gets it only when a human runs `update`, so change only the template. Keep every old line of guard-bash for the forms that hold no `--popup`. No new dependency. Every old test stays green (checked: the hook tests that touch `accept` and `resume` use `toContain` on the old lines: `tests/hooks/resume-guard.test.ts`, `tests/hooks/accepted-guard.test.ts`, `tests/hooks/guard-commands.test.ts`, `tests/hooks/mutate-option-value.test.ts`; no old hook test passes `resume --more-usd`).
  Tests, in the new file `tests/hooks/approve1-popup.test.ts`, each named `approve1 AC-<n>: <behaviour>`. Use `deployHarness`, `runHook`, `bash` and `write` of `tests/hooks/fixture.ts`; give the hook input `permission_mode` yourself (`{ ...bash(cmd), permission_mode: "auto" }`). Give `{ AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" }` to `runHook` for the operator chat, because the tests may run inside a run of the runner. Write a journal of a done run (and one of a stopped run) under `.claude/tmp/workflow-runs/<id>/journal.jsonl` of the temp project. AC-1: `ask` on stdout, exit 0, the reason with the run id, the workflow, `NO GUARANTEES` only when `guaranteed` is false, the number of open questions, the fixed sentence; `default`, `acceptEdits` and `auto` all ask; `node bin/cli.mjs` asks in a project named `@pasajero_0/agent-stack`; in another project it gives no `ask` (it is that project's own CLI, and guard-bash leaves it to the permission rules, as today). AC-2: each kind gives its sentence; two kinds together. AC-7: `agent_id`, `AGENT_STACK_RUN` and `AGENT_STACK_OWNER` each give exit 2 and the old line, no `--popup` in stderr, also for a command that AC-8 or AC-13 would refuse. AC-8: no field, `bypassPermissions`, `dontAsk`, `plan`, `xyz`, and `mode: autonomous` (with `patchGates`). AC-9: a popup resume with only `--comment`. AC-10: the hint for the chat, and no hint with `agent_id`. AC-12: the bytes of `.agents/accepted/` and `.claude/tmp/workflow-runs/` are the same before and after an `ask`. AC-13: each sign and prefix of the list, a word after `--popup`, `update --popup`, a bad run id, a missing journal, a stopped run, `bash -c '<popup form>'`. AC-15: a path of 200 characters is cut to 120 with `…`; 12 paths show 10 and `and 2 more`; a reason over 600 characters loses rule-file paths first and keeps every sentence and the norm reason.
Verify: pnpm vitest run tests/hooks/approve1-popup.test.ts

## Task 2: accept and resume take --popup, and write how the yes came
Workflow: task
Criteria: AC-3, AC-4, AC-6, AC-11
Text: The program side of the popup yes. guard-bash (Task 1) asks the human; the program then runs with `--popup` in the operator chat, with no terminal. The terminal way stays as it is.
  - `src/cli.ts`: `accept` gets `--popup`; `resume` gets `--popup` and `--rule-file <path>`, repeatable (collect into a list, as `--allow-test` does). Help texts say: `--popup`, the yes was given in the popup of Claude Code (the operator chat); `--rule-file`, a changed rule file the yes goes on with, only with `--popup`.
  - `src/guards/human.ts`: a new function for a popup call (for example `popupProblem(command, env)`): null for the operator chat (answer A8); the old `ownTerminal` line when a run variable is set; the line of answer A9 when `CLAUDECODE` is not set. `notAHuman` and `ownTerminal` stay as they are.
  - AC-3, `accept`: `src/commands/accept.ts` (`AcceptIo` gets `popup?: boolean`) and `prepareAccept` of `src/runner/accept.ts` (a fourth parameter, `popup = false`, so old callers stay). With `popup`, the check of a human is `popupProblem`, not `notAHuman`; no `Type yes:` is asked and no terminal is needed. `Mark` of `src/guards/acceptance-mark.ts` gets `by?: "popup" | "terminal"`, written after `time`: `popup` with `--popup`, `terminal` after `Type yes:` or `--yes`. `isMark` still reads a mark with no `by` (a mark from before 0.7.4).
  - AC-4, `resume`: `ResumeOptions` of `src/commands/resume.ts` and of `src/runner/resume-checks.ts` get `popup?: boolean` and `ruleFile?: string[]`. `humanProblems` of `resume-checks.ts` uses `popupProblem` when `popup` is set, also for a resume with no decision (AC-11), and stays as it is otherwise. `resume-checks.ts` has 252 lines: add only the call there.
  - AC-6, `rulesYes` of `src/commands/resume.ts`: with `popup`, ask nothing. When the changed rule files (the names that the `rule file:` lines print) are exactly the `--rule-file` paths, go on. Else refuse with exit 1, write nothing, and print the line of answer A9 with the exact command. Without `popup` it asks `Type yes:` as today.
  - AC-11: `--rule-file` without `--popup` is refused first, with exit 1 and the line of answer A9, before any check that reads the run.
  - The yes line (answer A10): a new function in `src/journal/journal.ts` builds `{ "type": "yes", "time", "run", "by", "decisions": [ … ] }`. `writeDecisions` of `src/runner/resume.ts` appends it to `run.job.journal` with `appendLine`, after the other decisions, when the journal is known and at least one decision is there. `by` is `popup` for a `--popup` call, else `terminal`. Pass `by` and the confirmed rule files through `ResumePlan` (an optional field, so a plan without it writes `terminal`).
  - Answer A11: `src/journal/stats-read.ts` passes over a line of type `yes`: no run line, no `skipped line`.
  Rules: the refusal lines of the program when `CLAUDECODE` is set and `--popup` is not given stay word for word (`src/guards/human.ts:17`, the lines of `humanProblems` and `rulesYes`). No line of the program for a run variable holds `--popup`. Nothing is written when one refuses. In `src/runner`, `src/guards` and `src/journal`, write no new string with `.claude` or `.agents` in it: use `ACCEPTED_DIR` and `WORKFLOW_RUNS_DIR` (`tests/guards/fixed-in-code.test.ts` counts each such string). No new dependency. No code file grows over 300 lines. No export that only tests use (`pnpm check:dead`). Every old test stays green (checked: no old test compares a mark or a journal of a resume with a decision as a whole; they use `toMatchObject`, `toContain` or a filter by type).
  Tests, in the new file `tests/runner/approve1-popup-yes.test.ts`, each named `approve1 AC-<n>: <behaviour>`. Use the fixtures of `tests/runner/` (`gate-fixtures.ts` `handJournal` for a done run, `resume-fixtures.ts` for a stopped run). Give the environment yourself (`env` of `acceptCommand`, `human` of `resumeCommand`), never `process.env`. AC-3: `{ CLAUDECODE: "1" }` with `popup` and `tty: false` writes the mark with `"by": "popup"` and asks nothing; `Type yes:` and `--yes` each write `"by": "terminal"`; a mark with no `by` is still read by a gated `start`. AC-4: a popup resume with `--allow-test` and `--more-usd` writes the same files as a terminal resume and one yes line with `"by": "popup"` and both decisions; a terminal resume with `--accept-norm` writes the line with `"by": "terminal"`; a resume with no decision writes no yes line; `statsCommand` on that journal prints no `skipped line`. AC-6: changed rule files and a wrong `--rule-file` set are refused with exit 1, the exact command, and no change of the run folder; the exact set goes on with no question. AC-11: `--popup` with `AGENT_STACK_RUN` or `AGENT_STACK_OWNER` set (the old line, no `--popup` in it), `--popup` without `CLAUDECODE`, and `--rule-file` without `--popup`: each exit 1, no mark, no decision file, no new journal line. Make temp folders with `mkdtempSync(join(tmpdir(), ...))` and remove them in `afterEach`.
Verify: pnpm vitest run tests/runner/approve1-popup-yes.test.ts

## Task 3: generate and update write the two popup entries of excludedCommands
Workflow: task
Criteria: AC-5, AC-14
Text: The popup forms leave the sandbox, nothing wider. This task holds every old-test change of the story, so a human allows them once, with one command: `node bin/cli.mjs resume <run-id> --allow-test tests/claude/sandbox-generate.test.ts --allow-test tests/claude/sandbox-merge.test.ts --popup` (or the same without `--popup`, in a terminal).
  - New file `src/claude/own-project.ts`: `isAgentStackProject(dir)` is true when `<dir>/package.json` is a JSON object whose `name` matches `^(@[^/]+/)?agent-stack$`, as `pkg_is_ours` of guard-bash. A missing, unreadable or broken file gives false.
  - `src/claude/sandbox.ts`: `SandboxBlock` gets `excludedCommands: string[]` after `network`. `buildSandboxBlock(domains, writePaths = [], ownProject = false)` writes it as the last key: `["agent-stack accept * --popup", "agent-stack resume * --popup"]`, or with `ownProject` `["node bin/cli.mjs accept * --popup", "node bin/cli.mjs resume * --popup"]`. `withDomains(settings, domains, ownProject = false)` passes it on. Old callers stay as they are. `allowUnsandboxedCommands` stays `false`. `generatedSandbox` does not change: the manifest does not record `excludedCommands` (answer A13).
  - `src/claude/harness.ts`: `buildHarnessFiles(params, templatesDir?, ownProject = false)` gives it to `buildSettings`. `emitHarness` (used by `generate` and `init`) passes `isAgentStackProject(projectDir)`. `harness.ts` has 285 lines: add only the parameter.
  - `src/commands/update.ts` and `src/claude/update-plan.ts`: `update` passes `isAgentStackProject(projectDir)` to `buildHarnessFiles`, and `planUpdate` (its options get `ownProject?: boolean`) passes it to `withDomains`.
  - AC-5 and AC-14, `src/claude/sandbox-merge.ts`, `mergeSandbox`: `excludedCommands` follows the rule of `denyRead`. Absent: the harness entries. Not a list (a string, `null`, an object, a number): the harness entries and one line `replaced sandbox.excludedCommands in .claude/settings.json: it was not a list`. A list: the harness entries, then each user entry once (`mergeList` with an empty `before`), each user entry reported in `customSettings` as `sandbox.excludedCommands: <entry>`, a non-string entry as JSON. The place of the lines is answer A12. The key comes after `network`, before the user's other keys; it is no longer reported as an other key `sandbox.excludedCommands`.
  - Old test `tests/claude/sandbox-generate.test.ts`: in "sandbox1 AC-1: settings.json holds the exact Contract block for pnpm + gh", the expected block gains the key `excludedCommands` with the two `agent-stack` entries (the line count changes); in "sandbox1 AC-1: sandbox sits between permissions and hooks, keys in the Contract order", the key list ends with `excludedCommands`; in "sandbox1 AC-1: the secret folders and the block builder follow the Contract", the builder object gains the key. Change nothing else in the file.
  - Old test `tests/claude/sandbox-merge.test.ts`: in "sandbox1 AC-8: other keys follow the harness keys at their place and are reported" and "sandbox1 AC-13: a wrong-typed filesystem or network is replaced; the user's other keys stay", `excludedCommands` is the two harness entries, then the user's entry (`docker`, `x`); the reported line `sandbox.excludedCommands` becomes `sandbox.excludedCommands: docker` (and `: x`), at the place of answer A12. Change nothing else in the file.
  - These two files are all the old tests that change. Checked: the other tests compare the block with `buildSandboxBlock` (`tests/claude/sandbox-update.test.ts`, `sandbox-merge.test.ts` "a sandbox that is not an object"), compare a run with itself (`tests/claude/sandbox-lists.test.ts` AC-17, `sandbox-merge.test.ts` "a second update keeps the same file"), report no `excludedCommands` of the user (`sandbox-merge.test.ts` "the Contract order": the harness entries print no line), read only the manifest or one list (`sandbox-deny-write.test.ts`, `sandbox-switchboard.test.ts`, `sandbox-lists.test.ts`), or read `permissions` and `hooks` only (`permissions-channels.test.ts`, `drive1-*.test.ts`, `harness.test.ts`). `tests/claude/sandbox-cache.test.ts` and `tests/claude/sandbox-accepted.test.ts` stay unchanged.
  Rules: no new dependency; the sandbox block changes only by the `excludedCommands` key; the manifest and `.claude/gates.json` do not change. No code file grows over 300 lines. No export that only tests use. Every other old test stays green.
  Tests, in the new file `tests/claude/approve1-excluded.test.ts`, each named `approve1 AC-<n>: <behaviour>`. Use a temp project with `vi.spyOn(process, "cwd")`, as `tests/claude/sandbox-merge.test.ts` does. AC-5: `generate` in a project with no package.json writes the two `agent-stack` entries as the last key of `sandbox`; with `{ "name": "@pasajero_0/agent-stack" }` (and with `agent-stack`) the two `node bin/cli.mjs` entries; `update` writes the same; user entries `["docker", "agent-stack accept * --popup"]` give the two harness entries then `docker`, each once, with one `sandbox.excludedCommands: docker` line; a second `update` gives the same bytes; the manifest has no `excludedCommands`; `isAgentStackProject` is false for a broken package.json. AC-14: `"x"`, `null`, `{}` and `42` each give the two entries and the one `replaced` line; `["docker", 7, { "a": 1 }]` keeps `7` and `{"a":1}` after the harness entries and reports them as JSON. Make temp folders with `mkdtempSync(join(tmpdir(), ...))` and remove them in `afterEach`.
Verify: pnpm vitest run tests/claude/approve1-excluded.test.ts

## Task 4: the documents name the popup yes
Workflow: docs
Criteria: none
Text: Write the five lines of `## Documents` of the spec. Do not change other parts. Do not use the phrase "cannot leave the sandbox" or "cannot escape the sandbox" in README.md (`tests/claude/docs-sandbox1.test.ts` forbids it).
  - `docs/GLOSSARY.md`: at **Acceptance mark**, it is written after a yes in a terminal or a popup yes, and it holds `by` (`popup` or `terminal`; a mark from before 0.7.4 has none). At **Run modes**, the runner keeps the five decisions for a human, in a terminal or in a popup; at night the operator opens no popup unless the human said that they are near. At **Allowed old test**, before the popup the operator runs the test groups that the change touches and names every old test file in one command. New entries **Popup yes** (a yes that the human gave in the popup of Claude Code for a popup form; in the terminal and, through Remote Control, on the phone) and **Yes line** (one journal line `{ "type": "yes" }` that `resume` writes after a decision of a human, with `by` and the decisions).
  - `README.md`: the popup forms `agent-stack accept <run-id> --popup` and `agent-stack resume <run-id> [options] --popup` (in an agent-stack project `node bin/cli.mjs`, after `pnpm build`); `--rule-file <path>`, one per changed rule file, only with `--popup`; what the popup shows (the run, its workflow, `NO GUARANTEES`, the open questions; for a resume each path, the norm reason, the amount, and what the yes allows); where guard-bash refuses (a role, a subagent, a mode other than `default`, `acceptEdits` and `auto`, `mode: autonomous`, a command that is not the whole popup form, a resume with no decision); and the two `excludedCommands` entries that `generate` and `update` write.
  - `CHANGELOG.md`, entry 0.7.4 (now "in work"): the popup yes of `accept` and `resume` (`--popup`, `--rule-file`, `by` in the mark and the yes line in the journal); the two `excludedCommands` entries; and that guard-bash now refuses `resume --more-usd` without `--popup` too.
  - `docs/roadmap.md`: the item "The yes of the human in Claude Code" names the stage `approve1`.
  - New `docs/adr/0022-the-yes-of-a-human-in-a-popup.md`, in the form of ADR 0021, decided 2026-12-23 by the Owner: Q1, the popup of Claude Code (a question with buttons rejected); Q2, `sandbox.excludedCommands` with the exact popup forms only (a wider entry rejected). It says that this changes one rule of `docs/specs/sandbox1/SPEC.md`: until now the sandbox block held no `excludedCommands` of its own. Add its row to the table of `docs/adr/README.md`, as the other ADRs have.
Verify: grep -q "rule-file" README.md
