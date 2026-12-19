---
stage: story1
---

# The runner runs a whole story: `agent-stack story <plan-run-id> [--from <n>|end]`

## Purpose

Goal (the human's words): "a story is there to do the tasks, run the local tests of the changes, and only at the end the full
tests; they can also run on CI, and we watch the build."

**Now.** The runner runs one workflow for one task text. The order of the tasks of a plan is held by a script of the chat or by a
human. Each task runs the full tests (6 to 7 minutes in this repository). Nobody reviews the whole story: in `runstats1` the
reviews of the tasks missed what the review of the whole found (defects 211, 213, 214).

**After.** One command takes the tasks of an accepted plan one after the other. Each task is a usual run of the runner. A task
leaves out the commands that the switchboard keeps for the end. After the last task one more run judges the whole story. When
that run is red, the program starts one task that mends it, and judges again. After a stop the same command goes on.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | yes | The settings of a story are data in the switchboard; only a human changes them |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | yes | A story is a list of usual runs. `accept` and the guards stay as they are; `resume` only carries two new facts of a run (AC-7) |

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, workflow, runner, step, role, story, switchboard, operator, resume.

- **Plan run** (local): the run of a plan workflow that a human accepted. Its id names the story.
- **Story file** (local): the file that the key `story` of `switchboard.json` names, `story.json` by default.
- **Story state** (local): `.claude/tmp/workflow-runs/story-<plan-run-id>.json`, written only by the program.
- **Review base** (local): the commit from which a role that only reads sees the work. For a usual run it is the start of the
  run. For an end run it is the last accepted commit of the plan run, so work that a human did by hand is seen too.
- **End run** (local): the run of the workflow `end` that judges the whole story. It writes no file and makes no commit.
- **Fix run** (local): the run of the workflow `fix` that mends what an end run found.
- **Red end run** (local): an end run that stopped because its last step ended `red`. A stop for another reason (a rule file
  changed, the lock was lost, the load was too high) is not red, even when a step was red before it.

## Contract

`story.json` of the default switchboard:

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

| Key | Required | Meaning |
| --- | --- | --- |
| `after` | yes | the workflows whose accepted run is a plan of a story |
| `atEnd` | yes, may be empty | names of commands that a task of a story leaves out |
| `end` | yes | the workflow of the end run |
| `fix` | yes | the workflow of a fix run |
| `fixes` | yes, whole number from 0 | how many fix runs one call of the command may start |

The default `workflows.json` gets the workflow `story-end`: the step `review` (role `code-reviewer`), then the step `checks`
(`run: ["test"]`). Neither step has `onRed`.

Where the full tests run is a choice of the human: with `test` in a step of `story-end` they run on this machine; without it they
are left to CI, and the command says so.

## Criteria

Settings:

- **AC-1:** When `switchboard.json` has the key `story`, the program reads that file and checks its shape. A missing key, an unknown key or a wrong type is one mistake line that names the file and the key. A switchboard with no key `story` stays valid, and `start` works as before. A mistake in the story file is a mistake of the switchboard: `start` and `resume` are refused too, as with each other file of it.
- **AC-2:** `agent-stack switchboard` names a mistake when: a name in `after`, `end` or `fix` is not a workflow; a workflow of `after` or `fix` has no commit step; the workflow `fix` has no step that runs `task-verify`; `end` or `fix` has a gate in `gates`; the workflow `end` has a commit step, a step that runs `task-verify` or `generate`, or a step whose role may write; a name in `atEnd` is not a filled command of `gates.json` (also when that file cannot be read), or is a built-in name; a name is twice in `after` or in `atEnd`. Each line says what to write.
- **AC-3:** `agent-stack switchboard` prints one line for the story: what it starts after, what a task leaves out, the workflow of the end, the workflow of the fix and the number of fixes.
- **AC-4:** `generate` and `init` write `story.json`, the key `story` of the index and the workflow `story-end`; the schema of the file goes to `schema/`. A command that is empty in the project is left out of `atEnd` and of `story-end`. `update` changes no file of an existing switchboard except `schema/`, and names the missing key `story` and the missing workflow. When a command that the default leaves to the end was empty and is filled later, one line of `agent-stack switchboard` says to add it to `atEnd` and to a step of the workflow `end`, until it is in `atEnd`.

One run as a part of a story:

- **AC-5:** A job can name commands to leave out. A step does not run them, and the journal does not list them. A role that only reads is told which commands of the workflow wait for the end, and a warning of the run names them. A step keeps all its commands when leaving them out would leave it nothing to run: no name at all, or only `task-verify` for a task with no verify command.
- **AC-6:** A job can name a review base. A role that only reads gets the diff from it, and a command with `{files}` or `{file}` gets the files that changed since it. The guards of the run still compare with the start of the run.
- **AC-7:** A run that stopped and goes on with `agent-stack resume` keeps the commands it leaves out and its review base. A state of 0.7.0, which has neither, still goes on. The resume is refused when the review base of the state is not a commit of this repository or not an ancestor of the base of the run, and when a left-out name of the state is not in `atEnd` of the story file now. A resume that carries one of these facts says it in a warning of the run: the state is a file, so a human must see what it takes away.
- **AC-8:** A diff from a review base of more than 400 000 characters is cut at a file border. The text then names each file that is left out and says to read it. A diff of 400 000 characters or less is whole.

Start of a story:

- **AC-9:** `agent-stack story <plan-run-id>` is refused, with no run started and no file written, when: the id is not a run id; a human did not accept that run; its workflow is not in `after`; its accepted commits are not in the history of HEAD; HEAD is detached or the branch is the base branch of `gates.json`; the accepted run has not exactly one `PLAN.md`; the switchboard has no story file or has a mistake.
- **AC-10:** The command is refused in the same way when the plan has no task, has two tasks with one number, or has a task with no workflow, text or verify; or when a task names a workflow that does not exist, has a gate, has no commit step or does not run `task-verify`. One line names each such task. It is refused too when the story file has `fixes` above 0 and a step of the workflow `fix` runs only `task-verify`: a fix run after a red review has no verify (AC-24), so it could never start. The line names the step and says: add a command to the step, or set `fixes` to 0.
- **AC-11:** On the first call the command is refused when the accepted files differ between the last accepted commit and HEAD. On a later call they are compared at the commit where the first call began, so a commit of a task that touches an accepted file does not block the story. A first call with `--from` is not refused for this: a warning names the files that differ.
- **AC-12:** The tasks come from `PLAN.md` as it is in the last accepted commit, not from the file in the work tree.
- **AC-13:** The built-in check `plan-check` is red for a task with no text, for two tasks with one number and for a task whose workflow a story refuses (AC-10), so that a human is not asked to accept a plan that a story refuses.

The tasks:

- **AC-14:** The tasks run one after the other in the order of the plan, each as a run with its own id, folder and journal, in the workflow that the task names, with the verify of the task. The text of a run holds the title, the criteria and the text of the task, and the paths of the plan and the spec. Two runs of a story never get one id, also when the first one ends in less than a second.
- **AC-15:** Each task leaves out the commands of `atEnd` by the rule of AC-5.
- **AC-16:** When a task or a fix run stops, the story ends with exit 3 and starts no later run. It prints the same lines as `agent-stack start` for this stop, then how to go on after the answer (`agent-stack story <plan-run-id>`). When a run is refused or aborted, the story ends with exit 1 and prints the reasons.

Going on:

- **AC-17:** The same command goes on with a story. A task whose run is done is not run again. Its run is done when the state of the run says `done` and each commit of it is in the history of HEAD. The task text in that state may be longer than the text that the story gave: `resume` adds the answers of a human. A done run of a task or of the end counts only when its state leaves out what the story gave and has the review base that the story gave; leaving out less is no difference. Else the command names the difference and counts it as not done: a task by the way of AC-20, an end run by a new end run.
- **AC-18:** A task whose run left no state (the start was refused, or the run was killed before its state was first written) counts as not started: the next call starts it with a new run. The same holds for a fix run; then a new end run comes first. A state of a run that is there but cannot be read is not "no state": the command starts nothing, names the file, prints the way of AC-21 and ends with exit 1. Within one call no run is started twice for the same reason: when HEAD moved while an end run of this call was at work, the call stops with exit 3 and starts no second end run.
- **AC-19:** When the last run of the story is the run of a task or a fix run that stopped, was aborted or was killed, and nobody went on with it, the command starts nothing, prints the `resume` command of that run, then the way of AC-21, and ends with exit 3. When that run is at work in another process, it is refused with the pid.
- **AC-20:** When the state of a task says `done` and a commit of it is not in the history of HEAD, the command starts nothing, names the task and the commit, prints the way of AC-21 and ends with exit 1.
- **AC-21:** `--from <n>` says that a human did the tasks before the number `n` by hand, and `--from end` says it of all tasks. A task whose run is done and has its commits in the history of HEAD stays done in each case, before and after `n`. Each other task before `n` counts as done by hand, in this call and in each later one: a warning names it, and the text of the end run names it too. The program forgets each run that is not done of task `n`, of a later task, of a fix and of the end, and goes on with the first task that is not done, or with a new end run. A number that is not a task of the plan is refused, and so is the option while a run of the story is at work in another process, or while the work tree has uncommitted files (they may be the work of the stopped run; the refusal names them and says: commit them, put them aside with `git stash`, or go on with `resume`). No commit and no file of the work tree is touched.
- **AC-22:** On another branch than the one the story began on, the command is refused.

The end:

- **AC-23:** After the last task the program starts an end run with the review base of the Terms and with no verify. Its text names the plan and the spec, lists each task with its commits, and says what to look for: a criterion that is not met, a rule or a text that two tasks copied, an edge path that ends in a crash or in lost data, a test that another task made weak.
- **AC-24:** When the end run is red and a fix is left, the program starts a fix run whose text holds what the end run found, then a new end run. When a command of `gates.json` was red, that command is the verify of the fix run. When a review or a built-in check was red, or the command has `{files}` or `{file}`, the fix run has no verify. A fix run leaves out the commands of `atEnd` by the rule of AC-5.
- **AC-25:** When the end run is red and no fix is left, the story ends with exit 3 and prints what was found. It prints that a human mends it, commits, and calls the command again. When a review was red, it prints the second way too: a human who does not agree answers with `agent-stack resume <end-run-id> --comment "<answer>"`, then calls the command again. It also names the commands that did not run because the review stopped the end run before them. When a fix run stops without a commit, HEAD is where the end run stopped and the work tree has no change, the human gets the same second way, with `--from end` at its end (in any other state `resume` would refuse the end run). Each call of the command has the number of fixes of the story file.
- **AC-26:** When the last run of the story is an end run that is not done, or a fix run that is done, the next call starts a new end run first. A fix run follows only from a red end run of the same call.
- **AC-27:** When an end run stopped for another reason than red, no fix run follows: the story ends with exit 3 and prints the reason. When the end run was aborted or refused, it ends with exit 1.
- **AC-28:** An end run that is done ends the story, also when a human brought it there with `resume`. The command prints `story done`, the number of tasks, runs and fix runs, the commits, the minutes of work and the cost of these runs, names each run that had no guarantees, and ends with exit 0. A cost that is not known for a step is said as not known, never counted as 0.
- **AC-29:** When a command of `atEnd` runs in no step of the workflow `end`, the last lines name it as not run and say that the human pushes the branch and CI decides.
- **AC-30:** A story that is done is not run again: the command says so and ends with exit 0. When HEAD is not the commit that the last end run saw, it starts a new end run.

Safety:

- **AC-31:** The story state is written before each run starts, with the id of that run, by a temp file and a rename. How a run ended is never written there: the state of the run says it. A kill at any point loses no run: the next call finds it in the state.
- **AC-32:** A story state that cannot be read, or that is not the state of this plan run, is refused and not overwritten. The refusal names the file and says: move it away, then call the command with `--from <n>`.
- **AC-33:** One story command works at a time in a repository. A second call while the first one is alive is refused with its pid and writes nothing, also between two runs. What a dead call left does not block the next one.
- **AC-34:** The program never pushes, never opens a pull request, never accepts a run and never answers a stop.
- **AC-35:** Inside the sandbox of Claude Code the command is refused with the same line as `agent-stack start`.
- **AC-36:** A signal (Ctrl-C) ends the run that works and starts no later one.

## Not in this story

- The program does not watch a build of CI. After a red build a human or the operator starts `agent-stack start task "<what CI found>"`.
- The program does not run the test of a task before the code. It stays a candidate in the roadmap.
- No parallel tasks, no push, no pull request. The diagram of `agent-stack switchboard --diagram` does not draw the story.

## Documents

- `README.md`, section of the runner: the command, the story file, what happens at the end, how to go on after a stop.
- `CHANGELOG.md`, entry 0.7.1. `docs/architecture.md`: the place of the story.
- `docs/GLOSSARY.md`: end run, fix run, story state, review base; and at **Story** the second meaning beside the old driver's: in the
  runner a story is the tasks of an accepted plan, then the end run.

## Verification

- `pnpm typecheck`, `pnpm lint`, `pnpm check:dead`, `pnpm check:deps`.
- Each criterion has a test whose name starts with `story1 AC-<n>:`; `.claude/bin/trace story1` passes.
- Live, in the Owner's terminal: one story of two small tasks with the real Claude Code.
