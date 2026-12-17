# Architecture

What agent-stack is made of, how one run goes, and where the architecture is going and why. Words follow
`docs/GLOSSARY.md`. Decisions are in `docs/adr/`.

State: release 0.6.7, 2026-12-03; the driver's blocks, how work enters and the task cycle (§1 to §3): 0.6.11,
2026-12-07; "The blocks" (the new section below): 0.7.1, 2026-12-17, checked against the folders of `src/` and the rules of
`.dependency-cruiser.cjs` for `src/runner`, `guards`, `checks`, `roles`, `switchboard` and `journal`. Facts are checked against the code; each section names its source.

## The blocks

The runner, the workflow and the operator in one picture. Grey with a dashed border means planned, not built. Words follow `docs/GLOSSARY.md`.
Source: the six folders of `src/` and `.dependency-cruiser.cjs`; the diagrams are the ones the Owner accepted on 2026-12-17.

### 1. The blocks

```mermaid
flowchart TB
  human(["You: the task, a yes at a gate, an answer at a stop, the merge"])
  operator["Operator: the chat<br/>starts workflows and reports"]

  board["1. Switchboard<br/>which workflow, which steps, which role"]
  runner["2. Runner<br/>leads a run through the steps of its workflow;<br/>a story is a list of such runs, then an end run"]
  roles["3. Roles<br/>models: write code, spec, plan; review"]
  checks["4. Checks<br/>code, no model: tests, lint, norms, plan check"]
  guards["5. Guards<br/>allowed or stop, around every step"]

  install["6. Install for Claude Code<br/>init, generate, update"]

  subgraph record["7. What happened"]
    journal["Journal<br/>steps, time, cost"]
    metrics["Metrics<br/>reports from the journal"]
  end

  evals["8. Evals<br/>is the factory itself good: before a release, after a change of a model or a rule"]

  human --> operator --> runner
  human -->|"only a human edits it"| board
  board -->|"the order of steps"| runner
  runner --> roles
  runner --> checks
  guards ==>|"watch every step"| runner
  runner --> journal -.-> metrics
  install -->|"puts the switchboard, hooks and roles into a project"| board
  evals -.->|"runs known tasks through it"| runner

  classDef person fill:#a5d8ff,stroke:#1e1e1e,color:#1e1e1e
  classDef ready fill:#b2f2bb,stroke:#1e1e1e,color:#1e1e1e
  classDef later fill:#e9ecef,stroke:#868e96,color:#495057,stroke-dasharray:5 5
  class human,operator person
  class board,runner,roles,checks,guards,install,journal ready
  class metrics,evals later
```

### 2. Where the guards act in a run

```mermaid
flowchart LR
  subgraph awake["The whole run: the computer stays awake, leftover processes are stopped"]
    before["Before the start<br/>switchboard valid, the yes is there, one run at a time"]
    inside["Inside a step<br/>tools of the role, hooks on each call, sandbox"]
    after["After a step<br/>which files changed, old tests untouched"]
    commit["Before the commit<br/>the same checks once more"]
    before --> inside --> after --> commit
    after -->|"next step"| inside
  end
  stop{{"Stop: a question to the human"}}
  after -->|"a guard says no"| stop
  stop -->|"agent-stack resume"| inside

  classDef person fill:#a5d8ff,stroke:#1e1e1e,color:#1e1e1e
  classDef ready fill:#b2f2bb,stroke:#1e1e1e,color:#1e1e1e
  class stop person
  class before,inside,after,commit ready
```

### 3. Folders of `src/` and who may use whom

One block is one folder. An import goes only where `.dependency-cruiser.cjs` allows it. The picture shows the main way. It leaves out five allowed imports: runner → guards, runner → switchboard, checks → switchboard, roles → switchboard and journal → switchboard. Roles never import the runner, and the runner never imports roles: the command hands them in.

