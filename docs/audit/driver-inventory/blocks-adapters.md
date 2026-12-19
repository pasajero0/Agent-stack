# Inventory: `src/run/blocks/` and `src/run/adapters/`

Read on 2026-12-15, branch `release/0.6.15`. HEAD was `1ded9975` at the start; the commit `18b28f7a` arrived
during the reading and changes only files under `docs/` (no file under `src/`). The design was read from
`.claude/tmp/line-settings-draft.md`; that commit also adds `docs/line-settings.md`, which was not compared with
the draft. Every file of the two folders was read in full:
16 files / 2,206 lines in `blocks/`, 31 files / 3,725 lines in `adapters/`, 5,931 lines in all (`wc -l`).
Nothing was run or tested. Each claim comes from the code at the line given.

How to read the references: in a table row, `:16` is line 16 of that row's file. Another file is named in full.
Paths are relative to `src/run/`.

What the three answers in "Brick as it is?" mean here:

- **yes**: the file takes plain inputs (paths, strings, config values). It needs no `Ctx`, no `RunFile`, no step name.
- **change**: the work is general, but the signature takes `Ctx`, `RunFile` or `CycleRecord`, or it returns a
  `StepEvent`, or it holds a closed list of today's names. The change is to narrow the input or the output.
- **no**: the content is the shape of today's run: step names, mode handlers, or the whole text of one step.

`Ctx` is the object every step handler gets (`adapters/run/context.ts:16-48`). It holds the whole run file
(`run: RunFile`, `:20`), the mode's step handlers (`mode: ModeSteps`, `:21`), the config, the prompter, the
progress writer, the process list and the abort signal. `Next` and `StepKind` are closed lists of today's step
names (`core/types/types-steps.ts:5-22`, `core/config/lists.ts:37-52`).

## 1. One row per file

### `blocks/check/` (10 files, 1,388 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `blocks/check/checks.ts` | 219 | Runs one command through `bash -c`; gives exit code, output tail, failing lines. | yes | — (plain inputs, `:77-85`). Type `CheckResult` (`:8`). | Failure marks of vitest, jest, TAP and go test (`:16`). At most 40 failing lines of 300 characters (`:13-14`). Tail of 50 lines (`:10`). Path of `verify.log` under `.claude/tmp/<stage>/` (`:145-156`). Lint `{file}` placeholder; the driver quotes the file (`:206-219`). A red check whose failed tests all hit a test time limit gets a flag (`:131`). |
| `blocks/check/driver-check.ts` | 254 | Wraps one check: allow list, process watch, load sensor, progress lines, one rerun when hung. | change: it takes the whole `Ctx`. It needs run id, stage, two time limits, output, progress, process list and signal. | `Ctx` (`:9`, `:78`). `ctx.run.id` (`:82-83`), `ctx.run.stage` (`:228`), `ctx.cfg.checkTimeoutMin`, `checkSilentMin` (`:50`). `Interrupted` (`:133`), `resumeHint` (`:196`). `CheckNote.final` and `.measure` name today's steps (`:21-26`). The loop catches `CommandRefused` and makes it gate:limit `refused-command` (`:175-176`). | Only `.claude/bin/…` commands get `AGENT_STACK_RUN` (`:82`). For `.claude/bin/verify [--dry] [ids]` it reads the plan file and checks each task's verify against the allow list first (`:201-236`). Verify exit 3 is a refused command, not a red check (`:115`, `:238-254`). A silent check runs once more (`:104-108`). In a split command a red part does not stop the later parts; a timed-out part does (`:143-172`). |
| `blocks/check/frozen-config.ts` | 131 | Says which files are check configs, and whether a config change only lists new tests. | yes | — (plain inputs, `:129`). The design draft names this file for replacement by `file-changed` (`.claude/tmp/line-settings-draft.md:78-79`). | The list of check configs: CI workflows, vitest, jest, playwright, eslint, biome, pytest, tox, ruff, golangci, clippy, pnpm workspace (`:11-29`). Only test runner configs can pass as "adds new tests" (`:50`). The list must be one entry per line under `include: [` and similar keys (`:67`, `:81-95`). An entry must be a new regular test file, with no glob (`:103-126`). |
| `blocks/check/frozen-manifest.ts` | 100 | Lists what changed in a `package.json`: scripts, dependencies, check settings. | yes | — (plain inputs, `:71`). | Only `package.json` is a manifest (`:29`). Seven dependency sections (`:13-21`). Settings `jest`, `eslintConfig`, `mocha`, `ava` (`:24`). A changed or removed base script is a change; a new script is not (`:81-84`). Values are cut to 80 characters and keyed by hash (`:27`, `:54-59`). |
| `blocks/check/frozen.ts` | 98 | Finds tests a task made weaker, changed check configs and manifest changes since a base commit. | yes. It returns lines, not an exit code. | `ListedChange`, a field of the implement role's output (`:10`, `:89`). Else plain inputs (`:44`). | Weaker means fewer tests, fewer assertions or more skip marks (`:26-37`). Regexes for tests and assertions of JS, Python, Go, Rust (`:18-19`). Only files that exist at the base count (`:47`). A binary file is not counted (`:59`). A listed change covers a deleted file or fewer tests, never a skip mark, a config or a manifest (`:84-98`). |
| `blocks/check/related-files.ts` | 186 | Finds the test files that import a changed source file directly; builds the related command. | yes | — (plain inputs). | Source file extensions (`:17`). A `*.config.*` file has no related test (`:20`). Only static relative imports of JS and TS are read (`:29`). `./a.js` means `a.ts` (`:34`). A helper test file is left out (`:171-172`). A shell script is found by its file name in a test's text (`:127-141`). Another language or `compilerOptions.paths` means "cannot analyse" (`:105-116`). `{files}` placeholder (`:182-186`). |
| `blocks/check/skip-marks.ts` | 8 | Builds one regex of skip marks from the shared list. | yes | — | Uses the `js` field of each mark in `src/shared/skip-marks.ts` (`:8`). |
| `blocks/check/task-changes.ts` | 46 | Filters a task's test changes by what the human allowed; builds the feedback text. | change: it takes a `CycleRecord`. It needs only the base commit and the allowed list. | `CycleRecord.taskBase` (`:14`, `:23`, `:37`), `.allowedChanges` (`:15`, `:32`). `ListedChange` (`:7`). | An allowed change is not reported again (`:15`, `:32`). Titles that name an AC id are read from the diff, not from the role's list (`:22-30`). The feedback text names `TEST_CONFLICT` (`:43`). |
| `blocks/check/task-core.ts` | 81 | Helpers of the task steps: the task record, its base, lint items, timeout error. | no: five of eight functions read today's task record or config (`taskOf`, `baseOf`, `buildItems`, `lintItems`, `taskRelatedSources`, `:17-50`). The other three (`:56-81`, 30 lines) are used by `driver-check.ts` and need only stage, limits and the resume hint. | `Ctx`, `CycleRecord`, `CheckItem` (`:11-12`). `ctx.run.next` (`:18`), `ctx.run.tasks` through `findTask` (`:19`), `ctx.run.stage` (`:57`). `ctx.cfg.commands.lint`, `.related`, `lintMatch`, `testGlobs` (`:37-49`). | `pnpm build` runs first when this package's own `dist/` is old (`:31-33`). An empty lint is one skipped entry (`:38`). The verify lock `.claude/tmp/<stage>/.verify.lock` is removed after the driver kills verify (`:56-61`). A timed-out check counts no attempt (`:70-80`). |
| `blocks/check/test-files.ts` | 265 | Changed test files, the test-file command and its split, the record of green runs. | change: the green record reads and writes `run.greenRuns`; one path list is this repository's. The other functions take plain inputs. | `RunFile.greenRuns` (`:132-135`, `:171-176`). `listRuns`, `readRun` (`:241-242`). | A file that matches only a folder glob is a helper, not a test file (`:35-39`). A command is split at 3,500 characters, the allow-list limit (`:58`). Failing files are read from vitest `FAIL path > test` lines (`:86-101`). `pnpm <script>` covers a command that is one ` && ` part of the script (`:142-153`). A green is reused for the same tree, or a tree that differs only in `docs/metrics/*.csv` (`:222`, `:234-251`). Look-back of 20 runs (`:197`). |

