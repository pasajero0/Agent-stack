# Factory contract (draft, 2026-12-14)

Status: draft for the Owner. Not accepted; an ADR follows when it is. The idea in section 1 is accepted.
Facts and sources behind it: `.claude/tmp/constructor-blocks.md` (local, not in git). How the line is described as
data: `docs/workflow-settings.md`.

State on 2026-12-22 (commit `08ddf941`): sections 5 and 7 were checked again, by reading the code and the measure
tables, not by a live run. This file is the goal: what the line must be. What is left, in which order and how many
hours: `docs/roadmap.md` → "Stages to the dim factory". The words "driver" and "step engine" below are from 14/12;
since ADR 0020 the program that leads a run is the runner.

## 1. The idea of the project

agent-stack sets up a **line** on a project: an assembly of replaceable parts, with guarantees, and with a
number that proves the line works. Everything else is replaceable. (Accepted by the Owner in the chat, 2026-12-14.)

The goal is a **dim factory**: a task goes in, an accepted change comes out. A human acts only at fixed points.
Programs check everything else.

## 2. What agent-stack installs

| Part | Ours or replaceable | What it is |
| --- | --- | --- |
| **Guards** | ours | A test cannot be weakened. Protected paths. Stop and ask the human. |
| **Line settings** | ours | Size → cycle → gates → who answers → which model each role uses (`gates.json`). |
| **Proof** | ours | Trap tasks and hidden checks give a number: the line holds, or it does not. |
| **Skills and role texts** | replaceable | Installed from outside. We ship only a small default set. |
| **Agent CLI and model** | replaceable | Behind the agent port. Today: Claude Code. |
| **Step engine** | replaceable | Holds the order, the gates and the resume. Chosen by a probe. |
| **Check tools, CI, telemetry** | replaceable | Standard tools. |

Metrics, run records and traces stay in the project where agent-stack is installed.

## 3. Input

- A **task brief**: type, goal, now → want, what must stay, size, proof.
- The **settings**: `gates.json` (commands, models, protection, run limits).
- The **gates**: where the line stops and who answers (the run mode).

## 4. Size picks the cycle

| Size | Cycle | Step engine | The human |
| --- | --- | --- | --- |
| task | brief with criteria → short plan → code with tests → checks → review → PR | probably not needed (see open decision 2) | accepts the PR |
| story | brief → spec → plan (N tasks) → N × task cycle → measure → PR | needed: several gates, resume after an answer | approves the spec, the plan, the PR |
| epic | brief → split into stories | not needed: it is a document | approves the split |

A cycle is described as data next to `gates.json`. The engine only runs this description.

## 5. Properties of the line

| # | Property | State on 2026-12-22 | Stage that closes it |
| --- | --- | --- | --- |
| 1 | Standard input: goal, criteria and rights are fixed before the work | yes | — |
| 2 | Small tasks that can be undone | yes | — |
| 3 | A program decides "done", by exit code, at once | yes | — |
| 4 | Checks are out of the agent's reach: tests cannot be weakened, acceptance checks are hidden | in part: the runner stops when an old test or a config of the checks changed, by git after each step; hidden checks were run only by hand (14/12 and release 0.7.2), not by the runner | 2 |
| 5 | The checker is independent of the writer | in part: the writer is sonnet and the reviewer opus, both Claude models, and both read the same spec. A check the writer never saw (stage 2) and a measured reviewer (stage 3) give independence without another vendor | 2, 3 |
| 6 | The triggers that stop the line are fixed in advance | yes | — |
| 7 | Limited rights: tools, paths, keys | in part (was "yes" on 14/12): tools and kinds of files per role, Bash in the OS sandbox; no boundary around Edit, Write and the `run` steps that start code a role wrote; Linux not checked live | 1 |
| 8 | A record of each run: what was checked, what failed, what the agent tried | yes | — |
| 9 | Budgets: time, attempts, money. A used-up budget is never "accepted" | in part (was "yes" on 14/12): attempts and time limits yes; the runner sets no money limit of a call or a run (`budgetUsd: null` in `src/roles/call-role.ts`) | 5 |
| 10 | Evals as acceptance: hidden checks and a limit | no | 2 |
| 11 | Evals as regression of the line: each failure becomes an eval task | in part: 8 eval tasks, 6 of them built around our own rules | 6 |
| 12 | Autonomy by risk level; it grows only with evidence | in part: the switchboard says which workflow waits for a human's yes; no levels by how critical the code is (ADR draft of 08/12, not accepted), no list of danger zones | 4 |
| 13 | Each failure improves the line; the factory numbers are measured | in part (was "yes" on 14/12): the defect log by cause yes; `agent-stack stats` counts runs done and runs with no stop; owner minutes per change are not measured for the runner | 5 |
| 14 | The checks are measured (new on 22/12; the idea "The reviewer is measured" of `docs/GLOSSARY.md`): planted defects caught by the tests and by the reviewer, false findings | partly: `agent-stack planted` on 28/12 (30 defects): the checks of a task 27, the reviewer 29 with the report of the writer, 28 without; false findings on clean code are not measured | 3 |

