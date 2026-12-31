---
stage: evidence1
---

# A real run of the story in its end run

## Purpose

Goal (the Owner's words, `docs/roadmap.md`, gate G4 and step 7 of "The finish: level L3"): "each PR has a file that
shows the working behaviour, not only green tests", and "the runner also runs the changed behaviour for real and keeps
what it saw".

**Now.** A story ends with an end run: the default workflow `story-end` has a review and the tests
(`templates/switchboard/default/workflows.json:54-60`). A project may add the step `hidden` by hand. That step runs the
hidden checks in a temp copy of the project at HEAD (`runOnResult`, `src/checks/hidden-result.ts:69`). No step starts the
changed program itself, and the story report (`.claude/tmp/workflow-runs/story-<plan-run-id>.report.md`) shows no
output of it. `PLAN.md` has only task fields: Workflow, Criteria, Text and Verify (`src/checks/plan-parse.ts:3`).

**After.** `PLAN.md` names one command for the whole story in a line `Show:`, before any code is written. plan-check
checks that line. A new built-in run name `evidence` runs that command once, in the end run, in a temp copy at HEAD.
The program writes what it saw to `evidence.md` in the folder of the end run and to a section of the story report.
A wrong exit code makes the end run red, so the story starts its fix run.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | `evidence` is a step of a workflow; a workflow without it works as today |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | the real run is part of the end run; the story gets no new kind of run |

No new ADR. The operator decided these points for the Owner:

- One real run for a whole story, in the end run, after the checks and the step `hidden` and before the review. The
  workflow `task` gets no new step.
- The plan names the command before any code; plan-check refuses a test command. An old plan with no `Show:` line
  gives a warning, no stop.
- The program, not a role, starts the command and writes every value of the file.
- The command runs in a temp copy at HEAD, so it cannot change the project.
- A wrong exit code or the time limit makes the end run red and goes to the fix run, as a red hidden check does.
- `generate` does not add the step; a project adds it by hand, as with the step `hidden`.
- The evidence file stands in the folder of the end run and not beside the story report: a story may have two end runs,
  and each keeps its own file. The story report names the path.

Decided here, with the reason: a red `commands.build` is red, not `blocked`. A build that fails after green tests is a
fault of the code, and the fix run can repair it. (The step `hidden` stops `blocked` for a red `planted.prepare`.)

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): end run, fix run, built-in run name, plan of a story, plan
check, allow list, story report, run mark, hidden check, switchboard, setting.

- **Show line** (local): the one line `Show:` of `PLAN.md`, before the first task. It has three forms: a command, a
  command with ` (exit <n>)`, or `none: <reason>`.
- **Real run** (local): one start of the Show command by the step `evidence`, in the result copy.
- **Result copy** (local): the temp copy of the project at HEAD that `makeCopy` makes (`src/adapters/git/temp-copy.ts:53`).
- **Evidence file** (local): `evidence.md` in the folder of the end run, `.claude/tmp/workflow-runs/<run-id>/`.
- **Masked place** (local): a part of the command or the output that the step replaced with a mark before it wrote it.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| step `evidence` starts | Show line is a command, its exit is the expected one | ok, evidence file written | AC-3, AC-4 |
| step `evidence` starts | Show line is `none: <reason>` | ok, no command runs, evidence file says `none` | AC-6 |
| step `evidence` starts | the plan has no Show line (an old plan) | ok, no command runs, evidence file says `none`, a warning | AC-15 |
| build or real run ended | another exit, a time limit, or a red `commands.build` | red, evidence file written; the story starts its fix run | AC-8 |
| step `evidence` starts | allow list refuses, plan unreadable, no story | `blocked`, nothing runs | AC-9 |
| story ends | the newest end run has an evidence file | story report has `## Real run` | AC-5 |

## Contract

- **The Show line in `PLAN.md`.** One line before the first `## Task` heading, in the field form of the other fields (it
  may be bold, in a list or in backticks). Examples: `Show: node bin/cli.mjs switchboard` (expected exit 0),
  `Show: node bin/cli.mjs resume x --more-usd abc (exit 1)` (expected exit 1), `Show: none: a refactor, no visible
  change`. `n` is a whole number from 0 to 255. It is not one of the task `FIELDS` (`src/checks/plan-parse.ts:3`),
  because `missingFields` asks every task for each of them (`src/checks/plan-check.ts:19`).
