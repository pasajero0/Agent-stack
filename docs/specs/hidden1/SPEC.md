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
| [0020](../../adr/0020-switchboard-holds-the-workflow.md) | 2026-12-15 | The step `hidden` is a step of the end workflow in the switchboard; the switchboard decides where it stands (AC-18) |
| [0021](../../adr/0021-a-story-is-a-list-of-runs.md) | 2026-12-17 | No new kind of run: the step runs inside the end run; the kinds stay `task`, `end`, `fix` (AC-18) |

No new ADR. Decided here, each with its reason:

- **Decided by the Owner:** a role of its own writes the checks; it is not the implementer and never sees the new
  code. All checks must pass. The human and the fix run see one line per failed criterion: its id and its text.
- **Proposed by the operator, not confirmed by the Owner** (open question 1): the checks are written after the last
  task, in a copy at the start commit. So they do not exist while the implementer works.
- **A built-in check `hidden`, not a role step.** The story rules refuse an end workflow with a step whose role may
  write (test `story1 AC-2: the workflow end with a step whose role may write`). The role writes only inside a copy, so
  the built-in check calls it there through `claudeRoles` (`src/roles/call-role.ts:127`), with the copy as project.
- **The start commit is the review base of the end run** (the last accepted commit of the plan run), not `began` of
  the story state. With `--from`, tasks done by hand can come before `began`.
- **The base copy has no history.** `makeCopy` (`src/planted/copy.ts`) runs `git clone`, and a clone brings every
  later commit with it. The base copy is a new git repository with one commit. The program fills it from the tree of
  the start commit through a temporary index file inside the copy folder. There is no clone, no fetch, no remote, no
  alternates and no `git worktree`. Then it copies `.claude/` and `.agents/switchboard/` as `makeCopy` does, without
  `.claude/tmp` (run records and plans stay out).
- **The result copy reuses `makeCopy`** at `HEAD`: there only the program works, so history does no harm. Both copies
  are prepared with the existing command `planted.prepare` of `.claude/gates.json`.
- **Exit codes decide** (the program never reads a verdict from a role): 0 passed, 1 red, any other result did not
  start (AC-9, AC-10).

## Terms

- **Hidden check** — a check of one criterion that the role `acceptance-writer` writes from the accepted spec; the
  writer and the reviewer of the story never see it.
- **Acceptance writer** — the role `acceptance-writer` of `roles.json` that writes the hidden checks in the base copy.
- **Base copy** (local): the temp copy with one commit, made from the start commit of the story.
- **Result copy** (local): the temp copy at `HEAD` of the real project, where the program runs the hidden checks.
- **Hidden store** (local): the folder outside the project where the hidden checks of a story are kept.
- **Left-out check** (local): a red hidden check that the operator or a human left out with a reason.
- **Green before** (local): a hidden check that passes in the base copy, so it proves nothing new.

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| no checks stored | the step `hidden` starts | role called in the base copy | AC-1, AC-2 |
| role called | answer with check files | checks stored, run at base, then on the result | AC-3, AC-4, AC-5 |
| role called | cost limit, time limit, no answer, abort | nothing stored; the end run stops | AC-14 |
| role called | no check file at all | the end run stops `blocked` | AC-16 |
| checks stored | the step `hidden` starts again | run on the result, no role call | AC-12, AC-13 |
| run on the result | every check passed, did not start, or left out | step green | AC-6 |
| run on the result | a check red, not left out | step red, fix run | AC-7 |

## Contract

- **Step of the switchboard:** `{ "step": "hidden", "run": ["hidden"] }` in the end workflow. `hidden` is a built-in
  run name (`BUILT_IN_RUNS` in `src/switchboard/words.ts`). It is a check that can prove behaviour.
- **Role:** `acceptance-writer` in `.agents/switchboard/roles.json`, `writes: ["new-tests"]`, and its agent file. Its
  prompt holds the path of the accepted spec in the base copy, `hidden.dir`, and the naming rule below. It may use
  only what the spec names: commands, files, exported names, output.
- **Keys of `.claude/gates.json`:** `hidden.command`, a command with `{file}` that runs one check file (example:
  `pnpm vitest run {file}`); `hidden.dir`, the folder of the checks, default `tests/hidden`. Defaults go into
  `DEFAULTS` of `src/switchboard/run-config.ts` and the description into `templates/claude/gates.schema.json`.
- **Naming rule:** a check of criterion `AC-<n>` is a file in `hidden.dir` whose name holds `AC-<n>` as a whole word,
  for example `tests/hidden/hidden1-AC-3.test.ts`. Other files in `hidden.dir` are helpers: kept and placed, mapped to
  no criterion. Files outside `hidden.dir` are not kept.
- **Hidden store:** `<home>/.agent-stack/hidden/<project key>/<plan-run-id>/`. The project key is the first 12 hex
  characters of the sha256 of the real path of the project. It holds `checks/` (the files), `spec.sha256`, the exit
  codes in the base copy, the call record of the role, the output of every check, and the file `complete`, written
  last.