```text
src/
├── commands/      start, story, accept, resume, init, update
├── switchboard/   1. reads and checks the settings
├── runner/        2. leads a run, stops it, goes on; the story: a list of runs
├── roles/         3. calls a model, reads its answer
├── checks/        4. tests, norms, the plan check
├── guards/        5. allowed or stop
├── claude/ …      6. install for Claude Code
├── journal/       7. what happened; metrics come here
└── run/           the old driver, goes away whole

commands ──► runner ──► checks ──► guards ──► switchboard
    │            └────► journal      ▲
    └──────► roles ──────────────────┘
```

### 4. The story in the runner

`agent-stack story` adds no block. It is a command that starts usual runs of the runner one after the other (ADR 0021): one for
each task of an accepted plan, one end run that judges the whole story, and a fix run when the end run is red. Each run has its
own id, folder and journal, and each stop is answered with `resume`. `accept` and the guards are not changed. The program keeps
the ids of the runs, the branch, the commit where the story began and the tasks done by hand in the story state; whether a task is done is read from the
state of its run and from git. The settings are one more file of the switchboard, `story.json`, so the choice of where the full
tests run is data: a human changes it, the program never does. The story never pushes. Words: **Story (runner)**, **End run**,
**Fix run**, **Review base** in `docs/GLOSSARY.md`.

## 1. The product: three parts

```mermaid
flowchart TB
  subgraph pkg["npm package @pasajero_0/agent-stack"]
    inst["Installer<br/>src/claude/, src/detect/<br/>generate · update"]
    drv["Driver<br/>src/run/<br/>run task · run plan · run story"]
  end
  subgraph proj["Your project (any git repository)"]
    harness[".claude/ = the harness<br/>hooks/ · agents/ · skills/ · bin/ · gates.json"]
    code["your code · docs/specs/ · docs/adr/"]
  end
  inst -- "copies templates/claude/" --> harness
  drv -- "reads roles, steps, checks, settings" --> harness
  drv -- "claude -p (one role), hooks on" --> code
  harness -. "hooks guard every action" .-> code
```

| Part | Where | Language | Job |
| --- | --- | --- | --- |
| **Harness** | `templates/claude/` → `.claude/` in the project | bash, markdown | The rules: hooks guard each action, agents and skills hold the text of roles and steps, `bin/` holds the checks, `gates.json` the settings. Works without the driver too: in a chat the hooks guard and the skills are commands. |
| **Driver** | `src/run/` | TypeScript | Runs the work step by step through the harness. Refuses a harness older than `HARNESS_FLOOR` (`src/run/core/config/command.ts:15`). |
| **Installer** | `src/claude/`, `src/detect/` | TypeScript | Delivers and updates the harness: reads the project (stack, package manager, test command) and writes `.claude/`. |

Smaller parts in the same package: `src/mcp/` (MCP servers), `src/usage/` (which harness parts acted, from the
Claude Code logs).

### Using it on another project

```text
pnpm dlx @pasajero_0/agent-stack generate            # install the harness into .claude/
pnpm dlx @pasajero_0/agent-stack run task "fix X"    # one change
pnpm dlx @pasajero_0/agent-stack run story "add Y"   # a story: spec → plan → code → checks
pnpm dlx @pasajero_0/agent-stack run plan "add Z"    # plan a story only: a commit of the spec and the plan
pnpm dlx @pasajero_0/agent-stack run story --from-plan <stage>   # later: code that committed plan
pnpm dlx @pasajero_0/agent-stack update              # after a new agent-stack release
```

The project needs: git, the `claude` CLI logged in, a test command (`gates.json → commands.test`), and the
allowed check commands (`run.allowedCommands`). `detect` knows Node, Python, Go and Rust. Each release runs
`generate` then `run` on 7 fresh repositories (`scripts/eval/try.mjs:22,100`, `evals/tasks/`). Not measured yet:
a large real project in Python or Go.

### The driver's three blocks

Source: ADR 0016; `src/run/flows/` (ADR 0019: the three blocks below are folders of the flows layer).

```mermaid
flowchart LR
  planner["Planner<br/>scout → clarify → spec → plan"] -- "approved plan" --> runner["Runner (old driver)<br/>base check → each task → measure → accept"]
  runner -- "one task at a time" --> cycle["Task cycle<br/>implement → checks → review → related check → commit"]
```

