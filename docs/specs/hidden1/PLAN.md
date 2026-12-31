# Plan of hidden1

Goal (the Owner's words, `docs/roadmap.md`, gate G3): "the writer cannot see or change the checks that accept its work".
Item 8 of that section: "visible tests green, hidden check red: the story is not done".

Spec: [SPEC.md](SPEC.md). The places of the tasks were read in the code of commit `3a830a19` (30/12/2026).

1. Task 1: move the copy code to `src/adapters/git`, and remove dead copies and done stores at a story command.
2. Task 2: the documents, and the agent file of `acceptance-writer`.
3. Task 3: the step `hidden` on a complete hidden store, and the line of the new role in the routing test.
4. Task 4: the writer part: the base copy, the call of `acceptance-writer`, the store.
5. Task 5: the hidden lines in the story report, and the trap story.
6. Task 6: `agent-stack story --set-aside` and `--new-hidden`.

Task 2 (documents) comes before the code of the settings, against the usual order. Reason:
`tests/claude/q1-gates-schema.test.ts` (`Q1 AC-5`, a part of `commands.test`) needs each top key of the schema in
`README.md`. A `task` role may not write `README.md` (a `.md` file is a document), so the README text must exist before
Task 3 adds the key `hidden` to the schema.

Task 3 stays one task. Reason: `hiddenSettings` and `ACCEPTANCE_WRITER` have their only callers in the step, and a
word `hidden` in `BUILT_IN_RUNS` with no step behind it would be a run name with no handler. A part with only the
words and the rule would leave dead exports (`pnpm check:dead`) or a broken run name.

## The agent file and the routing test (decided by the operator)

The new role needs its agent file `templates/claude/agents/acceptance-writer.md`. No human commit adds it. The
operator decided:

- Task 2 (workflow `docs`) writes the agent file, as its own point.
- Task 3 follows directly. It adds `"acceptance-writer": "opus"` to the map of the routing test in
  `tests/claude/harness.test.ts`. This is an old test that Task 3 changes. Reason: the routing test compares the list
  of shipped agent files with a fixed map, so a new agent file needs a new line in the map. The operator allows the
  change with `allow-test`.
- The verify of Task 3 names `tests/claude/harness.test.ts` too.
- The routing test is red for exactly one commit, between Task 2 and Task 3. The operator accepts this: the test is
  not in `commands.test`, no check of Task 2 runs it, and the branch is pushed only after the story.

The tests that list or read agent files:

- `tests/claude/harness.test.ts`, the test "gives every subagent a model and an effort level (routing)": the exact list
  of agent files. Task 3 changes it, as above.
- `tests/claude/skill-files.test.ts` (`checks1 AC-1`): the rules of each agent file. It does not change; the new file
  follows its rules.
- `tests/claude/switchboard-default.test.ts`: only the roles of the default switchboard. It does not change, because
  the default switchboard of `generate` does not get the role or the step.

## Before the story starts

Open question 1 of the spec ("When the checks are written") stays with the Owner. The plan follows the spec: the role
writes the checks after the last task, in a base copy at the start commit. The story starts only after the Owner
answers open question 1.

## Rules for every task

- Each test of a criterion is named `hidden1 AC-<n>: <behaviour>`; `.claude/bin/trace` finds no other form. Each task
  writes its tests in its own new file. One criterion gets one test; a criterion that names several cases gets one test
  for each case (`it.each` is fine). No extra tests of helpers or of wording.
- Each new file starts with a one-line `/** ... */` header (the codemap reads it). No code file grows over 300 lines
  (`slo.maxFileLines`). This matters for `src/runner/types.ts` (291 lines now) and `src/switchboard/run-config.ts`
  (274 lines now): if a new type does not fit, put it in a new file `src/runner/hidden-types.ts` and import it with
  `import type`.
- Pure logic lives in files that start no process and touch no file system: the map of files to criteria, the groups
  and the count line, the lines of the report, the prompt text, the parse of a copy folder name. Files that start
  processes or touch files are separate.
- Layers (`pnpm check:deps`): the step lives in `src/checks/hidden*.ts`. `src/checks` never imports `src/roles` or
  `src/planted`; `src/runner` never imports `src/planted`. `src/checks` takes only types (`import type`) from
  `src/runner/types.ts` and `src/runner/hidden-types.ts`; `src/runner/types.ts` and `src/runner/hidden-types.ts` import
  nothing from `src/checks`, so there is no cycle, also no type-only cycle (`node .claude/bin/import-cycles.mjs`).
  `src/adapters/git/temp-copy.ts` imports only Node and `src/adapters/git/git.ts`.
- Names: no new code under `src/runner`, `src/guards`, `src/checks` or `src/journal` names a step or a role in quotes.
  The built-in run name `hidden` and the role name `acceptance-writer` are constants in `src/switchboard/words.ts`
  (`HIDDEN`, `ACCEPTANCE_WRITER`). The step name given to the role call is the `step` of the step in the workflow.
- Processes: git only through `git()` and `mustGit()` of `src/adapters/git/git.ts` (an executable and an argument
  array). A check runs only through `runCheck` of `src/checks/run-check.ts`, with `run.checkTimeoutMin` and the env
  `{ AGENT_STACK_OWNER: ownerMark(<task id>) }` (as `runOne` of `src/checks/commands.ts`). The `{file}` of
  `hidden.command` is filled with `shellQuote` of `src/checks/run-check.ts`. Paths are compared after `realpath`.
  Follow the portability skill (macOS `/var` is `/private/var`; never match `/tmp` as a substring).
- Tests: no test imports `node:child_process`; tests take `execFileSync`, `spawnSync` and `spawn` from
  `tests/child-env.ts`. Fixture projects come from `fs.mkdtemp` under `os.tmpdir()`. The hidden store of a test is
  under a temp home folder that the test gives (`hiddenHome` of `Deps`, `home` of `StoryIo`); no test writes the real
  home folder. `hidden.command` is `sh {file}` and `run.allowedCommands` of the fixture holds `sh`; check files are
  small `sh` scripts, never vitest. A model call is either an in-process fake `callRoleIn` (step tests) or the fake
  `claude` of `tests/helpers/fake-claude.mjs` (story tests). In a story test, give `acceptance-writer` in the fixture
  `roles.json` with `model: opus` and no `effort`, because the fake refuses `--effort` for a role other than implement
  and scout. Each test stays below 5 seconds; do not change `vitest.config.ts`. Do not use the words "driver" and
  "quick" in new files (`tests/docs/glossary-words.test.ts` counts them).
- No new dependency, no new kind of run, no new stop name, no `git worktree`. Dead exports are red: each new function
  gets its caller in the same task.
- No task changes `.agents/switchboard/`, `.claude/gates.json` or `templates/switchboard/default/`.
- Old tests stay unchanged, except the ones a task names below with the reason. The only planned change is
  `tests/claude/harness.test.ts` in Task 3 (see "The agent file and the routing test"). The old tests of the planted measure
  (`tests/planted/*`) stay unchanged. `tests/switchboard/story.test.ts` and `tests/claude/switchboard-default.test.ts`
  stay unchanged. `tests/guards/fixed-in-code.test.ts` changes only if its scan finds a new path or limit number in
  `src/runner`, `src/guards`, `src/checks`, `src/roles`, `src/switchboard` or `src/journal`: then the task adds one
  entry with a reason of four words or more. The plan expects none: `tests/hidden` and `.agent-stack/hidden` do not match
  its path pattern, the copy code is in `src/adapters` (not scanned), and the mark path is built with `markPath` of
  `src/guards/acceptance-mark.ts`.

## Answers the tasks follow

The spec or the operator leaves these open. The tasks follow these answers until a human says otherwise. The
operator confirmed A7, A8, A10, A11 and A13.

- **A1. The store layout.** `<home>/.agent-stack/hidden/<project key>/<plan-run-id>/` holds: `checks/` (each kept file
  at its path relative to `hidden.dir`); `spec.sha256` (one line); `base.json` (`{ "<relative path>": <exit code> |
  "time limit" | "signal" }`); `notes.json` (`{ "AC-<n>": "<reason>" }`, from the lines `not checked AC-<n>: <reason>`
  of the report of the role); `calls/` and `trace.jsonl` (the call record of the role: `callsDir` is `<store>/calls`);
  `output/base/` and `output/<end run id>/` (the output of every check, one `.txt` file each); `complete` (written last,
  empty). A store with no `complete` is not complete: the writer part removes it and starts again.
- **A2. The project key** is the first 12 hex characters of the sha256 of `realpath` of the project folder.
- **A3. The copy folder name** is `agent-stack-hidden-<key>-<plan-run-id>-<pid>-` plus the 6 random characters of
  `fs.mkdtemp`, in `os.tmpdir()`. Inside it, `repo/` is the copy, as `makeCopy` does today.
- **A4. Which files count.** The criteria are `specAcIds` of `src/checks/spec-ids.ts` on the spec text at `HEAD`
  (`git show HEAD:<spec>`). A file maps to each id of the spec that its file name (the base name) holds as a whole word
  (`AC-3` matches `hidden1-AC-3.test.ts`, not `AC-30`). A file that maps to no criterion is a helper: kept and placed,
  never run. The text of a criterion is the rest of its line after `**AC-<n>:**`.
- **A5. The outcome of one file.** On the result: exit 0 is passed, exit 1 is red. Any other exit, a signal or
  `timedOut` is "did not start" when the file also did not start in the base copy (AC-8), and red when it ended with 0
  or 1 in the base copy (AC-9). An aborted check ends the step `aborted`. The worst file decides a criterion: red, then
  did not start, then passed. A criterion with a set-aside entry whose `spec` equals `spec.sha256` of the store counts
  only as set aside.
- **A6. The end of the step.** First the program checks; it never reads a verdict from a role.
  - one criterion or more did not start and is not set aside: `blocked`, with the lines of each such criterion and of
    each red one (decided by the operator: no fix run starts);
  - else one red criterion or more: `red`;
  - else, with one checked criterion or more: `ok`.
  `reason` holds only the `hidden red ...` and `hidden did not start ...` lines (the fix run and the story report get
  them). The count line and the lines `not checked`, `set aside` and `green before` go to `warnings` of the step
  result (through `noted(fresh(run, ...))` of `src/guards/writes.ts`), so the journal line of the step has all of them.
  The step result has `commands: [{ name: HIDDEN, cmd: HIDDEN, exit: 0 | 1 }]`, as `plan-check` does, so the story
  report finds the step. `fixVerify` of `src/runner/story-next.ts` gives `""` for it, as for a review.
- **A7. A step that runs `hidden` runs no other name.** A new rule line of the switchboard says so. A workflow that is
  not the end workflow of `story.json` (or any workflow when there is no story file) and has a step that runs `hidden`
  is a mistake (AC-16).
- **A8. The allow list.** The filled `hidden.command` is checked with `checkAllowed` of `src/guards/allow-list.ts`
  against the real project before the first run; a refusal ends the step `blocked` and names the command.
- **A9. `planted.prepare`** of `plantedSettings` (`src/switchboard/run-config.ts`) runs once in each copy before its
  checks, when it is not empty. A red prepare ends the step `blocked` with one line that names the copy (base or
  result) and the exit code.
- **A10. The spec has no criterion line** (AC-14): the step stops `blocked` before the role call.
- **A11. `spec.sha256`** is the sha256 of the spec text in the base copy (the text the role read). Known limit (the
  documents say it): a story that changes its own spec cannot pass the step.
- **A12. The story facts of an end run.** `Job` gets an optional field `story: { plan: string; spec: string }` (the
  plan run id and the spec path). Only the story command gives it, for an end run. The state of a run keeps it as it
  keeps `reviewBase` (`src/runner/state.ts`), and `src/runner/resume-checks.ts` gives it back to a resumed run. A step
  `hidden` in a run with no `story` stops `blocked` with one line that names `agent-stack story <plan-run-id>`.
- **A13. Where the cleanups run.** AC-19: right after the story lock is taken, in every story command, also one that
  is refused later. AC-20: in `locked()` of `src/commands/story.ts`, when there is no story state of the plan run and
  `prepareStory` is ok, before the first run. A story "ended done" when its story state is readable, its last run is of
  kind `end`, and the state of that run (`readState` of `src/runner/state.ts`) has the status `done`.

## Task 1: move the copy code to src/adapters/git, and remove dead copies and done stores at a story command
Workflow: task
Criteria: AC-19, AC-20
Text: First move the copy code with no change of behaviour, then add the two cleanups of the story command.
  - Move. New file `src/adapters/git/temp-copy.ts` gets `makeCopy(realDir, prefix)`, `removeCopy(copy)` and the type `Copy` from `src/planted/copy.ts`. `makeCopy` takes the prefix of the folder name as a parameter (`mkdtempSync(join(tmpdir(), prefix))`); the rest of its body is as today. Put the copy of `.claude/` (without `tmp` and `settings.local.json`) and of `.agents/switchboard/` in one private function of the file, so Task 4 can reuse it. The file imports only Node and `src/adapters/git/git.ts`.
  - `src/planted/copy.ts` keeps `restore` and `checkoutDetached`, and keeps the names that `tests/planted/planted1-parts.test.ts` imports from it (`makeCopy`, `removeCopy`, `type Copy`): `makeCopy(realDir)` there calls the new `makeCopy(realDir, "agent-stack-planted-")`, and `removeCopy` and `Copy` are exported again from the adapter. So no old test of the planted measure changes, and `src/planted/measure.ts` and the parts do not change.
  - New file `src/checks/hidden-paths.ts` (pure, except `realpathSync`): `projectKey(dir)` (answer A2), `storeRoot(home, key)` = `<home>/.agent-stack/hidden/<key>`, `storeDir(home, key, plan)` = `<storeRoot>/<plan>`, and `copyOwner(name)`: from a folder name of answer A3 it gives `{ key, plan, pid }`, or null for any other name. Task 3 adds the prefix maker beside it.
  - New file `src/runner/story-hidden-clean.ts`: `removeDeadCopies(dir)` lists `os.tmpdir()`, and removes each folder whose `copyOwner` gives the project key of `dir` and a pid that `pidAlive` (`src/utils/pid-alive.ts`) says is not alive. It keeps a folder of a live pid and every folder of another project key. It removes the copies of every plan run of the project (decided by the operator). `removeDoneStores(dir, home)` lists the plan run ids under `storeRoot(home, projectKey(dir))`, builds the path of each with `storeDir(home, key, plan)` (so `storeDir` has its caller in this task), and removes each plan folder whose story ended done (answer A13); it keeps a store of a story that is not done and a store whose story state cannot be read or is missing. Neither throws: a folder that cannot be removed is left.
  - `src/commands/story.ts`: `StoryIo` gets `home?: string` (default `os.homedir()`). `run()` calls `removeDeadCopies(dir)` right after `takeStoryLock` is ok. `locked()` calls `removeDoneStores(dir, home)` as answer A13 says.
  - Tests, new file `tests/runner/hidden1-cleanup.test.ts`, each named `hidden1 AC-<n>: <behaviour>`. AC-19: in `os.tmpdir()` make four folders with names of answer A3: this project with plan A and a dead pid, this project with plan B and a dead pid, this project with plan A and `process.pid`, another key with plan A and a dead pid. A dead pid is the pid of a finished child (`spawnSync(process.execPath, ["-e", ""])` from `tests/child-env.ts`). Call `storyCommand` with a run id that has no accepted plan (it is refused) and a temp `home`. The first two folders are gone; the other two stay. Remove all four in `afterEach`. AC-20: under a temp `home`, make stores of three other plan runs of this project: one whose story ended done, one whose last end run stopped, one with no story state. Start a new story with the story fixture of `tests/runner/story-fixtures.ts` and its fake `claude`. Only the done one is gone.
Verify: pnpm vitest run tests/runner/hidden1-cleanup.test.ts

## Task 2: the documents, and the agent file of acceptance-writer
Workflow: docs
Criteria: none
Text: Write the agent file of the new role and the documents of the spec (`## Documents`). English, short sentences, the words of `docs/GLOSSARY.md`. Do not use the words "driver" and "quick". The routing test of `tests/claude/harness.test.ts` is red after this task until Task 3; the operator accepts this (see "The agent file and the routing test").
  - New file `templates/claude/agents/acceptance-writer.md`, with the frontmatter `name: acceptance-writer`, a `description`, `model: opus`, `effort: high`, `tools: Read, Glob, Grep, Edit, Write`. It follows the rules of `checks1 AC-1` (`tests/claude/skill-files.test.ts`). The text: read the accepted spec at the path that the task gives; for each criterion write one check file in the folder that the task gives (`hidden.dir`), whose file name holds `AC-<n>` as a whole word, for example `tests/hidden/hidden1-AC-3.test.ts`; use only what the spec names (commands, files, exported names, output); a check exits 0 when the criterion is met and 1 when it is not; it should fail on the code of this commit when the criterion is new; for a criterion you cannot check, write one line `not checked AC-<n>: <reason>` in your report; write nothing outside that folder; make no commit; start no subagent.
  - `README.md`: the flags of `agent-stack story`: `--set-aside AC-<n> --reason "<text>" [--popup]` (a human at a terminal, or the operator chat with `--popup`, sets a red check, or a check that did not start, aside with a reason; the entry goes to `.agents/accepted/hidden-<plan-run-id>.json` and counts only while the spec is the same; then the same command goes on with the story) and `--new-hidden` (after a changed spec: it removes the hidden store of the story, and the next end run calls `acceptance-writer` once more; with no store, a store that is not complete, or the same spec, it exits 1 and changes nothing). The keys `hidden.command` (a command with `{file}` that runs one check file, for example `pnpm vitest run {file}`; empty by default) and `hidden.dir` (the folder of the checks, default `tests/hidden`). Add a row for the top key `hidden` to the settings table, beside the row of `planted`, so that `` `hidden` `` stands in the file (`Q1 AC-5`), and rows for `hidden.command` and `hidden.dir`. Say where the hidden store is (`~/.agent-stack/hidden/<project key>/<plan-run-id>/`, outside the project) and that its reads stay open until gate G5. Say how a project gets the step: the default switchboard of `generate` has neither the step nor the role; `generate` and `update` install `.claude/agents/acceptance-writer.md`; the project adds the role to `roles.json`, the step `{ "step": "hidden", "run": ["hidden"] }` to its end workflow, and `hidden.command` to `.claude/gates.json`. The known limit (checked on macOS on 30/12/2026): vitest exits 1 for a test file that does not load, and also for a red test, so the program cannot tell a broken check from a red one; such a check shows as red, one fix run is spent, then the operator sets it aside. The program does not parse the output of a test tool. A second known limit, one line: a story that changes its own spec cannot pass the step `hidden` (the store keeps the sha256 of the spec text that `acceptance-writer` read).
  - `docs/GLOSSARY.md`: **End run** writes no file of the project (the hidden store is outside it). **Hidden check** and **Acceptance writer** describe the built behaviour: remove "Not built yet: spec `hidden1`"; say that the checks are kept in the hidden store, that each check decides by its exit code (0 passed, 1 red, any other did not start), and the naming rule (`AC-<n>` as a whole word in the file name).
  - `docs/roadmap.md`: in the table of gates, the row G3 says that hidden1 builds the step `hidden`, and it states the result of the live run with its count line. The live run comes after the build (decided by the operator): write `live run: not done yet`; the operator writes the count line after the run.
Verify: grep -q "hidden.command" README.md

## Task 3: the step hidden on a complete hidden store, and the line of the new role in the routing test
Workflow: task
Criteria: AC-7, AC-8, AC-9, AC-13, AC-15, AC-16
Text: Add the settings, the words and the rule, and the step `hidden` that runs a complete hidden store on the result. The writer part comes in Task 4: until then a missing or not complete store ends the step `blocked` with the line `hidden: no complete hidden store of this story`.
  - Old test that this task changes: `tests/claude/harness.test.ts`. Add `"acceptance-writer": "opus"` to the map of the test "gives every subagent a model and an effort level (routing)". Reason: Task 2 added `templates/claude/agents/acceptance-writer.md`, and the test compares the exact list of agent files with the map. The operator allows the change with `allow-test`. Change nothing else in the file.
  - Words, `src/switchboard/words.ts`: `HIDDEN = "hidden"` in `BUILT_IN_RUNS`; `ACCEPTANCE_WRITER = "acceptance-writer"`; `runsHidden(step)`: the step has `HIDDEN` in its `run`. `isCheck` and `canProve` stay true for it.
  - Rule (answer A7): in `src/switchboard/rules.ts` (or `story-rules.ts`, where it fits in 300 lines), one mistake line for a step that runs `hidden` with another name, and one for a step that runs `hidden` in a workflow that is not the end workflow of `story.json`. Each line names the file of the workflows, the workflow and the step, and says what to write.
  - Settings, `src/switchboard/run-config.ts`: `hiddenSettings(projectDir)` gives `{ command, dir }`. Defaults in `DEFAULTS`: `command` "", `dir` `tests/hidden`. Read the object with `obj(parsed, "hidden", false)` and keep it in a variable named `hidden` (never `parsed`, `run` or `cmds`), as `plantedSettings` does, so `tests/claude/q1-gates-schema.test.ts` finds the top key `hidden` and counts no wrong key. A value that is not a string is a `RunError` (exit 1) whose message names `hidden.<key>`. Schema, `templates/claude/gates.schema.json`: the top property `hidden`, `type` `object`, `x-group` `run`, a description, and `properties` `command` and `dir`, each with `type`, `description` and the same `default` as `DEFAULTS`. Do not add `hidden` to `buildGatesConfig` of `src/claude/gates.ts`: `generate` does not write it.
  - Types: `Job.story` (answer A12) and `Deps.hiddenHome?: string` (the folder that holds `.agent-stack/hidden`; default `os.homedir()`; tests give a temp folder). Keep `story` in the state of a run and give it back on resume (answer A12).
  - `src/commands/story.ts`: `endSpec` gives `story: { plan: <plan run id>, spec: plan.specPath }` in `extra`; `OneRun.extra` of `src/commands/one-run.ts` takes `story` too; `RunIo` gets `home` and passes it to the deps as `hiddenHome`. `src/runner/steps.ts`: a step for which `runsHidden` is true goes to `hiddenStep(run, step.step, deps)`; any other step works as today.
  - New file `src/checks/hidden-paths.ts` (from Task 1) gets `copyPrefix(key, plan, pid)` (answer A3).
  - New file `src/checks/hidden-map.ts` (pure): the criteria and their texts from the spec text (answer A4), the map of files to criteria, the outcome of one file (answer A5), the group of each criterion, and the counts of the count line (spec, Contract, "The count line"; its example must give `hidden: 6 of 8 passed; 1 red; 1 set aside; 0 did not start; 2 not checked; 1 green before`).
  - New file `src/checks/hidden-lines.ts` (pure): the lines of the spec Contract, "Lines of the story report", in this order: the count line, `hidden red ...`, `hidden did not start AC-<n>: exit <code> | time limit`, `hidden set aside ...`, `hidden not checked AC-<n>: <reason, or "no reason given">` (the reason from `notes.json`), `hidden green before AC-<n>`; and which of them go to `reason` and which to `warnings` (answer A6). No line holds a line of a check file or of its output.
  - New file `src/checks/hidden-store.ts`: read a store (answer A1): complete or not, `spec.sha256`, the kept files, `base.json`, `notes.json`; and write the output of a check run to `output/<end run id>/`.
  - New file `src/checks/hidden-marks.ts`: read the set-aside entries of `.agents/accepted/hidden-<plan-run-id>.json` (path from `markPath(dir, "hidden-" + plan)` of `src/guards/acceptance-mark.ts`): a JSON list of `{ id, reason, time, spec }`. A missing file is no entry; a file that does not parse ends the step `blocked` and names it. Task 6 adds the writer.
  - New file `src/checks/hidden-step.ts`: `hiddenStep(run, stepName, deps)`. In this order: AC-13, before anything is made: `hidden.command` empty or with no `{file}`, or no role `ACCEPTANCE_WRITER` in `run.roles`, ends the step `blocked` with one line that names the missing key (`hidden.command` in `.claude/gates.json`, or the role in the roles file of `run.boardFiles`). Then answer A12 (no `story`). Then the store: not complete is the line above. AC-15: if the sha256 of the spec at `HEAD` differs from `spec.sha256`, end `blocked` with one line that names the spec file and `agent-stack story <plan-run-id> --new-hidden`, and run nothing. Then the allow list (answer A8).
  - New file `src/checks/hidden-result.ts`: make the result copy with `makeCopy(projectDir, copyPrefix(...))` at `HEAD`, run `planted.prepare` (answer A9), place the stored files under `hidden.dir` of the copy, run each file that maps to a criterion, keep its exit and output in the store, and give the outcomes. `removeCopy` in `finally`, so the copy goes after a red check, a stop, an abort and an error.
  - Tests, new file `tests/checks/hidden1-result.test.ts`, each named `hidden1 AC-<n>: <behaviour>`. A new helper `tests/checks/hidden-fixtures.ts` makes a temp project (git, a spec with three criteria, an end workflow `{ "step": "hidden", "run": ["hidden"] }` that `story.json` names as `end`, `hidden.command` `sh {file}`, `sh` in `run.allowedCommands`, the role `acceptance-writer`) and a complete store under a temp home with given files, base exits and notes; the tests call `runWorkflow` with `Deps` from `tests/runner/role-fixtures.ts`, `hiddenHome` and `Job.story`. Prove: AC-7 (a criterion with no file gives `hidden not checked AC-<n>: <reason>` from the notes, or `no reason given`, and is counted neither passed nor red); AC-8 (a file that exits 2 in the base copy and 2 on the result: the run stops `blocked` with `hidden did not start AC-<n>: exit 2`, and the count line has it under did not start, never passed); AC-9 (a file with base exit 1 that exits 3 on the result counts as red and the step is red); AC-13 (it.each: `hidden.command` empty, `hidden.command` with no `{file}`, no role `acceptance-writer`: each stops `blocked` with one line that names the key, and no folder of `copyPrefix` of the project is in `os.tmpdir()`); AC-15 (a store whose `spec.sha256` differs: `blocked`, the line names the spec file and `agent-stack story <plan-run-id> --new-hidden`, and no new file under `output/`); AC-16 (two cases: a story of `tests/runner/story-fixtures.ts`, whose end workflow has no step `hidden`, ends done with no `.agent-stack` folder under the temp home, no line that starts with `hidden` in the output and the story report, and no copy folder of the project in `os.tmpdir()`; and `loadBoard` of a switchboard whose task workflow has a step that runs `hidden` gives the mistake line of answer A7).
Verify: pnpm vitest run tests/checks/hidden1-result.test.ts tests/claude/harness.test.ts

## Task 4: the writer part: the base copy, the call of acceptance-writer, the store
Workflow: task
Criteria: AC-1, AC-2, AC-3, AC-4, AC-11, AC-12, AC-14
Text: Replace the line `hidden: no complete hidden store of this story` of Task 3 with the writer part. When there is no complete store, the step makes the base copy, calls the role once, keeps its files, runs them in the base copy, writes `complete`, and then goes on with the result part of Task 3.
  - `Deps.callRoleIn?: (projectDir: string, callsDir: string) => Deps["callRole"]` (put the type in `src/runner/hidden-types.ts` if `src/runner/types.ts` would pass 300 lines). `src/commands/one-run.ts` and `src/commands/resume.ts` fill it with `claudeRoles({ projectDir, runId, callsDir, env })` of `src/roles/call-role.ts`, with the run id and the env of the run. A step with no `callRoleIn` and no complete store ends `blocked` with one line that says the runner has no role call for the step `hidden`.
  - `src/adapters/git/temp-copy.ts`: `makeBaseCopy(realDir, commit, prefix)`. It makes `repo/` as a new git repository with one commit and no history (spec, Decisions, "The base copy has no history"): `git init` in `repo/`; in the real project `git read-tree <commit>` and `git checkout-index -a --prefix=<repo>/` with `GIT_INDEX_FILE` set to a file inside the copy folder (the env argument of `git()`); then in `repo/` `git add -A` and one commit with a fixed name and mail given by `-c user.name=... -c user.email=...`. No clone, no fetch, no remote, no alternates, no `git worktree`. Then copy `.claude/` and `.agents/switchboard/` with the private function of Task 1. The commit is the review base of the end run (`run.job.reviewBase`).
  - New file `src/checks/hidden-prompt.ts` (pure): the task text of the role: the path of the accepted spec in the base copy, `hidden.dir`, the naming rule, and the line form `not checked AC-<n>: <reason>` for the report. It names no path of the store and no path of the real project.
  - New file `src/checks/hidden-writer.ts`: AC-14 first: a spec with no criterion line ends `blocked` with `hidden: no hidden check was written`, before the copy and the call (answer A10). Remove a store that is not complete. Make the base copy with `copyPrefix`. Call `deps.callRoleIn(<base repo>, <store>/calls)` once, with the request: `name` `ACCEPTANCE_WRITER`, `step` the step name, the role from `run.roles`, `task` `{ id: <task id>, text: <prompt>, verify: "" }`, `attempt` 1, `feedback` null, `base` the sha of `HEAD` of the base copy, `ran` [], `afterWriter` false, and `money` and `signal` of the run. An answer that is not `ok` (AC-12): keep no `complete` and end the step with the stop of that answer: `cost-limit` for `cost-limit`, `aborted` for `aborted`, `blocked` for every other kind, with the reason of the answer. Keep `answer.call` in the step result in every case, so the money of the call counts into the limit of the end run and the journal has it. After `ok`: keep only the files under `hidden.dir` that git shows as new or changed in the base copy (`git status --porcelain --untracked-files=all -- <hidden.dir>`), into `checks/` (AC-2); write `spec.sha256` (answer A11) and `notes.json` (from `answer.report`). No file mapped to a criterion: `blocked` with `hidden: no hidden check was written` (AC-14). Run `planted.prepare` (answer A9), then each mapped file in the base copy; write `base.json` and `output/base/` (AC-3); write `complete` last. Remove the base copy in `finally`.
  - `src/checks/hidden-step.ts`: with a complete store, no call and no base run (AC-11). The step removes both copies on every path (AC-4).
  - Tests, new file `tests/checks/hidden1-writer.test.ts`, each named `hidden1 AC-<n>: <behaviour>`, with the helper of Task 3 and an in-process fake `callRoleIn`: it logs its `projectDir` and `callsDir`, writes given check files into `<projectDir>/<hidden.dir>`, and gives a given answer. Prove: AC-1 (the fixture makes one more commit in the real project after the review base, so `HEAD` of the real project is not in the base copy; during the call the base copy is under `os.tmpdir()` after `realpath`; `git rev-list --count HEAD` is 1; `git remote` is empty; `.git/objects/info/alternates` does not exist; `git cat-file -e <HEAD of the real project>` fails there; the role is called once with the base copy as the project); AC-2 (a unique marker in a check file, in its output (the check echoes a second marker) and in a file that the fake writes into `callsDir`: after the run no file under the real project holds a marker, `callsDir` is under the store, and a file the fake writes outside `hidden.dir` is not in `checks/`); AC-3 (a check that exits 0 in the base copy gives `hidden green before AC-<n>`, and `base.json` holds the exit code of each file); AC-4 (it.each: a red check, a stop of the role, an error thrown by the fake: `git status --porcelain` of the real project is the same before and after, and no folder of `copyPrefix` of the project is left in `os.tmpdir()`); AC-11 (a second `runWorkflow` with the same home runs the stored files on the new result, with no second call and an unchanged `base.json`); AC-12 (it.each over the answers `cost-limit`, `blocked`, `aborted`: no `complete`, the run stops with `cost-limit`, `blocked` or `aborted`, and a second run calls the role again); AC-14 (two cases: a spec with no criterion line; a role that writes no check file: each stops `blocked` with `hidden: no hidden check was written`).
Verify: pnpm vitest run tests/checks/hidden1-writer.test.ts

## Task 5: the hidden lines in the story report, and the trap story
Workflow: task
Criteria: AC-5, AC-6
Text: The story report gets the hidden lines of its last end run, and the trap story proves the whole flow.
  - New file `src/runner/story-report-hidden.ts` (pure): from the step lines of the journal of an end run, the lines of the step whose `commands` hold the name `HIDDEN`: its `warnings` and `reason` lines that start with `hidden`, in the order of answer A6. Add them to the facts of the report (`src/runner/story-report-types.ts`, read in `src/runner/story-run-facts.ts`) and to the text (`src/runner/story-report-text.ts`) as a section `## Hidden checks` for the last end run, only when it has such lines. A story with no step `hidden` gets no section (AC-16 stays green).
  - The fix run text stays `fixText` of `src/runner/story-text.ts` with the reason of the stop: with answer A6 it holds only the `hidden red ...` lines.
  - Tests, new file `tests/runner/hidden1-trap.test.ts`, the trap story and the same story done rightly, each named `hidden1 AC-<n>: <behaviour>`. Put the setup of the hidden story in a new helper file `tests/runner/hidden-story-fixtures.ts` (not in the test file), so Task 6 imports it from there. The helper makes: a fixture project of `tests/runner/story-fixtures.ts` with a plan of one task, `story.json` with `fixes` 1, an end workflow with the steps `test`, `{ "step": "hidden", "run": ["hidden"] }` and the review, `hidden.command` `sh {file}`, and a spec whose AC-1 says that `src/value.txt` holds `2`. The visible test (`commands.test`) is a small `node` script that is always green. The fake `acceptance-writer` writes `tests/hidden/s1-AC-1.sh` = `grep -qx 2 src/value.txt` with a unique marker in a comment. AC-6: the fake implementer writes `1`; the visible tests are green; the end run is red; the prompt of the fix run (from `FAKE_CLAUDE_LOG`) holds `hidden red AC-1: <text of AC-1>` and not the marker; the story ends not done (exit 3), and its output and its report name `hidden red AC-1` and hold no marker. AC-5: the fake implementer writes `2`; the story ends done (exit 0); the story report and the journal of the end run hold `hidden: 1 of 1 passed; 0 red; 0 set aside; 0 did not start; 0 not checked; 0 green before`.
Verify: pnpm vitest run tests/runner/hidden1-trap.test.ts

## Task 6: agent-stack story --set-aside and --new-hidden
Workflow: task
Criteria: AC-10, AC-15, AC-17, AC-18
Text: Add the two flags of the story command. After the work of a flag, the same command goes on with the story as the usual command does (decided by the operator): a new end run reads the mark, and it takes its own picture of the rule files, so it does not ask about the mark.
  - `src/guards/human.ts`: `callerProblem(command, env, popup)`: with `popup` it is `popupProblem(command, env)`, else `ownTerminal(command, env)` when `notAHuman(env)`, else null. `humanProblem` of `src/runner/accept.ts` calls it; `agent-stack accept` behaves as today and its tests do not change.
  - `src/cli.ts`, command `story`: options `--set-aside <AC-n>`, `--reason <text>`, `--popup`, `--new-hidden`. `StoryOptions` gets `setAside`, `reason`, `popup`, `newHidden`; `StoryIo` gets `human?: Record<string, string | undefined>` (the env of the caller; default `process.env`).
  - New file `src/runner/story-hidden-flags.ts`, called from `run()` of `src/commands/story.ts`. AC-17, before the lock and before anything is written: `--set-aside` checks the caller with `callerProblem("agent-stack story <plan-run-id> --set-aside <AC-n> --reason \"<text>\"", human, popup)`; a line is printed and the exit is 1. Under the story lock, `--set-aside` (AC-10): an empty reason, a store that is missing or not complete, or a store with no file mapped to that id, exits 1 with one line and writes nothing; else it adds `{ id, reason, time, spec: <spec.sha256 of the store> }` to `.agents/accepted/hidden-<plan-run-id>.json` (writer in `src/checks/hidden-marks.ts`, with `writeAtomic`) and goes on. `--new-hidden` (AC-15): a store that is missing or not complete exits 1 with one line that says there is nothing to replace (decided by the operator); the same sha256 of the spec at `HEAD` exits 1, keeps the store and makes no call; else it removes the store and goes on, so the next end run calls `acceptance-writer` once.
  - `src/checks/hidden-lines.ts`: the `blocked` reason of a criterion that did not start ends with one line `next: if the cause is outside the code, set the check aside: agent-stack story <plan-run-id> --set-aside AC-<n> --reason "<why>"; else repair the cause, then run agent-stack story <plan-run-id>`. It names `agent-stack story`, not `resume` (decided by the operator).
  - Tests, new file `tests/runner/hidden1-set-aside.test.ts`, each named `hidden1 AC-<n>: <behaviour>`, with the helpers `tests/checks/hidden-fixtures.ts` (Task 3) and `tests/runner/hidden-story-fixtures.ts` (Task 5); no test file imports another test file. AC-10 (two tests: a story whose hidden check exits 2 in both copies stops `blocked`; `--set-aside AC-1 --reason "x"` writes the entry with the `spec.sha256` of the store, the story goes on, a new end run ends done, and its journal and the story report hold `hidden set aside AC-1: x`; and it.each over an empty reason and an id with no check file: exit 1 and no file `.agents/accepted/hidden-<plan-run-id>.json`); AC-15 (two tests: with a changed spec at `HEAD`, `--new-hidden` removes the store and the next end run calls `acceptance-writer` once, counted in `FAKE_CLAUDE_LOG`; and it.each over the same spec and no store: exit 1, the store is as before, no call); AC-17 (it.each over `AGENT_STACK_RUN` set, `AGENT_STACK_OWNER` set, `CLAUDECODE` set with no `--popup`, `--popup` with no `CLAUDECODE`, and `--popup` with `AGENT_STACK_RUN` set: exit 1, the line of `ownTerminal` or `popupProblem` for that env, and no mark file); AC-18 (a run of a fix-like workflow whose fake role writes `.agents/accepted/hidden-<plan-run-id>.json`, with `Deps` of `tests/runner/role-fixtures.ts`: the run stops `blocked`, and the reason names that file).
Verify: pnpm vitest run tests/runner/hidden1-set-aside.test.ts

## What the Owner applies after the build

Only the Owner changes these files; no task writes them. The story itself starts only after the Owner answers open
question 1 of the spec (see "Before the story starts").

1. `.agents/switchboard/workflows.json`: in `story-end`, add `{ "step": "hidden", "run": ["hidden"] }` after the step
   that runs `test` and before the review step.
2. `.agents/switchboard/workflows.json`: `limitUsd` of `story-end` from 3 to 8.
3. `.agents/switchboard/roles.json`: `"acceptance-writer": { "agent": "claude-code", "model": "opus", "effort": "high",
   "writes": ["new-tests"] }`.
4. `.claude/gates.json`: `"hidden": { "command": "pnpm vitest run {file}" }` (`hidden.dir` keeps its default
   `tests/hidden`; `pnpm vitest run` is already in `run.allowedCommands`).
5. Install the agent file in this repository: `agent-stack update` writes `.claude/agents/acceptance-writer.md` (a rule
   path: a run that changes it stops, so do it outside a run).
6. The live run: one story in a trial project with the real `claude`; the operator writes its count line into the row
   G3 of `docs/roadmap.md`.
