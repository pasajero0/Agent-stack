# Plan of evidence1

Goal (the Owner's words, `docs/roadmap.md`, gate G4 and step 7 of "The finish: level L3"): "each PR has a file that
shows the working behaviour, not only green tests", and "the runner also runs the changed behaviour for real and keeps
what it saw".

Spec: [SPEC.md](SPEC.md). The places of the tasks were read in the code of commit `24a0bde2` (31/12/2026).

This plan has no Show line. The runner that runs it is the installed version 0.7.6, which does not read the field.

1. Task 1: the Show line in plan-check.
2. Task 2: the step `evidence` in the switchboard, its stops, and the plans with no real run.
3. Task 3: the real run: the result copy, `commands.build`, the Show command and the evidence file.
4. Task 4: the clean, the masking and the cut of the output.
5. Task 5: the section `## Real run` of the story report, and the trap story.
6. Task 6: the documents.

The documents come last, in the usual order. Reason: `commands.build` is no new top key of `.claude/gates.json`, and
the only README test of the settings (`tests/claude/q1-gates-schema.test.ts`, `Q1 AC-5`) asks only for each top key. So
no test of a code task needs a new line in `README.md`.

## Rules for every task

- Each test of a criterion is named `evidence1 AC-<n>: <behaviour>`; `.claude/bin/trace` finds no other form. Each task
  writes its tests in its own new file. One criterion gets one test; a criterion that names several cases gets one test
  for each named case (`it.each` is fine). No extra tests of helpers or of wording.
- Each new file starts with a one-line `/** ... */` header (the codemap reads it). No code file grows over 300 lines
  (`slo.maxFileLines`). Files near the limit: `src/runner/types.ts` (299 lines), `src/switchboard/run-config.ts` (294),
  `src/commands/story.ts` (275), `src/runner/story-report.ts` (263). `src/runner/story.ts` does not exist. New logic goes
  into new files, named in each task; these four files get at most the lines that each task names.
- Layers (`pnpm check:deps`): the step lives in `src/checks/evidence-*.ts`. `src/checks` imports nothing from
  `src/journal` or `src/runner` (only `import type` from `src/runner/types.ts`). The story report (`src/runner`) may import
  from `src/checks` and `src/journal`. No import cycle, also no type-only cycle (`node .claude/bin/import-cycles.mjs`).
- Names: no new code under `src/runner`, `src/guards`, `src/checks` or `src/journal` names a step, a run name or a role in
  quotes. The run name `evidence` and the record name `build` are constants in `src/switchboard/words.ts` (`EVIDENCE`,
  `BUILD`).
- Fixed values (`tests/guards/fixed-in-code.test.ts`): a number constant must not have a name with a limit word (`max`,
  `min`, `seconds`, `calls`, `timeout`, ...). Use names such as `LINE_CHARS = 300`, `SECRET_CHARS = 8`,
  `BEARER_CHARS = 20`, `EXIT_TOP = 255`. No string in these folders is a path with `.claude` or `.agents`. The plan expects
  no new entry in that test.
- Processes: git only through `git()` and `mustGit()` of `src/adapters/git/git.ts`. A command runs only through `runIn`
  of `src/checks/hidden-result.ts` (that is, `runCheck` with `run.checkTimeoutMin`, `run.checkSilentMin` and the run
  mark). Paths are compared after `realpath`. Follow the portability skill (macOS `/var` is `/private/var`; never match
  `/tmp` as a substring).
- Tests: no test imports `node:child_process`; tests take `execFileSync`, `spawnSync` and `spawn` from
  `tests/child-env.ts`. Fixture projects come from `fs.mkdtemp` under `os.tmpdir()`, and each test file that makes a
  temp folder removes it (`pnpm arch-scan` counts a `mkdtempSync` with no `rmSync`). No test reads `.claude/` of this
  repository. The Show command of a test is a small script of the fixture run by node, never a real system tool. A test
  stays below 5 seconds: a time limit in a test is a fraction of a minute in the fixture gates (`run.checkTimeoutMin`
  takes any number above 0, for example `0.002`). Do not change `vitest.config.ts`. Do not use the words "driver" and
  "quick" in new files (`tests/docs/glossary-words.test.ts` counts them).
- No new dependency, no new kind of run, no new stop name, no model call, no step in the workflow `task`, no
  `git worktree`. Dead exports are red (`pnpm check:dead`): each new export has its caller in the same task.
- No task changes `.claude/agents/`, `.claude/gates.json`, `.agents/` or `templates/switchboard/default/`.
- Old tests stay unchanged. In particular `tests/checks/plan-check.test.ts`, `tests/checks/plan-story.test.ts`,
  `tests/claude/switchboard-default.test.ts`, `tests/claude/q1-gates-schema.test.ts`, `tests/claude/harness.test.ts` and
  the tests of the step `hidden` stay unchanged and green. No task plans a change of an old test. If a task finds that it
  must change one, it stops and answers TEST_CONFLICT with the file and the reason.

## Answers the tasks follow

The operator decided A1, A2 and A3. The spec leaves A4 to A12 open; the tasks follow these answers until a human says
otherwise (they are also in `needsHumanDecision` of the report of this plan).

- **A1. A red `commands.build`.** The Show command does not start. The line of the exit in the evidence file says
  `exit: not started`, and the output block holds the kept lines of the build.
- **A2. The order of the output work.** First the last 50 lines are kept (`runCheck` gives them). Then ANSI codes are
  removed and CR LF is read as LF. Then comes the masking. Then each line is cut to 300 characters.
- **A3. A key block with neither end.** A key block that lost both its `BEGIN` line and its `END` line in the kept lines
  is not masked. It is a known limit; the README says that masking is a filter.
- **A4. A Show line with a problem at run time.** If the plan at HEAD has a Show line that plan-check would refuse (two
  Show lines, an empty one, a bad ` (exit <n>)`, `none` with no reason, more than one plain command), the step stops
  `blocked` with the first such line. It is a case of "the plan cannot be read" of AC-9.
- **A5. No folder of the run.** The evidence file stands in the folder of the journal of the run (`dirname` of
  `run.job.journal`). A run with no `run.job.story` or no `run.job.journal` is no end run of a story: the step stops
  `blocked` (AC-9).
- **A6. The seconds.** The line of the exit gives the whole seconds of the Show command (rounded). When the Show command
  did not start (A1), it gives `0 s`.
- **A7. A time limit in the file.** The line of the exit says `exit: time limit`.
- **A8. The reason of a red build** uses the form of AC-8 with 0 as the expected exit:
  `` evidence: `<build command>` exited <n>; the plan expects 0 ``.
- **A9. The records of the step.** With a command: `commands` of the step result holds
  `{ name: BUILD, cmd: <build command>, exit }` when `commands.build` is set, and `{ name: EVIDENCE, cmd: <Show command>,
  exit }` when the Show command started. With `none` or no Show line: `{ name: EVIDENCE, cmd: "none", exit: 0 }`, so the
  story report does not list `evidence` as not run. The `cmd` of a record is masked as the file is (Task 4).
- **A10. A key block in the count.** Each line of a masked key block becomes `[masked]`. One block counts as one masked
  place. A value of an environment variable or a key form counts one place for each time it is replaced.
- **A11. The line `File:`** is the last line of the section `## Real run` of the story report, after the text of the file.
- **A12. An aborted step** (the signal of the run) writes no evidence file and ends `aborted`; the copy is removed.

## Task 1: the Show line in plan-check
Workflow: task
Criteria: AC-1, AC-2, AC-7
Text: plan-check reads one line `Show:` before the first task of `PLAN.md`, but only when the end workflow of `story.json` has a step that runs `evidence`.
  - `src/switchboard/words.ts`: add `EVIDENCE = "evidence"` and `runsEvidence(step)` (the step has `EVIDENCE` in its `run`), next to `HIDDEN` and `runsHidden`. Do not add `EVIDENCE` to `BUILT_IN_RUNS` yet: Task 2 adds it together with the step, so no run name exists without its step.
  - `src/runner/types.ts` (299 lines): `WorkflowNames` gets `showing?: boolean`, written as one line with its comment (`/** The end workflow of story.json has a step that runs evidence; absent means no. */ showing?: boolean;`), so the file stays at 300 lines. If it would still pass 300 lines, move `WorkflowNames` to a new file `src/runner/workflow-names.ts` and import it with `import type` in `src/runner/types.ts`, `src/runner/start.ts` and `src/checks/plan-check.ts`.
  - `src/runner/start.ts`, `workflowNames(board)`: set `showing: true` when `board.story` is not null and the end workflow `board.story.end` has a step for which `runsEvidence` is true; leave the key out otherwise.
  - `src/checks/plan-verify.ts`: export `scan` (it reads the words of a command and the operators between commands). `src/checks/plan-parse.ts`: export a test of a task heading (for example `isTaskHeading(line)`, from the regex `HEADING`), and use it in `take` too.
  - New file `src/checks/plan-show.ts`. `showLine(markdown)` reads the plan, outside code fences: the lines in field form named `Show` (bold, in a list or in backticks, as `FIELD_LINE` of `plan-parse.ts` reads a field), before and after the first task heading. It gives one of: `{ kind: "command", command, exit }` (the expected exit is 0, or `<n>` of a last ` (exit <n>)`), `{ kind: "none", reason }` (the value is `none: <reason>`), `{ kind: "missing" }`, or `{ kind: "bad", problems }`. A pair of backticks around the whole value is removed. The problems, one line each, each starting `Show: `: more than one Show line; a Show line inside a task (after the first task heading); an empty value; a ` (exit <n>)` whose `<n>` is not a whole number from 0 to 255; `none` with no reason. `showProblems(dir, markdown, entries)` gives the lines of `showLine` and, for a command: more than one plain command (`scan` finds an operator); a command that the allow list refuses (`checkAllowed` of `src/guards/allow-list.ts`; a failed check is `blocked`, as in `verifyProblems`); a test command. A test command (spec, Contract) starts with the text of `commands.test` or `commands.testFile`, or has a word that, with a leading `./` removed, matches a glob of `testGlobs` by `globMatch` of `src/utils/glob-match.ts`. Read these three values with `loadRunnerConfig(dir)` of `src/switchboard/run-config.ts`. A missing Show line is a problem here: `Show: the plan has no Show line; write one line Show: <command> before the first task, or Show: none: <reason>`. Each line says what to write. If `pnpm check:clones` finds a clone of the field regex, export the shared part from `plan-parse.ts` and use it in both files.
  - `src/checks/plan-check.ts`: read the plan text once; when `workflows.showing === true`, add the lines of `showProblems` to `problems` (and its blocked lines to `blocked`). With `showing` absent, nothing changes: the old tests give no `showing`.
  - Tests, new file `tests/checks/evidence1-plan-show.test.ts`, each named `evidence1 AC-<n>: <behaviour>`. Build the projects as `tests/checks/plan-story.test.ts` does (`repo`, `put`, `git` of `tests/runner/cycle-fixtures.ts`), with `testGlobs` `["*.test.*"]`, `commands.test` `pnpm test`, and an allow list that takes `node`, `pnpm vitest run` and `pnpm test`. AC-1: `it.each` over the three forms (`Show: node show.mjs`, `Show: node show.mjs (exit 1)`, `Show: none: a refactor, no visible change`) with `showing: true`: no line starts with `Show`. AC-2: a run of a `plan` workflow (with `play` of `tests/runner/cycle-fixtures.ts`, as `tests/checks/plan-check.test.ts` does) on a board whose `story.json` names an end workflow with no step that runs `evidence`: a plan with no Show line passes plan-check. AC-7: `it.each` over the nine named cases with `showing: true` (no Show line; two Show lines; a Show line inside a task; an empty Show line; `node a.mjs && node b.mjs`; a command the allow list refuses; `pnpm vitest run ./tests/a.test.ts`; `(exit 300)`; `none:` with no reason): exactly one line starts with `Show: ` and names the problem.
Verify: pnpm vitest run tests/checks/evidence1-plan-show.test.ts

## Task 2: the step evidence in the switchboard, its stops, and the plans with no real run
Workflow: task
Criteria: AC-6, AC-9, AC-13, AC-14, AC-15
Text: Add the built-in run name `evidence`, its rule, the key `commands.build`, and the step with all paths that start no command. Task 3 adds the real run: until then, a Show command that passes the allow list ends the step `blocked` with the line `evidence: the real run is not built yet`.
  - `src/switchboard/words.ts`: add `EVIDENCE` to `BUILT_IN_RUNS`; add `BUILD = "build"` (the name of the record of `commands.build`). `isCheck` and `canProve` stay as they are for it, as for `HIDDEN`.
  - `src/switchboard/story-rules.ts`: the rule of `hiddenRules` holds for both `HIDDEN` and `EVIDENCE` (AC-14): a step that runs the name with another name, and a step that runs it in a workflow that is not the end workflow of `story.json`, each give one line that names the file of the workflows, the workflow and the step, and says what to write. The lines of `hidden` stay word for word as they are (old tests read them).
  - `templates/switchboard/workflows.schema.json`: the description of `run` names the built-in names `hidden` (runs the hidden checks of a story; only in the end workflow) and `evidence` (starts the Show command of the plan once in a temp copy at HEAD; only in the end workflow).
  - `src/switchboard/run-config.ts` (294 lines; at most 2 new lines): `RunnerConfig.commands` gets `build?: string`, in the same line as the other keys of `commands`. `loadRunnerConfig` reads it in the form of `testFile`: `str(cmds, "build", "", "commands.build")`, trimmed, left out when empty. The call form `(cmds, "build"` matters: `tests/claude/q1-gates-schema.test.ts` (`Q1 AC-4`) finds the key by it. `templates/claude/gates.schema.json`: `commands.properties.build`, `type` `string`, description "A command that builds the project before the real run of the step evidence; it runs in the same temp copy. Optional; empty runs nothing." Do not add `build` to `buildGatesConfig` of `src/claude/gates.ts`: `generate` does not write it.
  - `src/runner/steps.ts`: in `runStep`, a step for which `runsEvidence` is true goes to `evidenceStep(run, step.step)`, right after the line of `runsHidden`.
  - New file `src/checks/evidence-step.ts`: `evidenceStep(run, stepName)`. In this order: (1) no `run.job.story` or no `run.job.journal`: `blocked`, one line that says the step runs only in the end run of a story and names `agent-stack story <plan-run-id>` (answer A5). (2) Read the plan at HEAD: `git show HEAD:<folder of story.spec>/PLAN.md` (posix path). A failure: `blocked`, one line that names the plan path. (3) `showLine` of Task 1: `bad` is `blocked` with its first line (answer A4); `missing` (AC-15): no copy, no command, the evidence file text `none — the plan names no Show line`, outcome `ok`, and the warning `evidence: no real run: <plan path> has no Show line` through `noted(fresh(run, ...))` of `src/guards/writes.ts`; `none` (AC-6): no copy, no command, the evidence file text `none — the plan says: <reason>`, outcome `ok`. Both give the record of answer A9. (4) The allow list: `refusal` of `src/checks/commands.ts` for `commands.build` (when set, from `run.config.commands.build`) and for the Show command; a refusal is `blocked` with `evidence: ` and the text of `refusal` (AC-9). (5) Until Task 3: `blocked`, `evidence: the real run is not built yet`.
  - New file `src/checks/evidence-text.ts` (pure): `EVIDENCE_FILE = "evidence.md"`, and `noneText(line)`: the file text for no real run: the heading `## Real run`, a blank line, and the one line. The step writes the file with `writeAtomic` of `src/utils/write-atomic.ts` at `join(dirname(run.job.journal), EVIDENCE_FILE)`.
  - Tests, new file `tests/checks/evidence1-step.test.ts`, each named `evidence1 AC-<n>: <behaviour>`. A new helper `tests/checks/evidence-fixtures.ts` makes a temp git project with a spec, a `PLAN.md` beside it (with a Show line given by the test), the end workflow `{ "step": "evidence", "run": ["evidence"] }` that `story.json` names as `end`, a `show.mjs` script, and `node` in `run.allowedCommands`; the tests call `runWorkflow` with `Deps` from `tests/runner/role-fixtures.ts`, `Job.story` and `Job.journal` in a temp run folder. Prove: AC-6 (`Show: none: a refactor`: outcome ok, the evidence file is the heading and `none — the plan says: a refactor`, `show.mjs` did not run (it writes a mark file outside the project when it runs), and no folder whose name starts with `agent-stack-evidence-<projectKey of the project>-` (the prefix of Task 3) is in `os.tmpdir()`); AC-9 (`it.each` over the named causes: the allow list refuses `commands.build`; it refuses the Show command; `PLAN.md` is not in HEAD; no `Job.story`: each stops `blocked` with one line that names the cause, and `show.mjs` did not run); AC-13 (two cases: `generate` into a temp project gives `story-end` no step that runs `evidence`; the same project with the step of the Contract added by hand after the step that runs the checks: `board(dir)` of `tests/runner/fixtures.ts` exits 0); AC-14 (`it.each` over a step that runs `evidence` in the task workflow, and a step that runs `["evidence", "test"]` in the end workflow: `board(dir)` exits 1 with one line that names the file, the workflow and the step); AC-15 (a plan with no Show line: outcome ok, the file says `none — the plan names no Show line`, the journal line of the step has the warning `evidence: no real run: <plan path> has no Show line`, and `show.mjs` did not run).
Verify: pnpm vitest run tests/checks/evidence1-step.test.ts

## Task 3: the real run: the result copy, commands.build, the Show command and the evidence file
Workflow: task
Criteria: AC-3, AC-4, AC-8, AC-10
Text: Replace the line `evidence: the real run is not built yet` of Task 2 with the real run. The output is written as `runCheck` keeps it (its last 50 lines); Task 4 adds the clean, the masking and the cut, so until then the line of the exit says `masked places: 0`.
  - `src/checks/hidden-result.ts`: export `runIn` (no other change). Its new caller is `src/checks/evidence-run.ts`.
  - New file `src/checks/evidence-run.ts`: `realRun(run, show, build)`. Make the result copy with `makeCopy(run.job.projectDir, <prefix>)` of `src/adapters/git/temp-copy.ts`; the prefix is `agent-stack-evidence-<projectKey of the project>-<process.pid>-` (`projectKey` of `src/checks/hidden-paths.ts`), so a test finds the copies of its own project. In the copy: run `commands.build` first when it is set, then the Show command, each with `runIn`. A red build or a time limit of the build: the Show command does not start (answer A1). Measure the whole seconds of the Show command (answer A6). `removeCopy` in `finally`, so the copy goes on every end: ok, red, blocked, aborted and a thrown error (AC-10). It gives the exits, the kept lines, the seconds, the commit (`copy.head`), or `aborted`.
  - `src/checks/evidence-step.ts`: after the allow list, call `realRun`. The outcome (AC-3, AC-8): `ok` when the build passed (or is not set) and the Show command ended with the expected exit; `red` for any other exit of the Show command, a build exit other than 0, or a time limit of either (also a time limit by `run.checkSilentMin`). The red reason is one line, then the kept lines: `` evidence: `<command>` exited <n>; the plan expects <m> ``, or `` evidence: `<command>` ran over run.<key> (<k> min) `` where `<key>` is `checkSilentMin` when the check was silent and `checkTimeoutMin` otherwise, and `<k>` is its value; a red build uses the form of answer A8. An abort ends `aborted` with no file (answer A12). `commands` of the step result holds the records of answer A9. Write the evidence file on ok and on red (AC-4).
  - `src/checks/evidence-text.ts`: `evidenceText(facts)`: the form of the Contract, in this order: `## Real run`, a blank line, `` Command: `<command>` ``, `Expected exit: <m> · exit: <n> · <s> s · commit <40-character sha> · masked places: <k>` (`exit: not started` for answer A1, `exit: time limit` for answer A7), `` Build: `<build>` · exit <n> `` only when `commands.build` is set, `Written by agent-stack <toolVersion()> from what it ran; no role wrote it.` (`toolVersion` of `src/shared/tool-version.ts`), a blank line, then the output in a fence of the kind `text`. The fence has three backticks, or one more than the longest run of backticks in the output. For answer A1 the output block holds the kept lines of the build. No value comes from a role or its answer.
  - Tests, new file `tests/checks/evidence1-run.test.ts`, each named `evidence1 AC-<n>: <behaviour>`, with the helper `tests/checks/evidence-fixtures.ts` of Task 2. Prove: AC-3 (`commands.build` is `node build.mjs`, the Show line is `node show.mjs`: the step is ok; `build.mjs` ran before `show.mjs` in a folder under `os.tmpdir()` that is not the project (each script appends its name and `realpath` of its cwd to a log file outside the project); the journal line of the step has the records `build` and `evidence` with exit 0); AC-4 (a fake role step of a role that only reads, before `evidence`, answers with a report that holds other numbers (another exit, another sha, another command); the evidence file has the command, `Expected exit: 0`, the real exit, the whole seconds, the sha of HEAD of the project, the output of `show.mjs`, in the order of the Contract, and none of the numbers of the role); AC-8 (`it.each` over three named cases: `show.mjs` exits 1 with `Show: node show.mjs`; `build.mjs` exits 2; `show.mjs` sleeps past `run.checkTimeoutMin` of `0.002`: each ends the step `red` with the reason line of the criterion or of answer A8, the last lines in the reason, and an evidence file; for the build case the file says `exit: not started` and holds the lines of the build); AC-10 (`it.each` over the four ends ok, red, blocked (the allow list refuses the Show command) and aborted (the test aborts the signal while `show.mjs` waits): `show.mjs` and `build.mjs` write, change and delete files in their cwd; after the step, HEAD and `git status --porcelain` of the project are as before, and no folder with the prefix of this project is in `os.tmpdir()`).
Verify: pnpm vitest run tests/checks/evidence1-run.test.ts

## Task 4: the clean, the masking and the cut of the output
Workflow: task
Criteria: AC-11, AC-12
Text: Before the evidence file and the reason are written, the kept lines and the command are cleaned and masked, in the order of answer A2.
  - New file `src/checks/evidence-mask.ts` (pure): `maskText(lines, command, env)` gives the masked lines, the masked command and the count of masked places. `env` is the environment of the real run: `{ ...process.env, ...<the env that runIn adds> }`; a test gives its own. It replaces: (1) the value of each variable of `env` whose name contains TOKEN, SECRET, PASSWORD, PASSWD, KEY, CREDENTIAL, AUTH or COOKIE (case ignored) and whose value has 8 characters or more, by `[masked: <NAME>]`; (2) the key forms `sk-ant-`, `ghp_`, `gho_`, `github_pat_` (each with the characters of the token after it), `AKIA` and 16 capitals or digits, `xox` and one letter and `-` (and the token after it), `Bearer ` and 20 characters or more, by `[masked]`; (3) a key block: from a line with `-----BEGIN` and `PRIVATE KEY-----` to the line with `-----END` and `PRIVATE KEY-----`, each line becomes `[masked]`. When the kept lines hold the `END` line and not its `BEGIN` line, each line up to and with the `END` line becomes `[masked]`; when they hold only the `BEGIN` line, each line from it on becomes `[masked]`. A block that lost both its lines is not masked (answer A3). The count follows answer A10. Keep each regex linear (no nested quantifiers): the spec asks for at most 2 s for 50 kept lines of 10 000 characters each.
  - `src/checks/evidence-text.ts`: `cleanLines(tail)`: split the kept lines on LF, remove ANSI codes (export `ANSI` of `src/checks/run-check.ts` and use it, so there is one regex), and remove a CR at the end of a line. Then `maskText`, then the cut of each line to 300 characters (`LINE_CHARS`). The evidence file and the reason of a red step (Task 3) use these lines, the masked command and the count in `masked places: <k>`. The `cmd` of the records of the step is the masked command (answer A9).
  - `src/checks/evidence-step.ts`: pass the env of the real run to `maskText`.
  - Tests, new file `tests/checks/evidence1-mask.test.ts`, each named `evidence1 AC-<n>: <behaviour>`. AC-11 (one test through the step, with the helper of Task 2: `show.mjs` prints 60 lines, some with ANSI colour codes and CR LF ends, and one line of 400 characters that holds a value of `EVIDENCE_TEST_TOKEN` (set with `vi.stubEnv`) across character 300: the evidence file holds the last 50 lines only, no ESC character, no CR, no line of the block longer than 300 characters, and `[masked: EVIDENCE_TEST_TOKEN]` where the value was, with no part of the value left). AC-12 (`it.each` over the named cases, on `maskText`: a value of a variable whose name holds each of the eight words; each key form (`sk-ant-`, `ghp_`, `gho_`, `github_pat_`, `AKIA` with 16 characters, `xoxb-`, `Bearer ` with 20 characters); a whole key block; a block whose `BEGIN` line is cut away; a block whose `END` line is cut away: the text holds the mark of the criterion and not the secret, and the count is right. Plus one test through the step: the Show command holds a value of `EVIDENCE_TEST_SECRET`; the evidence file and the journal line of the step hold `[masked: EVIDENCE_TEST_SECRET]` and not the value, and the line of the exit says `masked places: 1`).
Verify: pnpm vitest run tests/checks/evidence1-mask.test.ts

## Task 5: the section Real run of the story report, and the trap story
Workflow: task
Criteria: AC-5, AC-8
Text: The story report gets the text of the evidence file of its newest end run, and the trap story proves the whole path: green tests, a wrong exit of the real run, a red end run, a fix run, a green second end run.
  - New file `src/runner/story-report-evidence.ts`: `evidenceOf(dir, endRunId)`: reads `join(runFolder(dir, endRunId), EVIDENCE_FILE)` (`runFolder` of `src/journal/run-folder.ts`, `EVIDENCE_FILE` of `src/checks/evidence-text.ts`) and gives `{ path, text }` with the path from the project root in posix form (as `reportPath` of `src/runner/story-report.ts` builds it), or null when there is no file or it cannot be read. It never throws.
  - `src/runner/story-report-types.ts`: `StoryFacts` gets `evidence: { path: string; text: string } | null`. `src/runner/story-report.ts` (263 lines; at most 4 new lines): fill it from the newest end run, as `hiddenOf` finds it. `src/runner/story-report-text.ts`: after the section `## Hidden checks`, a part with the text of the file (it starts with `## Real run`; trailing blank lines removed) and, as its last line, `File: <path>` (answer A11). With `evidence` null, no part.
  - The fix run needs no new code: the red end run gives its reason to `fixText` of `src/runner/story-text.ts`, as for a red hidden check.
  - Tests, new file `tests/runner/evidence1-trap.test.ts`, each named `evidence1 AC-<n>: <behaviour>`. Put the setup in a new helper file `tests/runner/evidence-story-fixtures.ts` (not in the test file), built like `tests/runner/hidden-story-fixtures.ts`: a story fixture of `tests/runner/story-fixtures.ts` with a plan of one task and the line `Show: node show.mjs`, `story.json` with `fixes` 1, an end workflow with the step that runs `test`, `{ "step": "evidence", "run": ["evidence"] }` and the review, `commands.test` a `node ok.mjs` that is always green, and `show.mjs` that exits 0 when `src/value.txt` holds `2` and 1 otherwise. The fake `claude` of `tests/helpers/fake-claude.mjs` plays the roles. AC-8 (the trap: the fake implementer writes `1`; the tests of the task and of the end run are green; the first end run is red with `` evidence: `node show.mjs` exited 1; the plan expects 0 ``; the prompt of the fix run (from `FAKE_CLAUDE_LOG`) holds that line; the fix run writes `2`; the second end run is green; the story ends done, exit 0). AC-5 (two named cases: the report of the trap story has one `## Real run` section, after `## Hidden checks` when that exists, with `exit: 0` of the second end run and `File: .claude/tmp/workflow-runs/<id of the second end run>/evidence.md`, and not `exit: 1`; a story of `tests/runner/story-fixtures.ts` whose end workflow has no step `evidence` has no `## Real run` in its report).
Verify: pnpm vitest run tests/runner/evidence1-trap.test.ts

## Task 6: the documents
Workflow: docs
Criteria: none
Text: Write the documents of the spec (`## Documents`). English, short sentences, the words of `docs/GLOSSARY.md`. Do not use the words "driver" and "quick". Do not change `.claude/agents/` of this repository: the Owner brings the new text with `agent-stack update`.
  - `templates/claude/agents/plan-writer.md`: the Show line. It is one line `Show:` before the first task heading of `PLAN.md`. It has three forms: a command (expected exit 0), a command with ` (exit <n>)` (n from 0 to 255), and `none: <reason>`. It is a command a human types to see the changed behaviour. It is never a test command: it does not start with `commands.test` or `commands.testFile`, and no word of it matches `testGlobs`. `none: <reason>` is only for a story with no visible behaviour. plan-check asks for the line only when the end workflow of `story.json` runs `evidence`. Keep the form `` `Criteria: none` `` in backticks: `tests/checks/plan-check.test.ts` reads it from this file.
  - `templates/claude/agents/plan-reviewer.md`: the reviewer checks that the Show command shows the behaviour of the criteria, and that a `none` line has a true reason.
  - `docs/GLOSSARY.md`: new entries **Show line**, **Real run** and **Evidence file** (their meanings in `## Terms` of the spec). At **Built-in run name**: five names, `task-verify`, `plan-check`, `norms`, `hidden` and `evidence`. At **Plan of a story**: the Show line. At **Story report**: the section `## Real run`, with the text of the evidence file of the newest end run and the line `File: <path>`.
  - `README.md`, the section of the runner (beside "Hidden checks of a story"): the step `evidence`. It starts the Show command once, in the end run, in a temp copy of the project at HEAD, after the checks and the step `hidden` and before the review. How a project adds it by hand: `{ "step": "evidence", "run": ["evidence"] }` in `story-end`; `generate` does not add it. `commands.build` (optional; runs first in the same copy; a red build makes the end run red, and the Show command does not start). A wrong exit or a time limit (`run.checkTimeoutMin`, `run.checkSilentMin`) makes the end run red, and the story starts its fix run. The evidence file `.claude/tmp/workflow-runs/<run-id>/evidence.md` and the section `## Real run` of the story report; the program writes every value, no role. The operator copies the file into the description of the PR; no step writes to GitHub. Masking is a filter, not a wall: the listed forms are masked, any other form of a secret stays in the file, and a key block that lost both its `BEGIN` and its `END` line in the kept lines is not masked. The real run has the rights of a check; the container mode (gate G5) gives a wall. Add a row for `commands.build` to the table of settings, beside `commands.testFile`.
  - `CHANGELOG.md`, the entry `## 0.7.8 — in work`: replace the line of `evidence1` ("not built yet") with the built behaviour: the step `evidence`, the Show line of the plan, and `commands.build`.
Verify: grep -q "commands.build" README.md

## What the Owner applies after the build

Only the Owner changes these files; no task writes them.

1. `.agents/switchboard/workflows.json`: in `story-end`, add `{ "step": "evidence", "run": ["evidence"] }` after the steps
   that run the checks and `hidden`, and before the review step.
2. `.claude/gates.json`: `commands.build` if the project needs a build before the Show command (for this repository,
   `pnpm build`, which is already in `run.allowedCommands`).
3. Install the new agent texts in this repository: `agent-stack update` writes `.claude/agents/plan-writer.md` and
   `.claude/agents/plan-reviewer.md` (rule paths: do it outside a run).
