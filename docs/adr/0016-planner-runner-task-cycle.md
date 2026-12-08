# 0016. The driver is a planner, a runner and the task cycle; a story runs its sub-tasks one by one

- **Status:** Accepted — the Owner in the chat, 2026-12-06
- **Decided:** 2026-12-06 (the Owner in the chat: «это должен быть раннер… пока оставим его последовательным»)
- **Recorded:** 2026-12-06
- **Applies to:** the driver's run flow (`src/run/engine/`), the commands `run task`, `run plan`, `run story`
- **Supersedes:** —

## Context

- A story is one run today: scout → clarify → spec + critic → plan → every sub-task → measure → accept, in one
  process with one lock (`steps-task.ts`). The planning steps already live in their own files (`steps-scout.ts`,
  `steps-spec.ts`, `steps-plan.ts`, `replan.ts`), but they start only inside a story; there is no way to plan
  without writing code.
- The task cycle (implement → checks → review → commit) is shared by both modes since ADR 0014 (`engine/cycle/`).
- What wraps the cycle — the base check, taking the next task, the final check, measure, accept — is split between
  `steps-quick.ts` and `steps-task.ts`.
- The Owner wants to plan a story first and send the spec and the plan to `main` before any code, and to run the
  plan later.
- Measures 2026-12-05/06: a story spends its time on driver checks (37 % of work in 0.6.9) and stops, not on the
  model; 7 of 21 story runs since 25/11 were cancelled, 2 of 21 ran without a stop.

- Practice (search 2026-12-06; mostly practitioner posts, one preprint — weak evidence):
  - planning and execution as **separate invocations**, not one session with a "wait for approval" step; the
    planner read-only; a separate plan phase pays off for unclear or multi-file work, and a small clear change can
    skip it (Claude Code docs on plan mode; Microsoft agent architecture guide; arXiv 2604.12147: removing the plan
    phase hurt agents, early preprint);
  - parallel agents run in **git worktrees**, one per independent task; conflicts move to merge time; a dependent
    sub-task waits for its predecessor; worktrees isolate files, not ports, databases or `.env`.

## Decision

1. The driver has three blocks on the shared kernel (run file, model call, process guard, keep-awake, gates):

   | Block | Does | Gates |
   | --- | --- | --- |
   | **Planner** | scout → clarify → spec writer (spec + critic) → plan writer (sub-tasks); replan | answers, spec, plan |
   | **Runner** | base check → the task cycle for each task of its list, in order → final check → measure | measure, accept |
   | **Task cycle** | implement → checks → review → commit, retries inside (ADR 0014) | limit |

2. Commands are made of blocks:
   - `run task "<goal>"` — the runner with one task;
   - `run plan "<goal>"` — the planner only; it ends with a commit of the spec and the plan on the story's branch,
     for the human to merge to `main`;
   - `run story --from-plan <stage>` — the runner over the approved plan;
   - `run story "<goal>"` — the planner, then the runner, in one run.
3. **The runner is sequential.** A story is one piece of connected work: it is planned and taken to the end in one
   run, under all guardrails, one sub-task after another. The plan has no "depends on" field.
4. **Parallel work happens above the runner:** several independent tasks, or several stories, each in its own git
   worktree with its own runner and branch; they merge through branches and pull requests as usual. The driver has
   no merge layer.

## Rejected

- **Parallel sub-tasks inside a story** (a queue with dependencies, worktrees and a merge step): sub-tasks of one
  story depend on each other; the time of a story goes to checks and stops, not to the model, so parallel
  sub-tasks would speed up what is not the bottleneck and load one machine with several test runs. May come back
  only by measures (a new ADR).
- **A "depends on" field in the plan now:** it serves only the rejected parallel runner.
- **Queue as the block's name:** a queue says "in order" and nothing more; runner is the part that leads a run.

## Later (an idea recorded, not decided)

- **Parallel runs in worktrees** (point 4) is recorded as the direction only. When we get to it, we decide then
  what lives in git and what does not (the `.claude/` folder is not in git today), how a worktree gets its
  harness, runtime isolation (ports, databases, `.env`, machine load), and who creates a worktree (the sandbox keeps
  `.git/worktrees` read-only). The Owner, 2026-12-06: «когда мы к ней доберёмся, тогда и решать».

## Open

- **Compare by measures:** the same plan run as (a) `run story --from-plan` and (b) the operator running its
  sub-tasks as tasks — time, cost, stops, result. This decides whether the story pipeline is worth keeping.

## Consequences

- Release 0.6.11: a planner entry and end (`run plan`), the runner as one block used by `run task` and
  `run story`, `--from-plan`. `steps-quick.ts` / `steps-task.ts` (after 0015: `steps-task.ts` / `steps-story.ts`)
  shrink to the blocks they use.
- The glossary gets **Planner** and **Runner**; `docs/architecture.md` shows the three blocks.

## Amendment 2026-12-07 (before the code)

- **Where the approved plan lives** (the Owner, 2026-12-07): `.claude/` is git-ignored, so the plan in
  `.claude/tmp/<stage>/subtasks.json` can never reach `main`. `run plan` writes the approved plan to
  **`docs/specs/<stage>/subtasks.json`**, next to `SPEC.md`, and commits both; one PR reviews them together.
  `run story --from-plan <stage>` copies it to `.claude/tmp/<stage>/subtasks.json`, the working copy where
  `.claude/bin/verify` records `passes`.
- **`run plan` is its own mode, `plan`** (operator, 2026-12-07): a plan-only run is far shorter than a story; as a
  story it would bend the story norm in `run --stats` and the metrics tables.
- **Order in 0.6.11:** `run plan`, then `--from-plan`, then docs, then a live run. The runner as one shared code
  block waits until these show it is needed.
