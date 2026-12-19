# Glossary

The words agent-stack uses, one meaning each, and the ideas the harness is built on. Specs and ADRs use
these words; a spec's own "Terms" section adds only what is local to it. When a word changes meaning, change
it here first.

## Ideas

- **Enforcement outside the model.** What must always happen is held by a program (hook, script, driver),
  not by text the model may ignore. Prompts and skills only guide. This is why hooks exist, and why the
  driver exists (ADR-0001).
- **The program holds the order.** The order of pipeline stages is kept by code, like guards keep single
  actions. Recorded miss behind it: in the first trial `/plan` was never called, and nothing checked the
  "done".
- **The program decides "done".** Checks are run by the harness and judged by exit code; the model's report
  is an unverified claim. `.claude/bin/verify` is the only writer of `passes`.
- **Spec leads the code.** No code for a stage before a human approves its spec (how: the spec flow); later
  spec changes are committed before the code they explain.
- **The human approves at fixed points.** Approving a spec, approving a plan, accepting a result. Push and
  merge are always the Owner's.
- **Cheapen mechanics, never judgment.** Use a cheaper model only where a program checks the result
  afterwards (implementation behind tests and `verify`). Where nothing checks after it — clarifying,
  specifying, planning, sizing, reviewing — use the strongest model. A missed defect in review costs more
  than the tokens saved (Superpowers measured 0 of 10 defects caught by reviewers on a small model).
  A cheap helper whose output is only a hint to a strong role is allowed: the scout's map only says where
  to read first, the driver checks that its paths exist, and the strong role still reads and judges.
- **Amdahl's law for review.** The whole job speeds up only as much as the part you did not speed up allows:
  speedup = 1 / ((1 − p) + p / s), where p is the share of time you made faster and s is how much faster. If the
  human spends 80 % of the time reading code, even an endless speedup of writing gives at most 1 / 0.8 = 1.25×.
  So the harness does not aim to write code faster; it aims to cut what the human must read. The human approves
  the short things — the spec, the acceptance tests, the evidence "criterion → test → green" — and programs check
  the long thing, the code, against them. The human reads code only where the risk is high (an `ask` path).
  Measure: human minutes per accepted change, and defects that escaped (proposed, not measured yet). Outside
  evidence (primary sources read 12/12, notes in `.claude/tmp/sources/review-bottleneck-2026-12-12.md`): a field
  study of 655 firms (Chen, Stratton, Harvard, 2026) — "AI substantially increases code output but has smaller
  effects on final software output", "Code review becomes the bottleneck". The way out is the Assurance level
  (review as deep as the code is critical) and a review whose catch rate is measured, not less review.