- **A test command** (refused by plan-check): a command that starts with the text of `commands.test` or
  `commands.testFile`, or that has a word that matches `testGlobs` of `gates.json`. A word is matched as a path from
  the project folder, without a leading `./`, with `globMatch` (`src/utils/glob-match.ts:4`: `*` matches `/` too).
  Example: `pnpm vitest run ./tests/a.test.ts` is refused, because `tests/a.test.ts` matches the glob `*.test.*`.
- **plan-check** asks for a Show line only when the end workflow of `story.json` has a step that runs `evidence`.
  `WorkflowNames` (`src/runner/types.ts:236`) gets the optional boolean `showing` for that; absent means no.
- **Built-in run name `evidence`.** It joins `BUILT_IN_RUNS` (`src/switchboard/words.ts:65`). `runStep` sends a step with
  it to the new step function, as it does for `hidden` (`src/runner/steps.ts:129`). The rules of the switchboard treat
  it as `hiddenRules` treats `hidden` (`src/switchboard/story-rules.ts:73`): only in the end workflow, and alone in its
  `run` list. The description of `run` in `templates/switchboard/workflows.schema.json:45` names `hidden` and `evidence`.
- **The place in `story-end`**, added by hand: `{ "step": "evidence", "run": ["evidence"] }` after the steps that run the
  checks and `hidden`, before the review. The switchboard does not check the order.
- **New key `commands.build`** (optional string; empty or absent runs nothing), read in `src/switchboard/run-config.ts`
  and described in `templates/claude/gates.schema.json`. No other new key: the limits are `run.checkTimeoutMin` and `run.checkSilentMin`.
- **The preparation of the copy.** The result copy is a clean clone, so it has no installed packages. The step runs
  `planted.prepare` of `gates.json` in it first, as the step `hidden` does (`prepareStop`, `src/checks/hidden-result.ts`).
- **Reused code:** `makeCopy` and `removeCopy` (`src/adapters/git/temp-copy.ts:53`, `:81`) for the result copy; the
  call of `runIn` (`src/checks/hidden-result.ts:42`): `runCheck` with `run.checkTimeoutMin`, `run.checkSilentMin` and
  the run mark; `refusal` (`src/checks/commands.ts:41`) for the allow list; the last 50 lines that `runCheck` keeps
  (`TAIL_LINES`, `src/checks/run-check.ts:10`); the reading of one plain command of Verify (`scan`,
  `src/checks/plan-verify.ts:51`); the plan path beside `story.spec` of the job (`src/runner/types.ts:118`).
- **The evidence file**, in this order (the fence of the output is longer than any run of backticks in it):

  ~~~markdown
  ## Real run

  Command: `node bin/cli.mjs switchboard`
  Expected exit: 0 · exit: 0 · 3 s · commit <40-character sha> · masked places: 0
  Build: `pnpm build` · exit 0
  Written by agent-stack 0.7.8 from what it ran; no role wrote it.

  ```text
  (the last lines of the output)
  ```
  ~~~

  The line `Build:` is there only when `commands.build` is set. The output is cut to its last 50 lines (the kept
  lines) first; the masking (AC-12) works on the kept lines and comes before the cut of each line to 300 characters
  (AC-11). The command is masked too. When no command runs (AC-6, AC-15), the file has the heading and the one line `none — …` of the criterion. The story report puts the same text, under the same
  heading, after `## Hidden checks` (`src/runner/story-report-text.ts:79`), with one more line: `File: <path of the
  evidence file>`. The runner commits neither file; the end run makes no commit.

## Constraints

- **Must not:** add a dependency, a model call, a new kind of run, or a new step to the workflow `task`. Check:
  `package.json` diff and review.
- **Must not:** take any value of the evidence file from a role's answer or report. Check: the test of AC-4 gives a role
  answer with other numbers, and the file does not have them.
- **Must keep:** a workflow without `evidence`, and a plan check for a board without it, work as today. Check: the old
  tests of `tests/checks/plan-check.test.ts` and `tests/claude/switchboard-default.test.ts` stay unchanged and green.
- **Must keep:** the real run never writes into the project folder. Check: AC-10.
- **Must not:** change `.claude/agents/` of this repository; the roles change only `templates/claude/agents/`. Check:
  the diff of the stage.
