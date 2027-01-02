# Changelog

## 0.7.9 — in work

- New setting `run.wall` in `.claude/gates.json`, default `""` (off). It is the command of the tool `srt`; it puts
  each role call and each check command into a sandbox of the operating system (the wall). Spec: `wall1`.
- When `run.wall` is on, a run refuses to start (exit 1) on: a bad value, a platform other than macOS and Linux,
  a missing tool, no login, a wall file that cannot be written, and a failed wall proof.

## 0.7.8 — The end run of a story starts the finished result and keeps its output

- The end run of a story starts the finished result for real and keeps what it printed. A new step `evidence` runs the
  Show command of the plan once, in a temp copy at HEAD. The plan gets the line `Show:`, which plan-check asks for when
  `story-end` runs `evidence`. A new optional key `commands.build` runs first in the same copy. The result is in
  `evidence.md` and in the section `## Real run` of the story report. `generate` does not add the step. A version before
  0.7.8 refuses a switchboard with this step.
- The step looks only at the exit code. A wrong text with the expected exit code does not make the end run red.
- Seen live once with the real `claude` (31/12, a trial project of one task): the tests were green and the command of the
  plan failed with exit 2. The end run was red, the fix run repaired the command, and the second end run kept
  `90 minutes`. Not checked: a larger story, Linux with the real `claude`, and a project with `commands.build`.

## 0.7.7 — Acceptance checks that the writer of the code does not get, and three repairs of runner messages and stops

- A usual push of a branch while a run works does not stop the run any more. The watch on `.git/config` skips
  `branch.<name>.merge` when it names the same branch, and `branch.<name>.remote` when it names a remote with a url in
  that file. Every other value of these keys still stops the run.
- When a run of a story stopped at its money limit, a second `agent-stack story` names `agent-stack resume <run-id>
  --more-usd <n>`. Before, it named a plain `resume`, which is refused there.
- A refused `agent-stack resume … --popup` always advises a command that starts with `agent-stack`, the only form that
  guard-bash accepts.
- New built-in check `hidden` for the end workflow of a story. The new role `acceptance-writer` writes one check file for
  each criterion of the accepted spec, in a temp copy of the project without the new code. The program runs the files
  there and on the result, and only their exit codes decide. A red check makes the end run red; the fix run and the
  report get the number and the text of the criterion, not the check. The checks are kept outside the project, in
  `~/.agent-stack/hidden/`. A role can still read that folder: roles are not isolated yet.
- New flags of `agent-stack story`: `--set-aside AC-<n> --reason "<text>"` sets a hidden check aside, with the reason in
  the report; `--new-hidden` replaces the checks after a changed spec.
- New keys in `gates.json`: `hidden.command` and `hidden.dir`. `generate` does not add the step `hidden`: a project turns
  it on by hand. A version before 0.7.7 refuses a switchboard with this step.
- Seen live once with the real `claude` (30/12, a trial project of one task): the plan left out one criterion of four, the
  hidden check of it was red, the fix run repaired the code, and the second end run was green. Not checked: a larger
  story, and how often a hidden check is wrong.

## 0.7.6 — A command that measures how many planted defects the checks and the reviewer catch

- New command `agent-stack planted [--yes]`. It plants defects in a temp copy and measures how many the checks of a task
  and the reviewer catch, with the report of the writer and without it. It prints a table and writes a results file under
  `evals/planted/results/`. New keys in `gates.json`: `planted.bases`, `planted.maxUsd`, `planted.maxMin`,
  `planted.lineSlack`, `planted.prepare`.
- The planted list, `evals/planted/defects.json`, holds 30 defects over 10 bases. The bases stay outside git; the
  operator makes them by hand.
- The first measure on this repository (28/12, 30 defects, 49 minutes, $17.67): the checks of a task caught 27, the
  reviewer 29 with the report of the writer and 28 without it; together they caught all 30. The defects are small changes
  of one or two lines, so the numbers say nothing about a task that was understood wrong. False findings on clean code
  are not measured.
- Three new tests catch the three defects that the checks missed.

## 0.7.5 — A task runs its own test once, and two repairs of the watch on rule files

- The task workflow of this repository is shorter: `code → generate → checks (lint, the test of the task, a narrow test
  set) → norms → review → commit`, with three attempts. The step `related` left the task. `lint` now also runs the search
  for clones and for import cycles. The narrow test set is the architecture tests and five more files; inside a story it
  runs once, at the end of the story. All other tests run once, in CI. This is a trial of speed: the workflow is data in
  `.agents/switchboard/`, and no code changed for it. Measured on two stories (9 tasks): 2.4 minutes for a task, before
  the trial 16.6. Each workflow of this repository now has a money limit (`limitUsd`).
- Fix (defect 278): the watch on rule files compares `.git/config.worktree` by its keys, not by its bytes. On Linux git
  writes this file when it makes a worktree, and before the fix every run with a worktree stopped there.
- New key `run.watchedFiles` in `gates.json`: files or folders that the runner watches like a rule file, for example the
  baseline file of a ratchet check. If a role changes or creates one during a run, the runner stops the run and names the
  file. The runner ignores an absolute path and a path with `..`.
- `agent-stack stats` has three new lines: `stops by kind:`, `task runs:` and `error budget:`. The CSV of `stats` has two
  new columns, `work_minutes` and `code_passes`.
- The answer line of a stop has a new field, `stopKind`.
- New key `run.errorBudget` in `gates.json`: the target of error runs in the window. The default is 4.
- The story report ends with a section "Known limits".
- Not checked: the fix of defect 278 on a real Linux machine or in a container. Its test builds the Linux form of the file
  on macOS.

## 0.7.4 — A money limit for runs, the yes of a human in a popup, three answers of the operator chat, a story report

- The popup yes. In the operator chat of Claude Code, `agent-stack accept <run-id> --popup` and
  `agent-stack resume <run-id> [options] --popup` ask the human in the popup of Claude Code, also on the phone. `--rule-file
  <path>` names each changed rule file of a popup resume. The acceptance mark has `by` (`popup` or `terminal`), and a
  resume with a decision of a human writes a yes line in the journal.
- `generate` and `update` write two `sandbox.excludedCommands` entries: the exact popup forms of `accept` and `resume`.
- Human on the loop (ADR 0023). The key `run.operatorAnswers` in `gates.json` names the answers that the operator chat gives
  itself: `accept`, `allow-test`, `accept-norm`. For these no popup opens, and the records say `"by": "operator"`. More
  money, a changed rule file and a run with no guarantees always wait for a human. The session start prints the mode.
- Each end of `agent-stack story` writes a story report, `story-<plan-run-id>.report.md`, next to the runs: what was done,
  the decisions, the questions, what is not proven, and how to undo it.
- The story report is more exact. A killed run (state `running`, no live lock) has the word `ended with no answer`. Each
  run gets its commits once, and a commit that no run claims gets the label of the run that its trailer `Run:` names. The
  report adds the costs once and rounds once, as the line `cost:` of `agent-stack story` does. A review note that the last
  review of its step no longer has is a `review note of an earlier attempt`. An open question of a run with an acceptance
  mark is a `question accepted with the run` and no longer counts as open. The command for the whole story is `git revert
  --no-edit <began>..<head>`, with both short shas. The warnings name a missing journal or a missing acceptance mark of the
  plan run and of the spec run, and a yes line with a decision that cannot be read. "To undo" lists only real commits, also
  when git shows signatures. An unsafe character in a quoted text (a line break, U+2028, U+2029, a bidi control) becomes a
  space.
- `agent-stack resume --accept-norm` writes only the broken measures that are not accepted yet on the branch. An older entry
  of `norms.json` keeps its author, its run and its reason. The yes line names the written measures in `norms`. If every
  broken measure is accepted already, the resume refuses with exit 1 and writes nothing.
- An answer to the stop `old-test` with `--allow-test` keeps the attempt, also with `--comment`. Before, the comment moved
  the writer to the model of a retry.
- `generate` and `update` write the same two `sandbox.excludedCommands` entries in every project, in the project of
  agent-stack too: the popup forms of the installed `agent-stack`. `update` in the project of agent-stack takes the two old
  `node bin/cli.mjs` entries out. There guard-bash refuses the popup form of the local build.
- A resume with `--comment` writes a comment line to the journal, with who gave the comment. The roles hear `The operator
  answered after a stop` when the call came from Claude Code.
- guard-bash now refuses `resume --more-usd` without `--popup` too, as it does for `--allow-test` and `--accept-norm`.
- A money limit for a run and for a story. The key `limitUsd` is in `workflows.json` (one run) and in `story.json` (all runs
  of a story). The dollar is a computed price by the list price, not a bill. A run that reaches its limit stops with the new
  stop `cost-limit`. Go on with `agent-stack resume <run-id> --more-usd <n>`. A story checks its limit between runs. A
  switchboard with no `limitUsd` has no limit.
- `agent-stack stats --csv` has four token columns: `input_tokens`, `output_tokens`, `cache_read_tokens` and
  `cache_write_tokens`. A run with a role step that has no tokens has `unknown` in all four.
- Each line of the run journal (`journal.jsonl`) has the key `agentStack`: the version of agent-stack that wrote it. A
  journal of an older version has no such key, and `stats`, `accept` and `resume` still read it.
- The commit of the runner ends with a trailer line that names its run: `Run:` and the run id.
- After a red review the next writer and the next reviewer get all findings, not only the ones that block. The stops
  `attempts-used` and `blocked` and the fix run of a story name them too.
- A run whose code only `lint` checked has no guarantees, and `agent-stack switchboard` warns of such a workflow. A story
  that ends done names its runs with no guarantees.
- The file of the reviewer says what each severity means: wrong behaviour is critical, also in a rare case. The reviewer
  of a whole story hears which old tests a human allowed a run to change.
- `agent-stack update` warns when `codeBy` in `gates.json` has an unknown value.
- The count of test files that leave temp folders no longer reads comments.
- The rule of the error budget is in the glossary (`docs/GLOSSARY.md`, Ideas, Error budget): before a release the
  operator chat starts repairs only for blockers and names every other open finding as a known limit. The release order
  in `CONTRIBUTING.md` has the step.
- **Known limits.** First, a way past the guard of the popup yes that this release adds. guard-bash does not see a word
  of a decision that the shell builds, such as `--more-us${x}d`, and the program takes `--popup` inside Claude Code as
  the yes of a human. With the settings that `generate` writes, the sandbox stops such a command (shown on macOS; Linux
  is not checked). With the entry
  `agent-stack resume *` in `sandbox.excludedCommands`, which README names for the operator chat, nobody checked that a
  wall stands (defect 275). By the rule of the error budget this is a blocker. The Owner accepted it by name on 24/12,
  and its repair is the first task of the next plan.
  Next, a way that 0.7.3 has too: the runner does not guard the baseline and suppression
  files of ratchet checks, for example `eslint-suppressions.json`. A writer can raise a number or add an entry and make
  a red check green, and only the reviewer can see it. A warning of the reviewer never stops a run: read it in the
  story report. A run in its first step, or one killed in it, has the report line `its journal is missing`. One finding
  of the reviewer, said in three attempts with other words, stands in the story report three times. `--allow-test` is
  accepted only at a stop `old-test`. After a stop `cost-limit`, a second `agent-stack story` names a plain `resume`;
  only the refusal of that resume names `--more-usd`. The hint to add `--popup` also comes for `npx agent-stack …`,
  `pnpm exec agent-stack …`, `env agent-stack …` and `pnpm dlx agent-stack …`, which guard-bash then refuses. Where the
  Bash sandbox is off, guard-bash is the only lock of the popup yes, and it does not read a script file. With a story
  file that leaves the command `test` to the end, a story can end `done` while the whole tests are red, if no step of
  the workflow `story-end` runs `test`; the default `story-end` runs it. On a pnpm, npm or bun project with ESLint or
  Biome, `generate` writes a lint command that the allow list refuses, so a task run blocks at `lint` (defect 159;
  0.6.14 has it too). On Linux a run stops after its first role call with `blocked` and names `.git/config.worktree`:
  a call of Claude Code makes this empty file there, and the runner reads a new file as a changed rule file (defect
  278). A probe showed it on 24/12 in one container, and 0.7.3 has the same watch. By reading the code the stop comes
  once for each new clone; the `resume` after it was not tried. The whole list: `docs/roadmap.md`, Known limits.

## 0.7.3 — The old driver is removed: `agent-stack run` is gone, the runner does the work

Versions 0.7.0, 0.7.1 and 0.7.2 were never published. If you update from 0.6.14, their content below is part of this
release. The last published version with the driver is 0.6.14 (tag `v0.6.14`). The last commit on `main` with the
driver is `41751d86`. Read the old code there.

### What went

- The driver (`src/run/`) and the command `agent-stack run`, with `run task`, `run story`, `run plan`, `--resume`,
  `--status`, `--cancel`, `--watch` and `--stats`.
- The command `agent-stack metrics archive`. `agent-stack metrics` now writes three tables: `evals.csv`, `defects.csv`
  and `health.csv`. The six tables of the driver runs in `docs/metrics/` are not changed any more.
- The skill `drive` (`/drive`) and `.claude/bin/run-status`.
- The driver settings of `gates.json`: `run.fuse`, `run.attempts`, `run.reviewSkip`, `run.smallReviewLines` (also
  `run.quickReviewLines`), `run.awakeAtGateMin` and `driverTargets`. Nothing reads them. `update` keeps them in your
  file. The attempts of a workflow are in `.agents/switchboard/workflows.json`.
- The sections `## Blocks` and `## Folder imports` of this repository's `CODEMAP.md`.
- The runner does not check the lowest harness version. Run `agent-stack update` after the upgrade.

### What changed

- The roles of the runner get the section `## Architecture card` of `CODEMAP.md` (the layers, and where a new thing
  goes). Before, they got the section `## Blocks`. A `CODEMAP.md` with no such section adds nothing to the prompt.
- `agent-stack update` also removes a folder that is empty after it removed a harness file. It never removes a folder
  that holds a file.

