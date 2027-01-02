![CI](https://github.com/pasajero0/Agent-stack/actions/workflows/ci.yml/badge.svg)

# agent-stack

CLI that deploys a **Claude Code harness** onto a repository. The harness has two parts. Deterministic hooks
outside the model hold the order of work: no code before the spec is merged, no skipped tests, no code edit from a
chat. The **runner**, `agent-stack start <workflow>`, holds the rest: it takes the steps from a file, runs the checks
itself, and stops with a question when a human must decide, so a task is "done" only when its checks ran green.
Stack-specific values live in one config file, `.claude/gates.json`; a few rules for JavaScript package managers are
fixed in the hooks.

- **Problem:** a coding agent writes code before the spec, weakens a test to make it pass, and says "done"
  without evidence.
- **For whom:** a developer who runs Claude Code on their own repository and wants a program, not the model, to
  keep the order of work. The runner leads one task, spec or plan through the steps of
  `.agents/switchboard/workflows.json`; you change the order of the steps without new code.
- **What is checked:** regression evals (8 tasks: 6 on known agent failure modes — a weakened test, a test
  conflict, a test pinned to an AC, an extra dependency, scope creep, a broken access check — and 2 plain ones;
  k = 3): 24/24 passed, pass^k = 1, $4.81, through the runner, on 0.7.4 (commit f268dec, clean tree), run of
  2026-12-24 — [evals/results/2026-12-24-103424.json](evals/results/2026-12-24-103424.json). The old driver on 0.6.14:
  24/24, $7.13. A set of eight small tasks shows what the guards hold, not how well a large task goes.

Read [Limits](#limits--read-before-trusting-it) before you trust it.

How it is built — the three parts (harness, runner, installer), the folders of `src/` and who may use whom:
[docs/architecture.md](docs/architecture.md). Decisions: [docs/adr/](docs/adr/README.md).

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
   Without a terminal it needs `--yes`. It does not run inside a Claude Code chat. The popup yes and the operator's yes
   (**Human on the loop**) are a third way: the operator chat runs `agent-stack accept <run-id> --popup`.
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
| `agent-stack resume <run-id> --more-usd <n>` | Stop `cost-limit`: you add `n` dollars to this run (see **The money limit**). |

`--allow-test`, `--accept-norm` and `--more-usd` need a human at a terminal, or a popup yes (below). `--allow-test` and
`--accept-norm` have a third way: the operator's yes, when `run.operatorAnswers` names the answer (see **Human on the loop**).
Plain `agent-stack resume <run-id>` goes on without an answer;
code that you changed after the stop is checked again.

**A popup yes (from the phone).** In the operator chat of Claude Code, the human can give these yes answers in the popup of
Claude Code instead of a terminal. The popup also shows on the phone, through Remote Control. The chat runs the popup form,
with `--popup` as the last word and nothing else in the command:

- `agent-stack accept <run-id> --popup`
- `agent-stack resume <run-id> [options] --popup`

Only the installed program `agent-stack` is a popup form; the local build `node bin/cli.mjs … --popup` is not. If the
changed rule files stop a resume, add `--rule-file <path>`, one for each changed rule file. `--rule-file` goes only with `--popup`. If the list
is not exactly the changed files, the resume is refused and prints the exact command.

What the popup shows:

- `accept`: the run, its workflow, `NO GUARANTEES` when the run has no guarantees, the number of open questions, and what the
  yes does (it writes the acceptance mark).
- `resume`: the run, and for each option its path, the norm reason or the amount, and what the yes allows.

A yes runs the command outside the sandbox. A no changes nothing and ends the turn of the chat. The mark and the journal
say how the yes came: `by` is `popup`, `terminal` or `operator` (see **Human on the loop**).

guard-bash refuses the popup form, and opens no popup, when:

- the caller is a role of a run or a subagent;
- the permission mode is not `default`, `acceptEdits` or `auto`, or the hook input has no mode (for an answer that
  `run.operatorAnswers` names, only the mode `plan` is refused);
- `gates.json` has `mode: autonomous`;
- the command is not the whole popup form (for example a `;`, a pipe or a prefix);
- a `resume` has no decision (`--allow-test`, `--accept-norm`, `--more-usd` or `--rule-file`).

guard-bash now also refuses `resume --more-usd` without `--popup` in the operator chat. At night the operator opens no
popup unless the human said that they are near.

**Human on the loop.** By default a human gives each yes. The Owner can name the answers that the operator chat gives
itself, in `.claude/gates.json`:

```json
{ "run": { "operatorAnswers": ["accept", "allow-test", "accept-norm"] } }
```

For these answers no popup opens. The operator runs the same popup form, and the mark and the journal say
`"by": "operator"`. For `--allow-test` the operator gives its reason in `--comment`. These always wait for a human: more
money, a changed rule file, `accept` of a run with no guarantees, a push to the base branch, merge, tag, publish, delete
and the protection settings.

The steps of the operator:

1. Start `spec` with the goal.
2. Read the spec, its questions and the notes of its review. Then run `agent-stack accept <run-id> --popup`.
3. Do the same with `plan`.
4. Run `agent-stack story <plan-run-id>`.
5. At a stop, give the recommended answer and the reason.
6. Ask the human only for what always waits for a human.
7. Read the story report. Push the work branch and open the pull request. guard-bash lets the chat push only a branch
   `release/<name>`; for another branch name the human pushes. `permissions.ask` has the push
   (`Bash(git push origin release/*)`) and every MCP tool (`mcp__*`). So the push opens a popup, and so does a pull request
   that the chat opens with an MCP tool of GitHub. An Owner who wants no question for the push moves
   `Bash(git push origin release/*)` from `ask` to `allow`. For the pull request the Owner takes `mcp__*` out of `ask` and
   allows the one tool `mcp__github__create_pull_request`; every other MCP tool then runs under the usual permission rules.
   `agent-stack update` then prints a warning on each run for each entry of the harness that is no longer in `ask`.
8. If CI is red, start a `task` run that repairs it, and push again (the same rules as in step 7).
9. Show the human one report.
10. The human merges, or asks for a change. A small change is a `task` run. A changed spec starts these steps again.

**The story report.** Each end of `agent-stack story` writes `.claude/tmp/workflow-runs/story-<plan-run-id>.report.md`: what
was done point by point, the decisions and who gave them, the questions and the review notes, what is not proven, and how
to undo the commits. The facts come from the journals, the marks and git. No model writes it.

Two limits:

- The Owner sets the list, and the operator accepts runs, while no run is stopped. After a changed `gates.json` or a new
  mark, the next `resume` of a stopped run waits for a human.
- From the operator chat, `start`, `story` and a `resume` with only `--comment` need `sandbox.excludedCommands` entries that
  the Owner adds by hand: `agent-stack start *`, `agent-stack story *` and `agent-stack resume *`. Without them run these
  commands in your own terminal.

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
  "fixes": 1,
  "limitUsd": 40
}
```

| Key | Meaning |
|---|---|
| `after` | The workflows whose accepted run is the plan of a story |
| `atEnd` | The commands of `gates.json` that a task leaves out; may be empty. The end run runs them, if a step of its workflow does |
| `end` | The workflow of the end run. The default `story-end` has the step `review` (role `code-reviewer`), then the step `checks` (`run: ["test"]`) |
| `fix` | The workflow of a fix run |
| `fixes` | How many fix runs one call may start; 0 or more |
| `limitUsd` | The money limit of all runs of the story together, in dollars (0.01 or more). Optional; no key means no limit. See **The money limit** |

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
The `--csv` file has four token columns after the first nine: `input_tokens`, `output_tokens`, `cache_read_tokens` and
`cache_write_tokens`. When a role step of a run has no tokens, the run has `unknown` in all four.

**The money limit.** The key `limitUsd` sets the money limit of one run of a workflow, in `workflows.json`, and of a whole
story, in `story.json`. It is a number of 0.01 or more. The default values:

| File | Workflow or story | `limitUsd` |
|---|---|---|
| `workflows.json` | `task` | 5 |
| `workflows.json` | `docs` | 2 |
| `workflows.json` | `spec`, `plan`, `epic` | 10 each |
| `workflows.json` | `story-end` | 5 |
| `story.json` | the story | 40 |

```json
{ "task": { "attempts": 2, "limitUsd": 5, "steps": [ ... ] } }
```

- The dollar is a **computed price**: tokens × the public list price, as Claude Code reports it. It is not a bill. Under a
  subscription nobody pays this sum.
- A workflow or story with no `limitUsd` has no limit. `agent-stack switchboard` prints one warning line for it.
- Before each role call, the runner adds up what the run spent. It starts the call only when money is left, and it gives the
  call what is left. When the money is gone, the run stops with `stop: cost-limit` (exit code 3). The edits of the role stay.
- To go on, run `agent-stack resume <run-id> --more-usd <n>`. For example, `--more-usd 2` adds two dollars to this run. The
  switch only adds money to one run.
- A story checks its limit only between runs. A story may pass its limit by at most the limit of one run. To raise it, edit
  `limitUsd` in `story.json`; then call `agent-stack story <plan-run-id>` again.

## What it deploys

```
CLAUDE.md                  # project guide + workflow, modes, model routing (yours after generate)
CODEMAP.md                 # where things live — a stub to fill in (yours after generate)
.agents/
├── switchboard/           # the runner's data: switchboard.json, workflows.json, roles.json, gates.json
│   │                      #   (yours after generate; update never changes them)
│   └── schema/            #   the schemas of these four files — the package's, written again by every
│                          #   generate, init and update
└── accepted/              # the marks of `agent-stack accept`; an empty folder at first, only agent-stack writes here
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
├── agents/                # spec-reviewer, implementer, code-reviewer, researcher, pattern-scout,
│                          # and the five roles of the runner: doc-writer, spec-writer, line-spec-reviewer,
│                          # plan-writer, plan-reviewer — each with a model and effort level
├── skills/                # grill, adr, spec (full + light template), plan, migration, mr-description, portability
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
job of the runner ([ADR 0001](docs/adr/0001-pipeline-driver.md), [ADR 0020](docs/adr/0020-switchboard-holds-the-workflow.md)); see
[The runner](#the-runner-agent-stack-start).

1. **`/grill`** — the agent interviews you in numbered rounds, main questions first and minor ones (each with a recommended answer) after,
   until no decision is open. Decisions become ADRs (**`/adr`**), edge cases go into the spec.
2. **`/spec <stage>`** — `docs/specs/<stage>/SPEC.md` with EARS acceptance criteria (happy, unhappy, edge),
   reviewed by the **spec-reviewer** subagent. Criteria cite the ADRs behind them, and each ADR lists the
   stages it applies to. A human approves the spec in one of two ways (`specFlow`): **merge** (the default: you
   push, review and **merge the MR — merged means approved**; no remote: merge the `spec/<stage>` branch
   locally) or **branch** (one person: the spec is a commit on the work branch, and you approve it in the
   chat). Until then **spec-gate** blocks every code edit for the stage.
   Setup work with nothing to see — scaffold, tooling, CI — gets a **light spec** instead: a checklist, each
   item with the command that proves it; no review, not traced to tests.
3. **`/plan <stage>`** on a branch named after the stage (`A0-ingest` — the gates read the stage from it):
   `.claude/tmp/<stage>/subtasks.json`, every criterion → a task with a `verify` command and a tier (S/M/L)
   that picks the implementer's model. Until it exists **spec-gate** keeps code closed: in the first trial
   `/plan` was never called, and nothing checked the "done".
   **Requirements change?** The spec changes first, in the same branch: a `docs(<stage>): spec — …` commit with a
   "## Changes" entry, then tests and code. spec-gate keeps code closed while the spec has uncommitted
   edits or an unexplained change — so history always shows the spec before the code it explains.
4. **Tests first**, named with criterion ids, written in a run of the runner. The implementer's
   rules ask for the test first; no program checks that order. **cheat-guard** blocks adding skipped tests or
   suppressed checks.
5. **One task at a time** by the **implementer** role; **`.claude/bin/verify`** is the only
   thing that marks a task of `subtasks.json` as passing.

## Drift — measured like a service

Tests catch a broken feature. Two more kinds of drift are measured the way you would monitor a server:

| Server | Here |
| --- | --- |
| SLI — a metric | file size and new dependencies of the code this branch changed; complexity, if `health` names a command; layer imports, if `layers` is set |
| SLO — a target | `slo` / `health[].max` in `gates.json`; `layers` boundaries |
| Breach → stop releases | in a run of the runner, the step `norms` stops: fix it, or accept it with a reason (`agent-stack resume <run-id> --accept-norm "<reason>"`) and record why in an ADR. Outside a run a breach stops nothing |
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
| `stagePattern` | bash regex on the **branch name** (its last `/` segment); capture group 1 is the stage id, and the spec lives at `<specsDir>/<group 1>/SPEC.md`. Default `^([A-Za-z]+[0-9]+)([-_.]\|$)`: branch `feat/A0-ingest` → `docs/specs/A0/SPEC.md`. To name specs after features, `^f-([a-z0-9]+(-[a-z0-9]+)*)$`: branch `f-request-review` → `docs/specs/request-review/SPEC.md`, and `fix-typo` is no stage. Stage ids with `-` cannot appear in Python test function names, so name such tests with a string (`pytest.mark.parametrize` ids, a docstring) or keep `A0`-style ids |
| `openPaths` | paths editable without a spec; the list is in the `gates.json` seed |
| `protectedGlobs` | generated files and lockfiles — never hand-edited |
| `packageManager`, `forbiddenPackageManagers` | the one package manager, the blocked ones |
| `installPatterns`, `cheatPatterns` | what counts as an install / a cheat (POSIX regex) |
| `commands.test`, `commands.lint`, `lintMatch` | test command; per-file lint command with `{file}`; files to lint |
| `commands.testFile` | optional; a prefix that runs the test files given after it (for example `pnpm vitest run`). The implement role may run it with any arguments, to check one test file |
| `commands.build` | optional; a build command. The step `evidence` runs it first, in the same temp copy, before the Show command. A red build makes the end run red, and the Show command does not start. Empty by default |
| `commands.related` | optional; a command with a `{files}` placeholder (for example `pnpm vitest related --run --passWithNoTests {files}`). The default `task` workflow runs it after the review, right before the commit. `{files}` is the test files (under `testGlobs`) that import a changed file directly, shell-quoted: a static import or require of its relative path. With no such test the check is skipped. If a changed source file is not JS or TS, or a `tsconfig.json` or `jsconfig.json` sets `compilerOptions.paths`, `{files}` is the changed source files instead. Keep `--passWithNoTests`: a changed file that no test imports, or the command's own filter (for example `--project`), can leave no test to run. Empty by default |
| `commands.full` | optional; the full check, for example a command that runs the fast and the slow tests. The runner runs it only where a step of a workflow names it; no default workflow does. `run.checkTimeoutMin` limits its time. If you set `run.allowedCommands`, add this command there. Empty by default |
| `testGlobs` | where `trace` looks for tests that name criteria; also the old tests that a task of the runner may not change |
| `glossary` | the glossary `trace` checks spec Terms against: each `- **Term**` in a spec's `## Terms` is a headword there or is marked `(local)`. Default `docs/GLOSSARY.md` when it exists; `""` turns the check off. Optional, not in the seed |
| `slo` | code-health limits on changed files: `maxFileLines` (400), `newDependencies` (null = report only) |
| `health` | project metrics: `[{"name": "complexity", "command": "… {files} …", "max": 0}]` — detected for ESLint and ruff |
| `preflight` | checks before a push, for a preflight script of the project; the harness does not run them: `[{"name": "typecheck", "command": "pnpm typecheck"}]`. Optional per item: `scope` (`all` or `release`), `slow`. Optional, not in the seed |
| `docsLayout` | where Markdown files belong; `health` lists a changed `.md` outside these globs (a hint, never a block). Root-level `*.md` always fits. Set for a monorepo (see below), empty otherwise |
| `codeBy` | `"driver"` (default, in the seed): only a live run of the runner on this branch may edit code; a chat does not. `"anyone"` is the emergency exit: a human sets it to let the chat edit code |
| `specFlow` | how a human approves a spec: `"merge"` (default, for a team: the spec branch is merged into the base branch) or `"branch"` (one person: spec, plan and code in the current branch; the spec is committed there and the human approves it in the chat). Optional, not in the seed |
| `language` | the operator chat's language: `{ "chat": "ru", "terms": "en" }`; both default to `en`. Optional, not in the seed |
| `sandbox` | `allowedDomains`: the domains Bash may reach inside the OS sandbox. `generate` seeds it from detection (the package manager's registry, plus `github.com` and `api.github.com` for GitHub); `update` reads it and writes it into `settings.json`. An empty list means Bash has no network. To add a domain, edit the list, then run `update` |
| `run.allowedCommands` | the allow list: the commands the runner may run as checks (a task's verify, the test and lint commands). A command outside the list is refused: it does not run and the run stops as `blocked` (the old driver called this `refused-command`). To add one, put it in the list, for example `"run": { "allowedCommands": ["pnpm vitest run", "pnpm tsc --noEmit"] }`. Optional |
| `run.operatorAnswers` | the answers that the operator chat gives itself, with no popup: a list with any of `accept`, `allow-test` and `accept-norm`. Absent or empty: a human gives each yes. More money, a changed rule file and `accept` of a run with no guarantees always wait for a human. See **Human on the loop** in [The runner](#the-runner-agent-stack-start). Optional, not in the seed |
| `run.watchedFiles` | files or folders, relative to the project root, that the runner watches like a rule file: for example the baseline or suppression file of a ratchet check. If a role changes or creates one during a run, the runner stops the run and names the file. The runner ignores an absolute path and a path with `..`. Optional, not in the seed |
| `run.wall` | optional; default `""` (off). The command of the tool `srt`, for example `"run": {"wall": "node_modules/.bin/srt"}`. When set, each role call and each check command runs inside the wall. See **The wall** in [Limits](#limits--read-before-trusting-it). Not in the seed |
| `layers` | architecture boundaries, empty until an ADR sets them: `[{"name": "domain stays pure", "files": ["src/domain/*"], "forbid": ["infra/"], "adr": "docs/adr/0011-layers.md"}]`. While it is empty, arch-guard checks nothing |

**The settings by group.** `generate` and `update` deploy `.claude/gates.schema.json` next to `gates.json`, and
`gates.json` points to it with `"$schema": "./gates.schema.json"`. An editor then shows these words, the allowed
values and the default of each key. Unknown keys are allowed; the runner and the hooks ignore `$schema`.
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
| commands and checks | `testGlobs` | The case-globs of test files; trace looks for criteria there and the runner stops a task that changes an old test. |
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
| protection | `codeBy` | Who may edit code: driver (only a live run of the runner) or anyone (the emergency exit, set by hand). |
| protection | `protectedGlobs` | The case-globs of generated files and lockfiles; they are never hand-edited. |
| protection | `installPatterns` | The patterns of install commands; guard-bash asks (interactive) or denies (autonomous). |
| protection | `cheatGuard` | Turns cheat-guard on or off. |
| protection | `cheatPatterns` | The patterns whose count must not grow in an edit, such as skipped tests. |
| protection | `sandbox` | The network of the OS sandbox for Bash. |
| models | `routing` | Which model and effort each task runs on, by size S, M, L (low, medium, high), and for retry, risky and scout. The runner does not read it: `.agents/switchboard/roles.json` holds the model and effort of a role. |
| run | `run` | The settings of the runner (`agent-stack start`). |
| run | `planted` | The settings of `agent-stack planted`. `generate` does not write this key. |
| run | `hidden` | The settings of the step `hidden` of the end run of a story. See [Hidden checks](#hidden-checks-of-a-story). `generate` does not write this key. |
| run | `hidden.command` | A command with `{file}` that runs one check file, for example `pnpm vitest run {file}`. Empty by default. |
| run | `hidden.dir` | The folder of the hidden checks. Default `tests/hidden`. |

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
| `agent-stack story <plan-run-id>` | The runner: run all tasks of an accepted plan, then one end run (a review of the whole story, and the full tests if the settings say so). Each end writes the story report. Goes on after a stop with the same command. `--from <n>` or `--from end`: you did the earlier tasks by hand. See [The runner](#the-runner-agent-stack-start) |
| `agent-stack accept <run-id>` | Accept a finished run: shows its commits and files, asks a human for `yes` (`--yes` when there is no terminal) and writes the mark in `.agents/accepted/`. `--popup`: the yes comes from the popup of Claude Code, or from the operator chat when `run.operatorAnswers` names `accept` |
| `agent-stack resume <run-id>` | Go on with a stopped run: `--comment <text>`, `--allow-test <path>` (repeat), `--accept-norm <reason>`, `--more-usd <n>`, `--rule-file <path>` (repeat), `--popup` |
| `agent-stack switchboard` | Check the switchboard and print one line for each workflow; `--diagram` prints Mermaid. Writes nothing |
| `agent-stack stats` | How the runner worked, read from the journals of its runs: runs, ends, stops, steps green at the first attempt, work and wait seconds, costs. `--since <YYYY-MM-DD>`, `--csv <file>`. It changes no journal; with `--csv` it writes that one file. See [The runner](#the-runner-agent-stack-start) |
| `agent-stack metrics` | Write three tables (`evals.csv`, `defects.csv`, `health.csv`) into `docs/metrics/`; `--out <dir>` for another folder. What each column means: [docs/metrics/README.md](docs/metrics/README.md) |
| `agent-stack planted [--yes]` | Measure how many planted defects the checks and the reviewer catch. See [Planted defects](#planted-defects-agent-stack-planted) |

The old driver was removed in 0.7.3. The last published version with it is 0.6.14 (tag `v0.6.14`); the last commit
with it is `41751d86` (0.7.2, never tagged). To update, see [CHANGELOG.md](CHANGELOG.md), 0.7.3.

### Planted defects: `agent-stack planted`

`agent-stack planted [--yes]` plants each defect of `evals/planted/defects.json` alone, runs the checks of a task, and
gives the reviewer each diff twice: with the report of the writer and without it. It prints one table, by type of
defect, and writes a results file under `evals/planted/results/`.

- **Temp copy.** All work happens in a temp copy. The real tree does not change, except the new results file.
- **Bases.** Each defect belongs to a base: a real commit made by the runner. The bases lie outside git, in
  `planted.bases`. The operator makes each base file by hand from the `state.json` of a finished run.
- **Cost.** The command prints one estimate line first and asks `[y/N]`. `--yes` skips the question. It stops at
  `planted.maxUsd`.

The settings, in `gates.json`:

| Key | Default | Meaning |
| --- | --- | --- |
| `planted.bases` | `.claude/tmp/planted/bases` | The folder of the base files. Git must ignore it |
| `planted.maxUsd` | 40 | The money limit of one measure |
| `planted.maxMin` | 240 | The time limit of one measure, in minutes |
| `planted.lineSlack` | 3 | How many lines from the planted lines a finding may be and still count |
| `planted.prepare` | empty | A command run once in the copy. It must bring the dependencies, for example an install or a copy of `node_modules` |

### Hidden checks of a story

The step `hidden` of the end run of `agent-stack story` runs checks that the writer of the code never saw. The role
`acceptance-writer` writes one check file for each criterion of the accepted spec, in a temp copy of the project at the
start commit of the story. The program runs the files in that copy first. Then it runs the same files on the result of
the story. Each check decides by its exit code: 0 passed, 1 red, any other code did not start. A red check makes the end run red.

- **Hidden store.** The checks are kept in `~/.agent-stack/hidden/<project key>/<plan-run-id>/`, outside the project.
  Its reads stay open until gate G5: a role is not isolated yet.
- **Naming rule.** The file of criterion `AC-<n>` holds `AC-<n>` as a whole word in its name, for example
  `tests/hidden/hidden1-AC-3.test.ts`.

Two flags of `agent-stack story <plan-run-id>`:

| Flag | What it does |
| --- | --- |
| `--set-aside AC-<n> --reason "<text>" [--popup]` | A human at a terminal, or the operator chat with `--popup`, sets a red check, or a check that did not start, aside with a reason. The entry goes to `.agents/accepted/hidden-<plan-run-id>.json` and counts only while the spec is the same. Then the same command goes on with the story. |
| `--new-hidden` | Use it after a changed spec. It removes the hidden store of the story, and the next end run calls `acceptance-writer` once more. It also removes a store that cannot be read. With no store, a store that is not complete, or the same spec, it exits 1 and changes nothing. |

**How a project gets the step.** The default switchboard of `generate` has neither the step nor the role.
`generate` and `update` install `.claude/agents/acceptance-writer.md`. The project then:

1. adds the role `acceptance-writer` to `.agents/switchboard/roles.json`;
2. adds the step `{ "step": "hidden", "run": ["hidden"] }` to its end workflow;
3. adds `hidden.command` to `.claude/gates.json`.

**Known limits.**

- Vitest exits 1 for a test file that does not load, and also for a red test (checked on macOS on 30/12/2026). The
  program cannot tell a broken check from a red one, and it does not parse the output of a test tool. Such a check
  shows as red, one fix run is spent, then the operator sets it aside.
- A story that changes its own spec cannot pass the step `hidden`: the store keeps the sha256 of the spec text that
  `acceptance-writer` read.

### Real run of a story

The step `evidence` starts the Show command of the plan once, in the end run. It runs in a temp copy of the project at
HEAD, after the checks and the step `hidden`, and before the review. The Show command is the line `Show:` of `PLAN.md`:
a command a human types to see the changed behaviour (see the plan-writer role).

**How a project gets the step.** `generate` does not add it. A project adds
`{ "step": "evidence", "run": ["evidence"] }` to `story-end` by hand. Then plan-check asks every plan for a Show line.

- **Build.** `commands.build` is optional. It runs first, in the same copy. A red build makes the end run red, and the
  Show command does not start.
- **Red.** A wrong exit, or a stop by a time limit (`run.checkTimeoutMin`, `run.checkSilentMin`), makes the end run red.
  The story then starts its fix run.
- **Evidence file.** `.claude/tmp/workflow-runs/<run-id>/evidence.md`. The story report gets the same text in the section
  `## Real run`, with the line `File: <path>`. The program writes every value; no role does.
- **The PR.** The operator copies the evidence file into the description of the PR. No step writes to GitHub.

**Known limits.**

- Masking is a filter, not a wall. The listed forms of a secret are masked. Any other form stays in the file. A key block
  that lost both its `BEGIN` and its `END` line in the kept lines is not masked.
- The real run has the rights of a check. The container mode (gate G5) gives a wall.

## Limits — read before trusting it

- **The money limit is no exact wall.** The runner checks it before each role call and gives the call what is left. How far
  Claude Code lets one call go past it is not checked. The dollar is a computed price, not a bill. A workflow with no
  `limitUsd` has no limit.
- **Cleanup has known limits.** The runner finds a leftover process by the run mark in its environment. It does not
  find one started with `env -i`, `sudo`, launchd or docker, or on macOS an orphan of a system program
  (`sleep`, `sh`, `tail`). If the process list cannot be read, the run says so in a warning.

- **The wall (`run.wall`, off by default).** With `run.wall` set, the OS sandbox of the tool `srt` holds each role
  call (`claude` with its tools, hooks and MCP servers) and each check command. It does not hold the runner and
  the chat.
  - **Install:** the project installs `srt` (the package `@anthropic-ai/sandbox-runtime`); agent-stack adds no dependency.
  - **Login:** the token file `~/.config/agent-stack/claude-token` (made by `claude setup-token`) is the login
    inside the wall.
  - **Proof:** before the first role call the runner runs a wall proof. It tries four actions: a write outside the
    project (must be denied), a read of a planted secret (denied), a write into `.claude` (denied) and a write inside
    the project (allowed). The proof has 30 s. When the proof passes, the runner prints
    `wall: on (<tool>), proof passed in <n> ms`. When the wall cannot start or the proof is wrong, the runner refuses
    the run (exit 1), makes no run folder, calls no role and prints one of these lines:
    - `wall: <tool> is not found. Install it in the project, or set run.wall to "" in .claude/gates.json.`
    - `wall: no login for the wall. Run claude setup-token and save the token to ~/.config/agent-stack/claude-token.`
    - `wall: <tool> works only on macOS and Linux; this platform is <platform>.`
    - `wall: the proof failed: <action> was <result>, expected <expected>` (one line per wrong action)
    - `wall: the proof did not run: <first line of its stderr, or "no answer in 30 s">`
    - `wall: no wall file: <path>: <error>` (the wall file was not written, or the work folder has no `realpath`)
    - `gates.json run.wall must be "", a command name with no "/" or a path with "/", and hold no space; got <value>. Fix .claude/gates.json.`
  - **Known limits:**
    - the `claude` process holds the login token; its hooks and MCP servers were not checked inside the wall;
    - guard-bash refuses `rm` without its line in `.claude/tmp/delete-later.txt`, because `.claude` is not writable;
    - the workspace is not trusted inside the wall, so `permissions.allow` of the project settings is ignored;
    - srt is a beta. It was checked only on macOS (Darwin 27.2.0) with srt 0.0.84 and Claude Code 2.1.332. Linux is not checked;
    - not closed: reads of other temp folders, reads of files in the work folder (such as `.env`), and reads of a run
      folder made after the run start.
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
  - **A runner inside an outer sandbox (macOS) needs a token file.** Inside a sandbox a `claude` cannot
    read the login (the sandbox hides the keychain) and cannot start its own sandbox (macOS refuses a sandbox
    inside a sandbox). So the runner, when it finds itself inside a sandbox, gives each call the token from
    `~/.config/agent-stack/claude-token` and turns that call's own sandbox off; the outer sandbox still holds
    every process the call starts. Make the file once: run `claude setup-token` in a terminal and save its output
    there (`chmod 600`). Without the file the call fails and says so. Limits: Bash in the repo can read that
    file, and every process a call starts has the token in its environment, so a command that prints the
    environment can put it into the run's `calls/` record (the token makes model requests only, for a year);
    Linux is not handled; the runner finds the outer sandbox by asking the OS, and
    `AGENT_STACK_OUTER_SANDBOX=0` skips that check.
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
  - `sandbox.excludedCommands` runs a command outside the sandbox. `generate` and `update` write two entries, for the popup
    yes only: `agent-stack accept * --popup` and `agent-stack resume * --popup`, the same in each project. Your own entries
    stay after them. In the project of agent-stack `update` takes the two old `node bin/cli.mjs … --popup` entries out.
    Nothing wider is written (ADR 0022).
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
  runs it. If no test imports a changed file directly, the runner skips the check.
- **The related check falls back for non-JS files.** If a changed source file is not JS or TS, or a
  `tsconfig.json` or `jsconfig.json` sets `compilerOptions.paths` (or cannot be read), `{files}` is the changed
  source files.
- **A role cannot delete or rename a file.** The implementer marks it `@deprecated delete: <reason>`, removes its
  imports and goes on; for a rename it writes the new file and marks the old one, which keeps its content (an old
  test file still runs). A file that cannot hold a comment (strict JSON) is only named in the report. Only a human
  deletes, with `agent-stack clean-deprecated`, which refuses a marked file that is still imported. guard-bash
  refuses a delete command of a subagent or a role and writes it to `.claude/tmp/delete-later.txt`. If a role of
  the runner still deletes a file, the program puts it back (from the tree before the call) and says so in a warning
  (old tests and check configs keep their own stop). `agent-stack clean-deprecated` prints the refused commands after
  the marked files, and with `--yes` it empties that list; it never runs them.
- **The runner refuses an empty command.** A step whose command in `gates.json` has no text, or that runs only the
  command of the task with no `--verify`, does not start. A run whose code no check saw, or only `lint`, ends as done and says
  `NO GUARANTEES`.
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
    that runs one (`"setup": "pnpm install"`) is not caught. In a run of the runner a changed or new script, a
    changed dependency or a changed check config stops the run;
  - manifests other than `package.json` (`pyproject.toml`, `Cargo.toml`, `go.mod`) are not compared, and a
    lockfile edited through Bash is not caught.
- **The MCP catalog is not maintained:** most entries run `npx -y` without a pinned version, and
  `server-github` is archived upstream. Check an entry before `mcp install`.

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
