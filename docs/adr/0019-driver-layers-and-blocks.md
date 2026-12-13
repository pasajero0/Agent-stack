# 0019. Driver in five layers; each building block is one module; checks are one layer

- **Status:** Accepted — the Owner in the chat, 2026-12-10 ("I agree with the recommended": ratchets, a code map
  built from the code, an audit as a release step). Drafted from the audit `docs/audit-2026-12-10.md`.
- **Raised by:** the Owner, 10/12: "a cycle is built once, tested once, then reused, not changed"; "one place that
  regulates all checks"; "layers as in the textbook, with small deviations".
- **Changes:** ADR 0011 (its driver rows are replaced by the layers below; its moves for 0.6.8 were never done);
  ADR 0016 (Planner, Runner, Task cycle become folders of the flows layer).
- **Applies to:** `src/run/`, the `layers` block of `.claude/gates.json`, the plan, spec-reviewer and review roles.

## Context

- Audit 10/12 at `79eb08d` (`docs/audit-2026-12-10.md`):
  - 15 places run a check. They share one runner (`driverCheck`), but 8 keys decide "green already" and 4 rules
    decide "run again". One key is dead. The same tree is tested twice in a story.
  - Repeated shapes, 3 of them drifting: "committed task" (wrong `--stats` numbers), end of a run (a cancel at
    gate:cleanup-off skips the metrics commit), the temp-index tree snapshot.
  - 20 layer violations. ADR 0011 listed the moves for 0.6.8 (23 then); none was done. arch-guard blocks only a new
    wrong import, so nothing forced the old ones out.
  - `engine` ↔ `engine/gates` ↔ `engine/cycle` and `metrics` ↔ `stats` import each other both ways.