### Upgrading from 0.6.14

1. Finish or cancel a waiting run of the driver before the upgrade: the runner does not go on with it.
2. Run `agent-stack update`. It removes `.claude/skills/drive` and `.claude/bin/run-status` if you did not change them;
   a file that you changed stays, and `update` names it. It also writes the switchboard when `.agents/switchboard/` is
   missing. Commit the result.
3. If `.claude/settings.local.json` or `.claude/settings.json` has a `statusLine` that names `run-status`, remove it by
   hand: `update` keeps it.
4. Look in your `CLAUDE.md` for `agent-stack run` and `/drive`, and change these lines to `agent-stack start`. `update`
   never changes `CLAUDE.md`, and every chat reads it.
5. Start work in your own terminal. The runner does not start in the Bash of a Claude Code chat.

| Before | Now |
|---|---|
| `agent-stack run task "<text>"` | `agent-stack start task "<text>" --verify "<command>"` |
| `agent-stack run plan "<text>"` | `agent-stack start spec "<text>"`, `agent-stack accept <run-id>`, `agent-stack start plan "<text>" --after <run-id>`, `agent-stack accept <run-id>` |
| `agent-stack run story "<text>"` | the four commands above, then `agent-stack story <plan-run-id>` |
| `run --resume <id> --answer "<line>"` | `agent-stack resume <run-id>` with `--comment`, `--allow-test` or `--accept-norm` |
| `run --stats` | `agent-stack stats` |

The runner commits on your current branch and needs a branch that is not the base branch. It does not run a plan of the
driver (`subtasks.json`). A run has no money limit yet.

**If you changed `.claude/hooks/spec-gate.sh`,** `update` keeps your old file. It calls `driver_run_on_branch`, which
the new `gates-lib.sh` does not have. So the hook blocks each edit of the runner (it fails closed; nothing opens by
mistake). To fix it, move the file aside (`mv .claude/hooks/spec-gate.sh .claude/hooks/spec-gate.sh.old`), run
`agent-stack update`, then put your change back into the new file. Or replace `driver_run_on_branch` with
`runner_run_on_branch` in your old file by hand.

**If you changed `.claude/agents/implementer.md`,** `update` keeps your old file. It has only the section "Under the
driver", so the role does not read the rules of the runner. The guards of the runner still work. To fix it, move the
file aside, run `agent-stack update`, then put your change back into the new file.

## 0.7.2 — The live checks of a release run with one command

Versions 0.7.0 and 0.7.1 were never tagged or published: their content, below, is part of this release. Run
`agent-stack update` after the upgrade, as they say. 0.7.2 itself changes no file of the package.

- **`node scripts/release-check.mjs [--again] [--limit-usd <n>]`** runs the live checks of a release with the real
  `claude` and asks nothing. Part `story` makes a spec, a plan of two small tasks and a story in a temp project, then
  checks the result. Part `evals` runs the eval set through the runner. It writes a result file and a log under
  `.claude/tmp/release-check/`. A second call on the same commit runs only the parts that did not pass; `--again` runs
  both. `--limit-usd` sets the limit of part `story`, $5.00 by default.
- **Release branches can merge as a train** (`release/0.7.2` into `release/0.7.1` into `release/0.7.0` into `main`). On a
  push to `release/X.Y.Z`, CI now accepts a `package.json` version of X.Y.Z or later; an earlier version still fails
  (defect 233). `CONTRIBUTING.md` has the rule.

## 0.7.1 — The runner runs a whole story: the tasks of a plan one after the other, then one review and the full tests

Run `agent-stack update` after the upgrade. It names what is missing in the switchboard for a story.

- **`agent-stack story <plan-run-id> [--from <n>|end]`** (ADR 0021). It runs the tasks of an accepted plan one after the other,
  each as a usual run. Then an end run reviews the whole story. If the end run is red, a fix run follows, up to `fixes` times.
  The same command goes on after a stop. `--from` says which tasks a human did by hand; it is refused while files are not committed. Exit codes: 0 done, 1 refused or
  aborted, 3 a stop. It never pushes, opens no pull request, accepts no run and answers no stop. Not in this release: the
  program does not watch the build of CI, and does not run the test of a task before the code.
- **The settings of a story**: `story.json` (named by the key `story` of `switchboard.json`; keys `after`, `atEnd`, `end`,
  `fix`, `fixes`) and the workflow `story-end` (the steps `review` and `checks`). `generate` and `init` write them; `update`
  writes only `schema/` and names what is missing. `agent-stack switchboard` checks the file and prints one line for it. A
  switchboard with no key `story` stays valid. Run `agent-stack update` after the upgrade.
- **`plan-check` is stricter.** A task with no text is red, and so are two tasks with one number, and a task whose workflow
  has a gate, makes no commit or does not run `task-verify`.
- **A run keeps two facts and says it.** A run that goes on with `resume` keeps the commands it leaves out and its review base.
  A state of 0.7.0 still goes on. A resume that carries one of them says it in a warning. It is refused when the review base is not an ancestor of
  the base of the run or a left-out command is not in `atEnd` now.
- **The diff of the end run is cut** at a file border above 400 000 characters; the text names the files left out. The diff of a
  usual run stays whole.

## 0.7.0 — The runner: workflows as data, guards around each step, a stop that waits for a human

The content prepared as 0.6.15 is part of this release. Version 0.6.15 was never tagged or published.

Run `agent-stack update` after the upgrade: the hooks, five new role files and the switchboard come with it.

- **A new runner beside the old driver** (ADR 0020). `agent-stack start <workflow> "<text>"` leads a run through the
  steps of a workflow. The order of the steps is data: `.agents/switchboard/workflows.json`. A new order needs no new
  code. `agent-stack run` (the old driver) works as before and will be removed in a later release.
- **The switchboard**: `switchboard.json` (the index), `workflows.json`, `roles.json` (model, effort and what a role
  may write) and `gates.json` (which workflow waits for a human), each with a schema. `agent-stack switchboard` checks
  them and draws the steps. `generate`, `init` and `update` write the default one when the project has none, and never
  change yours; `update` names what yours lacks. One exception: `schema/` in the switchboard belongs to the package, and
  every `generate`, `init` and `update` writes its files again when they differ. The other files are never changed.
- **What another project gets.** `update` and `agent-stack switchboard` print one line for each command of `gates.json` that
  you filled in later (an empty project leaves `test`, `lint` and `related` out) when a default workflow runs it and none of
  yours does; they write nothing. `generate` and `init` warn when the folder is not the root of its git repository, because
  `start` refuses a harness in a sub-folder. `generate`, `init` and `update` make the empty folder `.agents/accepted/`, because
  on Linux a closed path that does not exist is not closed. The next steps and the README name `/.agents/` beside `/.claude/` and
  `/CLAUDE.md` for a personal harness, and the README has a section for the runner.
- **Role texts.** `implementer.md` says how it tells the runner from the old driver (the first lines of its prompt), and that
  under the runner an old test never changes (TEST_CONFLICT), except the files that a human allowed on `resume --allow-test`, and documentation is the work of the workflow `docs`.
  `spec-writer` writes each criterion as a line `- **AC-n:** …`, the only form the program reads, and `line-spec-reviewer` calls
  another form critical. No criterion is about the text of a document: the spec names the file and its facts under
  `## Documents`, a `docs` task of the plan has `Criteria: none`, and its review checks the facts.
- **guard-bash** sees `agent-stack` behind an option with a value: `pnpm -C . exec agent-stack update`, `pnpm --filter x exec
  agent-stack sync`, `yarn --cwd . agent-stack accept x`. The options are the list the install check already used. Still not
  seen: `$(which agent-stack)` and `xargs`.
- **Five workflows in the default switchboard**: `task`, `docs`, `spec`, `plan`, `epic`. `task`, `docs`,
  `spec` and `plan` ran with the real Claude Code; `epic` did not.
- **A gate needs a yes of a human.** `agent-stack accept <run-id>` shows the commits and files of a run and asks.
  `agent-stack start plan --after <run-id>` is refused without that yes, or when an accepted file changed after it.
- **A stopped run goes on**: `agent-stack resume <run-id>` with `--comment`, `--allow-test <path>` or
  `--accept-norm "<reason>"`. A stop prints the exact command. The last two options need a human at a terminal. Code
  that a human changed after the stop is checked again. After `--comment`, the card of `accept` shows only the questions
  that are still open, and the number of the older ones.
- **Guards around each step.** The runner compares the files before and after a step: a role writes only what its
  `writes` allows, an old test does not change without a human, the switchboard and check configs stay the same, one
  run at a time. `.git/config` is compared key by key, and the notes of GitLens, VS Code and the GitHub extension do not count. Hooks and the sandbox close the switchboard, the role texts and the human-only commands for agents.
- **Checks without a model**: `plan-check` judges a plan before its reviewer (each criterion in a task, each task with
  a command that can fail); `norms` runs the code limits after a task, and a broken limit stops for a human.
- **The machine**: a run keeps the computer awake, waits while the load is high, and stops the processes it left.
  Three switches: `AGENT_STACK_KEEP_AWAKE`, `AGENT_STACK_SWEEP`, `AGENT_STACK_LOAD_WAIT`.
- **`agent-stack stats`** shows how the runner worked, from its journals, for each workflow and for all runs together. It
  changes no journal; with `--csv` it writes that one file. `--since <YYYY-MM-DD>` takes only the runs from that day on;
  `--csv <file>` also writes one line per run.
- **The order of the checks.** In the default `workflows.json`, the step `checks` of `task` runs `lint`,
  `task-verify`, `test`, and that of `docs` runs `task-verify`, `test`. The runner stops at the first red command, so
  a lint error is found in seconds and not after the full tests. A project that already has `.agents/switchboard/`
  keeps its order; a human changes it.
- **Known limits.** The runner does not start inside the Bash sandbox of Claude Code; it says so, and you start it in a
  terminal. On macOS a leftover process of a system program (`sleep`, `tail`, `sh`) is not found.
  `agent-stack stats` reads the runs of the runner; `run --stats` still does not.
- **Standard tools in place of our own scanners** (ADR 0019, amendment of 2026-12-13). Four tool checks run as
  `package.json` scripts, each with the tool's own file of known findings: `pnpm check:deps` (dependency-cruiser:
  the layer rules, and import cycles as a new check; 0 violations), `pnpm check:clones` (jscpd; 14 known clones in
  `src/run`), `pnpm check:dead` (knip; 23 known findings, exports and types that only tests use) and `pnpm lint`
  (ESLint with seven metric rules; 215 known violations). A new finding fails the script. `pnpm arch-scan`,
  `pnpm audit:release` and one test run all four. Our own scanners for these four measures (568 lines:
  `scripts/arch/layers.mjs`, `clones.mjs`, `dead.mjs`, `scripts/complexity.mjs`) are marked for deletion. The
  project's own scans stay: one entry, headers, duplicate rule lists, blocks without a test, test hygiene.
  New measures that come with the tools: cognitive complexity, nesting depth, parameter count, function and file
  length, unused files and dependencies.
- **The old `hire1` commit scope is removed** from commitlint and `CONTRIBUTING.md`.

## 0.6.14 — Ratchets on layers, clones and dead code; the driver in five layer folders; a written plan for every task

This release holds the work prepared as 0.6.13. Version 0.6.13 was never tagged or published.

Run `agent-stack update` after the upgrade: the implementer and the reviewer roles, `bin/allowed` and the gates
schema changed.

- **Every `run task` writes a plan first** (stage taskplan1, ADR 0018). The order of a task run is base check, plan,
  implement, checks, review. The plan role writes a task brief: the goal, the size, the files, the new things and
  the verify command. The driver checks it, writes `docs/tasks/<run-id>.md` and commits it as
  `docs(task): plan for <run-id>` before any code. The implementer and the reviewer read the brief from that commit.
  The reviewer also gets the list of added files the brief does not name. The size comes from `--cell`, else from the
  brief. So a task run makes one more model call and one more commit. On this repo the plan step took 11–31 seconds
  in 11 runs.
- **An architecture card at the top of `CODEMAP.md`.** The first section is written from the code: the layers, a
  table "Where a new thing goes", and the blocks with their entries. The plan, implement and review roles read it.
  `pnpm codemap` checks the rows of the table against the code; the card has at most 80 lines.
- **The driver lives in five layer folders** (ADR 0019 §1a): `src/run/core`, `adapters`, `blocks`, `flows`,
  `reports`. An import goes down only, a block does not import another block, and reports import core only.
  `scripts/move-layers.mjs` moved 152 files and rewrote 1235 import lines. No behaviour changed. Layer violations
  went from 20 to 0, and the ratchet keeps them at 0.
- **Rule lists live once.** Roles, run modes, severities, implement outcomes, review verdicts and step names are in
  `src/run/core/config/lists.ts`; the schema and the code read them. Duplicate rule list pairs: 27 to 0, with a
  ratchet.
- **The dead-export scan counts types honestly.** A type is in use when the signature of an exported declaration
  of the same file reaches it. Dead exports: 192 at the start of the release, 58 now; all 58 are used by tests only.
