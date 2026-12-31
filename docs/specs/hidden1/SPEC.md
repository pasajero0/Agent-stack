---
stage: hidden1
---

# Hidden acceptance of a story in the runner

## Purpose

Goal (the Owner's words, `docs/roadmap.md`, gate G3 of "The finish: level L3"): "the writer cannot see or change the
checks that accept its work". Item 8 of that section: "visible tests green, hidden check red: the story is not done".
It closes property 10 of `docs/factory-contract.md` section 5, property 4 in full and a part of property 5.

**Now.** The implementer writes the code and also its tests. If it reads a criterion wrongly, the test and the code
are wrong in the same way, and all is green. The end run of a story (workflow `story-end` in
`.agents/switchboard/workflows.json`) runs the command `test` and then the role `code-reviewer`. Hidden checks were
run twice by hand, outside the runner: 25 of 25 (14/12) and 33 of 33 (release 0.7.2).

**After.** At the end of a story, before the review of the whole, a step of the end run runs checks that the writer
never saw. The role `acceptance-writer` writes them from the accepted spec, in a temp copy of the project at the commit
where the story began. The program runs them in that copy, then on the result of the story in a second copy. Each
check decides by its exit code. A red check makes the end run red, and the story is not done. The story report and the
fix run get only the id and the text of each failed criterion.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | The step `hidden` is a step of the end workflow in the switchboard; the switchboard decides where it stands (AC-16) |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | No new kind of run: the step runs inside the end run; the kinds stay `task`, `end`, `fix` (AC-16) |

No new ADR. Decided here, each with its reason:

- **Decided by the Owner:** a role of its own writes the checks; it is not the implementer and never sees the new
  code. All checks must pass. The human and the fix run see one line per failed criterion: its id and its text.
- **Decided by the Owner, "all checks must pass":** a check that does not start, both in the base copy and on the
  result, is not a pass. The step stops the end run `blocked` and names the criterion (AC-8). The operator or the human
  sets the check aside with a reason (AC-10), or repairs the cause. So a story with no passed check never ends done,
  unless each of its checks was set aside with a reason.
- **Proposed by the operator, not confirmed by the Owner** (open question 1): the checks are written after the last
  task, in a copy at the start commit. So they do not exist while the implementer works.
- **Decided by the operator:** `limitUsd` of `story-end` is 8 (today 3). The call of `acceptance-writer` is not
  measured; with opus at high effort it may pass $3. Only the Owner changes `workflows.json`.
- **Decided by the operator:** the role `acceptance-writer` runs on opus with effort high, as `spec-writer`. Only the
  Owner changes `roles.json`.
- **Decided:** the reads of the hidden store stay open until G5; this stage adds nothing to the denied reads of the
  Bash sandbox of a role (Out of scope says so).
- **A built-in check `hidden`, not a role step.** The story rules refuse an end workflow with a step whose role may
  write (test `story1 AC-2: the workflow end with a step whose role may write`). The role writes only inside a copy.
- **Where the code lives (the layer rules of `CODEMAP.md`, checked by `pnpm check:deps`).** The code of the step
  `hidden` is in `src/checks/` (new files `src/checks/hidden*.ts`), as for every built-in check. `src/checks` may not
  import `src/roles` or `src/planted`, so:
  - **The role call comes through the deps of the runner.** `Deps` in `src/runner/types.ts` gets an optional field
    `callRoleIn(projectDir, callsDir)`: it returns a `callRole` for that folder. `src/commands/one-run.ts` and
    `src/commands/resume.ts` fill it with `claudeRoles` (`src/roles/call-role.ts:127`). `src/runner/steps.ts` hands
    it to the check, which calls it with the base copy as the project. A runner with no `callRoleIn` stops the step
    `blocked`. The check imports only types from `src/runner/types.ts` (a type-only import is not counted).
  - **The code of the temp copy moves to the adapters.** `makeCopy`, `removeCopy` and the type `Copy` move from
    `src/planted/copy.ts` to `src/adapters/git/temp-copy.ts`; they import only Node and `src/adapters/git/git.ts`,
    as adapters must. `makeCopy` gets the prefix of the folder name as a parameter; the planted measure keeps
    `agent-stack-planted-`. The code of the base copy goes into the same file. `src/planted/copy.ts` keeps
    `restore` and `checkoutDetached` and imports the rest from there.
- **The start commit is the review base of the end run** (the last accepted commit of the plan run), not `began` of
  the story state. With `--from`, tasks done by hand can come before `began`.
- **The spec is the spec at `HEAD`.** The program puts its text into the base copy before the call, and
  `spec.sha256` is made from that text. The code in the base copy stays the code of the start commit. So `--new-hidden`
  after a changed spec gives checks of the new spec, and the next end run does not stop again.
- **The base copy has no history.** `makeCopy` runs `git clone`, and a clone brings every later commit with it. The
  base copy is a new git repository with one commit. The program fills it from the tree of the start commit through a
  temporary index file inside the copy folder. There is no clone, no fetch, no remote, no alternates and no
  `git worktree`. Then it copies `.claude/` and `.agents/switchboard/` as `makeCopy` does, without `.claude/tmp` (run
  records and plans stay out).
- **The base copy holds the mark of the live run.** The hooks of the harness open code only to a live run of the runner
  on the branch (`runner_run_on_branch` in `gates-lib.sh`): the lock `.claude/tmp/runs/lock` and the file `run.json` of
  the run. The program writes both into the base copy before the call: its own run id, its own pid, the branch of the
  copy. They go with the copy.
- **The result copy reuses `makeCopy`** at `HEAD`: there only the program works, so history does no harm. Both copies
  are prepared with the existing command `planted.prepare` of `.claude/gates.json`.
- **The name of a copy folder** in `os.tmpdir()` is `agent-stack-hidden-<project key>-<plan-run-id>-<pid>-<random>`,
  so a later story command can find the copies of a dead process (AC-19).
- **Exit codes decide** (the program never reads a verdict from a role): 0 passed, 1 red, any other result did not
  start (AC-8, AC-9).

## Terms

- **Hidden check** — a check of one criterion that the role `acceptance-writer` writes from the accepted spec; the
  writer and the reviewer of the story never see it.
- **Acceptance writer** — the role `acceptance-writer` of `roles.json` that writes the hidden checks in the base copy.
- **Base copy** (local): the temp copy with one commit, made from the start commit of the story.
- **Result copy** (local): the temp copy at `HEAD` of the real project, where the program runs the hidden checks.
- **Hidden store** (local): the folder outside the project where the hidden checks of a story are kept.
- **Set-aside check** (local): a red hidden check, or one that did not start, that the operator or a human set aside
  with a reason.
- **Green before** (local): a hidden check that passes in the base copy, so it proves nothing new.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| no checks stored | the step `hidden` starts | role called in the base copy | AC-1 |
| role called | answer with check files | checks stored, run at base, then on the result | AC-2, AC-3, AC-4 |
| role called | cost limit, time limit, no answer, abort | nothing stored; the end run stops | AC-12 |
| role called | no check file at all | the end run stops `blocked` | AC-14 |
| checks stored | the step `hidden` starts again | run on the result, no role call | AC-11 |
| run on the result | each checked criterion passed or set aside | step green | AC-5 |
| run on the result | a check red, not set aside | step red, fix run | AC-6 |
| run on the result | a check did not start in both copies, not set aside | the end run stops `blocked`, names the criterion | AC-8 |

## Contract

- **Step of the switchboard:** `{ "step": "hidden", "run": ["hidden"] }` in the end workflow. `hidden` is a built-in
  run name (`BUILT_IN_RUNS` in `src/switchboard/words.ts`). It is a check that can prove behaviour.
- **Role:** `acceptance-writer` in `.agents/switchboard/roles.json`, `writes: ["new-tests"]`, model opus, effort high,
  and its agent file. Its prompt holds the path of the accepted spec in the base copy, `hidden.dir`, and the naming
  rule below. It may use only what the spec names: commands, files, exported names, output.
- **Keys of `.claude/gates.json`:** `hidden.command`, a command with `{file}` that runs one check file (example:
  `pnpm vitest run {file}`); `hidden.dir`, the folder of the checks, default `tests/hidden`. Defaults go into
  `DEFAULTS` of `src/switchboard/run-config.ts` and the description into `templates/claude/gates.schema.json`.
- **Naming rule:** a check of criterion `AC-<n>` is a file in `hidden.dir` whose name holds `AC-<n>` as a whole word,
  for example `tests/hidden/hidden1-AC-3.test.ts`. Other files in `hidden.dir` are helpers: kept and placed, mapped to
  no criterion. Files outside `hidden.dir` are not kept.
- **Hidden store:** `<home>/.agent-stack/hidden/<project key>/<plan-run-id>/`. The project key is the first 12 hex
  characters of the sha256 of the real path of the project. It holds `kept/` (the files), `spec.sha256`, the exit
  codes in the base copy, the call record of the role, the output of every check, and the file `complete`, written
  last.
- **Set-aside:** `agent-stack story <plan-run-id> --set-aside AC-<n> --reason "<text>" [--popup]` adds an entry to
  `.agents/accepted/hidden-<plan-run-id>.json`: id, reason, time, and the `spec.sha256` of the store. An entry counts
  only for a store with the same `spec.sha256`. The command checks its caller as `agent-stack accept` does
  (`src/guards/human.ts`): without `--popup` only a human at a terminal passes (`notAHuman`); with `--popup` only the
  operator chat passes (`popupProblem`). A variable of a run (`AGENT_STACK_RUN`, `AGENT_STACK_OWNER`) refuses both.
  The Bash sandbox of a role cannot write `.agents/accepted` (`HARNESS_WRITE_PATHS`, `src/claude/sandbox.ts:37`). The
  Edit and Write tools of a role can; the guard `watchedChange` (`src/guards/watch.ts`) catches that, because
  `.agents/accepted` is in its `RULE_PATHS` (AC-18).
- **New checks after a changed spec:** `agent-stack story <plan-run-id> --new-hidden`. The program removes the hidden
  store of the story itself, and the step `hidden` of the next end run calls `acceptance-writer` once (AC-15).
- **Lines of the story report** (and the same lines in the journal of the end run):
  - `hidden: <passed> of <checked> passed; <n> red; <n> set aside; <n> did not start; <n> not checked; <n> green before`
  - `hidden red AC-<n>: <text of the criterion>`
  - `hidden not checked AC-<n>: <reason from the answer of the role, or "no reason given">`
  - `hidden did not start AC-<n>: exit <code> | time limit`
  - `hidden set aside AC-<n>: <reason>`
  - `hidden green before AC-<n>`
- **The count line.** The program counts criteria, not files. Each criterion of the spec with at least one check file
  is in exactly one group on the result: passed, red, set aside or did not start. If a criterion has several files, the
  worst file decides, in the order red, did not start, passed. A set-aside criterion counts only as set aside.
  - `checked = passed + red + set aside + did not start`;
  - `not checked` = the criteria with no check file, so `checked + not checked` = all criteria of the spec;
  - `green before` = the checked criteria whose files all exit 0 in the base copy; they also count in their group.
  - Example: a spec has 10 criteria; 8 have a check file; on the result 6 pass, 1 is red, 1 is set aside; 1 of the 6
    also passed in the base copy. `checked = 6 + 1 + 1 + 0 = 8`. The line is
    `hidden: 6 of 8 passed; 1 red; 1 set aside; 0 did not start; 2 not checked; 1 green before`.
- **Exit codes:** 0 passed; 1 red; any other code, a signal or the time limit (`checkTimeoutMin`) did not start.
  Not checked on a machine: whether vitest gives a code other than 1 for a file that does not load. If it gives 1, such
  a check shows as red, and the operator sets it aside (AC-10).

## Constraints

- **Must not:** add a dependency, a kind of run (`RunKind` stays `task`, `end`, `fix`), a stop name (`STOP_NAMES`
  stays as it is), or `git worktree`. Check: `pnpm check:deps`, review of the diff.
- **Must not:** import `src/roles` or `src/planted` from `src/checks`, or `src/planted` from `src/runner`. Check:
  `pnpm check:deps`.
- **Must not:** write a hidden check, its output or the call record of the role into the real project. Check: AC-2.
- **Must keep:** a project whose end workflow has no step `hidden` runs a story as today; the default switchboard of
  `generate` (`templates/switchboard/default/`) does not get the step. Check: AC-16, the old story tests.
- **Must keep:** the story rule that refuses a writer role step in the end workflow. Check: its test stays unchanged.
- **Must keep:** the program decides by exit code, never by the answer of a role. Check: AC-5, AC-6, review.
- **Must keep:** the planted measure works as today with the moved copy code. Check: the old tests of `src/planted`.
- **Only the Owner changes** `.agents/switchboard/` and `.claude/gates.json`. The tests use temp projects, so the
  build needs no change of them. The live run needs four changes by the Owner: the step in `workflows.json`,
  `limitUsd` 8 of `story-end` in `workflows.json`, the role (opus, effort high) in `roles.json`, `hidden.command` in
  `.claude/gates.json`.
- **When goals conflict:** the writer does not see the checks > a correct verdict > money > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN all tasks of a story are done and a step of the end run runs `hidden` and no complete hidden store exists for the story, THE SYSTEM SHALL make a base copy at the review base of the end run, with exactly one commit, no remote and no alternates file, so that `git cat-file -e` of the `HEAD` of the real project fails in it, and call the role `acceptance-writer` once in it, with the base copy as the project.
- **AC-2:** WHEN the role has answered, THE SYSTEM SHALL keep only the files under `hidden.dir` of the base copy, in the hidden store, and after the end run no file under the real project holds the text of a check, its output or the call record of the role.
- **AC-3:** WHEN the checks are stored, THE SYSTEM SHALL run each check file with `hidden.command` in the base copy, keep its exit code in the store, and name each check with exit 0 there in a line `hidden green before AC-<n>`.
- **AC-4:** WHEN the checks run on the result, THE SYSTEM SHALL place the stored files into a result copy at `HEAD`, run each there, and remove both copies at the end of the step, also after a red check, a stop and an error, so that the real project has the same `git status --porcelain` before and after, and no copy folder of the step is left in `os.tmpdir()`.
- **AC-5:** WHEN at least one criterion is checked and each checked criterion on the result is passed or set aside, THE SYSTEM SHALL end the step `hidden` green and write the count line `hidden: <passed> of <checked> passed; …` into the story report and the journal of the end run (test: the trap story done rightly ends done).

### Unhappy path

- **AC-6:** IF a check exits 1 on the result and is not set aside, THEN THE SYSTEM SHALL end the step `hidden` red and give the story report and the task of the fix run one line `hidden red AC-<n>: <text of the criterion>` per such check, with no line of the check file or its output (test: the trap story with green visible tests ends not done and names the criterion).
- **AC-7:** IF a criterion of the spec has no check file, THEN THE SYSTEM SHALL write `hidden not checked AC-<n>: <reason>` and count it neither as passed nor as red.
- **AC-8:** IF a check on the result ends with a code other than 0 and 1, a signal or the time limit, and it also did not start in the base copy, and it is not set aside, THEN THE SYSTEM SHALL stop the end run `blocked` with one line `hidden did not start AC-<n>: …` per such check, count it as did not start and never as passed, and the story is not done.
- **AC-9:** IF a check ended with 0 or 1 in the base copy and does not start on the result, THEN THE SYSTEM SHALL count it as red, as in AC-6 (the new code broke it, for example a hang).
- **AC-10:** WHEN a human or the operator runs `agent-stack story <plan-run-id> --set-aside AC-<n> --reason "<text>"`, THE SYSTEM SHALL record the entry in `.agents/accepted/hidden-<plan-run-id>.json`, count that red check or check that did not start as set aside, and write `hidden set aside AC-<n>: <reason>`; IF the reason is empty or the store has no check of `AC-<n>`, THEN THE SYSTEM SHALL exit 1 and write nothing.

### Edge cases

- **AC-11:** WHEN a complete hidden store exists for the story and a new end run reaches the step `hidden` (after a fix run, or after any stop and a new story command), THE SYSTEM SHALL run the same stored files on the new result, with no call of `acceptance-writer` and no new run in the base copy.
- **AC-12:** IF the call of `acceptance-writer` ends without an answer (the cost limit of the end run, `stepTimeoutMin`, abort, no answer, `BLOCKED`), THEN THE SYSTEM SHALL keep no store file `complete`, stop the end run with the stop name it uses for that end today (`cost-limit` or `blocked`), and call the role again only at the next story command; the texts of the role (its report, its warnings) stay in the hidden store, and the stop line in the project gives only the kind of the stop and the path of the file that holds them.
- **AC-13:** IF a step runs `hidden` and `hidden.command` is empty or has no `{file}`, or `roles.json` has no role `acceptance-writer`, THEN THE SYSTEM SHALL stop the end run `blocked` with one line that names the missing key, before any paid call.
- **AC-14:** IF the spec has no criterion line, or the role writes no check file for any criterion, THEN THE SYSTEM SHALL stop the end run `blocked` with the line `hidden: no hidden check was written`, and the story is not done.
- **AC-15:** IF the sha256 of the spec at `HEAD` differs from `spec.sha256` in the store, THEN THE SYSTEM SHALL stop the end run `blocked` with a line that names the spec file and the command `agent-stack story <plan-run-id> --new-hidden`, and make no new call; WHEN that command runs, THE SYSTEM SHALL remove the store itself and call `acceptance-writer` once in the next end run; IF the sha256 is the same, THEN THE SYSTEM SHALL exit 1, keep the store and make no call; IF the store has the file `complete` but cannot be read, THEN THE SYSTEM SHALL remove it as for a changed spec.
- **AC-16:** WHEN the end workflow has no step that runs `hidden`, THE SYSTEM SHALL run the story as today: no copy, no role call, no `hidden` line in the report, no hidden store; and a workflow other than the end workflow that runs `hidden` is a mistake of the switchboard rules.
- **AC-17:** IF `agent-stack story <plan-run-id> --set-aside AC-<n>` is started with a variable of a run set (`AGENT_STACK_RUN` or `AGENT_STACK_OWNER`), or with `CLAUDECODE` and no `--popup`, THEN THE SYSTEM SHALL exit 1 with the line of `ownTerminal` or `popupProblem` (`src/guards/human.ts`) and write nothing.
- **AC-18:** IF a role writes or changes `.agents/accepted/hidden-<plan-run-id>.json` during a run of the story (for example with Edit or Write in a fix run), THEN THE SYSTEM SHALL stop that run `blocked` through `watchedChange` (`src/guards/watch.ts`) with a line that names the file, and the story is not done.
- **AC-19:** IF a process of the step `hidden` was killed and left copy folders, THEN THE SYSTEM SHALL remove, at the next story command of the same project, each folder in `os.tmpdir()` whose name holds the project key and whose pid is not alive, for every plan run, and keep a folder whose pid is alive and every folder of another project.
- **AC-20:** WHEN the story command starts a new story of a project (no story state of that plan run yet), THE SYSTEM SHALL remove each hidden store of that project key whose story ended done, and keep the store of a story that is not done and a store with no readable story state.

## Non-functional requirements

- One call of `acceptance-writer` per story at most, while the store is complete (AC-11): a second end run spends $0
  on that role. `--new-hidden` pays one more call (AC-15).
- Each check run is stopped at `checkTimeoutMin` (default 15 min); the role call at `stepTimeoutMin` (default 30 min).
- The money of the role call counts into `limitUsd` of the end workflow and of the story ($8 and $25 after the change
  by the Owner).
- The result is counted as **hidden checks passed per story**: the count line of AC-5, kept in the journal of the end
  run of each story.
- A copy of a live process is never removed (AC-19). If a dead pid is used again by another process, the copy stays;
  that is the safe side. Not checked on Linux.

## Out of scope

- Single task runs outside a story: they get no hidden checks.
- Isolation of a role (gate G5). Decided: the reads of the hidden store stay open until G5. The hidden store is outside
  the project, and no prompt names it, but a role is not isolated yet: an implementer in a fix run can read a file of
  the home folder if it finds the path, and the Edit and Write tools of a role are not walled. The Bash sandbox does not
  deny reads of the store. This stage does not close that; G5 does.
- Checks of a user interface (screens, browsers).
- A second model vendor for `acceptance-writer`.
- The step in the default switchboard of `generate`.

## How to verify

```bash
pnpm vitest run -t "hidden1 AC-"
```

Tests use a fake claude and `hidden.command` = `sh {file}`, so no test needs vitest inside a copy. The trap test runs
a story whose visible tests are green while AC-x of its spec is not met: it must end not done and name AC-x (AC-6);
the same story done rightly must end done (AC-5). Before the release the operator starts one live run with the real
claude, on a small story in a trial project, and reports the count line.

Old tests: none found that must change. `tests/switchboard/story.test.ts` (`story1 AC-2: the workflow end with a step
whose role may write`) and `tests/claude/switchboard-default.test.ts` stay as they are. If a task changes another old
test, the plan names it.

## Documents

- `docs/GLOSSARY.md`: **End run** writes no file of the project (the hidden store is outside it); **Hidden check** and
  **Acceptance writer** describe the built behaviour, not "not built yet".
- `README.md`: the flags `--set-aside AC-<n> --reason "<text>" [--popup]` and `--new-hidden` of `agent-stack story`,
  and the keys `hidden.command` and `hidden.dir`.
- `docs/roadmap.md`: the row G3 states the result of the live run, with its count line.

## Open questions

1. **When the checks are written** (proposed by the operator, the Owner has not confirmed it; only the Owner answers).
   This spec: after the last task, in a base copy at the start commit; nothing exists while the implementer works.
   Other way: the role writes them before the first task and the program keeps them outside the project; then they
   exist while the implementer works, so they must stay hidden for the whole story, not only for the end run.

## Changes

- 2026-12-30 — After the first live run with the real `claude`. The hook spec-gate refused every write of the role in the
  base copy, because the copy had no mark of a live run; the base copy gets it now. AC-12: a role that stopped wrote its
  report, with the content of the checks, into the journal and the report of the project; now it stays in the store.
- 2026-12-30 — Decided by the operator after the end review of the story. AC-19: a story command removes the dead
  copies of every plan run of the project, because a story that is never started again would leave its copies for ever.
  AC-15: the role gets the spec at `HEAD`, and `--new-hidden` also replaces a store that cannot be read. The folder of
  the files in the store is `kept/`.
- 2026-12-30 — Repair after review. The code of the step is in `src/checks/`, gets the role call through `Deps`, and
  the copy code moves to `src/adapters/git/temp-copy.ts`. `checked` has a formula and an example. A check that did not
  start in both copies stops the end run `blocked`. `--new-hidden` after a changed spec. Leave-out is now set aside
  (`--set-aside`), with the check of the caller and the guard `watchedChange`. Copies and done stores are removed.
  Open questions 2 to 4 moved into Decisions. Criteria joined: old AC-1 and AC-2, old AC-12 and AC-13; now 20.
