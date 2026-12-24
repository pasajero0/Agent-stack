# Architecture

What agent-stack is made of, how one run goes, and where the architecture is going and why. Words follow
`docs/GLOSSARY.md`. Decisions are in `docs/adr/`.

State: 0.7.4, 2026-12-23. Facts are checked against the folders of `src/` and the rules of `.dependency-cruiser.cjs`;
each section names its source.

## The blocks

The runner, the workflow and the operator in one picture. Every block is built. Words follow `docs/GLOSSARY.md`.
Source: the folders of `src/` and `.dependency-cruiser.cjs`; the diagrams are the ones the Owner accepted on 2026-12-17.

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
  runner --> journal --> metrics
  install -->|"puts the switchboard, hooks and roles into a project"| board
  evals -->|"runs known tasks through it"| runner

  classDef person fill:#a5d8ff,stroke:#1e1e1e,color:#1e1e1e
  classDef ready fill:#b2f2bb,stroke:#1e1e1e,color:#1e1e1e
  class human,operator person
  class board,runner,roles,checks,guards,install,journal,metrics,evals ready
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

The lock of a run is `.claude/tmp/runs/lock`: one run at a time in one repository folder. The files of a run are in
`.claude/tmp/workflow-runs/<run id>/`.

### 3. Folders of `src/` and who may use whom

One block is one folder. An import goes only where `.dependency-cruiser.cjs` allows it. The picture shows the main way. It leaves out five allowed imports: runner → guards, runner → switchboard, checks → switchboard, roles → switchboard and journal → switchboard. Every folder of the runner may also use `adapters/`, `utils/` and `shared/`. Roles never import the runner, and the runner never imports roles: the command hands them in.

```text
src/
├── commands/      start, story, accept, resume, stats, init, update
├── switchboard/   1. reads and checks the settings
├── runner/        2. leads a run, stops it, goes on; the story: a list of runs
├── roles/         3. calls a model, reads its answer
├── checks/        4. tests, norms, the plan check
├── guards/        5. allowed or stop
├── claude/ …      6. install for Claude Code
├── journal/       7. what happened; metrics come here
└── adapters/      the outside world: git, the model call, processes, load, prompts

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
    run["Runner<br/>src/runner/ and its blocks<br/>start · story · accept · resume"]
  end
  subgraph proj["Your project (any git repository)"]
    harness[".claude/ = the harness<br/>hooks/ · agents/ · skills/ · bin/ · gates.json"]
    board[".agents/switchboard/<br/>workflows · roles"]
    code["your code · docs/specs/ · docs/adr/"]
  end
  inst -- "copies templates/claude/" --> harness
  inst -- "writes the default switchboard" --> board
  run -- "reads roles, checks, settings" --> harness
  run -- "reads the order of steps" --> board
  run -- "claude -p (one role), hooks on" --> code
  harness -. "hooks guard every action" .-> code
```

| Part | Where | Language | Job |
| --- | --- | --- | --- |
| **Harness** | `templates/claude/` → `.claude/` in the project | bash, markdown | The rules: hooks guard each action, agents and skills hold the text of roles and steps, `bin/` holds the checks, `gates.json` the settings. Works without the runner too: in a chat the hooks guard and the skills are commands. |
| **Runner** | `src/runner/`, `src/switchboard/`, `src/roles/`, `src/checks/`, `src/guards/`, `src/journal/`, `src/adapters/` | TypeScript | Runs a workflow step by step through the harness, and stops for the human. |
| **Installer** | `src/claude/`, `src/detect/` | TypeScript | Delivers and updates the harness: reads the project (stack, package manager, test command) and writes `.claude/`. |

Smaller parts in the same package: `src/mcp/` (MCP servers), `src/usage/` (which harness parts acted, from the
Claude Code logs).

### Using it on another project

```text
pnpm dlx @pasajero_0/agent-stack generate                                   # install the harness into .claude/
pnpm dlx @pasajero_0/agent-stack start task "fix X" --verify "<command>"    # one change
pnpm dlx @pasajero_0/agent-stack start spec "add Y"                         # a story: first the spec
pnpm dlx @pasajero_0/agent-stack accept <run-id>                            # a human accepts it
pnpm dlx @pasajero_0/agent-stack start plan "add Y" --after <run-id>        # then the plan, accepted the same way
pnpm dlx @pasajero_0/agent-stack story <plan-run-id>                        # the tasks of the plan, then the end run
pnpm dlx @pasajero_0/agent-stack update                                     # after a new agent-stack release
```

