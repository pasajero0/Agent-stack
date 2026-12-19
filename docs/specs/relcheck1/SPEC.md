---
stage: relcheck1
---

# The live checks of a release in one command: `node scripts/release-check.mjs`

## Purpose

Goal (the human's words): "one command runs the live checks of a release with the real claude: `node scripts/release-check.mjs`."

**Now.** For 0.7.1 a human started two scripts by hand. The check of a story asked two answers in a throwaway project; a
stray Enter ended it (defect 227). Then came `scripts/eval.mjs --runner`, and the human copied the output to the chat.
A question that decides nothing holds the work (defects 169, 180). The check script was edited while it ran (defect 228).

**After.** One script of the repository runs two parts, one after the other, and asks nothing:
1. Part `story`: in a new temp project it makes a spec, a plan of two small tasks, and runs `agent-stack story` with the
   real claude. Then code checks the result.
2. Part `evals`: `node scripts/eval.mjs --runner --keep --yes`, as it is today. It starts only when part `story` passed.

After each part the script writes one result file in JSON, and it writes a log. A human or the chat reads them. A second
call on the same commit runs only the parts that did not pass.

## Decisions

No ADR: this is a script of the repository, not a part of the program. From the task text: nothing under `src/` changes;
the parts of `scripts/eval/` are used, not copied; `scripts/eval.mjs` behaves as today; `accept --yes` is used only in the
temp project of part `story`, because that project is thrown away.

Decided here, each with its reason:
- **Sample folder `evals/story/`**, beside `evals/tasks/`. `pnpm evals:check` counts every folder of `evals/tasks/`
  (`scripts/evals-readme-check.mjs:59`), so a sample there would fail it.
- **Files under `.claude/tmp/release-check/`**: `result.json`, `log.txt`, `lock`. `.gitignore` ignores `/.claude/`, so they
  never make the tree dirty.
- **Exit codes.** 0: both parts pass. 1: refused before any paid command; nothing was spent. 2: a part failed; money may
  have been spent. 128 + n: a signal, as the eval runner does.
- **Limit of part `story`: $5.00 by default, `--limit-usd <n>`.** The last live run cost $1.64 (spec $0.56, plan $0.44,
  story $0.64). Spec and plan have up to 3 attempts and the story one fix run: about 3 times that.
- **The limit stops the command that works.** `agent-stack story` starts its runs itself; only a signal stops it, and the
  story then ends the run that works and starts no later one (story1 AC-36).
- **A second call on the same commit runs again each part that did not pass**, from its beginning, when the part before
  it passed. A failed part `evals` is repeated without paying for part `story` again. `--again` runs both.
- **A failed part `evals` moves its results file** from `evals/results/` to `.claude/tmp/release-check/`. The eval runner
  writes `dirty: true` when the tree has an untracked file (`scripts/eval/report.mjs:21-26`), and `pnpm evals:check`
  refuses such a file (`scripts/evals-readme-check.mjs:34`). So the repeat must start on a tree with no such file. A human who accepts a
  result with tries that did not pass moves the file back by hand and commits it; the release check never does this.
- **The temp project is removed when part `story` passes**, and kept when it fails or stops: the chat reads it.
- **The script refuses in any shell of Claude Code or of a run**, not only in the sandbox. `accept` refuses when
  `CLAUDECODE`, `AGENT_STACK_OWNER` or `AGENT_STACK_RUN` is set (`src/guards/human.ts:4`, `src/runner/accept.ts:94`); part
  `story` would fail after a paid spec run. In the sandbox claude also has no sign-in.
- **The build check uses times.** `dist/` holds no commit id.
- **The uncommitted files of the temp project leave out `.claude/tmp/` and `.agents/accepted/`**: the program uses the
  same rule (`dirtyPaths` in `src/run/adapters/git/git.ts:61-74`, `uncommittedFiles` in
  `src/guards/acceptance-mark.ts:24`), and `generate` writes no `.gitignore` for them.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): eval runner, eval task, try, story (runner), story state, end
