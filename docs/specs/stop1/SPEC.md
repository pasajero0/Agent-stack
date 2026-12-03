---
stage: stop1
---

# Cleanup of leftover processes, and `run --stop`

> **Status (2026-12-03): partly built — 14 of 34 criteria.** Each criterion starts with its mark: `[built]`, `[moved to watch1]` (watch1 tests cover it under watch1 names) or `[deferred]` (not built; roadmap backlog). See `## Changes`.

## Purpose

Goal (the task, verbatim): "The driver leaves no test process behind, and one command stops a run from anywhere."

After this stage:
- the driver finds and kills every process that a claude call or a check of this run started and that is still
  alive when the call or check ends, also a process that left the process group and has parent PID 1;
- the driver says what it killed, in one line and in the run file, so `run --status` and `run --stats` show how
  often it happens and after which step;
- the driver says at the start of a run when it cannot read the process list (a closed sandbox), so cleanup is
  off and nobody reads that as "nothing was left";
- `agent-stack run --stop [id]` stops a live run from any process that can write one file: another terminal, a
  chat in a sandbox, a phone through a chat.

Why: four times a run left test workers alive after a call or a check ended (docs/defects.md #49 and #61, the
evening of 27/11, and the night of 28/11). On 28/11 six processes `node (vitest 2)` … `node (vitest 7)`, each with
parent PID 1, ran for 45 minutes, and the load average reached 133 on 8 cores. The human had to get up and kill
them by hand.

What exists today:
- `src/run/process-group.ts` kills the process group of the child the driver spawned: on a timeout, on an abort,
  and once when the child has ended (`trackGroup`). `killLiveGroups` runs on SIGINT, SIGTERM, SIGHUP, an uncaught
  error and process `exit` (`src/run/engine/signals.ts`). Its own comment says what it does not reach: a process
  that left the group (its own session). That is the case that keeps happening.
- `callClaude` (`src/run/claude.ts:278`) sets `AGENT_STACK_RUN` on every call. `driverCheck`
  (`src/run/engine/context.ts:134`) sets `AGENT_STACK_RUN` only for `.claude/bin/…` scripts, because the hooks read
  that variable as "this is a driver call" (v04 AC-89). So no variable reaches every child today.
- every wait of the driver (a call, a check, a terminal gate prompt) already ends when `ctx.signal` aborts, and the
  loop then writes the run and prints the interrupted lines (v04 AC-51, AC-74).

**Where cleanup works.** Cleanup needs a process list that shows other processes' environment. The driver started
from a terminal outside any sandbox has it. A driver started inside a closed sandbox does not: there cleanup is
off, and the driver says so at the start (AC-17). This includes `/drive` when the operator chat's Bash runs in the
OS sandbox (0.5.2). So the goal holds for a driver started from a terminal, as the roadmap already requires
(`.claude/tmp/roadmap-plan.md:668`: "the driver runs outside the sandbox, from Leonid's terminal"). `run --stop`
works in both places.

Not proven: why the workers leave the group (one guess: claude runs a role's Bash commands in a group of their own).
Not checked on a machine while writing this spec (taken from the man pages): that `ps -E` on macOS shows the
environment of another process of the same user, and that `/proc/<pid>/environ` on Linux can be read for a process
of the same user. Both give the environment the process started with. Also not checked: whether `ps` works inside
Claude Code's own Bash sandbox, where the implement role runs `pnpm test`. The mark check (AC-17) and the live
check (How to verify) check these on the real machine.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, a program, holds cleanup and stop; a role is never asked to clean up |

Leonid decided these in the grill (2026-11-29):
- **A new variable is the run mark.** `AGENT_STACK_OWNER` goes to every child: each claude call, each check, and
  so everything they start. `AGENT_STACK_RUN` stays as it is (calls and `.claude/bin/` scripts only), so the
  project's own tests do not pass as a driver call. Cleanup looks for the mark in the process list: on macOS with
  `ps -E -ww`, on Linux in `/proc/<pid>/environ`. The driver itself does not carry its own mark, so cleanup
  cannot kill it.
- **One mark per run, not per call.** Calls and checks run one at a time. So after a call ends, any live process
  with this run's mark is left over. The step it was left after comes from the driver's state (`run.next`).
- **No second sign.** If the mark does not reach a process (an env cleared by claude, a start with `env -i`),
  cleanup does not see it. There is no fallback by name or folder: that could kill a vitest of the human. The live
  check in How to verify tests this with a real claude call. If the mark does not arrive, that is a finding: record
  it and stop the work, do not work around it.
- **A closed process list does not stop the run.** One clear line at the start, a field in `run.json`, a count in
  `--stats`. No flag to refuse a run; that belongs to the task "sleep and load", with the load guard.
- **The stop mark is a file**, `.claude/tmp/runs/<id>/STOP`. The driver looks for it every 2 seconds and between
  steps. The run ends as an ordinary interrupted run, as after SIGTERM: status `running` with no live driver, the
  reason `stop` in the run file. `--resume` removes the file. No new status. If the run is not live, `run --stop`
  writes nothing and says "not running".

Added by this spec (for the human to confirm):
- **The mark holds the driver's pid too: `<run id>:<driver pid>`** (a **mark token**). The grill said "the run
  id". The pid is needed because engine tests run many drivers at once with the same fixed run id (the fixture
  clock gives the same ids in every vitest worker, `tests/run/engine-fixture.ts:92-98`); with the id alone, one
  test's cleanup would kill another test's processes. A token still marks one run; the pid only tells one driver
  process from another. The pid is always `process.pid`, never `EngineOptions.pid` (tests set that to a dead pid
  for the lock). After a call, cleanup kills only this driver's own token. At `--resume`, it kills the tokens of
  this run whose driver pid is no longer alive.
- **The mark keeps the marks it inherits.** When the driver itself runs inside a marked process (a check runs
  `pnpm test`, and a test starts a driver), it adds its token after the inherited ones. So the outer driver still
  finds what a test leaks. Without this, the inner driver would replace the outer mark, and a leak of the 28/11
  kind would become invisible again. Tokens are joined by `,`, so the value has no space and its end is clear in
  `ps -E` output.
- **The stop watch runs the whole time the driver drives**, not only during a call or a check. So a terminal gate
  prompt stops too (its wait already ends on the abort). This is a superset of the grill answer.
- **The driver checks the list once per process, at the start of a run or a resume** (the mark check): it starts
  `sleep 30` with a test token and looks for it. A list that can be read but does not show the environment then
  counts as closed too.
- **A process is named by its program and its process title only**: the base name of the first word of the
  command line, plus a title in brackets right after it (`node (vitest 2)`, `sleep`), at most 60 characters. No
  other arguments and no environment, so a secret passed as an ordinary argument (`--token=…`) does not reach the
  output or the run file. One case is left: an argument in brackets right after the program (Out of scope).