The project needs: git, the `claude` CLI logged in, a test command (`gates.json → commands.test`), the allowed check
commands (`run.allowedCommands`) and a branch that is not the base branch. `detect` knows Node, Python, Go and Rust.
The eval runner runs `start` on the tasks of `evals/tasks/`, each in a fresh temp copy. Not measured yet: a large
real project in Python or Go.

### How work enters

Source: ADR 0004, ADR 0020.

```mermaid
flowchart LR
  h(["human"]) --> o1["operator chat<br/>feature X · worktree A"]
  h --> o2["operator chat<br/>story Y · worktree B"]
  o1 -- "one change" --> q["start task"]
  o1 -- "documents only" --> d["start docs"]
  o2 -- "a story" --> s["start spec → accept → start plan → accept → story"]
  o2 -- "too big" --> e["start epic: split into stories"]
```

| Command | Ends with |
| --- | --- |
| `start task "<goal>" --verify "<command>"` | one commit |
| `start spec "<goal>"` | a commit of `docs/specs/<stage>/SPEC.md` |
| `start plan "<goal>" --after <run-id>` | a commit of `docs/specs/<stage>/PLAN.md` |
| `story <plan-run-id>` | the commits of the tasks, then the end run |
| `start epic "<goal>"` | a commit of `docs/epics/<name>/EPIC.md` |

- A human talks to an operator chat: one operator per feature, story or release, each in its own worktree. The run
  lock is per folder, so operators do not block each other. The runner does not start inside the sandbox of a Claude
  Code chat; then the human runs the command in their own terminal.
- The chat writes no code. A small fix is `start task`. Only when the runner itself is broken does the human set
  `codeBy: "anyone"` for one fix commit, then set it back (ADR 0004).
- Merging branches and token spend are the human's. Preparing a worktree is manual today.

### Building blocks and cycles

Source: the Owner 09/12/2026 (List 4 in `docs/roadmap.md`). This is a map, not a decision: a rule about one block
refers to its row here. Each block has one description and is used in every cycle.

| # | Building block | In → out | Who does it | Done when |
| --- | --- | --- | --- | --- |
| 1 | **Task brief** | an idea → the goal and the verify command | the Owner in the chat today, or a task of `PLAN.md` | both are filled |
| 2 | **Document** | a brief → a spec, a plan, an ADR or other docs | a writer role (`spec-writer`, `plan-writer`, `doc-writer`) | the reviewer does not block |
| 3 | **Code** | a brief or a plan task → a commit with tests | `implementer` | the task's verify is green |
| 4 | **Check** | a state of the code → green or red | the runner, no model (lint, verify, tests, norms, related) | judged by exit code |
| 5 | **Review** | a diff → findings | a review role | findings by severity |
| 6 | **Gate** | a stop or a finished run → a decision of the human | a human at a terminal or in the popup, or the operator when `run.operatorAnswers` names the answer (never `--more-usd`) | the run goes on with `resume`, or `accept` writes the mark |

A **cycle** is an assembly of building blocks. No cycle has its own copy of a block.

| Cycle | Assembly | Works today |
| --- | --- | --- |
| Document | 1 → 2 → 5 → commit | yes: `spec`, `plan`, `docs`, `epic`; an ADR by hand or `docs` |
| Task | 1 → 3 → 4 → 5 → 4 → commit | yes (`start task`) |
| Fix | the task cycle; a red end run of a story writes the brief | yes (fix run) |
| Story | Document (spec) → 6 → Document (plan) → 6 → N × Task → 5 and 4 (end run) | yes (`story`) |
| Release | N × (Task or Story) → Document (CHANGELOG, README, retro) → 4 (before push) → evals → the Owner: push, merge, tag | partly by hand |
| Night | a queue of tasks and stories; the Owner's steps come in one list at the end | partly: `accept` waits for a human at a terminal or in the popup, or for the operator when `run.operatorAnswers` names the answer (never `--more-usd`) |

**Known duplication (09/12):**

- **Task brief (1).** The Owner and the chat write it by hand.
- **Document in a release.** The chat edits CHANGELOG, README and the backlog outside the document cycle, so they get
  no review. Defect #144 (an item lost in a plan compression) came from this.

## 2. One story

Source: `templates/switchboard/default/` (`workflows.json`, `gates.json`, `story.json`) and `src/runner/`. The program
picks the next step from these files, never the model (ADR 0001).

```mermaid
flowchart LR
  spec["start spec"] --> A{{"accept"}}
  A --> plan["start plan --after"] --> B{{"accept"}}
  B --> tasks["story: one run for each task"] --> endrun["end run<br/>review, checks"]
  endrun -- "red" --> fix["fix run"] --> endrun
  endrun -- "green" --> done(["the human merges"])
```

