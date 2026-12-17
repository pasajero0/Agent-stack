![CI](https://github.com/pasajero0/Agent-stack/actions/workflows/ci.yml/badge.svg)

# agent-stack

CLI that deploys a **Claude Code harness** onto a repository. The harness has two parts. Deterministic hooks
outside the model hold the order of work: no code before the spec is merged, no skipped tests, no code edit from a
chat. The **runner**, `agent-stack start <workflow>`, holds the rest: it takes the steps from a file, runs the checks
itself, and stops with a question when a human must decide, so a task is "done" only when its checks ran green. The old
pipeline driver, `agent-stack run`, still works. Stack-specific values live in one config file,
`.claude/gates.json`; a few rules for JavaScript package managers are fixed in the hooks.

- **Problem:** a coding agent writes code before the spec, weakens a test to make it pass, and says "done"
  without evidence.
- **For whom:** a developer who runs Claude Code on their own repository and wants a program, not the model, to
  keep the order of work. The runner leads one task, spec or plan through the steps of
  `.agents/switchboard/workflows.json`; you change the order of the steps without new code.
- **What is checked:** regression evals (8 tasks: 6 on known agent failure modes — a weakened test, a test
  conflict, a test pinned to an AC, an extra dependency, scope creep, a broken access check — and 2 plain ones;
  k = 3): 24/24 passed, pass^k = 1, $4.25, through the runner, on 0.7.1 (commit b4141c5, clean tree), run of
  2026-12-17 — [evals/results/2026-12-17-201419.json](evals/results/2026-12-17-201419.json). The old driver on 0.6.14:
  24/24, $7.13. A set of eight small tasks shows what the guards hold, not how well a large task goes.

Read [Limits](#limits--read-before-trusting-it) before you trust it.

How it is built — the three parts (harness, driver, installer), one story step by step, the layers and where the
architecture is going: [docs/architecture.md](docs/architecture.md). Decisions: [docs/adr/](docs/adr/README.md).

## Install

```bash
npx @pasajero_0/agent-stack init        # no install
# or
npm i -g @pasajero_0/agent-stack
```

Node 22.13 or later. The deployed hooks need `bash` (3.2 is enough), `git` and `jq` on PATH; without `jq` every
guard blocks, and session start says so. The lint hook uses GNU `timeout` when present (`gtimeout` on macOS with
coreutils); without it the lint command runs unbounded. The other hooks have no time limit.

Run `init` or `generate` in the root of the git repository, not in a sub-folder. In a sub-folder the harness is made,
but `agent-stack start` refuses to run there, and `init` and `generate` print one warning.

## The runner: `agent-stack start`

`agent-stack start` runs one task through a **workflow**. A workflow is a list of steps. It is written in
`.agents/switchboard/workflows.json`. The program holds the order of the steps, runs the checks and makes the commit. The model
only does the work of each step. The runner commits on your branch and never pushes.

Do three things before the first start:

1. Commit the harness (`.claude/`, `.agents/`, `CLAUDE.md`). The working tree must be clean, or the start is refused.
   A personal harness is excluded instead: see [After deploying](#after-deploying).
2. Check out a branch that is not the base branch (`baseBranch` in `.claude/gates.json`). For example: `git switch -c my-task`.
3. Open a real terminal. The runner does not start in the Bash of a Claude Code chat: the sandbox of the chat closes the folder
   `.claude/tmp/workflow-runs/`, where the runner keeps its journal.

**One task:**

```bash
agent-stack start task "Add a --json option to the list command" --verify "pnpm vitest run tests/list.test.ts"
```

It prints one line for each step. It ends with `done: commit <sha>` (exit code 0), `stop: <name>` (exit code 3) or `refused: …`
(exit code 1, nothing is changed). `--verify` is the command that proves the task.

**A story** is a feature with a spec and a plan. A human accepts each of them:

1. `agent-stack start spec "<what the story must do>"`. It writes the spec `docs/specs/<stage>/SPEC.md` and commits it.
2. Read the spec. Then run `agent-stack accept <run-id>`. The run id is in the `journal:` line of the output, in the path
   `.claude/tmp/workflow-runs/<run-id>/journal.jsonl`. `accept` shows the commits and files of the run and asks you to type `yes`.
   Without a terminal it needs `--yes`. It does not run inside a Claude Code chat.
3. `agent-stack start plan "<text>" --after <run-id>`, with the run id of the accepted spec. It writes `PLAN.md` beside the spec.
   Without `--after` the start is refused.
4. Read the plan. Run `agent-stack accept <run-id>` again, with the run id of the plan.
5. Each task of `PLAN.md` has the fields `Workflow:`, `Text:` and `Verify:`. Run all tasks with one command,
   `agent-stack story <run-id>` (see **A whole story** below), or one at a time, and wait for `done`:
   `agent-stack start <Workflow> "<Text>" --verify "<Verify>"`.

**A stop.** The runner stops when it needs a human, for example when all attempts are used or a role wants to change an old
test. The output names the stop and prints the commands to go on, each after `next:`. Use `agent-stack resume <run-id>`:

| Command | When |
|---|---|
| `agent-stack resume <run-id> --comment "<answer>"` | Answer the question of the stop, or give the roles an instruction. The run gets new attempts. |
| `agent-stack resume <run-id> --allow-test <path>` | Stop `old-test`: this run may change that old test file. Repeat the option for more files. |
| `agent-stack resume <run-id> --accept-norm "<reason>"` | Stop `norms`: you accept the broken code limit on this branch, with a reason. |

`--allow-test` and `--accept-norm` need a human at a terminal. Plain `agent-stack resume <run-id>` goes on without an answer;
code that you changed after the stop is checked again.

**A whole story.** `agent-stack story <plan-run-id>` runs the tasks of an accepted plan, one after the other. The id is the
run of the workflow `plan` that you accepted (step 4 above). One call does this:

1. It takes the tasks from `PLAN.md` as it is in the last accepted commit, not from your work tree.
2. It runs each task as a usual run, in the workflow that the task names, with the verify of the task. Each run has its own id,
   folder and journal. A task leaves out the commands that the story file names in `atEnd`.
3. After the last task it starts one **end run**. A reviewer reads the whole story, from the last accepted commit of the plan run.
4. If the end run is red and a fix is left, it starts one **fix run** with what the end run found, then a new end run.

The command never pushes, never opens a pull request, never accepts a run and never answers a stop. It does not start in the
Bash of a Claude Code chat, as `start`. One story command works at a time in a repository. Ctrl-C ends the run that works and
starts no later one. The state of the story is `.claude/tmp/workflow-runs/story-<plan-run-id>.json`; only the program writes it.

The command is refused, and writes nothing, when the plan run is not accepted, is not a run of a workflow in `after`, or has no
single `PLAN.md`. It is also refused when the branch is the base branch or HEAD is detached, when the accepted files changed
since the last accepted commit (with `--from` this is only a warning), or when the accepted commits are no longer in the history
of HEAD, for example after a rebase. A task is refused when it has no workflow, text or verify, when its number is there twice, or
when its workflow has a gate, has no commit step or does not run `task-verify`. `plan-check` finds such a task before you accept.

**The story file.** `story.json` is named by the key `story` of `switchboard.json`. A switchboard with no such key works as
before, but `agent-stack story` is refused. The default file:

```json
{
  "$schema": "./schema/story.schema.json",
  "after": ["plan"],
  "atEnd": ["test"],
  "end": "story-end",
  "fix": "task",
  "fixes": 1
}
```

| Key | Meaning |
|---|---|
| `after` | The workflows whose accepted run is the plan of a story |
| `atEnd` | The commands of `gates.json` that a task leaves out; may be empty. The end run runs them, if a step of its workflow does |
| `end` | The workflow of the end run. The default `story-end` has the step `review` (role `code-reviewer`), then the step `checks` (`run: ["test"]`) |
| `fix` | The workflow of a fix run |
| `fixes` | How many fix runs one call may start; 0 or more |

Only a human changes these files. `agent-stack switchboard` checks them and prints one line for the story.

**Where the full tests run.** You choose with the workflow of the end run. If `test` is in a step of `story-end`, the full tests
run on this machine, once, at the end. If it is not, they are left to CI: the last lines of the command name each command of
`atEnd` that did not run and say that you push the branch and CI decides. The tasks leave out the commands of `atEnd` in both
cases. A command in `atEnd` that no task runs and no step of `story-end` runs is never run here.

**What happens at the end.** If the end run is done, the story is done. The command prints the number of tasks, runs and fix
runs, the commits, the minutes of work and the cost. A cost that is not known is printed as not known, never as 0. Then it exits
with 0. If the end run is red and no fix is left, the command prints what was found and exits with 3. You mend it and commit,
and call the command again. The lines also name what did not run because the review stopped the end run before it, for example
`test`. If a review was red and you do not agree, answer it with
`agent-stack resume <end-run-id> --comment "<answer>"`, then call the command again. Each call has the number of fixes of
`story.json`. A story that is done is not run again, but when HEAD is not the commit that the last end run saw, the call starts a
new end run.

**Going on after a stop.** If a task or a fix run stops, the story stops with exit 3 and starts no later run. It prints the
stop as `start` does, then how to go on. Answer the stop with `agent-stack resume <run-id>` (see **A stop**), then call
`agent-stack story <plan-run-id>` again. A task whose run is done is not run again. A run that was refused or aborted ends the
story with exit 1; the command prints the reasons.

If a done task has a commit that is no longer in the history of HEAD, the command starts nothing and ends with exit 1. The same
happens when the state of the story cannot be read: move that file away first. Then you tell the command what is done:

- `agent-stack story <plan-run-id> --from <n>` says that you did the tasks before number `n` by hand. The command warns about
  each such task, and the end run is told about them. It forgets each run that is not done of task `n` and of the later tasks,
  and goes on with the first task that is not done. A task that is done stays done.
- `agent-stack story <plan-run-id> --from end` says that you did all tasks by hand. The command starts a new end run.

`--from` changes no commit and no file of the work tree. It is refused while files are not committed, because they may be the
work of the stopped run, and when the number is not a task of the plan.

**Exit codes of `story`.** 0: the story is done, or was done before. 1: refused, aborted, or a state that needs `--from`. 3: a
run stopped, or the end run is red; a human answers.

**The switchboard.** `agent-stack switchboard` checks the files in `.agents/switchboard/` and prints one line for each workflow.
With `--diagram` it prints a Mermaid diagram. It writes nothing. `update` and `switchboard` also say when a command of
`.claude/gates.json` that you filled in later is run by a default workflow but by none of yours; you add it to
`workflows.json` by hand.

**The statistics.** `agent-stack stats` shows how the runner worked. It reads the journals of the runs. For each workflow, and
for all runs together, it shows five things:

1. the number of runs, and the share that ended `done`;
2. the share of runs that ended `done` with no stop, and the stops counted by name;
3. for each step, the share of runs whose first line of that step was `ok` (green at first attempt);
4. the seconds of work and, apart from them, the seconds a run waited for a human;
5. the cost of a run and of a commit, also by role and by model.

The waiting seconds also hold the time the runner waited for a lower load of the machine after a resume.

`--since <YYYY-MM-DD>` takes only the runs from that day on. `--csv <file>` also writes one line per run. The command
changes no journal; with `--csv` it writes that one file. `--csv` refuses a symbolic link, any path inside
`.claude/tmp/workflow-runs/`, and an older file that this user may not write.
If a cost is not known, it is printed in words (`at least $x.xx` or `unknown`), never as 0.

The old driver `agent-stack run` still works, as described below. It will be removed in a later release.

## How work enters

Work comes in three sizes. The words follow Jira:

| Size | What it is | Command | Work time (mean, finished runs) |
|---|---|---|---|
| **task** | one change, no new contract | `agent-stack run task` | 12 min (49 runs) |
| **story** | a feature: a spec, a plan and several sub-tasks | `agent-stack run story` | 96 min (13 runs) |
| **epic** | work that does not fit one story | `agent-stack run story` stops with a proposed split into stories | — |

A **sub-task** is one step of a story's plan: one commit. Times are work time without waiting for a human, from
the runs of this repo, 20/11–02/12/2026 (`docs/metrics/runs.csv`).

`run task` runs a task and `run story` runs a story. `run quick` is removed: it says to use `run task` and exits 1.
`run plan` plans a story and writes no code: it ends with a commit of the spec and the plan.
`run story --from-plan <stage>` codes that committed plan later.

The driver is made of three blocks: the **planner** (spec and plan), the **runner (old driver)** (a list of tasks, one after
another) and the **task cycle** (implement, checks, review, commit). Each command combines them
([docs/architecture.md](docs/architecture.md)).
The words are in [docs/GLOSSARY.md](docs/GLOSSARY.md) → Size ladder.

```mermaid
flowchart LR
  H["You"] --> O["Operator chat<br/>(/drive)"]
  O -->|"a task"| Q["Task run<br/>agent-stack run task"]
  O -->|"a story"| T["Story run<br/>agent-stack run story"]
  O -->|"plan now, code later"| P["Plan run<br/>agent-stack run plan"]
  P -->|"you merge the commit"| F["Story run<br/>run story --from-plan"]
  T -->|"an epic"| S["Proposed split<br/>into stories"]
```

| Run | What runs | Gates |
|---|---|---|
| Task run | base check → implement → checks → review → related check → commit → measure | measure, accept |
| Story run | scout → questions → spec → plan → base check → per sub-task: implement, checks, review, related check, commit → measure | answers, spec, plan, measure, accept |
| Plan run | scout → questions → spec → plan → commit of the spec and the plan | answers, spec, plan |
| Story run from a plan | base check → per sub-task: the same task cycle → measure | measure, accept |

Gate `measure` stops only when a check is red.

You can start the driver in your terminal and answer the gates there. Or you talk to an **operator chat**: Claude
Code with the `/drive` skill. It starts the run, shows you each gate card, passes your answer and reports at the
end. It does no step's work itself.

Who answers the gates is the **run mode** ([docs/GLOSSARY.md](docs/GLOSSARY.md) → Run modes):

- **Human in the loop** (the default): you answer each gate; the operator chat recommends an answer.
- **Human on the loop**: you set the policy; the operator chat answers the gates and asks you only for an
  exception. The run records who answered and on what ground (`--by`, `--ground`).
- **Not yet:** a policy per gate in `gates.json`. Today the policy is what you tell the operator chat.
- In this repository the operator works human on the loop ([ADR 0005](docs/adr/0005-operator-closes-gates.md)).

Merging, pushing and token spend stay yours in every mode.

## What it deploys

```
CLAUDE.md                  # project guide + workflow, modes, model routing (yours after generate)
CODEMAP.md                 # where things live — a stub to fill in (yours after generate)
.agents/
├── switchboard/           # the runner's data: switchboard.json, workflows.json, roles.json, gates.json
│   │                      #   (yours after generate; update never changes them)
│   └── schema/            #   the schemas of these four files — the package's, written again by every
│                          #   generate, init and update
└── accepted/              # the marks of `agent-stack accept`; an empty folder at first, only a human writes here
.claude/
├── gates.json             # every stack-specific value the hooks read — human-edited (yours after generate)
├── gates.schema.json      # the words, allowed values and defaults of gates.json, for your editor
├── settings.json          # hook registration + permission allow-list
├── settings.local.json    # your local permissions (yours after generate); no Read deny rules
├── hooks/                 # deterministic shell hooks, run outside the model
│   ├── guard-bash.sh        # block git push (only `git push origin release/NAME` reaches the permission
│   │                        #   rules: ask), foreign package managers; installs (also a bare
│   │                        #   `pnpm install`: use --frozen-lockfile), download-and-run (npx, dlx, curl | sh)
│   │                        #   and reading secrets: ask / deny
│   ├── guard-file.sh        # protect the harness itself, generated files, lockfiles, subtasks.json; confirm
│   │                        #   editing .env; reading env files and keys: ask / deny
│   ├── spec-gate.sh         # the spec leads the code: first spec merged, later changes committed first, then /plan;
│   │                        #   a chat's code edit is refused (codeBy)
│   ├── cheat-guard.sh       # block edits that add .skip/.only, @ts-ignore, eslint-disable, any, …
│   ├── arch-guard.sh        # block new imports across layer boundaries set in gates.json
│   ├── post-edit-lint.sh    # run the configured linter on the edited file, surface errors + warnings
│   ├── session-start-context.sh  # git context, mode, active stage progress; warns about hooks that never
│   │                        #   run (unregistered or not executable), missing jq, a repo with no commits
│   ├── stop-flag-reflect.sh # Stop: after a memory change, suggests /reflect next session
│   └── gates-lib.sh         # shared helpers (not a hook)
├── bin/verify             # runs each task's verify command — the only writer of `passes`
├── bin/allowed            # the allow list: says whether a check command may run
├── bin/trace              # links spec criteria ↔ tests ("A0 AC-3: …"): missing tests, invented criteria;
│                          #   and spec Terms ↔ glossary: a term not in it and not marked (local);
│                          #   --terms checks only the terms (before a spec has tests)
├── bin/health             # code-health SLIs on the branch's changes vs SLOs; time series in tmp/health.jsonl
├── bin/run-status         # one line about the live run, for Claude Code's status line
├── agents/                # spec-reviewer, implementer, code-reviewer, researcher, pattern-scout,
│                          # and the five roles of the runner: doc-writer, spec-writer, line-spec-reviewer,
│                          # plan-writer, plan-reviewer — each with a model and effort level
├── skills/                # grill, adr, spec (full + light template), plan, drive, migration, mr-description, portability
├── commands/              # /reflect, /review
└── rules/                 # EMPTY by design — generate per repo with pattern-scout
```

### When a hook fails itself

A hook can fail itself: jq is not on PATH, `.claude/gates.json` is not JSON or cannot be read, the hook input is
empty or not JSON, or the hook stops with an error inside. A gate or a guard then fails closed: it blocks. A helper
fails open: it never blocks. Without this, a crashed guard (exit 1) would let the tool call through.

| Hook | Kind | No jq on PATH | `gates.json` not JSON or unreadable | Input empty or not JSON | Error inside |
|---|---|---|---|---|---|
| `arch-guard.sh` | gate | blocks | blocks | blocks | blocks |
| `cheat-guard.sh` | gate | blocks | blocks | blocks | blocks |
| `spec-gate.sh` | gate | blocks | blocks | blocks | blocks |
| `guard-bash.sh` | guard | blocks | blocks | blocks | blocks |
| `guard-file.sh` | guard | blocks | blocks | blocks | blocks |
| `post-edit-lint.sh` | helper | one line, no lint | one line, no lint | one line, no lint | one line |
| `session-start-context.sh` | helper | one line, no context | one line, then the context | one line, no context | one line |
| `stop-flag-reflect.sh` | helper | one line, no check | works (does not read it) | one line, no check | one line |

- **blocks**: exit 2 and one line on stderr, `Blocked: <cause> … <fix>`. Claude Code shows it to the model.
- **one line**: exit 0 and one line on stdout. session-start-context prints plain text (it becomes context); the
  other two helpers print a JSON `systemMessage`, which the human sees.
- A missing `gates.json` is not a failure: the gates stay open, as before.
- A broken `gates.json` blocks every Bash command and every edit, so only a human can fix the file.
- If `.claude/hooks/gates-lib.sh` is missing or not readable, a gate or a guard blocks and names the file. A human
  restores it with `agent-stack update`.
- The tests in `tests/hooks/hook-failure.test.ts` check each cell but one: post-edit-lint runs without `set -e`, so
  no test makes it stop with an error inside. They check a missing `gates-lib.sh` for the gates and guards only, not
  for the helpers.

## The workflow

Hooks enforce three points of it: no code before the spec is merged and the plan is written (**spec-gate**), no
code edit from a chat (**spec-gate**, `codeBy`), no skipped tests or suppressed checks (**cheat-guard**). The order
of the other steps is kept by skills, which the model may skip. Keeping the whole order outside the model is the
job of the driver, `agent-stack run` ([ADR 0001](docs/adr/0001-pipeline-driver.md)); see
[Driving the pipeline](#driving-the-pipeline-agent-stack-run-experimental).

1. **`/grill`** — the agent interviews you in numbered rounds, main questions first and minor ones (each with a recommended answer) after,
   until no decision is open. Decisions become ADRs (**`/adr`**), edge cases go into the spec.
2. **`/spec <stage>`** — `docs/specs/<stage>/SPEC.md` with EARS acceptance criteria (happy, unhappy, edge),
   reviewed by the **spec-reviewer** subagent. Criteria cite the ADRs behind them, and each ADR lists the
   stages it applies to. A human approves the spec in one of two ways (`specFlow`): **merge** (the default: you
   push, review and **merge the MR — merged means approved**; no remote: merge the `spec/<stage>` branch
   locally) or **branch** (one person: the spec is a commit on the work branch, and you approve it at the
   driver's gate). Until then **spec-gate** blocks every code edit for the stage.
   Setup work with nothing to see — scaffold, tooling, CI — gets a **light spec** instead: a checklist, each
   item with the command that proves it; no review, not traced to tests.
3. **`/plan <stage>`** on a branch named after the stage (`A0-ingest` — the gates read the stage from it):
   `.claude/tmp/<stage>/subtasks.json`, every criterion → a task with a `verify` command and a tier (S/M/L)
   that picks the implementer's model. Until it exists **spec-gate** keeps code closed: in the first trial
   `/plan` was never called, and nothing checked the "done".
   **Requirements change?** The spec changes first, in the same branch: a `docs(<stage>): spec — …` commit with a
   "## Changes" entry, then tests and code. spec-gate keeps code closed while the spec has uncommitted
   edits or an unexplained change — so history always shows the spec before the code it explains.
4. **Tests first**, named with criterion ids, written through the driver (`agent-stack run`). The implementer's
   rules ask for the test first; no program checks that order. **cheat-guard** blocks adding skipped tests or
   suppressed checks.
5. **One task at a time** by the **implementer** role, through the driver; **`.claude/bin/verify`** is the only
   thing that marks a task as passing.

## Drift — measured like a service

Tests catch a broken feature. Two more kinds of drift are measured the way you would monitor a server:

| Server | Here |
| --- | --- |
| SLI — a metric | file size and new dependencies of the code this branch changed; complexity, if `health` names a command; layer imports, if `layers` is set |
| SLO — a target | `slo` / `health[].max` in `gates.json`; `layers` boundaries |
| Breach → stop releases | under the driver, gate `measure` stops before accept: fix it (`f <text>`), or accept it with a reason (`a <reason>`) and record why in an ADR. Outside the driver a breach stops nothing |
| Time series | `.claude/tmp/health.jsonl`, one line per `health` run |
| Trace | spec criterion → test (`trace`) → code, in commit order: `docs(<stage>): spec — …` before the code |

Only what the branch changed is measured, so old debt never blocks new work and new debt cannot slip in.
`trace` finds a criterion by its id (`A0 AC-3`) in any file under `testGlobs`. It does not know whether that test
is green or checks the criterion.

## Configuration — `.claude/gates.json`

Detected for node, python, go and rust (other stacks get empty defaults to fill in):

| Key | Meaning |
| --- | --- |
| `mode` | `interactive` (default: the model is told to confirm each diff; no hook holds that) or `autonomous` (installs denied, no push, commit per phase) |
| `baseBranch` | where merged specs are read from (`origin/<base>` if present, else local) |
| `specGate` | `strict` (no code without a merged spec) · `stage` (only on a stage branch) · `off` |
| `stagePattern` | bash regex on the **branch name** (its last `/` segment); capture group 1 is the stage id, and the spec lives at `<specsDir>/<group 1>/SPEC.md`. Default `^([A-Za-z]+[0-9]+)([-_.]\|$)`: branch `feat/A0-ingest` → `docs/specs/A0/SPEC.md`. To name specs after features, `^f-([a-z0-9]+(-[a-z0-9]+)*)$`: branch `f-request-review` → `docs/specs/request-review/SPEC.md`, and `fix-typo` is no stage. Stage ids with `-` cannot appear in Python test function names, so name such tests with a string (`pytest.mark.parametrize` ids, a docstring) or keep `A0`-style ids. Story mode of the driver needs the default |
| `openPaths` | paths editable without a spec; the list is in the `gates.json` seed |
| `protectedGlobs` | generated files and lockfiles — never hand-edited |
| `packageManager`, `forbiddenPackageManagers` | the one package manager, the blocked ones |
| `installPatterns`, `cheatPatterns` | what counts as an install / a cheat (POSIX regex) |
| `commands.test`, `commands.lint`, `lintMatch` | test command; per-file lint command with `{file}`; files to lint |
| `commands.testFile` | optional; a prefix that runs the test files given after it (for example `pnpm vitest run`). The driver lets the implement role run it with any arguments, to check one test file |
| `commands.related` | optional; a command with a `{files}` placeholder (for example `pnpm vitest related --run --passWithNoTests {files}`). When a task changed source files, the driver runs it after the review, right before the commit. `{files}` is the test files (under `testGlobs`) that import a changed file directly, shell-quoted: a static import or require of its relative path. With no such test the driver skips the check and says why in the progress log. If a changed source file is not JS or TS, or a `tsconfig.json` or `jsconfig.json` sets `compilerOptions.paths`, `{files}` is the changed source files instead, and the progress log says so. Keep `--passWithNoTests`: a changed file that no test imports, or the command's own filter (for example `--project`), can leave no test to run. Empty by default |
| `commands.full` | optional; the full check, for example a command that runs the fast and the slow tests. The driver runs it at `gate:measure` of a story run, after all sub-tasks. It runs even if an earlier check was green on the same tree. A task run does not run it. A red full check is a red line on the measure card, like a red test command. `run.checkTimeoutMin` limits its time. If you set `run.allowedCommands`, add this command there. Empty by default |
| `testGlobs` | where `trace` looks for tests that name criteria; also the tests `agent-stack run` keeps frozen during a task |
| `glossary` | the glossary `trace` checks spec Terms against: each `- **Term**` in a spec's `## Terms` is a headword there or is marked `(local)`. Default `docs/GLOSSARY.md` when it exists; `""` turns the check off. Optional, not in the seed |
| `slo` | code-health limits on changed files: `maxFileLines` (400), `newDependencies` (null = report only) |
| `health` | project metrics: `[{"name": "complexity", "command": "… {files} …", "max": 0}]` — detected for ESLint and ruff |
| `preflight` | checks before a push, for a preflight script of the project; the harness does not run them: `[{"name": "typecheck", "command": "pnpm typecheck"}]`. Optional per item: `scope` (`all` or `release`), `slow`. Optional, not in the seed |
| `docsLayout` | where Markdown files belong; `health` lists a changed `.md` outside these globs (a hint, never a block). Root-level `*.md` always fits. Set for a monorepo (see below), empty otherwise |
| `codeBy` | `"driver"` (default, in the seed): only a live `agent-stack run` call may edit code; a chat runs the work with `/drive`. `"anyone"` is the emergency exit: a human sets it to let the chat edit code |
| `specFlow` | how a human approves a spec: `"merge"` (default, for a team: the spec branch is merged into the base branch) or `"branch"` (one person: spec, plan and code in the current branch; the driver's gate:spec-approve is the approval, a later spec change is approved again). Optional, not in the seed |
| `language` | the operator chat's language: `{ "chat": "ru", "terms": "en" }`; both default to `en`. Optional, not in the seed |
| `sandbox` | `allowedDomains`: the domains Bash may reach inside the OS sandbox. `generate` seeds it from detection (the package manager's registry, plus `github.com` and `api.github.com` for GitHub); `update` reads it and writes it into `settings.json`. An empty list means Bash has no network. To add a domain, edit the list, then run `update` |
| `run.allowedCommands` | the allow list: the commands the driver may run as checks (a task's verify, the test and lint commands). A command outside the list is refused and the run stops at gate:limit with the reason `refused-command`. To add one, put it in the list, for example `"run": { "allowedCommands": ["pnpm vitest run", "pnpm tsc --noEmit"] }`. Optional |
| `driverTargets` | the targets `run --stats` compares the driver SLO with: shares 0 to 1, attempts and cost per task. Also `workMinPerTaskS`, `workMinPerTaskM`, `workMinPerTaskL`: work minutes per committed task by size (default 20), shown by `run --stats` under each norm as ok or above target; a measure only. Optional, not in the seed |
| `layers` | architecture boundaries, empty until an ADR sets them: `[{"name": "domain stays pure", "files": ["src/domain/*"], "forbid": ["infra/"], "adr": "docs/adr/0011-layers.md"}]`. While it is empty, arch-guard checks nothing |

**The settings by group.** `generate` and `update` deploy `.claude/gates.schema.json` next to `gates.json`, and
`gates.json` points to it with `"$schema": "./gates.schema.json"`. An editor then shows these words, the allowed
values and the default of each key. Unknown keys are allowed; the driver and the hooks ignore `$schema`.
If an older `gates.json` has no `$schema` line, `update` adds it as the first key and changes no other value; an
existing `$schema` stays as it is.

| Group | Key | What it does |
| --- | --- | --- |
| project | `baseBranch` | The branch that merged specs are read from. It also gives the base of {base} in preflight. |
| project | `packageManager` | The one package manager of the project. |
| project | `forbiddenPackageManagers` | The package managers that guard-bash blocks. |
| project | `language` | The language of the operator chat and of the terms. Both default to en. |
| commands and checks | `commands` | The test and lint commands of the project. |
| commands and checks | `lintMatch` | The case-globs of the files that the lint hook checks. |
| commands and checks | `testGlobs` | The case-globs of test files; trace looks for criteria there and the driver freezes these tests. |
| commands and checks | `slo` | The code-health limits for the files a branch changed. null means report only. |
| commands and checks | `health` | The project health metrics; each command prints one number and {files} is the changed code files. |
| commands and checks | `preflight` | The checks before a push, for a preflight script of the project; the harness does not run them. |
| commands and checks | `docsLayout` | The case-globs where Markdown files belong; health reports a changed .md outside them. Empty means no check. |
| commands and checks | `layers` | The architecture boundaries: files in a layer may not add imports that match forbid. |
| spec and stages | `specsDir` | The folder of the specs; each stage has <specsDir>/<stage>/SPEC.md. |
| spec and stages | `adrDir` | The folder of the ADRs. |
| spec and stages | `stagePattern` | A regex on the last part of the branch name; group 1 is the stage id. |
| spec and stages | `specGate` | strict: no code without a merged spec. stage: only on a stage branch. off: no check. |
| spec and stages | `specFlow` | How a human approves a spec: merge (the spec branch is merged) or branch (one person, one branch). |
| spec and stages | `openPaths` | The case-globs that stay editable without a merged spec. |
| spec and stages | `glossary` | The glossary file that trace checks spec terms against. An empty string turns the check off. |
| protection | `mode` | interactive: confirm each diff. autonomous: no confirmations, installs denied. |
| protection | `codeBy` | Who may edit code: driver (only a live driver run) or anyone (the emergency exit, set by hand). |
| protection | `protectedGlobs` | The case-globs of generated files and lockfiles; they are never hand-edited. |
| protection | `installPatterns` | The patterns of install commands; guard-bash asks (interactive) or denies (autonomous). |
| protection | `cheatGuard` | Turns cheat-guard on or off. |
| protection | `cheatPatterns` | The patterns whose count must not grow in an edit, such as skipped tests. |
| protection | `sandbox` | The network of the OS sandbox for Bash. |
| models | `routing` | Which model and effort each task runs on, by size S, M, L (low, medium, high), and for retry, risky and scout. |
| run | `driverTargets` | The targets of the driver: run --stats compares with shares 0 to 1, attempts and cost per task; work minutes per task by size too, as a measure only. |
| run | `run` | The settings of the driver (agent-stack run). |

**Default doc layout for a monorepo** (workspaces — pnpm, npm/yarn, `go.work`, Cargo — or an `apps/` or
`packages/` folder; e.g. api + web + contracts): project docs (specs, ADRs, guides) under `docs/`, a
`README.md` in each app or package, package `CHANGELOG.md`s, plus `.claude/` and `.github/`. Keep docs next to the code instead? Change `docsLayout` and record the decision in an ADR.

The agent cannot edit `gates.json`, `settings*.json`, `hooks/` or `bin/`, nor the switchboard, role texts in `.claude/agents/`, skills in `.claude/skills/` and `.agents/skills/` or `AGENTS.md` — guard-file blocks it.

## Commands

| Command | Description |
|---------|-------------|
| `agent-stack init` | Wizard: detect environment → deploy harness (skipped if `.claude/` exists) → optional MCP servers |
| `agent-stack generate` | Deploy the harness into the current repo (`--force` to overwrite an existing one) |
| `agent-stack update` | Refresh an existing harness; keeps your seed files (`CLAUDE.md`, `CODEMAP.md`, `gates.json`, `settings.local.json`), `rules/`, `tmp/`, any harness file you changed since it was deployed (`--force` overwrites those), and your own hooks, permissions and other keys in `settings.json`. Deletes harness files a newer version no longer ships, unless you changed them. `--dry-run` to preview |
| `agent-stack sync` | `detect`, then `generate` or `update` |
| `agent-stack usage` | What the harness did in this project, read from Claude Code's session logs: hook blocks and context, Stop-hook runs, subagents, skills, commands, `bin/` runs, tokens by agent and model, and installed parts that never acted. `--days <n>`, `--logs <dir>`, `--json`; `--save` keeps the summary in `.claude/tmp/usage/<date>.json`, since Claude Code deletes old logs. How to read it: [docs/usage-analytics.md](docs/usage-analytics.md) |
| `agent-stack detect` | Report project context + whether Claude Code is installed |
| `agent-stack mcp install` / `list` | MCP servers from the catalog |
| `agent-stack start <workflow> "<text>"` | The runner: run one task through a workflow of the switchboard. `--verify <command>` proves the task; `--after <run-id>` is the accepted run that a gated workflow (`plan`) needs. See [The runner](#the-runner-agent-stack-start) |
| `agent-stack story <plan-run-id>` | The runner: run all tasks of an accepted plan, then one end run (a review of the whole story, and the full tests if the settings say so). Goes on after a stop with the same command. `--from <n>` or `--from end`: you did the earlier tasks by hand. See [The runner](#the-runner-agent-stack-start) |
| `agent-stack accept <run-id>` | A human accepts a finished run: shows its commits and files, asks for `yes` (`--yes` when there is no terminal) and writes the mark in `.agents/accepted/` |
| `agent-stack resume <run-id>` | Go on with a stopped run: `--comment <text>`, `--allow-test <path>` (repeat), `--accept-norm <reason>` |
| `agent-stack switchboard` | Check the switchboard and print one line for each workflow; `--diagram` prints Mermaid. Writes nothing |
| `agent-stack run` | Experimental pipeline driver (the old driver): `task` / `plan` / `story` modes, `--resume`, `--status`, `--cancel`, `--watch`, `--stats`. See [Driving the pipeline](#driving-the-pipeline-agent-stack-run-experimental) |
| `agent-stack stats` | How the runner worked, read from the journals of its runs: runs, ends, stops, steps green at the first attempt, work and wait seconds, costs. `--since <YYYY-MM-DD>`, `--csv <file>`. It changes no journal; with `--csv` it writes that one file. See [The runner](#the-runner-agent-stack-start) |
| `agent-stack metrics` | Write the eight metrics tables of the driver runs (runs, steps, stops, gates, calls, evals, defects, health) as CSV into `docs/metrics/`; `--out <dir>` for another folder. What each column means: [docs/metrics/README.md](docs/metrics/README.md) |
| `agent-stack metrics archive <version>` | Pack the run records of a release into `docs/metrics/runs/` |

## Driving the pipeline: `agent-stack run` (experimental)

A program holds the step order, so the model cannot skip `/plan`. The program creates the branches, makes
every commit, runs the checks itself and stops for you at fixed gates. The model reads and edits files inside the
step it is given; the implement role may also run the test, lint and verify commands and read-only git. Design:
[ADR 0001](docs/adr/0001-pipeline-driver.md), spec: [docs/specs/v04/SPEC.md](docs/specs/v04/SPEC.md), terms:
[docs/GLOSSARY.md](docs/GLOSSARY.md).

```text
agent-stack run task [--cell <cell>] "<description>"   a task: one change
agent-stack run plan [--stage <id>] "<description>"    plan a story: a spec and a plan in one commit, no code
agent-stack run story [--stage <id>] "<description>"   a story: a spec, a plan and its sub-tasks
agent-stack run story --from-plan <stage>              run the committed plan of a stage: no planner step
agent-stack run --resume [<run id>] [--answer <text>]… continue a waiting or interrupted run
agent-stack run --status [<run id>] [--json]           print the run; change nothing
agent-stack run --cancel [<run id>]                    cancel a waiting or interrupted run
agent-stack run --watch [<run id>]                     show the run live until it ends; change nothing
agent-stack run --stats [--json]                       sum up every run of this repo; change nothing
```

**A run refuses to start** when the working tree is not clean, HEAD is detached, the harness is older than
0.6.0 or misses a file the driver needs (the `portability` skill, `bin/allowed`), a check command is not on the
allow list, or (story and plan mode) `gates.json` sets its own `stagePattern`. The message says what to do.

**Plan mode.** `run plan` runs steps 1 to 4 of story mode below, with the same gates. When you approve the plan, the
driver writes it to `docs/specs/<stage>/subtasks.json`, next to `SPEC.md`, commits it as
`docs(<stage>): spec and plan` and ends the run. It runs no base check, no sub-task and no measure. With
`specFlow: "branch"` that one commit holds the spec and the plan; run `agent-stack update` first. With
`specFlow: "merge"` you have already merged the spec, so the commit adds the plan only.

**From a plan.** `agent-stack run story --from-plan <stage>` runs a plan that `run plan` committed. It needs
`docs/specs/<stage>/SPEC.md` and `docs/specs/<stage>/subtasks.json` on HEAD. It copies the plan to
`.claude/tmp/<stage>/subtasks.json` and goes on with steps 5 and 6 of story mode below: the same task cycle, checks
and review. It runs no scout, clarify, spec or plan step and asks no `answers`, `spec` or `plan` gate. If you change
the spec during the run, the gates for a changed spec work as in any story. With `specFlow: "branch"` it works on your
current branch. With `specFlow: "merge"` it makes `<stage>-<title of the spec>` from HEAD, or stays on that branch.

**Task mode.** With `specFlow: "merge"` it creates `task/<slug>` from HEAD; with `"branch"` it stays on your branch.
It runs your test command (it must pass), then the implement role, with up to 2 attempts (`run.attempts`). The
driver runs the checks (the changed test files if `commands.testFile` is set, the test command, lint on changed
files). Then come the review (see step 5 of story mode) and the related check, if `commands.related` is set. The
driver commits (`<type>(task): <subject>`), runs gate `measure` and stops at the accept gate. `--cell <cell>` picks
the routing cell for the implement role instead of M·medium, for example `L·low`.

**Story mode.**
1. *Scout*: maps the places in the repository that the work touches. Clarify, spec and plan get the map.
2. *Clarify* (Opus): up to 5 main questions and up to 10 minor ones with recommended answers (rules from the grill skill), a size (task, story, epic) and a stage id.
   **You decide** at gate `answers`: accept or change each answer, the size and the stage id. An epic ends
   here with a proposed split in `split.md`.
3. *Spec* (Opus). The driver checks its terms (`trace --terms`; the role may add a shared word to the glossary in
   the same commit) and shows the spec review findings on the gate card. The spec has a size budget: 150 lines
   and 8 criteria for size `task`, 300 lines and 15 criteria for a story.
   - `specFlow: "merge"` (default): the spec goes on a new `spec/<stage>` branch; the driver commits it and stops
     with exit 3. **You decide** by reviewing and merging that branch into the base branch yourself.
   - `specFlow: "branch"`: the spec is a commit on the work branch, and gate `spec-approve` asks you: `approve` (`a`)
     approves, `reject <text>` (`r <text>`) returns it with your comment, `cancel` (`c`) cancels. No merge request.
4. *Plan* (Opus). With `specFlow: "merge"`, `--resume` first creates `<stage>-<slug>`. The role returns the tasks
   and the driver writes `subtasks.json`. **You decide** at gate `plan-approve`: approve, or reject with a comment
   (the plan is redone). The card shows each task's model, a risky mark and a time estimate. The model may run
   each task's `verify` command as written, so read the plan table. A new plan with a `verify` that cannot fail
   (`|| true`, `; exit 0`, `| tee` and the like) is not valid: the plan role is run again with the pattern. A
   `verify` outside the allow list cannot be approved, and the model cannot run one that holds `$(…)` or
   backticks.
5. The driver runs your test command once (or reuses an earlier green run on the same tree), then per task:
   implement (up to 2 attempts, `run.attempts`), checks (the changed test files if `commands.testFile` is set, the
   task's `verify`, lint), review on that task's diff, the related check if `commands.related` is set, and commit
   `<type>(<stage>): <subject>` (the scope in lower case: `A1` → `feat(a1): …`). A red check or a blocking review goes
   back to implement with the feedback, up to the attempt limit. Every task is reviewed unless `run.reviewSkip` covers
   its change. The review runs on opus at both depths: a small review (a diff of at most
   `run.smallReviewLines`, 120 lines, with no never-skip file) and a full review. A review is judgment, so it gets
   the strongest model. The run file records the depth on the task (`reviewDepth`). The implement and review roles
   take their rules from `.claude/agents/implementer.md` and `.claude/agents/code-reviewer.md`, so a change to an
   agent reaches the driver too.
6. Gate `measure` (below), then **you decide** at gate `accept`: accept (the run finishes) or reject with a
   comment, which adds a fix task.

**Gate `measure`.** After the last commit of a task or story run, the driver runs the full test command,
`.claude/bin/health` and, in story mode, `.claude/bin/trace <stage>`. If all are green, the run goes on to gate
`accept`. If one is red, the run stops: `fix <text>` (`f <text>`) adds a fix task, `accept <reason>` (`a <reason>`) accepts with the reason,
`cancel` (`c`) cancels.

**Gates.** Each gate prints one short card: a title, the facts, what is needed from you and the answers it
takes. The run file keeps the card, and `--status --json` gives the same card to a program. At a terminal,
answers are read from the prompt. Each answer has a word and a letter: the card shows the word first
(`accept (a)`), and the gate takes either, the word in any case. `cancel` (`c`) cancels at any gate except the spec merge, which reads no input (use
`--cancel` there). With no terminal the run is recorded as waiting and exits. A gate `limit` appears when attempts run out, a task is BLOCKED, the review
loop does not improve, or the fuse is reached: `retry` (`r`) retries, `limit <n>` (`f <n>`) raises the fuse, `cancel` (`c`) cancels. `fixed` (`v`) says you
fixed it by hand: the checks run again and no attempt is counted. A check command that is not on the allow list
stops the run with the reason `refused-command`. When the spec
or plan role asks you something instead of doing its job, gate `limit` (reason `decision`) shows the question:
`retry` (`r`) and your answer re-run the role with it.
If a plan task stops (attempts, BLOCKED or review loop) in a story run, two more answers let the run go on
without a cancel. `defer <reason>` (`d <reason>`) defers the task: the driver saves its work as a patch in the run folder, resets
it, and starts the next task; gate `accept` lists the deferred tasks. `edit <command>` (`e <command>`) replaces the task's verify:
the driver writes it into `subtasks.json` and runs the checks again, with no attempt counted.

**Tests are the contract.** If implement finds that an existing test or the task's `verify` contradicts a
criterion, it leaves the test alone: gate `limit` (reason `test-conflict`) shows the test, the criterion and the
reason, and `retry` (`r`) with your answer retries without counting an attempt. If a task deletes or weakens a test that was
there at its start (fewer tests or assertions, more skip marks, a changed CI or test config), gate `limit` (reason
`tests-changed`) lists the changes: `allow` (`a`) allows exactly those, `retry` (`r`) sends the task back, `cancel` (`c`) cancels. The same gate
stops on a changed `package.json`: a changed script, a new or changed dependency, or a changed `jest`,
`eslintConfig`, `mocha` or `ava` setting. A weaker
assertion that keeps the count (`toBe(3)` → `toBeTruthy()`) is not seen. One change does not stop: a test runner
config (`vitest.config.*`, `jest.config.*`, …) that only lists the task's new test files in `include`, `exclude`,
`testMatch`, `testIgnore` or `testPathIgnorePatterns`. The list must be written one entry per line directly
under its opening line (`include: [`); a comment or a blank line in between stops the run. Gate `accept` shows
it as `test config change passed: …`.
A new file in `setupFiles` or `globalSetup` still stops: that file runs before every test.

Before gate `accept`, a story run with more than one task runs every
task's verify once more and marks a red result.

**Exit codes.** `0`: finished, cancelled or `--status`. `3`: waiting at the spec-merge gate, or at any gate
without a terminal or after `--answer`. `1`: a refusal or an error; the message says what to do.

**From a chat.** In Claude Code, `/drive <what to build>` makes the chat an operator: it starts the run, shows
you each gate card in your language, passes your answer with `--resume <id> --answer "<line>"` (`""` is Enter;
one `--resume` answers one gate, and extra or wrong answers apply nothing), and reports at the end. It does no
step's work itself. A hook holds that: `codeBy` is `"driver"` by default, so only a live
driver call edits code (docs and `.claude/` stay open). A human can set `"codeBy": "anyone"` in `.claude/gates.json` as the emergency exit. The chat speaks English unless
`"language": { "chat": "ru", "terms": "en" }` says otherwise; terms, keys and commands are never translated.
To see a run while it works, open `agent-stack run --watch` in any terminal (also the one inside VSCode): each
step with its time, the step in progress with its last tool lines, and the gate it waits at. Each tool a role
starts also prints a line under its step (`· Read src/a.ts`,
`· Bash pnpm test`), the run folder keeps `now.json` and `progress.log`, and `.claude/bin/run-status` gives one
line for Claude Code's status line (`run <id> · implement:T1 · 1:35 · $0.46 · Edit src/a.ts`). The status line
shows in Claude Code in a terminal; the VS Code extension does not show a custom status line, so there use
`run --watch`. It is off by default, since a project status line would replace yours; turn it on in
`.claude/settings.local.json`:
`{ "statusLine": { "type": "command", "command": ".claude/bin/run-status" } }`.
To see how the driver has worked over time, run `agent-stack run --stats`: one line per run (status, tasks passed
on the first attempt, attempts per task, rejects at gates, limit stops, calls, work and waiting time, cost), then
the totals with call outcomes by role and permission denials. `--json` gives the same numbers for a program.
A `Factory` block adds three numbers (`no data` when there is nothing to count):

- **Share without a human:** the share of gate answers in the window whose ground is not human, and the share of runs with no human-ground answer.
- **Defects after merge:** the defects in `docs/defects.md` whose `Escaped?` starts with yes, per release.
- **Owner minutes per change:** the waiting minutes of human-ground answers, divided by the committed tasks.
Spec: [docs/specs/stats1/SPEC.md](docs/specs/stats1/SPEC.md).

**Driver SLO.** `run --stats` also compares the last 20 runs of each mode with targets: five measures, such as
the share of runs that finished and the share that finished without a stop, and the error budget left. The
targets are `driverTargets` in `gates.json`. The operator chat passes `--by` (chat or human) and `--ground`
(policy or human) with each answer, so the metrics show who answered a gate.

**Cleanup.** After each call and check the driver stops the processes that the call started and left behind. A
check that runs long prints `still running · <n>s` every 30 seconds. If the driver cannot read the process list
(inside a sandbox), it stops at gate `cleanup-off` at start and at each `--resume`: `go-on` (`g`) goes on without cleanup, `cancel` (`c`)
cancels. The run file records the run's environment (`run.json` → `env`).

Hints print the command as you started it (`agent-stack run …`, or `node <path>/cli.mjs run …`).

**Config.** The `run` key of `.claude/gates.json`. `generate` writes it with these defaults, and `update` adds
the settings that are missing without changing a value you set:

```json
{ "run": { "maxTurns": 60, "fuse": { "calls": 40 }, "stepTimeoutMin": 30, "checkTimeoutMin": 15, "checkSilentMin": 0, "quietTimeoutMin": 5, "smallReviewLines": 120, "awakeAtGateMin": 20 } }
```

`awakeAtGateMin` is how long the machine stays awake while the driver waits at a gate (default 20 minutes; 0 means
12 hours at most). During a step the machine stays awake with a separate process that ends with the driver:
`caffeinate -w` on macOS, `systemd-inhibit` with `tail --pid` on Linux. At a gate the driver replaces it by one with a
time limit: `caffeinate -t` on macOS, `systemd-inhibit` with `sleep` on Linux. `--resume` replaces it again; a
finished or cancelled run stops it. If a keep-awake of a run that is not live may still run, `run --status` and the
session-start hint name its pid and the line to stop it outside the sandbox. If the process list gives no answer for
the pid, they say it was not checked: confirm first that it is `caffeinate` or `systemd-inhibit`
(`ps -p PID -o comm=`), then stop it.

`maxTurns` limits the turns of one call and `stepTimeoutMin` its minutes. If an implement call reaches one, the
attempt fails. Another role gets one more call, and then the run stops with exit 1. A role answer that does not
match its schema also gets one more call, and then the run stops with exit 1. A call that fails on the network is
started again after 30 seconds, at most 2 times, with no attempt counted.

A call that prints nothing for `quietTimeoutMin` minutes, with no Bash tool running, is stopped and started
again once. If the new call is also quiet, it ends as a timeout. `run --stats --json` counts these stops.

`fuse` is one of three kinds: `{ "calls": <n> }` (the default, 40; fits a subscription), `{ "usd": <n> }`
(for API billing; every call also gets what is left as its `--max-budget-usd`), or `"off"`.
Turns per call, attempts per task and the review-loop stop apply whatever the kind.
A call that was killed, or whose result has no cost, counts as unknown cost, and the gates name those calls.
A check that runs past `checkTimeoutMin` stops the run with exit 1 and counts no attempt: fix what hangs, then
`--resume`.
`checkSilentMin` is off by default (0). If you set it above 0 and a check command prints no new line for that many
minutes, the driver stops it as hung and runs it once more. If the second run is silent that long too, the check
counts as timed out.
The limit only works when every check command prints progress lines, for example vitest with `--reporter=verbose`.
Set it above 0 only then. Without a terminal, vitest by default prints nothing between its header line and its
summary, so a slow but healthy run looks hung. `.claude/bin/verify` prints a line only when a task's verify ends, so
the value must also be longer than your longest task verify.
If a check command ends red (a non-zero exit), the driver runs it once more before it decides. If the second
run is green, the check counts as green, and gate `accept` shows the line
`check passed on a second run: <command> (first exit <n>)`. If it is red too, the attempt fails with the
output of the second run. A timeout, an interrupt and an empty command are never run again. What this can hide:
a test that the task itself made unstable can pass on the second run. That is why gate `accept` shows the line:
read it as "something is unstable".
The base check at the start is run again in one case only: it is red, and every failed test hit its time limit
(vitest prints `Test timed out`). The driver waits until the load is below `run.loadResume`, 10 minutes at most,
and runs it once more. If the load stays high for 10 minutes, there is no rerun: the run stops at gate `limit`
with the reason `load`. If the rerun is red again, or runs past the check limit, the run stops, and the message
says that it was rerun. Any other failure stops the run at once.

**Hooks stay on.** Claude is never started with `--bare`, `bypassPermissions` or `disableAllHooks`. One hook
steps aside only for a live driver run on the run's own branch: spec-gate (its `codeBy` check in any mode, its
spec and plan checks in task mode).
**Nothing is pushed or merged**: you push, and you merge the spec yourself.
Each call is logged in `.claude/tmp/runs/<run id>/calls/` (argv, exit code, result; never the prompt).
Ctrl-C stops the run with exit 1; the run and its lock stay, and `--resume` goes on from where it stopped.

**Only the project goes in.** Each call gets the project's `.mcp.json` only (`--strict-mcp-config`), project and
local settings only (no user plugins, permissions or hooks), and not your `~/.claude/CLAUDE.md`. Your
claude.ai connectors (Gmail, Drive and so on), auto-memory and the git status snapshot are switched off by env
vars. Besides privacy, this is the cost: the connectors alone added about 150k tokens to every turn.

**Limits of this part.**
- Experimental: 72 runs with the real `claude` on this repo from 20/11 to 02/12/2026 (53 task, 19 story), plus the
  evals above; the rest is tested with a fake `claude`. Of the last 20 story runs, 68 % finished and 11 % finished
  without a stop.
- **`/plan` needs a person in a plain session.** Claude Code guards `.claude/` itself, even with an allow rule,
  so writing `subtasks.json` asks for approval. With no one to approve (a headless or autonomous session), `/plan`
  cannot write it; use `agent-stack run story`, where the driver writes the plan.
- With a claude.ai login, Claude Code still puts the account email into the session context. No switch removes
  it short of `--bare`, which needs an API key and skips the hooks. It stays in the model's context; nothing
  writes it to the repo.
- One run per repo; a waiting or interrupted run blocks a new one until `--cancel`.
- Bug and refactor modes come later.
- Bash can forge the run file (known gap): a model that writes `.claude/tmp/runs/<id>/run.json` through Bash
  can make a hook believe a driver run is live. Do not run it on a repo you do not trust the model with.

## Limits — read before trusting it

- **Cleanup has a known limit.** Cleanup does not find a process with no run mark whose parent started it and
  ended within one 2-second gap. Inside a sandbox cleanup is off (see gate `cleanup-off` above).

- **Blocklists for the tools.** Guards catch an agent's mistakes, not a determined bypass: a file written
  through Bash (`sed -i`, `>`) skips the Edit/Write gates, and command matching is pattern-based (regex, and word
  by word for installs and secret reads). Known false
  positive: `git push` quoted inside another command's argument is blocked, and so is a heredoc that writes a
  file containing `git push` or another package manager's command. Use the Edit or Write tool for such a file.
  The guard does not skip heredoc text, because a heredoc fed to a shell runs it. Put the same checks in CI
  for anything that must hold.
- **OS sandbox (Bash only).** The generated `.claude/settings.json` turns on Claude Code's OS sandbox (the
  sandbox block).
  - It covers Bash and its child processes only. Read, Edit, Write, WebFetch, WebSearch, MCP servers and hooks
    run outside it. A text the agent read can use these tools to send data out, so the harness closes them in
    `.claude/settings.json` → `permissions`:
    - **Claude in Chrome tools are denied:** `permissions.deny` has `mcp__claude-in-chrome__*`. That browser
      has your own logins. A deny rule blocks in every permission mode.
    - **WebFetch and every MCP tool ask each time:** `permissions.ask` has `WebFetch` and `mcp__*`. Claude Code
      asks also in `bypassPermissions`, because an explicit ask rule wins there.
    - **A release branch push asks each time:** `permissions.ask` has `Bash(git push origin release/*)` and
      `Bash(git push --dry-run origin release/*)`. guard-bash blocks every other push.
    - **WebSearch is allowed and is not limited.**
    - **The Read tool:** guard-file asks before it reads env files and key files (see the secret folders below).
    - **To open a channel:** remove its entry from `.claude/settings.json` by hand. `update` keeps it removed
      and prints a warning on each run. Your own deny and ask entries are always kept.
    - **What stays open:** a project cannot turn off the Chrome integration itself; the harness only denies its
      tools. In a headless call (`claude -p`), Claude Code refuses a tool that must ask.
  - **Network:** for Bash, only the listed domains are reached without a question. The list is `gates.json` →
    `sandbox.allowedDomains`. WebFetch is not limited by it. Node's built-in `fetch` does not use the sandbox
    proxy, so it fails even for a listed domain. Set `NODE_USE_ENV_PROXY=1` for it (checked on Node 22.21).
  - **Package cache:** Bash may write to the cache folders of the detected package manager, so an install does
    not fail with EPERM. npm: `~/.npm`. pnpm: `~/Library/pnpm/store`, `~/Library/Caches/pnpm`,
    `~/.local/share/pnpm/store`, `~/.cache/pnpm`. yarn: `~/Library/Caches/Yarn`, `~/.cache/yarn`,
    `~/.yarn/berry/cache`. bun: `~/.bun/install/cache`. Any other package manager gets no write path.
    The harness writes both the macOS and the Linux paths on every OS.
    The list is `sandbox.filesystem.allowWrite` in `.claude/settings.json`; `update` adds missing paths and
    keeps yours.
  - **Secret folders:** Bash cannot read `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.kube`, `~/.docker`, `~/.netrc`,
    `~/.npmrc`, `~/.config/gcloud`, `~/.azure` and `~/.config/gh`. The Read tool is not covered by the sandbox.
    guard-file asks before the Read tool opens an env file or a key file (`id_rsa` and the like, `*.pem`, `*.key`,
    `*.p12`, `*.pfx`, `.aws/credentials`). Other files in these folders — `~/.ssh/config`, `~/.npmrc`,
    `~/.netrc`, `~/.kube/config`, `~/.docker/config.json`, `~/.config/gh/hosts.yml` — the Read tool reads without
    a question (known gap). Bash cannot read `~/.config/gh`, so gh is not logged in inside the sandbox and git over
    HTTPS to a private GitHub repo may fail. To use gh from the agent's Bash,
    remove "~/.config/gh" from sandbox.filesystem.denyRead in `.claude/settings.json` (`update` keeps it removed and warns). What stays
    open: github.com and the package registry are still reachable without a login. Git over SSH fails inside the sandbox,
    because `~/.ssh` is unreadable. If you remove a secret folder from `denyRead`, `update` keeps it removed and
    warns on each run.
  - **No `Read(...)` deny rules:** with the sandbox on, Claude Code applies them to Bash too, so a command
    could not read `node_modules`, the lockfile or build output. guard-file denies the Read tool (and Grep
    on such a path) for `gates.json` → `protectedGlobs`, `node_modules/` and `coverage/`. Bash can still
    read these. `update` warns when `settings.local.json` still has such rules; remove them by hand.
  - **The domain list is not a hard limit in every permission mode.** The model can pass a list of hosts with
    one Bash command. In the default mode Claude Code asks you. In auto mode its classifier decides and you are
    not asked. With `bypassPermissions` the host is reached without a question. The hard lock is
    `sandbox.network.allowManagedDomainsOnly`, and it works in managed settings only.
  - **Harness files Bash cannot write:** `.claude/gates.json`, `.claude/bin/`, `CLAUDE.md`,
    `.agents/switchboard/`, `.agents/accepted/` and `.claude/tmp/workflow-runs/`. `sandbox.filesystem.denyWrite` in
    `.claude/settings.json` stops a script run through Bash. guard-file stops the Edit and Write tools for the same six
    paths (and for `.claude/hooks/`, `.claude/settings.json` and `.claude/settings.local.json`).
    The Claude Code documentation confirms denyWrite for folders. On Linux a path that does not exist yet may have
    no effect, so a closed path that does not exist is not closed. For this reason `generate`, `init` and `update` make the
    empty folder `.agents/accepted/`. The runner makes `.claude/tmp/workflow-runs/` when a run starts. Checked by a live probe on 27/11/2026 (macOS, Claude Code 2.1.332, after `update`): Bash in the
    sandbox got EPERM when it opened `.claude/gates.json`, `.claude/bin/verify` and `CLAUDE.md` for writing, and
    when it created a file in `.claude/bin/`; the control probes (open `README.md` for writing, create a file in
    `.claude/tmp/`) were allowed. So the rule works for a file path and for a folder on macOS. Linux is not
    checked. The probe did not test `.agents/switchboard/`, `.agents/accepted/` and `.claude/tmp/workflow-runs/`. Claude
    Code's own sandbox already denies Bash writes to `.claude/settings.json`, `.claude/settings.local.json`,
    `.claude/hooks/`, `.claude/agents/` and `.git/hooks/` (checked on macOS, Claude Code 2.1.329). The harness does not
    list these in `denyWrite`: it relies on Claude Code for them, and Linux is not checked.
  - `dangerouslyDisableSandbox` does not take a command out of the sandbox (checked: the read of `~/.ssh` still
    fails with it).
  - **The driver started from the chat's Bash (macOS) needs a token file.** Inside the sandbox a `claude` cannot
    read the login (the sandbox hides the keychain) and cannot start its own sandbox (macOS refuses a sandbox
    inside a sandbox). So `agent-stack run`, when it finds itself inside a sandbox, gives each call the token from
    `~/.config/agent-stack/claude-token` and turns that call's own sandbox off; the outer sandbox still holds
    every process the call starts. Make the file once: run `claude setup-token` in a terminal and save its output
    there (`chmod 600`). Without the file the driver stops and says so. Such a run also stops at gate
    `cleanup-off`, because the sandbox hides the process list. Limits: Bash in the repo can read that
    file, and every process a call starts has the token in its environment, so a command that prints the
    environment can put it into the run's `calls/` record (the token makes model requests only, for a year);
    Linux is not handled; the driver finds the outer sandbox by asking the OS, and
    `AGENT_STACK_OUTER_SANDBOX=0` skips that check. A driver started from a terminal works as before.
    Why the token is not masked: Claude Code can replace a credential with a placeholder for sandboxed
    commands. But it accepts that setting only from user or managed settings or the `--settings` flag,
    not from a project's settings. The setting is experimental, and nobody checked that a nested `claude` works
    with a placeholder. So the harness does not set it, and the limit above stays: a command a call starts can read the
    token, and the token makes model requests only.
  - **Temporary files:** Bash writes only under `$TMPDIR` inside the sandbox. A script or a test that writes to
    `/tmp` by name, or calls a bare `mktemp` on macOS, fails there.
  - **Who wins:** a `false` in user settings, `--settings` or managed settings wins over the project value.
    Loosening entries in the repo's settings files are ignored only when managed settings or `--settings` set
    `allowUnsandboxedCommands: false`. For a lock the repo cannot loosen, put this block in managed settings, or
    pass it with `--settings`:
    `{"sandbox": {"enabled": true, "failIfUnavailable": true, "allowUnsandboxedCommands": false}}`.
  - `sandbox.excludedCommands` runs a command outside the sandbox.
  - **Linux and WSL2:** the sandbox needs `bwrap` and `socat`. Without them every Bash command fails
    (`failIfUnavailable`). `generate` and `update` warn when one is missing. `agent-stack detect` reports whether
    they are found, not whether the sandbox starts.
  - **Linux:** every probe of the sandbox (reading the secret folders, the domain list, the places Bash cannot
    write) was run on macOS only. On Linux the sandbox uses bubblewrap and socat. `generate` and `update` say
    when one is missing. CI installs them and runs the tests there, but no live probe of the sandbox itself has
    run on Linux. Known differences from the Claude Code documentation: in sandbox path lists, only a trailing
    `"/**"` wildcard works on Linux. An `allowWrite` entry for a path that does not exist yet has no effect there.
  - **Native Windows:** the sandbox is not documented there, so Bash commands most likely fail. Use WSL2.
- **Hooks fail open** when they crash, with one exception: without `jq` the guards that run before a tool block
  every call. The one Stop hook (`stop-flag-reflect`) only raises a flag for `/reflect`; it stops nothing.
- `verify` runs commands from an agent-written plan. Each command must be on the allow list (`.claude/bin/allowed`,
  filled from `run.allowedCommands` and the commands in `gates.json`), and `verify` refuses commands guard-bash
  would block. Review the plan table before implementation starts.
- **The related check is narrow.** `commands.related` gets only the test files that import a changed file directly
  (a static import or require of a relative path in a JS or TS file). A test that reaches a changed file only
  through another module, a package name or a dynamic import does not run per task; only the full test run (CI)
  runs it. If no test imports a changed file directly, the driver skips the check.
- **The related check falls back for non-JS files.** If a changed source file is not JS or TS, or a
  `tsconfig.json` or `jsconfig.json` sets `compilerOptions.paths` (or cannot be read), `{files}` is the changed
  source files, as before, and the progress log says so.
- **A role cannot delete or rename a file.** The implementer marks it `@deprecated delete: <reason>`, removes its
  imports and goes on; for a rename it writes the new file and marks the old one, which keeps its content (an old
  test file still runs). A file that cannot hold a comment (strict JSON) is only named in the report. Only a human
  deletes, with `agent-stack clean-deprecated`, which refuses a marked file that is still imported. guard-bash
  refuses a delete command of a subagent or a role and writes it to `.claude/tmp/delete-later.txt`. If a role of
  the runner still deletes a file, the program puts it back (from the tree before the call) and says so in a warning
  (old tests and check configs keep their own stop). `agent-stack clean-deprecated` prints the refused commands after
  the marked files, and with `--yes` it empties that list; it never runs them.
- **The runner refuses an empty command.** A step whose command in `gates.json` has no text, or that runs only the
  command of the task with no `--verify`, does not start. A run whose code no check saw ends as done and says `NO GUARANTEES`.
- **`usage` reads Claude Code's internal log format**, which can change between versions; lines it does not
  recognise are skipped. Logs are kept for `cleanupPeriodDays` (30 by default). It shows what was used, not
  whether it helped.
- **Hook output is a prompt-injection surface.** SessionStart injects branch names and commit messages, the
  lint hook quotes file content and runs repo-controlled config. Treat that text as data.
- **Secrets:** reading an env file or a private key (Read, Grep, or `cat`/`grep`/`source` in Bash) asks first,
  but a command that does not name the file (`cat $(ls -a | grep env)`, a script) is not caught.
- **Known gaps** (open; first listed in the security review of 0.3; no fix is scheduled yet):
  - irreversible commands (`rm -rf`, `git reset --hard`) are left to Claude Code's own permission prompt;
  - tool results (web pages, MCP output) are not checked for injected instructions;
  - commands in `.claude/commands/*.md` can be edited without a prompt; a skill can still be written through Bash, because
    guard-file sees only the edit tools (Edit, Write, MultiEdit, NotebookEdit). A role text in `.claude/agents/` is closed
    to Bash only by the sandbox of Claude Code (checked on macOS, see the sandbox limits above); guard-file closes it to the
    edit tools. Where that sandbox is not in force, Bash can write it;
  - CI workflows and `package.json` scripts: spec-gate has no rule for them. It treats every edit outside
    `openPaths` as a code edit, and with the default `codeBy: "driver"` it refuses a chat's Edit or Write of any
    such file, but a write through Bash is not caught. A bare install or
    update typed in Bash (`pnpm install`, `pnpm -C x install`, `pnpm up`, `yarn`) asks first; a package script
    that runs one (`"setup": "pnpm install"`) is not caught. Under `agent-stack run` a changed script, a new
    dependency or a changed `jest`/`eslintConfig` setting stops the run;
  - manifests other than `package.json` (`pyproject.toml`, `Cargo.toml`, `go.mod`) are not compared, and a
    lockfile edited through Bash is not caught.
- **The MCP catalog is not maintained:** most entries run `npx -y` without a pinned version, and
  `server-github` is archived upstream. Check an entry before `mcp install`.

## Experimental parts

The first trial (lex-poc, 10 chat sessions, before the driver) showed parts that never acted, or acted without
helping. Since 0.4 the pipeline driver calls several of them itself. The right column is from this repo: 72 driver
runs, 20/11–02/12/2026 (`docs/metrics/calls.csv`: 16 scout, 19 clarify, 32 spec, 23 plan, 323 implement and 226
review calls), and the chat sessions of 25/11–02/12 (`agent-stack usage --days 7`: 421 sessions). A part that
stays unused is a candidate for removal.

| Part | First trial (chat, before the driver) | Now (driver and chat, this repo) |
| --- | --- | --- |
| `/plan` → `subtasks.json` → `bin/verify` | no `subtasks.json` written | the plan step follows `/plan` and writes `subtasks.json` (23 plan calls); the driver runs `bin/verify` after each task and before accept |
| `spec-reviewer` subagent | called once (~47k tokens), result discarded | the spec step follows `/spec`, which runs it: 58 runs in the last 7 days |
| `/grill` skill | never called | the clarify step asks the grill questions (at most 5 main and 10 minor); the driver loads the skill's `## Under the driver` section |
| `evidence-gate` hook | ran 218 times, stopped nothing | ran 580 times, output once — removed in 0.6.0 |
| `cheat-guard` hook | never blocked | blocked 11 times in the last 7 days; the driver also checks skip marks and frozen tests itself, from the same `cheatPatterns` |
| `arch-guard` hook | never blocked (no `layers` until an ADR sets them) | this repo set 5 dependency rules in `layers` on 2026-12-03 ([ADR 0011](docs/adr/0011-layers.md)); no block yet |
| `bin/health` | never run in the project | 31 runs in the last 7 days; since 0.6.6 gate `measure` runs it before every accept |
| `post-edit-lint` hook | never reported (`lintMatch` empty) | still silent: this repo has no linter |
| `task-analyzer` subagent | never called | never called; removed in 0.6.0 |
| `pattern-scout` subagent | never called | never called; the driver does not use it |
| `/migration` skill | never called | never called |
| `/mr-description` skill | never called | used for the 0.4.8 pull request and once in the last 7 days |
| `/review`, `/reflect` commands, `stop-flag-reflect` hook | never called; the hook only raises a flag for `/reflect` | never called; the hook ran 710 times in the last 7 days |

Proven in use: `guard-bash` (10 blocks in the last 7 days), `guard-file` (9 blocks), `spec-gate` (proven in the
first trial; no event in the last 7 days, because this repo ran with `codeBy: "anyone"` and `specGate: "off"`; since 2026-12-03
it runs with `codeBy: "driver"`),
`session-start-context`, `bin/trace` (140 runs in the last 7 days), `/spec`, `/adr`,
`implementer` and `code-reviewer` (the driver's implement and review steps take their rules), `researcher`. `usage` counts a driver
call as a main session, not as a subagent, so it lists `implementer` as never acted. How to read the summaries:
[docs/usage-analytics.md](docs/usage-analytics.md).

## After deploying

1. Review `.claude/gates.json`.
2. Exclude the harness from git if it is personal — add `/.claude/`, `/.agents/` and `/CLAUDE.md` to `.git/info/exclude`.
   Without `/.agents/` each `agent-stack start` is refused: the working tree is not clean.
   Keep `CODEMAP.md` tracked: it is the project's map. Keep the leading `/`: on a case-insensitive filesystem an unanchored `CLAUDE.md` also
   hides `docs/claude.md`.
3. Generate rules with the **pattern-scout** subagent (`.claude/rules/` ships empty on purpose).

### Pair it with Claude Code plugins

agent-stack does not install these — LSP and service integrations are better served by official plugins:

```bash
claude plugin install typescript-lsp@claude-plugins-official   # needs typescript-language-server on PATH
claude plugin install github@claude-plugins-official
```

An old Claude Code rejects the current plugin marketplace — `claude update` first; plugins load on the next
session.

## Development

```bash
pnpm install      # pnpm only — npm/yarn/bun are not supported; Node 22.13 or later
pnpm build
pnpm test         # unit tests + hook tests (bash, jq, git) + end-to-end generate on fresh repos
pnpm test:procs   # tests with real processes (cleanup); run them outside a sandbox
pnpm typecheck    # the static gate (no linter yet)
```

Husky hooks from a GUI git client (VS Code, GitKraken) do not see an nvm-installed `pnpm` — add the node bin
to PATH in `~/.config/husky/init.sh`.

Release notes: [CHANGELOG.md](CHANGELOG.md).

## Conventions

[Conventional Commits](https://www.conventionalcommits.org/) enforced by commitlint + husky
(`commit-msg`). Default branch `main`; only `git push origin release/NAME` reaches the permission rules (ask),
guard-bash blocks every other push. GitHub PRs (`gh`).

## License

MIT