### `blocks/gate/` (2 files, 300 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `blocks/gate/card.ts` | 196 | Builds, keeps and prints a gate card; parses the answer word; runs the answer loop. | change: `gate` is the closed list `CardGate` of today's eight gates; `answerLoop` returns a `StepEvent`; the card is kept in `ctx.run.card`. | `Ctx` (`:7`). `CardGate` (`:74`; `core/types/types.ts:159`). `StepEvent` (`:9`, `:169`). `ctx.run.card` (`:45`, `:88`, `:100`), `ctx.run.id`, `.stage` (`:91-92`), `ctx.run.humanDecisions` (`:108`), `ctx.answering` (`:102`, `:139`). | Answers approve (a), reject (r, text follows), cancel (c) (`:128-132`). A long fact is cut at 100 characters on the terminal (`:12`). A word that is not on the card is refused (`:33-42`). Under `--answer`, a card that was never shown refuses the answer (`:87-104`, `:191-196`). |
| `blocks/gate/common.ts` | 104 | Waits for one answer, writes the gate record, reads a comment, builds the cost line. | change: narrow `Ctx`. `humanFeedback` and `fixComment` (`:70-96`, 26 lines) are "no": they name gates and decisions of today's flow. | `Ctx` (`:9`). `ctx.run.gates` (`:52`), `ctx.run.humanDecisions` (`:54`), `ctx.run.next` (`:48`), `ctx.answering`, `ctx.prompter.left` (`:45`), `ctx.answered`, `ctx.answerSource` (`:35-41`). `StepEvent` `no-input` (`:57`). Gate names as strings: `gate:spec-approve`, `gate:limit` (`:78-79`), `gate:accept`, `gate:measure` (`:94`). `run.costUsd`, `.calls`, `.costUnknownCalls`, `.fuse` (`:99-104`). | Extra `--answer` lines refuse the gate before anything is written (`:44-51`). A decision clears the list of human decisions (`:54`). A spec-approve reject's comment goes to the spec role; a gate:limit retry comment with reason `decision` goes to the spec or plan role (`:74-86`). Fix task `fix-<k>` belongs to the k-th accept reject or measure fix (`:92-96`). |

### `blocks/role/` (4 files, 518 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `blocks/role/call-attempt.ts` | 147 | One agent call: fuse check, call count, watch, cost; restarts on silence or network failure. | change: it calls `callClaude` directly (`:6`, `:112`), it is keyed by the closed `Role` list, and it reads and writes run file fields. | `Ctx` (`:16`). `run.calls` (`:98`), `run.fuse` (`:100`), `run.next` (`:89`, `:101`), `run.costUsd`, `.costUnknownCalls` (`:141-142`), `run.quietStops` (`:90`). `writeRun` (`:91`, `:99`). `parseTaskStep(ctx.run.next)` (`:89`). `validateOutput(role, v)` (`:122`). `Model` from the Claude adapter (`:8`). | A network failure waits 30 s and calls again, at most 2 more times, with no attempt counted (`:27-46`). A silent call is started again once, then ends as a timeout (`:72-82`). An unknown cost is counted apart, never as $0 (`:141`). The run file is written before the call so the count survives a kill (`:98-99`). |
| `blocks/role/call-limits.ts` | 54 | Says if the fuse is reached; builds the call spec and the limits of a role. | change: the output schema is looked up by role name (`:42`), not given; `implement` and `scout` are named in code. | `RunFile.fuse`, `.calls`, `.costUsd` (`:12-24`). `Role`, `roleSchemas` (`:6-7`, `:42`). `CallSpec`, `CallCommands`, `Model` from the Claude adapter (`:5`). `Ctx` (`:41`). | The scout gets at most 3 minutes and 20 turns (`:27-39`). The dollar budget is passed only with a `usd` fuse (`:20-24`). Effort goes only to implement and scout (`:49-53`). |
| `blocks/role/call.ts` | 152 | Turns a call outcome into ok, fuse or failed; reruns on a schema mismatch. | change: default model `"opus"` (`:140`); error texts name `run.next`; denials go into `run.humanDecisions`. | `Ctx` (`:12`). `run.next` (`:99`, `:101`, `:125`, `:149`). `run.humanDecisions` (`:69`, `:119`). `Role` (`:9`). `Model` (`:8`). The implement step catches `NetworkStop` and stops at gate:limit (`:22-24`). | A schema mismatch is rerun once; a second one ends the run with exit 1 (`:92-127`). A judgment role (clarify, spec, plan, review) has no attempts: an early end is rerun once with the reason as feedback (`:130-151`). The scout's call is one attempt and never throws (`:44-73`). Denials are kept only from a parsed `ok` (`:69`, `:119`). |
| `blocks/role/role-bounds.ts` | 165 | Keeps a role inside its bounds: undoes a commit, a branch switch and out-of-bounds edits. | change: `role` is typed `"spec" \| "plan"` (`:108`); `boundedRole` returns a `StepEvent` and calls `toLimit` (`:143`, `:153`). `requireClean`, `requireBranch`, `under`, `withFeedback`, `undoOutside` are usable as they are (`:19-29`, `:88-103`). | `Ctx` (`:9`). `StepEvent` (`:11`), `toLimit(ctx.run, "fuse" \| "decision", role)` sets `run.limitReason` and `run.returnTo` (`:143`, `:153`; `core/rules/to-limit.ts:8-12`). `run.humanDecisions` (`:138`, `:152`, `:155`). | A role must not commit or switch branch; the driver undoes both and keeps the edits (`:35-56`). `.claude/tmp` is unstaged after a role's `git add -A` (`:53`). Two rounds: a violation is undone and the role runs once more with feedback (`:136-159`). A role that asks instead of delivering goes to the limit (`:150-154`). The denials of an undone call are dropped (`:138`, `:155`). |