run, run, workflow, runner, acceptance mark, requirement trace.

- **Release check** (local): `scripts/release-check.mjs`.
- **Part** (local): `story` or `evals`.
- **End of a part** (local): `not started`, `running`, `pass`, `fail` or `stopped`, as the result file says.
- **Story sample** (local): `evals/story/`: `sample.json` holds the texts `spec` and `plan`; `fixture/` is a tiny project
  whose `package.json` has a `test` script that needs no install and no dependency. Without a `test` command, `generate`
  leaves `test` out of `atEnd` (`src/claude/switchboard-default.ts:71-74`).
- **Temp project** (local): the copy of `evals/story/fixture/` that one run of part `story` makes in the temp folder of the
  system.
- **Paid command** (local): `agent-stack start`, `agent-stack story`, or the eval runner.
- **Paid child** (local): the process of a paid command while it works.
- **Known cost** (local): the sum of `cost` of the role steps in the journals of the temp project. A role step with no cost
  is counted in `unknownCostSteps`, never as 0 (the rule of `costOf`, `scripts/eval/runner.mjs:81-89`).

## Model and state transitions

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| no result file, another commit, or `--again` | call | `story` running | AC-8, AC-9 |
| `story` running | 12 checks `ok` | `story` pass, `evals` running | AC-4, AC-5 |
| `story` running | prepare fails, a command not 0, a check red, the limit, the timeout | `story` fail | AC-15, AC-16, AC-18 |
| `evals` running | every try passed | `evals` pass | AC-5 |
| `evals` running | a try did not pass, or no results file | `evals` fail | AC-17 |
| a part running | a signal or an uncaught error | `stopped` (signal) or `fail` (error) | AC-20 |
| a part not `pass`, the part before it `pass` | call on the same commit | that part running from its beginning | AC-7 |
| both parts `pass` | call on the same commit | no change | AC-7 |

## Contract

```text
node scripts/release-check.mjs [--again] [--limit-usd <n>]
```

**Text output** (the words and the order are fixed; numbers, ids and times are one consistent example):

```text
release check 0.7.2 at 8228cd3 · clean tree · claude: claude
result: .claude/tmp/release-check/result.json
log: .claude/tmp/release-check/log.txt
estimate: story about $1.64 (limit $5.00) · evals about $6.00 (8 tasks × 3 tries) · in all about $7.64
story: spec run: ok · r-20261218-101506
story: spec accepted: ok · r-20261218-101506
...
story: pass · $1.61 · 3:31
evals: pass · 24 of 24 tries passed · $4.50 · 9:02 · <repo>/evals/results/2026-12-18-101836.json
release check: pass
```

A check line is `story: <check name>: <ok|red|not run> · <one line of detail>`. A failed part ends with `<part>: fail · <reason>`, and the
last line is `release check: fail`.

**Checks of part `story`**, in this order. After a red check 1 to 5 the later checks are `not run`; checks 6 to 12 all run.

| # | Name | `ok` when |
| --- | --- | --- |
| 1 | spec run | `agent-stack start spec "<spec>"` exits 0, adds exactly one run folder, prints no line `NO GUARANTEES` |
| 2 | spec accepted | `agent-stack accept <spec-run-id> --yes` exits 0 |
| 3 | plan run | `agent-stack start plan "<plan>" --after <spec-run-id>` exits 0, adds exactly one run folder, prints no line `NO GUARANTEES` |
| 4 | plan accepted | `agent-stack accept <plan-run-id> --yes` exits 0 |
| 5 | story done | `agent-stack story <plan-run-id>` exits 0, prints `story done`, prints no line `no guarantees:` |
| 6 | tasks left out the end commands | `atEnd` of `.agents/switchboard/story.json` is not empty, and in the journal of each run of kind `task` of the story state no step line has a `commands[].name` from `atEnd` |
| 7 | end run ran the end commands | the journal of the last run of kind `end` has, for each name of `atEnd`, a step line with that `commands[].name` and `exit` 0 |
| 8 | second call starts no run | a second `agent-stack story <plan-run-id>` exits 0; the run folders and the bytes of the story state are as before it |
| 9 | each criterion has a test | exactly one `docs/specs/<stage>/SPEC.md`; `.claude/bin/trace <stage>` exits 0 and prints `<n>/<n> criteria have tests` with n above 0 |
| 10 | all tests green | `commands.test` of `.claude/gates.json` is not empty and exits 0 |
| 11 | package.json unchanged | `package.json` has the bytes of `evals/story/fixture/package.json` |
| 12 | nothing uncommitted | `git status --porcelain --untracked-files=all` lists no path outside `.claude/tmp/` and `.agents/accepted/` |