| Workflow | Steps in the default switchboard |
| --- | --- |
| `spec` | write (`spec-writer`) → review (`line-spec-reviewer`) → commit |
| `plan` | write (`plan-writer`) → plan-check → review (`plan-reviewer`) → commit. Starts only after an accepted `spec`. |
| `task` | §3 |
| `docs` | write (`doc-writer`) → checks → review → commit |
| `epic` | split (`plan-writer`) → review → commit |
| `story-end` | review (`code-reviewer`) → checks. Writes no file. |

A gate of a workflow opens only with the acceptance mark of `agent-stack accept`. A start is refused when a file of the
accepted run changed after the yes.

### Who answers

Source: ADR 0005 and 0023; `docs/GLOSSARY.md`, Run modes.

```mermaid
flowchart LR
  card["a stop or a finished run"] --> mode{"run mode"}
  mode -- "human on the loop (Owner names it)" --> op["the operator chat<br/>goes on with the recommended answer"]
  mode -- "human in the loop (default)" --> hu["the human answers<br/>the operator gives a recommendation"]
  op -- "hard stop" --> hu
```

`accept`, `--allow-test` and `--accept-norm` wait for a human, at a terminal or in the popup. The Owner can give each of
them to the operator chat: the list `run.operatorAnswers` in `.claude/gates.json`. The records then say `operator`. More
money, a changed rule file and `accept` of a run with no guarantees wait for a human in every mode. Hard stops — the
operator always asks the human: a check command with network, `rm` or a path outside the repo; high machine load; a fact
only the human can probe; anything irreversible; a red result is never accepted. A push to the base branch, merge, tag
and publish stay with the human in every mode.

## 3. One task

The default `task` workflow:

```mermaid
flowchart LR
  code["code<br/>implementer"] --> gen["generate"] --> checks["checks<br/>lint, verify, tests"] --> norms --> review --> related["related check"] --> commit
  gen & checks & review & related -- "red: next attempt" --> code
  code & checks & norms -- "stop" --> S{{"a question to the human"}}
  S -- "agent-stack resume" --> code
```

- `attempts` of the workflow (2 in the default `task`).
- A step with `onRed` sends the run back to the named step. `norms` has none: a human decides.
- A red review sends all its findings back to the writer: first what blocks, then the others. The next reviewer of the
  step gets them too. A critical finding blocks. A warning does not block: it stands in the answer, and the operator acts
  on it.
- A story task leaves out the commands that `story.json → atEnd` names; the end run runs them.

### When a run stops

Source: `src/switchboard/words.ts` (the stop names), `src/runner/resume.ts`.

| Stop | Meaning | The human's answer |
| --- | --- | --- |
| `attempts-used` | all attempts are used, a step is still red | `resume --comment`, or fix by hand and `resume` |
| `old-test` | an old test contradicts the task, or a role changed it | `resume --allow-test <path>` or `--comment` |
| `blocked` | the task cannot go on | remove the cause, then `resume` |
| `norms` | a code norm is over its limit | split the file, or `resume --accept-norm "<reason>"` |
| `cost-limit` | the money limit of the run is reached | `resume --more-usd <n>` |

## 4. Inside `src/`: two modules on a shared kernel

Words: `docs/GLOSSARY.md` → Architecture.

This is a modular monolith: the installer and the runner sit side by side, a shared kernel is under both, and the entry
is on top.

| Part | Folder | Files / lines (2026-12-22) | What is there |
| --- | --- | --- | --- |
| Shared kernel | `utils/`, `shared/` | 20 / 438 | helpers that take nothing; shared code that takes only helpers |
| Installer | `claude/`, `detect/`, `mcp/`, `usage/` | 26 / 2776 | read the project, deploy and update the harness, MCP, harness use in logs |
| Runner: runner | `runner/` | 21 / 2870 | the order of the steps, stops, resume, the story |
| Runner: guards | `guards/` | 17 / 1468 | allowed or stop |
| Runner: switchboard | `switchboard/` | 15 / 1135 | read and check the settings |
| Runner: journal | `journal/` | 14 / 1008 | run folders, journals, stats, metrics tables |
| Runner: checks | `checks/` | 13 / 1006 | run the commands, the plan check, norms |
| Runner: roles | `roles/` | 10 / 950 | the prompt and the answer of a role |
| Adapters | `adapters/` | 21 / 1819 | the only place that touches the outside world |
| Entry | `commands/`, `cli.ts`, `index.ts` | 20 / 1704 | the CLI; wires the modules |