### `adapters/claude/` (6 files, 496 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/claude/args.ts` | 115 | Builds the argv, the env and the scope of one `claude -p` call. | change: the tools and the permission mode come from a table keyed by today's six role names (`:36-44`), not from the caller. | `Role` (`:8`). `ROLE_TOOLS` (`:36-44`). `spec.role === "implement" \|\| "scout"` (`:91`), `=== "implement"` (`:110`). | Tools per role (`:36-44`). The plan role cannot write; the driver writes the plan file (`:39-40`). Implement may run: the lint prefix, read-only git, the verify exactly, test files; never the test command (`:46-55`, `:112`). Connectors, auto-memory and git instructions are off (`:24-28`). Bash returns to the project folder (`:34`). Only project and local settings; the user's CLAUDE.md is excluded (`:101-107`). |
| `adapters/claude/claude.ts` | 139 | Starts `claude`, reads the stream, enforces time limits, classifies the end, writes the call record. | change: the loop warning is tied to `role === "implement"` (`:59`); the record file is named by the role (`:131`). | `spec.role` (`:59`, `:131`). `CallOutcome` (`:14`). `classify`, `statsKind` live in `core/rules/call-result.ts` (`:13`). | A silent call is stopped only when no Bash tool is open (`:80-90`). The loop warning is for implement only (`:59-65`). The prompt goes on stdin, never to disk (`:37`). The whole process group is killed on timeout, abort and end (`:73-79`, `:93`). |
| `adapters/claude/result.ts` | 70 | Reads stream events: open Bash tools, repeated tool calls, the last `result` event. | yes | — | The same tool call 5 times in a row is a loop (`:27`). |
| `adapters/claude/stream-lines.ts` | 49 | Makes one progress line per tool call; splits a stream into lines. | yes | — . `cutTarget` is imported by `blocks/check/driver-check.ts:13` and `flows/task-cycle/checks.ts:11`; it is a text helper, not Claude code. | A tool target is cut to 80 characters (`:8`). |
| `adapters/claude/test-permissions.ts` | 38 | Builds implement's Bash permission entries for the test-file command. | yes | — (plain inputs, `:7-10`). | Only test file paths, never a folder: `tests/*` becomes `tests/*.*` (`:16-22`). Each pattern twice: the file, and the file with `-t <name>` (`:28-29`). |
| `adapters/claude/types.ts` | 85 | Types of one call: spec, io, scope, model names. | change: `CallSpec` is a union keyed on role names (`:33-36`); `Model` is three Claude names (`:7`). | `Role` (`:5`, `:33-36`). | `commands` only for implement; `effort` only for implement and scout (`:29-36`). |

### `adapters/env/` (4 files, 301 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/env/deprecated.ts` | 111 | Finds files marked `@deprecated delete:` and the files that still import them. | yes | — (takes a folder). Its lines go on the accept card (`flows/gates/accept.ts:78`). | The implement role cannot delete a file, so it marks one (`:2-4`). The mark is on line 1, or line 2 after `#!` (`:22-26`). Importers are found only by relative imports in JS and TS (`:63-65`, `:76-101`). |
| `adapters/env/env.ts` | 30 | Records platform, Node, agent-stack and `claude` versions at the run start. | change: it starts the `claude` binary itself (`:14-17`), outside `adapters/claude/`; the field is named `claude` (`core/types/types-modules.ts:64`). | `RunEnv` (`:8`). | A failing `claude --version` gives null, never an error (`:12`, `:26-28`). |
| `adapters/env/stale-build.ts` | 48 | Says when this package's own `dist/` is older than its `src/`. | yes. It acts only in a repository named `@pasajero_0/agent-stack` (`:5`, `:25`). | — | An old or missing `dist/index.js` means the checks must build first (`:26-30`, `:46-48`). |
| `adapters/env/timing.ts` | 112 | Opens and closes step time entries; estimates work time from earlier runs. | no: the estimate is a sum over six fixed step kinds (`:45`, `:86-87`), and step names are parsed by the transition table's `parseNext` (`:14-15`). `openStep` and `closeStep` (`:18-28`) need only a step name. | `RunFile.steps` (`:18-28`), `.mode === "task"` (`:86`), `.estimateSec` (`:110`), `.status` (`:57`). `Next`, `StepKind`, `parseNext` (`:6-8`). `measureEntry` serves gate:measure (`:34-43`). | In task mode the estimate has no review time (`:86`). Only finished runs give data (`:57`). |

### `adapters/git/` (2 files, 343 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/git/git-index.ts` | 44 | Runs git with a temporary index, so the real index stays untouched. | yes | — | When `.gitignore` ignores `.claude/`, the exclude of `.claude/tmp` is dropped (`:40-44`). |
| `adapters/git/git.ts` | 299 | Git helpers: status, diff, branch, commit of exact paths, commit header, slug. | yes | — . `RunError` only (`:6`). | `.claude/tmp/` is left out of every status, diff and commit (`:8-9`, `:52-54`, `:73`, `:132`, `:223`). A commit takes exactly the given paths (`:222-237`). The header follows commitlint: lower case, no period, 100 characters at most (`:274-281`). A stage or type prefix the model repeated is removed (`:262-272`). A slug is 40 characters at most (`:287-299`). |

### `adapters/load/` (3 files, 197 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/load/load-guard.ts` | 114 | Reads the machine load; warns, pauses a step, and stops the run when load stays high. | change: it takes `Ctx`, holds a list of eight step kinds (`:16`) and returns a `StepEvent` through `toLimit` (`:86`). | `Ctx` (`:11`). `StepKind`, `StepEvent` (`:13`). `PAUSED` list (`:16`). `toLimit(ctx.run, "load", ctx.run.next)` (`:86`). `ctx.run.steps` (`:29-30`), `ctx.run.loadStop` (`:84`), `ctx.run.cleanups` (`:50`), `ctx.run.id` (`:46`). | Above `run.maxLoad`: clean up this run's processes, wait for a load below `run.loadResume`, stop after the hold time (`:107-114`). A base check red by test time limits waits for a low load before its rerun (`:94-101`). |
| `adapters/load/load-source.ts` | 45 | Reads the 1-minute load average; holds the three wait times. | yes | — | Readings every 60 s during a check, every 30 s in a pause; the pause holds 10 minutes (`:38-40`). No load on Windows (`:36`). |
| `adapters/load/load-valve.ts` | 38 | Adds `--maxWorkers=2` to a vitest command. | yes | — | Only vitest, direct or as a `pnpm <script>` whose script is one vitest command (`:6-10`, `:29-38`). A command that sets its workers is unchanged (`:7`, `:30`). |

### `adapters/process/` (8 files, 1,305 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/process/child-watch.ts` | 85 | Starts the process watch of one child and cleans up after it. | change: it takes `Ctx`. It needs run id, process list, output, progress and a place for the record. | `Ctx` (`:18`). `ctx.run.id` (`:42`, `:84`), `ctx.run.next` (`:66`), `ctx.run.cleanups` (`:68`), `ctx.run.cleanupOff` (`:32`). | A reading error turns cleanup off for the rest of the process (`:30-33`, `:73`). At resume, the leftovers of a killed driver of this run are killed (`:82-85`). |
| `adapters/process/keep-awake.ts` | 296 | Keeps the machine awake during a step and for a limited time at a gate. | yes | No flows type. It reads the run store: `run.status` `waiting` and `running`, the lock (`:195-203`); pid file `awake.pid` in the run folder (`:166`). The interface has `step()` and `gate()` (`:227-236`). | macOS `caffeinate -i -s`, Linux `systemd-inhibit` (`:24-34`, `:156-161`). At a gate the hold ends after `run.awakeAtGateMin`, or 12 hours (`:164`, `:288`). Only a pid whose command is one of the two tools is killed (`:90-99`, `:114-136`). The new hold starts before the old one stops (`:249-284`). |
| `adapters/process/leftovers.ts` | 208 | Builds the run mark, scans for marked processes and kills leftovers. | change: `cleanupRecord` takes `step: Next`, the closed list of today's step names (`:9`, `:186`). | `Next` (`:9`, `:186`). Run id format `r-YYYYMMDD-HHMMSS` in the mark (`:60`). | The mark is `<run id>:<driver pid>` in `AGENT_STACK_OWNER`, at most 8 tokens (`:60-73`). Pid 1, the driver and its ancestors are never killed (`:117-126`). At most 3 scans per cleanup (`:102`, `:157`). A record keeps at most 20 names (`:104`). |
| `adapters/process/outer-sandbox.ts` | 76 | Detects a macOS sandbox around the driver; gives the call a token from a file. | yes. It is Claude knowledge that lives outside `adapters/claude/`. | — . Called only by `adapters/claude/claude.ts:30-33`. | Inside a sandbox `claude` cannot read the login and cannot start its own sandbox (`:2-5`). The OS is asked, not an env variable (`:28-41`). A credential already in the env wins over the token file (`:72-76`). |
| `adapters/process/proc-list.ts` | 298 | Reads the process list on macOS (`ps`) and Linux (`/proc`); parses it. | yes | — . Type `ProcEntry` from core (`:9`). | The run mark is read from each process's environment (`:62-75`, `:239`). One reading has 10 s (`:28`). The mark check: a test child must be visible with its start time (`:281-297`). Windows is not supported (`:256-259`). |
| `adapters/process/process-group.ts` | 72 | Kills the process group of a detached child; keeps the set of live groups. | yes | — | Pid 0, 1 and the driver's own pid are never signalled as a group (`:25`). A group is signalled after its child ended only once (`:65-70`). |
| `adapters/process/process-watch.ts` | 151 | Collects the processes one child started, by reading the list every 2 s. | yes | — . Types `OwnSet`, `ProcEntry` from core (`:9`). | A process joins by the child rule, the mark rule or the parent rule (`:16-18`, `:28-64`). A reading error stops the watch (`:100-106`). |
| `adapters/process/signals.ts` | 119 | On SIGINT, SIGTERM, SIGHUP or a crash: aborts, kills live groups, cleans up, records. | change: a live watch holds a `RunFile`; the end path writes `run.cleanups` and reads `run.next` (`:15-22`, `:48-55`). | `RunFile` (`:9`). `w.run.next`, `w.run.cleanups`, `writeRun` (`:48-55`). | A second signal exits at once (`:97`). The process list is read once more before the first signal kills the groups (`:72-84`, `:99`). |