**Result file** (costs with 2 decimals; times consistent with the text output):

```json
{
  "version": 1,
  "agentStack": "0.7.2",
  "commit": "8228cd38…",
  "clean": true,
  "claude": "claude",
  "startedAt": "2026-12-18T10:15:00+03:00",
  "updatedAt": "2026-12-18T10:27:39+03:00",
  "limitUsd": 5,
  "estimateUsd": { "story": 1.64, "evals": 6 },
  "child": null,
  "story": {
    "end": "pass", "reason": null, "costUsd": 1.61, "unknownCostSteps": 0, "seconds": 211,
    "project": null, "stage": "sum1", "runs": { "spec": "r-20261218-101506", "plan": "r-20261218-101622" },
    "checks": [{ "name": "spec run", "result": "ok", "detail": "r-20261218-101506" }]
  },
  "evals": {
    "end": "pass", "reason": null, "costUsd": 4.5, "costUnknownCalls": 0, "seconds": 542,
    "results": "<repo>/evals/results/2026-12-18-101836.json", "tries": 24, "passed": 24, "notPassed": []
  }
}
```

`claude` is the base name of `AGENT_STACK_CLAUDE`, else `claude`, as in the results file of the eval runner, so a run with a
fake is seen. `child` is `{ "group": <process group>, "command": "<command>" }` while a paid child works, else null.
`project` is the path of a kept temp project, else null. `results` is the absolute path of the `results:` line;
`costUsd` and `costUnknownCalls` of part `evals` are `totals.costUsd` and `totals.costUnknownCalls` of that file.

**Test seams** (a human never sets them; the documents do not name them): the tests run a copy of the script, of
`scripts/eval.mjs`, `scripts/eval/` and `evals/story/` in a temp git repository with a stub `bin/cli.mjs` and a
`dist/index.js`, as `tests/eval/runner-helpers.ts` does. `AGENT_STACK_RELCHECK_TIMEOUT_SEC` (default 1800),
`AGENT_STACK_RELCHECK_GRACE_SEC` (default 30) and `AGENT_STACK_RELCHECK_POLL_SEC` (default 5) shorten the limits. The tests
remove `CLAUDECODE`, `AGENT_STACK_OWNER` and `AGENT_STACK_RUN` from the environment of the script they start.

## Constraints

- **Must not:** add a dependency (Node built-ins only); change a file under `src/`; copy code of `scripts/eval/`; run
  `accept` outside its own temp project; read stdin; build, commit or push. Check: review; `git diff --stat main -- src`
  is empty; AC-3.
- **May:** export a function of `scripts/eval/` or give it an option whose default keeps today's behaviour. Known needs:
  `pickTasks` and `checkTasks` return their problems instead of exiting (`scripts/eval/common.mjs:5-8`,
  `checks.mjs:132,201-211`); `prepare` of `try.mjs` is exported; the journal reader of `runner.mjs` leaves out a
  half-written last line; `child.mjs` gets the grace time, a line hook for the log, and a signal end that does not exit at
  once (`child.mjs:6,133-145`); the estimate of `scripts/eval.mjs:27-31` moves into a function of `scripts/eval/` with the
  same output.