| Block | Does | Gates | Code in `src/run/flows/` |
| --- | --- | --- | --- |
| **Planner** | Writes the spec and the plan of a story; writes the rest of a plan again (replan). | answers, spec approval or spec merge, plan approval | `steps-scout.ts`, `steps-story.ts` (clarify), `steps-spec.ts`, `steps-plan.ts`, `replan.ts` |
| **Runner (old driver)** | Leads a run over a list of tasks, one after another. | measure (stops only when red), accept | `steps-task.ts` and `steps-story.ts` give the list of tasks; `steps-common.ts`, `gates/` |
| **Task cycle** | Does one task, with its retries (§3). | limit | `cycle/` |

The blocks sit on a shared base: the run file, the model call, the process cleanup, keep-awake and the gates. The
runner of the old driver is not one module in the code (ADR 0016, amendment). It runs one task at a time by decision.

### How work enters

Source: ADR 0003, ADR 0004, ADR 0016.

```mermaid
flowchart LR
  h(["human"]) --> o1["operator chat<br/>feature X · worktree A"]
  h --> o2["operator chat<br/>story Y · worktree B"]
  o1 -- "one change" --> q["run task"]
  o1 -- "a feature" --> t["run story"]
  o1 -- "plan now, code later" --> p["run plan"]
  p -- "the human merges the commit" --> fp["run story --from-plan"]
  t -- "too big: epic" --> split["split into stories"]
  o2 --> t2["run story"]
```

| Command | Blocks | Ends with |
| --- | --- | --- |
| `run task "<goal>"` | Runner (old driver) with one task | the accepted commit |
| `run plan "<goal>"` | planner | a commit of the spec and the plan, no code |
| `run story "<goal>"` | planner, then Runner (old driver), in one run | the accepted commits of the sub-tasks |
| `run story --from-plan <stage>` | Runner (old driver) over the committed plan | the accepted commits of the sub-tasks |

**Where the approved plan lives.** `run plan` writes it to `docs/specs/<stage>/subtasks.json`, next to `SPEC.md`,
and commits it (`src/run/flows/planner/plan-commit.ts`). Git ignores `.claude/`, so only this copy can reach the base
branch. `--from-plan` needs both files committed on HEAD. It copies the plan to `.claude/tmp/<stage>/subtasks.json`,
the working copy, where `.claude/bin/verify` records `passes` (`src/run/flows/planner/from-plan.ts`). A `run story "<goal>"`
keeps its plan in the working copy only.

- A human always talks to an operator chat: one operator per feature, story or release, each in its own
  worktree. The run lock is per folder, so operators do not block each other.
- The chat writes no code. A small fix is `run task`. Only when the driver itself is broken does the human set
  `codeBy: "anyone"` for one fix commit, then set it back (ADR 0004).
- Merging branches and token spend are the human's. Preparing a worktree is manual today.

### Building blocks and cycles

Source: the Owner 09/12/2026 (List 4 in `docs/roadmap.md`); the code named in each row. This is a map, not a
decision: a rule about one block refers to its row here. Each block has one description and is used in every cycle.

| # | Building block | In → out | Who does it | Done when |
| --- | --- | --- | --- | --- |
| 1 | **Task brief** | an idea → type, goal, now → want, what must stay, size, verify | the Owner in the chat today; by ADR 0018 a short plan by opus | every field is filled |
| 2 | **Document** | a brief → a spec, an ADR or a plan | a writer role (spec, plan) | the reviewer leaves no critical finding |
| 3 | **Code** | a brief or a plan task → a commit with tests | implementer (`src/run/flows/task-cycle/`) | the task's verify is green |
| 4 | **Check** | a state of the code → green or red | the driver (base check, related check, measure) | judged by exit code |
| 5 | **Review** | a diff → findings: blocking, warning, suggestion | the review role | findings by severity |
| 6 | **Gate** | a gate card → a decision (an answer word: accept, retry, fix, defer, cancel, …) | the operator chat or the Owner | the answer is in the gate record |