### `adapters/prompts/` (4 files, 529 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/prompts/prompt-load.ts` | 125 | Loads skills and agents from `.claude/`; wraps outside text in data tags. | yes | — (plain inputs). | A skill is `.claude/skills/<name>/SKILL.md`, an agent `.claude/agents/<name>.md` (`:19`, `:44`). `$ARGUMENTS` and `${CLAUDE_SKILL_DIR}` are filled (`:23-26`, `:91`). A file without a needed section stops the run (`:47-48`, `:89-90`). The portability skill must have `## Known differences` (`:98-100`). CODEMAP sections `## Blocks` and `## Architecture card` go into prompts (`:53-78`). A data tag cannot be closed by its own text (`:121-125`). |
| `adapters/prompts/prompts-brief.ts` | 42 | The whole prompt of the plan role for a task brief. | no (it is content, not a brick): the rules of one step are written in code (`:13-22`). | No flows type. The text names the next step ("before implement", `:28`). | The brief fields and their limits (`:15-20`). The verify must come from the allow list (`:36`). No file is changed by the role; the driver writes and commits the brief (`:28`). |
| `adapters/prompts/prompts-task.ts` | 159 | The whole prompts of the implement and review roles. | no (content): each function is the text of one step and takes that step's data. | Imports `CallCommands` and `allowedCommandLines` from the Claude adapter (`:5-6`). The text names today's order: "The driver, not you, runs the checks, the review and the commit" (`:52`), "The driver has run the checks and cut this diff" (`:129`). Agent files `implementer`, `code-reviewer` (`:47`, `:125`). | Run only the test files of the own task, never a folder or the suite (`:69-72`). Files change only with Write and Edit, never with Bash (`:78`). A skill never makes the role ask, start subagents or commit (`:13-14`). A task with no criteria is judged against its text (`:141-143`). The implementer's report is "unverified claims" for the reviewer (`:153-154`). Human answers change the task text (`:144-146`). |
| `adapters/prompts/prompts.ts` | 203 | The whole prompts of scout, clarify, spec and plan; criterion text; risk words. | no (content). `criterionText` and `isRisky` (`:168-203`) are plain helpers. | No flows type. The text names steps and gates: "clarify, then spec, then plan" (`:15`), "spec-approve card" (`:61`), "before the accept gate" (`:130`). `AnswerRecord` (`:2`). Skills `grill`, `spec`, `plan` (`:22`, `:48`, `:122`). | Scout: at most 30 entries (`:16`). Spec: size budget is soft (`:53`); review loop of at most 3 full passes (`:61`); skip the step "Hand over" (`:86`). Plan: no task that only runs every check; a verify runs only the task's own tests (`:130-132`); ids `subtask-1…` (`:154`); a documents-only task has an empty `ac` (`:162`). 15 risk words (`:182-198`). |

### `adapters/run/` (4 files, 554 lines)

| File | Lines | What it does | Brick as it is? | What ties it to today's flows | Task knowledge inside |
| --- | --- | --- | --- | --- | --- |
| `adapters/run/context.ts` | 137 | Defines `Ctx`, the step handler type and the interface a mode implements. | no: it is the interface of today's flows. `Interrupted`, `resumeHint`, `cancelHint` (`:116-121`, `:134-137`) are usable as they are. | `Ctx` (`:16-48`), `StepHandler` (`:51`), `ModeSteps.handlers` keyed by `StepKind` (`:101-113`), `TaskInfo` (`:56-72`), `CheckItem` labels (`:74-79`), `StartInput`, `StartPlan` (`:82-99`), `newTask`, `findTask` on `CycleRecord` (`:123-131`). | A task has tier, complexity, risky, fix, verify, checkCmd and an optional brief (`:56-72`). Six check labels: build, test, test-files, related, lint, verify (`:75`). |
| `adapters/run/gate.ts` | 107 | The prompters: terminal, file, `--answer` lines, none. | yes | — | `AGENT_STACK_GATE_INPUT` names an answers file (`:103`). `--answer` lines are never mixed with the terminal (`:35`). No input gives null; the caller exits 3 (`:6`). |
| `adapters/run/plan-file.ts` | 219 | Reads and checks the plan file (`subtasks.json`) and the spec's criterion ids. | change: `requirePlanOnResume` names seven steps of today's story flow and reads five run file fields (`:192-205`). The parsers take plain text. | `RunFile.mode`, `.stage`, `.next`, `.returnTo`, `.specApproved` (`:200-205`). `BEFORE_PLAN` step names (`:193`). `RunConfig.specsDir` (`:40`). | A task needs id, `ac`, tier S/M/L, complexity, verify, `passes: false` (`:83-114`). Tier L needs a `splitReason` of 80 characters at most (`:101-106`). Reserved ids are refused (`:90`). A verify that cannot fail is refused: 12 patterns (`:58-72`). Every spec criterion must be covered by a task (`:124-126`). A plan in progress is not re-checked by newer rules (`:116-120`). The plan is checked against the approved spec blob (`:159-165`). |
| `adapters/run/progress.ts` | 91 | Writes `now.json` and `progress.log`; prints "still running" lines. | yes | — (takes folder, run id, a step name as a string, `:24-29`). | A "still running" line after 30 s without a progress line (`:10`, `:50-74`). A write failure never stops the run (`:87-89`). |

## 2. The three blocks

No block has one single entry that a line file could name today. Each is a set of functions that the step
handlers in `flows/` put together. The lists below say what exists.

### check

**Entry functions.** `runCheckStep(ctx, cmd, what, { note, onTimeout })` is the one entry for a check a step runs
(`blocks/check/driver-check.ts:126-136`). `runCheckParts` runs the parts of a split command (`:143-172`).
`driverCheck` is the layer under both (`:78-117`). `runCheck` is the bare spawn (`blocks/check/checks.ts:77-142`).
`requireAllowed` asks the allow list alone (`driver-check.ts:193-198`).

**Inputs.** The command text. `what`: the name used in a refusal. `note`: number, count, `final`, `rerun`,
`measure`, `part` (`driver-check.ts:17-29`). `onTimeout`: `"keep"`, or `{ throw: <step name>, extra }` (`:120`).
From `Ctx`: project folder, run id, stage, `checkTimeoutMin`, `checkSilentMin`, signal, output, progress, process
list, load settings.