- **Must keep:** the options, output and results file of `scripts/eval.mjs`; the result of `pnpm evals:check`. Check:
  the eval test files of How to verify pass unchanged; AC-25.
- **When goals conflict:** no money spent by mistake > no paid child left working > a correct result file > speed.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN `node scripts/release-check.mjs` starts and no refusal applies, THE SYSTEM SHALL print the first lines of the Contract, run part `story`, then part `evals`, and exit 0 with `release check: pass` when both end `pass`. Each child has stdin closed; the script reads nothing from stdin.
- **AC-2:** WHEN part `story` starts, THE SYSTEM SHALL make the temp project with the prepare of the eval runner for `--runner` (git, `generate`, a commit with the switchboard, branch `work`), then run the commands of checks 1 to 5 in it with the texts of `evals/story/sample.json`; the run id of a start is the one run folder it added.
- **AC-3:** WHEN THE SYSTEM runs `agent-stack accept`, it SHALL run it with `--yes`, only in the temp project that this call made, and only as checks 2 and 4; it never runs `accept` in the repository or in another folder.
- **AC-4:** WHEN `agent-stack story` exits 0, THE SYSTEM SHALL run checks 6 to 12, print one check line for each, end the part `pass` only when all 12 are `ok`, and then remove the temp project.
- **AC-5:** WHEN part `story` is `pass`, THE SYSTEM SHALL run `node scripts/eval.mjs --runner --keep --yes` in the repository with no other option, read its `results:` line and that file, and end part `evals` `pass` only when `passed` equals `tries`, `tries` is above 0, and no try has the outcome `error`.
- **AC-6:** WHEN a part starts or ends, and when a paid child starts or ends, THE SYSTEM SHALL write the result file by a temp file in the same folder and a rename; it SHALL append to the log each line it prints and each line of output of each child as it comes, after a line with the command of that child.
- **AC-7:** WHEN it is called on the commit of the result file without `--again`, THE SYSTEM SHALL not run a part that is `pass` and print `<part>: pass on <short commit>, not run again`; it SHALL run from its beginning part `story` when its end is not `pass`, and part `evals` when its end is not `pass` and part `story` is `pass`. When both parts are `pass`, it prints `release check: pass` and exits 0 with no refusal of AC-11 to AC-14 (but a bad option is always refused) and no paid command.
- **AC-8:** WHEN `--again` is given and no refusal applies, THE SYSTEM SHALL print `--again: starting from the beginning`, replace the result file and the log, and run both parts.
- **AC-9:** WHEN no refusal applies and HEAD is not the `commit` of the result file, or that file is missing or cannot be read, THE SYSTEM SHALL print `commit changed (<old> → <new>)`, `no result file` or `result file cannot be read (<reason>)`, then `: starting from the beginning`, replace the result file and the log, and run both parts.
- **AC-10:** WHEN no refusal applies, THE SYSTEM SHALL print the estimate line of the Contract before the first paid command, only for the parts that will run: part `story` at $1.64 with the limit, part `evals` by the function of the eval runner. IF the limit is below $1.64, THEN it SHALL print `warning: the limit $<n> is below the estimate $1.64 of part story` and go on.

### Unhappy path