- **A process the group kill already reached is killed again but not counted** (same process group as the call or
  check that just ended), and a zombie is skipped. So the counts measure only what left the group.
- **`run --stop` on a run that is not live exits 1**, as `--cancel` does on a run it cannot cancel. `--stop` with
  `--stage`, `--answer`, `--json` or `--cell` is refused with a new message; today `--resume --stage x` ignores
  `--stage`, and that stays.
- **Test helpers pass a fake process list by default.** `repo().opts()` in `tests/run/engine-fixture.ts` gives the
  engine a new fake on each call: it sees nothing and passes the mark check. The `cli` helper of
  `tests/run/e2e.test.ts` passes that fake on through `RunIo.processes`. Without them, every engine test would run
  `ps` after every call and check, and inside a closed sandbox would print the cleanup-off line. This changes two
  helpers, not how tests are written and not the vitest config. Only the real-process tests use the real list.
- **The real-process tests fail where the list is closed; they are not skipped.** When `realProcesses.markCheck()`
  gives a reason, each of them fails with `the process list is closed here (<reason>): run this test outside the
  sandbox`. A skip is blocked by cheat-guard (`it.skipIf` matches its pattern), and a test that passes without
  proving the criterion would hide the defect this stage closes.

Leonid decided this after the spec review (2026-11-29):
- **The real-process tests have their own command, `pnpm test:procs`.** It runs a third vitest project, `procs`.
  `pnpm test` (`test:fast` and `test:slow`) does not run it, so a closed process list does not make `pnpm test`
  red. In `pnpm test:procs` the real-process tests still fail, not skip, when the list is closed. The CI workflow
  runs `pnpm test:procs`. The verify of each task that owns AC-2, AC-3, AC-4, AC-5 or AC-14 runs it. The vitest
  config changes for this one thing only.