- **Must keep:** portability: paths compared after `realpath`; no real system tool spawned in a test (a small script of
  the fixture is the Show command). Check: the portability skill in review.
- **When goals conflict:** no secret in the files > a correct exit code > the whole output > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN plan-check reads a `PLAN.md` whose one Show line is a plain command that the allow list accepts and that is no test command, the same with ` (exit <n>)`, or `none: <reason>` with a reason, THE SYSTEM SHALL give no problem line for the Show line.
- **AC-2:** WHEN the end workflow of `story.json` has no step that runs `evidence`, THE SYSTEM SHALL give no problem line in plan-check for a plan with no Show line.
- **AC-3:** WHEN the step `evidence` runs in an end run and the Show line names a command, THE SYSTEM SHALL make the result copy, run `planted.prepare` there first when it is set, then `commands.build` when it is set, then run the Show command there with the run mark and the limits `run.checkTimeoutMin` and `run.checkSilentMin`, and end the step ok when the exit is the expected one; the journal line of the step SHALL have the records `build` (when set) and `evidence` with their exit codes.
- **AC-4:** WHEN the real run has ended ok or red, THE SYSTEM SHALL write the evidence file with the command, the expected exit, the real exit, the whole seconds, the commit of the result copy and the output, in the form of the Contract.
- **AC-5:** WHEN the story report is written and the newest end run of the story has an evidence file, THE SYSTEM SHALL add the section `## Real run` with the text of that file and the line `File: <path>`; with no evidence file it SHALL add no such section.
- **AC-6:** WHEN the Show line is `none: <reason>`, THE SYSTEM SHALL make no result copy, start no command, write `none — the plan says: <reason>` as the evidence file, and end the step ok.

### Unhappy path

- **AC-7:** IF the end workflow runs `evidence` and the plan has no Show line, more than one, a Show line inside a task, an empty one, more than one plain command, a command that the allow list refuses, a test command, a bad ` (exit <n>)`, or `none` with no reason, THEN plan-check SHALL give one line `Show: ...` for each problem, so the plan goes back to the plan-writer (partner of AC-1).
- **AC-8:** IF the Show command ends with an exit that is not the expected one, `commands.build` ends with an exit other than 0, or either is stopped by `run.checkTimeoutMin` or `run.checkSilentMin`, THEN THE SYSTEM SHALL end the step red with the reason `` evidence: `<command>` exited <n>; the plan expects <m> `` (or `` evidence: `<command>` ran over run.<key> (<k> min) ``) and the last lines, write the evidence file, and the story SHALL start its fix run when `fixes` of `story.json` allows one (partner of AC-3).
- **AC-9:** IF the allow list refuses `commands.build` or the Show command, `PLAN.md` beside the spec cannot be read at HEAD, or the step runs in a run that is no end run of a story, THEN THE SYSTEM SHALL end the step `blocked` with one reason that names the cause, and start no command; IF `planted.prepare` ends with an exit other than 0 or runs over its time limit, THEN it SHALL end the step `blocked` with `evidence: the command planted.prepare failed in the result copy: <exit or time limit>`, start neither the build nor the Show command, and write no evidence file (partner of AC-3).

### Edge cases

- **AC-10:** WHEN the Show command or `commands.build` writes, changes or deletes files, THE SYSTEM SHALL keep HEAD and the output of `git status --porcelain` of the project the same before and after the step, and SHALL remove the result copy on every end of the step: ok, red, blocked and aborted.
- **AC-11:** WHEN the output has more than 50 lines, THE SYSTEM SHALL keep its last 50 lines, remove ANSI colour codes, read CR LF as LF, and cut each line to 300 characters, in both the evidence file and the story report. The masking of AC-12 comes first and the cut to 300 characters after it, so a secret is never cut in two before it is masked.
- **AC-12:** WHEN the command or the output holds the value (8 characters or more) of an environment variable of the real run whose name contains TOKEN, SECRET, PASSWORD, PASSWD, KEY, CREDENTIAL, AUTH or COOKIE (case ignored), or a key form (`sk-ant-`, `ghp_`, `gho_`, `github_pat_`, `AKIA` and 16 capitals or digits, `xox` and one letter and `-`, `Bearer ` and 20 characters or more, a `-----BEGIN … PRIVATE KEY-----` block), THE SYSTEM SHALL write `[masked: <NAME>]` or `[masked]` in its place in both files, and SHALL count the masked places in the line of the exit. When the kept lines hold the `END` line of a key block and not its `BEGIN` line, each kept line up to and with the `END` line is masked; when they hold only the `BEGIN` line, each kept line from the `BEGIN` line on is masked.
- **AC-13:** WHEN `generate` or `init` writes a new switchboard, THE SYSTEM SHALL give `story-end` no step that runs `evidence`; WHEN a human adds the step of the Contract to the end workflow, `agent-stack switchboard` SHALL accept the board with exit 0.
- **AC-14:** IF a step that runs `evidence` stands in a workflow that is not the end workflow of `story.json`, or runs another name beside it, THEN `agent-stack switchboard` SHALL refuse the board with one line for each such step that names the file, the workflow and the step (partner of AC-13).
- **AC-15:** IF the step `evidence` runs and the plan has no Show line (a plan written before the step was added), THEN THE SYSTEM SHALL make no result copy, start no command, write `none — the plan names no Show line` as the evidence file, end the step ok, and add the warning `evidence: no real run: <plan path> has no Show line` (partner of AC-6).