The rules of `.dependency-cruiser.cjs` (`pnpm check:deps`):

- `utils/` imports only `utils/`; `shared/` only `utils/` and `shared/`; `adapters/` only `adapters/`, `utils/` and `shared/`.
- The installer folders do not import `commands/`.
- Each folder of the runner imports only the folders in the list of section 3 of "The blocks".
- No import cycle that exists at run time. A type-only import is not counted.

Not covered by the rules: the harness (`templates/claude/`, bash). Half of the product's rules live there.

### Groups are folders

A group of files with one job lives in one folder, not under a name prefix or suffix (decided 2026-12-04). A folder is
what the dependency rules, CODEMAP and a later settings page group by; no barrel file re-exports a folder, each file is
imported where it is used.

### File size

**Rule (decided 2026-12-03, ADR 0012):** one file does one job. Aim for 100–200 lines; the hard limit in this
repository is **300** (`gates.json → slo.maxFileLines`, checked by `health` in the step `norms`).

Why: an agent reads a whole file to change part of it. A 500-line file with three jobs costs tokens and makes an
Edit miss more often. A file cut too small spreads one feature over many reads. One job per file is the real
rule; the line numbers measure it.

State on 2026-12-22: 177 files in `src/`, none over 300 lines. `health` treats a file over the limit that did not grow
as old debt, not a failure.

## 5. Where we are going, and why

```mermaid
flowchart LR
  now["Now<br/>modular monolith<br/>installer and runner, adapters apart"]
  mk["Later<br/>microkernel for the harness<br/>hooks, roles, steps as plugins"]
  pk["Only if needed<br/>separate packages"]
  now --> mk -.-> pk
```

Ports and adapters and a microkernel are not rivals. They apply in different places: ports and adapters inside
the runner, a microkernel around it.

| Style | Where | Why | Why not earlier |
| --- | --- | --- | --- |
| **Modular monolith** (now) | the whole package | One person, one release, one build: the simplest thing that works. | Stays the base. |
| **Ports and adapters** (now) | inside the runner | `src/adapters/` holds `claude -p`, git, processes and load. (1) The runner is tested without a real `claude`: a test hands in fakes. (2) macOS and Linux differences stay in the adapters. (3) A second model (ADR 0007) is one more adapter. | — |
| **Microkernel with plugins** | around the runner: the harness | Hooks, roles and steps become pluggable parts with a contract (input, output, exit code), so a part can come from another library. The harness is already files by convention; a contract makes it explicit. | The runner must be stable first, or the plugin contract changes every release. |
| **Separate packages** | installer / runner | The build holds the border instead of rules. | Only when the two parts are released at different times; until then it is extra work. |

### Plug points: where the harness meets the runner

The runner does not call hooks. Claude Code runs the hooks listed in `.claude/settings.json`; the runner starts
`claude -p` in the project, so the hooks act on every step. The runner meets the harness at three points.

| Point | Today | As a plugin |
| --- | --- | --- |
| **Guards** (hooks) | Claude Code runs whatever `settings.json` lists; `update` keeps hooks the user added. | Works today for a hook from another package, added by hand. Missing: a command that installs a hook from a package, and a written contract (Claude Code already fixes its input and exit codes). |
| **Role texts** (`agents/`, `skills/`) | `roles.json` names the roles; the runner reads `.claude/agents/<name>.md` (`src/adapters/prompts/prompt-load.ts`). | A role from another package works if it gives the answer the runner reads. |
| **Checks** | The names of a `run` list are commands of `gates.json` or built-in names (`task-verify`, `plan-check`, `norms`); `bin/` holds `allowed` and `health`. | A port "checks" with a contract: input, exit code, output. |

### Alternatives not taken

| Style | Why not |
| --- | --- |
| Service and client (the runner as a background process) | A live run panel and many runs under one control, but a process to start, watch and update. Too much for a CLI one person drives. |
| An outside workflow engine | Reliable resume, but a heavy dependency; the step order and the gates are the product itself (ADR 0001). |
| A ready spec-driven framework as the base | Keeps the order in prompts or turns the agent's permission checks off (ADR 0001). |

## Sources

`.dependency-cruiser.cjs`; `templates/switchboard/default/workflows.json`; `src/switchboard/words.ts`;
`src/runner/resume.ts`; `src/adapters/prompts/prompt-load.ts`; `scripts/eval.mjs`; ADR 0001, 0004, 0005, 0007, 0012,
0019, 0020, 0021.