- **`--stats --json` rises to version 3**, because its shape grows (stats1 rule: "a later change to this shape
  raises version"). AC-33 edits the merged specs stats1 and v04.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, run, run file, step, role, live run,
driver call, operator chat, OS sandbox, run stats, run mark, leftover process, cleanup, stop mark.

- **Run mark** — as in the glossary (added in this change): the variable `AGENT_STACK_OWNER` that the driver puts
  into the environment of every call and check; its children inherit it.
- **Leftover process** — as in the glossary (added in this change): a process that holds a mark token of this run
  and is alive after the call or the check that started it has ended, or after the driver that started it died.
- **Cleanup** — as in the glossary (added in this change): the second step after the group kill: the driver reads
  the process list and kills every leftover process.
- **Stop mark** — as in the glossary (added in this change): the file `.claude/tmp/runs/<id>/STOP`; a live driver
  that sees it stops the run as interrupted.
- **Mark token** (local): one entry of the run mark, `<run id>:<driver pid>`, for example `r-20261128-031500:4242`.
- **Own token** (local): the mark token of this driver process: this run's id and `process.pid`.
- **Mark check** (local): the test at the start of a run or a resume: a `sleep 30` with the token
  `check:<driver pid>` must show in a scan. Not a *probe* of the glossary (that tries a forbidden action).
- **Cleanup off** (local): the state of one process io that cannot read the process list; the driver scans
  nothing through it, and the run file holds `cleanupOff` with the reason.
- **Group kill** (local): step one, today's code: SIGKILL to the process group of the child the driver spawned
  (`killGroup`, `trackGroup`, `killLiveGroups` in `src/run/process-group.ts`).
- **Cleanup record** (local): one entry of `run.cleanups`: when, after which step, what was found and killed.
- **Scan** (local): one read of the process list that returns the processes whose run mark holds a given token.
- **When** (local): the field of a cleanup record that says which end ran cleanup: `call`, `check`, `end`
  (the driver ends) or `resume` (the start of `--resume`).
- **Stop watch** (local): the timer of a driving process that looks for the stop mark every 2 seconds.
- **Stop reason** (local): `interruptedBy: "stop"` in the run file: the stop mark interrupted this run.
- **Process io** (local): the object the engine reads the process list and kills through (`EngineOptions.processes`);
  the real one by default, a fake in tests.
- **Closed process list** (local): a process list that `read()` cannot give, or that does not show the environment
  (the mark check fails); for example, macOS `ps` in a closed sandbox fails with `sysmon request failed`.
- **Stop signal** (local): the second `AbortController` of `drive`; the stop watch aborts it when it sees the stop
  mark, and `ctx.signal` follows it.
- **Real-process test** (local): a test that uses `realProcesses` and real child processes (AC-2 to AC-5, AC-14).
  It lives in the vitest project `procs` and runs only with `pnpm test:procs`, not with `pnpm test`.
- **Live check** (local): the manual check in How to verify with a real claude call, which shows whether the run
  mark reaches what a role's Bash command starts.

## Model and state transitions

No new status and no new step. Cleanup is not a step: it runs inside the step whose call or check ended.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| a call or a check runs | it ends in any way | group kill, then cleanup; the step goes on with the same result | AC-2, AC-3 |
| a run starts or resumes | the mark check fails | cleanup off for this process; the run goes on | AC-17 |
| `running`, driver live | `run --stop` | the stop mark exists; nothing else changes | AC-8 |
| `running`, driver live | the stop watch sees the stop mark | `running` with no live driver (interrupted), stop reason set, exit 1 | AC-9, AC-10, AC-11 |
| `running`, driver live | the stop mark appears while the last step moves the run to `finished`, `cancelled` or `waiting` | that end, as today; no stop reason; the stop mark stays | AC-29 |
| `waiting`, interrupted, `finished`, `cancelled`, or no lock | `run --stop` | unchanged; no file; exit 1 | AC-19 |
| interrupted, or waiting | `--resume` | stop mark and stop reason removed, mark check, cleanup of `resume`, then the step | AC-5, AC-12 |

## Contract

**CLI** (added to the list in README and in v04 "CLI"):

```text
agent-stack run --stop [<run id>]                      stop a live run; the driver sees it within 5 seconds (default: the locked one)
```

- `--stop` is one more action. The one-action message becomes
  `Use one of --resume, --status, --cancel, --watch, --stop or --stats.`
- With a mode: `--resume, --status, --cancel, --watch and --stop take a run id, not a mode ("<mode>").`
- With `--stage`, `--answer`, `--json` or `--cell`: `--stop takes only a run id: no --stage, --answer, --json or --cell.`
  `src/commands/run.ts` checks this right after the one-action check, before the other refusals.
- commander: `.option("--stop [id]", "stop a live run; the driver sees it within 5 seconds (default: the locked one)")`.

**The run mark.**
- A mark token matches `^r-[0-9]{8}-[0-9]{6}:[1-9][0-9]*$`.
- The value of `AGENT_STACK_OWNER` that the driver gives a child: the parts of the driver's own inherited
  `AGENT_STACK_OWNER` (split on `,`) that match the token form, in their order, then the own token; joined by `,`.
  Parts that do not match are dropped. When this gives more than 8 tokens, the first ones are dropped so that 8
  remain, the own token last.
- `callClaude` gets the value in a new field `CallIo.owner: string` and sets it next to `AGENT_STACK_RUN`.
  `driverCheck` sets it on every check; `AGENT_STACK_RUN` stays as today (only `.claude/bin/…` commands).
- A process holds a token when its environment has the entry `AGENT_STACK_OWNER=<value>` and one of the
  `,`-separated parts of `<value>` equals the token exactly.

**Process io** (`src/run/leftovers.ts`; every call synchronous, so a process `exit` handler can use it):

```ts
export interface ProcEntry { pid: number; ppid: number; pgid: number; zombie: boolean; ageSec: number | null; name: string; owner: string | null }
export interface ProcessIo {
  /** The processes of the list, or the reason the list cannot be read. */
  read(): ProcEntry[] | { error: string };
  /** SIGKILL to one pid; throws as process.kill does. */
  kill(pid: number): void;
  /** null when a marked test process shows in `read()`, else the reason. */
  markCheck(): string | null;
}
export const realProcesses: ProcessIo;
```

- `EngineOptions` gains `processes?: ProcessIo`, and `RunIo` (`src/commands/run.ts`) gains the same field, passed
  on to the engine; `drive` uses `realProcesses` when it is not given. There is no environment variable for this:
  a child could set one and turn cleanup off.
- The mark-check answer and the cleanup-off state are kept per `ProcessIo` object (a `WeakMap`), for the life of
  the process. So a fake in one test never turns cleanup off for another test, and the real check runs once per
  process. Once an io is in the cleanup-off state (from the mark check or from a later `read()` error, AC-18), the
  mark check on that io gives the stored reason for the life of the process; it never passes again.
- `owner` is the value of `AGENT_STACK_OWNER` in the process's environment, or null.
- `name`: the command line without the environment, matched by `^(\S+)( \([^)]{1,40}\))?`; the first group cut to
  its base name, then the bracket part if any; the whole at most 60 characters; each control character as `?`.
  `node (vitest 2)` stays `node (vitest 2)`; `/bin/sleep 300` becomes `sleep`; `node /x/vitest.mjs --token=abc`
  becomes `node`.
- **One time limit per read.** One `read()` has 10 s in all, on every platform: each `ps` it runs gets the time
  that is left of those 10 s as its limit. When no time is left, the read gives `ps timed out after 10 s`.
- **macOS** (`realProcesses.read`): `/bin/ps -A -ww -E -o pid=,ppid=,pgid=,state=,etime=,command=` and
  `/bin/ps -A -ww -o pid=,command=`, each with a 64 MiB output buffer. For each pid, take the
  command field (the text after the leading fields) of both outputs. When the first command field starts with the
  second, the environment part is the rest of the first. When it does not (the process changed between the two
  reads), or the pid is in the first output only, `owner` is null. `owner` is the run of non-space characters after
  `AGENT_STACK_OWNER=` where that text starts the environment part or follows a space. `zombie` when `state` starts
  with `Z`.
- macOS reasons: `ps` that cannot start gives `ps not found`; a run past 10 s gives `ps timed out after 10 s`;
  output past the buffer gives `ps output is larger than 64 MiB`; any other non-zero exit gives
  `ps failed: <first line of its stderr, at most 120 characters>`. In a closed sandbox that reason starts with
  `ps failed: sysmon request failed`.
- **Linux**: every numeric folder of `/proc`: `environ` (NUL-separated), `cmdline` (NUL becomes a space), `stat`
  (state, ppid, pgrp: the fields after the last `)`, because the name before it may hold spaces and `)`). Age
  comes from `ps -A -o pid=,etime=` (by `PATH`, within the read's 10 s); when `ps` is missing or fails, or a pid is not in its
  output, `ageSec` is null and cleanup stays on. A file that cannot be read (EACCES, ENOENT: another user, or the
  process ended) gives that pid `owner` null. `/proc` that cannot be listed gives `/proc cannot be read`.
- **Other platforms**: `read()` gives `platform <name> is not supported`.
- `ageSec` comes from `etime` `[[dd-]hh:]mm:ss`, or null.
- `realProcesses.markCheck`: start `/bin/sleep 30` with `AGENT_STACK_OWNER=check:<driver pid>`, call `read()`, look
  for that exact `owner`, and SIGKILL the sleep in a `finally`. A sleep that cannot start gives
  `sleep could not start: <message>`; a `read()` error gives its reason; no match gives
  `the run mark is not visible in the process list`.

**Scan and cleanup.**
- A scan reads the list once and keeps the entries that hold the match, are not zombies, and are not pid 1, the
  driver's own pid, or an ancestor of the driver (by the ppid chain from `process.pid` in the same read).
- `cleanup(match, when, group?)` scans, sends SIGKILL to each entry, and scans again, at most 3 scans; it stops at
  the first scan that finds no new pid. An entry whose `pgid` equals `group` (the group step one just killed) gets
  SIGKILL but is not counted. A `kill` error other than ESRCH counts the pid as failed.
- After a call: in `callOnce` (`src/run/engine/call.ts`), after `callClaude` returns, before its outcome is used.
  The match is the own token; when `call`; group: the call's child pid, from a new field `pid?: number` of every
  `CallOutcome` (absent when no child was spawned, such as the no-token refusal; then no group is passed).
- After a check: in `driverCheck`, after `runCheck` resolves, before its result is returned. Own token; when
  `check`; group: the check's child pid (`CheckRun` gains `pid?: number`, kept out of the run file).
- The driver ends: when `runLoop` returns or throws (in `drive`, `src/run/engine/index.ts`), on SIGINT, SIGTERM and
  SIGHUP after `killLiveGroups`, and on `uncaughtExceptionMonitor` and process `exit`. Own token; when `end`.
  `drive`'s own end path adds its record and writes the run file again (`runLoop` has already written it).
  `drive` registers `{ projectDir, run, processes }` while it runs and removes it in its `finally`. The signal,
  uncaught and `exit` paths scan only when a run is registered (so `--watch`, which also installs the handlers,
  scans nothing); they add the record to that run, write it with `writeRun`, print the Contract's line to stderr,
  and append the same line to `progress.log` (synchronous append; an error there is ignored).
- At `--resume`: see "Stop mark" for the order. The match is every token `<this run id>:<P>` with P not
  `process.pid` and `pidAlive(P)` false; when `resume`; no group.
- The group kill stays the first step and does not change.
- While cleanup is off, no scan runs; the group kill still runs.

**The line** (printed by `ctx.out` and written to `progress.log`), only when a cleanup counted at least one process:

```text
Cleanup after <step> (<when>): killed <k> leftover process<es> of this run: <name> (<age>), … [and <m> more][; could not kill <f>]
```

- `<k>` is `count − failed`; with k = 0 the text is `killed 0 leftover processes of this run` and the names still
  follow.
- `<step>` is `run.next` at that moment (`checks:T3`, `implement:T4`, `base-check`, `gate:accept`).
- At most 5 names, in pid order; `<age>` is `clock(ageSec)` of `src/run/engine/timing.ts` (`m:ss`), or `?` for
  null. `and <m> more` only when more than 5 were counted. `; could not kill <f>` only when f > 0.
- Example: `Cleanup after checks:T3 (check): killed 6 leftover processes of this run: node (vitest 2) (45:02),
  node (vitest 3) (45:02), node (vitest 4) (45:01), node (vitest 5) (45:01), node (vitest 6) (45:01) and 1 more`.
- A cleanup that counts nothing prints nothing and writes no record.

**Run file** (new optional fields; `src/run/types.ts` and the check in `src/run/run-file.ts`):

| Field | Type | Rule |
| --- | --- | --- |
| `cleanups` | `CleanupRecord[]` | optional in `RunFile` (`cleanups?:`); readers treat a missing field as `[]`; the driver adds the field with the first record |
| `cleanupOff` | string | optional, non-empty; the reason cleanup went off in the last driver process of this run (at its start or resume, or at a later `read()` error, AC-18); removed when the mark check passes. On purpose it tells the state of the last driver process, not the history: `--stats` `cleanup off: <m> runs` counts runs whose last start had cleanup off |
| `interruptedBy` | `"stop"` | optional; the stop reason; removed by `--resume` |

`CleanupRecord`: `{ at: string (ISO time), step: Next, when: "call" | "check" | "end" | "resume", count: number
(integer ≥ 1, all counted), failed: number (integer, 0 ≤ failed ≤ count), killed: { name: string, ageSec: number |
null }[] (at most 20, the first 20 by pid) }`. A bad value refuses the run file with `run.json is malformed: <field>`
(`cleanups`, `cleanupOff`, `interruptedBy`), as every other field.

**Cleanup off.**
- At every run start (`run quick`, `run task`) and every `--resume`, after the lock is taken: the mark check. Its
  answer is kept per `ProcessIo` object for the life of the process, so the real check runs once per process.
- When it gives a reason, the driver prints, at that start:

  ```text
  Cleanup is off: the driver cannot read the process list here (<reason>). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.
  ```

  sets `run.cleanupOff` to the reason, writes the run file, and goes on. When the check passes, `cleanupOff` is
  removed.
- A `read()` error later in a run sets cleanup off for this process io, prints the same line once, and sets
  `cleanupOff`. The step goes on with its result.

**Stop mark** (a new module `src/run/engine/stop-mark.ts`).
- `run --stop [id]`: the id is the given one or the lock's. It writes the stop mark only when the lock names this
  run, the run's status is `running`, and `pidAlive(lock.pid)`. The file holds one line: the ISO time.
- The write never follows a link. `run --stop` first looks at the path with `lstat`: when something is there that
  is not a regular file (a symlink, also a dangling one, or a folder), it refuses (AC-34). When a regular file is
  there, it removes it. Then it creates the file with the flag `wx` (fails when the path exists again). The driver
  looks for the stop mark with `lstat`: a regular file or a symlink (also a dangling one) counts as a stop mark; a
  folder or anything else does not. `--resume` removes the path with `rmSync(path, { force: true })` only when
  `lstat` shows a stop mark (a file or a symlink); that removes a symlink itself, never its target. A folder stays. A role's Bash command can
  write the stop mark too (`touch …/STOP`); that is accepted, because a stop only interrupts the run and the human
  continues it with `--resume`.
- On success:

  ```text
  Stop mark written for run <id> (driver pid <pid>). The driver sees it within 5 seconds and stops; continue later with: <cmd> run --resume <id>
  ```

  exit 0.
- Not written, exit 1, with these lines:
  - no lock (or an unreadable, stale or orphan lock) and no id: `No run to stop: no run holds the lock.`;
  - a bad id: the `runDir` refusal of today (`Bad run id …`); a missing run: `Run <id> not found: …`; a malformed
    run file: `run.json is malformed: <field>` (today's texts);
  - the write fails (EACCES, the path came back between the remove and the create, or the run folder was removed
    after the check): `Could not write the stop mark <path>: <message>.`;
  - the path holds something that is not a regular file:
    `Could not write the stop mark <path>: it exists and is not a regular file. Remove it by hand.`;
  - otherwise: `Run <id> is not running (<state>); nothing to stop, no stop mark was written.` where `<state>` is
    `waiting at <next>`, `interrupted at <next>`, `finished` or `cancelled`. A run that is `running` but is not the
    locked one, or whose driver pid is dead, says `interrupted at <next>`.
- The stop watch: `drive` starts a 2 s interval (`unref`) and stops it in its `finally`. `ctx.signal` aborts when
  the signal `drive` got aborts or when the stop signal aborts; they are joined by a listener on a new
  `AbortController` (not `AbortSignal.any`: `engines` allows Node 18). The loop also looks for the stop mark at the
  top of each step, before `ctx.signal.aborted`. When the mark is found, the driver prints
  `Stop mark found: stopping run <id> at <next>.` once, then aborts the stop signal. From there the path is the
  interrupted path of today: the call or check is killed, cleanup runs, the loop writes the run and prints the
  three interrupted lines, exit 1.
- A scan blocks the event loop (synchronous; one `read()` may take up to 10 s, one cleanup up to 3 scans). So the
  5-second promise holds while no scan runs. After each cleanup of `call`, `check` or `resume`, and after the mark
  check, the driver looks for the stop mark once more at once. It does not look after the cleanup of `end`.
- The stop reason: the loop's `Interrupted` path sets `run.interruptedBy = "stop"` when the stop signal is aborted,
  before it writes the run. No other path sets it. When the step that is ending moves the run to `finished`,
  `cancelled` or `waiting` first, the run ends that way, as today, with its exit code; the stop mark stays in the
  folder. The `Stop mark found` line is printed when the mark is seen, so it is printed in this case too.
- `--resume`, inside the `before` hook, in this order: take the lock; remove the stop mark (`force`) and
  `interruptedBy`; the mark check (and the cleanup-off line); the resume cleanup, when cleanup is on; then the
  first step.

**`--status`** (text): after the head line, when set:
- the head line's `(interrupted)` becomes `(interrupted by run --stop)` when `interruptedBy` is `"stop"`;
- `Cleanup: off — <cleanupOff>`;
- `Leftovers: <n> process<es> in <c> cleanup<s>; last after <step> (<when>)`, where n is the sum of `count`.

`--status --json`: the `run` object gains `cleanupOff` (string or null), `interruptedBy` (`"stop"` or null) and
`leftovers` (`{ cleanups, processes }`).

**`--stats`** (text): one more totals line after `permission denials:`:

```text
  leftovers: <p> processes in <c> cleanups (<kind> <n> · …) · cleanup off: <m> runs
```

- `<kind>` is the `StepKind` (`src/run/engine/transitions.ts:8`) of the record's `step`: for `implement`, `checks`,
  `review` and `commit` the part before `:<task>` (`checks:T3` → `checks`); every other `Next` value is its own
  kind (`gate:accept` → `gate:accept`, `base-check` → `base-check`). With its sum of `count`; kinds sorted by name; only kinds with n > 0. With
  p = 0 the bracket is left out: `  leftovers: 0 processes in 0 cleanups · cleanup off: 0 runs`.
- `<m>` counts runs whose run file has `cleanupOff`. `1 run`, `1 process`, `1 cleanup` in the singular.

`--stats --json`, `version: 3`: each run gains `leftovers: { cleanups, processes, byStep: { <kind>: n } }` and
`cleanupOff` (string or null); `totals` gains the same `leftovers` and `runsCleanupOff`.

**Docs.**
- README.md: the `run --stop` line in the run command list; a short part "If the machine gets slow" next to
  "Limits": what cleanup does and the line it prints; `run --stop`; `touch .claude/tmp/runs/<id>/STOP` when not
  even the command runs; the cleanup-off line, why it comes (a closed sandbox, also `/drive` in the sandbox), and to
  start the driver from a terminal; that a driver killed with SIGKILL cleans up only at the next `--resume`.
- docs/GLOSSARY.md: Run mark, Leftover process, Cleanup, Stop mark (added with this spec).
- CODEMAP.md: `src/run/leftovers.ts` (process io, scan, cleanup) in the `src/run/` row; `stop-mark.ts` in the
  `src/run/engine/` row.
- The top comment of `src/run/process-group.ts`: the group kill is step one; step two is cleanup in
  `leftovers.ts`, which reaches a process that left the group when it holds the run mark; still not covered: a
  process without the mark, and a driver killed with SIGKILL until the next `--resume`.
- `templates/claude/skills/drive/SKILL.md`: when the human says stop, the operator chat runs `<cmd> run --stop`,
  waits for the background driver to exit, and reports; `--resume` goes on later. It never kills processes itself.
  When the driver prints `Cleanup is off`, the chat tells the human in one line and suggests starting the driver
  from a terminal for long runs.
- CHANGELOG.md, section `## 0.6.0 — unreleased`: cleanup of leftover processes, the cleanup-off line, `run --stop`,
  the stats `version: 3`.
- docs/defects.md: a new row 63, 28/11: the group kill did not reach six vitest workers (`node (vitest 2)` …
  `node (vitest 7)`, parent PID 1, 45 minutes, load 133 on 8 cores; the human killed them by hand); found by
  `human`; class `design (driver)`; cause `child-processes-outlive-call`; closed by `0.6.0 (stop1): cleanup by run
  mark`; test `tests/run/engine-leftovers.test.ts`. The "Closed by" cells of #49 and #61 get `; 0.6.0 (stop1): cleanup by
  run mark reaches a process outside the group`.

## Constraints

- **Must not:** add a dependency, a new status, a new step, a new gate, or source files other than
  `src/run/leftovers.ts` and `src/run/engine/stop-mark.ts`. Check: review of `package.json` and `src/`.
- **Must not:** kill a process by name, by folder, or by any sign other than the own token (or, at `--resume`, a
  token of this run with a dead driver pid). Check: AC-14 test; review of `leftovers.ts`.
- **Must not:** read an environment variable to pick or turn off the process io. Check: review of `leftovers.ts`.
- **Must not:** give `AGENT_STACK_RUN` to more children than today. Check: the existing AC-89 tests stay green; AC-1.
- **Must not:** write a command line's arguments or a process's environment to the output or the run file; only
  the `name` of the Contract. Check: AC-6 test.
- **Must not:** change the version in `package.json`, the vitest config (except the project `procs` below), or how
  tests are written; and nothing for other models. The helper changes are the fake process io in `repo().opts()` and its pass-through in the `cli`
  helper of `tests/run/e2e.test.ts`; the new test files are `tests/run/engine-leftovers.test.ts` (every
  real-process test, AC-2 to AC-5 and AC-14), the unit tests of the scan and the stop mark, and a new test driver
  `tests/run/driver-stop.mjs` (AC-4). Check: review of the diff.
- **The one change to the vitest config:** a third project `procs` (`pool: "forks"`) whose `include` is
  `tests/run/engine-leftovers.test.ts`; the `fast` and `slow` projects exclude that file (today `slow` takes it by
  the `engine-*` glob). `package.json` gains the script `"test:procs": "vitest run --project procs"`; the script
  `test` stays `pnpm test:fast && pnpm test:slow`. `.github/workflows/ci.yml` gains the step `pnpm test:procs`
  after `pnpm test:slow`. Nothing else in the vitest config changes. Check: review of the diff; `pnpm test` runs no
  test of `engine-leftovers.test.ts`, and `pnpm test:procs` runs all of them.
- **Task verify:** the plan gives `pnpm test:procs` to the verify of every task that owns AC-2, AC-3, AC-4, AC-5 or
  AC-14. Check: review of `tasks.json`.
- **Must keep:** the group kill as the first step, unchanged (`trackGroup`, `killLiveGroups`). Check: the existing
  `tests/run/process-group.test.ts` stays green unchanged.
- **Must keep:** an old run file loads and goes on (no `cleanups`, `cleanupOff`, `interruptedBy`). Check: AC-21.
- **Must keep:** the existing tests green. What changes in them: the stats JSON `version` assertions (2 → 3) and the
  pinned totals block of `--stats` (one more line); the "Use one of …" and "take a run id" messages. No other
  assertion may be weakened. Check: `pnpm test`; review of the test diff.
- **Tests:**
  - each new test that starts a process, or whose command or fake claude starts one, has that command write the
    pid to a file; the test reads the pids and kills them in `afterEach`, so a red test leaves nothing behind;
  - no new test waits on a limit shorter than 30 s: waits are polls up to 30 s that end as soon as the condition
    holds, and each such test passes its own vitest timeout of at least 60 s (as `tests/run/e2e.test.ts` does);
  - the real-process tests (AC-2 to AC-5, AC-14) use `realProcesses`; every other new test uses a fake process io;
  - when `realProcesses.markCheck()` gives a reason, each real-process test fails with
    `the process list is closed here (<reason>): run this test outside the sandbox`; no skip; this holds in
    `pnpm test:procs`, the only command that runs them;
  - Check: review of the test diff.
- **When goals conflict:** never kill a process the run did not start > find every leftover > speed of the scan.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** `[built]` WHEN the driver starts a claude call or a check, THE SYSTEM SHALL put `AGENT_STACK_OWNER` into its
  environment with the Contract's value: the valid inherited tokens, then the own token, joined by `,`. A check
  `printf %s "$AGENT_STACK_OWNER" > <file>`, and a fake claude whose script `exec` runs the same command, SHALL
  each write a value whose last part is the own token (`fake-claude.mjs` does not change). `AGENT_STACK_RUN` SHALL stay as today: set for every call, set for a check only when it starts with
  `.claude/bin/`.
- **AC-2:** `[moved to watch1]` WHEN a claude call ends in any way (ok, timeout, abort, error), THE SYSTEM SHALL kill its group first,
  then run cleanup with the own token and when `call`, before the outcome reaches the step. With `realProcesses`, a
  fake claude whose script starts `sleep 300` in its own session (a detached node child; its pid written to a file)
  and ends: that sleep SHALL be dead when the step goes on, and `run.cleanups` SHALL hold one record with
  `when: "call"`, the step, `count` 1 and a `killed` entry named `sleep`.
- **AC-3:** `[moved to watch1]` WHEN a check ends in any way (green, red, timeout, abort), THE SYSTEM SHALL kill its group first, then
  run cleanup with the own token and when `check`. The orphan test, with `realProcesses`: a check runs a command
  that starts `sleep 300` in its own session (a detached node child, outside the check's group), writes its pid to
  a file and exits. After the check, that sleep SHALL be dead, the run file SHALL hold the record
  (`when: "check"`, the step, `count` 1, a `killed` entry named `sleep`), and the output SHALL hold the Contract's
  line. The test does not check the parent pid (on Linux a subreaper can adopt the orphan instead of PID 1). A
  second case, the shape of the 28/11 leak: the detached child is a node process that sets
  `process.title = "node (vitest 9)"` and waits; it SHALL be dead after the check and recorded with the name
  `node (vitest 9)`.
- **AC-4:** `[signal part moved to watch1; the rest deferred]` WHEN the driver ends (the loop returns or throws, SIGINT, SIGTERM, SIGHUP, an uncaught error, process
  `exit`), THE SYSTEM SHALL run cleanup with the own token and when `end`, after `killLiveGroups`. A new test driver
  `tests/run/driver-stop.mjs` runs `startRun` (quick mode, with `realProcesses`) in a temp repo whose test command
  starts a detached process in its own session, writes its pid to a file and waits. When the test sends SIGTERM
  during that check, the detached process SHALL be dead within 30 s.
- **AC-5:** `[deferred]` WHEN `--resume` starts, THE SYSTEM SHALL, in the Contract's order and before the first step, kill every
  process that holds a token `<this run id>:<P>` whose driver pid P is not alive, and record it with when `resume`.
  Test: a `sleep 300` started with `AGENT_STACK_OWNER=<id>:<a dead pid>` for an interrupted run SHALL be dead before
  the first call of the resumed run, and the record SHALL say `resume`.
- **AC-6:** `[built]` WHEN a cleanup counts at least one process, THE SYSTEM SHALL print the Contract's line once and add one
  cleanup record, with at most 5 names in the line and at most 20 `killed` entries in the record. Each name SHALL be
  the Contract's `name`: with a fake process io, a process with the command line `node /x/vitest.mjs --token=abc`
  SHALL show as `node`, and `node (vitest 2)` as `node (vitest 2)`; `abc` SHALL appear neither in the output nor in
  `run.json`. WHEN it counts none, THE SYSTEM SHALL print nothing and add no record.
- **AC-7:** `[deferred]` WHEN a run has cleanup records or `cleanupOff`, THE SYSTEM SHALL show them in `run --status` (the
  `Leftovers:` and `Cleanup: off` lines, and the JSON fields) and in `run --stats` (the `leftovers:` totals line by
  step kind, and the JSON `version: 3` fields), as the Contract says.
- **AC-8:** `[deferred]` WHEN `run --stop [id]` names the locked run, the run is `running` and its driver pid is alive, THE
  SYSTEM SHALL write `.claude/tmp/runs/<id>/STOP`, print the Contract's line, and exit 0. It SHALL change nothing
  else: not the run file, not the lock, no signal.
- **AC-9:** `[deferred]` WHEN the stop mark appears while a claude call runs, THE SYSTEM SHALL see it within 5 seconds, print
  `Stop mark found: stopping run <id> at <next>.`, kill the call, run cleanup, write the run with status `running`
  and `interruptedBy: "stop"`, keep the lock, print the interrupted lines, and exit 1. Test: a fake claude that
  sleeps (its pid written to a file); the test runs `run --stop` and polls up to 30 s for the exit. The tests of
  AC-9, AC-10, AC-11 and AC-28 start the driver with `opts({ pid: process.pid })`, so the lock names a live pid
  (the default `DEAD_PID` would make `run --stop` say `interrupted at …`).
- **AC-10:** `[deferred]` WHEN the stop mark appears while a check runs, THE SYSTEM SHALL end the run as in AC-9; the check SHALL
  count as aborted, not red, and no attempt SHALL be counted.
- **AC-11:** `[deferred]` WHEN the stop mark appears between steps or while a terminal gate prompt waits, THE SYSTEM SHALL start
  no further step and end the run as in AC-9.
- **AC-12:** `[deferred]` WHEN `--resume` continues a run, THE SYSTEM SHALL remove the stop mark and `interruptedBy` before the
  first step, so the resumed run is not stopped by the old mark; `run --status` SHALL then show no
  `interrupted by run --stop`.

### Unhappy path

- **AC-13:** `[built]` IF a run file holds a bad `cleanups` item (a missing or wrong-typed field, `count` 0, `failed` above
  `count`, `when` not one of the four, more than 20 `killed`), a `cleanupOff` that is not a non-empty string, or an
  `interruptedBy` other than `"stop"`, THEN THE SYSTEM SHALL refuse it with `run.json is malformed: <field>`
  (partner of AC-6, AC-9).
- **AC-14:** `[moved to watch1]` IF a process holds no token that the cleanup matches (the own token; at `--resume`, a token of this run
  whose driver pid is dead), THEN cleanup SHALL leave it alive (partner of AC-2, AC-3, AC-5). The
  same-name test, with `realProcesses`: during the AC-3 check, the test also starts `sleep 300` with no run mark,
  and another `sleep 300` with `AGENT_STACK_OWNER=r-20200101-000000:<live pid>` (another run). After the check both
  SHALL be alive; the test kills them. At `--resume`, a `sleep 300` with `<this run id>:<a live pid>` SHALL stay
  alive.
- **AC-15:** `[built]` IF an entry of the list is pid 1, the driver itself, an ancestor of the driver, or a zombie, THEN THE
  SYSTEM SHALL not signal it, also when it holds the token. Test with a fake process io.
- **AC-16:** `[built]` IF `kill` of a found pid fails with an error other than ESRCH, THEN THE SYSTEM SHALL count it in
  `failed`, print `killed <count − failed>` and `; could not kill <f>`, and go on (partner of AC-6). Test with a fake
  process io.
- **AC-17:** `[built]` IF the mark check at the start of a run or a resume gives a reason, THEN THE SYSTEM SHALL print the
  Contract's `Cleanup is off: …` line at that start, set `run.cleanupOff` to the reason, run no scan through this
  process io, still kill groups, and go on with the run. It SHALL print no cleanup line and no line that says nothing
  was left (partner of AC-2, AC-3). The engine calls only `io.markCheck()`. Tests with a fake process io whose
  `markCheck()` returns `ps failed: sysmon request failed with error: sysmond service not found`, and another whose
  `markCheck()` returns `the run mark is not visible in the process list`. The reasons of `realProcesses.markCheck`
  are unit-tested on its parts (the `ps` error mapping, the owner match) with fake `ps` output. A second run in the same process with the same io
  SHALL print the line and set `cleanupOff` again.
- **AC-18:** `[deferred]` IF `read()` gives an error after the start, THEN THE SYSTEM SHALL print the cleanup-off line once, set
  `cleanupOff`, skip later scans through this process io, and give the step the result of its call or check unchanged
  (partner of AC-2, AC-3).
- **AC-19:** `[deferred]` IF `run --stop` names no live run, THEN THE SYSTEM SHALL write no file and exit 1 with the Contract's
  line: no lock (also an unreadable, stale or orphan lock); a waiting, interrupted, finished or cancelled run; a run
  that is not the locked one; a bad or missing id; a malformed run file; a write that fails (partner of AC-8).
- **AC-20:** `[deferred]` IF `--stop` comes with another action, a mode, `--stage`, `--answer`, `--json` or `--cell`, THEN THE
  SYSTEM SHALL refuse with the Contract's message for that case and exit 1, and write nothing (partner of AC-8).
- **AC-21:** `[built]` IF a run file has none of `cleanups`, `cleanupOff`, `interruptedBy` (a run from before this stage),
  THEN THE SYSTEM SHALL load it, resume it, and show it in `--status` and `--stats` with 0 leftovers and cleanup
  not off (partner of AC-7).
- **AC-22:** `[deferred]` IF the stop mark is in the folder of a run that is not live (written by hand), THEN `--resume` SHALL
  remove it before the first step and the run SHALL go on (partner of AC-12).

### Edge cases

- **AC-23:** `[built]` WHEN the driver's own `AGENT_STACK_OWNER` holds parts that are not mark tokens, THE SYSTEM SHALL drop
  them; WHEN it holds 8 or more tokens, THE SYSTEM SHALL keep the last 7 and add the own token (8 in all).
- **AC-24:** `[built]` WHEN a found process starts a new marked child between the kill and the next scan, THE SYSTEM SHALL
  find it in the next scan, at most 3 scans in one cleanup, and count all of them in one record.
- **AC-25:** `[built]` WHEN cleanup counts more than 5 processes, the line SHALL name 5 and say `and <m> more`; WHEN more than
  20, the record SHALL keep 20 `killed` entries and `count` SHALL be the full number.
- **AC-26:** `[built]` WHEN the process list cannot give a process's age, THE SYSTEM SHALL record `ageSec: null` and print `?`.
- **AC-27:** `[built]` WHEN the platform is not macOS or Linux, THE SYSTEM SHALL treat cleanup as off with the reason
  `platform <name> is not supported`.
- **AC-28:** `[deferred]` WHEN `run --stop` runs twice for the same live run, THE SYSTEM SHALL write the mark again and exit 0
  both times; the run ends once.
- **AC-29:** `[deferred]` WHEN the stop mark appears after the top-of-step look and before the step writes its result, and that
  result moves the run to `finished`, `cancelled` or `waiting`, THE SYSTEM SHALL end the run that way with its usual
  exit code, SHALL not set `interruptedBy`, and SHALL leave the stop mark in the folder; the `Stop mark found` line
  SHALL be printed only when the mark was seen. Two tests, each with a fake prompter at `gate:accept` that writes
  the STOP file and returns in the same call (so the stop watch has not fired, and no look runs after the `end`
  cleanup): the prompter answers accept → `finished`, exit 0; the prompter returns no input → `waiting`, exit 3
  (`src/run/engine/loop.ts:75-87`). Both assert: the STOP file is still there, no `interruptedBy`, and no
  `Stop mark found` line. A mark that is already there when a step starts is AC-11, not this case.
- **AC-30:** `[built]` WHEN a found entry is in the process group that step one just killed, THE SYSTEM SHALL send it SIGKILL
  and SHALL not count it; a cleanup that finds only such entries SHALL print nothing.
- **AC-31:** `[built]` WHEN the macOS list output is larger than 1 MiB, THE SYSTEM SHALL parse it whole (the parser test feeds
  2 MiB of `ps` text); the real call SHALL use a 64 MiB buffer.
- **AC-32:** `[deferred]` THE SYSTEM SHALL update the docs of the Contract's "Docs" part. The test checks: README.md holds
  `run --stop` and a heading `If the machine gets slow`; docs/GLOSSARY.md holds `**Run mark**`, `**Leftover
  process**`, `**Cleanup**` and `**Stop mark**`; the drive skill holds `run --stop` and `Cleanup is off`; the
  CHANGELOG.md section whose heading starts with `## 0.6.0 — ` holds `run --stop` (the test does not pin
  `unreleased`: defect #62); docs/defects.md has a row `| 63 |` with `child-processes-outlive-call`; the top comment
  of `src/run/process-group.ts` names `leftovers.ts`; CODEMAP.md names `leftovers.ts` and `stop-mark.ts`.
- **AC-33:** `[deferred]` THE SYSTEM SHALL edit the merged specs in place, each with a `## Changes` entry (date, what, why:
  stop1):
  - **v04**: "CLI" (the `--stop` line), the run file fields (`cleanups`, `cleanupOff`, `interruptedBy`), the
    `--status` lines, and AC-51 (a stop mark ends a run like SIGTERM);
  - **stats1**: the text totals block (the `leftovers:` line), the JSON shape (`version: 3`, the new fields), and
    the one-action message `Use one of --resume, --status, --cancel, --watch, --stop or --stats.`
    (`docs/specs/stats1/SPEC.md:343-344`).

  Check: `.claude/bin/trace v04` and `.claude/bin/trace stats1` pass.
- **AC-34:** `[deferred]` IF the stop-mark path holds a symlink (also a dangling one) or a folder, THEN `run --stop` SHALL refuse
  with the Contract's `it exists and is not a regular file` line, exit 1, and SHALL not write to the link's target;
  a live driver SHALL treat a symlink there as a stop mark and a folder as no stop mark (partner of AC-8, AC-28).
  Tests: a symlink `STOP` → a file outside the repo; after `run --stop` that file is unchanged; after `--resume`
  the symlink is gone and its target still exists. A folder `STOP`, two parts: (a) a live run with a folder at
  `STOP` is not stopped; (b) an interrupted run with a folder at `STOP` resumes, and the folder stays.

## Non-functional requirements

- One scan of up to 1000 processes takes at most 500 ms on an idle machine, on macOS and on Linux (measured by hand,
  How to verify; no test pins it). A cleanup that finds nothing is one scan, so it adds at most 500 ms to a call or
  a check.
- The driver sees a stop mark within 5 s (a 2 s interval) while no scan runs; a scan in progress can delay it by
  at most 30 s (3 scans of at most 10 s), and the driver looks again right after it. On an idle machine the driver exits within 15 s after
  the mark is written; tests allow 30 s.
- The mark check adds at most 1 s to the first start or resume of a driver process.
- A cleanup record holds at most 20 `killed` entries; a line names at most 5 processes.
- No new test waits on a limit shorter than 30 s; engine tests that do not need a real list run no `ps`.

## Out of scope

- A process that does not carry the run mark (an env cleared by claude, `env -i`, a daemon started by a system
  service). If the live check shows this, it is a finding to record, not to work around.
- Cleanup where the process list is closed, such as `/drive` inside the OS sandbox: the driver only says that
  cleanup is off. Starting the driver from the chat outside the sandbox is a separate decision.
- A driver killed with SIGKILL: its leftovers die only at the next `--resume` of that run. A run that is never
  resumed (or cancelled without a resume) keeps them; `--cancel` does no cleanup.
- Cleanup of processes from other runs, or from runs in other repos.
- Keeping the machine awake during a run; a load limit that stops the run by itself (task "sleep and load").
- A flag that refuses to start a run when cleanup is off.
- Any change to the vitest config other than the project `procs`, or to how tests are written; any change for
  other models.
- A per-call mark: calls and checks run one at a time; when they run in parallel, the own token is not enough.
- Git and other short commands the driver runs itself (`git commit`, its hooks): they get no run mark.
- A process that reuses the pid of a found process in the few milliseconds between the scan and the kill.
- On macOS, an environment value of another variable that holds the text ` AGENT_STACK_OWNER=<own token>`: `ps -E`
  does not quote values, so such a process would match.
- A secret in an argument in brackets right after the program (`tool (token=abc)`): the `name` rule keeps that
  bracket part.

## How to verify

```bash
pnpm typecheck
pnpm build
pnpm vitest run -t "stop1 AC-"     # every criterion, all three projects; the real-process tests need a readable process list
pnpm test                          # v04, stats1 and the rest stay green; runs no real-process test
pnpm test:procs                    # the real-process tests (AC-2 to AC-5, AC-14); red, not skipped, where the list is closed
.claude/bin/trace --terms stop1
.claude/bin/trace stop1
.claude/bin/trace v04
.claude/bin/trace stats1
# Manual, once, from a terminal outside any sandbox (the live check of the grill):
#   1. agent-stack run quick "<a task whose implement call runs: node -e \"require('child_process').spawn('sleep',['300'],{detached:true,stdio:'ignore'}).unref()\">"
#   2. while it runs: ps -A -ww -E -o pid=,command= | grep AGENT_STACK_OWNER   shows the sleep with the mark
#   3. after the call: the driver prints "Cleanup after implement:Q1 (call): killed 1 leftover process …",
#      and ps no longer shows the sleep.
#   If step 2 shows the sleep without the mark: write it in docs/defects.md and stop the work (grill decision).
#   4. The same with a node child that sets process.title = "node (vitest 9)": the line names "node (vitest 9)".
# Manual, once: from a chat inside the sandbox, agent-stack run --stop stops a run started in a terminal.
# Manual, once: inside a closed sandbox, agent-stack run quick "<x>" prints "Cleanup is off: …" at the start.
# Manual, once: inside the implement role's Bash sandbox, does /bin/ps -A -E work? (decides where AC-2..AC-5 can run)
# Manual: time one scan with about 1000 processes (NFR 500 ms).
```

## Changes

- 2026-12-03 — Status marks added (release 0.6.7 revision, `.claude/tmp/review/r10-trace.md` at `47846df`). Built and tested: AC-1, 6, 13, 15, 16, 17, 21, 23, 24, 25, 26, 27, 30, 31. Moved to watch1: AC-2, 3, 14, and the signal part of AC-4. Deferred: the rest, including AC-32 and AC-33 — trace counts them only through a fixture line in `tests/fixtures/allow1-verifies.json`, not a test. No criterion text changed.

- 2026-11-29 — Stage watch1 replaces the way to know an own process (the run mark in `ps -E` alone). Why: the
  check on macOS on 29/11 showed that `ps -E` does not show the mark of `/bin/sleep` and of a `node` with a
  changed title. watch1 now governs these stop1 parts: Contract "Process io" (`ProcEntry.start`, `readAsync`,
  `markCheck` and its reasons), "Scan and cleanup" (cleanup by the own process set; `onSpawn` instead of
  `CallOutcome.pid` and `CheckRun.pid`; `when` on the first signal), AC-2, AC-3, AC-4 (the signal part), AC-14,
  AC-17, and the Constraint "kill by no sign other than the own token". Put off: `run --stop` and the stop mark,
  the resume cleanup, the cleanup when `runLoop` returns, the `--status` and `--stats` fields, the CI step, the
  drive skill text, the README part "If the machine gets slow", the "Closed by" cells of #49 and #61, and the
  AC-33 edits of v04 and stats1. The criteria of stop1 are not edited.

First version.