- **AC-11:** IF `git status --porcelain --untracked-files=all` of the repository lists anything, THEN THE SYSTEM SHALL print `refused: the tree is not clean: <up to 5 paths>` and exit 1 (partner of AC-1). An untracked file under `evals/results/` counts too: with it the eval runner writes `dirty: true`, and `pnpm evals:check` refuses that file.
- **AC-12:** IF `dist/index.js` is missing, or its modification time is before the commit time of HEAD or before the newest modification time of a file under `src/` or of `package.json`, THEN THE SYSTEM SHALL print `refused: the build is missing or older than <what is newer>: run pnpm build` and exit 1 (partner of AC-1).
- **AC-13:** IF `CLAUDECODE`, `AGENT_STACK_OWNER` or `AGENT_STACK_RUN` is set and not empty, THEN THE SYSTEM SHALL print `refused: <name> is set: this shell belongs to Claude Code or to a run; run the command in your own terminal` and exit 1 (partner of AC-1).
- **AC-14:** IF an option is unknown, `--limit-usd` is not a number above 0, the platform is not macOS or Linux, `evals/story/sample.json` lacks a text `spec` or `plan`, `evals/story/fixture/` is missing, or an eval task fails the checks of the eval runner for `--runner`, THEN THE SYSTEM SHALL print one `refused:` line for each reason and exit 1. A bad option is refused first and alone, because the options decide what the call does. For each refusal of AC-11 to AC-14, AC-22 and AC-23 it starts no paid command, leaves the result file as it is, and only appends its lines to the log.
- **AC-15:** IF the prepare fails, a command of checks 1 to 5 exits with another code than 0 or adds not exactly one run folder, or a check is `red`, THEN THE SYSTEM SHALL end part `story` `fail` with the name of the prepare step or check and the reason (for a stop or a refusal, its `stop`, `refused` or `error` line), keep the temp project and write its path, not start part `evals`, and exit 2. A failed prepare makes no paid call (partner of AC-2 and AC-4).
- **AC-16:** IF the known cost of part `story` is at or above the limit, THEN THE SYSTEM SHALL start no further command of the part. While `start spec`, `start plan` or `story` works, it SHALL read the journals of the temp project every 5 seconds, leave out a half-written last line of a journal for that reading, and stop the paid child as in AC-20 at the first reading at or above the limit. It ends the part `fail` with `limit $<limit> reached: $<cost> spent` (`at least $<cost>` with unknown steps), does not start part `evals`, and exits 2. A step's cost is known only when the step ends, so the spend may pass the limit by the cost of one role call (partner of AC-10).
- **AC-17:** IF a try did not pass, a try has the outcome `error`, the eval runner exits with another code than 0, or its results file cannot be read, THEN THE SYSTEM SHALL end part `evals` `fail` with the tries that did not pass (`<task> <n>/<k>`) or the last line it said (the rule of `crashText`, `scripts/eval/common.mjs:26-29`), move a results file that it wrote to `.claude/tmp/release-check/` and write the new path, and exit 2 with `release check: fail` (partner of AC-5).
- **AC-18:** IF part `story` is still at work 30 minutes after its start, THEN THE SYSTEM SHALL stop the paid child as in AC-20, end the part `fail` with `timeout after 30 minutes`, keep the temp project, and exit 2.
- **AC-19:** IF the result file, the log or the lock cannot be written, THEN before the first paid command THE SYSTEM SHALL print `refused: cannot write <path>: <reason>` and exit 1; later it SHALL stop the paid child as in AC-20, end the part `fail` with that line when the result file can still be written, print it, and exit 2.

### Edge cases

- **AC-20:** WHEN the script gets SIGINT, SIGTERM or SIGHUP, THE SYSTEM SHALL send SIGTERM to the paid child, wait up to 30 seconds for its process group to end, then send SIGKILL to that group; end the part `stopped`, keep the temp project and write its path, write the result file, and exit 128 + n. An uncaught error of the script stops the child in the same way, ends the part `fail` with `error: <message>`, and exits 2. This proves that the group of the direct child is gone. The children of the child have their own groups (`src/run/adapters/claude/claude.ts:39`, `src/run/blocks/check/checks.ts:89`, `scripts/eval/child.mjs:97`); they end because the child ends them on SIGTERM.
- **AC-21:** IF a write to the terminal fails (a closed terminal: EIO or EPIPE), THEN THE SYSTEM SHALL go on, and still write the log and the result file.
- **AC-22:** THE SYSTEM SHALL make the lock with the exclusive flag and the pid. IF the lock holds a live pid, THEN it SHALL print `refused: another release check works (pid <n>); if that pid is not a release check (the system reused the number), delete the file <lock> and call the command again` and exit 1; a lock of a dead pid is taken over by a rename to a unique name, a comparison of the renamed text with the text judged dead, and only then a new lock with the exclusive flag; when the texts differ, the call refuses as for a live pid (the way of `src/runner/story-lock.ts:66-87`). The lock is the only sign of a live call; it is removed when the call ends.
- **AC-23:** IF the result file names a `child` whose process group is alive, THEN THE SYSTEM SHALL print `refused: a paid child of an earlier call still works (process group <n>: <command>); end it with kill -TERM -<n>, or, if that group is no such child, delete the file <result file>` and exit 1, so two paid runs never work at once.
- **AC-24:** WHEN a call ends in any way, THE SYSTEM SHALL leave `git status --porcelain --untracked-files=all` of the repository as it was at the start, except the results file of a part `evals` that passed.
- **AC-25:** WHEN `scripts/eval.mjs` picks the eval tasks or `scripts/evals-readme-check.mjs` counts them, THE SYSTEM SHALL not take `evals/story/` for an eval task: both see only the folders of `evals/tasks/`.

