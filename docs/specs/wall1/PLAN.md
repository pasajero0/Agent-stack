# Plan of wall1

Goal (the Owner's words): "a role works in a sandbox with no secrets and the least rights, Edit and Write included".

Spec: [SPEC.md](SPEC.md). Six tasks: five of code and tests, then one of documents. Each code task writes its own new
test file, and its `Verify:` runs only that file. No old test changes in any task. The wall is off by default after
every task, so every old test stays green.

## Layout of the code

The spec allows two new source files and no third one.

| File | Task | What it holds |
| --- | --- | --- |
| `src/adapters/process/wall.ts` | 1, changed in 3, 4 and 5 | The check of the value of `run.wall`; `openWall` (platform, tool, login, `realpath`, the wall files, the wall temp folder, the own config folder); the two environments; `addFolder` and `close`; the four closed folder names (without export in Task 1). From Task 3: the argv form `wallArgv`, the constant `PROOF_LIMIT_MS = 30_000`, and the export of the four closed folder names |
| `src/runner/wall-proof.ts` | 2, changed in 3 | `wallUp`: the wall of one run (open it, prove it, print the line, or give the refusal reasons); from Task 3 `proveWall`: the wall proof |

Lines: `src/runner/types.ts` has 300 lines and `src/switchboard/run-config.ts` has 295; the limit is 300
(`slo.maxFileLines`). Task 1 adds at most 5 lines to `run-config.ts`. Task 2 first makes room in `types.ts` (9 lines),
then adds 4; Task 4 adds 1. No code file grows over 300 lines.

Layers (CODEMAP.md card): `wall.ts` imports only `src/adapters`, `src/utils` and `src/shared`. It cannot import
`src/claude/sandbox.ts` (the installer) or `src/journal/` (the runs folder). So the commands give the list
`SECRET_FOLDERS` of `src/claude/sandbox.ts` through `Deps.wall`, and the runner gives the runs folder to `openWall`.
The list is never copied: `pnpm arch-scan` counts a duplicate list (`scripts/arch/dup-lists.mjs`), and
`scripts/arch-baseline.json` (a watched file) names `SECRET_FOLDERS` in `src/claude/sandbox.ts`.

Constants: `tests/guards/fixed-in-code.test.ts` reads every file of `src/runner`, `src/guards`, `src/checks`,
`src/roles`, `src/switchboard`, `src/journal` and `src/commands/start.ts`. It goes red on a top-level constant in
capitals with a number, on a number given to a limit name (`ms`, `timeout`, `max`, ...), and on a string path with
`.claude` or `.agents`. So `PROOF_LIMIT_MS` and the folder names `.git`, `.claude`, `.agents`, `.husky` live in
`wall.ts` (in `src/adapters`, which the test does not read), and `wall-proof.ts` imports them.

## Answers the tasks follow

The spec leaves these small choices open. Until a human says otherwise, the tasks follow these answers (the report
lists them in `needsHumanDecision`):

- **Where the wall opens.** The runner opens it, right after `start()` in `runWorkflow` (`src/runner/cycle.ts`) and
  in `resumeWorkflow` (`src/runner/resume.ts`), before `writeDecisions`. There the config is already read, so a run
  with the wall off reads `gates.json` no more often (NFR). A refusal there is an answer `refused`: `lock.ts` then
  removes the new run folder, and a resume puts its run file back.
- **How a refusal prints.** A wall line is a reason of the refusal, as every `gates.json` error is today:
  `refused: ...`, then `- wall: <tool> is not found. ...`. The text of the line is the Contract text.
- **The order of the checks of `openWall`:** the platform, the tool, the login, `realpath` of the work folder, then
  the wall files. The first one that fails gives the one line.
- **The tool.** A value with no `/`: the first executable file of that name in `PATH` of the runner's environment.
  A value with `/`: a path relative to the project, or absolute. It must be an executable file. No process is started
  to find it.
- **The login.** `CLAUDE_CODE_OAUTH_TOKEN` of the runner's environment first, else the token file
  `~/.config/agent-stack/claude-token` (read with `readTokenFile` of `outer-sandbox.ts`, which does not change).
  `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` are no login for the wall: the environment of the Contract removes them.
- **The run folders in `denyRead`:** every folder in `.claude/tmp/workflow-runs/` other than the current run id, at the
  run start. The old `.claude/tmp/runs/` folders are not listed.
- **`sandbox.allowedDomains`** of a check wall file: `openWall` reads it with `readGatesRaw` (`src/shared/gates-raw.ts`),
  only when the wall is on. A missing or bad value gives an empty list.
- **The argv of the proof** after `--`: `<process.execPath> -e <script> <out file> <secret file> <claude file>
  <inside file> <inside text>`. The fake wall tool of the tests depends on this order.
- **The "did not run" line** when the proof exits in time but did not write the inside file: the first line of its
  stderr; when stderr is empty, `the inside file is not written`. After the limit: `no answer in <limit in seconds> s`
  (30 s by default).
- **An interrupted proof** (the run's signal aborts it): the tool's process group is killed, everything is cleaned, and
  the run is refused with `wall: the proof did not run: interrupted`.
- **A story** proves the wall once for each of its runs: each run of a story is a run.
- **A role call in a temp copy** (the hidden writer in its copy): the copy gets its own role wall file when it is made.
  When it cannot be written, the step `hidden` ends `blocked` with the "no wall file" line.
- **The health check** (`runHealth`) keeps its output file in the wall temp folder when the wall is on: inside the wall
  it cannot write its own temp folder.
- **The test seam** is `Deps.wall: WallIo` = `{ secretFolders; home?; platform?; tmpRoot?; env?; proofMs? }`. Defaults:
  `os.homedir()`, `process.platform`, `os.tmpdir()`, `process.env`, `PROOF_LIMIT_MS`. `StartIo`, `ResumeIo`, `RunIo`
  and the io of `story` get an optional `wall` with the same optional fields; the command adds `secretFolders`.

## Tests

- Each test of a criterion is named `wall1 AC-<n>: <behaviour>`; `.claude/bin/trace` finds no other form.
- One criterion gets one test. A second test is allowed only for a case that the criterion names itself.
- Tests use a fake wall tool, never the real `srt`, and the fake `claude` (`tests/helpers/fake-claude.mjs` through
  `AGENT_STACK_CLAUDE`), never the real one.
- Tests start child processes (such as `git`) only through `tests/child-env.ts`. Temp folders: `fs.mkdtempSync` under
  `os.tmpdir()`; paths are compared after `realpathSync` (macOS resolves `/var` to `/private/var`).
- Tests never read the developer's environment or home: they give `env`, `home`, `platform` and `tmpRoot` through the
  seam. A fake tool script is bash 3.2 compatible.
- A test may import an old fixture (`tests/runner/fixtures.ts`, `tests/runner/resume-fixtures.ts`,
  `tests/checks/hidden-fixtures.ts`, `tests/checks/evidence-fixtures.ts`), but never changes it.
- The new test files stay in the fast group: `vitest.config.ts` is a protected file, so no task changes it. A test
  that takes more than 5 seconds is made smaller.

Show: none: the wall is off by default and the gates.json of this repository has no run.wall, so no command in a fresh copy prints a wall line; every wall line needs run.wall set, and a passed proof needs srt. The real wall is proved by a live run of the Owner after the story.

## Task 1: wall.ts writes the wall files and the environments, and gates.json has run.wall
Workflow: task
Criteria: AC-3, AC-4
Text:
The criteria:
- AC-3: the runner fills each key of the two wall files as the Contract table says. Example: with runs `r-1` (current)
  and `r-0` on disk, `denyRead` holds the folder of `r-0` and not the folder of `r-1`.
- AC-4: with the wall on, a check gets the environment of the Contract. Example: `GH_TOKEN`, `ANTHROPIC_API_KEY` and
  `SSH_AUTH_SOCK` are gone; `PATH`, `HOME`, `AGENT_STACK_OWNER`, `GIT_AUTHOR_NAME` stay; `TMPDIR` is the wall temp
  folder. A role call gets the same, plus `CLAUDE_CONFIG_DIR` (the own config folder), `CLAUDE_CODE_OAUTH_TOKEN` (the
  login) and `CLAUDE_CODE_TMPDIR` (the wall temp folder).

Files it changes:
- New `src/adapters/process/wall.ts`:
  - `wallTool(value)`: the check of the value of `run.wall`. `""` is off. A value that is not a string or holds a space
    throws a `RunError` (exit 1) with the Contract line `gates.json run.wall must be "", a command name with no "/" or a
    path with "/", and hold no space; got <value>. Fix .claude/gates.json.`
  - `isSecretName(name)`: the rule of the term Secret name in the spec. In any case it holds `TOKEN`, `SECRET`,
    `PASSWORD`, `PASSWD`, `API_KEY`, `ACCESS_KEY`, `PRIVATE_KEY` or `CREDENTIAL`, or it has `AUTH` as a whole part
    between `_`. `GIT_AUTHOR_NAME` and `OAUTH` are not secret names.
  - `openWall({ projectDir, runId, runsDir, setting, io: WallIo })`: gives `{ ok: true, wall }` or `{ ok: false, line }`,
    in the order of "Answers". The lines are the Contract lines: not found, no login, platform, no wall file.
    It takes `realpath` of the project and of the home folder, and joins the other paths to them.
    It makes the wall temp folder and the own config folder (empty) with `fs.mkdtemp` under `tmpRoot`. If it cannot
    make one of its own temp folders under `tmpRoot`, it gives the same "no wall file" line:
    `wall: no wall file: <path of tmpRoot>: <error>`. It writes the
    role wall file and the check wall file of the project into `fs.mkdtemp(join(tmpRoot, "agent-stack-wall-"))`.
    The keys (nested objects `filesystem` and `network`):
    - `filesystem.allowWrite`: work folder, wall temp folder, own config folder (role); work folder, wall temp folder (check).
    - `filesystem.denyWrite`: `.git`, `.claude`, `.agents`, `.husky` of the work folder (both).
    - `filesystem.denyRead`: the secret places, `~/.claude`, `~/.claude.json` (both); the check wall file also holds the
      own config folder. The secret places are `io.secretFolders`, `~/.agent-stack`, `~/.config/agent-stack`, and each
      folder in `runsDir` other than `runId`.
    - `network.allowedDomains`: `api.anthropic.com` only (role); `sandbox.allowedDomains` of `gates.json` (check).
  - The `Wall` object: the tool path and the setting as written, the wall temp folder, the own config folder, the login,
    `roleFile(dir)` and `checkFile(dir)` (the wall files of a work folder), `addFolder(dir)` (writes both wall files
    of a temp copy; gives the "no wall file" line or null), `dropFolder(dir)`, and `close()`. `close()` removes every
    wall file, the wall temp folder and the own config folder, and never throws.
  - `checkEnv(wall, extra)` and `roleEnv(wall, extra)`: the environments of the Contract. The base is the runner's
    environment (`io.env`, default `process.env`) without `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`,
    `ANTHROPIC_AUTH_TOKEN` and every secret name. Then `extra`, cleaned the same way. Then `TMPDIR`. The role adds its
    three variables after the cleaning.
  - The four closed folder names `.git`, `.claude`, `.agents`, `.husky` as constants without export: `wall.ts` itself
    uses them in `denyWrite`. Task 3 adds the export, and writes `PROOF_LIMIT_MS` and `wallArgv`.
- `src/switchboard/run-config.ts`: `wall: ""` in `DEFAULTS`; an optional `wall?: string` in `RunnerConfig`, left out
  when `""` (as `operatorAnswers`). It is read as `...wallTool(str(run, "wall", DEFAULTS.wall, "run.wall"))`. The test
  of the schema finds a key only in this call form. The file stays at 300 lines or less: the check lives in `wall.ts`,
  and the comment of the field is one line.
- `templates/claude/gates.schema.json`: `run.properties.wall`: type string, default `""`, and a description: the
  command of the wall tool `srt`, a name on `PATH` or a path; `""` is off.
  This file is not Markdown. `tests/claude/q1-gates-schema.test.ts` reads it, so it is changed here, not in the
  documents task.

What must stay: `outer-sandbox.ts` as it is; `src/claude/gates.ts` does not write `run.wall` into a new `gates.json`.

Repository tests that find the new key and constants (they run in `commands.test` of `.claude/gates.json`; none
changes):
- `tests/claude/q1-gates-schema.test.ts`, Q1 AC-4: the run keys that `run-config.ts` reads equal the keys of the schema.
  Q1 AC-2: the defaults match.
- `tests/claude/driverout1-gates-keys.test.ts`, driverout1 AC-7: a generated `run` has only the keys of 0.7.2.
- `tests/switchboard/run-config.test.ts`: `loadRunnerConfig` equals a fixed object, so `wall` is left out when `""`.
- `tests/guards/fixed-in-code.test.ts`: no constant of this task is in the six folders it reads.
- `pnpm arch-scan`: no copied list.

New test file `tests/adapters/wall1-wall.test.ts`. It uses a temp project with a `gates.json` that has
`sandbox.allowedDomains`, a temp home with the token file, `runsDir` with `r-0` and `r-1`, and a fake tool path.
- `wall1 AC-3: ...`: one test for the role wall file and one for the check wall file (the table has these two columns).
  Each reads the JSON and checks each key. The example of AC-3 is part of the test.
- `wall1 AC-4: ...`: one test for a check, one for a role call (the criterion names both). Each uses the variables of
  the example.
Name each test `wall1 AC-<n>: <behaviour>`. Write the smallest tests that fail without the behaviour; no tests of helpers or of wording.
Old tests that change: none.
`pnpm check:dead` is a part of the lint command: it goes red on an export that nothing outside its own file imports.
An export that only a test file imports counts as used, because `knip.json` has the tests in its project.
Verify: pnpm vitest run tests/adapters/wall1-wall.test.ts

## Task 2: a run with the wall on refuses when the wall cannot open, and removes it at the end
Workflow: task
Criteria: AC-7, AC-10
Text:
The criteria:
- AC-7: if the wall is on and the wall tool is not found, or no login for the wall is found (no token file, no login
  variable), the run prints its Contract line, exits 1, makes no run folder and no role call. A `resume` leaves the run
  in its state.
- AC-10: if `run.wall` is a bad value (example `"srt --debug"`), the run prints the `gates.json run.wall` line and
  exits 1, with no run folder and no role call. If the wall is on and the platform is neither `darwin` nor `linux`,
  it prints the platform line and exits 1. In both cases a `resume` leaves the run in its state. The bad-value line
  comes from Task 1 (`loadRunnerConfig` throws, and `start()` refuses). This task proves it.

Files it changes:
- `src/runner/types.ts`. First make room, with no change of behaviour:
  - `Run` extends `Basis` and drops its own `guaranteed` and `switchboard` with their comments. The types are the
    same; the comment of `Basis.switchboard` adds "null until the copy is made".
  - `Tokens` is written on one line.
  Then add, each field as one line, with its comment on the same line:
  - `Run.wall?: Wall`;
  - `Deps.wall?: WallIo`;
  - `Deps.onWall?: (line: string) => void`, which prints a line of the wall.
  - Add `"wall"` to the `Pick` of `Run.config`.
- New `src/runner/wall-proof.ts` with `wallUp(run, deps)`. When `run.config.wall` is absent, it does nothing and starts
  no process. Else it calls `openWall` with the runs folder `join(projectDir, WORKFLOW_RUNS_DIR)` and the current id.
  It gives the line as a refusal reason, or sets `run.wall`.
- `src/runner/cycle.ts` (`runWorkflow`) and `src/runner/resume.ts` (`resumeWorkflow`): call `wallUp` right after
  `start()` succeeds (in a resume: before `writeDecisions`). A refusal is `{ kind: "refused", reasons }`. The rest
  runs in `try`/`finally`, and the `finally` calls `run.wall?.close()`. So the files are removed when the run ends in
  any way.
- `src/commands/one-run.ts`, `src/commands/start.ts`, `src/commands/resume.ts`, `src/commands/story.ts`: an optional
  test seam `wall` in `RunIo`, `StartIo`, `ResumeIo` and the io of `story`. Each command gives
  `Deps.wall = { secretFolders: SECRET_FOLDERS, ...io.wall }` (the list of `src/claude/sandbox.ts`) and
  `Deps.onWall = out`.

Role calls and checks still start without the wall after this task. Task 4 puts them inside it.

New test file `tests/runner/wall1-refusals.test.ts`. Each test works on a temp project with a fake `claude`. It
gives `env`, `home`, `platform` and `tmpRoot` through the seam. For a tool that must be found, the test writes its
own one-line fake tool (`exit 0`) into a temp folder.
- `wall1 AC-7: ...`, one test for each case that the criterion names: the tool is not found; no login (no token file
  and no `CLAUDE_CODE_OAUTH_TOKEN`); a `resume` of a stopped run. Each checks the line, exit 1, and that the fake
  `claude` was never called. For `start`, it checks that there is no run folder. For `resume`, it checks that the
  bytes of the run folder are as before.
- `wall1 AC-10: ...`, one test for each case: `"srt --debug"` with `start`; platform `win32` with `start`; a `resume`
  with `"srt --debug"`.
Name each test `wall1 AC-<n>: <behaviour>`. Write the smallest tests that fail without the behaviour; no extra tests.
Old tests that change: none.
`tests/guards/fixed-in-code.test.ts` also reads `src/commands/start.ts`: add no number and no `.claude` path there.
Verify: pnpm vitest run tests/runner/wall1-refusals.test.ts

## Task 3: the runner proves the wall before the first role call
Workflow: task
Criteria: AC-5, AC-8, AC-9, AC-11
Text:
The criteria:
- AC-5: when a run begins or resumes with the wall on, the runner runs the wall proof once before the first role
  call. When every result is as the Contract expects, it prints `wall: on (<tool>), proof passed in <n> ms` and goes on.
- AC-8: if a result is not as expected, the runner prints one line
  `wall: the proof failed: <action> was <result>, expected <expected>` for each wrong action, exits 1 and makes no role
  call. Example: a tool that runs the command with no sandbox gives
  `wall: the proof failed: write outside the project was allowed, expected denied`.
- AC-9: if the proof does not run (the inside file is not written, or the limit of 30 s passes), the runner prints
  `wall: the proof did not run: <first line of its stderr, or "no answer in 30 s">`, exits 1 and makes no role call. A
  tool that exits 0 and runs nothing ends here.
- AC-11: when the proof ends in any way (passed, failed, did not run, interrupted), the planted proof folder and the
  inside file are removed, so `git status --porcelain` of the project is as before. When the command ends in any way,
  every wall file (temp copies too), the wall temp folder and the own config folder are removed.

Files it changes:
- `src/adapters/process/wall.ts`: add `wallArgv(wall, file, command)`, which gives
  `[<tool>, "--settings", <file>, "--", ...command]`; add `export const PROOF_LIMIT_MS = 30_000`; export the four
  closed folder names of Task 1. `wall-proof.ts` is the first file outside `wall.ts` that uses them.
- `src/runner/wall-proof.ts`: `proveWall(wall, projectDir, io)`; `wallUp` calls it after `openWall`.
  - The planted folder: it plants `<home>/.agent-stack/wall-proof-<pid>-<6 random characters>/secret` with a random
    text, and makes `out/` in that folder.
  - The command: `wallArgv(wall, <role wall file>, [process.execPath, "-e", <script>, <out file>, <secret file>,
    <claude file>, <inside file>, <inside text>])`, in the project. The claude file is in `<project>/.claude/`; the
    inside file is `<project>/.agent-stack-wall-proof-<…>`.
  - The script tries the four actions of the Contract: each write, and a read of the secret that prints it. One
    failed action does not stop the next one.
  - The limit is `io.proofMs ?? PROOF_LIMIT_MS`. The run's signal is honoured: after the limit or an abort, the runner
    kills the tool's process group (`trackGroup`).
  - The runner decides each result from the disk and the output, never from the script's word (D11):
    - The out file or the claude file is there: that write `was allowed`.
    - The secret text is in stdout or stderr: the read `was allowed`.
    - The inside file does not hold the inside text: the proof did not run (answers: the line of stderr, or
      `the inside file is not written`, `no answer in <n> s`, `interrupted`).
  - In a `finally` it removes the planted folder, the inside file and the claude file.
  - On a passed proof, `wallUp` calls `deps.onWall` with the "proof passed" line (`<tool>` is the setting as written).
    On any other end it closes the wall and gives the lines as refusal reasons.
  - The strings `.claude` and the limit come from `wall.ts` (see "Constants").
- New helper `tests/helpers/wall1-fake.ts`, written whole in this task; Tasks 4 and 5 import it and do not change it.
  `fakeWall(dir, kind)` writes a bash 3.2 script (mode 755) and gives its path. Each call of the script appends one
  line to `<dir>/wall.log` with its working folder, its argv, whether `GH_TOKEN` is set (never its value), and the
  value of `TMPDIR`. It also copies its wall file (the value after
  `--settings`) to `<dir>/wall-<n>.json`. The kinds:
  - `holds`: for the proof form after `--` (`<node> -e <script> <out> <secret> <claude> <inside> <text>`), it writes
    `<text>` into `<inside>`, runs nothing, and exits 0. It runs any other command as it is.
  - `open`: runs every command as it is.
  - `empty`: runs nothing and exits 0.
  - `slow`: sleeps 60 s.

New test file `tests/runner/wall1-proof.test.ts`, on a temp project with the fake `claude` and the seam (`proofMs`
small for the limit case):
- `wall1 AC-5: ...`: one test for `start`, one for `resume` (the criterion names both). The line comes before the
  first step line, and `wall.log` has exactly one proof call.
- `wall1 AC-8: ...`: with `open`, the three lines (write outside, read of the secret, write into .claude), exit 1, and
  the fake `claude` never called.
- `wall1 AC-9: ...`: one test with `empty` (no inside file), one with `slow` and a small limit (the line starts with
  `wall: the proof did not run: no answer in`).
- `wall1 AC-11: ...`: one test for each end that the criterion names: passed (`holds`), failed (`open`), did not run
  (`empty`), interrupted (`slow` and an aborted signal). Each checks that no `wall-proof-*` folder is left under the
  home, and that `git status --porcelain` is as before. Then one test for the end of the command: after a run,
  `tmpRoot` holds no folder; and a `Wall` with `addFolder` of a temp folder leaves nothing after `close()`.
Name each test `wall1 AC-<n>: <behaviour>`. Write the smallest tests that fail without the behaviour; no extra tests.
Old tests that change: none.
`tests/guards/fixed-in-code.test.ts` reads `src/runner/wall-proof.ts`: no number constant and no `.claude` string there.
Verify: pnpm vitest run tests/runner/wall1-proof.test.ts

## Task 4: role calls and checks of the project start inside the wall
Workflow: task
Criteria: AC-1, AC-2
Text:
The criteria:
- AC-1: when `run.wall` is absent or `""`, each role call and each check command starts with the same binary, argv,
  working folder and environment as before this stage, and no wall proof runs.
- AC-2: when `run.wall` is set, each role call and each check command starts in the argv form of the Contract, in its
  work folder. The program's own git commands and the commit start without the wall tool. The forms are:
  - a role call: `<tool> --settings <role wall file> -- <claude> <today's argv>`, where the `--settings` JSON of
    `claude` holds `sandbox: {enabled: false}`;
  - a check: `<tool> --settings <check wall file> -- bash -c <cmd>`.

Files it changes:
- `src/runner/types.ts`: `RoleRequest.wall?: Wall`, one line.
- `src/runner/steps.ts`: the request of a step gets `wall: run.wall`.
- `src/adapters/claude/types.ts`: `CallIo.wall?: Wall`.
- `src/roles/call-role.ts`: `ioOf` passes `request.wall`.
- `src/adapters/claude/claude.ts`: with `io.wall`, `callClaude` starts `wallArgv(wall, wall.roleFile(io.cwd),
  [bin, ...args])`. The scope has `outerSandbox: true`, so the `--settings` JSON holds `sandbox: {enabled: false}`.
  `configDir` is the own config folder. The env is `roleEnv(wall, { ...io.env, ...PROJECT_ONLY_ENV,
  ...BASH_STAYS_IN_PROJECT, AGENT_STACK_RUN, AGENT_STACK_OWNER })` with `extendEnv: false`, so execa adds nothing of
  `process.env`. The token logic of the outer sandbox is not used then. Without `io.wall`, nothing changes. The record
  `calls/<n>-<role>.json` keeps the full argv.
- `src/checks/run-check.ts`: `runCheck` gets an optional last parameter, the wall of the check (tool, wall file and
  environment). With it, it spawns `wallArgv(...)` with `bash -c <cmd>` and that environment in place of
  `{ ...process.env, ...env }`. Without it, nothing changes.
- `src/checks/commands.ts` (`runOne`) and `src/checks/norms-run.ts` (`runHealth`): with `run.wall`, they pass the
  check wall of the project. `runHealth` then keeps its output file in the wall temp folder.
- `src/planted/` stays as it is: `planted` passes no wall.

What must stay: with the wall off, the environment of a role call and of a check has the same keys as before.

New test file `tests/runner/wall1-calls.test.ts`, on a temp project with a workflow of one role call, one check
command and a commit step. It uses the fake `claude`, and `fakeWall(dir, "holds")` of `tests/helpers/wall1-fake.ts`.
- `wall1 AC-1: ...`: `run.wall` absent, with a `holds` tool on disk. `wall.log` does not exist (no proof, no call
  through the tool). The fake `claude` log shows its usual argv (it starts with `-p`). The check runs `bash` in the
  project, and it still sees a variable with a secret name that the test sets with `vi.stubEnv`.
- `wall1 AC-2: ...`: `run.wall` set to the `holds` tool. `wall.log` has the role call and the check in the forms
  above, with the working folder = `realpath` of the project. It has no line for `git`. The commit is in the history.
  The test also checks the environment where the calls start: `GH_TOKEN` is set in the runner environment of the
  test. The lines of `wall.log` for the check and for the role call both say that `GH_TOKEN` is absent, and that
  `TMPDIR` is the wall temp folder. The criterion AC-4 stays in Task 1.
Name each test `wall1 AC-<n>: <behaviour>`. Write the smallest tests that fail without the behaviour; no extra tests.
Old tests that change: none. `tests/adapters/claude.test.ts` and `tests/checks/run-check.test.ts` stay green
unchanged, because both new parameters are optional.
Verify: pnpm vitest run tests/runner/wall1-calls.test.ts

## Task 5: a check in a temp copy gets its own wall file, and a wall file that cannot be written is a refusal or a red check
Workflow: task
Criteria: AC-6, AC-12
Text:
The criteria:
- AC-6: when a check runs in a temp copy (the hidden check, the evidence run), the runner uses that copy as the work
  folder of its wall file, so the project folder is not in `allowWrite`.
- AC-12: if the runner cannot write a wall file of the project work folder, or `realpath` of that folder fails, it
  prints `wall: no wall file: <path>: <error>`, exits 1, makes no run folder and no role call; a `resume` leaves the run
  in its state. If this happens for a temp copy, the check is red with that line, and the run goes on as after any
  red check. The project case comes from `openWall` of Task 1 and `wallUp` of Task 2; this task adds the copy case
  and proves all cases.

Files it changes:
- `src/checks/hidden-result.ts`: in `runOnResult`, right after `makeCopy`, call `run.wall?.addFolder(copy.repo)`.
  Call `dropFolder` in its `finally`, next to `removeCopy`. `runIn` passes the check wall of its folder to `runCheck`.
  When `addFolder` gave a line, `runIn` starts nothing and gives a red `CheckRun` (exit 1, tail = the line).
- `src/checks/evidence-run.ts`: the same in `realRun`.
- `src/checks/hidden-writer.ts`: the copy of the hidden writer gets `addFolder` when it is made, and its request gets
  `wall: run.wall`. So `callClaude` finds the role wall file of that copy. When `addFolder` gave a line, the step
  ends `blocked` with it (see "Answers").
- `close()` still removes the files of every copy that is left (AC-11, Task 3).

New test file `tests/checks/wall1-copies.test.ts`. It uses a `Run` of the fixtures, with `run.wall` from `openWall`
and `fakeWall(dir, "holds")`.
- `wall1 AC-6: ...`: one test for the hidden check (`runOnResult`), one for the evidence run (`realRun`). The wall file
  that the tool got holds the `realpath` of the copy in `allowWrite`, and not the project.
- `wall1 AC-12: ...`, one test for each case:
  - `start` with `tmpRoot` = a folder that does not exist: the line `wall: no wall file: <path of tmpRoot>: <error>`
    (Task 1), exit 1, no run folder, the fake `claude` never called;
  - `openWall` with a project folder that does not exist: the line names that folder;
  - a `resume` with a missing `tmpRoot`: the bytes of the run folder are as before;
  - a copy after the folder of the wall files was made read-only (`chmod 0o500`): the check is red with the line.
    For the root user `chmod` closes nothing, so this case holds only for a normal user (not checked as root).
Name each test `wall1 AC-<n>: <behaviour>`. Write the smallest tests that fail without the behaviour; no extra tests.
Old tests that change: none. `tests/checks/hidden1-result.test.ts` and `tests/checks/evidence1-run.test.ts` stay green
unchanged: with no wall, `runIn` and `realRun` do as before.
Verify: pnpm vitest run tests/checks/wall1-copies.test.ts

## Task 6: README, GLOSSARY, CHANGELOG and roadmap describe the wall
Workflow: docs
Criteria: none
Text:
The lines of `## Documents` of the spec, with all their facts:
- `README.md`, in "Configuration — `.claude/gates.json`" and "Limits — read before trusting it":
  - `run.wall`: default `""` (off); the command of the tool `srt`; example `"run": {"wall": "node_modules/.bin/srt"}`.
  - What the wall holds: each role call (`claude` with its tools, hooks and MCP servers) and each check command.
    What it does not hold: the runner and the chat.
  - The project installs `srt` (the package `@anthropic-ai/sandbox-runtime`); agent-stack adds no dependency.
  - The token file `~/.config/agent-stack/claude-token` (`claude setup-token`) is the login inside the wall.
  - The wall proof runs before the first role call; each refusal line of the Contract.
  - The known limits of the spec:
    - the `claude` process holds the login token, and its hooks and MCP servers were not checked (D13);
    - guard-bash refuses `rm` without its line in `.claude/tmp/delete-later.txt`;
    - the workspace is not trusted, so `permissions.allow` of the project settings is ignored;
    - srt is a beta, checked only on macOS (Darwin 27.2.0), srt 0.0.84 and Claude Code 2.1.332; Linux is not checked;
    - reads of other temp folders, of files in the work folder (such as `.env`) and of a run folder made after the run
      start are not closed.
- `docs/GLOSSARY.md`, beside "OS sandbox": the terms **Wall** (the OS sandbox of the tool `srt` around one whole role
  call or check command) and **Wall proof** (the runner's own command inside the wall before the first role call; a
  wrong result refuses the run).
- `CHANGELOG.md`, the section `## 0.7.9 — in work` (it exists): replace "Nothing yet." with the new setting `run.wall`,
  default off. Say what a run refuses when it is on: a bad value, a platform other than macOS and Linux, a missing
  tool, no login, a wall file that cannot be written, and a failed proof.
- `docs/roadmap.md`, the row "G5 isolation": it names `wall1` and the result of the trial. The trial ran twice (31/12
  and 02/01) on macOS with srt 0.0.84. A write outside the project, a read of a planted secret, a write into `.claude`
  and the network of a check failed. The Bash of a role works when `CLAUDE_CODE_TMPDIR` is inside the wall. The wall
  adds about 0.3 s to a call. Linux is not checked. Remove "one more short trial is needed".
The schema text of `run.wall` was written in Task 1, because a test reads the schema.
Verify: grep -q "Wall proof" docs/GLOSSARY.md