**Outputs.** `CheckRun`: `cmd`, `exit`, `skipped`, `tail`, and the flags `failing`, `timeoutsOnly`, `aborted`,
`timedOut`, `silent` (`checks.ts:48-60`). It throws `Interrupted` on an abort (`driver-check.ts:133`), a
`RunError` with the resume hint on a timeout (`:134`; `task-core.ts:74-80`), `CommandRefused` on an allow-list
refusal (`:197`, `:115`), and a `RunError` when the allow-list check itself fails (`:196`).

**What a step in a line file would have to give it.** The finished command text; a name for messages; what a
timeout means. The block has no table from a name such as `verify` or `lint` to a command. The six labels are in
`adapters/run/context.ts:75`. The helpers that fill a command are in this folder: `lintRuns` for `{file}`
(`checks.ts:206-219`), `testFileCommands` (`test-files.ts:76-78`), `relatedCommand` for `{files}`
(`related-files.ts:182-186`). The code that picks the commands of a step and their order is in `flows/` (not read).

**What it does that "run a command and read the exit code" would not do.**

1. It asks the allow list before the command runs; for a verify command it also checks each task's verify from the plan file (`driver-check.ts:223-236`).
2. It runs the command in its own process group and kills the group on timeout, abort and end (`checks.ts:89`, `:101-109`).
3. It has two time limits: the full one and a silence limit (`checks.ts:112-113`). A silent check is run once more (`driver-check.ts:104-108`).
4. It watches the processes the command starts and kills the leftovers after it (`driver-check.ts:49-68`).
5. It sets the run mark `AGENT_STACK_OWNER` on every check, and `AGENT_STACK_RUN` only on harness scripts (`driver-check.ts:81-84`).
6. It reads the machine load once a minute and gives a vitest command two workers (`driver-check.ts:54`, `:100`).
7. It prints a start line, "still running" lines and an end line with the time (`driver-check.ts:95-98`, `:113`).
8. It tells five endings apart: green, red, timed out, aborted, refused. Verify exit 3 is "refused" (`driver-check.ts:115`, `:133-134`).
9. It keeps the last 50 lines and up to 40 failing-test lines of a red check (`checks.ts:129-132`).
10. It removes the verify lock after it killed verify (`task-core.ts:56-61`).

In the same folder, but not called by the entry: the reuse of an earlier green run (`test-files.ts:132-216`), the
frozen-test comparison (`frozen.ts:44-70`), and the search for related test files (`related-files.ts:122-125`).

### role

**Entry functions.** `roleCall` for the implement role (`blocks/role/call.ts:80-128`). `judgeCall` for clarify,
spec, plan and review (`:135-152`). `oneCall` for the scout (`:44-73`). `boundedRole` wraps a spec or plan call
with the bounds check (`blocks/role/role-bounds.ts:132-161`). Guards before a call: `requireBranch` (`:88-92`),
`requireClean` (`:25-29`).

**Inputs.** `target`: the role name, and `commands` for implement (`call-limits.ts:10`). `model`. `prompt`: a
string, or for `judgeCall` a function of the feedback (`call.ts:138`). `parse`: turns the structured output into
a value or an error text (`call.ts:85`). `effort`, optional. For `boundedRole`: the start mark (HEAD and branch),
`inBounds`, `check`, `decisions`, `accept`, `afterFail`, `finalText` (`role-bounds.ts:106-126`). From `Ctx`:
`maxTurns`, `stepTimeoutMin`, `quietTimeoutMin`, the fuse, the env, the signal.

**Outputs.** `RoleResult<T>`: `ok` with the parsed value, `fuse` (before the call or in the middle of it), or
`failed` with a message and the ending `turns`, `exec-error` or `timeout` (`call.ts:14-19`). `boundedRole` returns
a `StepEvent` (`role-bounds.ts:132`). Thrown: `Interrupted`, `RunError`, `NetworkStop`. Written to the run file:
`calls`, `costUsd`, `costUnknownCalls`, `humanDecisions`, `quietStops`. Written to disk:
`calls/<n>-<role>.json` (`adapters/claude/claude.ts:129-137`).

**What a step in a line file would have to give it.**

- A role name. Today it must be one of six: `clarify`, `spec`, `plan`, `scout`, `implement`, `review` (`core/config/lists.ts:12`). The name picks the tools and the permission mode (`adapters/claude/args.ts:36-44`), the output schema (`call-limits.ts:42`), the validator (`call-attempt.ts:122`) and the limits (`call-limits.ts:31-39`). The draft's names `implementer` and `code-reviewer` are agent file names (`adapters/prompts/prompts-task.ts:47`, `:125`), not role names.
- A model, and an effort for implement and scout. Today they come from `gates.json → routing` by tier and complexity (`flows/task-cycle/implement.ts:149`, `:161`), or the model is fixed to `"opus"` (`call.ts:140`; `flows/task-cycle/review.ts:99`).
- The prompt text. Today a builder per role makes it from the step's data (`adapters/prompts/`). The block takes only the finished string.
- A parser for the output. Today each caller passes its own (`parseImplement`, `parseReview`, … in `flows/`).
- For implement: the commands `test`, `lint`, `verify`, `testFile`, `testGlobs` (`adapters/claude/types.ts:10-18`).
- A `skill` has no input today. The prompt has one fixed line about "a skill the task names" (`prompts-task.ts:13-14`), and the Skill tool is on for plan, implement and review (`args.ts:40-43`).
- A stop "raised by the role" (`signal: role-status`) has no place in the block. The block returns the parsed value; the caller reads its status word.

**What it does that "call the agent with a prompt" would not do.**

1. It checks the fuse before each call and passes the dollars left as a budget (`call-attempt.ts:97`; `call-limits.ts:20-24`).
2. It counts the call and writes the run file before the call starts (`call-attempt.ts:98-99`).
3. It asks for structured output by a JSON schema, validates it, parses it, and reruns once on a mismatch (`call.ts:92-127`).
4. It sorts the ending into nine kinds and acts on each: infra stops the run with a resume hint; a network failure waits and calls again; silence restarts once; max turns, an execution error and a timeout are a failed attempt, or one rerun with feedback for a judgment role; a budget end is the fuse; an abort is `Interrupted` (`call.ts:95-122`; `call-attempt.ts:29-41`, `:72-82`).
5. It has three limits per call: turns, total time, silence. The scout has its own caps (`call-limits.ts:27-39`; `call-attempt.ts:119-120`).
6. It watches the processes the call starts and kills the leftovers (`call-attempt.ts:107`, `:132-138`).
7. It collects the actions the agent was denied and puts them on the next gate card (`call.ts:119`; `blocks/gate/card.ts:107-109`).
8. It adds the cost; a call with unknown cost is counted apart (`call-attempt.ts:141-142`).
9. It prints a head line, one line per tool, loop warnings, "still running" lines and an end line (`call-attempt.ts:101-146`).
10. With `boundedRole`: it undoes a commit, a branch switch and edits outside the allowed paths, and runs the role once more with that as feedback (`role-bounds.ts:132-161`).

### gate

**Entry functions.** There is no "run a gate" function. A gate handler in `flows/gates/` puts these together:
`showCard(ctx, input)` (`blocks/gate/card.ts:87-104`), `answerLoop(ctx, prompt, answers, handle)` (`:165-185`),
`recordGate(ctx, gate, decision, comment, extra)` (`blocks/gate/common.ts:43-55`). Smaller parts: `ask`
(`common.ts:15-29`), `comment` (`:60-68`), `invalid` (`card.ts:138-141`), `readAnswer` (`:33-42`), `Facts`
(`:112-126`), the three shared answers `A` (`:128-132`).