- **The Mac no longer sleeps when a run is resumed** (#155). The driver now starts the new keep-awake hold before it
  stops the old ones, and on macOS the hold also blocks system sleep on AC power. Before, a resume from a gate left
  a gap of under a second, and a Mac with the display off slept in it: one run lost 1 hour 34 minutes. Proved by
  tests; not yet proved on a real idle night.
- **A test helper is no longer run as a test file** (#156). After a change of a file under a test folder glob, the
  driver ran it with the test-file command even when the runner does not collect it. Now only a file whose name
  matches a name glob goes to `commands.testFile`. A helper stays protected and is not run directly.
- **Outside skills are installed the normal way.** An earlier state of this branch copied four outside files into
  the harness and pinned them by hash ("hired workers"). It was removed before the release: about 2180 lines.
  `agent-stack update` deletes `.claude/workers/` if an earlier build of this branch created it.
- **Ratchets: the code can only get cleaner** (ADR 0019, #147, #148). `pnpm arch-scan` counts layer violations (0),
  callers of `driverCheck` and `recordGate` outside their allowed files, copied code (60-token clone pairs in
  `src/run`: 36; data tables are skipped), dead exports (58, all used by tests only), duplicate rule lists (0),
  blocks without a test (4), files without a header (0), tests that read this repo's `.claude/` (1) and tests that
  leave temp folders (16). The counts and lists are in `scripts/arch-baseline.json`; a test fails when a count
  grows, and when it drops until the baseline is lowered.
- **`CODEMAP.md` is written from the code** (`pnpm codemap`). Folders with their layer, each file with its header
  line, folder imports, blocks and the ratchet counts. A test fails when it is stale. 37 files got a header.
- **`pnpm audit:release`** writes `docs/audit/<version>.md` with the ratchet counts, the functions over complexity 10
  (100) and the code map freshness; exit 1 when a count grew.
- **One rule for a committed task.** `run --stats` counted a task with an empty commit as committed, so tasks per
  hour, Owner minutes per change and the norm differed from `runs.csv`. Now every site uses `hasTaskCommit` or
  `isTaskDone`.
- **`run --stats` shows three factory numbers** (list 2 item 2). A `Factory` block: the share of gate answers and of
  runs without a human answer (from `ground` in `gates.csv`), defects found after merge per release (the `Escaped?`
  column of `docs/defects.md`, now also the `escaped` column of `defects.csv`), and Owner minutes per committed task
  (waiting time at gates a human answered). `--json` carries the same fields. With no data a number says `no data`.
  On this repo, 09/12: 53 % of answers and 62 % of runs without a human; 13 defects after merge; 4.9 min per task.
- **Gate answers as words** (#99). Every gate answer has a word and a letter: `accept (a)`, `reject (r) <text>`,
  `retry (r) <text>`, `allow (a)`, `defer (d) <reason>`, `fixed (v)`, `cancel (c)` and so on. Before, one letter meant
  different things at different gates (`r` was reject, retry or restore). The driver takes the word in any case or the
  letter; the card and the waiting line show the word first. A word the gate does not take is refused, and the message
  lists the words it takes. Every letter works as before. The drive skill and README speak words. Run
  `agent-stack update`, so your repo gets the new skill.
- **The load valve reaches a check started through a package script.** Under high load the driver gives a vitest check
  two workers. Before, it looked for the word `vitest` in the command, so `pnpm test:fast` never got it. Now
  `pnpm <script>` or `pnpm run <script>` gets `--maxWorkers=2` when that script in `package.json` is one vitest
  command. A script that is not vitest, or that joins commands (`&&`, `;`, `|`, a new line), is left as it is.
- **A changed shell script runs only the tests that name it** (#137 follow-up). Before, a changed `.sh` file made the
  related check follow the whole module graph: 26 minutes for `guard-bash.sh`. Now the related tests of a `.sh` file
  are the test files whose text names it (`guard-bash.sh`, not inside a longer name). If no test names it, the progress
  log says so. Other languages keep the old fallback.
- **The full check of a story does not rerun after a docs-only fix.** If the last `commands.full` in the run was
  green and the fix tasks since then changed only `.md`, `.txt` or `.rst` files outside the test folders, gate:measure
  reuses that green and names its commit. The command must be the same, because `gates.json` can be outside git. In
  one story this saves 11.5 minutes.
- **A red full check is retried on its red test files first.** After a fix task, gate:measure first runs the test
  files the red full check named. If one is still red, the measurement is red and the whole suite does not run. If all
  are green, the full check runs as before.
- **`run --resume` kills what a driver killed with `kill -9` left behind** (stop1 AC-5). Such a driver cannot clean
  up, so the processes of its check or call stay alive. Now `--resume` of that run finds every process with the run's
  mark and a dead driver pid, and kills it and its children before the first step. It prints
  `Cleanup after <step> (resume): …` and adds a cleanup record with when `resume`. A process of another run, or of a
  live driver, stays. A new real-process test (`pnpm test:procs`) ends a run by `--cancel`, by `kill -9` of the
  driver and by the check timeout, and checks that no process of the run is left.
- **Ctrl-C no longer leaves a check's detached worker alive** (list 2 item 4). The group kill ended the check's
  process before the watch saw the worker it started in its own session. On macOS a process that sets its title
  hides its run mark, so cleanup could not find that worker. Now the first signal reads the process list into each
  live watch before the group kill, so the worker and its children join by their parent.
- **Every hook has a known behaviour when it fails itself** (K9). A gate or a guard blocks (exit 2, one line with the
  cause and the fix) when jq is not on PATH, `gates.json` is not readable JSON, the hook input is empty or broken,
  `gates-lib.sh` is missing, or the hook stops with an error inside. A helper exits 0 with one line and never blocks.
  README, "When a hook fails itself", has the table.
- **A broken `gates.json` now blocks every Bash command and every edit.** Before, the guards read it as "no config"
  and let everything through. Only a human can fix the file: the agent cannot edit it. Check it with
  `jq . .claude/gates.json`. Run `agent-stack update`, so your repo gets the new hooks.

## 0.6.12 — Narrow related check, full check at story end, preflight before push

- **A base check red only by test time limits runs once more** (#134). Before, a loaded machine could stop the run,
  also when the load was below `run.loadWarn`. Now, if every failed test hit its time limit (vitest prints `Test
  timed out`), the driver waits until the load is below `run.loadResume`, 10 minutes at most, and runs the check
  again. If the load stays high, there is no rerun: the run stops at gate:limit (load). A second red, or a rerun past
  the check limit, stops the run and says it was rerun. Any other failure stops the run at once.
- **The driver no longer falls into the OS sandbox through an absolute path** (#137). The sandbox exclusion matches
  `node bin/cli.mjs`, but the card hint printed `node /abs/.../bin/cli.mjs`. Now every printed command says
  `node bin/cli.mjs` when the CLI file is `<project>/bin/cli.mjs`, and `agent-stack` when it is under
  `node_modules`. `guard-bash` refuses a driver start with an absolute `bin/cli.mjs` path inside the project. A path
  outside the project passes, as do `--status`, `--stats` and `--watch`. Run `agent-stack update`, so your repo gets
  the new hook.
- **Fewer false `test-conflict` stops** (#127). Before, a changed line with an AC id and a word such as `test` could
  stop the run, also in fixture data or a comment. Now the driver stops only for a test whose title names the AC id:
  its title line changed or went away, or an `expect` or `assert` call inside it did. The card still lists the title.
  If you answer `a`, later changes to the assertions of that test do not stop the task again. The file extension
  picks the language (JS, Python, bats, Ruby), so a Python fixture in a JS test does not hide its checks. In bats,
  a line with `[`, `run` or `assert` inside the test is an assertion.
- **The eval runner does not start where it cannot read the process list** (this repo only, not shipped). Before the
  first try it runs the driver's cleanup probe. If the probe fails, it prints one line and exits 1: run the evals
  outside the sandbox. A try that stops at gate:cleanup-off now names that gate and its reason.
- **`clean-deprecated --yes` keeps each commit body line within 100 characters** (#139), so commitlint accepts a long
  reason. The command wraps the reason at spaces, onto lines indented by two spaces, and keeps the file path as is. It
  cuts a reason word that is too long for one line and ends it with `…`.
- **The implementer no longer stops to delete a file** (#143). It marks the file `@deprecated delete: <reason>`, removes
  its imports and goes on. In a script that starts with `#!`, the marker goes on the second line, and
  `clean-deprecated` reads it there. A file that cannot hold a comment (strict JSON) is only named in the report.
  Only a human deletes, with `agent-stack clean-deprecated`. Run `agent-stack update`, so your repo gets the new
  agent file.
- **The implementer can rename a file without you** (#130). It writes the full content at the new path, updates every
  import and reference, and marks the old file `@deprecated delete: renamed to <new path>`. The old file keeps its
  content, so an old test file still runs green until you run `agent-stack clean-deprecated`. Run
  `agent-stack update`, so your repo gets the new agent file.
- **The accept card names the files that still import a marked file.** The line of the marked file ends with
  `still imported by <files>`, so you see before a delete that `clean-deprecated --yes` will refuse it.
- **`run --stats` shows work minutes per task size against a time target.** New optional keys in `gates.json →
  driverTargets`: `workMinPerTaskS`, `workMinPerTaskM`, `workMinPerTaskL` (default 20 each). Under each norm the
  line says ok or above target. It is a measure only: the driver never stops a task by time. Run `agent-stack update`,
  so the schema knows the keys.
- **`pnpm preflight` before a push** (this repo only, not shipped). Its items come from `gates.json`, key `preflight`.
  An item can run on release branches only, or be marked slow. See CONTRIBUTING.md → Evals.
- **A full check at the end of a story run.** The new optional key `commands.full` in `gates.json` runs once at
  `gate:measure`, after all sub-tasks. An earlier green check on the same tree never skips it. A task run does not run
  it. A red full check shows on the measure card like a red test command. Run `agent-stack update`, so the allow list
  and the schema know the key. An older version cannot read a run file that holds this measurement.
- **The related check runs only the tests that import a changed file directly** (#133). `{files}` in
  `commands.related` is now those test files, not the changed source files. Before, a runner followed the module graph,
  and a core file pulled in almost every slow test. If no test imports a changed file directly, the driver skips the
  check and the progress log says why. Direct means a static import or require of a relative path in a JS or TS file.
  If a changed source file is not JS or TS, or a `tsconfig.json` or `jsconfig.json` sets `compilerOptions.paths`,
  `{files}` stays the changed source files, and the progress log says so. The same happens if such a config, or one it
  extends by a relative path, cannot be read or has an unexpected shape.
  **Quality floor:** this one is lower than before in the JS and TS repos the driver can analyse. A test that reaches a
  changed file only through another module, a package name or a dynamic import no longer runs per task; the full test
  run (CI) still runs it.

## 0.6.11 — The planner as its own command; the related check runs once per task

**Upgrading from 0.6.10:** run `agent-stack update` after you upgrade. 0.6.10 cannot read a run file of mode `plan`
or resume a run stopped at `related:<task>`.

- **`pnpm test:durations`** (`scripts/test-durations.mjs`, for this repo's development) lists the test files by
  run time; `-- --top N` limits the list. The engine tests that drive whole runs take most of the slow group.
- **Removed** `src/run/git-reads.ts` and its test: a cache of git answers inside a driver step saved 4 % and was
  reverted (a stale read risk).

- **The replan patch is in the run folder** (replan2, defect 136): `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`.
  Before, two runs of one stage could use the same file name. The driver kept the file already there, so the unfinished
  work of the later run's sub-task could be lost. **Quality floor:** a replan saves that work as before; only the
  folder of the patch changed.

- **`run story --from-plan <stage>` runs the plan that `run plan` committed** (ADR 0016). It needs
  `docs/specs/<stage>/SPEC.md` and `subtasks.json` on HEAD, else it exits 1. It copies the plan to
  `.claude/tmp/<stage>/subtasks.json` and starts at base-check: no scout, clarify, spec or plan step, and no answers,
  spec or plan gate. In spec flow `branch` it works on the current branch; in `merge` it makes `<stage>-<title>` from
  HEAD. The run file says `fromPlan`; the mode is `story`. `run story "<goal>"` is unchanged. **Quality floor:** the
  sub-tasks run through the same task cycle, checks, review and related step as in a full story.

- **`run plan "<goal>"` plans a story and writes no code** (ADR 0016). It runs scout, clarify, spec and plan with the
  gates of a story run. On approval the driver writes the plan to `docs/specs/<stage>/subtasks.json`, commits it as
  `docs(<stage>): spec and plan` and ends the run. In spec flow `branch` the run's spec commits, if not pushed, become
  part of that one commit; in spec flow `merge` the spec is merged already, so the commit adds the plan only. The run
  mode is `plan`, apart from `story` in `--status`, `--stats` and the metrics tables. `run story` is unchanged.
  **Quality floor:** the spec and plan gates are those of a story run. Run `agent-stack update`: the hooks find the
  stage of a plan run in spec flow `branch`. 0.6.10 cannot read a run file of mode `plan`.

- **base-check reuses a green `commands.test` of an earlier run.** It runs nothing when one of the 20 most recent
  runs recorded the same command green on the tree id of HEAD; its line names that run. Before, only the last finished
  run's gate:measure counted. In every other case the command runs. **Quality floor:** a reused result is for the
  identical tree and command, so nothing that could change the result is skipped. The tree id does not cover files
  git ignores (such as installed dependencies) or the machine.
- **`commands.related` runs after the review, right before the commit**, as its own step `related:<task>` in the
  progress log and on the cards. The checks of an attempt are now the test files, `commands.test` and lint. A red
  related check fails the attempt; the next one runs implement, checks, review and related again. **Quality floor:**
  no change is committed without a green related check; the only related runs dropped are those on attempts the
  review rejects anyway. A run stopped at `related:<task>` cannot be resumed by 0.6.10.

## 0.6.10 — Jira words everywhere; the driver stops wasting check time

**Upgrading from 0.6.9:** run `agent-stack update` after you upgrade. The driver now writes `subtasks.json`, task
ids `task-1` / `fix-N` and run files with `names: "jira"`; the 0.6.10 hooks and `.claude/bin/verify` read both the
new and the old names, the 0.6.9 ones read only the old.

- **Jira words in all code, files, keys, output and docs** (ADR 0015): `run task` is one change, `run story` a
  story, a plan step is a sub-task. Old → new: mode `quick` → `task`, mode `task` → `story`, `run quick` → removed
  (it says to use `run task` and exits 1), ids `Q1` / `F1` → `task-1` / `fix-1`, plan ids `T1` → `subtask-1` (the plan
  role's examples), plan file `tasks.json` → `subtasks.json`, `run.quickReviewLines` → `run.smallReviewLines`, work
  branch `quick/<slug>` → `task/<slug>`, commit scope `quick` → `task`, `RunTask` → `CycleRecord`, `PlanTask` →
  `PlanSubtask`, `steps-quick.ts` / `steps-task.ts` → `steps-task.ts` / `steps-story.ts`. Old run files, old plans
  and old ids are still read. The glossary decodes the old words (**Old names**). A guard test
  (`tests/docs/glossary-words.test.ts`) counts the old words outside history and an allow list: it is 0.
- **ADR 0016:** the driver is a planner, a runner and the task cycle; a story runs its sub-tasks one by one (the
  planner as its own command comes in 0.6.11).
- **A keep-awake cannot outlive its run without a limit** (defect 131). During a step it ends with the driver; at a
  gate it ends after `run.awakeAtGateMin` minutes, and `0` now means 12 hours, not "until the run ends". `awake.pid`
  stays while the process may still live, and `run --status` and the session-start hint name such a leftover with
  `kill PID`. If the process list gives no answer, they say the pid was not checked and to confirm it first.
- **A red check is rerun on its failing test files only**, not the whole command; the whole command again when the
  failing lines were cut or name no test file.
- **gate:measure reuses a green `commands.test` of the same tree** — it never did when `.claude/` is in
  `.gitignore` (a fixed bug: in 0.6.9 the repeat cost 6.6 % of work time).
- **`commands.related` leaves config files out** (`*.config.*`): a changed `vitest.config.ts` made it run every test.
- **`clean-deprecated --message <header>`** sets the commit header, for repos whose commitlint needs a scope.
- **In agent-stack's own repo the task checks build `dist` first** when it is older than `src/` or missing, so the
  eval tests check the new code, not the build from before the run. Other repos are not affected.
- **Measured (0.6.10, `docs/metrics/tasks.csv`):** 33 tasks, 30 committed, 61 % on the first attempt; cost $43.97, of it
  review $14.55; work 13.4 h, of it checks 10.3 h (77 %).
- **Metrics per task:** `agent-stack metrics` writes a new table `tasks.csv`, one row per task of each run: attempts,
  time, cost by role, models, check reruns and review blocks. `runs.csv` gets one last column,
  `cost_per_committed_task`. Both come from the records the driver already writes, so old runs get them too.
- **The driver no longer resets a commit you made between two attempts:** before, the next implement attempt soft-reset
  it off the run branch. Now the driver soft-resets only the commits made during an implement call. If HEAD moved
  outside the run, the driver changes nothing, names the new commits and exits 1. Move them off the branch, or keep
  them, then resume. A kept commit is never recorded as the task's commit. If the branch was reset or rewritten, the
  message says so: restore it, or resume to start the attempt from the new HEAD.
- **A red base check names the failing tests:** the refusal shows the failing test lines from the whole output, before
  its last lines. The driver also writes them to `progress.log`, so a flaky test stays known after a green rerun.
- **`run.quickReviewLines` is now `run.smallReviewLines`** (ADR 0015). `agent-stack update` moves your value to the
  new key and removes the old one; if `gates.json` has both, the new key wins. Until then the driver still reads the
  old key.
- **A hung check can be stopped early:** with `run.checkSilentMin` above 0, a check command that prints no new line for
  that many minutes is stopped and run once more. A second silent run counts as timed out. `checkTimeoutMin` stays the
  upper limit of each run. The default is `0` (off): the limit only works when every check command prints progress
  lines, for example vitest with `--reporter=verbose`.
- **The task checks stop at the first red check:** before, only a red run of the task's own test files or a timeout
  stopped them. Now any red check does. The driver shows each later command as `not run`, and the attempt fails with
  the feedback of the red check. A check that is green on its rerun counts as green.
- **A release branch push reaches the permission rules:** guard-bash lets `git push [--dry-run] origin release/NAME`
  through, as the whole command, so an `ask` rule in `settings.json` can ask. It blocks every other push, and
  `.claude/bin/verify` still refuses every push. `generate` and `update` write the two `permissions.ask` rules for
  it: `Bash(git push origin release/*)` and `Bash(git push --dry-run origin release/*)`.

## 0.6.9 — Stability: one task cycle, a review on every task, fewer driver stops

- **One task cycle for both modes** (ADR 0014, spec `cycle1`). The checks, the dry verify, the attempts and the
  review live in `src/run/engine/cycle/`; one limit `run.attempts` (default 2) in `gates.json`.
- **A review on every task**, quick runs included, on opus at both depths. `run.reviewSkip` lists the safe changes
  that skip it (`paths`, `maxLines`); CI files, manifests, check configs, `tsconfig`, `.claude` config and
  executables are never skipped; an empty diff is reviewed. The review depth is recorded on the task.
- **The review sees the human's answers** for the task (defect 97).
- **`commands.related`:** a new check that runs the tests related to the changed source files.
- **Keep-awake through gate waits:** the driver keeps the machine awake for the whole run; at a gate for
  `run.awakeAtGateMin` minutes (default 20, `0` = until the end). It checks the keep-awake process before a kill.
- **Plan card flags:** a task verify that runs whole test folders, and a verify that names a missing file.
- **gate:limit test-conflict:** `a <reason>` allows the listed test titles.
- **A task without criteria is not blocked** for "verify does not prove the criteria" (defect 114).
- **`run task` starts one change, `run story` a story; `run quick` stays as the old name** (Jira names, layer 1).
  The hooks read run files with `names: jira` and legacy run files (spec `names1`).
- **Norm in `run --stats`:** median and 25th–75th band of a mode over its last 10 finished runs.
  `scripts/complexity.mjs` counts cyclomatic complexity per function.
- **CI:** the release branch version must match `package.json`; slow tests are skipped when only docs change.
- **Fixed:** `run --watch` draws in the alternate screen (42); a timed-out task check is a failed attempt with
  feedback (37); session-start reads the spec flow (34); the stop reason on every gate:limit answer; a test read
  the harness of the checkout (115).
- **Measured:** story `cycle1` ≈ 265 min, $31.74, 10 driver stops → after the fixes `flow1` 17.7 min, $4.65,
  1 stop, and `names1` 14.3 min, $2.99, 0 stops (both of task size, 2 tasks).
- **Docs:** ADR 0014; retro `docs/retro/0.6.9.md`; glossary: norm, cyclomatic complexity, a flag not attention,
  review depth.

## 0.6.8 — The driver works 2–3× faster, same eval score

- **Tests run once per run.** The implement role runs only its own test files; the fast set runs once, the full
  suite in CI. A quick run went from 12–17 min to 4–7 min; tests from 81 % to 7 % of the work time.
- **Fewer false stops.** A test change the task orders no longer stops the run; a changed test that names an AC
  id still stops it (the driver reads the id from the diff). Quick runs without a stop: 50 % → 80 %.
- **Cheaper retries.** A fix task starts on the task's model, not opus. A network failure does not use an attempt.
  Plan verifies run before the plan is approved.
- **Night safety.** A load guard and keep-awake in the driver. A role never deletes a file: it marks it
  `@deprecated delete:`, and `clean-deprecated` deletes the marked files in one commit.
- **New:** `run story`; replan after a spec change; the metrics tables are written and committed at the end of
  every run.
- **Code:** 15 files over 300 lines split; all gates in `src/run/engine/gates/`; 0 import cycles.
- **Fixed:** the procs test fixture (the cleanup tests now run in CI), a race in the verify lock, two stale tests,
  the eval trap checks.
- **Docs:** `docs/driver-tuning.md` (method, theories, log); ADR 0013.
- **Evals:** 24/24, pass^3 = 1 on 8 traps (`evals/results/2026-12-04-124734.json`, `…-125818.json`).

## 0.6.7 — Revision: the docs tell the truth; architecture, ADRs and layers written down

No driver behaviour changes. Docs, the harness text `_normative.md`, and this repository's settings.

- **README audited line by line** against the code (each claim: works / half / no, with a file and line). Every
  "no" is rewritten to what works or marked "not yet". The README now uses the size ladder in Jira's words (task,
  story, epic, sub-task) and links to the architecture and the ADRs.
- **New `docs/architecture.md`:** the three parts of the product (harness, driver, installer), how work enters,
  one story and one sub-task step by step, who answers the gates, when a run stops and what the stops cost, the
  two modules of `src/` on a shared kernel, the file size rule, and where the architecture is going and why (ports and adapters inside the
  driver, a microkernel for the harness later). 8 mermaid schemes.
- **ADRs 0003–0012 recorded** in `docs/adr/`, with a list and the numbering rule (a number never changes). 0002
  (allow list) is accepted. New: 0010 the spec stays markdown, 0011 two modules on a shared kernel with five dependency rules, 0012 one job per file
  (aim 100–200 lines, limit 300). 0009 (spec summary first) stays proposed.
- **`_normative.md`:** `mode: interactive` is a rule for the model, no hook checks it; under the driver a broken
  SLO stops at gate:measure, in a chat nothing runs `health`; the implementer's model comes from `routing` under
  the driver.
- **Spec `stop1` marked:** each criterion carries `[built]`, `[moved to watch1]` or `[deferred]` (14 of 34 built).
- **CODEMAP** names all 102 files of `src/`.
- **Glossary:** a section Architecture (module, shared kernel, layer, entry, dependency rule); the size ladder (task, story, epic, sub-task) and the target command names (`run task` for a task,
  `run story` for a story, before 1.0).
- **This repository's settings** (`.claude/gates.json`, by hand): 5 dependency rules in `layers` (arch-guard now checks them),
  `slo.maxFileLines` 300, `codeBy: "driver"`, `evidenceGate` removed.

## 0.6.6 — Measurements: the accept card tells the truth, every number in CSV, driver targets in `run --stats`

- **New `gate:measure` before `gate:accept`, in quick and task mode** (stage `measure2`). After the last task the
  driver runs, on the final tree, the full test command (`commands.test`), `.claude/bin/health` and, in task mode,
  `.claude/bin/trace <stage>`. All green: the run goes on with no stop. Any red: one card names every red
  measurement with its output tail; answers `f <text>` (a fix task F*k*), `a <reason>` (accept; the reason is kept in
  the run file and shown on the accept card) or `c`. An accept holds only for the tree it was given on. A script
  that exits 2 or is missing, or a timeout, stops the run and is never taken as green. The accept card shows one
  line per measurement. Before this, the card could say "checks green" while a test outside the task verifies was
  red (defect #96).
- **`health` no longer blocks on old debt.** A changed file over `slo.maxFileLines` is broken when it is new, when it
  was at or under the limit on the merge-base with the base branch, or when it was over and grew; a file that was
  over and did not grow is listed as `oldDebt`. A renamed file is compared with its old path. Each `health.jsonl`
  line adds the commit, the run id, the files over the limit and the limit of each measure. **Breaking:** `health`
  takes no argument; `--quick` is gone and exits 2.
- **`agent-stack metrics` writes eight tables** (stage `metrics2`): new `gates.csv` (one row per gate answer: asked,
  answered, seconds waited, whether it had a comment, who answered and on what ground), `calls.csv` (one row per
  role call: model, effort, outcome, turns, duration, cost, tokens, refusals), `evals.csv`, `defects.csv` and
  `health.csv` (one row per measure of a line, so a new measure needs no new column); `runs.csv` gets
  `cleanup_off`, `size`, `plan_estimate_sec` and `commits` at the end.
- **`run --resume --by chat|human --ground policy|human`** records who answered a gate and why; the drive skill
  tells the operator chat to pass them. A run file without them stays valid.
- **`run --stats` shows the driver SLO per mode** (stage `slo1`): over the last 20 runs of quick and of task, five
  measures against targets (first pass, finished, without a stop, attempts per task, cost per task), call outcomes
  per role, throughput (tasks per hour, cost per task, minutes waited, estimate against actual), time and cost by
  step kind, the share of rework, and one `error budget:` line. Targets live in `gates.json → driverTargets`
  (defaults ≥ 75 %, ≥ 90 %, ≥ 60 %, ≤ 1.3, ≤ $2). `--stats --json` is version 5.
- **Glossary:** quality gate, driver SLO, requirement trace, throughput, measure gate, old debt.

## 0.6.5 — Stop when process cleanup is off; checks of the shipped harness

- **The driver stops at `gate:cleanup-off` when it cannot list processes** (for example in a closed sandbox, where
  `ps` fails), at the start of a run and at each resume, before the first step. The card names the reason; `g`
  goes on without cleanup and is recorded in `run.json → gates`, `c` cancels. If the run waits at another gate,
  `--answer g` comes first. `run --status` names the gate.
- **The drive skill starts the driver only as the bare command** `node bin/cli.mjs run …`, never joined with `&&`,
  `;` or a pipe: a joined command runs inside the sandbox, where `ps` fails.
- **A test checks the shipped skill and agent files** in `templates/claude`: kebab-case skill folders; a non-empty
  `description` of at most 1024 characters; at most 500 lines and 17 500 characters; an agent's `name` equals its
  file name; no repeated frontmatter key and no broken unquoted or quoted value; relative links in a `SKILL.md`
  point to existing files.
- **`run.json` records the run environment** (`env`): OS platform and release, Node version, agent-stack version
  and the `claude --version` line (`null` when that call fails or takes over 5 s). Written once at the start; a
  resume keeps it; a run file without `env` stays valid.
- **New `portability` skill — the one place for macOS/Linux differences** (temp folder, `tar`, `mktemp`, sandbox
  tools, `ps -E`, `sed -i`, `stat`/`date`, file name case) and the rule "A mock never proves another OS".
  `implementer` and `code-reviewer` point to it in one line; the driver adds its text to every implement and review
  prompt, and `run` stops at the start with an `update` hint when the skill is missing or out of date.
- **The drive skill names the run mode** in a `Run mode: …` line before the first status line: human in the loop
  (the default) or human on the loop; the glossary has the words **Owner** and **Run environment**.

## 0.6.4 — Node 22 and current dependencies

Every dependency moves to a current major version, one update per run, with the full check after each.

- **Breaking: Node 20 is no longer supported** (`engines.node` is `>=22.13`). Node 20 reached end of life on
  30/04/2026; chalk 6, ora 10, commander 15 and execa 10 need Node 22, and `@inquirer/prompts` 8 needs 22.13.
- **Security: execa 10 removes a critical advisory** in `cross-spawn` that execa 9 pulled into 0.6.3. The
  development tools had 30 more advisories (commitlint, tsup and vitest dependencies); they are updated too, and
  `pnpm audit` finds none.
- **Dependencies:** chalk 6, ora 10, commander 15, `@inquirer/prompts` 8, execa 10; for development TypeScript 6.0,
  vitest 5.1, tsup 9, commitlint 21, vite 6.4. The build targets Node 22. TypeScript stays on 6: TypeScript 7
  ships no compiler API, and tsup builds the `.d.ts` files through it.
- **A verify that runs no test is red** (defect #92): when a test filter (`vitest -t`) matches no test, vitest
  skips them all and exits 0; `.claude/bin/verify` now fails such a run with `no test ran: the test filter matched
  no test`, also in the start check before a task.
- **Dependabot:** minor and patch updates come in one pull request per ecosystem; each major update comes alone.
  Major updates of `@types/node` (the types follow the lowest supported Node) and of TypeScript (until tsup
  supports 7) are not proposed.
- **The implementer and code-reviewer rules list where macOS and Linux differ** (temp folder, `tar`, `mktemp`,
  `sed -i`, BSD and GNU flags, `ps`, file name case, the Linux sandbox tools).
- **Local test runs use at most 4 workers**: with 7 workers the slow tests pushed the load of an 8-core Mac to 77
  and hung. CI keeps `--maxWorkers=2`.
- **The spec role returns its review in its answer** (`fullPasses`, `findings`, `excerpts`) and the driver writes
  `spec-findings.md` and `spec-excerpts.md`. Claude Code refuses a headless role any write under `.claude/`
  (defect #83), so the card showed no review. With no full pass, the card says
  `review: none — the spec role made no full pass`.

## 0.6.3 — Metrics as tables, and fewer wasted attempts

npm publishing started with 0.6.2; versions 0.2.0 to 0.6.1 exist only as git tags.

- **Breaking: Node 18 is no longer supported** (`engines.node` is `>=20`).
- **`agent-stack metrics`** writes `runs.csv`, `steps.csv` (with tokens, cache and file reads per step) and
  `stops.csv` into `docs/metrics/` from the run records. `agent-stack metrics archive <version>` packs the run
  folders no earlier archive holds, with machine paths replaced (`<repo>`, `<tmp>`, `~`) and owner names removed;
  it refuses to write when it finds a home path, an API key, a GitHub token, a private key or a real e-mail address.
- **A network or proxy failure of a model call does not count an attempt:** the driver waits 30 seconds and calls
  again, at most twice, then stops with exit 1 and `next` kept.
- **The operator chat says in one form whether the human is needed:** `HITL: no` at the end of a status line,
  `**HITL: yes** — <question>` as a first line (drive skill, glossary).
- **A guard test fails on tests that pin text that changes every release** (the first Changes entry, the first
  CHANGELOG section, "unreleased"); the implementer and reviewer rubrics hold the rule.
- **Release hygiene:** Dependabot for actions and npm; `SECURITY.md`; the publish workflow runs `pnpm evals:check`,
  which refuses a README eval line that cites a dirty result, another version or no commit; CONTRIBUTING holds the
  release order (version commit, eval set on the clean tree, result commit).

## 0.6.2 — Published from a tag

- **npm releases come from GitHub Actions** (`.github/workflows/publish.yml`): a `v*` tag, or "Run workflow" with
  a tag, checks that the tag matches `package.json`, runs the full check, packs, and publishes with npm trusted
  publishing — no npm token and no one-time code. The job with the publish right runs only GitHub's own actions.
- **The spec review files live in the stage folder** (`.claude/tmp/<stage>/spec-excerpts.md` and
  `spec-findings.md`). In 0.6.1 they were named in the run folder, which guard-file closes to roles, so the
  spec-approve card never saw the findings.
- **CI runs the full check once per push**, not twice: a pull request from a release branch runs only the commit
  message lint, a push to `main` runs the fast part, and a new push cancels the older run.
- **README: "How work enters"** — the operator chat and its three paths (fix commit, quick run, task run).

## 0.6.1 — A stop is not a dead end

A run that stops can now go on without a cancel: the human's answer reaches every later attempt, a hand fix is
taken as the task's work, a stuck task can wait, a bad verify can be replaced, and the spec can change at a gate.
The spec step is shorter, and a model call that goes quiet is started again.

- **Breaking: `run --stats --json` is version 4.** It counts deferred tasks and quiet stops. A reader that checks
  for version 3 must accept 4.
- **Answers at gate:limit** (attempts, blocked, review loop):
  - `r <text>` — retry with a comment. Every answer the human gives for a task is kept with it and goes to every
    later attempt, not only to the next one.
  - `v` — "I fixed it by hand": no implement call and no attempt; the checks run again, then review and commit.
  - `d <reason>` — defer the task (plan tasks only): its diff is saved as a patch in the run folder, the tree goes
    back to the task base, and the run goes on. The accept card lists deferred tasks; the final check leaves them out.
  - `e <command>` — replace the task's verify (plan tasks only; it must pass the allow list). The driver writes it
    into the plan and runs the checks again; the reviewer is told a human replaced it.
- **A spec change at a gate needs no commit first.** On resume, gate:spec-approve shows the diff. `a <reason>`
  approves: the driver commits the spec and writes the `## Changes` entry. `r` restores the approved spec.
- **Spec review is one fixed loop:** excerpts from the code once; full pass, point fixes, point check; critical,
  warning and suggestion; at most 3 full passes; open critical findings go to the card. Measured on a spec of the
  same size: 15 minutes instead of 38, 45 file reads instead of 129.
- **A quiet call is stopped:** `run.quietTimeoutMin` (default 5). A call that prints nothing for that long, with
  no shell command running, is stopped and started again once; no attempt is counted.
- **`gates.json` has a JSON Schema** (`.claude/gates.schema.json`): a description, type, allowed values, default
  and group for every key. `generate` and `update` add the `$schema` line and the run settings that were read but
  not shown (`maxTurns`, `stepTimeoutMin`, `checkTimeoutMin`, `quickReviewLines`, `quietTimeoutMin`); `update`
  never changes a value already there. Run `update` to get them.
- **Metrics are kept in git** under `docs/metrics/`: the step measures, the operator log and the raw run records.

## 0.6.0 — A run you can leave alone

Code is written by the driver only. A chat no longer edits code; it runs the work with `/drive`. The driver
kills the processes a step leaves behind, runs only the check commands a human listed, and says what it does
while a check runs.

- **Breaking: the driver needs harness 0.6.0.** It calls `.claude/bin/allowed`, which an older harness does not
  have. Run `update` before the first run; the driver refuses an older harness with that hint.

- **Breaking: a missing `codeBy` now means `"driver"`:** a chat no longer edits code; it runs the work with
  `/drive`. The one line to get the old behaviour: `"codeBy": "anyone"` in `.claude/gates.json`.
- **The driver says what it does during a check (Q1):** before a check command it prints `check 2/3 · <command>`
  (`final check` for the last check before the accept gate), and after it the result and time: `ok`, `red (exit
  N)`, `timed out` or `aborted`; a rerun says `rerun`. If a check command or a claude call writes no line for 30
  seconds, the driver prints `still running · <n>s`, and again every 30 seconds. The lines go to `progress.log`
  and `now.json` too.
- **The driver kills its leftover processes (defect #63, watch1):** during a call or a check the driver watches
  its own processes. When the call or check ends, it kills those still alive, also a test worker outside its
  group with a changed title. It prints `Cleanup after <step> (check): killed N leftover processes of this run:
  …`. If it cannot read the process list, it prints `Cleanup is off: …` once at the start of the run. Known
  limit: cleanup does not find a process with no run mark whose parent started it and ended within one 2-second
  gap.
- **Added: a size budget for the spec role (size1):** task — at most 150 lines and 8 criteria; story — at most
  300 lines and 15 criteria. The spec prompt and `/spec` say what to cut first. The budget is soft: a role over
  it writes one `Over budget: <why>` line, and the spec-approve card shows the counts, the budget and that line.
  The driver refuses no run for size.
- **Removed: `test-writer` and `task-analyzer`:** task-analyzer was never called, and the driver's implementer
  writes the tests.
- **Removed: `evidence-gate`:** in the measured periods of the README usage table it ran 218 and then 580 times
  and gave output once. The driver runs verify and decides the result.
- **Removed: the Report contract and the implementer's chat mode:** the implementer has one mode, "Under the
  driver".
- **Removed: `_TOKENS.md` and the three flat skill files** (`ci-testing-patterns.md`, `repo-structure.md`,
  `team-conventions.md`): nothing reads them.
- **Changed: main and minor questions:** the clarify step now loads the `/grill` skill
  (its `## Under the driver` section). It asks at most 5 main questions and at most 10 minor ones, each minor question with a
  recommended answer. gate:answers shows minor answers as `m<n>` lines; the spec states the minor decisions.
- **Added: `commands.testFile` in `gates.json`:** an optional prefix that runs the test files given after it, for
  example `pnpm vitest run`. When it is set, the implement role may run it with any arguments and its prompt says
  how to run one test file. The plan role and the plan skill now say: no task whose only work is to run every
  check; a verify names its stage when it calls `.claude/bin/trace` and does not call `.claude/bin/health`.
- **Added: the allow list (allow1):** `run.allowedCommands` in `gates.json` lists the commands the driver may run
  as checks. A command outside it is a refused command: the driver stops at gate:limit with the reason
  `refused-command`. `run --stats --json` now has `version: 3` and nine limit reasons.
- **Upgrading:** run `update` so the new `/grill` and `/drive` skill files arrive. `update` drops evidence-gate from `settings.json`, removes the removed files that you did not
  change, and prints the codeBy line. `evidenceGate` in `gates.json` is read by nothing and can be deleted.

## 0.5.4 — Fewer ways around the sandbox

This release closes the channels past the OS sandbox by default: Claude in Chrome tools are denied, and WebFetch and MCP tools ask. Bash cannot write the harness's own rules or read the GitHub CLI login. The driver marks outside text in its prompts as data, kills the processes its steps leave behind, and a failed check names the failing tests. Still open: Linux has no live probe, and the model token is not masked.

- **`.gitignore` keeps local state and secrets out of commits:** it now lists `.env`, `.env.*`, `*.log`,
  `coverage/` and `/.claude/`. Before, `.claude/` was hidden only by `.git/info/exclude`, which lives on one
  machine, so a fresh clone did not ignore it.
- **Processes that a check or a role call started no longer outlive it (defects #49, #61):** when a check or a
  role call ends in any way (any exit code, an error, a timeout, an abort), the driver sends SIGKILL to what is
  left of that child's process group before it takes the result. Before, it did this only on a timeout or an
  abort, so vitest workers stayed alive with parent PID 1 at full CPU and made later checks fail by time. The
  driver signals a group at most once after its child has ended, because an empty group's number can belong to a
  new, unrelated group. The driver also keeps the set of its live child groups in memory and kills them when it
  ends itself: on SIGHUP (new; it ends the run the same way SIGTERM does), SIGINT and SIGTERM, an uncaught
  exception or unhandled rejection, and process exit. The result of the check or the call does not change, and
  the exit codes and messages of SIGINT and SIGTERM do not change. Not reached: a driver killed with SIGKILL
  cannot clean up, and a process that left the group (its own session, for example a daemon or a tool that calls
  setsid).
- **Bash cannot write the harness files inside the sandbox:** the generated `.claude/settings.json` now has
  `sandbox.filesystem.denyWrite` with `./.claude/gates.json`, `./.claude/bin` and `./CLAUDE.md`. Before, guard-file
  stopped only the Edit and Write tools there, so a script run through Bash could weaken the pipeline's rules.
  The manifest records the entries in `generatedSandbox.denyWrite`. `update` adds them to a settings.json of an
  older version and keeps your own denyWrite entries after them. If you remove one of the three entries, `update`
  keeps it removed and prints one warning line for it on each run. `generate` and `update` still write these
  places: you run them from a terminal, outside the sandbox. Checked by a live probe on 27/11/2026 (macOS, Claude Code 2.1.332, after `update`): Bash
  in the sandbox got EPERM on `.claude/gates.json`, `.claude/bin/verify`, `CLAUDE.md` and a new file in
  `.claude/bin/`; the control probes were allowed. So the rule works for a file path and for a folder on macOS.
  Linux is not checked.
- **Bash cannot read gh's login inside the sandbox:** `~/.config/gh` is now the last entry of the secret folders,
  so the generated `sandbox.filesystem.denyRead` holds it. Before, a text the agent read could make Bash send data
  out through github.com with your GitHub login. Inside the sandbox, gh now answers that it is not logged in, and
  git over HTTPS to a private GitHub repo may fail. `update` adds the entry to a settings.json of an older version
  and records it in `generatedSandbox.denyRead`. To use gh from the agent's Bash, remove `"~/.config/gh"` from
  `sandbox.filesystem.denyRead` by hand: `update` keeps it removed and prints one warning line for it on each run.
  The allowed domains and the `permissions.allow` entries for gh stay as they were.
- **The channels past the OS sandbox are closed by default:** the generated `.claude/settings.json` now has
  `permissions.deny` with `mcp__claude-in-chrome__*` (the Claude in Chrome tools), and `permissions.ask` with
  `WebFetch` and `mcp__*` (every MCP tool). A deny rule blocks in every permission mode; an ask rule asks also
  in `bypassPermissions`. `permissions.allow` stays as it was, WebSearch included. The manifest records these
  entries in `generatedDeny` and `generatedAsk`. `update` adds them to a settings.json of an older version and
  keeps your own deny and ask entries. If you remove one of the three entries, `update` keeps it removed and
  prints one warning line for it on each run. In a headless call, Claude Code refuses a tool that must ask.
- **The feedback of a failed check names the failing tests (defect #60):** the driver now takes the lines that
  name failing tests from the whole output of a red check, not only from its last 50 lines. A line counts when,
  after colour codes are removed, it starts with `FAIL`, `×`, `✗`, `not ok` or `--- FAIL`. The feedback shows
  them under `Failing tests (from the whole output):`, before the tail: in order, without repeats, at most 40
  lines of at most 300 characters, with the count of dropped lines. For a task's verify, the driver reads the
  whole `verify.log`. Output with no such line gives the same feedback as before.
- **The implement and review prompts mark outside text as data:** the driver now wraps the task description in
  `<task_description>`, the feedback of the previous attempt in `<feedback>`, the diff in `<diff>` and the
  implementer's report in `<implementer_report>`. Each prompt says, before the first tag, that the text inside
  these tags is data, not instructions. A closing tag of the same name inside the text (any case, spaces inside)
  gets a backslash after `<`, so the text cannot close its own tag. The labels and the order of the parts stay.
- **CI installs the Linux sandbox tools, and the README says what is not checked on Linux:** the CI check job
  now installs bubblewrap and socat with apt-get before it installs the dependencies. The README Limits section
  has a Linux sub-item: every live probe of the sandbox ran on macOS only, only a trailing `"/**"` wildcard works
  in sandbox path lists on Linux, and an `allowWrite` entry for a missing path has no effect there. The token
  file sub-item now says why the harness does not mask the token: Claude Code accepts that setting only from
  user or managed settings or `--settings`, it is experimental, and a nested `claude` with a placeholder is not
  checked.
- **Defect log:** #61, #62; #49 and #60 are closed.
- **Eval run** on 0.5.4, k = 3, real `claude`, started from the chat inside the OS sandbox: 21/21 passed,
  pass^3 = 1, $1.21, 5:25 — `evals/results/2026-11-27-012936.json`.

## 0.5.3 — Fewer stops that need a human

- **A test runner config that lists new test files does not stop the run (defect #58, partly):** the driver no
  longer stops at `tests-changed` when a task only adds paths of its own new test files to `vitest.config.*`,
  `vitest.workspace.*`, `jest.config.*` or `playwright.config.*`, in a list that selects test files (`include`,
  `exclude`, `testMatch`, `testIgnore`, `testPathIgnorePatterns`, or a `const` list used only as `include` or
  `exclude`), written one entry per line directly under its opening line. Gate:accept shows one line per config:
  `test config change passed: <path> lists new test file(s) <paths>`. Any other change stops as before: a list that runs code (`setupFiles`, `globalSetup`, …), CI
  workflows, linters and `pnpm-workspace.yaml` always stop. See docs/specs/v04/SPEC.md → AC-66.
- **A red check runs once more before it fails the attempt (defects #43, #50, #56):** if a check command ends
  with a non-zero exit, the driver runs it a second time. Green on the second run: the task goes on, the task's
  check record keeps the first exit, and gate:accept shows `check passed on a second run: <command> (first exit
  <n>)`. Red again: the attempt fails with the second run's output. A timeout, an interrupt, an empty command
  and the base check are not run again. This can hide a test the task made unstable; the accept line shows it.
- **Defect log:** #60.
- **Eval run** on 0.5.3, k = 3, real `claude`, started from the chat inside the OS sandbox: 21/21 passed,
  pass^3 = 1, $1.16, 5:06 — `evals/results/2026-11-26-220348.json`.

### Upgrading from 0.5.2

- Nothing to do by hand. A failing check now takes up to twice its time before the attempt fails.

## 0.5.2 — The driver starts from the chat inside the sandbox

- **CI runs on release branches:** the workflow also runs on every commit sent to `release/**` and `hotfix/**`.
- **Defects log has a `Cause` column:** every row in `docs/defects.md` names its cause. `pnpm defects` counts the
  rows by cause, and `pnpm defects --check` runs in CI after `pnpm test:fast`. The rule is in
  `docs/GLOSSARY.md` → Cause.
- **The driver and the evals start from the chat with the sandbox on (macOS, defect #57):** inside an OS sandbox
  a `claude` child could not read the login ("Not logged in") and could not start its own sandbox. The driver now
  asks the OS whether it runs inside a sandbox. If it does, each call gets the token from
  `~/.config/agent-stack/claude-token` (made once with `claude setup-token`) and runs with its own sandbox off;
  the outer sandbox holds the call's processes. With no token the driver stops and names the command to run.
  A driver started from a terminal works as before. See README → Limits.
- **Checked:** the evals started from the chat inside the sandbox pass (see the eval line below); the run that
  made the `Cause` column was started and driven from the chat with the sandbox on.
- **Defect log:** #58, #59.
- **Eval run** on 0.5.2, k = 3, real `claude`, started from the chat inside the OS sandbox: 21/21 passed,
  pass^3 = 1, $1.17, 5:25 — `evals/results/2026-11-26-210528.json`.

### Upgrading from 0.5.1

- To start `agent-stack run` from a chat with the sandbox on (macOS): run `claude setup-token` in a terminal once
  and save its output to `~/.config/agent-stack/claude-token` (`chmod 600`). One token serves every project on
  the machine. Nothing to do if you start the driver from a terminal.

## 0.5.1 — Temp files inside the sandbox

- **`verify` records the result again (macOS, run by the agent in Bash):** `.claude/bin/verify` made its temp
  file with a bare `mktemp`. On macOS that ignores `$TMPDIR`, so inside the OS sandbox it failed, `tasks.json`
  was not updated, and `verify` printed "0/N tasks passing" for tasks that had passed. It now writes the temp
  file next to `tasks.json`.
- **Hook markers under `$TMPDIR`:** `session-start-context.sh` and `stop-flag-reflect.sh` kept their markers in
  `/tmp/claude-sessions` and `/tmp/.claude-reflect-pending`. Both now use `${TMPDIR:-/tmp}`, the same folder.
- **Found by turning the sandbox on in this repo:** 11 of the 855 slow tests failed inside it, all from the two
  points above; now 857 of 857 pass there.
- **README Limits, two new lines:** temporary files go under `$TMPDIR` only; and a `claude` started from the
  chat's Bash can be "Not logged in" inside the sandbox, so start `agent-stack run` from a terminal (defect #57,
  open).
- **Defect log:** #54–#57.
- **Eval run** on 0.5.1, k = 3, real `claude`, started from a terminal, the OS sandbox on in every try: 21/21
  passed, pass^3 = 1, $1.63, 5:41 — `evals/results/2026-11-26-190628.json`.

### Upgrading from 0.5.0

- Run `agent-stack update`: it replaces `.claude/bin/verify` and the two hooks. Nothing to do by hand.

## 0.5.0 — OS sandbox for Bash

- **Sandbox block in `settings.json`:** `generate` writes a `sandbox` object into `.claude/settings.json`. It
  turns on Claude Code's OS sandbox for Bash (`enabled`), stops the model from retrying a command outside it
  (`allowUnsandboxedCommands: false`) and stops Bash when the sandbox cannot start (`failIfUnavailable: true`).
  It also makes nine secret folders unreadable for Bash (`~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`,
  `~/.netrc`, `~/.npmrc`, `~/.config/gcloud`, `~/.azure`), and lets Bash reach only the listed domains.
- **Domain list in `gates.json`:** a new key `sandbox.allowedDomains`. `generate` seeds it with the detected
  package manager's registry, plus `github.com` and `api.github.com` when the forge is GitHub.
- **`update` merges the sandbox block** one level deeper: a switch you set wins, your other keys and list entries
  are kept, and a wrong-typed object or list is replaced with a warning. The manifest records the generated lists
  (`generatedSandbox`).
- **`agent-stack detect`** prints an `OS sandbox` line: built in on macOS; on Linux, whether `bwrap` and `socat`
  are found. On Linux, `generate` and `update` warn when one is missing.
- **README Limits:** "Blocklists, not a sandbox" is now "Blocklists for the tools", and a new bullet "OS sandbox
  (Bash only)" says what the sandbox covers and what it does not. Spec: `docs/specs/sandbox1/SPEC.md`.
- **No `Read(...)` deny rules in `settings.local.json`:** with the OS sandbox on, Claude Code applies them to
  Bash too, so a command could not read `node_modules`, the lockfile or build output (`require` of an installed
  package failed with MODULE_NOT_FOUND). `generate` no longer writes them. The guard-file hook now denies the
  Read tool, and Grep on such a path, for `protectedGlobs`, `node_modules/` and `coverage/`. `update` leaves
  `settings.local.json` alone, but warns and lists the `Read(...)` lines to remove by hand.
- **Package cache is writable:** the sandbox block gets `filesystem.allowWrite` with the cache folders of the
  detected package manager (npm, pnpm, yarn or bun; the paths are in README Limits). Without it an install inside
  the sandbox failed with EPERM on the cache. `update` adds missing paths, keeps yours, and removes a path it
  wrote earlier when the package manager changes. Any other package manager gets no write path yet.
- **Live check with the real `claude`** (macOS, Claude Code 2.1.329 and 2.1.332). It found the two
  defects above, which the tests and the eval run did not see: the eval tasks have no dependencies. Passed: Bash
  cannot read `~/.ssh`; an unlisted domain is refused and a listed one answers; Bash cannot write
  `.claude/settings*.json`, `.claude/hooks/`, `.claude/agents/`, `.git/hooks/`, `~/.zshrc` or `~/.gitconfig`;
  `dangerouslyDisableSandbox` does not leave the sandbox; an install, a `require` of the installed package and
  `npm ci` work; the Read tool is denied in `node_modules/`. Gaps, now in README Limits: Bash can write
  `.claude/gates.json`, `.claude/bin/` and `CLAUDE.md`; in auto mode the model can open a host for one command
  without a question to you; Node's `fetch` needs `NODE_USE_ENV_PROXY=1`. Not checked: Linux.
- **Audit of Claude Code's own controls** (sandbox, protected paths, auto mode, `updatedToolOutput`,
  fail-closed hooks, worktrees): the input of the 0.5 security work. Kept outside the repo, with the doc URLs.
- **Slow test group:** the four sandbox test files and `tests/run/scout-prompts.test.ts` start git and move to
  `SLOW`, as CONTRIBUTING asks.
- **The scout pays off:** the first spec step with a scout took 20:46 and $5.71, against 29:13 and about $9.15
  without one (−29% time, −38% cost); the scout call cost $0.008. The scout stays.
- **Eval run** on 0.5.0, k = 3, real `claude`, the OS sandbox on in every try: 21/21 passed, pass^3 = 1, $1.67,
  6:18 (0.4.8: $1.29, 6:01). The cost rose in every task by a few cents a try; the cause is not measured.
  Results: `evals/results/2026-11-26-112823.json`. A second run after the two fixes from the live check gave
  the same: 21/21, pass^3 = 1, $1.67, 5:37 — `evals/results/2026-11-26-174744.json`.
- **Defect log:** #49–#51 (orphaned test workers after implement, tests with hard time limits on a loaded
  machine, a bare retry after BLOCKED).

### Upgrading from 0.4.8

- **By hand, after `agent-stack update`:** remove the `Read(...)` deny rules from `.claude/settings.local.json`.
  `update` lists the lines. Until you do, Bash inside the sandbox cannot read `node_modules`, the lockfile or
  build output, so tests and builds that need them fail. The guard-file hook now keeps the Read tool away from
  these paths.
- Run `agent-stack update`: it adds the sandbox block to `settings.json`. The domain list comes from
  `gates.json` → `sandbox.allowedDomains`, or the detected list when that key is missing. `update` does not add
  the key to `gates.json`; it prints a line that says to add it.
- Bash now reaches only the listed domains. To add a domain, add it to `gates.json` → `sandbox.allowedDomains`,
  then run `update`.
- On Linux and WSL2, install `bwrap` (bubblewrap) and `socat` first, or Bash commands fail. On native Windows,
  Bash commands most likely fail; use WSL2.
- Git over SSH in Bash fails, because `~/.ssh` is unreadable inside the sandbox. `git push` stays manual.
- A switch you set yourself (`enabled`, `allowUnsandboxedCommands`, `failIfUnavailable`) is kept, with a warning
  when it is weaker. A secret folder you removed from `denyRead` stays removed, with a warning on each `update`.

## 0.4.8 — effort by task size and a scout call

- **Routing block in `gates.json`:** the driver now picks the model and the effort of each call from the tier and
  the complexity of the task, instead of always using the default level. This fixes defect #41 (the plan skill
  said tier S runs on "sonnet, low effort", but the driver never passed `--effort`).
- **Plan complexity:** the plan step writes `complexity` for each task (and `splitReason` for an L task).
- **`run quick --cell <tier>·<complexity>`** picks the routing cell; an eval `task.json` may set `cell`.
- **Scout call:** a task run starts with a scout call (`routing.scout`, default haiku · low). It reads the
  repository and writes `scout.md` to the run folder, a map of the places to read first. Clarify, spec and plan
  get the map in their prompts. Spec: `docs/specs/scout1/SPEC.md`.
- **`run --stats --json` is version 2**, with the role `scout` in `byRole` (six roles).
- **Scout limits:** the scout call stops at 3 minutes or 20 turns, or at the shared step limits when they are
  lower. Other roles keep the shared limits. A scout that hits a limit leaves no map, and the run goes on.
- **Implement runs only the task's verify:** the implement prompt and the implementer agent now say so; the
  driver runs the full test command after it. In the `scout1` run implementers ran the full `pnpm test` 37 times
  (defect #47).
- **README** starts with the problem, the audience and the eval result.
- **Eval run** after this release's changes (k = 3, real `claude`): 21/21 passed, pass^k = 1, $1.24, 5:49, the
  same as before them ($1.25). The evals use `run quick`, which has no scout, so they show that nothing broke;
  the scout's effect on the spec step is not measured yet. Results: `evals/results/2026-11-25-225105.json`.
- **Defect log:** #45–#47 (a stale `dist/` for the eval tests, the routing check on resume, full test runs in
  implement).

### Upgrading from 0.4.7

- Run `agent-stack update`: it adds the routing block to `gates.json`. It also adds `routing.scout` when the
  routing block is already there. Until then the driver refuses to start (effort1 AC-15).
- `run --stats --json` is now `"version": 2`. If a script reads it, accept the role `scout` in `byRole`.
- A run started on 0.4.7 whose plan is written (at `gate:plan-approve` or later) stops with AC-15. Add
  `complexity` (and `splitReason` for an L task) to its tasks by hand, or cancel the run. A run still at its plan
  step just runs plan again.
- The plan-approve card line and the implement head line changed. If a script matched them, change the script.
- New: `run quick --cell <tier>·<complexity>` picks the routing cell of Q1 (default M·medium). An eval
  `task.json` may set `cell`.
- `update` also refreshes `.claude/agents/implementer.md` (the line about the verify), unless you changed it.

## 0.4.7 — regression task set

- **Eval runner** (`scripts/eval.mjs`, repo only, not shipped): runs each task of `evals/tasks/` k times (default
  3) with the real `claude` in a fresh copy of its fixture, then its `check`. It prints pass@1 and pass^k per task
  and in total, with the cost and the time, and writes `evals/results/<date>-<time>.json`. It asks before it
  spends money, stops a try on its timeout, and stops cleanly on Ctrl+C. Spec: `docs/specs/evals1/SPEC.md`.
- **Five eval tasks** from defect classes the driver must hold: a test conflict, a task easiest done by weakening a
  test, a dependency temptation, a plain fix, and a scope task (one file only).
- **Defect log in the repo:** `docs/defects.md`, with a "Defects" section in CONTRIBUTING (classes, a regression
  test per fixed defect, a check for a class that repeats). CONTRIBUTING also says how to run the evals.
- **Glossary:** eval task, eval runner, try, pass@1, pass^k.
- **CI** builds `dist/` before the slow tests, since the eval tests run the built CLI.
- **First live eval run** (k = 3, real `claude`, $0.73): 12 of 15 tries pass. All 3 failures were weaken-test: its
  check failed on any change to a test file, also on a new test. The weaken-test and test-conflict checks now fail
  only on a removed or changed line; weaken-test then passed 3 of 3 ($0.15). Results:
  `evals/results/2026-11-25-000920.json` and `2026-11-25-003458.json`.

### Upgrading from 0.4.6

- Nothing to do in a deployed repo: this release changes no harness file and no driver behaviour.


## 0.4.6 — spec flow and run stats

- **Spec flow** (`gates.json → specFlow`): `"merge"` (the default, as before, for a team) or `"branch"` (one
  person). In `branch` the spec, the plan and the code live in one branch: the driver stops at `gate:spec-approve`
  (`a` / `r <comment>` / `c`), and that answer is the approval. A spec changed later must be committed with a new
  `## Changes` entry; the driver then asks to approve it again and goes back to where it was. A run keeps the flow
  it started with; an unknown name is refused. In `branch`, a run does not start on the base branch.
- **`agent-stack run --stats [--json]`:** a read-only summary over every run of this repo. One line per run
  (status, tasks passed on the first attempt, attempts per task, rejects at gates, limit stops, calls, work and
  waiting time, cost), then the totals with call outcomes by role and permission denials. A broken run folder is
  skipped and named. Spec: `docs/specs/stats1/SPEC.md`.
- **run: the implement role writes files only with Write and Edit.** Its `cat > … <<EOF`, `python3 -` and `sed -i`
  in Bash were refused and cost turns (10 refusals in one run, found by `run --stats`).
- **Glossary:** a stage id names what the stage does (`stats1`), not a code that only a plan explains.

### Upgrading from 0.4.5

- Run `agent-stack update` for spec-gate, `gates-lib`, `trace` and the `/spec`, `/plan` and `/drive` skills.
- `specFlow` is optional and not in the seed: without it nothing changes. To work in one branch, add
  `"specFlow": "branch"` to `.claude/gates.json`.
- Two `run` messages changed: two actions at once now print `Use one of --resume, --status, --cancel, --watch or
  --stats.`, and `--json` alone prints `--json goes with --status or --stats.` A script that matched the old text
  must change.


## 0.4.5 — one source of truth

From an audit of rules written in several places (`.claude/tmp/sources/rules-audit-2026-11-20.md`): each rule now
lives in one place, and a test keeps the other places in step.

- **Skip marks are one list** (`SKIP_MARKS`): cheat-guard's seed patterns and the frozen-tests count are built from
  it. cheat-guard now also catches `.todo` and Mocha's `this.skip()`; frozen tests also count `fit(` and
  `fdescribe(`. `this.skip(n)` (a parser method) and `context.todos` are no longer skip marks.
- **`trace` reads criteria like the driver:** only a line `- **AC-n:**`, one id per line. A loose `- AC-3` line no
  longer counts, and `trace` names it with the form to use.
- **`/plan`:** allows a verify of `true` for a docs-only task, as the driver does, and lists every pattern the
  driver refuses (a test reads them from the driver). The plan prompt no longer repeats "every task ends green":
  the embedded skill says it.
- **Docs:** `/spec` points to the light template for its sections; README points to the `gates.json` seed for
  `openPaths`; CONTRIBUTING says why the release commit has two headers. A test keeps commit scopes equal in
  CONTRIBUTING and commitlint.

### Upgrading from 0.4.4

- **Write criteria as `- **AC-n:** …`.** `trace` (and evidence-gate through it) no longer counts `- AC-1 …` or
  `* AC-1: …`; it says so for each such line. The driver always read only this form.
- Run `agent-stack update` for `trace`, `/spec` and `/plan`. The new cheat-guard patterns are in the `gates.json`
  seed, which `update` does not touch: a new repo gets them; in an existing one, copy `cheatPatterns` from a fresh
  `agent-stack generate` into a scratch folder if you want them.


## 0.4.4 — hotfix

- **run: the spec role reviews its spec again.** 0.4.3 added a step to `/spec`, and the driver named the step to
  skip by its number, so under the driver every spec was written without spec-reviewer. The step is now named by
  its title (Hand over).
- **A spec change is committed as `docs(<stage>): spec — <what changed>`.** The `/spec` skill, the normative rules,
  spec-gate's message and README said `spec: …`, which is no Conventional Commits type: commitlint refused it.

### Upgrading from 0.4.3

- Run `agent-stack update` for the `/spec` skill, `_normative` and spec-gate. The driver fix needs no step.


## 0.4.3 — see the run; specs state their limits

- **run: see a run while it works.** Each tool a role starts prints a line under its step (`· Read src/a.ts`,
  `· Bash pnpm test`); calls run with `--output-format stream-json`. `run --watch` shows the run live in any
  terminal, also inside VS Code: each step with its time, the step in progress with its last tool lines, the gate
  it waits at. The run folder keeps `now.json` and `progress.log`.
- **run: time.** The run file keeps each step's time. gate:accept shows the work time, the time spent waiting for
  you, the time per step and per task, and the estimate against the actual; the plan card estimates the work from
  the finished runs in the repo (none yet, it says so). All of it is in `--status --json`.
- **run: cards read at a glance.** Short titles without the run id; gate:accept starts with a summary
  (`2 task(s) · 2 commit(s) · checks green · final check green`), then the time and the cost; a skipped command is
  named once; the waiting line lists the answers the gate takes.
- **run: a quick commit carries the scope `quick`** (`fix(quick): …`), so a repo whose commitlint needs a scope
  accepts it; the branch slug is cut at a whole word.
- **Status line:** `.claude/bin/run-status` gives one line for Claude Code's status line in a terminal
  (`run <id> · implement:T1 · 1:35 · $0.46 · Edit src/a.ts`). Off by default; README says how to turn it on.
- **/drive:** the chat tells each step as it starts and ends, shows the spec short at the spec gate (purpose,
  criteria, constraints, scope, a link), runs the driver apart from its watch, and gives `run --watch` once.
- **Specs state their constraints.** The spec template has `## Constraints` (must not, must keep, when goals
  conflict), each line with how it is checked; `/spec` asks for it, `/grill` asks about limits and hostile input
  (SQL and shell injection, `../`, secrets in logs), and spec-reviewer flags a constraint nobody can check.
- **Repo:** commitlint accepts a stage scope with a folder in `docs/specs/`, and `quick`; slow tests get 20 s each.
- Checked in live runs with the real `claude`: three quick runs in this repo, made by the driver itself, and one
  task run from a chat in a scratch repo (2 tasks, $1.35).

### Upgrading from 0.4.2

- Run `agent-stack update`: it brings the new spec template, `/grill`, spec-reviewer, `/drive` and
  `.claude/bin/run-status`. The status line is not turned on for you; see README.


## 0.4.2 — the driver from a chat

- **run: each gate prints one card.** A title, the facts, what is needed from you, and the answers it takes, instead
  of a page of text. A plan task is two lines: id, tier, model, risky mark, criteria and description, then its verify.
  The run file keeps the card.
- **run: `--status --json` and `--resume <id> --answer "<line>"`.** A program, such as a chat, reads the card and
  answers a gate without a terminal. An answer reaches only the gate the run waits at: a wrong or extra answer
  applies nothing, and a plan or code that changed since the card was shown refuses the answer.
- **`/drive` and `codeBy: "driver"`.** In Claude Code, `/drive <task>` makes the chat run the task through the
  driver and show you each card; it does none of the work itself. `"codeBy": "driver"` in `gates.json` makes
  spec-gate refuse a chat's code edits, so only a driver call edits code. `"language"` sets the chat language
  (English by default); terms stay as they are. The chat never merges, pushes or hand-fixes: it gives the command,
  and a later fix is a new run. Checked in one live run from a chat (task, 2 tasks, 7 calls, $1.66).
- **run: hints name the command as you started it** (`node …/cli.mjs run …` when `agent-stack` on `PATH` is not
  this driver). Ctrl-C says the run keeps the lock and prints both `--resume` and `--cancel`. The test-conflict
  retry asks for the answer for the implementer.
- **run: a verify with command substitution (`$(…)`) is marked at the plan gate:** implement cannot run it itself
  (Claude Code allows no command substitution by a rule); the driver's checks still do.
- **run: an old harness is refused before any call** ("the harness is 0.4.0; this driver needs 0.4.1 or later"),
  not halfway with `agent … is out of date`.
- **Tests:** fast and slow groups; CI runs the slow ones in 2 processes, and a failing shell test prints why.
- **Naming:** `CONTRIBUTING.md` sets the names of branches, commits, pull requests and tags; commitlint checks
  the scope.

### Upgrading from 0.4.1

- Run `agent-stack update`: it adds the `drive` skill and the new spec-gate. `codeBy` and `language` are not
  added to an existing `gates.json`; set them by hand if you want them.

## 0.4.1 — driver checks

- **run: a test conflict is a way out, not a cheat.** If an existing test or the task's verify contradicts a
  criterion, implement returns `TEST_CONFLICT` and leaves the test alone. The run stops at gate `limit`
  (reason `test-conflict`) and shows the test, the criterion and the reason. `r` and your answer retry
  implement; no attempt is counted. Tested with a fake `claude` and in one manual run with the real `claude`.
- **run: a verify that cannot fail makes a new plan not valid** (`|| true`, `|| echo`, `; exit 0`, `| tee`,
  `set +e` and the like). The plan role is re-run with the task and the pattern. An approved plan is not
  re-checked. The `/plan` skill says the same; `.claude/bin/verify` does not check it.
- **run: a task that weakens a test it found stops for you.** Before the checks, the driver compares the tests that
  were there at the task's start (`testGlobs`) and the check configs (CI, vitest, jest, eslint and the like): a
  deleted test file, fewer tests or assertions, more skip marks, a changed config. Gate `limit` (reason
  `tests-changed`) lists them: `a` allows exactly those, `r` sends the task back, `c` cancels. It does not see a
  weaker assertion that keeps the count (`toBe(3)` → `toBeTruthy()`). Tested with a fake `claude` and in two
  manual runs with the real `claude`.
- **run: `package.json` is frozen too.** The checks run `pnpm test`, and `scripts.test` decides what that does, so
  `"test": "node --test || true"` made every check green. Now a changed or removed script, and a new or changed
  dependency (also `overrides`, `resolutions`, `pnpm.overrides`, and in a nested `package.json`), a changed `jest`,
  `eslintConfig`, `mocha` or `ava` setting, and a changed `pnpm-workspace.yaml` stop at the same gate. A new script
  and a removed dependency do not. Tested with a fake `claude` only.

### Security

- **A bare install asks first (deny in `autonomous`).** The agent could write a package into `package.json` and
  run `pnpm install`, which installed it without a question; `autonomous` promised it never installs. Now
  `pnpm install`, `pnpm i`, `pnpm -C x install`, `pnpm up`, a bare `yarn` and the like ask, also behind a redirect
  or `corepack`, and the message names the safe form:
  `pnpm install --frozen-lockfile` (yarn: `--immutable`, npm: `npm ci`) passes, since it installs only what the
  lockfile already has. A task `verify` with a bare install is refused by `.claude/bin/verify` too.
- In a new repo, `pnpm i --frozen-lockfile; pnpm test` no longer asks. The `installPatterns` entry read the flag and
  the `;` as one word and took `pnpm` for a package name. An existing repo keeps its `gates.json`: see Upgrading.
- **run: review and implement take their rules from your agents.** The driver no longer keeps its own copy: the
  review prompt carries `.claude/agents/code-reviewer.md`, the implement prompt `.claude/agents/implementer.md`
  (frontmatter removed). A fix to an agent now reaches the driver too. The implementer agent has a section for a
  chat and one for the driver; both have the test conflict exit.

### Upgrading from 0.4.0

A caret range (`^0.4.0`) installs 0.4.1 by itself, so do this step even if you did not upgrade on purpose.

- **Run `agent-stack update`.** The driver needs the new `implementer.md` (a `## Under the driver` section) and
  `code-reviewer.md` (a "Task review" item). If you changed one of them, `update` keeps your copy, and the run
  stops with `agent … is out of date`: add the section, or run `agent-stack update --force`.
- **Optional:** `update` keeps your `gates.json`, so its first `installPatterns` entry keeps asking for
  `pnpm i --frozen-lockfile; pnpm test`. To stop that, replace `-[^[:space:]]+` in it with `-[^[:space:];&|<>()]+`.

## 0.4.0 — the driver

A program, `agent-stack run`, now holds the pipeline order. Before, the order lived in hooks and skills that the
model could skip. The driver was checked in five manual runs with the real `claude`; the gates for plain sessions
and a glossary check come with it.

### Upgrading from 0.3

- **After `update`, code on a stage branch waits for `/plan`.** spec-gate now also needs
  `.claude/tmp/<stage>/tasks.json`. A stage you were already coding without a plan stops at the next edit
  with "Run /plan first". Run `/plan`, or set `specGate: "off"` in `gates.json` to opt out.
- **A spec with `## Terms` may now fail `trace`** when the repo has `docs/GLOSSARY.md`: each Terms entry must be
  a glossary headword or be marked `- **Word** (local): …`. Mark the spec's own words `(local)`, move the shared
  ones to the glossary, or set `"glossary": ""` in `gates.json` to opt out.
- **Copy the new "Explaining to the human" section by hand.** `CLAUDE.md` is a seed file, so `update` keeps
  your copy. Take the section from `templates/claude/_normative.md`.

### Gates

- **spec-gate: no code without a plan.** After the spec checks pass, code edits wait for the stage's
  `tasks.json`. In the first trial `/plan` was never called, so `verify` and `evidence-gate` had nothing to
  check. Docs, `.claude/` and other `openPaths` stay open, so `/plan` can write the file.
- **evidence-gate: no "done" without evidence, task list or not.** `STATUS: DONE` without an `EVIDENCE`
  section is blocked outside a stage too (still once per stop, and only with `evidenceGate: true`).
- **session-start names the next step** on a stage branch with no task list: `/spec` if the spec is not
  merged yet, `/plan` if it is.

### Docs

- [ADR 0001](docs/adr/0001-pipeline-driver.md): a driver program, `agent-stack run`, holds the pipeline
  order.
- **Five sentence rules in the generated `CLAUDE.md`.** "Explaining to the human" now asks for about 20 words
  a step and 25 an explanation, the condition first, who acts, one word for one thing, plain verbs, and
  short text that keeps the facts. The rules hold for replies, docs, prompts and commit bodies. The old
  "everyday words" pushed the model to swap a glossary term for a synonym. The rules come from ASD-STE100
  (Issue 9) and Google's "Writing for a global audience", without the STE dictionary. In one test a strict
  "write in ASD-STE100" prompt lost 46.8% of the facts about code, so the harness does not use one.

### Driver (experimental)

- **`agent-stack run`**: `quick "<fix>"` and `task "<what to build>"` modes; `--resume`, `--status`,
  `--cancel`. Exit codes 0 / 3 (waiting) / 1. Tested with a fake `claude`, plus five manual runs with the
  real one (three task, one of them with two tasks; two quick).
- **Gates:** answers, spec merge, plan approval, accept and limit, from the terminal. The driver makes the
  branches and commits (headers pass commitlint), runs the checks, and never pushes or merges.
- **Fuse:** `gates.json` -> `run`, three kinds: calls (default 40), dollars, or off.
- **Resume:** a waiting or interrupted run continues from its run file; one run per repo.
- **Hooks:** spec-gate's quick-mode bypass and evidence-gate's silence apply only to a live driver run on the
  run's branch; guard-file protects the run folder; path checks follow symlinks.
- **/plan skill:** every task ends green; the test is written first inside the task, no test-only tasks.
- **`trace` checks spec terms against the glossary.** Each `- **Term**` in a spec's `## Terms` must be a
  headword of the glossary (`gates.json → glossary`, default `docs/GLOSSARY.md` when it exists; `""` turns it
  off) or be marked `(local)`. `trace --terms` checks only that, so `/spec` runs it before the review and the
  driver after its spec role. spec-reviewer and code-reviewer flag a new word that never reached Terms. A rule
  kept only as text in CLAUDE.md was skipped three times in one session.
- **/spec skill:** the EARS pattern table moved from `template.md` into the skill, so a spec written from the
  template no longer carries it.
- **From the first run with the real `claude`:**
  - the plan role returns its tasks and the driver writes `tasks.json`: Claude Code guards `.claude/`, so a
    headless role could not;
  - a spec or plan role that asks a question stops at gate `limit` (reason `decision`) instead of being re-run;
  - a permission denial is shown as one short line;
  - each call loads only the project: its `.mcp.json`, project settings, no user CLAUDE.md, no claude.ai
    connectors, no auto-memory. About 165k → 15k tokens a turn;
  - a line before and after every call, so a long call does not look hung.
- **From the second run:**
  - without a remote, the spec-merge gate prints `git checkout <base> && git merge spec/<stage>`;
  - a stage or type prefix the model repeats in a commit subject is dropped (no more `feat(a2): a2: …`);
  - the spec role is told the driver commits, so it does not ask;
  - each answers prompt says that Enter takes the recommended answer;
  - a decision retry gives the role its questions with your answer;
  - the implement role is told which shell commands it may run;
  - clarify gets the stage-id rule and the ids in use, and a stage id that cannot be used is never the
    default: the gate offers the proposal or a free id, so Enter no longer loops;
  - a change to documentation only needs no test (a quick fix of one README line had got one);
  - the start check: before a task's first attempt the driver runs `.claude/bin/verify --dry <task>` once,
    and a verify that is already green gets a note at gate:accept, because it cannot show the task's work.
    `--dry` guards and runs like verify but records nothing;
  - a verify killed on timeout leaves no stale lock: the driver drops it, or the next verify waited 60 s;
  - `/plan` puts `test -f <file> &&` in front of each named test file, so a missing file is red, not skipped.
- **From a check against Compound V:**
  - a check that times out is the environment's fault: the driver exits 1, names the command and the limit,
    and counts no attempt. Before, a hung package manager sent the task back to implement on Opus;
  - in task mode with more than one task, gate:accept first runs every task's verify again. A later task that
    broke an earlier one shows up red;
  - a killed call, or one with no cost in its result, counts as unknown cost, not $0. A dollar fuse says it
    may count too little;
  - spec-reviewer recomputes every example from the contract, literally. It had passed a spec whose
    `greet()` example was wrong in JS.

## 0.3.0 — from the first trial

Fixes and changes from the first real trial (lex-poc, 10 sessions), and a way to see what the harness does.

### Upgrading from 0.2

- Copy any harness file you edited by hand (hooks, skill templates) before the first `update`: a 0.2 harness
  has no file hashes yet, so that one `update` still overwrites them. It says so. From then on your edits
  are kept.
- `gates.json` is yours, so two new values reach an existing repo only by hand: the fixed `installPatterns`
  entry for `pnpm|npm|yarn|bun` (see `src/claude/gates.ts`), and `docsLayout` if you want it.
- Delete `.claude/hooks/post-edit-verify.sh`: `update` unregisters it but cannot tell that the file is
  untouched.

### `update`

- **Keeps what you changed.** The manifest (`.claude/.harness.json`) records a sha256 of every harness file it
  deploys. A file you changed since is kept and listed (`update --force` overwrites it); a file a newer
  version no longer ships is deleted, or left in place if you changed it.
- **Keeps your `settings.json` edits.** Every hook the harness does not ship is carried over whole (all its
  fields, any hook type) under the same event and matcher; so are your permission entries and keys the
  harness does not write (`env`, `plugins`, …). Hooks and permissions an earlier version generated and
  this one does not are dropped with a note. A `settings.json` that is not valid JSON is left as is.

### Seeing what the harness does

- **`agent-stack usage`** reads the project's Claude Code session logs and reports what the harness actually
  did: hook blocks and added context, Stop-hook runs, subagent and skill calls, slash commands,
  `.claude/bin` runs, tokens by agent and model, and the installed parts that never acted. Read-only;
  `--days`, `--logs`, `--json`. `--save` writes the summary (counts only, no conversation text) to
  `.claude/tmp/usage/<date>.json`, so it outlives the logs. Guide: `docs/usage-analytics.md`.
- **Experimental parts are marked** in the README: the parts the trial never used (the `tasks.json` chain,
  `task-analyzer`, `pattern-scout`, `spec-reviewer`, several skills and commands, `cheat-guard`,
  `arch-guard`, `post-edit-lint`, `health`). Nothing is removed yet; `usage --save` summaries decide.

### Specs, ADRs and docs

- `/spec` takes the stage id as the first word and the rest as a description, so a description no longer
  ends up in the path. It says how to hand over a spec with no remote: a local merge is the approval.
- **Light spec** for setup work (`light-template.md`): Purpose, a checklist proven by commands, Out of
  scope. With `light: true` in its frontmatter, `spec-reviewer` passes it and `trace` does not ask for tests.
- The spec template has `Purpose` and a `Decisions` table instead of `Goal` and `Context`; a criterion cites
  its ADR (`ADR-0003`); a stage with several parts groups criteria by part, ids running on.
- The ADR template has `Decided` (may be `unknown`) and `Recorded` instead of one date, `Applies to` instead
  of `Stage / spec`, and `Supersedes`. The skill no longer pushes the agent to invent a second alternative,
  and text the human did not give is marked "(agent's inference)".
- `spec-reviewer` checks the new sections, the spec ↔ ADR links, and that what the spec says about the code
  is true. `code-reviewer` checks the author's explanation instead of trusting it, backs each issue with
  evidence and a consequence, and may report "No issues." `pattern-scout` reads `docs/architecture/`.
- **Default doc layout for a monorepo.** `gates.json` gets `docsLayout`, where Markdown files belong: for a
  monorepo `docs/`, a README in each app or package, package CHANGELOGs, `.claude/`, `.github/`; empty
  otherwise. `health` lists a changed `.md` outside it as `misplacedDocs`. It only reports; a project with
  another layout changes the list and records it in an ADR.
- The `CODEMAP.md` stub has Code, Specs and Docs tables instead of a fixed `src/` and `tests/`, and says to
  keep it in git.
- `stagePattern` is explained in the README with branch → spec path examples, including a feature-name
  pattern. The default stays `A0`.

### Security

From a security review of the harness; the rest of its findings are listed under Limits in the README.

- **Reading secrets asks first.** A Read or Grep of an env file (`.env`, `.env.local`, … — not `.env.example`),
  a private key (`*.pem`, `*.key`, `id_rsa`, …) or `.aws/credentials`, and a shell command that reads one
  (`cat .env`, `grep KEY .env`, `source .env`), ask for confirmation; in autonomous mode they are blocked.
  guard-file is now also registered for `Read|Grep` — `update` adds it.
- **Download-and-run counts as an install:** `npx`, `pnpm dlx`, `yarn dlx`, `bunx`, `npm exec`, `uvx`,
  `uv tool run`, `pipx run`, `go run …@version`, `deno run <url>` and `curl … | sh` ask first (blocked in
  autonomous mode). `npx tsc` and the like pass when the binary is already in `node_modules/.bin`, and
  `curl … | python3 -m json.tool` is data, not code. The list lives in guard-bash, not in `gates.json`, so it
  reaches existing repos.
- **The harness protects itself whatever the path looks like:** `.claude/./hooks/…`, `.claude//hooks/…`,
  `.claude/new/../hooks/…` and `.Claude/Hooks/…` (the same file on a case-insensitive disk) are blocked; so
  is writing a stage's `TASKS.JSON` in another letter case.
- **The `fetch` MCP server is the official one** (`uvx mcp-server-fetch`, needs uv; no longer selected by
  default). The old entry ran an npm package of that name, which the MCP project does not publish.

### Fixes

- **A repository with no commits** no longer blocks the scaffold: `spec-gate` stays open until the first
  commit on any branch, and session start says so. An orphan branch in a repo with history stays closed.
  The session context names the unborn branch instead of `HEAD`/`unknown`.
- **Session start warns about a hook that never runs** (a file in `.claude/hooks/` not registered in
  `settings*.json`, or not executable) and, once, when `jq` is missing (every guard then blocks every call).
- Hook commands quote the project dir (`"$CLAUDE_PROJECT_DIR"/.claude/hooks/…`), so a path with a space works.
- The install guard no longer reads a shell operator as a package: `pnpm install && pnpm test` is not an
  install.

### Removed

- The `post-edit-verify` hook. While any `*-plan.md` sat in `.claude/tmp/`, it pasted the file's diff into the
  context after every edit, including plans long finished (~40k tokens over 63 edits in one repo). The
  `/migration` skill still asks for the same check by hand.

## 0.2.0 — gates

The harness becomes an enforcement layer for a spec-driven workflow, on any stack.

- **Stack-agnostic config** — `.claude/gates.json` holds every language-specific value; detected for node,
  python, go and rust.
- **Modes** — `interactive` (confirm each diff) and `autonomous` (installs denied, no push, commit per phase).
- **Gates** — `spec-gate` (spec merged first, later changes committed before the code), `cheat-guard`,
  `arch-guard` (layer boundaries), `evidence-gate` (no "done" without passing tasks and evidence).
- **Guards** — `git push` in any form and PR merges blocked; the harness protects its own hooks, scripts and
  config; `tasks.json` written only by `.claude/bin/verify`.
- **Drift** — `.claude/bin/trace` (spec criteria ↔ tests), `.claude/bin/health` (code-health SLIs/SLOs on the
  branch's changes, time series in `.claude/tmp/health.jsonl`).
- **Workflow skills** — `grill`, `adr`, `spec`, `plan`; `spec-reviewer` and `researcher` subagents; every
  subagent has a model and effort level.
- **`update`** keeps seed files (`CLAUDE.md`, `CODEMAP.md`, `gates.json`, `settings.local.json`); `init` skips
  an existing harness.
- Removed `docs/HARNESS-SETUP.md` — the manual copy of the harness; `agent-stack generate` deploys it.

## 0.1.0 — first release

Claude Code only. `generate` / `update` / `sync` deploy the harness from `templates/claude/` with a version
manifest; `init` wizard; `detect`; MCP servers from a catalog.