## Non-functional requirements

- The checks before the first paid command end in under 10 seconds on the development laptop, with 8 eval tasks.
- The limits: $5.00 by default (AC-16), a reading every 5 seconds (AC-16), 30 minutes for part `story` (AC-18), 30 seconds
  before SIGKILL (AC-20).
- It runs on macOS and Linux with Node 22.13 or later, bash, git and jq (`.claude/bin/trace` needs bash and jq).

## Out of scope

- Building: the script never runs `pnpm build`, as the eval runner never builds.
- A limit for part `evals`: each try has the timeout of the eval runner.
- Judging the eval numbers beyond AC-5: part `evals` passes only when every try passed; the human still compares the cost
  and time with the last results file before quoting them in the README.
- Committing the eval results file and the README line (step 3 of the release order), `pnpm evals:check`, `pnpm preflight`,
  `pnpm audit:release`.
- Going on inside a part: a part that did not pass starts again from its beginning; a repeated part `story` pays again.
- Windows and CI: the script needs the real claude and a human's terminal.

## Open questions

None. Untracked files under `evals/results/` at the start count as dirty (AC-11); the script never leaves one before a
repeat (AC-17).

## Documents

- `CONTRIBUTING.md`, "Release order": step 2 is `pnpm build`, then `node scripts/release-check.mjs` in your own terminal, not in Claude Code; it runs part `story`, then the eval set, and asks nothing; the paths of the result file and the log; exit codes 0, 1, 2 and 128 + n; a second call on the same commit runs only the parts that did not pass, `--again` runs both; `--limit-usd <n>`, default $5.00; part `evals` passes only when every try passed; a human who accepts a result with failed tries moves its file back from `.claude/tmp/release-check/` by hand; the eval results file is still committed in step 3. Section "Evals": `evals/story/` holds the story sample, and the eval runner does not read it.
- `CHANGELOG.md`, entry 0.7.2: a line for `scripts/release-check.mjs`, its two parts and its two options.
- `docs/GLOSSARY.md`: an entry **Release check**; at **Acceptance mark**: the release check writes one with `accept --yes`, only in its own temp project.

## How to verify

```bash
node --check scripts/release-check.mjs
pnpm vitest run tests/eval/release-check.test.ts
pnpm vitest run tests/eval/start.test.ts tests/eval/tasks.test.ts tests/eval/signals.test.ts tests/eval/runner-signals.test.ts tests/eval/runner-prepare.test.ts tests/eval/runner-outcome.test.ts tests/eval/runner-results.test.ts tests/eval/cli.test.ts tests/eval/runner-tasks.test.ts tests/eval/run.test.ts tests/eval/fake-runs.test.ts tests/eval/report.test.ts tests/scripts/evals-readme-check.test.ts
```

Each test is named `relcheck1 AC-<n>: ...`. `tests/eval/` is in the slow group of `vitest.config.ts` already. Live, once, in
the Owner's terminal on the release branch: `pnpm build && node scripts/release-check.mjs`; the result file says `pass` for
both parts.

## Changes