**Inputs.** `CardInput`: `gate`, `title`, `facts`, `keep`, `prompts`, `source`, `hint` (`card.ts:73-81`). A prompt
is a text, a default and a list of answers; an answer is `key`, `word`, `follows`, `label`
(`core/types/types.ts:143-157`). For `answerLoop`: a `handle` function that turns the answer line into a
`StepEvent`, `"again"` or `"invalid"` (`card.ts:169`). From `Ctx`: the prompter, `answering`, the signal, the run.

**Outputs.** The card, kept in `run.card` and printed (`card.ts:100-101`). A `StepEvent` from the handler, or
`no-input` when nobody can answer (`common.ts:57`; `card.ts:173`). A `GateRecord` in `run.gates` with the
decision, the comment and who answered (`common.ts:52`). Thrown: `GateChanged`, `RunError`, `Interrupted`.

**What a step in a line file would have to give it.** The gate's name, the title, the question and the answers
(word, letter, whether text follows, label), and the resume hint: these are data already. Two parts are code
today: the facts of the card (each gate computes them from the run), and `handle`, which says what each answer
does. In the draft an answer maps to `continue`, `redo-step` or `end` (`line-settings-draft.md:30`); today the
handler returns a `StepEvent` and the transition table picks the next step.

**What it does that "print a question and read a line" would not do.**

1. It keeps the card in the run file, so a resume and a program see the same card (`card.ts:87-104`).
2. It takes the answer as a word or a letter and refuses a word the card does not list (`card.ts:33-42`).
3. Under `--answer`: a wrong answer applies nothing and the run keeps waiting (`card.ts:138-141`); extra answers are refused before anything is written (`common.ts:44-51`); an answer to a card that was never shown, or that changed, is refused (`card.ts:102`, `:191-196`).
4. With no input it returns `no-input`; the run then waits for a resume (`common.ts:14`, `:57`).
5. The abort signal ends the wait (`common.ts:15-29`).
6. It records who answered and on what ground (`common.ts:35-41`).
7. A decision clears the list of human decisions shown on the card (`common.ts:54`).

## 3. The agent port

### (a) What the callers pass and read

One caller starts Claude Code: `callAttempt` (`blocks/role/call-attempt.ts:112-135`). It calls
`callClaude(spec, io)` (`adapters/claude/claude.ts:26`).

**Inputs.**

| Input | Where the caller sets it | What the adapter does with it |
| --- | --- | --- |
| role | `call-limits.ts:50-53` | picks tools and permission mode (`args.ts:80`); gates `--effort` (`args.ts:91`) and `--allowedTools` (`args.ts:110`); the loop warning (`claude.ts:59`); the record file name (`claude.ts:131`) |
| model | `call-limits.ts:44`; from `flows/task-cycle/implement.ts:161`, `flows/planner/steps-scout.ts:224`, `flows/task-cycle/review.ts:99`, default `call.ts:140` | `--model` (`args.ts:89-90`) |
| effort | `call-limits.ts:49-52` | `--effort`, implement and scout only (`args.ts:91`) |
| turn limit | `call-limits.ts:45` | `--max-turns` (`args.ts:87-88`) |
| output schema | `call-limits.ts:46` | `--json-schema` (`args.ts:92-93`) |
| budget in dollars, or null | `call-limits.ts:47` | `--max-budget-usd` (`args.ts:109`) |
| commands (`test`, `lint`, `verify`, `testFile`, `testGlobs`), implement only | `flows/task-cycle/implement.ts:145` | `--allowedTools` entries (`args.ts:46-55`, `:112`; `test-permissions.ts:25-30`) |
| working folder | `call-attempt.ts:113` | `cwd` (`claude.ts:36`); also finds `.mcp.json` (`args.ts:15`) |
| prompt | `call-attempt.ts:114` | stdin (`claude.ts:37`) |
| run id | `call-attempt.ts:115` | env `AGENT_STACK_RUN` (`claude.ts:38`) |
| owner (the run mark) | `call-attempt.ts:116` | env `AGENT_STACK_OWNER` (`claude.ts:38`) |
| calls folder and call number | `call-attempt.ts:117-118` | the record file `calls/<n>-<role>.json` (`claude.ts:129-137`) |
| total time limit | `call-attempt.ts:119` | kill after it (`claude.ts:94`) |
| silence limit | `call-attempt.ts:120` | kill when silent and no Bash tool is open (`claude.ts:81-90`) |
| extra env | `call-attempt.ts:121` | child env; also the binary `AGENT_STACK_CLAUDE` and `CLAUDE_CONFIG_DIR` (`claude.ts:27-28`) |
| validate function | `call-attempt.ts:122` | checks the structured output (`core/rules/call-result.ts:86-87`) |
| abort signal | `call-attempt.ts:123` | kills the group (`claude.ts:95-97`) |
| `onTool`, `onLoop`, `onSpawn` | `call-attempt.ts:124-134` | one line per tool (`claude.ts:67`); loop warning (`claude.ts:63`); the child pid (`claude.ts:43`) |

Not passed by any caller: a session id (the argv has no session or resume flag, `args.ts:81-108`; every call is
a new session), a system prompt, a list of tools, an MCP config. `outerSandbox` and `home` exist for tests only
(`types.ts:68-71`).

**Outputs.**

| Output | Where it is defined | Where a caller reads it |
| --- | --- | --- |
| kind: `ok`, `infra`, `quiet`, `turns`, `exec-error`, `timeout`, `aborted`, `budget`, `schema` | `core/types/types-call.ts:3-15` | `call.ts:54-72`, `:95-122`; `call-attempt.ts:30`, `:38`, `:74`, `:79` |
| structured output (`output`) | `types-call.ts:5`; from `structured_output` (`call-result.ts:82`) | `call.ts:67`, `:114` |
| cost in dollars, or null | from `total_cost_usd` (`call-result.ts:59-60`) | `call-attempt.ts:141-142` |
| denied actions (`denials`), one line each | from `permission_denials` (`call-result.ts:88-89`) | `call.ts:69`, `:119` |
| message | `types-call.ts:7-12` | `call.ts:99-111`; `call-attempt.ts:32`, `:39`, `:81` |
| `network` flag | `call-result.ts:66-67` | `call-attempt.ts:30`, `:38`; `call.ts:99` |
| seconds of silence | `claude.ts:115` | `call-attempt.ts:77`, `:80` |
| turns | from `num_turns` (`call-result.ts:58`) | only copied (`call-attempt.ts:81`); no caller decides on it |
| stream: tool lines, loop warnings, pid | `claude.ts:43`, `:63`, `:67` | `call-attempt.ts:124-134` |
| the record file: `argv`, `exitCode`, the raw `result`, `outcome`, `loops` | `claude.ts:130-137` | `flows/task-cycle/implement.ts:235`; `reports/metrics/steps-table.ts:106-107`; `reports/metrics/calls-table.ts:58-76`; `reports/metrics/tasks-table.ts:61`, `:90`; `reports/stats/calls.ts:111-121` |

Not in `CallOutcome`: the free text of the answer (read only to build an error message, `call-result.ts:65-71`),
tokens, duration, a session id. Tokens and duration are read by the reports from the raw record
(`steps-table.ts:33-34`, `:106`; `calls-table.ts:76`). No code in `src/run` reads a session id.

### (b) What is Claude Code only

