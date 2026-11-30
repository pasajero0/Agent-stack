---
stage: watch1
---

# Watch own processes during a call or a check, and kill the leftovers

## Purpose

Goal (the task, verbatim): "The driver kills every process that a call or a check left behind: it watches its own
processes while the call runs."

After this stage:
- while a claude call or a check runs, the driver reads the process list every 2 seconds and keeps the **own
  process set** of that call or check;
- when the call or check ends in any way, the driver kills every process of that set that is still alive, after
  the group kill. This also holds for a test worker that left the process group and changed its title
  (`node (vitest 9)`), the case of 28/11;
- the same happens when the driver itself ends on a signal or an error while a call or a check runs;
- each cleanup that kills something prints one line and writes one cleanup record (stop1 T3, T4);
- when the process list is closed, the driver says "Cleanup is off" once at the start of the run.

Why: four times a run left test workers alive after a call or a check (docs/defects.md #49 and #61, the evening of
27/11, the night of 28/11). On 28/11 six `node (vitest N)` processes with parent PID 1 ran for 45 minutes; the load
average reached 133 on 8 cores.

What exists today (stop1 T1–T4, commits 425eca2, 343bd72, aa4216c, 1bafff3):
- the run mark `AGENT_STACK_OWNER` on every call and check (`ownerValue`, `src/run/leftovers.ts:257`);
- `realProcesses.read()`: the process list with pid, parent pid, group, zombie, age, name and the run mark
  (`src/run/leftovers.ts:222`); synchronous, at most 10 s;
- `scan`, `cleanup`, `cleanupRecord`, `cleanupLine` (`src/run/leftovers.ts:311-380`): find processes by the mark
  only, kill them, build the record and the line. Nothing in the engine calls them yet;
- the run file fields `cleanups` and `cleanupOff`, checked by `src/run/run-file.ts:225`.

Why the mark alone is not enough. A check on macOS on 29/11, in a terminal outside any sandbox, with three
processes started with the mark: `/bin/sleep` did NOT show the mark in `ps -E`; `node` showed it; `node` after
`process.title = "node (vitest 9)"` did NOT show it. Vitest sets the title of every worker. So the mark alone does
not find the very processes this work is for. What `ps` does show for every process of the same user, also for a
worker with a changed title: pid, parent pid, elapsed time and command (seen in the real list of the six orphans).

This is a small, separate stage. It builds on T1–T4 and does not finish stop1. The rest of stop1 (`run --stop`,
cleanup at `--resume`, the `--status` and `--stats` fields) is put off.

Not checked on a machine while writing this spec: that `ps -o lstart=` gives the same text for one process in every
reading; that the parent pid of a worker with a changed title is right in every reading. The real-process tests
(AC-6, AC-7, AC-8, AC-12) and the live check (How to verify) check these. Also not checked, and no test checks it:
that `ps` shows a zombie with its start time (AC-17 relies on it only in a unit test).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver, a program, holds cleanup; a role is never asked to clean up |

The human decided these in the grill (2026-11-30):
- **The same process is the same pid and the same start time.** The start time is absolute: on macOS
  `ps -o lstart=`, on Linux field 22 (`starttime`) of `/proc/<pid>/stat`. `ProcEntry` gains `start`. `ageSec` stays
  for the line and the record.
- **The watch reads asynchronously.** `ProcessIo` gains `readAsync()`. A new reading starts only after the last one
  ended. The reading at the driver's own end stays synchronous: the driver is already ending.
- **Cleanup keeps its repeats.** After the kill it reads the list again, adds new processes by the rules of the set,
  and kills them: at most 3 readings, it stops at the first reading with no new pid (stop1 AC-24).
- **The mark rule matches the own token among the tokens** of a process, as `holds()` does today, so nested drivers
  are covered. stop1 AC-30 stays: a process of the group that was just killed gets SIGKILL but is not counted. The
  driver and its ancestors never enter the set.
- **The stash "stop1 T5 unfinished" is a reference only.** The wiring is written again on top of T1–T4. Only the
  shape of the vitest project `procs` and the script `test:procs` come from it. Nothing of stop or resume moves over.

Added by this spec (for the human to confirm):
- **Every `ps` runs with `LC_ALL=C`.** `lstart` is printed with the locale's date form; with `C` it is always
  `Www Mmm d hh:mm:ss yyyy` (the day padded with a space), five words, so it can be parsed and compared. Runs of spaces in it become one space.
- **The parent rule needs the parent in the same reading.** A process joins by its parent only when the same reading
  shows the parent with the start time that the set holds for it. A parent shown as a zombie counts too: so a child
  that a killed process started still joins in the next cleanup reading. A parent pid that the system gave to a new
  process does not bring its children in.
- **An entry with no start time never joins the set and is never signalled.** The mark check fails when the
  driver's test child shows no start time, so cleanup is off rather than unsafe.
- **The watch stops before cleanup, and waits for a reading in flight** (at most its 10 s limit), then uses it. On
  the exit and uncaught-error paths it cannot wait: a reading in flight is dropped there.
- **Cleanup after a call or a check reads synchronously too.** The step waits for cleanup anyway, and the exit path
  needs a synchronous cleanup. So one cleanup function serves every end.
- **The first reading runs at once**, when the child is spawned; each next one starts 2 s after the last one ended.
- **On the first SIGINT, SIGTERM or SIGHUP** the call or check ends as aborted, so its cleanup runs on the usual
  path, with `when` `call` or `check`. `when: "end"` comes only from the paths that cannot wait: process `exit`
  (also the second signal, which calls `process.exit(1)`) and an uncaught error or unhandled rejection.