## Non-functional requirements

- The step `evidence` without the build and the real run (the plan read, the masking, the writes) takes at most 2 s for
  50 kept lines of 10 000 characters each, on this machine.
- The real run and the build are each bounded by `run.checkTimeoutMin` (default 15 minutes).
- The evidence file is at most 70 lines: 50 lines of output and the lines of the Contract.

## Out of scope

- A real run for each task, an evidence file in the commit of a task, and a step in the workflow `task`.
- A screenshot or a short video for a project with a UI. The Show line is a command; a later stage may add a picture.
- A result for each test or each criterion (criterion → test → exit code). `.claude/bin/trace` already links criteria to
  test names.
- The PR itself: the operator copies the evidence file into the description of the PR; no step writes to GitHub.
- A wall around the real run: it has the rights of a check. The container mode (gate G5) gives that.
- Masking is a filter, not a wall: a secret in a form that AC-12 does not list stays in the file.

## Open questions

None.

## Documents

- `templates/claude/agents/plan-writer.md`: the Show line, its place before the first task, its three forms; it is a
  command a human types to see the changed behaviour, never a test command in the sense of the Contract;
  `none: <reason>` is only for a story with no visible behaviour.
- `templates/claude/agents/plan-reviewer.md`: the reviewer checks that the Show command shows the behaviour of the
  criteria, and that `none` has a true reason.
- `.claude/agents/` of this repository: no role changes it (see Constraints); the Owner brings the new text with
  `agent-stack update`.
- `docs/GLOSSARY.md`: new entries **Show line**, **Real run** and **Evidence file**; at **Built-in run name**, five names
  with `hidden` and `evidence`; at **Plan of a story**, the Show line; at **Story report**, the section `## Real run`.
- `README.md`, section of the runner: the step `evidence`, how to add it to `story-end` by hand, `commands.build`, the
  evidence file and its use in the PR, and that masking is a filter, not a wall.
- `CHANGELOG.md`, the entry of the version in work: the step `evidence`, the Show line and `commands.build`.

## How to verify

```bash
pnpm vitest run -t "evidence1 AC-"
.claude/bin/trace evidence1
```

Each test is named `evidence1 AC-<n>: <behaviour>`. Temp folders come from `fs.mkdtemp` under `os.tmpdir()`. The Show
command in a test is a small script of the fixture, run with `process.execPath`, never a real system tool.

Old tests that change: none. The default `story-end` stays as it is (AC-13), and a board without `evidence` needs no
Show line (AC-2).

## Changes

- 2026-12-31: rewritten before acceptance, simpler, after the operator's decisions for the Owner: one real run for the
  whole story in the end run, a Show line for the whole plan, a result copy, no file in a commit. The criteria are
  numbered again; no code or test of the first version exists.
- 2026-12-31: the operator's hand changes (masking before the cut to 300 characters, a key block with one end cut away,
  one rule for a test command, AC-6 split into AC-6 and AC-15, the place of the evidence file as a decision, the time
  limit on 50 kept lines, only `templates/claude/agents/` changed by the roles) made to agree with the table of states,
  the partners, Contract, Constraints and Documents; the glob of the example is the real `*.test.*`.
- 2026-12-31, after the build: the step runs `planted.prepare` first (AC-3, AC-9, Contract; defect 300).