- **Leave-out:** `agent-stack story <plan-run-id> --leave-out AC-<n> --reason "<text>"` adds an entry to
  `.agents/accepted/hidden-<plan-run-id>.json`: id, reason, time. The Bash sandbox of a role cannot write
  `.agents/accepted` (`HARNESS_WRITE_PATHS`, `src/claude/sandbox.ts:37`), so a role cannot run this command.
- **Lines of the story report** (and the same lines in the journal of the end run):
  - `hidden: <passed> of <checked> passed; <n> red; <n> left out; <n> did not start; <n> not checked; <n> green before`
  - `hidden red AC-<n>: <text of the criterion>`
  - `hidden not checked AC-<n>: <reason from the answer of the role, or "no reason given">`
  - `hidden did not start AC-<n>: exit <code> | time limit`
  - `hidden left out AC-<n>: <reason>`
  - `hidden green before AC-<n>`
- **Exit codes:** 0 passed; 1 red; any other code, a signal or the time limit (`checkTimeoutMin`) did not start.
  Not checked on a machine: whether vitest gives a code other than 1 for a file that does not load. If it gives 1, such
  a check shows as red, and the operator leaves it out (AC-11).

## Constraints

- **Must not:** add a dependency, a kind of run (`RunKind` stays `task`, `end`, `fix`), a stop name (`STOP_NAMES`
  stays as it is), or `git worktree`. Check: `pnpm check:deps`, review of the diff.
- **Must not:** write a hidden check, its output or the call record of the role into the real project. Check: AC-3.
- **Must keep:** a project whose end workflow has no step `hidden` runs a story as today; the default switchboard of
  `generate` (`templates/switchboard/default/`) does not get the step. Check: AC-18, the old story tests.
- **Must keep:** the story rule that refuses a writer role step in the end workflow. Check: its test stays unchanged.
- **Must keep:** the program decides by exit code, never by the answer of a role. Check: AC-6, AC-7, review.
- **Only the Owner changes** `.agents/switchboard/` and `.claude/gates.json`. The tests use temp projects, so the
  build needs no change of them. The live run needs three changes by the Owner: the step in `workflows.json`, the role
  in `roles.json`, `hidden.command` in `.claude/gates.json`.
- **When goals conflict:** the writer does not see the checks > a correct verdict > money > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN all tasks of a story are done and a step of the end run runs `hidden` and no complete hidden store exists for the story, THE SYSTEM SHALL make a base copy at the review base of the end run and call the role `acceptance-writer` once in it, with the base copy as the project.
- **AC-2:** WHEN the base copy is made, THE SYSTEM SHALL give it exactly one commit, no remote and no alternates file, so that `git cat-file -e` of the `HEAD` of the real project fails in it.
- **AC-3:** WHEN the role has answered, THE SYSTEM SHALL keep only the files under `hidden.dir` of the base copy, in the hidden store, and after the end run no file under the real project holds the text of a check, its output or the call record of the role.
- **AC-4:** WHEN the checks are stored, THE SYSTEM SHALL run each check file with `hidden.command` in the base copy, keep its exit code in the store, and name each check with exit 0 there in a line `hidden green before AC-<n>`.
- **AC-5:** WHEN the checks run on the result, THE SYSTEM SHALL place the stored files into a result copy at `HEAD`, run each there, and remove both copies, so that the real project has the same `git status --porcelain` before and after, and no copy folder is left in `os.tmpdir()`.
- **AC-6:** WHEN every check on the result exits 0, did not start, or is left out, THE SYSTEM SHALL end the step `hidden` green and write the count line `hidden: <passed> of <checked> passed; …` into the story report and the journal of the end run (test: the trap story done rightly ends done).

### Unhappy path

- **AC-7:** IF a check exits 1 on the result and is not left out, THEN THE SYSTEM SHALL end the step `hidden` red and give the story report and the task of the fix run one line `hidden red AC-<n>: <text of the criterion>` per such check, with no line of the check file or its output (test: the trap story with green visible tests ends not done and names the criterion).
- **AC-8:** IF a criterion of the spec has no check file, THEN THE SYSTEM SHALL write `hidden not checked AC-<n>: <reason>` and count it neither as passed nor as red.
- **AC-9:** IF a check on the result ends with a code other than 0 and 1, a signal or the time limit, and it also did not start in the base copy, THEN THE SYSTEM SHALL write `hidden did not start AC-<n>: …` and not count it as red.
- **AC-10:** IF a check ended with 0 or 1 in the base copy and does not start on the result, THEN THE SYSTEM SHALL count it as red, as in AC-7 (the new code broke it, for example a hang).
- **AC-11:** WHEN a human or the operator runs `agent-stack story <plan-run-id> --leave-out AC-<n> --reason "<text>"`, THE SYSTEM SHALL record the entry in `.agents/accepted/hidden-<plan-run-id>.json`, not count that red check as red, and write `hidden left out AC-<n>: <reason>`; IF the reason is empty or the store has no check of `AC-<n>`, THEN THE SYSTEM SHALL exit 1 and write nothing.

