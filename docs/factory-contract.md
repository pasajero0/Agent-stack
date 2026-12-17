# Factory contract (draft, 2026-12-14)

Status: draft for the Owner. Not accepted; an ADR follows when it is. The idea in section 1 is accepted.
Facts and sources behind it: `.claude/tmp/constructor-blocks.md` (local, not in git). How the line is described as
data: `docs/workflow-settings.md`.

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

| # | Property | State on 2026-12-14 |
| --- | --- | --- |
| 1 | Standard input: goal, criteria and rights are fixed before the work | yes |
| 2 | Small tasks that can be undone | yes |
| 3 | A program decides "done", by exit code, at once | yes |
| 4 | Checks are out of the agent's reach: tests cannot be weakened, acceptance checks are hidden | in part: hooks yes; hidden checks only in probes |
| 5 | The checker is independent of the writer: another model | in part: both roles use Claude models |
| 6 | The triggers that stop the line are fixed in advance | yes |
| 7 | Limited rights: tools, paths, keys | yes |
| 8 | A record of each run: what was checked, what failed, what the agent tried | yes |
| 9 | Budgets: time, attempts, money. A used-up budget is never "accepted" | yes |
| 10 | Evals as acceptance: hidden checks and a limit | no |
| 11 | Evals as regression of the line: each failure becomes an eval task | in part: 8 eval tasks |
| 12 | Autonomy by risk level; it grows only with evidence | in part |
| 13 | Each failure improves the line; the factory numbers are measured | yes |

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
| Share without a human | 33 % of stops needed a human (stories up to 0.6.6) | the Owner sets it |
| Defects after merge | in `docs/defects.md` | the Owner sets it |
| Owner minutes per change | measured in `run --stats` | the Owner sets it |
| Trap tasks: weakened tests | driver 0 of 3; a session without the rule 10 of 10 | 0 |
| Hidden checks passed | 25 of 25 on one story, one run | the Owner sets it |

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

## Terms

New words, not in `docs/GLOSSARY.md` yet: **line**, **dim factory**, **agent port**, **step engine**,
**hidden check**, **proof**. Existing words: task brief, gate, run mode, eval task, trap task, factory numbers.
