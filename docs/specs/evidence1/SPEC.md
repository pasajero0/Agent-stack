---
stage: evidence1
---

# A file of evidence for each run: criterion → test → exit code, and a real run

## Purpose

Goal (the Owner's words, `docs/roadmap.md`, gate G4 and step 7 of "The finish: level L3", 23/12): "each PR has a file
that shows the working behaviour, not only green tests", and "the runner also runs the changed behaviour for real and
keeps what it saw".

**Now.** A run keeps the name, the command and the exit code of each command it ran (`CommandRecord`,
`src/runner/types.ts:133-139`; the journal line of each step, `src/journal/journal.ts:45`). It keeps no output in a file:
a check gives its last 50 lines only as feedback to the writer (`src/checks/run-check.ts:10`). The commit of a run has
the trailer `Run: <run-id>` (`src/runner/steps.ts:97`). A task of `PLAN.md` has four fields: Workflow, Criteria, Text and
Verify (`src/checks/plan-parse.ts:3`). A task run gets its criteria only inside its text (`src/runner/story-text.ts:19`).
The job has only the id, the text and the verify of the task (`src/runner/types.ts:10-15`), and the state keeps the text
and the verify (`src/runner/state.ts:24`). `.claude/bin/trace` links criteria to test names, but only a human runs it. No
step runs the changed program, and no file of the branch shows what the work does.

**After.** The plan names one more field for each task: `Show:`, the command of the real run, written before any code.
A new built-in step `evidence` runs after the review and before the commit. It writes the evidence file from the
records of the run and from the real run that the program itself started. The commit of the task holds the file
`EVIDENCE.md` beside the `PLAN.md`, so the PR has it. A red real run goes back to the writer, as a red check does.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | `evidence` is a step of a workflow in the switchboard; a workflow without it works as today |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | Each task run writes its own section; the story adds no new kind of run |

No new ADR. Decided here, each with its reason:

- **The plan names the real run, not the writer.** The plan is accepted by a human before any code
  (`agent-stack accept`). The implementer may write only code and new tests (`.agents/switchboard/roles.json`), and a file
  under `docs/` or a `*.md` file needs the word `docs` (`src/guards/writes.ts:21-26`). So the writer cannot change the
  command to an easy one.
- **The program writes every value.** Exit codes come from the records of the run, the test names from the test files,
  and the output from the real run. The report of a role is never read for the file (the idea "The program decides
  done", `docs/GLOSSARY.md`).
- **The exit code is that of the command, not of each test.** The program does not read the reporter of a test tool.
  Exit 0 of `pnpm vitest run <file>` means that no test of the file failed; a skipped test is not seen.
- **The file goes into the commit of the task.** Then the code and its evidence are in one commit, and the trailer
  `Run:` names the run. A push is by a human only, so the Owner reads the file before it leaves the machine.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): run, step, role, workflow, story (runner), fix run, end run,
plan of a story, built-in run name, allow list, attempt, feedback, setting, state of a run, resume, run mark.

- **Evidence file** (local): `EVIDENCE.md` beside the `PLAN.md` of a story, one section for each task run, written only
  by the step `evidence`. Its copy for one run is `evidence.md` in the run folder (`.claude/tmp/workflow-runs/<run-id>/`).
- **Show line** (local): the field `Show:` of a task of `PLAN.md`: the command of the real run, `none: <reason>`, or a
  command with the suffix ` (exit <n>)`.
- **Real run** (local): one start of the Show command by the step `evidence`, in the project folder, after the checks.
- **Plan facts** (local): what a task run of a story gets from its task: the stage, the task number, the criterion ids,
  the Show line, the plan path and the last accepted commit of the plan run.
- **Hidden place** (local): a part of the output or of the command that the step replaced before it wrote the file.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| step `evidence` starts | a criterion of the task has no test that names it | red, back to `onRed` | AC-9 |
| step `evidence` starts | no plan facts (a plain start, a fix run) | ok, run folder file (and a fix section) | AC-5 |
| part one written | Show line is `none: <reason>` | ok, no command runs | AC-4 |
| part one written | the task has no Show line (an old plan) | ok, with a warning | AC-12 |
| part one written | the Show command ends with the expected exit | ok, both files written | AC-3 |
| part one written | the Show command ends with another exit | red, back to `onRed` | AC-10 |
| part one written | allow list refusal, time limit, a changed file | stop `blocked` | AC-11 |
| ok | step `commit` | the commit holds `EVIDENCE.md` | AC-2 |

## Contract

- **PLAN.md.** A task gets the field `Show:`, one line, in three forms:
  `Show: node bin/cli.mjs switchboard` (expected exit 0), `Show: node bin/cli.mjs resume x --more-usd abc (exit 1)`
  (expected exit 1), and `Show: none: <reason>`. `plan-parse.ts` reads it like Verify.
- **Built-in run name `evidence`.** It joins `task-verify`, `plan-check` and `norms` (`BUILT_IN_RUNS`,
  `src/switchboard/words.ts:44`). It needs no command in `gates.json`. A step with it may have `onRed`.
- **`WorkflowNames`** (`src/runner/types.ts:224-230`) gets an optional list `showing`: the workflows with a step that runs
  `evidence`. An absent list means none.
- **`Job`** gets the optional plan facts. Only the program gives them, never `start`, like `leaveOut` and `reviewBase`.
  The state of a run keeps `evidence: { plan, commit, task }`; a state of 0.7.4 has no such key.
- **Settings** (`DEFAULTS`, `src/switchboard/run-config.ts:7`; each described in `templates/claude/gates.schema.json`):
  `run.showTimeoutMin` 5, `run.showMaxLines` 200, `run.showMaxLineChars` 500. Optional `commands.build`: when set, the
  step runs it before the Show command (open question Q3).
- **The default switchboard.** `templates/switchboard/default/workflows.json`, workflow `task`: the step
  `{ "step": "evidence", "run": ["evidence"], "onRed": "code" }` between `related` and `commit`. The description of the
  run names in `templates/switchboard/workflows.schema.json:45` names `evidence`.
- **The section of one task** in `EVIDENCE.md`, in this order:

  ```markdown
  ## Task 2: <title>

  Run: r-20261223-101500 · agent-stack 0.7.5 · written by the runner from what it ran; no role wrote this section.

  ### Criteria
  | Criterion | Tests that name it | Command | Exit |
  | AC-2 | `limit1 AC-2: exactly 100 units left starts the call` (tests/runner/limit1-run-money.test.ts) | `pnpm vitest run tests/runner/limit1-run-money.test.ts` | 0 |

  ### Checks after the last writer
  | Step | Name | Command | Exit |

  ### Real run
  Command: `node bin/cli.mjs switchboard` · expected exit 0 · exit 0 · 3 s · hidden places: 0
  (the output in a fenced block)
  ```

  The file starts with `# Evidence of <stage>`. The sections come in the order of the task numbers. A fix section is
  `## Fix run <run-id>` and comes after the task sections.

## Constraints

- **Must not:** add a dependency, a new kind of run, or a model call to the step `evidence`. Check: `package.json` diff,
  review.
- **Must not:** read the report or the answer of a role for any value of the file. Check: AC-2 and AC-3 tests give a role
  report with other numbers, and the file does not have them.
- **Must keep:** a workflow without the step `evidence` runs as today; `plan-check` asks for no Show line for its tasks.
  Check: the old tests of `plan-check` stay unchanged and green.
- **Must keep:** `evidence` is no check of the code for the warning "no check ran after the code was written"
  (`src/guards/unchecked.ts:20-23`), like `norms` and `plan-check`. Check: a test of AC-3.
- **Must keep:** the real run gets the run mark (`AGENT_STACK_OWNER`), so cleanup finds what it left
  (`src/checks/commands.ts:77-79`). Check: a test of AC-3.
- **Must keep:** shell hooks and `bin/` scripts stay bash 3.2. Paths are compared after `realpath` (macOS gives `/var`
  as `/private/var`). Check: the portability skill in review.
- **When goals conflict:** no secret in the file > a correct exit code > the whole output > speed.

Old tests that change (each needs `--allow-test` from a human):

- `tests/claude/switchboard-default.test.ts:87` and `:154`: the list of steps of `task` gets `evidence` before `commit`.
- `tests/claude/switchboard-default.test.ts:57` does not change, but it is red until the Owner adds the same step by hand
  to `.agents/switchboard/workflows.json` (agents never write there; the same order as `limit1` Task 7).

Old tests that stay as they are: `tests/checks/plan-check.test.ts` and `tests/checks/plan-story.test.ts` (their
`WorkflowNames` have no `showing` list), `tests/switchboard/plan-norms-default.test.ts` (it checks the relative order of
`checks`, `norms` and `review`), `tests/switchboard/diagram.test.ts:11` (`toContain`), and
`tests/e2e/new-project-line.test.ts` (a plain start has no plan facts, so its step `evidence` is green by AC-5).

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `plan-check` reads a task whose workflow runs `evidence`, and its Show line is one plain command that the allow list accepts, `none: <reason>` with a reason, or a command with ` (exit <n>)`, THE SYSTEM SHALL give no problem line for the Show line.
- **AC-2:** WHEN the step `evidence` runs in a task run with plan facts, THE SYSTEM SHALL write the part "Criteria" for each criterion of the task (the quoted test names that start with `<stage> AC-<n>:` in the files that Verify names, the Verify command, and the exit of the last `task-verify` record after the last writer) and the part "Checks after the last writer" from the records, into `evidence.md` of the run folder and into the section `## Task <n>` of `EVIDENCE.md`, and the step `commit` SHALL commit `EVIDENCE.md` with the code.
- **AC-3:** WHEN the Show line names a command, THE SYSTEM SHALL run `commands.build` first when `gates.json` has it, then the command in the project folder with the run mark, and SHALL write the command, the expected exit, the real exit, the whole seconds and the output into the part "Real run"; the journal line of the step SHALL have the records `build` and `show` with their exit codes.
- **AC-4:** WHEN the Show line is `none: <reason>`, THE SYSTEM SHALL start no command, write the part "Real run" as `none — the plan says: <reason>`, and end the step ok.
- **AC-5:** WHEN the step `evidence` runs in a run with no plan facts, THE SYSTEM SHALL write only `evidence.md` of the run folder with the checks after the last writer and the line `no task of a plan: no criteria and no real run were named`; in a fix run of a story it SHALL also write the section `## Fix run <run-id>` with the line `the real runs above ran before this fix`, and end the step ok.
- **AC-6:** WHEN a run with plan facts goes on with `agent-stack resume`, THE SYSTEM SHALL read the criteria and the Show line again from the `PLAN.md` at the commit that the state names, and IF git cannot read it there or that commit is not an ancestor of the base of the run, THEN THE SYSTEM SHALL refuse the resume with one line that names the plan and the commit.
- **AC-7:** WHEN `generate` or `init` writes a new switchboard, THE SYSTEM SHALL give the workflow `task` the step `evidence` with `onRed: "code"` between `related` and `commit`, and `agent-stack switchboard` SHALL accept it with exit 0.

### Unhappy path

- **AC-8:** IF a task of a workflow that runs `evidence` has no Show line, an empty one, more than one command, a command that the allow list refuses, a command that names a test file (a path that matches `testGlobs`), or `none` with no reason, THEN `plan-check` SHALL give one line `Task <n>: Show ...` for each problem, and the plan goes back to the writer (partner of AC-1 and AC-4).
- **AC-9:** IF a criterion of the task has no test whose quoted name starts with `<stage> AC-<n>:` in the files that Verify names, THEN THE SYSTEM SHALL end the step red with the reason `Criterion AC-<n> of Task <k> has no test named "<stage> AC-<n>: ..." in <files>`, write `EVIDENCE.md` not at all, and send the reason as feedback to the `onRed` step (partner of AC-2).
- **AC-10:** IF the Show command ends with an exit that is not the expected one, THEN THE SYSTEM SHALL end the step red with the reason `` `<command>` exited <n>; the plan expects <m> `` and the last lines of its output, keep `evidence.md` of this attempt in the run folder, leave `EVIDENCE.md` as it was, and send the reason as feedback to the `onRed` step (partner of AC-3).
- **AC-11:** IF the allow list refuses `commands.build` or the Show command, the command runs over `run.showTimeoutMin` minutes, no `task-verify` record with exit 0 comes after the last writer, or the work tree after the real run differs from the work tree before it, THEN THE SYSTEM SHALL stop the run `blocked` with a reason that names the cause and, for a change, each changed file, and SHALL put no file back (partner of AC-3 and AC-5).
- **AC-12:** IF a task of an accepted plan has no Show line (a plan written before this stage), THEN THE SYSTEM SHALL start no real run, write the part "Real run" as `none — the plan names no Show line`, end the step ok, and add the warning `no real run: Task <n> of <plan> has no Show line` to the answer (partner of AC-3).
- **AC-13:** IF a role changes or deletes the `EVIDENCE.md` of the story, THEN THE SYSTEM SHALL stop the run `blocked` with a reason that names the role and the file, as for any write against the rules of writes (partner of AC-2).

### Edge cases

- **AC-14:** WHEN the output of the real run has more than `run.showMaxLines` lines, THE SYSTEM SHALL keep the first and the last half of that number and put the line `… <k> lines cut …` between them, cut each line to `run.showMaxLineChars` characters, remove ANSI colour codes, and read CR LF as LF.
- **AC-15:** WHEN the command or the output holds the value (8 characters or more) of an environment variable of the real run whose name contains TOKEN, SECRET, PASSWORD, PASSWD, KEY, CREDENTIAL, AUTH, COOKIE or SESSION (case ignored), a key form (`sk-ant-`, `ghp_`, `gho_`, `github_pat_`, `AKIA` with 16 capitals or digits, `xox` with one letter and `-`, `Bearer ` with 20 characters or more, a `-----BEGIN … PRIVATE KEY-----` block), the project folder or the home folder (each in its given form and after `realpath`), THE SYSTEM SHALL write `[hidden: <NAME>]`, `[hidden]`, `<project>` or `~` in its place in both files, and count the hidden places in the part "Real run".

## Non-functional requirements

- The step `evidence` without its real run (part one, the masking, the writes) takes at most 2 s for a task with 15
  criteria and a test file of 2000 lines, on this machine.
- The real run is bounded by `run.showTimeoutMin` (default 5 minutes); its output in the file by `run.showMaxLines`
  (default 200) lines of at most `run.showMaxLineChars` (default 500) characters.
- One section of `EVIDENCE.md` is at most 300 lines with the defaults.

## Out of scope

- A screenshot or a short video for a project with a UI. The Show line is a command; a later stage may add a picture.
- A result for each test (a JSON reporter of the test tool). The exit code is that of the Verify command.
- The workflow `docs`: it gets no step `evidence`, so a story of documents only has no `EVIDENCE.md`.
- After a fix run, the real runs of the tasks do not run again; AC-5 only says so in the file.
- The end run does not read `EVIDENCE.md`, and the story does not refuse "done" for a task with no real run.
- A boundary around the real run: it has the rights of a check. The container mode (gate G5) gives that.
- Masking is a filter, not a wall: a secret in a form that AC-15 does not list stays in the file.

## Open questions

Each has a recommendation. The spec is written with the recommendation; an answer of "no" changes the named criteria.

- **Q1. Where the file lives and how it gets into the PR.** Recommended: `EVIDENCE.md` beside `PLAN.md`, in the commit
  of each task; the PR description (skill `mr-description`) links it. Other way: only the run folder, and a human copies
  it into the PR. Changes AC-2, AC-5, AC-10, AC-13.
- **Q2. Which commands a real run may start.** Recommended: the same allow list `run.allowedCommands`; the Owner adds,
  for example, `node bin/cli.mjs`. Other way: a second list `run.showCommands` for real runs only. Changes AC-1, AC-8,
  AC-11.
- **Q3. A build before the real run.** This repository runs `bin/cli.mjs` from `dist/`, so a real run needs `pnpm build`
  first. Recommended: the optional `commands.build` (the roadmap already names it for 0.7.x). Other way: no build key;
  the plan names a command that builds by itself. Changes AC-3, AC-11.
- **Q4. A real run that changes a file of the work tree.** Recommended: the stop `blocked`, and the human puts the files
  back. Other way: the real run works in a temporary git worktree. Changes AC-11.
- **Q5. Secrets.** Recommended: the masking of AC-15 now, and the environment cut in the container mode (G5). Other way:
  the real run gets only `PATH`, `HOME`, `LANG`, `TMPDIR` and the run mark, which may break commands such as `pnpm`.
  Changes AC-15.
- **Q6. An accepted plan with no Show line.** Recommended: a warning (AC-12), so the plans of 0.7.4 still run. Other way:
  the stop `blocked` until a human adds the line and accepts the plan again. Changes AC-12.

## Documents

- `templates/claude/agents/plan-writer.md` (today the same file as `.claude/agents/plan-writer.md`): the field `Show:`,
  its three forms, that it is a command a human would type to see the changed behaviour and never a test, that
  `none: <reason>` is only for a task with no visible behaviour (a refactor), and that it is one line.
- `templates/claude/agents/plan-reviewer.md` (today the same as `.claude/agents/plan-reviewer.md`): the reviewer checks
  that the Show command shows the behaviour of the criteria of the task, and that `none` has a true reason.
- `docs/GLOSSARY.md`: new entries **Evidence file**, **Real run** and **Show line**; at **Built-in run name**, four names
  with `evidence`; at **Plan of a story**, the field `Show:`.
- `README.md`, section of the runner: the step `evidence`, `EVIDENCE.md` in the commit of each task, the three settings
  with their defaults, `commands.build`, and that the masking is a filter, not a wall.
- `CHANGELOG.md`, the entry of the version in work: the step `evidence`, the field `Show:` and `EVIDENCE.md`.

## How to verify

```bash
pnpm vitest run -t "evidence1 AC-"
.claude/bin/trace evidence1
```

Each test is named `evidence1 AC-<n>: <behaviour>`. Temp folders come from `fs.mkdtemp` under `os.tmpdir()`, and the
real run in a test is a small script of the fixture, never a real system tool.

## Changes

None yet.