- **A read error in the watch turns cleanup off**, as a `read()` error does in stop1 AC-18: one line, `cleanupOff`,
  no more readings through this process io.
- **No CI step** (the task excludes it). stop1 had planned `pnpm test:procs` in CI; that is put off with stop1.
- **One new source file is allowed**, `src/run/process-watch.ts`, for the own process set and the watch, so
  `leftovers.ts` does not grow past 500 lines. The builder may keep both in `leftovers.ts` instead.
- **The test helpers pass a fake process io by default.** stop1 decided this, but it is not built yet; this stage
  builds it: `repo().opts()` in `tests/run/engine-fixture.ts` gives a new fake on each call, which shows nothing and
  passes the mark check; the `cli` helper of `tests/run/e2e.test.ts` passes it on through `RunIo.processes`. Only
  the real-process tests use `realProcesses`.
- **The watch stops and cleanup runs in a `finally`** around `callClaude` and `runCheck`, so a call that throws
  (for example a failed write of the call file, `src/run/claude.ts:338-342`) still stops its watch and cleans up.
- **In the tests, the process that spawns the detached child stays alive 5 s after the spawn.** The parent rule needs
  to see the parent and the child in one reading, and a `node` with a changed title shows no mark. A launcher that
  ends at once is the known limit, not the case under test.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, run, run file, step, driver call, OS
sandbox, run mark, own process set, leftover process, cleanup.

- **Own process set** — as in the glossary (added in this change): the processes that the driver counts as started
  by one call or one check; each entry is a pid with its start time.
- **Leftover process** — as in the glossary (changed in this change): a process of the own process set that is
  still alive after its call or check has ended.
- **Cleanup** — as in the glossary (changed in this change): after the group kill, the driver reads the list and
  kills every leftover process.
- **Process watch** (local): the loop that reads the process list during one call or check and adds to its own
  process set. Not the *stop watch* of stop1 and not `run --watch`.
- **Reading** (local): one call of `read()` or `readAsync()`: the whole process list at one moment.
- **Start time** (local): the `start` field of a process entry: when the process started, as the platform gives it.
  It does not change while the process lives.
- **Same process** (local): an entry of a reading with the pid and the start time of a set entry.
- **Child rule** (local): an entry joins the set when its pid is the pid of the child that the driver spawned for this
  call or check, and its parent pid is the driver's pid.
- **Mark rule** (local): an entry joins the set when one of the `,`-separated tokens of its run mark equals the own
  token.
- **Parent rule** (local): an entry joins the set when the same reading shows its parent as the same process as a set
  entry (a zombie parent counts).
- **Own token** (local): as in stop1: `<run id>:<process.pid>`.
- **Protected pid** (local): pid 1, the driver's pid, and every ancestor of the driver by the parent chain in the
  same reading. Never in the set, never signalled.
- **Group kill** (local): as in stop1: SIGKILL to the process group of the spawned child (`src/run/process-group.ts`).
- **Mark check** (local): the test at the start of a run or a resume: the driver starts a child and must see it in a
  reading with its parent pid and its start time. The name stays from stop1; it no longer looks for the mark.
- **Cleanup off** (local): as in stop1: the state of one process io that cannot read the list; no watch and no cleanup
  reading run through it, and the run file holds `cleanupOff` with the reason.
- **Cleanup record** (local): as in stop1: one entry of `run.cleanups`.
- **When** (local): as in stop1: the field of a cleanup record that says which end ran cleanup; this stage writes
  `call`, `check` and `end`.
- **Process io** (local): as in stop1: the object the engine reads the list and kills through
  (`EngineOptions.processes`); `realProcesses` by default, a fake in tests.
- **Closed process list** (local): a list that a reading cannot give, or that fails the mark check; for example macOS
  `ps` in a closed sandbox fails with `sysmon request failed`.
- **Real-process test** (local): a test that uses `realProcesses` and real child processes. It lives in
  `tests/run/engine-leftovers.test.ts`, in the vitest project `procs`, and runs only with `pnpm test:procs`.
- **Known limit** (local): a process with no visible mark whose parent started it and ended inside one 2-second gap
  is not found.
- **Live watch** (local): a process watch that the engine has started and whose call or check has not been cleaned up
  yet. Not a *live run* of the glossary.
- **Live check** (local): the manual check in How to verify, from a terminal outside any sandbox.

## Model and state transitions

No new status, no new step. The watch and cleanup run inside the step whose call or check runs.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| a run starts or resumes | the mark check gives a reason | cleanup off for this process io; the line once; the run goes on | AC-9, AC-14 |
| a call or a check is about to start, cleanup on | the child is spawned | the watch runs: a reading at once, then 2 s after each reading ends | AC-1 |
| the watch runs | a reading | entries join the set by the three rules | AC-2, AC-3, AC-11 |
| the watch runs | a reading gives an error | the watch stops; cleanup off; the line once | AC-15 |
| the watch runs | the call or check ends in any way | group kill (as today), the watch stops, cleanup; the step goes on with the same result | AC-4, AC-5, AC-6 |
| the watch runs | first SIGINT, SIGTERM or SIGHUP | the call or check ends as aborted; its cleanup as above; the run is interrupted | AC-7 |
| the watch runs | process `exit`, uncaught error, unhandled rejection | group kill, then a synchronous cleanup with `when: "end"`; the record is written | AC-8 |

## Contract

**Process io** (`src/run/leftovers.ts`):