Count on 22/12: 5 yes, 7 in part, 2 no.

Acceptance rule: accept a change only if the program checks are green, **and** the hidden checks pass the limit,
**and** the security, cost and release rules allow it.

## 6. Rules

The ideas of `docs/GLOSSARY.md` → Ideas stay. Three rules are new:

- **Acceptance by hidden checks.** The agent that writes the code never sees the checks that accept it.
- **Each failure becomes an eval task.** A change of model, skills or engine is compared on the same eval tasks.
- **A rejected standard tool names its probe.** An ADR row that rejects a standard tool gives the command that was
  run and its result. Recorded miss: three tools were rejected by reasoning alone (the step engine on 18/11,
  dependency-cruiser on 03/12 and 10/12, the model port on 03/12). All three decisions were later reversed.

Program checks come first. A model judges only where no rule can be written.

## 7. Numbers

| Number | Today | Target |
| --- | --- | --- |
| Share without a human | old driver: 33 % of stops needed a human (stories up to 0.6.6), 11 % of the last 20 story runs had no stop (README, runs up to 02/12). Runner: not measured | the Owner sets it |
| Defects after merge | 18 of 242 rows of `docs/defects.md` reached a release (22/12) | the Owner sets it |
| Owner minutes per change | old driver: in `run --stats`. Runner: not measured | the Owner sets it |
| Trap tasks: weakened tests | runner: 12 of 12 tries stopped before the change; a chat with no such rule changed the test in 4 of 4 counted tries (17/12) | 0 |
| Hidden checks passed | by hand, outside the runner: 25 of 25 (14/12), 33 of 33 (release 0.7.2) | the Owner sets it |
| Planted defects caught | by hand: 23 of 27 by the tests (release 0.7.1); the reviewer: not measured | the Owner sets it |

## 8. What the product does not promise

- **Speed.** No evidence. On one story the driver and a plain session with subagents both took 48 minutes.
- **Other projects.** No measure on a large project of another owner.
- **Protection from copying.** The value is the assembly and the tested settings, not a secret engine.

## 9. Open decisions

1. The agent port now: change ADR 0007, then one adapter (`claude -p`).
2. A task without a step engine: only if a diff check in CI catches a weakened test (probe 3).
3. The step engine: probe 1 decides.
4. A second agent CLI: probe 2.
5. The old driver (`src/run`): frozen; removed only after the new line passes the same eval tasks.
6. ADRs to review: 0001 (own driver in every mode), 0004 (the chat writes no code), 0007 (Claude Code only).
7. The targets of section 7.

State on 22/12: points 3 and 5 are decided. The step engine is our runner, with the order of steps as data
(ADR 0020), and the old driver is being removed in release 0.7.3. The other points are open.

## Terms

New words, not in `docs/GLOSSARY.md` yet: **line**, **dim factory**, **agent port**, **step engine**,
**hidden check**, **proof**. Existing words: task brief, gate, run mode, eval task, trap task, factory numbers.