### Edge cases

- **AC-12:** WHEN a fix run has ended and a new end run reaches the step `hidden`, THE SYSTEM SHALL run the same stored files on the new result, with no call of `acceptance-writer` and no new run in the base copy.
- **AC-13:** WHEN the story command is called again after any stop and a complete hidden store exists for the story, THE SYSTEM SHALL make no call of `acceptance-writer`.
- **AC-14:** IF the call of `acceptance-writer` ends without an answer (the cost limit of the end run, `stepTimeoutMin`, abort, no answer, `BLOCKED`), THEN THE SYSTEM SHALL keep no store file `complete`, stop the end run with the stop name it uses for that end today (`cost-limit` or `blocked`), and call the role again only at the next story command.
- **AC-15:** IF a step runs `hidden` and `hidden.command` is empty or has no `{file}`, or `roles.json` has no role `acceptance-writer`, THEN THE SYSTEM SHALL stop the end run `blocked` with one line that names the missing key, before any paid call.
- **AC-16:** IF the spec has no criterion line, or the role writes no check file for any criterion, THEN THE SYSTEM SHALL stop the end run `blocked` with the line `hidden: no hidden check was written`, and the story is not done.
- **AC-17:** IF the sha256 of the spec at `HEAD` differs from `spec.sha256` in the store, THEN THE SYSTEM SHALL stop the end run `blocked` with a line that names the spec file, and make no new call.
- **AC-18:** WHEN the end workflow has no step that runs `hidden`, THE SYSTEM SHALL run the story as today: no copy, no role call, no `hidden` line in the report, no hidden store; and a workflow other than the end workflow that runs `hidden` is a mistake of the switchboard rules.

## Non-functional requirements

- One call of `acceptance-writer` per story at most, while the store is complete (AC-12, AC-13): a second end run
  spends $0 on that role.
- Each check run is stopped at `checkTimeoutMin` (default 15 min); the role call at `stepTimeoutMin` (default 30 min).
- The money of the role call counts into `limitUsd` of the end workflow and of the story (today $3 and $25).
- The result is counted as **hidden checks passed per story**: the count line of AC-6, kept in the journal of the end
  run of each story.

## Out of scope

- Single task runs outside a story: they get no hidden checks.
- Isolation of a role (gate G5). The hidden store is outside the project, and no prompt names it, but a role is not
  isolated yet: an implementer in a fix run can read a file of the home folder if it finds the path, and the Edit and
  Write tools of a role are not walled. The Bash sandbox does not deny reads of the store. This stage does not close
  that; G5 does.
- Checks of a user interface (screens, browsers).
- A second model vendor for `acceptance-writer`.
- Removal of old hidden stores; a hidden store stays until a human removes it.
- The step in the default switchboard of `generate`.

## How to verify

```bash
pnpm vitest run -t "hidden1 AC-"
```

Tests use a fake claude and `hidden.command` = `sh {file}`, so no test needs vitest inside a copy. The trap test runs
a story whose visible tests are green while AC-x of its spec is not met: it must end not done and name AC-x (AC-7);
the same story done rightly must end done (AC-6). Before the release the operator starts one live run with the real
claude, on a small story in a trial project, and reports the count line.

Old tests: none found that must change. `tests/switchboard/story.test.ts` (`story1 AC-2: the workflow end with a step
whose role may write`) and `tests/claude/switchboard-default.test.ts` stay as they are. If a task changes another old
test, the plan names it.

## Documents

- `docs/GLOSSARY.md`: **End run** writes no file of the project (the hidden store is outside it); **Hidden check** and
  **Acceptance writer** describe the built behaviour, not "not built yet".
- `README.md`: the flag `--leave-out AC-<n> --reason "<text>"` of `agent-stack story`, and the keys `hidden.command`
  and `hidden.dir`.
- `docs/roadmap.md`: the row G3 states the result of the live run, with its count line.

## Open questions

1. **When the checks are written** (proposed by the operator, the Owner has not confirmed it). This spec: after the
   last task, in a base copy at the start commit; nothing exists while the implementer works. Other way: the role
   writes them before the first task and the program keeps them outside the project; then they exist while the
   implementer works, so they must stay hidden for the whole story, not only for the end run.
2. **The money limit of the end run.** `story-end` has `limitUsd` 3. The call of `acceptance-writer` is not measured;
   with opus at high effort it may pass $3. Proposal: 8. Only the Owner changes `workflows.json`.
3. **The model of `acceptance-writer`.** Proposal: opus, effort high, as `spec-writer`. Only the Owner changes
   `roles.json`.
4. **The reads of the hidden store before G5.** Leave them open until G5 (this spec), or add the store to the denied
   reads of the Bash sandbox of a role now (a small change that closes only Bash).

## Changes