```ts
export interface ProcEntry {
  pid: number; ppid: number; pgid: number; zombie: boolean; ageSec: number | null; name: string; owner: string | null;
  /** The start time; null when the list does not give it. */
  start: string | null;
}
export interface ProcessIo {
  /** One reading, synchronous (cleanup, the mark check, the exit path). */
  read(): ProcEntry[] | { error: string };
  /** One reading that does not block the event loop while `ps` runs (the watch). Same result and reasons as read(). */
  readAsync(): Promise<ProcEntry[] | { error: string }>;
  /** SIGKILL to one pid; throws as process.kill does. */
  kill(pid: number): void;
  /** null when the driver sees its own test child with its parent pid and start time, else the reason. */
  markCheck(): string | null;
}
```

- **`start` on macOS:** the first `ps` becomes `/bin/ps -A -ww -E -o pid=,ppid=,pgid=,state=,etime=,lstart=,command=`.
  `lstart` is the five words after `etime`, of the form `Www Mmm d hh:mm:ss yyyy`; runs of spaces in it become one
  space (`Tue Nov  3 04:05:06 2026` → `Tue Nov 3 04:05:06 2026`). A line whose words after `etime` do not have that
  form is dropped from the reading, as a line that does not parse is today: its command field cannot be found. So on
  macOS `start` is never null. The second `ps` (`pid=,command=`) does not change.
- **`start` on Linux:** field 22 of `/proc/<pid>/stat`, that is the 20th field after the last `)`, as a decimal
  string. When the field is missing or not a whole number, the entry stays in the reading with `start` null.
- **Every `ps`** (both platforms, `read` and `readAsync`) runs with `LC_ALL=C` added to the driver's environment.
- **`readAsync`** runs each `ps` through the asynchronous `execFile`, with the same 10 s budget per reading, the same
  64 MiB buffer and the same reasons as `read()`. Async `execFile` reports a timeout as `killed: true` with a signal,
  not as `ETIMEDOUT`; `readAsync` maps that case to `ps timed out after 10 s` too. On Linux it may read the `/proc`
  files synchronously.