Inside `adapters/claude/`: the flags (`args.ts:81-113`), the env switches (`args.ts:24-34`), the tool names
`Read`, `Glob`, `Grep`, `Write`, `Edit`, `Bash`, `Skill`, `Agent` and the modes `default`, `acceptEdits`
(`args.ts:36-44`), the rule form `Bash(<command>:*)` (`args.ts:51-53`; `test-permissions.ts:29`), the stream
event shapes (`result.ts:11-24`, `:39-54`; `stream-lines.ts:25-35`), `.mcp.json` and the user `CLAUDE.md`
(`args.ts:14-18`), the model names `opus`, `sonnet`, `haiku` (`types.ts:7`).

Outside `adapters/claude/`, found by a search of all `src/run`:

| What | Where |
| --- | --- |
| Result field names and end subtypes (`subtype`, `is_error`, `num_turns`, `total_cost_usd`, `structured_output`, `permission_denials`, `error_max_turns`, `error_max_budget_usd`, `error_during_execution`, `error_max_structured_output_retries`, `tool_name`, `tool_input`, the text `API Error:`) | `core/rules/call-result.ts:17-19`, `:32`, `:58-64`, `:74-88` |
| Raw result fields read from the record file | `flows/task-cycle/implement.ts:235` (`structured_output`); `reports/metrics/steps-table.ts:33-34`, `:106-107` (`usage`, four token fields, `total_cost_usd`); `reports/metrics/calls-table.ts:64`, `:75-76` (`permission_denials`, `num_turns`, `duration_ms`); `reports/metrics/tasks-table.ts:61`; `reports/stats/calls.ts:121` |
| Flag names read back from the stored argv | `reports/metrics/calls-table.ts:72-73` (`--model`, `--effort`); `reports/metrics/tasks-table.ts:90` (`--model`) |
| Model names | `blocks/role/call.ts:140` (`"opus"`); `flows/task-cycle/review.ts:99` (`"opus"`); the type `Model` in `blocks/role/call.ts:8`, `call-attempt.ts:8`, `call-limits.ts:5`. Outside `src/run`: `src/shared/routing-check.ts:14`, `:18` (the three models and the efforts `low`, `medium`, `high`, `xhigh`, `max`) |
| Tool names in prompt text | `adapters/prompts/prompts-task.ts:14` (Skill tool), `:78` (Write, Edit, Bash), `:129` (Read, Glob, Grep); `adapters/prompts/prompts.ts:61` (Edit, the `spec-reviewer` subagent) |
| Text about Claude Code on a gate card | `flows/gates/plan-approve.ts:138-139` |
| The layout and placeholders of Claude Code skills and agents | `adapters/prompts/prompt-load.ts:19-26`, `:44`, `:85-91` (`.claude/skills/<name>/SKILL.md`, `.claude/agents/<name>.md`, `$ARGUMENTS`, `${CLAUDE_SKILL_DIR}`) |
| The binary and its version | `adapters/env/env.ts:14-17` (`claude --version`, `AGENT_STACK_CLAUDE`); the field `claude` in `core/types/types-modules.ts:63-64` and `core/run-file/run-file-records.ts:221` |
| Credentials and the token file | `adapters/process/outer-sandbox.ts:15` (`CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`), `:18` (`claude-token`), `:64-66` (`claude setup-token`), `:75` |
| Imports of the Claude adapter for things that are not Claude | `blocks/check/driver-check.ts:13` and `flows/task-cycle/checks.ts:11` (`cutTarget`); `adapters/prompts/prompts-task.ts:5-6` (`CallCommands`, `allowedCommandLines`) |
| Comments only | `core/config/lists.ts:11`; `core/rules/transitions.ts:83`; `core/types/types-call.ts:1`; `adapters/run/context.ts:36`; `adapters/process/process-group.ts:3-6`; `adapters/process/child-watch.ts:2`; `adapters/process/leftovers.ts:3`; `adapters/run/progress.ts:46`; `flows/task-cycle/implement.ts:136` |

### (c) The smallest interface that covers today's callers

A sketch from the fields above. Each field replaces one thing a caller passes or reads today.

```ts
interface AgentPort {
  /** One call, from start to its end. Never throws for an ending the outcome can name. */
  call(req: AgentRequest, on?: AgentEvents): Promise<AgentOutcome>;
  /** The tool's version for the run record, or null. Today: adapters/env/env.ts:13-29. */
  version(env?: Record<string, string>): string | null;
}

interface AgentRequest {
  cwd: string;
  prompt: string;
  /** Names the call in the record. Today the role name (claude.ts:131). */
  label: string;
  /** The adapter's own names. Today "opus" | "sonnet" | "haiku" and an effort word. */
  model: string;
  effort?: string;
  /** Replaces ROLE_TOOLS and implement's --allowedTools (args.ts:36-55, :110-113). */
  access: {
    write: boolean;        // edit files; today also the mode acceptEdits (spec, implement)
    skills: boolean;       // plan, implement, review
    subagents: boolean;    // spec
    /** null: no shell (five roles). A list: only these commands (implement). */
    shell: null | { kind: "exact" | "prefix" | "pattern"; text: string }[];
  };
  outputSchema: Record<string, unknown>;
  /** Today's `validate` (call-attempt.ts:122); it decides between "ok" and "schema". */
  validate?: (output: unknown) => string | null;
  limits: { turns: number; timeoutMs: number; quietMs?: number; budgetUsd: number | null };
  /** The run id and the run mark go to the child here (claude.ts:38). */
  env: Record<string, string>;
  signal?: AbortSignal;
  /** Where the call record is written (claude.ts:129-137). */
  recordFile: string;
}

interface AgentEvents {
  onSpawn?(pid: number): void;      // the process watch starts here
  onTool?(line: string): void;      // one progress line per tool
  onLoop?(line: string): void;      // given only for implement today
}

/** Today's CallOutcome without a change (core/types/types-call.ts:3-15). */
type AgentOutcome =
  | { kind: "ok"; output: unknown; denials: string[]; costUsd: number | null; turns: number }
  | { kind: "infra"; message: string; costUsd: number | null; network?: true }
  | { kind: "quiet"; message: string; costUsd: number | null; turns: number; seconds: number }
  | { kind: "turns" | "exec-error" | "timeout" | "aborted" | "budget" | "schema";
      message: string; costUsd: number | null; turns: number };

/** What the record file must hold in neutral names, because flows and reports read it today. */
interface CallRecord {
  label: string; model: string; effort: string | null;
  outcome: string; exitCode: number | null;
  output: unknown;                  // implement.ts:235, tasks-table.ts:61
  turns: number | null; durationMs: number | null; costUsd: number | null;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
  denials: number;
  raw: unknown;                     // the tool's own result, for debugging
}
```

What this interface does not cover, stated as facts:

- The check of a route (`model·effort`) keeps its own list of names in `src/shared/routing-check.ts:18`.
- The prompt builders name tools and load `.claude/skills` and `.claude/agents` themselves (see (b)).
- The token file and the sandbox probe stay inside the Claude adapter's own options (`types.ts:68-71`).
- `allowedCommandLines` (`args.ts:58-73`) prints the allowed commands for the prompt from the same list as the flag. With `access.shell` as data, the prompt builder can print from that list.

## 4. Processes and machine

"Container" below means: the agent and the checks of a run start inside a container. The answer depends on two
things the design does not fix yet: whether the driver itself is inside, and whether the container lives for one
step or for the whole run. Nothing was tried in a container.

### `adapters/process/`

