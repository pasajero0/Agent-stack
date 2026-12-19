# 0021. A story is a list of usual runs, and its settings are data

- **Status:** Accepted — the Owner ordered the story command and its automatic mode in the chat, 2026-12-17; the form below
  was chosen by the chat in that mode, and the Owner checks it with the pull request of 0.7.1
- **Decided:** 2026-12-17
- **Recorded:** 2026-12-17
- **Applies to:** `src/runner/`, `.agents/switchboard/`
- **Changes:** nothing in ADR 0020; it adds one file to the switchboard

## Context

- The runner runs one workflow for one task text. A script of the chat held the order of the tasks of the first real story.
- Each task ran the full tests: 21 of the 56 minutes of that story were full tests after a lint error (defect 212).
- The review of a task sees one task. The review of the whole story, made by hand, found five real defects (213, 214).
- `accept`, `resume` and the guards work on one run, and they are tested.

## Decision

1. A story is a list of usual runs: one for each task, one that judges the whole (the end run), and one for a repair (a fix run).
   Each has its own id, folder and journal. `resume` answers a stop of each of them. It only learns to keep two new facts of a
   run: the commands it leaves out, and the commit from which a reviewer sees the work.
2. The settings are one file, `story.json`, named by the index of the switchboard: what it starts after, which commands wait for
   the end, which workflow judges, which workflow mends, and how often.
3. The workflow that judges is an ordinary workflow of `workflows.json`. Where the full tests run is therefore a line of data:
   with `test` in it they run here, without it they are left to CI.
4. The program keeps the ids of the runs, the branch, the commit where the story began and the tasks that a human did by hand.
   Whether a task is done is read from the state of its run and from git.
5. The same command starts a story and goes on with it. One option, `--from <n>` or `--from end`, is the way out of each state
   that the program cannot judge: the human says what is done, and the program goes on after it.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| A workflow `story` with a step that holds the tasks | A step would hold whole runs with their own attempts, stops and commits; `resume`, the journal and the guards would all need a second level. |
| A second set of workflows without the full tests (`story-task`, `story-docs`) | Two copies of each order of steps; a change in one is forgotten in the other. |
| The end as steps of the last task | The reviewer would see one task only, and a red end would undo a task that is good. |
| The program pushes and watches CI | The program has no right to push, and it would need a key for GitHub. The operator can watch the build today. |

## Consequences

- The end run ends as a stop when it is red, so `agent-stack stats` counts it as a stop of the workflow `story-end`.
- A human who does not agree with the end run answers it with `resume --comment`; the program never overrules a reviewer.
- A repair that must change a test of an earlier task stops for a human, as each change of an old test does.
- A switchboard that has no `story.json` works as before; only `agent-stack story` is refused.