- Root cause: no role is asked to reuse. The plan role, spec-reviewer and the review role have no rule "find the
  block this change belongs to; a new copy of an existing shape needs a reason". Each task solved its problem in
  place. The Owner never wrote that rule because to him it is obvious; the harness must hold it ("a flag, not
  attention").
- Time (run --stats 10/12, 20 runs): checks are 61 % of task-run work; the spec step is 25 % of story work.

## Decision

### 1. Five layers inside `src/run/`, one folder each

A layer imports only layers below it. Blocks do not import each other.

| Layer | Folder | Holds | May import |
| --- | --- | --- | --- |
| 1 Core | `src/run/core/` | types, run file and its validators, store, ids, errors, time, the one reader of `gates.json` and of the plan file | `src/utils/`, `src/shared/` |
| 2 Adapters | `src/run/adapters/` | git, model call (`model/`, `claude.ts`), processes and cleanup, keep-awake, signals, sandbox, load source, progress writer | core |
| 3 Blocks | `src/run/blocks/<block>/` | one module per building block: `check/`, `role/`, `gate/`, `commit/` | core, adapters |
| 4 Flows | `src/run/flows/` | `planner/`, `runner/`, `task-cycle/`, the transition table, the loop; gate definitions | core, adapters, blocks |
| 5 Reports | `src/run/reports/` | stats and metrics, over one run-folder reader | core |

Under all of them: `src/utils/` and a new `src/shared/` (tool version, stage pattern, skip marks, routing
defaults), so `src/claude/` and `src/run/` stop importing each other. Commands (`src/commands/`, `src/cli.ts`) are
on top. Deviation from the textbook, on purpose: reports read the core directly, not through the flows.

#### 1a. Folders inside each layer (Owner 10/12 evening: "start with the move by folders")

The place of a file follows its imports, not its name. A probe read every import of the 154 files of `src/run/`
(10/12, commit `8e763da`): the first table, made by file names, gave 46 imports against the layer order; the table
below gives 6.

| Folder | Holds |
| --- | --- |
| `core/types/` | the shared types |
| `core/run-file/` | the run file: shape, validators, store |
| `core/config/` | `gates.json`: raw read, config, routing, targets, allow list, shared lists, command name, plan path, modes |
| `core/rules/` | pure rules: task ids, criterion titles, schemas, test timeouts, time, errors, step transitions |
| `adapters/git/` | git and the temporary index |
| `adapters/claude/` | the model call, its arguments and result, stream lines |
| `adapters/process/` | process list, groups, watch, leftovers, signals, keep-awake, outer sandbox |
| `adapters/load/` | load source, load guard, load valve |
| `adapters/env/` | environment, stale build, deprecated files, run timing |
| `adapters/run/` | what a live run holds: the context, the progress writer, the prompter, the plan file |
| `adapters/prompts/` | prompt loading and the prompt texts of the roles |
| `blocks/check/` | run a check, reuse a green, related files, test files, frozen tests |
| `blocks/role/` | one role call: limits, attempt, bounds |
| `blocks/gate/` | the card and the answer loop |
| `flows/runner/` | start, resume, loop, status, watch, end of a run, cancel |
| `flows/task-cycle/` | implement, checks, related, review, retry, commit, generate, defer |
| `flows/planner/` | scout, spec, plan, plan commit, replan, spec change |
| `flows/gates/` | one handler per gate |
| `reports/stats/`, `reports/metrics/` | `run --stats` and the CSV tables |

- The commit and the end of a run are flow steps today (they import other steps), so they live in `flows/`. They
  become blocks when they stop importing steps (section 2a).
- The six imports left against the order: `load-guard` and `role-bounds` → `task-core`; `gates/common` →
  `call-limits`; `run-file-records` → a type of `env`; two reports → `git` and the model result. The layer ratchet
  starts at 6 and only goes down.
- How: a script moves the files (`git mv`) and rewrites every import and every path string in `src/`, `tests/` and
  `scripts/`; one commit, no behaviour change. No model moves a file by hand. The script reads the file-to-folder
  map as data; after the move the folders are the map.
- Tests stay in `tests/run/`; only their imports change.

#### 1b. Types and constants apart from code (Owner 10/12)

Each folder has `types.ts` (types and interfaces only) and `constants.ts` (lists, limits, regexes, fixed texts
only). Every other file holds logic and imports them. A type or constant used by one folder stays in that folder;
one used by several folders goes to `core/types/` or `core/constants/`. A second script moves the declarations and
rewrites the imports. Two ratchets count exported types outside a `types.ts` and exported constants outside a
`constants.ts` (155 and 55 on 10/12); both go to 0.

### 2. A block is a matryoshka: one shared body, differences as data

Each block has one entry function, tested once. What differs per use is passed in as a definition, never copied.

| Block | Shared body (one place) | Per-use definition |
| --- | --- | --- |
| `check` | allow list → load valve → run with time and silence limits → one rerun rule → cleanup → journal of greens → one result format | `{level, cmd, scope}` |
| `role` | prompt load → model call with limits → parse with schema → bounds (git marks, undo) → failure count | `{role, prompt, schema, parser, bounds, onFail}` |
| `gate` | show card → kept-source check (GateChanged) → read answer (word or letter) → cancel → record → resume | `{facts, source, answers: {word → handler}}` |
| `commit` | stage the work tree → commit → note the task commit | message |

A step in the flows layer is a composition: "role, then check, then gate". A new step adds a definition, not a body.

#### 2a. A class where there is state or the outside world; a function for a rule (Owner 10/12 evening)

Today (10/12, `8e763da`): 430 exported functions in `src/run/`; 70 take the context as the first parameter and 109
take the project path; the context has 15 fields. Data has no owner: any function may take anything from the
context.

- A thing that keeps state or talks to the outside world is a class with one owner: the run file store, the git
  repository, the check runner, the role call, the gate.
- A rule computed from data stays a function in `core/`.
- A step receives these objects and calls their methods; it does not reach into a shared bag.
- The list of classes with their methods is written here before any code (docs first). It comes after the move by
  folders and the split of types and constants.

### 3. Checks are one layer with one table: the check ladder

One table in `blocks/check/ladder.ts` says which check runs at which level. No step decides it alone.

| Level | Checks | When |
| --- | --- | --- |
| task | changed test files, the task's verify, lint, related (importers and namers) | each attempt |
| end of run | verify of the ids not green on this tree, `commands.full`, health, trace (story) | gate:measure |
| before push | `commands.full` only when the journal has no hit | release, CI |
| base | `commands.test` only when the journal has no hit | run start |

- **One journal of greens:** `greens[{tree, cmd}]`, read over recent runs. It replaces `greenRuns`, `greenTree`,
  `fullGreenCommit`, `measures.source` and the fix-task skip.
- **Hit rule:** the same command or a superset (`full` ⊇ `test`), on the same tree, or on a tree that differs only
  in files no test imports or names. This closes #146.
- The detail of the ladder is ADR "check ladder" (List 4, item 2); this ADR fixes only that it is one table in one
  block.

### 4. The harness holds the rule, not attention

| Where | Rule |
| --- | --- |
| plan role | each task names the block it extends (`reuses` field); a new module next to a block of the same shape needs a reason |
| spec-reviewer rubric | a spec that adds a second way to do what a block does is a warning |
| review role | a new copy of a block's shape (gate loop, check skip rule, run end, tree snapshot) is blocking |
| test (ratchet) | the layer scan reads all imports, not only new ones; the allowed count only goes down, then is 0 |
| test (ratchet) | no `driverCheck` call outside `blocks/check/`; no `recordGate` outside `blocks/gate/` |
| health | duplicate shapes (60-token clones) ≤ the last count |
| code map | `CODEMAP.md` is written by a script from the code (layers, blocks, each block's entry and its users, folder edges), not by hand; a test fails when the file differs from what the script writes. Roles read the map instead of auditing the code |
| release step | before each release a scripted audit runs (layer scan, clone count, check places, map freshness) and its report goes to `docs/audit/<version>.md`; a number that grew stops the release |
| generators | the driver runs the generators (`commands.generate`, e.g. `pnpm codemap`) after implement and puts their output in the task commit; no role runs or imitates them (Owner 10/12; T9–T11 edited `CODEMAP.md` by hand because implement may not run it) |
| installed skills | (replaces "hired workers", Owner 10/12 evening: "people must be able to install any skill into their harness; how to use them belongs to our pipeline, task and planner") Outside skills are installed the normal way (`npx skills add <repo> --skill=<name>`, `claude plugins install …`) into `.claude/skills/`; nothing is copied into `templates/`, no manifest, no hash. Driver roles get the `Skill` tool. The planner sees the list of installed skills (name and description from each SKILL.md) and writes for each plan task the skills it uses; the implement and review prompts say "invoke these skills first". A task without a plan names its skills in the task text. Proof of use is the progress log (one `Skill <name>` line per call), not prompt text. The hired-worker machinery (`templates/claude/workers/`, `workers.json`, prompt sections, `usedBy` tests) is removed in 0.6.14 |

Principle behind all rows: GLOSSARY → Ideas → **Used twice → one block**.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Keep folders, fix only the 20 imports | ADR 0011 tried exactly this; nothing kept it; the shapes stay copied |
| Rewrite the driver | the driver builds itself; a rewrite has no green state between steps |
| A graph tool (dependency-cruiser) | a new dependency; the scan script already exists (`import-cycles.mjs`, audit `layers.mjs`) |
| Rules only in prompts | a prompt is attention; the ratchet tests make it a flag |

## Consequences

- Behaviour does not change during the moves: every step is green on the full test suite and on evals.
- The `layers` block of `.claude/gates.json` is replaced (the Owner edits it; the exact block is in the plan).
- About 140 files move. Old import paths break at once; tests move with their modules.
- The order and the steps: `.claude/tmp/blocks-plan.md`.

## Amendments

- 2026-12-13 — **Standard tools hold the four general measures** (the Owner: "if a standard tool exists, we use it;
  its metrics are common practice and we do not invent them"). The row "A graph tool (dependency-cruiser)" in the
  alternatives is withdrawn: a dev tool is not shipped to users, so "a new dependency" was not a reason to write our
  own. dependency-cruiser holds the layer rules and the import cycles; jscpd the clones; knip the dead code; ESLint
  the cyclomatic and the cognitive complexity. Each tool keeps today's count in its own baseline file, so a count
  still only goes down. Our scripts keep the rules about this project that no tool has: one entry per block, file
  headers, a test for each block, duplicate rule lists, test hygiene. The `arch-guard` hook stays bash with its rules
  in `.claude/gates.json`: it runs in repos that have no packages. Numbers of both sides on 13/12:
  `.claude/tmp/sources/standard-tools-metrics-2026-12-13.md`. The decision is the Owner's (13/12, roadmap rule
  "Standard tool first"); this text waits for his reading.

## Sources

`docs/audit-2026-12-10.md`; ADR 0011, 0014, 0016; `run --stats` 10/12.