| Part | Protects against | Unnecessary in a container? |
| --- | --- | --- |
| `process-group.ts` | A check or a call that leaves its children (test runners, servers) alive after a timeout, an abort or its end (`:1-22`). | no. The timeout of a check and of a call is done with this kill (`blocks/check/checks.ts:102-106`; `adapters/claude/claude.ts:76-79`). A container removes processes only when it is removed. |
| `process-watch.ts` and `child-watch.ts` | A process that left the group (a daemon, `setsid`) and so survives the group kill (`process-group.ts:16-18`). | not sure. One container per step: yes, removing it kills them. One container per run: no, a leftover of one step still takes CPU, ports and locks in the next steps. |
| `leftovers.ts` | Leftover processes of this run, found by the run mark; and a kill of a foreign process (pid 1, the driver, its ancestors are protected, `:117-126`). | not sure, for the same reason. The protection of the driver's own ancestors is still needed when the driver is inside the container. |
| `child-watch.ts` `cleanUpDeadDriver` | A driver killed with SIGKILL that could not clean up (`:76-85`). | yes if the container is removed when the driver dies; not sure otherwise. |
| `proc-list.ts` | Not knowing which processes exist: it reads the list on macOS and Linux (`:261-273`). The mark check finds a place where the list cannot be read (`:281-297`). | The macOS half (`:77-109`, `:146-147`, `:176-190`) is not used when the reader runs in a Linux container. The Linux half is needed as long as any cleanup stays. |
| `leftovers.ts` cleanup-off state | A sandbox where the process list cannot be read: cleanup turns off and says so (`:26-57`). | not sure. It depends on whether `/proc` shows the environment of the processes there (`proc-list.ts:238-239`). |
| `signals.ts` | Ctrl-C, a closed terminal or a crash of the driver that leaves a call running and the run file unwritten (`:86-93`). | no for the abort and the run file. The kill of live groups at the end is unnecessary only if the container is removed when the driver ends. |
| `keep-awake.ts` | The machine going to sleep during a step or a gate wait (`:1-12`). | no on a laptop: a container does not keep its host awake. Yes on a host that never sleeps; the code then prints one line and goes on (`:42-44`, `:254-257`). |
| `outer-sandbox.ts` | The driver started inside a macOS sandbox, where `claude` cannot read the login and cannot start its own sandbox (`:1-6`). | The probe: yes, it answers false on any platform but macOS (`:38`). The cause behind it (the agent needs a credential that the place hides) stays: not sure how a container gives the login. |

### `adapters/load/`

| Part | Protects against | Unnecessary in a container? |
| --- | --- | --- |
| `load-source.ts` | Nothing by itself: it reads `os.loadavg()` and holds the wait times (`:34-42`). | not sure. The code does not say what `os.loadavg()` shows inside a container. |
| `load-guard.ts` | A step that starts on an overloaded machine, where tests fail by their time limits (`:1-6`, `:89-92`). | not sure. Yes only if the container has CPU that no other work can take. Other runs on the same host still share the CPU otherwise. |
| `load-valve.ts` | A vitest check that starts as many workers as the machine has cores (`:1`, `:25-38`). | not sure. It depends on how many cores vitest sees inside the container; the code does not say. |

### `adapters/env/`

Only two of the four files are about the machine.

| Part | Protects against | Unnecessary in a container? |
| --- | --- | --- |
| `env.ts` | Not knowing which platform and tool versions produced a run (`:1-3`, `:29`). | no. The record is still needed to compare runs. An image tag could carry the same facts: not sure. |
| `stale-build.ts` | Running or testing an old build of this package on its own repository (`:1`, `:42-48`). | no. It is about the build in the work tree, not about the machine. |
| `deprecated.ts` | A file the role wants to remove but cannot delete: it is marked, listed at the accept gate, and removed by a command (`:1-5`). | not sure. The ban on deleting is a rule of the harness, outside these folders. If a container lifted the ban, the mark would not be needed. |
| `timing.ts` | Nothing on the machine: it records step times and makes the estimate. | no (not a machine protection). |

## 5. Totals

By whole file. A mixed file is counted where most of its lines belong.

| Answer | Files | Lines | Share |
| --- | --- | --- | --- |
| yes, usable as it is | 23 | 2,700 | 46 % |
| usable after a small change | 18 | 2,497 | 42 % |
| not usable as a brick | 6 | 734 | 12 % |
| all | 47 | 5,931 | 100 % |

By folder:

| Folder | yes | change | no |
| --- | --- | --- | --- |
| `blocks/check/` | 742 (6 files) | 565 (3) | 81 (1) |
| `blocks/gate/` | 0 | 300 (2) | 0 |
| `blocks/role/` | 0 | 518 (4) | 0 |
| `adapters/claude/` | 157 (3) | 339 (3) | 0 |
| `adapters/env/` | 159 (2) | 30 (1) | 112 (1) |
| `adapters/git/` | 343 (2) | 0 | 0 |
| `adapters/load/` | 83 (2) | 114 (1) | 0 |
| `adapters/process/` | 893 (5) | 412 (3) | 0 |
| `adapters/prompts/` | 125 (1) | 0 | 404 (3) |
| `adapters/run/` | 198 (2) | 219 (1) | 137 (1) |

Notes on the totals:

- 404 of the 734 "no" lines are the prompt texts of the six roles. They are content a line would still need; they are not code a generic runner can call by a name.
- No file of the blocks `gate` and `role` is usable as it is: all six take `Ctx`.
- Mixed files: `blocks/gate/common.ts` holds 26 "no" lines (`:70-96`); `blocks/check/task-core.ts` holds 30 "change" lines (`:52-81`); `adapters/env/timing.ts` holds 11 "change" lines (`:18-28`); `adapters/prompts/prompts.ts` holds 36 "yes" lines (`:168-203`); `adapters/run/context.ts` holds about 10 "yes" lines (`:115-121`, `:133-137`).

## 6. Not read, not decided

Not read:

- `src/run/flows/`, `src/run/core/` and `src/run/reports/` were not read file by file. From them I read only: `core/rules/call-result.ts`, `core/types/types-call.ts`, `core/rules/to-limit.ts`, `core/types/types-steps.ts` in full; parts of `core/types/types.ts`, `core/types/types-modules.ts`, `core/config/lists.ts`, `core/config/routing.ts`; and the single lines a search returned in `flows/` and `reports/`. Every `flows/` and `reports/` reference above is such a line.
- `src/shared/routing-check.ts`: lines 1-60 only. `src/shared/skip-marks.ts`: not read, so the meaning of its `js` field is not known.
- Core functions the blocks call were not opened: `validateOutput`, `roleSchemas`, `onlyTestTimeouts`, `removedAcTitles`, `checkAllowed`, `parseNext`, `parseTaskStep`.
- No test file. `docs/architecture.md` §5 and later. No ADR. `docs/line-settings.md` and `docs/factory-contract.md` (new in commit `18b28f7a`).
- Nothing was run. The search for Claude names was by text patterns; a name I did not search for can be missed.

Not decided:

- Whether the prompt builders count as bricks. I put them under "no (content)". As functions they take plain data and return a string.
- How the draft's `run: [changed-tests, verify, lint]` maps to commands. The check block has no such names; the mapping is in `flows/task-cycle/checks.ts` (not read).
- `uses: git-commit`: no module with this job is in the two folders. `commitPaths` and `normaliseHeader` (`adapters/git/git.ts:222-237`, `:274-281`) are the helpers; the commit step is `flows/task-cycle/commit.ts` (two lines seen).
- Whether `validate` can leave the port. `roleCall` parses the output again after `ok` (`call.ts:114`), but the stored `outcome` name (`claude.ts:133`) would then say `ok` where it says `schema` today, and the stats read it (`reports/stats/calls.ts:111`).
- Every "not sure" in section 4. They need the container design and one probe each.
- The counts differ from `docs/architecture.md:330-331`, which says 30 files / 3,704 lines for adapters and 16 / 2,199 for blocks on 2026-12-10. Today `wc -l` gives 31 / 3,725 and 16 / 2,206. I did not look for which file was added.
