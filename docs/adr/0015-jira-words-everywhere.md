# 0015. Jira words for the sizes of work, in all code, files, keys and docs

- **Status:** Accepted — the Owner in the chat, 2026-12-06
- **Decided:** 2026-12-02 (the size ladder), 2026-12-03 (the commands), 2026-12-06 (everywhere, ids in words)
- **Recorded:** 2026-12-06
- **Applies to:** `src/`, `tests/`, the harness in `templates/claude/`, `gates.json` keys, CLI, output, docs
- **Supersedes:** —

## Context

- The glossary names the sizes of work in Jira's words (size ladder, 2026-12-02): **task** (one change), **story**
  (a feature), **sub-task** (one step of a story's plan), **epic**. The code was older and used other words:
  `quick` for a task, `task` for a story and also for a sub-task.
- 0.6.9 changed only the CLI (`run task`, `run story`) and taught the hooks to read both kinds of run files
  (`names: "jira"`). Inside, `steps-quick.ts` runs a task and `steps-task.ts` runs a story. Two vocabularies in one
  code base mislead the reader and the driver's own roles.
- The Owner, 2026-12-06: a rename is done everywhere or it is not done; half work is worse than none.

## Decision

1. One word per concept everywhere — code, file names, config keys, CLI, output, metrics, tests, harness, docs:

   | Concept | Word | Id | Plan file |
   | --- | --- | --- | --- |
   | one change | task | `task-1` | — |
   | a feature | story | stage id (`flow1`) | — |
   | one step of a story's plan | sub-task | `subtask-1` | `.claude/tmp/<stage>/subtasks.json` |
   | a fix of a task or a sub-task | fix | `fix-1` | — |

   Ids are words with a dash: they read without the glossary, and the dash keeps them apart from stage ids.
   The same form is used in cards, logs and commits; there is no short form.
2. `run quick` is removed: it prints that the command is now `run task` and exits 1.
3. `run.quickReviewLines` becomes `run.smallReviewLines`; `agent-stack update` moves the old key. The SLO keys
   `costPerTask`, `attemptsPerTask`, `iterationsPerTask` stay: "per task" counts task cycles.
4. Old data stays readable: a run file without `names` and a stage with `tasks.json` are read by the old words.
5. History is not rewritten: approved specs, past CHANGELOG sections, retros, the defect log, ADR texts, past
   metrics rows and `.claude/tmp/` keep the old words. The table below decodes them.
6. A guard test counts the old words outside the history paths; it may only go down, and the rename is done when
   it is zero.

## Old names (until 0.6.9)

| Old | Meaning | New |
| --- | --- | --- |
| mode `quick`, `run quick` | one change | task, `run task` |
| mode `task`, `run task` (before 0.6.9) | a feature | story, `run story` |
| `Q1`, `Q2` | a task's id in a quick run | `task-1` |
| `T1`, `T2` | a plan step's id | `subtask-1` |
| `F1` | a fix task | `fix-1` |
| `tasks.json` | the plan file | `subtasks.json` |
| `steps-quick.ts` / `steps-task.ts` | task / story steps | `steps-task.ts` / `steps-story.ts` |
| `run.quickReviewLines` | small review size | `run.smallReviewLines` |
| `runs.csv` `mode` = `quick` / `task` | task / story | `task` / `story` |

Spec stage ids are names, not modes: `Q1`, `quick1`, `v04 AC-39` stay as they are.

## Rejected

- **Rename in layers over several releases** (the 0.6.9 plan): it left two vocabularies in the code for weeks.
- **Short ids** (`T1`, `ST1`, `tsk1`): a code the reader must decode; `S1` also collides with tier S.
- **A short form for logs** (`sub-1`): a second word for the same thing; a search for one misses the other.
- **Keep `run quick` as an alias**: a second command for one thing.

## Consequences

- About 1 500 places in `src/`, `tests/`, the harness and docs change in 0.6.10 (`.claude/tmp/rename-plan.md`);
  each layer is one quick run of the driver.
- A user's `gates.json` keeps working through `update`.
- Readers of old metrics and logs use the "Old names" table here and in the glossary.