- **`realProcesses.markCheck`:** on a platform other than macOS and Linux, give `platform <name> is not supported`
  before any spawn (as today). Else start `/bin/sleep 30` (the driver's environment, no extra variable), call
  `read()`, look for the entry whose pid is the sleep's pid. SIGKILL the sleep in a `finally`. Reasons:
  - the sleep has no pid: `sleep could not start: <message>`;
  - `read()` gives an error: its reason;
  - no entry with that pid and parent pid `process.pid`: `the driver's child is not visible in the process list`;
  - that entry has `start` null: `the process list gives no start time`.
  `markReason(list, childPid, driverPid)` gives the last two reasons, or null.
- The mark-check answer and the cleanup-off state stay kept per `ProcessIo` object (a `WeakMap`), for the life of the
  process, as stop1 defines. Once an io is off, its mark check gives the stored reason and never passes again.

**Own process set and watch** (`src/run/process-watch.ts`, or `leftovers.ts`):

```ts
export interface OwnSet {
  /** Applies the three rules to one reading; returns the entries that joined. */
  add(list: ProcEntry[]): ProcEntry[];
  /** The set entries: pid and start time. */
  members(): { pid: number; start: string }[];
}
export function ownSet(child: number, ownToken: string): OwnSet;
export interface ProcessWatch {
  readonly set: OwnSet;
  /** Stops the timer; waits for a reading in flight and adds it. */
  stop(): Promise<void>;
  /** Stops the timer at once; a reading in flight is dropped (the exit path). */
  stopNow(): void;
}
export function startWatch(io: ProcessIo, set: OwnSet, onError: (reason: string) => void): ProcessWatch;
```

- **`add`** applies, to one reading: the child rule, the mark rule, then the parent rule until no entry joins (so a
  child and its grandchild that both appear in one reading both join). An entry joins only when it is not a zombie,
  not a protected pid, and has a non-null `start`. An entry that is already in the set (same pid and start) is not
  added again. The parent rule looks the parent up in the same reading; a parent shown as a zombie counts when its
  pid and start match a set entry.
- A set entry stays for the life of the set: also after its parent died, after its parent pid became 1, after its
  name changed, and after it died.
- **`startWatch`** makes the first reading at once, through `readAsync()` only. When a reading ends, its entries are
  added, and the next reading starts 2 s later. Only one reading runs at a time. The timer is `unref`. When a reading
  gives an error, or `readAsync()` rejects (the reason is then the rejection's message), the watch stops and calls
  `onError(reason)` once. A rejection never reaches the uncaught-error path.
- **The engine starts the watch** when the child is spawned, and only when cleanup is on for `ctx.processes`.
  `callClaude` gains `CallIo.onSpawn?: (pid: number) => void`; `runCheck` gains an optional last parameter
  `onSpawn?: (pid: number) => void`. Each calls it once, right after the spawn, when the child has a pid. No spawn
  (the no-token refusal of `callClaude`, an empty check, a check whose signal is already aborted) means no watch and
  no cleanup.

**Cleanup** (`src/run/leftovers.ts`):

```ts
export function cleanup(io: ProcessIo, set: OwnSet, when: CleanupWhen, group?: number): CleanupResult;
```

- At most 3 readings through `read()`. Each reading: `set.add(list)`; then each set entry that the reading shows as the
  same process, that is not a zombie and not a protected pid, and that was not signalled yet in this cleanup, gets
  SIGKILL. An entry whose `pgid` equals `group` gets SIGKILL but is not counted (stop1 AC-30). A kill error other
  than ESRCH counts the pid as failed. Cleanup stops at the first reading that signals no new pid.
- The counted entries carry the name and age of the latest reading that showed them.
- A set entry that a reading shows with the same pid and another start time is not signalled and not counted.
- A reading error ends the cleanup with `error` set (as today).
- `cleanupRecord` and `cleanupLine` do not change. `scan` and `TokenMatch` may stay for later stop1 work.

**Where cleanup runs.**
- **After a call:** in `callOnce` (`src/run/engine/call.ts`), in a `finally` around `callClaude` (its group kill has
  run when it returns): `await watch.stop()`, then `cleanup(io, set, "call", childPid)`, before the outcome is used.
  When `callClaude` throws, the same `finally` runs, and the error goes on after it.
- **After a check:** in `driverCheck` (`src/run/engine/context.ts`), in a `finally` around `runCheck`:
  `await watch.stop()`, then `cleanup(io, set, "check", childPid)`, before the result is returned. The `CheckRun`
  result does not change.
- **After cleanup:** when the result counts at least one process, the driver adds `cleanupRecord(result, run.next)`
  to `run.cleanups`, prints `cleanupLine` through `ctx.out` and appends it to `progress.log` (`ctx.progress.line`).
  The loop writes the run file after the step, on the interrupted path too. A cleanup with an error sets cleanup off
  (below) and still records what it counted before the error.
- **The driver ends while a watch runs** (`src/run/engine/signals.ts`): on process `exit` and on
  `uncaughtExceptionMonitor`, after `killLiveGroups`, for each live watch: remove it from the registry, `stopNow()`,
  then `cleanup(io, set, "end", childPid)`. When it counts something, the record goes to the run of that watch, the
  run file is written with `writeRun`, the line goes to stderr, and the same line is appended to `progress.log` (a
  synchronous append; an error there is ignored). The engine registers each live watch with its run, project folder
  and io when it starts it, through one exported register function that returns the remove function (in
  `signals.ts` or `process-watch.ts`; tests use it too). It removes it after `await watch.stop()` resolves, right before its own synchronous
  cleanup, so a second signal during that wait still finds the watch. So an uncaught error, which fires
  `uncaughtExceptionMonitor` and then `exit`, cleans up each watch once. The end path skips a watch whose io is in
  the cleanup-off state. With no live watch these paths do nothing new.
- **Cleanup off:** no watch, no cleanup reading. The group kill still runs.

**Cleanup off** (as stop1 T4 defines, wired here):
- At every run start (`run quick`, `run task`) and every `--resume`, inside `drive` after `before` returns (so after
  the lock is taken, also on a resume) and before the first step: the mark check through `ctx.processes`. When it gives a reason, the driver prints once at that start:

  ```text
  Cleanup is off: the driver cannot read the process list here (<reason>). It cannot find processes this run leaves behind. Run the driver from a terminal outside the sandbox.
  ```

  sets `run.cleanupOff` to the reason, writes the run file, and goes on. When the check passes, `cleanupOff` is
  removed.
- A reading error later (in the watch or in cleanup) sets cleanup off for this io, prints the same line once, and
  sets `cleanupOff`. The step goes on with the result of its call or check, unchanged.

**Engine options.**
- `EngineOptions` gains `processes?: ProcessIo`; `RunIo` (`src/commands/run.ts`) gains the same field and passes it on.
  `drive` uses `realProcesses` when it is not given. `Ctx` gains `processes: ProcessIo`. No environment variable
  picks or turns off the io.

**The line and the record** do not change (stop1 Contract, "The line" and "Run file"). Example after the 28/11 case:
`Cleanup after checks:T3 (check): killed 6 leftover processes of this run: node (vitest 2) (45:02), node (vitest 3)
(45:02), node (vitest 4) (45:01), node (vitest 5) (45:01), node (vitest 6) (45:01) and 1 more`.

**Docs.**
- The top comment of `src/run/process-group.ts`: the group kill is step one; step two is cleanup in `leftovers.ts`,
  which kills the processes of the own process set that the watch kept during the call or check, also one that left
  the group. Still not covered: the known limit, and a driver killed with SIGKILL.
- CODEMAP.md: the `src/run/` row names `leftovers.ts` (process io, cleanup) and, when it exists,
  `process-watch.ts` (own process set, watch).
- docs/GLOSSARY.md: **Own process set** (new); **Leftover process** and **Cleanup** changed (done with this spec).
- README.md, part `## Limits — read before trusting it`: one line with the known limit, for example "Cleanup does
  not find a process with no run mark whose parent started it and ended within one 2-second gap."
- CHANGELOG.md, section `## 0.6.0 — unreleased`: one entry: during a call or a check the driver watches its own
  processes and, when it ends, kills those still alive, also a test worker outside its group with a changed title;
  the `Cleanup after …` line; the `Cleanup is off` line; the known limit.
- docs/defects.md: a new row 63, 28/11: the group kill did not reach six vitest workers (`node (vitest 2)` …
  `node (vitest 7)`, parent PID 1, 45 minutes, load 133 on 8 cores; the human killed them by hand); found by
  `human`; class `design (driver)`; cause `child-processes-outlive-call`; escaped `yes (released behaviour)`; closed
  by `0.6.0 (watch1): the driver watches its own processes during a call or a check and kills the leftovers`; test
  `tests/run/engine-leftovers.test.ts`.
- docs/specs/stop1/SPEC.md, a `## Changes` entry (date, what, why): the way to know an own process (the run mark in
  `ps -E` alone) is replaced by stage watch1, because the check on macOS on 29/11 showed that `ps -E` does not show
  the mark of `/bin/sleep` and of a `node` with a changed title. The entry names the stop1 parts that watch1 now
  governs: Contract "Process io" (`ProcEntry.start`, `readAsync`, `markCheck` and its reasons), "Scan and cleanup"
  (cleanup by the own process set; `onSpawn` instead of `CallOutcome.pid` and `CheckRun.pid`; `when` on the first
  signal), AC-2, AC-3, AC-4 (the signal part), AC-14, AC-17, and the Constraint "kill by no sign other than the own
  token". It names what is put off: `run --stop` and the stop mark, the resume cleanup, the cleanup when `runLoop`
  returns, the `--status` and `--stats` fields, the CI step, the drive skill text, the README part "If the machine
  gets slow", the "Closed by" cells of #49 and #61, and the AC-33 edits of v04 and stats1. The criteria of stop1 are
  not edited.

## Constraints

- **Must not:** add a dependency, a new status, a new step or a new gate; add a source file other than
  `src/run/process-watch.ts`. Check: review of `package.json` and `src/`.
- **Must not:** kill a process by name, by folder, or by any sign other than the set rules of the Contract; never
  signal a pid whose start time differs from the set entry, a protected pid, or a zombie. Check: AC-11, AC-12, AC-13;
  review of the cleanup code.
- **Must not:** call `read()` from the watch, or run any synchronous `ps` while a call or a check runs, except on the
  end path (process `exit`, uncaught error), where the driver is already ending. Check: AC-1 (the fake `read()`
  throws during the watch); review.
- **Must not:** read an environment variable to pick or turn off the process io. Check: review.
- **Must not:** build `run --stop`, the stop mark, cleanup at `--resume`, any new field in `run --status` or
  `run --stats`, a CI step, a load limit, or anything that keeps the machine awake; read another process's
  environment in a new way (no sudo, no debugger, no private API); change anything for other models; change the
  version in `package.json`. Check: review of the diff.
- **Must not:** write a command line's arguments or a process's environment to the output or the run file; only the
  `name` of stop1. Check: the existing stop1 AC-6 test stays green.
- **Must keep:** the group kill as step one, unchanged (`killGroup`, `trackGroup`, `killLiveGroups`). Check:
  `tests/run/process-group.test.ts` stays green unchanged.
- **Must keep:** an old run file loads and goes on (no `cleanups`, no `cleanupOff`). Check: the existing run-file
  tests stay green.
- **Must keep:** the existing tests green. What may change in them: the expected `ProcEntry` objects gain `start`;
  the fake `/proc/<pid>/stat` texts gain field 22; the fake macOS `ps -E` texts (also the 12000 lines of the stop1
  AC-31 test) gain five C-locale `lstart` words after `etime`; the asserted first `ps` argument list gains
  `lstart=`; the entry builders of the test fakes (`entry()` in `leftovers-cleanup.test.ts` and
  `leftovers-read.test.ts`) gain a `start`; `tests/run/engine-cell.test.ts` (about line 51), which calls
  `runCommand` directly, passes a fake through `RunIo.processes`; the stop1 `markCheck` tests in `tests/run/leftovers-read.test.ts`
  are replaced by the watch1 AC-9 and AC-14 tests; the fakes in `tests/run/leftovers-cleanup.test.ts` gain
  `readAsync`, and its `cleanup(...)` calls pass a set instead of a token; the `markReason` tests take the new
  arguments; the `Ctx` literal in `tests/run/engine-quick.test.ts` (about line 102) gains `processes` (a fake),
  because `Ctx.processes` is required. The names, ages, counts, lines and records
  that those tests expect do not change. No other assertion may be weakened. Check: `pnpm test`; review of the test
  diff.
- **The vitest config changes for one thing only:** a third project `procs` (`pool: "forks"`) whose `include` is
  `tests/run/engine-leftovers.test.ts`; the `fast` and `slow` projects exclude that file (today `slow` takes it by the
  `engine-*` glob). `package.json` gains `"test:procs": "vitest run --project procs"`; the script `test` stays
  `pnpm test:fast && pnpm test:slow`. Check: review of the diff; `pnpm test` runs no test of that file, and
  `pnpm test:procs` runs all of them.
- **Tests:**
  - test files: unit tests of the set and the watch in `tests/run/process-watch.test.ts` (fast project); engine
    tests with a fake process io in `tests/run/engine-watch.test.ts`; every real-process test in
    `tests/run/engine-leftovers.test.ts`; a test driver `tests/run/driver-leftovers.mjs` (AC-7, AC-8), started as
    `tests/run/driver-hup.mjs` is;
  - each test whose command, fake claude or helper starts a process has that command write the pid to a file; the
    test reads the pids and kills them in `afterEach`, so a red test leaves nothing behind;
  - no new test waits on a limit shorter than 30 s: waits are polls up to 30 s that end as soon as the condition
    holds, and each real-process test, and each test of `tests/run/engine-watch.test.ts` that polls, passes its own
    vitest timeout of at least 60 s (the `slow` project gives 20 s by default);
  - the real-process tests use `realProcesses`; every other new test uses a fake process io;
  - when `realProcesses.markCheck()` gives a reason, each real-process test fails with
    `the process list is closed here (<reason>): run this test outside the sandbox`; no skip (cheat-guard blocks
    `it.skipIf`);
  - Check: review of the test diff.
- **Task verify and the sandbox:** only `pnpm test:procs` may need an open process list. The driver runs the verify
  of a task that includes it outside the sandbox. The implementer says so in its report and does not report BLOCKED
  for that reason alone. Check: review of `tasks.json` and the reports.
- **When goals conflict:** never kill a process the run did not start > find every leftover > never block the event
  loop during a call > speed of a reading. Check: review.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN the driver spawns the child of a claude call or a check and cleanup is on, THE SYSTEM SHALL start the
  process watch: the first reading at once, each next reading 2 s after the last one ended, one at a time, through
  `readAsync()` only. Test with a fake process io and fake timers: a `readAsync` that resolves after 3 s gives
  readings that start at 0 s, 5 s and 10 s; no two readings overlap; the fake `read()` throws when it is called
  before the call or check ends.
- **AC-2:** WHEN a reading shows an entry that passes the child rule, the mark rule or the parent rule, THE SYSTEM
  SHALL add it to the own process set with its pid and start time. Unit tests with fake readings, one per rule: the
  spawned child (pid = child, parent pid = driver); an entry with run mark `r-20200101-000000:7,<own token>`; a
  grandchild and its child that both appear first in the same reading. An entry with run mark
  `r-20200101-000000:7` only does not join.
- **AC-3:** WHILE the set holds an entry, THE SYSTEM SHALL keep it after its parent died and after its name changed.
  Unit test: reading 1 shows the child C and its child G named `node`; reading 2 shows no C, and G with parent pid 1
  named `node (vitest 9)`; the cleanup reading shows G the same way. G's `pgid` differs from the `group` passed to
  `cleanup` (G left the group). Cleanup SHALL kill G and count it with the name
  `node (vitest 9)`.
- **AC-4:** WHEN the call or check ends, THE SYSTEM SHALL stop the watch: no reading starts after `stop()`, and a
  reading in flight is awaited and its entries are added before cleanup. Unit test with fake timers: after `stop()`
  resolves, advancing the timers by 10 s starts no reading; an entry that only the in-flight reading showed is in
  the set.
- **AC-5:** WHEN a claude call ends in any way (ok, timeout, abort, error, or `callClaude` throws), THE SYSTEM SHALL
  run cleanup with when `call` after the group kill and before the outcome reaches the step; WHEN it counts at least
  one process, it SHALL add one cleanup record, print the stop1 line once through the output and `progress.log`, and
  the run file SHALL hold the record. Engine tests with a fake process io whose readings show an entry with the own
  token, for an `ok` call and for an `exec-error` call: the record has `when: "call"`, `step` `implement:Q1`,
  `count` 1, and the fake's `kill` got that pid. A third engine test aborts the signal while the call runs: the
  record has `when: "call"`, and the run is written as interrupted. The timeout ending takes the same `finally`
  (review).
- **AC-6:** WHEN a check ends in any way (green, red, timeout, abort), THE SYSTEM SHALL run cleanup with when `check`
  in the same way. Engine test with a fake process io, as in AC-5, with `when: "check"`. The real-process test, the
  shape of 28/11: the test command runs a `node` launcher. The launcher spawns a detached `node` child in its own
  session, with `stdio: "ignore"`, that sets `process.title = "node (vitest 9)"` and waits; the launcher writes the
  child's pid to a file, stays alive 5 s after the spawn (so at least two readings see the parent link), then exits,
  and the command exits 0. After the run each pid in the file SHALL be dead; each check that
  ran the command SHALL have one record with `when: "check"`, `count` 1 and `killed` `[{ name: "node (vitest 9)", … }]`;
  the output SHALL hold the line `Cleanup after <step> (check): killed 1 leftover process of this run: node (vitest 9) (…)`.
- **AC-7:** WHEN the driver gets SIGTERM while a check runs, THE SYSTEM SHALL end the check as aborted, kill its group,
  and run its cleanup with when `check` before the run is written as interrupted. Real-process test with
  `tests/run/driver-leftovers.mjs` (`startRun` quick, `realProcesses`, the signal handling of `run`): the check runs
  the launcher of AC-6, which here stays alive until it is killed; the test sends SIGTERM after the pid file exists
  and 5 s have passed. Within 30 s the driver SHALL exit 1, the child SHALL be dead, and `run.json` SHALL show the
  run interrupted at `base-check` (status `running`, no live driver) and hold a record with `when: "check"`.
- **AC-8:** WHEN the driver ends by process `exit` or by an uncaught error or unhandled rejection while a call or a
  check runs, THE SYSTEM SHALL kill the live groups, then run a synchronous cleanup with when `end` for each live
  watch, write the record with `writeRun`, print the line to stderr, and append it to `progress.log`. Real-process
  test with `tests/run/driver-leftovers.mjs` in a mode that throws an uncaught error 6 s after the check started its
  child (the launcher of AC-6, which here stays alive until it is killed): within 30 s the child SHALL be dead, and
  `run.json` SHALL hold one record with `when: "end"` and step `base-check`. Unit test of the `exit` path with a fake
  process io, a watch put into the registry through its register function, `process.exit` stubbed, and the test
  calling `process.emit("exit", 1)` (the second-signal case, which calls `process.exit(1)`): the handler kills the set's entry and writes one record with
  `when: "end"`.
- **AC-9:** WHEN a run starts or resumes, THE SYSTEM SHALL run the mark check through `ctx.processes` before the first
  step; `realProcesses.markCheck()` SHALL start `/bin/sleep 30`, find in one `read()` the entry with its pid, parent
  pid `process.pid` and a non-null `start`, return null, and SIGKILL the sleep in all cases. Unit test with fake `ps`
  output and a fake spawn: the result is null, and the sleep got SIGKILL. WHEN the mark check passes, THE SYSTEM SHALL
  remove `cleanupOff` from the run file: engine test, a run started with a fake whose `markCheck()` gives a reason,
  then resumed with a fake that passes, has no `cleanupOff` after the resume.
- **AC-10:** WHEN `read()` or `readAsync()` parses the list, THE SYSTEM SHALL give each entry its `start`. Unit tests:
  macOS `ps` text with `lstart` `Tue Nov  3 04:05:06 2026` gives `start` `Tue Nov 3 04:05:06 2026`, also for a line
  whose command is `node (vitest 9)`; the `ps` calls get `LC_ALL=C` in their environment; a Linux stat line with 20
  fields after `)` whose 20th is `123456` gives `start` `"123456"`, also when the name in brackets holds `) `.
  `readAsync()` gives the same entries as `read()` for the same fake output.

### Unhappy path

- **AC-11:** IF a reading shows a set entry's pid with another start time, THEN THE SYSTEM SHALL not signal it, not
  count it, and not add that process's children by the parent rule (partner of AC-2, AC-5). Unit test: the set holds
  (P, `Tue Nov 3 04:05:06 2026`); the cleanup reading shows P with `Tue Nov 3 05:00:00 2026` and its child Q; the
  fake `kill` gets neither P nor Q, and the cleanup counts 0.
- **AC-12:** IF a process was not started by this call or check (no rule brings it in), THEN cleanup SHALL leave it
  alive, also when it has the same name or the same parent as the child (partner of AC-5, AC-6). Unit test: a sibling
  entry with parent pid = driver and another pid than the child is not added. Real-process test, during the AC-6
  run: the test itself starts a detached `node` in its own session that sets `process.title = "node (vitest 9)"`
  (a child of the driver process, with no run mark); after the run it SHALL be alive; the test then kills it.
- **AC-13:** IF an entry is a protected pid, a zombie, or has `start` null, THEN THE SYSTEM SHALL not add it to the set
  and not signal it, also when it holds the own token (partner of AC-2). Unit test with a fake process io, one entry
  for each case.
- **AC-14:** IF the mark check gives a reason, THEN THE SYSTEM SHALL print the `Cleanup is off: …` line once at that
  start, set `run.cleanupOff` to the reason, start no watch and run no cleanup reading through this io, still kill
  groups, print no cleanup line, and go on with the run (partner of AC-9). Engine tests with fake process ios whose
  `markCheck()` returns `ps failed: sysmon request failed with error: sysmond service not found`, and
  `the driver's child is not visible in the process list`: the fake's `read` and `readAsync` are never called. A
  second run in the same process with the same io SHALL print the line and set `cleanupOff` again. Unit tests of
  `realProcesses.markCheck` with fake `ps` output and a fake spawn give each reason of the Contract (`sleep could not
  start: …`, a `ps failed: …` reason, `the driver's child is not visible in the process list` for an entry whose
  parent pid is not the driver, `the process list gives no start time`), and the sleep gets SIGKILL whenever it has a
  pid.
- **AC-15:** IF a reading of the watch or of cleanup gives an error, THEN THE SYSTEM SHALL stop the watch, set cleanup
  off for this io, print the cleanup-off line once, set `cleanupOff`, start no further reading through this io, and
  give the step the result of its call or check unchanged (partner of AC-1, AC-5, AC-6). Engine test with a fake
  whose second `readAsync` gives `ps timed out after 10 s`: one line, `cleanupOff` is that reason, the check result
  is the same as with cleanup on, and a later check makes no reading. Unit test: a `readAsync` that rejects with
  `boom` calls `onError("boom")` once and stops the watch; no unhandled rejection. Engine test of the cleanup half: the
  first cleanup reading shows one marked entry (killed and counted), the second gives `ps timed out after 10 s`; the
  result has `error` set, the run file holds one record with `count` 1, and `cleanupOff` is that reason.
- **AC-16:** IF no child is spawned (the no-token refusal of `callClaude`, an empty check, a check whose signal is
  already aborted), THEN THE SYSTEM SHALL start no watch and run no cleanup reading (partner of AC-1). Engine tests
  with a fake io, one per case: the refusal (outer sandbox on, no token), an empty `commands.test` at base-check
  (the skip path of `runCheck`, `src/run/checks.ts:61`), and a check started
  after the signal aborted make no reading.
- **AC-21:** IF the list does not give a start time in the expected form, THEN THE SYSTEM SHALL not invent one
  (partner of AC-10): a macOS line whose `lstart` words are `-` or a non-C date (`lun. 3 nov. 2026 04:05:06`) is
  dropped from the reading; a Linux stat line with fewer than 20 fields after `)`, or a 20th field `abc`, gives an
  entry with `start` null. Unit tests with fake `ps` output and a fake `/proc`.
- **AC-22:** IF `callClaude` or `runCheck` throws after the spawn, THEN THE SYSTEM SHALL still stop the watch and run
  cleanup before the error goes on (partner of AC-5, AC-6). Engine test with a fake io and a `callClaude` whose call
  folder cannot be written: after the error no reading starts, and the fake's `kill` got the marked entry.
- **AC-23:** IF a `ps` of `readAsync()` fails, THEN THE SYSTEM SHALL give the same reason as `read()` does (partner of
  AC-10). Unit tests with a mocked async `execFile`: a run killed by its time limit (`killed: true`,
  `signal: "SIGTERM"`) gives `ps timed out after 10 s`; ENOENT gives `ps not found`; a non-zero exit with stderr
  `bad option` gives `ps failed: bad option`; the second macOS `ps` gets only the time left of the 10 s budget.

### Edge cases

- **AC-17:** WHEN a set entry that cleanup just killed has started a new child before it died, and the next cleanup
  reading shows the killed entry (alive or as a zombie, same start) as the child's parent, THE SYSTEM SHALL add the
  child, kill it, and count it in the same record; at most 3 readings in one cleanup, stopping at the first reading
  that signals no new pid. Unit test with three fake readings.
- **AC-18:** WHEN a set entry that the reading shows alive is in the process group that the group kill just killed,
  THE SYSTEM SHALL send it SIGKILL and SHALL not count it; a cleanup that finds only such entries SHALL print nothing
  and add no record (stop1 AC-30). Unit test with a fake process io.
- **AC-19:** WHEN the driver ends by process `exit` with no live watch (a call or check is not running), THE SYSTEM
  SHALL run no reading and write no record. Unit test with a fake io.
- **AC-20:** THE SYSTEM SHALL update the docs of the Contract's "Docs" part. The test checks: the top comment of
  `src/run/process-group.ts` names `leftovers.ts`; CODEMAP.md names `leftovers.ts`; docs/GLOSSARY.md holds
  `**Own process set**`; README.md holds `2-second gap`; the CHANGELOG.md section whose heading starts with
  `## 0.6.0 — ` holds `Cleanup is off` (the test does not pin `unreleased`: defect #62); docs/defects.md has a row
  `| 63 |` with `child-processes-outlive-call` and `watch1`; docs/specs/stop1/SPEC.md has a `## Changes` entry that
  names `watch1`.

## Non-functional requirements

- The watch makes its next reading 2 s (± 0.5 s) after the last reading ended; the known limit is that gap plus the
  time of one reading.
- One reading has at most 10 s in all (stop1). `stop()` waits at most that long for a reading in flight.
- One reading of about 1000 processes takes at most 500 ms on an idle machine, on macOS and Linux (measured by hand,
  How to verify). So a cleanup that kills nothing adds at most 1 s to each call and each check command (the awaited
  reading in flight plus one cleanup reading). A lint command with `{file}` runs once per file, so 50 files can add
  up to 50 s.
- During a call or a check the driver runs no synchronous `ps`; the parse of one reading of about 1000 processes
  blocks the event loop at most 50 ms (measured by hand).
- The mark check adds at most 1 s to the first start or resume of a driver process.
- On Linux, the synchronous part of one `readAsync` reading (the `/proc` files and the parse) of about 1000
  processes blocks the event loop at most 100 ms (measured by hand).
- No new test waits on a limit shorter than 30 s; tests that do not use `realProcesses` run no `ps`.

## Out of scope

- **The known limit:** a process with no visible mark whose parent started it and ended inside one 2-second gap (or
  before the first reading ended) is not found. Not solved here; written in README.md.
- A pid that the system gives to a new process within the same second as the old one started (macOS `lstart` has 1 s
  steps), or in the few milliseconds between a reading and the kill.
- `run --stop` and the stop mark; cleanup at `--resume` after a killed driver; a driver killed with SIGKILL (its
  leftovers stay); any new field in `run --status` or `run --stats`; a CI step; keeping the machine awake; a load
  limit; anything for other models.
- Reading the environment of another process in a new way (sudo, a debugger, a private API).
- Cleanup where the process list is closed (a closed sandbox, `/drive` in the OS sandbox): the driver only says that
  cleanup is off.
- Commands the driver runs itself outside a call or a check (`git`, its hooks): no watch.
- AC-17 finds a child of a killed entry only while the next reading still shows the killed entry. Usually the system
  gives the child to PID 1 at once, and then only a visible mark brings it in.
- A leftover outside the group that holds the stdout or stderr pipe of the call or check. `runCheck` waits for
  `'close'` (`src/run/checks.ts:95`) and `callClaude` waits for execa; after the child's exit the timeout kills
  nothing (`src/run/process-group.ts:57-58`). So such a leftover keeps the call or check from ending, and cleanup
  does not run. This is today's behaviour; this stage does not change it.
- Calls or checks that run at the same time: they run one at a time today; the set is per call or check, but the mark
  rule uses one own token per driver.

## How to verify

```bash
pnpm typecheck
pnpm build
pnpm vitest run -t "watch1 AC-"     # every criterion, all three projects; the real-process tests need an open process list
pnpm test                           # stop1, v04 and the rest stay green; runs no test of engine-leftovers.test.ts
pnpm test:procs                     # the real-process tests (AC-6, AC-7, AC-8, AC-12); red, not skipped, where the list is closed
.claude/bin/trace --terms watch1
.claude/bin/trace watch1
# Manual, once, from a terminal outside any sandbox (the live check):
#   1. agent-stack run quick "<x>" in a repo whose test command is: node launch.mjs
#      launch.mjs spawns, detached and with stdio 'ignore', a node that sets process.title = "node (vitest 9)" and waits;
#      launch.mjs itself stays alive 5 s after the spawn (setTimeout), then exits.
#   2. while the check runs: ps -A -o pid=,ppid=,lstart=,command= | grep 'vitest 9'   shows the node with the same lstart twice, 2 s apart
#   3. after the check: the driver prints "Cleanup after ... (check): killed 1 leftover process of this run: node (vitest 9) (...)",
#      and ps no longer shows it.
# Manual, once: inside a closed sandbox, agent-stack run quick "<x>" prints "Cleanup is off: ..." once at the start.
# Manual: time one reading with about 1000 processes (NFR 500 ms), the parse alone (NFR 50 ms),
#   and one realProcesses.markCheck() (NFR 1 s).
```

## Changes

None: this is the first version.