A **cycle** is an assembly of building blocks. No cycle has its own copy of a block.

| Cycle | Assembly | Works today |
| --- | --- | --- |
| Document | 1 → 2 → 5 → 6 → commit | yes: spec, plan; an ADR by hand |
| Task | 1 → 3 → 4 → 5 → 6 | yes (`run task`) |
| Fix | the task cycle; review or a gate writes the brief | yes, as a fix task (`fix-1`); no separate cycle |
| Story | Document (spec) → Document (plan) → N × Task → 4 (end of the story) → 6 | yes (`run story`) |
| Release | N × (Task or Story) → Document (CHANGELOG, README, retro) → 4 (before push) → evals → the Owner: push, merge, tag | partly by hand |
| Night | a queue of tasks and stories; the operator chat closes the gates; the Owner's steps come in one list at the end | yes, by the run mode rule |

**Known duplication (09/12):**

- **Check (4).** Four rules decide when a green check need not run again, each with its own key: `greenRuns`
  (`src/run/blocks/check/test-files.ts`), `fullGreenCommit` / `fullGreenCmd`, the accept-card skip after a fix task
  (`src/run/flows/task-cycle/accept-card.ts`) and `fullRed` (`src/run/core/types/types.ts`). `greenTree` / `greenTestCmd` are no longer
  written (0.6.14). One entry runs every check: `runCheckStep` (`src/run/blocks/check/driver-check.ts`). Each
  was a separate fix (#118, #133, the load valve, the `.sh` related check, the full check reuse). Defect #146 came
  from one of them. Fix: one ADR "check ladder" with one journal of greens (List 4, item 2).
- **Review → Gate (5 → 6).** The operator chat decides each finding anew. Fix: one written rule in the drive skill
  (List 4, item 4).
- **Task brief (1).** The Owner and the chat write it by hand until ADR 0018 is built.
- **Document in a release.** The chat edits CHANGELOG, README and the backlog outside the document cycle, so they get
  no review. Defect #144 (an item lost in a plan compression) came from this.

## 2. One story: `run story`

Source: the transition table `src/run/core/rules/transitions.ts`. The code picks the next step from this table, never
the model (ADR 0001).

```mermaid
flowchart LR
  scout --> clarify --> A{{"gate:answers"}}
  A -- "epic" --> split["split.md, end"]
  A -- "story" --> spec --> SA{{"gate:spec-approve"}}
  SA -- "reject" --> spec
  SA -- "approve" --> plan --> PA{{"gate:plan-approve"}}
  PA -- "reject" --> plan
  PA -- "approve" --> bc["base-check"] --> loop["sub-task loop (§3)"]
  loop --> M{{"gate:measure"}} --> AC{{"gate:accept"}}
  AC -- "accept" --> done(["finished"])
  AC -- "reject: fix task" --> loop
```

| Step | What happens |
| --- | --- |
| scout | A role maps the code the task touches. |
| clarify → gate:answers | Up to 5 main and 10 minor questions with recommended answers; the human answers and confirms the size (task, story or epic). |
| spec → gate:spec-approve | The spec role writes `SPEC.md` with EARS criteria; the review loop runs at most 3 full passes (ADR 0006). With spec flow `merge` the gate is gate:spec-merge. |
| plan → gate:plan-approve | Sub-tasks, each with a verify command, a tier and a complexity. |
| base-check | The tests are green before any change. |
| gate:measure | Full tests, `health` (drift), `trace` (each criterion has a test). |
| gate:accept | The human accepts, or rejects and the driver adds a fix task. |

`run task` is the short road: base-check → one task → gate:measure → gate:accept. No spec, no plan.

`run plan` takes the same road up to gate:plan-approve. On `approve` it commits the spec and the plan and finishes.
`run story --from-plan <stage>` starts at base-check.

### Who answers the gates

Source: ADR 0005; `docs/GLOSSARY.md`, Run modes.

```mermaid
flowchart LR
  card["gate card"] --> mode{"run mode"}
  mode -- "human on the loop (Owner names it)" --> op["the operator chat answers<br/>with the recommended answer"]
  mode -- "human in the loop (default)" --> hu["the human answers<br/>the operator gives a recommendation"]
  op -- "hard stop" --> hu
```

Hard stops — the operator always asks the human: a check command with network, `rm` or a path outside the repo;
high machine load; a fact only the human can probe; anything irreversible; a red result is never accepted. Push,
merge and tag stay with the human in every mode. The mode is the operator's rule, not a driver setting.

## 3. One sub-task

```mermaid
flowchart LR
  impl["implement<br/>test first, then code"] --> checks["checks<br/>tests, lint"]
  checks --> review --> related["related check"] --> commit
  checks -- "review skipped (run.reviewSkip)" --> related
  commit -- "next sub-task" --> impl
  commit -- "last" --> M{{"gate:measure"}}
  impl & checks & review & related -- "retry" --> impl
  impl & checks & review & related -- "attempts used, BLOCKED, TEST_CONFLICT" --> L{{"gate:limit"}}
  L -- "r retry" --> impl
  L -- "v I fixed it · e new verify" --> checks
  L -- "d defer" --> next["next sub-task"]
  L -- "c" --> cancelled(["cancelled"])
```

This is the **task cycle**. A task (`run task`) runs the same cycle once. One set of rules holds for both, from
`gates.json → run` (ADR 0014):

- `run.attempts` attempts (default 2).
- Checks: the changed test files (with `commands.testFile`), then the sub-task's verify (a task: `commands.test`),
  then lint. A sub-task's verify also runs once with `--dry` before the work.
- Review of every task. Only `run.reviewSkip` skips it, never for CI files, check configs, dependency manifests or
  executable files. A diff over `run.smallReviewLines`, or with such a file, gets a full review.
- Related check (`commands.related`, when set) right before the commit.

Code: `src/run/flows/task-cycle/`. A mode gives only the work: the text, the criteria and the check command
(`ModeSteps` in `context.ts`). Before gate:accept, a story with more than one sub-task runs every verify once more
(the final check, `gates/final-check.ts`).

### When a run stops

Source: `src/run/flows/gates/limit-card.ts`, `src/run/flows/gates/cleanup-off.ts`, `src/run/core/rules/transitions.ts`. Every stop is a gate: the driver
writes the card, waits, and a `--resume` with the answer goes on.

```mermaid
flowchart LR
  subgraph why["Why gate:limit opens"]
    a["attempts used<br/>blocked<br/>review loop"]
    tc["test-conflict<br/>the test and the spec disagree"]
    tch["tests-changed<br/>the role changed a test"]
    dec["decision<br/>the role asks the human"]
    ref["refused-command<br/>not on the allow list"]
    fuse["fuse<br/>calls or $ used up"]
  end
  a --> o1["r retry · v I fixed it · d defer · e new verify · c cancel"]
  tc --> o2["r answer the implementer · c"]
  tch --> o3["a allow these changes · r retry · c"]
  dec --> o4["r answer · c"]
  ref --> o5["r retry after editing the list · c"]
  fuse --> o6["f raise the fuse · c"]
```

Other stops: gate:cleanup-off (process cleanup is off at a start or a resume: `g` go on, `c` cancel); a changed
approved spec sends the run back to gate:spec-approve.

### When the spec is wrong in the middle of a run

Before the replan, the only way out was to cancel and start the story again; a story cost 96 min of work on average
(`docs/metrics/runs.csv`). First live use: story replan1 on 2026-12-04 removed a criterion in the middle of the run
and was approved at gate:spec-approve; its plan was still the old one, which is the case `p` now covers.

Now (`src/run/flows/planner/spec-change.ts`, flow `branch`): the human or the chat edits `SPEC.md` (a doc; spec-gate lets
it through, `openPaths`) and commits. At the next implement, gate:plan-approve or gate:accept the driver sees the
change and opens gate:spec-approve with the diff. `approve` with a reason returns the run to where it was;
`restore` undoes the edit; `p <reason>` is the replan:

```mermaid
flowchart LR
  edit["SPEC.md changed"] --> SA{{"gate:spec-approve<br/>changed criteria · sub-tasks not done"}}
  SA -- "approve: keep the plan" --> back["back where the run was"]
  SA -- "replan" --> plan["plan role: rebuild only the sub-tasks not done"] --> PA{{"gate:plan-approve"}} --> go["next sub-task"]
  SA -- "restore" --> back
```

- The card names the criteria that were added, changed or removed (`AC-n` ids) and the sub-tasks not done yet.
- `replan` keeps the commits of the done sub-tasks; the plan role writes the rest against the new spec.
- The driver saves the open sub-task's unfinished work to `.claude/tmp/runs/<run id>/replan-<n>-<task>.patch`.
- Measured by: stories cancelled and started again because of the spec (the goal is 0), and the time from the
  spec edit to the next sub-task.

What the stops cost (`.claude/tmp/review/r8-stops.md`, story runs up to 0.6.6): 76 stops, 25 needed a human
(33 %). `tests-changed` was needed 1 time in 23, `test-conflict` 8 in 28. False stops cost 111 min of waiting and
one night of 8.3 h. Making the guards stop only for a dangerous action is work for 0.7; 33 % is the baseline.

## 4. Inside `src/`: two modules on a shared kernel

Source: `.claude/tmp/review/r3-modules.md`, `r5-layers.md`; layers of the driver in ADR 0019 (it replaces the driver rows of ADR 0011). Words:
`docs/GLOSSARY.md` → Architecture.

This is a modular monolith: the installer and the driver sit side by side and take no code from each other, a
shared kernel is under both, and the entry is on top. Only the driver has layers inside.

```
commands/, cli.ts          entry: the user's commands
      │
      ├──────────────▶  installer: claude/ · detect/ · mcp/ · usage/
      ▼
┌──────────────────────────────────────────────────────┐
│ 4 flows     the order of steps: runner, task-cycle,  │
│             planner, gates                           │
└───────┬───────────────┬──────────────────┬───────────┘
        ▼               │                  │
┌───────────────────┐   │                  │
│ 3 blocks          │   │                  │
│ check  role  gate │   │                  │
│ (do not import    │   │                  │
│  each other)      │   │                  │
└───────┬───────────┘   │                  │
        ▼               ▼                  │
┌──────────────────────────────────┐       │
│ 2 adapters   the outside world:  │       │
│   git, claude, processes, load   │       │
└───────┬──────────────────────────┘       │
        ▼                                  ▼
┌──────────────────────────────────────────────────────┐
│ 1 core      types, run file, config, rules           │
└──────────────────────────────────────────────────────┘
        ▲
        │ core only
┌───────┴───────────┐
│ 5 reports         │  stats, metrics: read finished runs
└───────────────────┘

under all of them: shared/ and utils/ (the shared kernel)
```

An arrow means "may import". Imports go down only (ADR 0019).

| Part | Folder | Files / lines (2026-12-10) | What is there | Why it is apart |
| --- | --- | --- | --- | --- |
| Shared kernel | `utils/`, `shared/` | 9 / 248 | shell, logger, tool version, stage pattern, routing defaults | both modules use it; it takes nothing |
| Installer | `claude/`, `detect/`, `mcp/`, `usage/` | 22 / 2445 | read the project, deploy and update the harness, MCP, harness use in logs | works without the driver |
| Driver: core | `run/core/` | 34 / 3146 | types, run file, config, pure rules | checked without git or a model |
| Driver: adapters | `run/adapters/` | 30 / 3704 | git, the model call, processes, load, prompts, the run context | the only place that touches the outside world; tests replace only this |
| Driver: blocks | `run/blocks/` | 16 / 2199 | `check/`, `role/`, `gate/` | one block changes without breaking its neighbour |
| Driver: flows | `run/flows/` | 47 / 5615 | runner, task cycle, planner, one handler per gate | only puts blocks in order |
| Driver: reports | `run/reports/` | 25 / 3026 | `run --stats`, SLO, metrics tables | a report cannot start git or a model |
| Entry | `commands/`, `cli.ts`, `index.ts` | 14 / 1129 | the CLI; wires the modules | |

The files moved into these folders on 2026-12-10 by a script (`scripts/move-layers.mjs`), with no behaviour change.
No import goes against the order since 2026-12-11 (five were left after the move; each was removed).
dependency-cruiser holds the rules in `.dependency-cruiser.cjs` and keeps the count at 0 (`pnpm check:deps`); it
also fails on an import cycle that exists at run time.

Not covered by the rules: the harness (`templates/claude/`, bash). Half of the product's rules live there.

### Groups are folders

A group of files with one job lives in one folder, not under a name prefix or suffix (decided 2026-12-04). First
case: every gate of the step machine in `src/run/flows/gates/` — `common.ts` (what every gate uses),
`final-check.ts` (the final check, the accept source, the fix task), `accept.ts`, `limit.ts` with `limit-card.ts`,
`measure.ts`, `cleanup-off.ts`, and the four gates that sit inside the steps today: answers, spec-merge,
spec-approve, plan-approve. The end-of-run texts are not a gate (`end-texts.ts`). A folder is what the
dependency rules, CODEMAP and a later settings page group by; no barrel file re-exports a folder, each file is
imported where it is used.

### File size

**Rule (decided 2026-12-03, ADR 0012):** one file does one job. Aim for 100–200 lines; the hard limit is **300**
(`gates.json → slo.maxFileLines`, checked by `health` at gate:measure).

Why: an agent reads a whole file to change part of it. A 500-line file with three jobs costs tokens and makes an
Edit miss more often. A file cut too small spreads one feature over many reads. One job per file is the real
rule; the line numbers measure it.

How it is measured: file reads per sub-task (`docs/metrics/calls.csv`) before and after the splits.

State on 2026-12-11: 206 files in `src/`, none over 300 lines. The table below is the record of 2026-12-03, with the file paths of that day.

State on 2026-12-03: 102 files, mean 155 lines, median 113. **15 files are over 300.** `health` treats a file
over the limit that did not grow as old debt, not a failure, so the limit holds from now on and the old debt goes
in 0.6.8 (0.6.9 was merged into it):

| File | Lines | Split into |
| --- | --- | --- |
| `run/leftovers.ts` | 516 | `proc-list.ts` (read the process list: the macOS/Linux adapter) + `leftovers.ts` (cleanup) |
| `claude/update-plan.ts` | 495 | `settings-merge.ts`, `manifest.ts`, `update-plan.ts`; `toolVersion` to the shared settings module |
| `run/engine/gates.ts` | 494 | **done 2026-12-04**: `engine/gates/` (common, final-check, accept, limit, limit-card, measure, cleanup-off, answers, spec-merge, spec-approve, plan-approve); the cycle of 5 files is gone |
| `run/engine/index.ts` | 448 | `index.ts` (start, resume, cancel) + `status.ts`; `run --stats` to `commands/run.ts` |
| `claude/sandbox.ts` | 438 | `sandbox.ts` (what to allow) + `sandbox-merge.ts` (merge into `settings.json`) |
| `run/claude.ts` | 421 | `run/model/`: `args.ts`, `result.ts`, `call.ts` — the model adapter (not `run/claude/`: rule 3 reads `../claude/` as the installer) |
| `run/prompts.ts` | 381 | seam chosen when it is split |
| `run/engine/steps-spec.ts` | 376 | seam chosen when it is split |
| `run/engine/context.ts` | 357 | seam chosen when it is split |
| `run/run-file.ts` | 354 | seam chosen when it is split |
| `run/schemas.ts` | 353 | seam chosen when it is split |
| `run/engine/steps-story.ts` | 352 | seam chosen when it is split |
| `run/engine/steps-plan.ts` | 326 | seam chosen when it is split |
| `run/engine/call.ts` | 318 | seam chosen when it is split |
| `run/engine/frozen.ts` | 312 | seam chosen when it is split |

The first six seams come from the names and line numbers of their functions; the bodies were not read. Line
counts after a split are estimates.

## 5. Where we are going, and why

```mermaid
flowchart LR
  now["Now<br/>modular monolith<br/>2 modules, 5 rules, 23 wrong-way imports"]
  hex["0.6.8<br/>ports and adapters<br/>inside the driver"]
  mk["After the stable point<br/>microkernel for the harness<br/>hooks, roles, steps as plugins"]
  pk["Only if needed<br/>separate packages"]
  now --> hex --> mk -.-> pk
```

Ports and adapters and a microkernel are not rivals. They apply in different places: ports and adapters inside
the driver, a microkernel around it.

| Style | Where | Why | Why not earlier |
| --- | --- | --- | --- |
| **Modular monolith** (now) | the whole package | One person, one release, one build: the simplest thing that works. | Stays the base. |
| **Ports and adapters** | inside the driver | The step machine talks to ports — model, git, run file, checks, processes; `claude -p`, git, the disk, `ps`/`kill` are adapters. (1) The step machine is tested without a real `claude` — the fake `claude` of the tests already acts as an adapter. (2) macOS and Linux differences stay in the adapters. (3) A second model (ADR 0007) is one more adapter. (4) The 23 wrong-way imports show that the core knows too much. | Starts in 0.6.9 with the four moves of ADR 0011. |
| **Microkernel with plugins** | around the driver: the harness | Hooks, roles and steps become pluggable parts with a contract (input, output, exit code), so a part can come from another library. The harness is already files by convention; a contract makes it explicit. | The driver must be stable first, or the plugin contract changes every release. |
| **Separate packages** | installer / driver | The build holds the border instead of rules. | Only when the two parts are released at different times; until then it is extra work. |

### Plug points: where the harness meets the driver

The step machine does not call hooks. Claude Code runs the hooks listed in `.claude/settings.json`; the driver
starts `claude -p` in the project, so the hooks act on every step. The driver meets the harness at three points.
The kernel of the future microkernel is the step machine, the run file and the gates; these three become plugins.

| Point | Today | As a plugin |
| --- | --- | --- |
| **Guards** (hooks) | Claude Code runs whatever `settings.json` lists; `update` keeps hooks the user added. | Works today for a hook from another package, added by hand. Missing: a command that installs a hook from a package, and a written contract (Claude Code already fixes its input and exit codes). |
| **Role and step texts** (`agents/`, `skills/`) | The driver reads them at fixed paths (`src/run/adapters/prompts/prompts.ts`). | A port "role source" (0.6.9 ports and adapters): a role from another package works if it has the sections the driver reads, such as "Under the driver". |
| **Checks** (`bin/`: `allowed`, `verify`, `trace`, `health`) | The driver calls them by name. | A port "checks" with a contract: input, exit code, output. |

Order: ports and adapters inside the driver first (0.6.8), plugin contracts after the stable point.

### How the driver is tuned

Speed with a quality floor, one bottleneck at a time (ADR 0013): `docs/driver-tuning.md` (targets, the loop, and the
engineering ideas behind it).

### Alternatives not taken

| Style | Why not |
| --- | --- |
| Service and client (the driver as a background process) | A live run panel and many runs under one control, but a process to start, watch and update. Too much for a CLI one person drives. |
| An outside workflow engine | Reliable resume, but a heavy dependency; the step order and the gates are the product itself (ADR 0001). |
| A ready spec-driven framework as the base | Keeps the order in prompts or turns the agent's permission checks off (ADR 0001). |

## Sources

`src/run/core/rules/transitions.ts`; `src/run/flows/planner/plan-commit.ts`, `src/run/flows/planner/from-plan.ts`; `src/run/adapters/prompts/prompts.ts`; `src/run/core/config/command.ts:15`;
`scripts/eval/try.mjs`; `.claude/tmp/review/r3-modules.md`, `r5-layers.md`; ADR 0001, 0007, 0011, 0014, 0016.