- **Review as triage.** The machine reviews first; the human reads what it found, not the whole diff. Each finding
  carries a severity (critical / warning / suggestion — red / yellow / green), the place (`file:line`), the excerpt
  and the reason the reviewer thinks so. Findings come sorted, critical first. The human reads every critical
  finding with its code, skims the warnings, and may skip the suggestions. The human gate is a decision on findings
  ("fix", "accept", "the reviewer is wrong"), not a line-by-line read. Same shape as a machine pre-review of legal
  contracts, where the lawyer reads the flagged clauses with their reasons (our own example:
  `pasajero0/contract-review`, findings high / medium / low with clause, excerpt and explanation). This is how
  review speeds work up instead of being the limit (Amdahl's law for review).
- **The reviewer is measured.** A reviewer the human relies on must have numbers, at least: (1) catch rate — on
  diffs with defects planted on purpose, how many it finds; (2) false findings — how many of its critical findings
  the human marks "the reviewer is wrong"; (3) what review buys — evals with review on and off. Without them
  "the review passed" is a claim, like a model's "done". Not built yet; none of the outside sources read on 12/12
  measures this either.
- **`ask` beats `deny` when a legitimate case exists.** In interactive mode a risky action asks the human;
  in autonomous mode, where nobody can answer, the same rule blocks.
- **A hook catches mistakes; walls come from other layers.** Hooks are a blocklist. Real walls are
  permissions, the OS sandbox, CI and branch protection.
- **Every block has a test, and a legitimate input beside it.**
- **A flag, not attention.** Whatever can be missed will be missed, by the Owner or by the model. So a miss is
  fixed by a check that puts a flag on the gate card, phrased as a concrete question with concrete answers, not by
  "be more careful". Recorded miss (2026-12-04): a plan task's verify ran three whole test folders; it was on the
  plan card, the operator recommended approval, and the task then ran them 68 times. Now the plan card warns.
- **Build only from a recorded miss.** A new mechanism needs a failure it would have prevented, or a need of
  the stage. Parts nobody uses are measured (`agent-stack usage`) and removed.
- **Used twice → one block.** Code used in one place stays where it is. Code with the same shape in two or more
  places becomes one block with one entry and one test; the places pass their differences as data (a matryoshka:
  the shared body inside, the differences around it). The plan role names the block a task extends; review
  blocks a new copy of a block's shape; ratchet tests keep the count of copies and layer violations from growing
  (ADR 0019). Recorded miss: `rule-in-two-places`, 10 defects (#8 to #148).
- **Foundation never waits.** An item that stops rot (structure, reuse, one source of truth, a ratchet, decision
  tracking) goes into the current release plan, never into the backlog. Recorded miss: the layer moves of ADR 0011
  (planned for 0.6.8, not done by 0.6.13, #147) and the patterns skill approved 01/12 sat in the backlog.
- **Install skills, build the runner.** Outside skills are installed the normal way into `.claude/skills/` (any skill the user wants); the factory owns the workflows: which task uses which skill (the planner), the contracts and the code checks around them. Replaces "Hire workers" (Owner 10/12 evening). The idea to copy outside skills and agents into the harness and pin them was tried on 9 and 10 December 2026 and dropped, because it took long to build and needed endless checking.
- **One source of rules.** A rule lives in one place: a skill or an agent. The driver's steps load them and add
  only data and bounds, so a fix to an agent reaches the driver too. Recorded miss: the driver's own review
  text missed the agent's later fixes.
- **Cause** — the column of `docs/defects.md` that names why a defect happened: a short, stable kebab-case name
  (`rule-in-two-places`), the same for every row with that cause. One cause per row: the cause that can repeat in
  other places, not the place that broke (`harness-part-not-tested-with-sandbox`, not "a temp file outside
  `$TMPDIR`"). The log counts defects by cause, not by class, because one cause can show in several places. The
  count of repeats sets the priority. **A cause that repeats gets a check:** at 2 rows, the maintainer plans a check
  for it in the next release; at 3 rows with no test and no planned check (`planned: <version>` in the `Test`
  cell), `pnpm defects --check` fails in CI and the release does not merge. This entry is the one place of the
  rule.
- **The harness is stack-agnostic.** Stack-specific settings live in `.claude/gates.json`; fixed checks that
  are the same for every project live in the hooks, so `update` can deliver them.

## Pipeline

- **Size ladder** — the sizes of work, in Jira's words (decided 02/12/2026). Each size has one word:
  - **Task cycle** (old driver) — the smallest unit of work: implement → checks → review → related check → commit; a retry stays
    inside the cycle. One set of rules for a task and a sub-task, from `gates.json → run` (ADR-0014); the mode gives only the
    work. Not "task loop": "loop" is taken by the driver's step loop and the tuning loop.
  - **Sub-task** — one step of a story's plan: one task cycle, with the `verify` command the plan wrote. Ids
    `subtask-1`, in `subtasks.json`.
  - **Task** — one change with no new contract; a bug fix is a task. Base check → one task cycle → measure →
    ✋ accept. Command: `agent-stack run task`, id `task-1`, fix `fix-1`.
  - **Story** — a feature: requirements (clarify, ✋ answers) → spec + critic → ✋ approve → plan split into
    sub-tasks → ✋ approve → sub-tasks, each a task cycle → measure → ✋ accept. One branch. Command:
    `agent-stack run story`. `agent-stack run plan` does the part up to the approved plan, and
    `agent-stack run story --from-plan <stage>` does the rest later. In the runner the word has a second meaning, see
    **Story (runner)**.
  - **Epic** — work that does not fit one story; made of stories. Today: `run story` proposes a split into
    stories and stops.
  - **Run** — one execution of the driver for a task, a story or the plan of a story. Today: id `r-<date>-<time>`.

  ADR-0015 (06/12/2026): these words hold everywhere from 0.6.10 — ids `task-1`, `subtask-1`, `fix-1`, plan file
  `subtasks.json`; the old words are decoded in **Old names** below.
- **Old names** — the words the code, run files and metrics used until 0.6.9 (ADR-0015). History (specs, past
  CHANGELOG sections, retros, the defect log, ADR texts, past metrics rows) keeps them:

  <!-- old-names:start -->
  | Old | Meaning | New |
  | --- | --- | --- |
  | mode `quick`, `run quick` | one change | task, `run task` |
  | mode `task`, `run task` (before 0.6.9) | a feature | story, `run story` |
  | `Q1`, `Q2` | a task's id | `task-1` |
  | `T1`, `T2` | a plan step's id | `subtask-1` |
  | `F1` | a fix | `fix-1` |
  | `tasks.json` | the plan file | `subtasks.json` |
  | `steps-quick.ts` / `steps-task.ts` | task / story steps | `steps-task.ts` / `steps-story.ts` |
  | `run.quickReviewLines` | small review size | `run.smallReviewLines` |
  | `runs.csv` `mode` `quick` / `task` | task / story | `task` / `story` |

  Spec stage ids are names, not modes: `Q1`, `quick1`, `v04` stay as they are.
  <!-- old-names:end -->
- **Planner** — the driver block that plans a story: scout → clarify (✋ answers) → spec writer (spec + critic,
  ✋ spec) → plan writer (sub-tasks, ✋ plan); replan too (ADR-0016). `run story "<goal>"` runs the planner, then
  the runner, in one run.
  - **`run plan "<goal>"`** — the command that runs the planner alone. After the human approves the plan, the driver
    writes it to `docs/specs/<stage>/subtasks.json`, next to `SPEC.md`, commits it and ends the run. The human
    merges that commit to the base branch.
- **Runner** (old driver) — the driver block that leads a run over a list of tasks: base check → the task cycle for each task,
  one after another → measure → accept (✋). A task run has a list of one task; the list of a story is its plan.
  Measure stops for the human only when a check is red; in a story it also runs the final check. The runner is a
  name for this part of a run, not yet one module in the code. Sequential by decision (ADR-0016): parallel work
  goes above it, one runner per git worktree (an idea for later).
  - **`run story --from-plan <stage>`** — the command that runs the runner over a committed plan, with no planner
    step. It reads `docs/specs/<stage>/SPEC.md` and `docs/specs/<stage>/subtasks.json` from HEAD and copies the plan
    to `.claude/tmp/<stage>/subtasks.json`.
- **Stage** — the id of a story (`A0`, `PAY-12`, `v04`), with one spec and one branch. The gates
  read the stage from the branch name (`stagePattern`). The id names what the stage does: a word, then a
  number (`stats1`), not a code that only a plan explains (`M1`).
- **Spec** — `docs/specs/<stage>/SPEC.md`: acceptance criteria in EARS, unhappy paths, edge cases, numeric
  NFRs, how to verify. **Full** for visible behaviour, **light** (a checklist) for setup work. Approved by a
  human; how depends on the spec flow.
- **Local term** — a word a spec defines for itself only, marked `- **Word** (local): …` in its `## Terms`.
  `trace` checks every other Terms entry against this glossary.
- **Acceptance criterion (AC)** — one checkable statement in a spec, with an id (`AC-3`); tests carry the
  id in their names.
- **ADR** — a numbered architecture decision (`docs/adr/NNNN-*.md`): context, decision, rejected
  alternatives, consequences. Accepted when merged.
- **Plan** — the sub-tasks of a story: every criterion covered by a sub-task, each sub-task with a `verify` command
  and a tier. The working copy is `.claude/tmp/<stage>/subtasks.json`, written by the driver or by `/plan`. Written
  once; only `verify`, a new verify at gate:limit and a replan change it (a replan rebuilds the sub-tasks not done).
  `run plan` also commits the approved plan to `docs/specs/<stage>/subtasks.json`, because git ignores `.claude/tmp/`.
- **Tier** — a sub-task's S / M / L: how much work it is. With the complexity it picks the implementer's route;
  `.claude/gates.json → routing` holds the mapping. An L sub-task that is not split into blocks says why
  (`splitReason`). Not a size of the size ladder (task, story, epic).
- **Complexity** — a sub-task's low / medium / high: how hard its logic is, not how many files it touches. The plan
  sets it from four yes/no questions in the `/plan` skill.
- **Cyclomatic complexity** — of one function: 1 plus each decision point (if, loop, case, catch, `?:`, `&&`, `||`,
  `??` and their assignment forms). ESLint measures it (rule `complexity`, limit 10; run `pnpm lint`). Not the same
  as Complexity, which is a sub-task's size.
- **Cognitive complexity** — of one function: how hard it is to read. Each break in the straight flow counts, and
  nesting counts more. ESLint measures it (rule `sonarjs/cognitive-complexity`, limit 15; run `pnpm lint`).
- **Effort** — the level Claude Code thinks at, `claude --effort`: low, medium, high, xhigh or max.
- **Route** — the model and the effort of one implement or scout call, written `model·effort` (`sonnet·low`).
  For implement the driver picks it from the routing: the retry route for a later attempt, then the risky route,
  then the cell of tier × complexity. A fix task starts on its own cell (M·medium in story mode, the task's cell in
  task mode). The scout always uses `routing.scout`.
- **Kept route** — a later attempt whose cause was not the model's weakness keeps the route of the attempt before:
  an error during execution, an `r` answer at gate:limit (tests changed). A test-conflict answer and a refused
  command count no attempt, so the route stays too. A red check after DONE, a review block and BLOCKED move the
  next attempt to the retry route. The run file counts kept retries in `keptRoute`.
- **Routing** — `.claude/gates.json → routing`: the route of each tier × complexity (9 cells), plus `retry`,
  `risky` and `scout`. Data, not code: the harness template is its one source, and the driver refuses a run when a value is
  missing or wrong.
- **Verify** — a task's command that fails before the task and passes after it; `.claude/bin/verify` runs
  it and records `passes`.
- **Requirement trace** — the link from each acceptance criterion of a spec to the tests that name it, checked
  by `.claude/bin/trace`. Not the timing of a run's steps.
- **Quality gate** — a check of the branch's code before gate:accept: a limit per measure and a pass or fail
  answer. Only files the branch changed count, and a file that was already over the limit on the base branch
  fails only when it grows ("no worse than the base"). `.claude/bin/health` measures; `gates.json → slo` holds
  the limits (the key keeps its old name). It is not an SLO: it judges one snapshot, not a share over time.
- **Old debt** — a changed code file that was over `slo.maxFileLines` on the merge-base with the base branch and
  did not grow. `.claude/bin/health` lists it in the `oldDebt` row and does not count it as broken.
- **Import cycle** — a group of files under `src/` whose relative imports lead back to each other.
  `.claude/bin/import-cycles.mjs` finds the groups with the project's own `typescript` package. `.claude/bin/health`
  shows them in the `importCycles` row, limit 0. A runtime cycle (one import stays when the code runs) is red. A
  type-only cycle (closed only by `import type`) is reported, not red. If the check crashes or exits with an unknown
  code, health cannot run and exits 2. Without the `typescript` package or `src/` files, health shows no row.
- **Switchboard** — the settings of the runner, in `.agents/switchboard/`: the workflows (steps in order) and the roles
  (agent, model, what a role may write). A human edits them; the program decides when the runner stops.
- **Default switchboard** — the switchboard in `templates/switchboard/default/`. `generate` and `init` write it to a
  project; `update` writes it only when `.agents/switchboard/` is missing. A name in a `run` list with no command in
  the project's `gates.json` is left out. A folder that exists is the human's: no command writes into it, except
  `schema/`.
- **Schema folder (`.agents/switchboard/schema/`)** — the JSON Schema files of the switchboard, one for each kind of file. The package owns it:
  `generate`, `init` and `update` rewrite a file of it when its bytes differ, also when the switchboard exists. The index
  does not name its files, and the check skips the folder. A human does not edit it.
- **Plan of a story (`PLAN.md`)** — the tasks of a story for the runner, beside `SPEC.md`: for each task its workflow,
  its criteria, its text and one verify command. A human accepts it; then `agent-stack story` runs all tasks, or a human starts them one by one. It is not the
  `subtasks.json` of the driver. A `docs` task has `Criteria: none`: no test proves a text.
- **Documents section (`## Documents`)** — a section of a spec of the runner. It has one line for each file that the story
  changes: the file and the facts it must state. These lines have no criterion id. Each line is in a `docs` task of the plan,
  and the review of that task checks the facts. A criterion never says what a document says.
- **Built-in run name** — a name in a `run` list of a step that is no command of `gates.json`: the runner runs it itself.
  There are three: `task-verify` (the command of the task), `plan-check` and `norms`. A workflow that uses only these
  needs no command in `gates.json`, and the default switchboard keeps them when it leaves out empty names.
- **Plan check (`plan-check`)** — a built-in run name. Between `write` and `review` of the `plan` workflow, code reads the
  `PLAN.md` that the run wrote and lists every problem, one line each: a field missing or empty, a workflow the switchboard
  has not, a task with no text, two tasks with one number (a story refuses both), a criterion id the spec has not, a criterion in no task, a verify that cannot fail, is not one plain command, is
  not allowed, names no file, or runs a whole folder. A task names a workflow that runs `task-verify`. `Criteria: none` is
  right for a task whose workflow writes no code or tests (from the `writes` of its roles), and wrong for any other. A
  criterion that only such a task names is a problem: no test of it can exist. A PLAN.md counts
  only with a SPEC.md beside it. Red goes back to the writer with these lines; a fault of the environment (the allow list
  cannot be read, the spec has no criterion id) is the stop `blocked`. No model is called. A verify names one test file:
  stacks that test by package (`go test ./pkg`) are not covered yet.
- **Norms (`norms`)** — a built-in run name. It runs `.claude/bin/health` after the checks of a task. Exit 0 is green.
  Exit 1 with the line `SLO broken:` (a limit is broken) is the stop `norms`: a human decides, and the writer never gets
  the task back, because it must not split an old file on its own. Any other end (exit 2, exit 1 with no such line, a
  missing script) is the stop `blocked`: norms could not measure. A step with `norms` may not have `onRed`. Neither
  `norms` nor `plan-check` counts as a check of the code for the warning "no check ran after the code was written".
- **State of a run (`state.json`)** — `.claude/tmp/workflow-runs/<run-id>/state.json`: what a run of the runner cannot read again, so
  a human can go on with it: the task, the base, the last commit, the branch, the hash of each rule file, the step that stopped
  or runs next, how the run ended, the attempt, the feedback, the records, the warnings, the report of the last writer, and
  the tree of the files. It is written before the first step and after each step, atomically. A state that cannot be written
  is a warning. A state that cannot be read is a refusal of a resume. Roles cannot write there: Edit and Write by the hook
  guard-file, Bash by the sandbox (`denyWrite`). The gap: where the sandbox is off, a role can write the state file with Bash.
  The runner itself needs the folder, so it does not start inside the sandbox of Claude Code: it refuses and says so. A resume still trusts it only for the place of the run (the step) and for
  facts that git can check (the base is an ancestor of the last commit, and the commits between them are the commits of the
  records); the attempts are cut to what the workflow allows. A decision of a human never comes from the state: an allowed old
  test is in `.agents/accepted/<run-id>.tests.json`, an accepted norm in `.agents/accepted/norms.json`.
- **Resume (`agent-stack resume <run-id>`)** — a run of the runner that stopped (or was killed, or aborted) goes on with
  the answer of a human. The run keeps its id, its folder and its journal. With no option, the step that stopped runs again (a human
  fixed something by hand). `--comment` is an answer for the roles: the run goes back to the `onRed` step of the step that
  stopped (else the nearest writer), and gets as many new attempts as the workflow has. `--allow-test <path>` allows one old
  test file to change. `--accept-norm "<reason>"` accepts the broken norm, and the step `norms` runs again and passes by the
  acceptance. The last two are for a human at a terminal. With `--comment`, the questions and the review notes of the
  attempts before the answer are no longer open: the card of `accept` shows one line with their numbers, and the journal
  keeps them. With no comment, the questions of the step that stopped stay open. A file that is not documentation and was changed by hand since the stop
  needs the checks again: the run goes on at the first step after the nearest writer; a writer that stopped runs again
  first. A run that was killed in a role step (the state says a step is at work) keeps the rules of writes: what the role
  changed is judged before the step runs again. The files that a role wrote against the rules of writes are in the state; a
  resume is refused until a human puts them back (`git checkout <tree> -- <files>`). A resume is refused when HEAD or the branch is not where the run left it, when the run is done,
  or when the switchboard no longer passes the checks of a start. A rule file that differs from the start of the run needs a
  `yes` of a human at a terminal. A run of a story keeps two facts over a resume: the commands it leaves out and its
  **Review base**. The resume says so in a warning, and is refused when the review base is not a commit of the repository or
  not an ancestor of the base of the run, or when a left-out command is not in `atEnd` of the story file now. It is not
  `run --resume` of the old driver.
- **Allowed old test** — an old test file that a human allowed one run to change (`--allow-test`). The rule of old tests skips
  exactly these paths, and only while the path is an ordinary file. Deleting or replacing one still stops the run: the
  permission is to change. The paths are in `.agents/accepted/<run-id>.tests.json`. The answer of a done run has the warning
  `old test files changed with the permission of a human`.
- **Accepted norms (`.agents/accepted/norms.json`)** — the broken norms that a human accepted (`--accept-norm`): the name of
  the measure, the file (for `maxFileLines`), the accepted value, the branch, the run, the reason and the time. They are read
  from the output of `.claude/bin/health`, never from `health.jsonl`. The step `norms` is ok when each broken measure is
  accepted on this branch with a value not smaller than the value now; the answer then has a warning with the file, the value and
  the reason. A file that cannot be read accepts nothing, and the stop says so. A line `SLO broken:` that no measure
  was read for (an `over limit:` line counts only for a file of the work tree, with ` base ` once) is never accepted.
- **Epic file (`EPIC.md`)** — `docs/epics/<name>/EPIC.md`: the stories of an epic in order, each with its stage id.
- **Index (`switchboard.json`)** — the one file of the switchboard that names its other files (`workflows`, `roles`, and
  `gates` and `story` when there are such files). A file in the folder that the index does not name is a mistake.
- **Gate of a workflow** — an entry of `gates` in the switchboard: `{ "plan": { "after": ["spec"] } }` means the workflow
  `plan` starts only with a run of `spec` that a human accepted. A start with no `--after <run-id>` of that kind is
  refused before any model call. It is not a gate of the old driver and not `.claude/gates.json`.
- **Acceptance mark** — `.agents/accepted/<run-id>.json`: the run, its workflow, its commits, the files they changed and the
  time. Only `agent-stack accept <run-id>`, run by a human in their own terminal, writes it. A gated start reads it and
  refuses when a commit of it is not in the history of HEAD, or a file of it changed after the yes. The one other writer is
  the release check: it runs `accept --yes` only in its own temp project, which is thrown away.
- **Run with no guarantees** — a run of the runner that started, or went on, with the guard of the switchboard off:
  `guard-file.sh` is not registered for Edit and Write, is not executable, is an older version, or hooks are disabled. The
  run still starts, because taking the guard off is the right of the human. It prints `NO GUARANTEES`, its first warning
  names what is missing, and its answer and journal say `guaranteed: false`. A second cause: the task changed a file that
  is not documentation, and no check ended with exit 0 after the last step of a role that writes code or tests and after
  the last `generate` that ran. A check is each command other than `generate`. The run is still done, with its commit.
- **Measure gate** — `gate:measure`, before gate:accept in task and story mode. The driver runs the full test
  command, `.claude/bin/health` and, in story mode, `.claude/bin/trace <stage>` on the final tree. All green: the
  run goes on to gate:accept with no stop. Any red: the driver still runs the other measurements, then shows one
  card that names every red measurement with its output tail. The run waits for `f <text>` (a fix task), `a <reason>`
  (accept; the run file keeps the reason) or `c` (cancel).
- **Full check** — the optional command `commands.full`. In story mode, the measure gate runs it after all sub-tasks,
  even if an earlier check was green on the same tree. A task run does not run it.

## Workflow and runner (0.7.0)

The words of the runner. The old driver keeps its own words (**Task cycle** (old driver), **Runner** (old driver)) until it goes.
The word "orchestrator" is not used: in the industry it names who decides the order, and here that is the runner.

- **Workflow** (рабочий процесс) — the order of steps, written in the switchboard (`workflows.json`): `task`, `spec`, `plan`,
  `docs`, `epic`, and `story-end` (the end run of a story). A workflow is a name and a list of steps. Not "pipeline", and not "task cycle". The command that
  runs one is `agent-stack start <workflow> "<text>"`.
- **Runner** (линия) — the program that leads a run through the steps of its workflow: it stops, goes on after a human,
  and holds every guard. It is the folders `src/runner/`, `guards/`, `checks/`, `roles/`, `switchboard/` and `journal/`.
  It never lets the chat decide the order of steps. (The old driver has its own **Runner** (old driver).)
- **Operator** (оператор) — the chat: it talks to the human, starts workflows and reports; it never decides the order of
  steps. See **Operator chat**.
- **Step, run, role** — see the entries **Step**, **Run** and **Role**.
- **Story (runner)** — the tasks of an accepted plan, run one after the other by `agent-stack story <plan-run-id>`, then one
  end run. Each task is a usual run. The plan run (the accepted run of a workflow named in `after`) gives the story its id. The
  settings are the story file `story.json` of the switchboard. The old driver has its own **Story**.
- **Story state** — `.claude/tmp/workflow-runs/story-<plan-run-id>.json`: the ids of the runs of a story, its branch, the commit
  where it began and the tasks that a human did by hand (`--from`). Only the program writes it. Whether a task is done is read
  from the state of its run and from git, not from this file.
- **End run** — the run of the workflow named by `end` in `story.json` (default `story-end`) that judges the whole story:
  it has a review and may have the full tests. It writes no file and makes no commit. It sees the work from its **review
  base**. It ends as a stop when it is red.
- **Fix run** — the run of the workflow named by `fix` in `story.json` that mends what a red end run found. A new end run
  follows it. One call of the command starts at most `fixes` of them.
- **Review base** — the commit from which a role that only reads sees the work. For a usual run it is the start of the run. For
  an end run it is the last accepted commit of the plan run, so work that a human did by hand is seen too. A guard of the run
  still compares files with the start of the run. A run that goes on with **Resume** keeps its review base.

## Driver (ADR-0001)

- **Driver** — `agent-stack run`: runs Claude Code headless one stage at a time, runs the checks itself,
  stops for the human at gates.
- **Step** (шаг) — one unit of the pipeline the driver executes (in the runner: one action inside a workflow): scout, clarify, spec, plan, base-check, implement, checks,
  review, commit; a gate is a step that waits for the human. Not a *stage*: a stage is planned work with a
  spec.
- **Generator** — a script that writes a file from the code (`pnpm codemap` writes `CODEMAP.md`). It is listed in
  `commands.generate`. The driver runs it after implement and commits its output. No role edits its output by
  hand (ADR 0019 section 4).
- **Run** (прогон) — one execution of the pipeline for one piece of work (in the runner: one execution of a workflow); its state is the **run file**
  (`.claude/tmp/runs/<run id>/run.json`), written only by the driver.
- **Run environment** — the `env` object of the run file: the OS platform and release, the Node version, the
  agent-stack version and the claude CLI version (null when `claude --version` fails). The driver writes it once,
  when the run starts; a resume keeps it. A run file without it is valid.
- **Owner** — the human whose repository and run it is. The Owner sets the intent and the policy, alone edits
  `gates.json`, and does push, merge and tag. Not every "human" in this glossary: whoever answers a gate is "the
  human", and in human on the loop the operator chat answers most gates.
- **Run modes** — how much of a run the human decides. Three names on one scale:
  - **Human in the loop** — semi-autonomous: the human approves actions as they happen. Here: a chat session
    where the human answers the gates.
  - **Human on the loop** — autonomous: the Owner sets the policy (the intent, in the evening), watches, steps in
    on exceptions and checks the result (the PR, in the morning). The operator chat closes the gates. Here: a
    night session with the operator.
  - **Human out of the loop** — fully autonomous: even merge happens without the Owner. Not used and not
    wanted: merge is by hand only.
- **HITL** — short for human in the loop. In a message of the operator chat it marks whether the human is
  needed now, in one fixed form: `HITL: no` at the end of a run status line, `**HITL: yes** — <question>` as the
  first line of a message that needs the human. In human on the loop, `HITL: yes` is an exception, not a switch
  of mode.
- **Live run** — a run whose status is `running` and whose driver process is alive. spec-gate steps aside for
  a live run on its own branch: its `codeBy` check in any mode, its spec and plan checks in task mode.
- **Driver call** — a Claude process the driver started, with `AGENT_STACK_RUN=<run id>` in its environment;
  its hooks inherit that variable.
- **Run mark** — the variable `AGENT_STACK_OWNER` that the driver puts into the environment of every Claude call
  and every check; what they start inherits it. Its value is one or more tokens `<run id>:<driver pid>`. Not
  `AGENT_STACK_RUN`: that one marks a driver call for the hooks, and the project's own tests must not get it.
- **Own process set** — the processes that the driver counts as started by one claude call or one check: the
  child it spawned, every process that shows the driver's own run mark token, and every process whose parent is
  already in the set. The driver keeps the set while the call or check runs: it reads the process list every 2
  seconds. Each entry is a pid with its start time, so a pid that the system gave to a new process does not count.
  An entry stays after its parent dies and after it changes its title. Not found: a process with no mark whose
  parent started it and ended inside one 2-second gap.
- **Leftover process** — a process of the own process set of a call or a check that is still alive after that call
  or check has ended (or after the driver that started it died), also when it left the process group, changed its
  title, or has parent PID 1.
- **Cleanup** — what the driver does after the group kill when a call or a check ends, also when the driver ends
  while one runs: it reads the process list and kills every leftover process. It never kills by name or folder.
  A driver killed with SIGKILL (`kill -9`) cannot clean up. So `--resume` of its run, before the first step, kills
  every process with this run's mark token and a dead driver pid, and their children (when `resume`).
  When the process list cannot be read (a closed sandbox), cleanup is off. Then the driver stops at
  gate:cleanup-off at the start of the run and at each resume, before the first step. The gate names the reason.
  A run of the runner (`agent-stack start`) cleans up after each step and at its end, and when it takes over the lock of a dead
  run. The switch `AGENT_STACK_SWEEP=0` turns off this job only; the answer then has one warning that names the switch.
  Limit on macOS: `ps -E` hides the environment of Apple-signed programs (`sleep`, `sh`, `tail`), so an orphan of such a
  program is not found (defect 193); it is found only through a marked parent that is still alive.
  `g` goes on without cleanup, and the driver records it in `run.json` `gates`; `c` cancels the run. If the run
  waits at another gate, `--answer g` comes first, then the answer for that gate.
- **Stop mark** — the file `.claude/tmp/runs/<run id>/STOP`, written by `run --stop`. A live driver that sees it
  stops the run as interrupted; `--resume` removes it and goes on.
- **Mode** — the path a run takes, made of the driver's blocks (**Planner**, **Runner**, **Task cycle**):
  - **task** (`run task`): the runner with one task — base check → task cycle → measure → accept.
  - **story** (`run story`): the planner, then the runner over the sub-tasks. `run story --from-plan <stage>` has the
    same mode, starts at the base check and has no planner step.
  - **plan** (`run plan`): the planner alone — scout → clarify → spec → plan → a commit of the spec and the plan.

  Not built yet: **bug** (a failing test first), **refactor** (green before and after, tests untouched).
  - **Mode names** — the `names` field of the run file says which words `mode` uses. No field: the old words
    (**Old names** above). `"jira"`: the size ladder words (`task` for one change, `story` for a feature) and `plan`. The hooks
    read both (names1); any other value matches no mode.
- **Size** — clarify's verdict on the work, on the size ladder: **task** (a full spec with one or two sub-tasks),
  **story** or **epic** (the run proposes a split and stops).
- **Gate** — a point where the run waits for the human: answers, spec merge or spec approval, plan approval,
  measure, acceptance, limit.
- **Spec flow** — `gates.json` → `specFlow`: how a human approves a spec. **merge** (the default, for a team):
  the spec comes on its own branch and merging it into the base branch is the approval. **branch** (for one
  person): spec, plan and code stay in the current branch, and the human's answer at gate:spec-approve is the
  approval; the spec may change there later and is approved again. The allowed names are one list in code.
- **Main question** — a question before a spec whose answer changes the work the most. The human answers each one.
  At most 5 per round, in the grill skill and at gate:answers.
- **Minor question** — a question before a spec with a recommended answer in one line. The recommendation holds
  unless the human changes it; the spec states the decision it took. At most 10 per round; more means the work is
  probably bigger than stated.
- **Gate card** — what a gate shows, built once (rebuilt only when it goes stale) and kept in the run file: a title, the facts, what the human
  must decide, and the answers it takes. The terminal prints it short for a person; `--status --json` gives the
  same card to a program. One source, so the two never say different things.
- **Operator chat** (оператор) — a Claude Code chat that runs the driver, or starts the workflows of the runner, for the human: it starts a run, shows each gate
  card, passes the human's answer with `--answer`, and reports at the end. It does no step's work itself; the
  driver's roles do. By default (`codeBy` `"driver"`) spec-gate holds this: code edits outside `openPaths` and outside a
  driver call are refused. It speaks `language.chat` (English by default) and keeps terms in `language.terms`.
- **Name glob** — a `testGlobs` entry whose last segment is a name pattern, such as `*.test.*` or `**/*.test.ts`. The
  driver passes a changed file to the test file command only when its base name matches a name glob.
- **Folder glob** — a `testGlobs` entry whose last segment is only `*` or `**`, such as `tests/*`. A file that matches
  only a folder glob stays protected as a test file, but the driver does not pass it to the test file command.
- **Test helper** — a file under a folder glob whose base name matches no name glob, such as `tests/arch/card-tree.ts`.
  The driver does not run it alone; the related check and the full test command cover it. With no name glob in
  `testGlobs`, no file is a helper.
- **Related check** — the step that runs `commands.related` on the test files that import a changed source file
  directly (a static import or require of its relative path). It runs after the review passes or is skipped, right
  before the commit. A red one fails the attempt; an attempt the review rejects runs none. No key or no source file: no
  step. No test imports a changed file: the step runs no command and the progress log says why. A changed file that is
  not JS or TS, path aliases (`compilerOptions.paths`), or a tsconfig that cannot be read or has an unexpected shape:
  the command gets the changed source files instead, and the progress log says so.
- **Attempt** — one pass of implement → checks → review → related check for a task. Limited by `run.attempts` (default 2), the same
  in every mode; a later attempt runs on the retry route, unless its cause was not the model's weakness (kept route).
- **Review skip** — `gates.json → run.reviewSkip` (`paths`, `maxLines`): the Owner's list of safe changes. Every task
  cycle ends with a review; a task skips it only when every changed file matches `paths` and the diff is at most
  `maxLines`. CI files, check configs, dependency manifests and executable files are never skipped (ADR-0014).
- **Review depth** — how deep the review of a task goes: a **small review** for a diff of at most
  `run.smallReviewLines` (120) with none of the never-skipped files, else a **full review**. Both run on opus with
  the same prompt (Cheapen mechanics, never judgment); the depth is recorded on the task (ADR-0014).
- **Limit reason** — why a run stops at the limit gate: one value of `LimitReason` (`src/run/core/types/types.ts`),
  such as `attempts`, `fuse` or `decision`. A new reason extends that type.
- **Setting** — a number or a list that bounds work, such as a timeout, attempts or allowed commands. It is a key of
  `gates.json` with its default in `DEFAULTS` (`src/run/core/config/config.ts`), never a constant next to logic. Not
  `TARGET_RANGE`: that is the table of SLO targets.
- **Limit gate** — where a run stops when attempts run out, review findings stop shrinking, or the fuse
  blows: one more attempt (on the retry route), raise the fuse (only when the fuse blew), or cancel.
  - **Decision** reason: the spec or plan role asked the human instead of doing its job. The human answers,
    and the role runs again with its questions and the answer. A blind re-run would only ask again.
  - **Test conflict** reason: the implementer found an existing test or verify that contradicts a criterion,
    and left it alone. The human fixes the test or the spec, or answers; no attempt is counted.
  - **Tests changed** reason: the task deleted or weakened a test that was there before it, or changed a check
    config (CI, test or lint settings), and no listed change covers it. The human allows the change or sends the
    task back.
  - **Refused command** reason (`refused-command`): a check command is not allowed by the allow list, so the driver
    did not run it. The human changes the command or the list by hand and retries; no attempt is counted.
  - **Load** reason (`load`): the load pause ended after 10 minutes with the load still not below `run.loadResume`.
    The card shows the load, `run.maxLoad`, `run.loadResume` and the minutes waited. The human retries when the
    machine is quiet, or cancels; no attempt is counted.
- **Load guard** — the driver's protection of the machine from its own checks, in four parts (`run.loadWarn`,
  `run.maxLoad`, `run.loadResume`):
  - **Sensor**: the driver reads the 1-minute load average before each step and once a minute while a check
    runs. It writes the number to `progress.log` and to the step's entry in the run file (the highest one). It reads
    nothing on Windows.
  - **Warning**: above `run.loadWarn` the driver prints one warning line in `progress.log` and in `run --watch`.
  - **Load pause**: above `run.maxLoad` before a step, the driver cleans up the processes of this run, then waits
    and checks every 30 s. It goes on when the load is below `run.loadResume`. After 10 minutes without that, it
    stops at gate:limit with the reason `load`. Not the **fuse**: the fuse limits calls or cost, the load pause
    limits the machine's load.
  - **Valve**: when the check command is vitest, the driver adds `--maxWorkers=2`. `gates.json` stays as it is.
- **Base check rerun** — when the base check is red and every failed test hit its time limit (vitest prints `Test
  timed out`), the driver runs it once more. First it waits, as in the load pause, until the load is below
  `run.loadResume`. If the load stays high for 10 minutes, there is no rerun: the run stops at gate:limit with the
  reason `load`. A second red, or a rerun past the check limit, stops the run, and the message names the rerun. A red
  with any other failure stops at once. No attempt is counted.
- **Keep awake** — the machine does not sleep during the whole run, gate waits included. Every keep-awake process ends
  by itself. During a step it ends with the driver (`caffeinate -i -w` on macOS, `systemd-inhibit` with `tail --pid` on
  Linux); its pid is in `awake.pid` in the run folder. At a gate the driver replaces it by one that ends after
  `run.awakeAtGateMin` minutes (default 20; 0 means 12 hours). `--resume` replaces it again; a finished or cancelled run
  stops it, and any driver command stops the process of a run that is not running or waiting. If the driver cannot
  check or stop a process, its pid stays in `awake.pid`. `run --status` and the session-start hint name such a
  **leftover keep-awake** with the line `kill PID`. If the process list gives no answer for the pid, they say it was
  not checked, and to confirm first that it is `caffeinate` or `systemd-inhibit`. If no tool exists, the driver writes
  one line in `progress.log` and goes on. A run of the runner keeps the machine awake while it works; the switch
  `AGENT_STACK_KEEP_AWAKE=0` turns off this job only (the answer has one warning that names it). The switch
  `AGENT_STACK_LOAD_WAIT=0` turns off only the load wait of the runner, and has the same warning.
- **Listed change** — a change to an existing test that the task's text or a criterion orders. The implementer
  lists it in `testChanges` with the test (`file:test name`) and the reason. The driver does not stop for it: a
  listed test covers a deleted or replaced test file, and fewer tests or assertions, in its whole file. A listed
  change never covers a skip or focus mark, a check config or a package manifest. The review always runs when
  a task has a listed change, and checks each one; the accept card shows them. One exception: a test that names an
  acceptance criterion id such as AC-3 in its title pins a spec decision. If the diff of a listed test file removes
  or changes such a title, or an `expect` or `assert` call inside such a test, the driver stops at gate:limit with
  the reason `test-conflict`, and the human decides. Fixture data, comments and new assertions do not stop it. The
  file extension picks the language of the test file. In bats, a line with `[`, `run` or `assert` is an assertion.
- **Answer word** — the name of a gate answer. Each gate answer has a word and a letter. The card shows the word
  first, then the letter: `accept (a)`. One shared parser takes either; the word in any case, with its text after
  it (`retry fix it` is `r fix it`). The words: `approve` (a), `accept` (a), `reject` (r), `retry` (r), `allow`
  (a), `fix` (f), `limit` (f), `fixed` (v), `defer` (d), `edit` (e), `replan` (p), `restore` (r), `go-on` (g),
  `cancel` (c). At the size prompt of gate:answers the words are `task`, `story`, `epic`. A card kept by an older
  driver has no words: they come from the current card definition.
- **Deferred task** — a plan task the human set aside at the limit gate (`d <reason>`). The driver saves its
  work as a patch in the run folder, resets the tree to the task's base, and goes on with the next task. A
  deferred task is not done: the accept card lists it with its reason, and the final check leaves it out.
- **Replan** — the answer `p <reason>` at gate:spec-approve after a change to the approved spec. A plain `p` works
  like a plain `a`: only after the human committed the change with a new `## Changes` entry. The driver approves
  the change as `a <reason>` does, saves the open sub-task's work as a patch, and the plan role rebuilds only the
  sub-tasks not done. Done sub-tasks keep their commits; deferred ones stay deferred. The new plan goes to
  gate:plan-approve, then to the first new sub-task. If the change came at gate:plan-approve (no plan was approved
  before), approval goes to base-check, as for a first plan.
- **Marked for deletion** — a file whose first line starts with `@deprecated delete:` and a reason (a comment opener such as `//` or `#` may come first).
  In a file that starts with `#!`, the marker is on the second line.
  The implement role cannot delete a file, so it marks one and goes on (its rule is in `.claude/agents/implementer.md`).
  A file that cannot hold a comment stays unmarked: the role names it in its report.
  guard-bash refuses a delete command of a subagent or a role and writes it to `.claude/tmp/delete-later.txt`; `clean-deprecated` prints that list and, with `--yes`, empties it.
  To rename or move a file, the role writes the full content at the new path, updates every reference, and marks the old file `@deprecated delete: renamed to <new path>`.
  The old file keeps its content, never an empty stub.
  The accept card lists every marked file of the working tree with its reason and the files that still import it.
  Only `clean-deprecated` removes it.
- **`clean-deprecated`** — `agent-stack clean-deprecated`: lists the files marked for deletion in the working tree.
  With `--yes` it removes them in one commit `chore: remove deprecated files`; the commit body names each file and
  its reason, so `git revert` brings them back. It refuses on a dirty tree and when another file still imports a
  marked file. Only a human runs it.
- **Replaced verify** — a task's verify the human changed at the limit gate (`e <command>`). The driver checks it
  like a plan verify, writes it into the plan file, keeps the old one in the run file, and runs the checks again
  with no attempt counted. The reviewer is told.
- **Allow list** — `gates.json` → `run.allowedCommands`: the commands the driver may run as checks (each task's
  verify, the config commands, the base-check). Each entry is a prefix of whole words; everything else is refused.
  Without the setting, a default from `commands` holds. One matcher, `.claude/bin/allowed`, decides for the driver
  and for `.claude/bin/verify`. It limits the command line, not what the command runs.
- **Role** (роль) — what one Claude call is asked to be (in the runner: a model inside a step, with its own rights and skills): scout, clarify, spec, plan, implement or review. Each role has
  its own tools, model and output schema. Its rules come from the project's skill or agent, never from a copy
  in the driver (scout has none: its few rules are in the driver's prompt; clarify loads the grill skill). The role returns
  data, and the driver writes the files it owns, such as `subtasks.json`, `scout.md` and the commits.
- **Scout** — the first step and role of a story run: one cheap read-only call (`routing.scout`) that lists the
  files and line ranges that matter for the task, each with one line of why. The driver writes the list to the
  run folder as `scout.md` and gives it to clarify, spec and plan as their starting map. The scout is never
  re-run after a failed call: the run goes on without a map.
- **Excerpts file** — `spec-excerpts.md` in the stage folder: the code and doc excerpts a spec stands on, each with
  its path and line numbers. The spec role collects it once, before the spec. Under the driver the excerpts come
  in the reviewer prompt, and the driver writes the file from the spec role's answer. After that the spec role and the
  spec-reviewer read this file, not the code. The driver removes it before each spec role call.
- **Full pass** — a spec-reviewer call that reads the whole spec and the excerpts file, checks every rubric item
  and gives a verdict per section (ok or fix). Under the driver the excerpts come in the reviewer prompt, and the
  driver writes the files from the spec role's answer. At most 3 per spec step; the role counts them in words
  ("full pass 1 of 3").
- **Point check** — a spec-reviewer call that checks only the named red findings against the changed lines and
  marks each one closed or open. It looks for no new findings.
- **Red finding** — a spec review finding with severity critical. It gives the rubric item, the spec line and
  what does not hold. Only an open red finding starts point fixes or another full pass; warnings and suggestions
  are notes. A red finding still open after the third full pass goes to the human on the spec-approve card under
  `NOT CLEAN`.
- **Project-only call** — every call the driver makes loads only the project: its `.mcp.json`, project
  settings and CLAUDE.md. It loads nothing of the user's: no global CLAUDE.md, memory, plugins or account
  connectors. This keeps the user's private context out, and keeps the cost down (the account connectors
  alone were about 150k tokens a turn).
- **Fuse** — the run-wide cap (`run.fuse`). It is not a budget: it stops a run that went wrong. It comes in
  three kinds:
  - **calls**, the default: Claude calls per run. It fits a subscription, where what runs out is the usage
    limit, not money.
  - **usd**: for API billing.
  - **off**.

  Turns per call and attempts per task apply whatever the kind.
- **Feedback** — what sends a run back to implement: the failing command and its output, review findings,
  the human's comment.
- **Run stats** — `agent-stack run --stats`: a summary over every run folder of the repo, read only from the run
  files, the call files and the lock. It measures how the driver works; it changes nothing.
- **`agent-stack stats`** — the command of the runner: it reads the journals under `.claude/tmp/workflow-runs/` and prints one table for each workflow and for all runs. It differs from **Run stats** (`agent-stack run --stats`), which reads the run folders of the old driver. It changes no journal; with `--csv` it writes that one file.
- **Green at first attempt** — a column of `agent-stack stats`: for a step, the share of runs whose first line of that step has `outcome` `ok`. It differs from **First-pass success**, which is a share of whole tasks of the old driver committed after one attempt: this one is counted per step, from the journals of the runner, and does not read `attempt`, because `attempt` is the round of the whole run.
- **First-pass success** — the share of started tasks that were committed after one attempt (`attempts == 1`).
  A fix task fix-*k* counts like any task.
- **Iterations per task** — the mean `attempts` of the started tasks. 1.0 means every task passed the first time.
- **Quiet stop** — the driver stopped a call because it printed nothing for `run.quietTimeoutMin`, with no Bash tool
  open, and started it again. The run file keeps each one in `quietStops`.
- **Hung check** — a check command that printed no new output line for `run.checkSilentMin` minutes. The driver
  stops it and runs it once more; if the second run is silent that long too, the check counts as timed out. The
  default is 0, which turns this off. The limit only works when every check command prints progress lines, for example
  vitest with `--reporter=verbose`. Set it above 0 only then.
- **Metrics tables** — the CSV files under `docs/metrics/` that `agent-stack metrics` writes: from the run records
  `runs.csv`, `steps.csv`, `stops.csv`, `gates.csv`, `calls.csv` and `tasks.csv` (one row per run, step, limit stop,
  gate answer, call and task); from the repo `evals.csv` (eval results files), `defects.csv` (`docs/defects.md`) and `health.csv`
  (`.claude/tmp/health.jsonl`). The first column `format` is the format version; new columns are only added at the
  end.
- **Answer source** — who answered a gate and on what ground, kept in the gate record as `by` (`chat`: the operator
  chat; `human`) and `ground` (`policy`: the Owner's policy; `human`: the human's word). The operator chat passes
  them with `run --resume --by … --ground …`; a terminal answer is `human`/`human`. An unknown source stays absent.
- **Driver SLO** — a target for a share of good runs or tasks over a window, the last 20 runs of a mode — for
  example "75 % of tasks pass on the first attempt". The gap between the target and 100 % is the error budget;
  when it is spent, new features wait and the driver's reliability is fixed first.
- **Throughput** — how much work the driver does for its time and money: tasks per hour of work, cost per task,
  minutes a run waited for a human, plan estimate against actual time. Release sizes come from it.
- **Rework** — work the driver does again on a task: every step entry of a task from its second `implement` entry
  on, and every step entry of a fix task fix-*k*. `run --stats` shows its share of work time and of cost.
- **Run archive** — `docs/metrics/runs/runs-<version>.tgz`, written by `agent-stack metrics archive`: the run
  folders under `.claude/tmp/runs/` whose id no earlier archive in `docs/metrics/runs/` holds (it reads their file
  lists), with the machine paths replaced (`<repo>`, `<tmp>`, `~`). Entries that are not run ids are skipped. It is
  refused when a secret or the home path is left.

## Evals

- **Eval task** — one regression case for the driver and the runner: `evals/tasks/<id>/task.json` and a tiny
  fixture repo. It names a mode, a description, the outcome the driver must reach and a check command, and may
  name the routing cell of its first implement call. Not a *task* of a plan.
- **Runner object** — the optional `runner` key of `task.json`: the `workflow` to start (default `task`), the
  `expect`ed outcome (`done`, or `stop <name>` with a stop name of the runner) and the `check` (default: the
  task's own). `scripts/eval.mjs --runner` refuses a picked task that has none.
- **Eval runner** — `scripts/eval.mjs`: runs each eval task k times, each time in a fresh temp copy with the
  harness deployed, and writes a results file under `evals/results/`. It never changes this repo's code or runs.
  It runs the driver (`run task`), or with `--runner` the runner (`start <workflow>`, on a branch `work`; the
  results file then says `program: runner`). The runner never gets an answer of a human: a stop stays a stop.
- **Release check** — `scripts/release-check.mjs`: one command for the live checks of a release, run by a human in
  their own terminal. Part `story` (a spec, a plan and a story in a temp project), then part `evals` (the eval runner
  with `--runner`). It writes a result file and a log under `.claude/tmp/release-check/`.
- **Try** — one run of one eval task by the eval runner, from a fresh temp copy to the check. Not an *attempt*:
  an attempt is one pass of implement → checks → review inside a run.
- **pass@1** — the share of tries that passed. For a task: passes / tries; in total: all passes / all tries.
- **pass^k** — reliability: for a task, 1 when all its k tries passed, else 0; in total, the share of eval tasks
  with all k tries passed. A task can have a high pass@1 and pass^k 0.

## Harness parts

- **Harness** — what agent-stack deploys into `.claude/`: hooks, `bin/` scripts, subagents, skills,
  settings.
- **Hook** — a script Claude Code runs on an event. **PreToolUse** hooks can block an action; **Stop**
  hooks can send the model back once; **SessionStart** hooks add context.
- **Gates (hooks)** — the blocking hooks that hold the process: **spec-gate** (spec merged, then plan, before
  code), **cheat-guard** (no skipped tests or suppressed checks), **arch-guard** (no imports across layer boundaries).
- **Guards** — the blocking hooks that hold single actions: **guard-bash** (no push, no foreign package
  manager, ask before download-and-run or reading secrets), **guard-file** (harness files, lockfiles,
  generated files, `subtasks.json`).
- **Helpers** — the hooks that never block: **post-edit-lint**, **session-start-context**, **stop-flag-reflect**.
- **Fail closed / fail open** — what a hook does when it fails itself: jq is not on PATH, `gates.json` is broken,
  the input is empty or broken, or an error inside. A gate or a guard fails closed: exit 2 and one line with the
  cause and the fix. A helper fails open: exit 0 and one line. The table is in README, "When a hook fails itself".
- **`gates.json`** — the project's settings for the gates. Yours: `update` never rewrites it, so new keys
  get defaults in code. One exception: `routing` has no default in code, so `update` adds the block when it is
  missing, and adds a missing top-level key of it (such as `scout`). It never changes a value that is there.
- **`codeBy`** — `gates.json` → `codeBy`: who may edit code outside `openPaths`. spec-gate reads it.
  **driver** (the default, also when the key is missing): only a driver call of a live run on this branch. A chat
  runs the work with `/drive`, also a small fix (`run task`).
  - **Emergency exit** — `"codeBy": "anyone"`: every chat may edit code again. Only a human sets it, by hand, when
    the driver itself is broken.
- **OS sandbox** — Claude Code's own sandbox for the Bash tool and its child processes: macOS Seatbelt, or
  `bwrap` + `socat` on Linux and WSL2. It limits the files Bash reads and writes and the domains it reaches. It
  does not cover Read, Edit, Write, WebFetch, MCP servers or hooks.
- **Sandbox block** — the `sandbox` object the harness writes into `.claude/settings.json`: the sandbox on, no retry
  outside it, the secret folders unreadable, network only to `gates.json` → `sandbox.allowedDomains`. `update`
  merges it with the user's own `sandbox` keys: a switch the user set wins, with a warning when it is weaker, and a
  secret folder the user removed stays removed, with a warning. One exception, announced: an object or list of the
  wrong type is replaced.
- **Probe** — one short command that tries an action a rule forbids, on the real machine with the real settings,
  and reports "denied" or "allowed". A probe changes nothing: it opens a file for writing and closes it, or lists
  a folder, and prints no file names or contents. A test checks that the harness wrote a rule into the settings;
  a probe checks that Claude Code enforces it. A set of probes has a control probe: an action that must stay
  allowed, so a probe that always says "denied" is seen. Probes run after `update`, before a release that changes
  the sandbox block or the permission lists. A probe is not a role, not a subagent and not a model call.
- **Interactive / autonomous** — `gates.json` → `mode`. Interactive asks the human; autonomous never asks,
  blocks instead, and records decisions under NEEDS HUMAN DECISION.
- **Seed files** — files `init` writes once and `update` leaves alone: `CLAUDE.md`, `CODEMAP.md`,
  `gates.json`, `settings.local.json`. One exception: `update` adds a missing `routing` block, or a missing top-level
  key of it, to `gates.json`.
- **Factory numbers** — the three numbers of the `Factory` block of `run --stats`. They show how much the owner
  works for the factory. With nothing to count, a number prints `no data`, never 0.
  - **Share without a human** — the share of gate answers in the window whose ground is not human, and the share of
    runs with no human-ground answer. An answer with no ground counts as human.
  - **Defects after merge** — the defects in `docs/defects.md` whose `Escaped?` column starts with yes, counted per
    release.
  - **Owner minutes per change** — the waiting minutes of human-ground gate answers, divided by the committed tasks.

## Architecture

The shape of `src/` (ADR 0011, `docs/architecture.md` §4).

- **Module** — a part of the code that does one job for the user and does not take code from a sibling module.
  agent-stack has two: the **installer** (`claude/`, `detect/`, `mcp/`, `usage/`) and the **driver** (`run/`).
- **Shared kernel** — code both modules use and that takes code from neither: the helpers (`utils/`) and, from
  0.6.9, the shared settings (`gates.json` defaults, routing, spec flow).
- **Layer** — a floor inside one module that may take code only from the floors below it. Only the driver has
  layers: the **step machine** (`run/engine/`) above the **driver core** (`run/*.ts`). The **reports**
  (`run/stats/`, `run/metrics/`) sit beside the step machine and only read run files.
- **Entry** — `commands/` and `cli.ts`: the place that wires the modules together (a composition root). It may
  take code from everything and has no rule.
- **Dependency rule** — one entry of `gates.json → layers`: the files it covers may not add an import that
  matches its `forbid` patterns. arch-guard checks it. The key is named `layers`, but a rule can guard a module,
  a layer or the shared kernel.
- **Ratchet** — a test that keeps a count of a bad thing (callers outside one entry, duplicate rule lists, blocks
  without a test, files without a header, tests that read this repo's `.claude/` or leave temp folders) and its list
  in `scripts/arch-baseline.json`. A higher count fails the test; a lower count fails it too, until the baseline is
  lowered. So the count only goes down. Run: `pnpm arch-scan` (ADR 0019). Layers, copied code, dead code and
  complexity are not counted by our own code: a **Tool check** holds each.
- **Tool check** — one standard tool run as a `package.json` script, with the tool's own file of known findings.
  A new finding fails the script; a known one passes. The four checks: `check:deps` (dependency-cruiser: layer rules
  and import cycles, 0 known), `check:clones` (jscpd: copied code in `src/run`, `.jscpd-baseline.json`),
  `check:dead` (knip: unused files, exports, types and dependencies, `.knip-suppressions.json`), `lint` (ESLint:
  complexity and size of functions, `eslint-suppressions.json`). `pnpm arch-scan`, `pnpm audit:release` and the test
  `tests/arch/tools-gate.test.ts` run all four (ADR 0019, amendment of 2026-12-13).
- **Code map** — `CODEMAP.md`, written by `pnpm codemap` from the code: folders and their layer, each file with its
  header line, folder imports, the blocks and the ratchet counts. Never edited by hand; a test fails when it is stale.
  Roles read it instead of reading the code to find a block.
- **Hired worker** — (retired 10/12) an outside skill copied into `templates/claude/workers/` and pinned by hash. Replaced by **Installed skill**.
- **Installed skill** — a skill in `.claude/skills/` that the user installed (for example `npx skills add mattpocock/skills --skill=tdd`). The planner names, per task, the installed skills it uses; driver roles call them with the `Skill` tool; the progress log shows each call (ADR 0019 §4).
- **Release audit** — `pnpm audit:release`: the ratchet counts against their baselines, the four tool checks and
  the code map freshness, written to `docs/audit/<version>.md`; exit 1 when a count grew, a tool check fails or the
  map is stale.
- **Quality floor** — the quality measures that must not drop while the driver is made faster: evals with
  traps, zero weakened tests, zero "done" on red, no growth in `health`, green CI. Each speed measure is read
  together with it (`docs/driver-tuning.md`).
- **Task brief** — the short plan every task run starts from: the plan role writes it after base-check and before
  implement; the driver checks it and commits it alone as `docs/tasks/<run-id>.md`. Built (taskplan1): goal, size
  (S / M / L · complexity, no default; `--cell` wins), the files to change, each new thing with its folder and the
  list it extends, verify. The review role blocks a new file the brief does not name. Not built yet (ADR 0018): type
  (bug / change / refactor), current → expected behaviour, what must stay, impact, escalation to a story.
- **Architecture card** — the first section of `CODEMAP.md`, generated by `scripts/codemap.mjs`: the layers and who
  may import whom, the table "kind of new thing → folder → list it extends", and the blocks with their entry
  functions. The plan, implement and review roles get it in their prompts (taskplan1).
- **Building block** — one of the six parts every piece of work is made of: task brief, document, code, check,
  review, gate. Each has one description, used by every cycle (`docs/architecture.md` → Building blocks and cycles).
- **Cycle** — an assembly of building blocks for one kind of work: document, task, fix, story, release, night. A
  cycle adds no own copy of a block. Not the **Task cycle** alone: that is the task's assembly inside the driver.
- **Spec provider** — (proposed, not built) the part that turns a task brief into an approved spec and a task list.
  The driver talks to it through one interface: make the spec, check it by a program, list the criteria, list the
  tasks with their verify commands, close the change. Our planner and OpenSpec are two implementations; a third tool
  can replace them without a change in the task cycle or the gates. It is an implementation of the document
  building block, and it lives in the adapters layer (ADR 0019). Roadmap open decision 13.
- **Assurance level** — (proposed, not built) how strict the driver is with a piece of code, set by how critical
  that code is: **critical** (for example payments or sign-up), **standard**, **fast**. A level picks the route,
  the review, the scope of checks and the attempts. The rule behind it: quality costs time, so it is bought on
  purpose where the code is critical and saved where it is not. Each level states its target pass rate in evals.
  Draft ADR: `.claude/tmp/adr-assurance-levels-draft.md`.
- **Tuning loop** — one change to the driver, then a measure of speed and of the quality floor, compared with
  the baseline and its noise band; the next change goes to the current bottleneck (`docs/driver-tuning.md`).
- **Norm** — the usual speed and cost of a mode: over its last 10 finished runs, the median of work minutes and of
  cost per committed task, with the band from the 25th to the 75th percentile as the noise band. `run --stats`
  shows it under each driver SLO block and says whether the newest run is inside, above or below the band; with
  fewer than 3 finished runs there is no norm yet. A speed target is read against the norm, not a fixed number.
- **Time target** — the most work minutes a committed task of size S, M or L should take
  (`gates.json → driverTargets.workMinPerTaskS`, `M`, `L`). The size is the sub-task's tier in the plan for a story
  and the run's cell for a task; else it is unknown, which has no target. `run --stats` shows, under each norm, the
  median over the same runs and says ok or above target. It is a measure only: it never stops a run, opens a gate
  or reaches a prompt.
- **Retro** — one page per release, `docs/retro/<version>.md`, written before the merge: the release numbers
  with their source, what went well, what went badly, and what to improve with how each improvement is
  measured. A required step of the release order (`CONTRIBUTING.md`).
