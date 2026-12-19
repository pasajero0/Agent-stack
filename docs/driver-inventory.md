# Driver inventory against the line design (2026-12-15)

What this is: every file of `src/run/` (except `reports/`) read against the design of `docs/workflow-settings.md`,
where a line is made of three kinds of objects: step, stop, cycle. The question: what in today's driver becomes a
step, a stop, a duty of a generic runner or a reusable brick, and what does not fit.

- State of the code: commit `1ded9975` (no file under `src/` changed after it).
- Method: four reader agents, each read every file of its part in full and wrote a table with `file:line`. The
  detail is in `docs/audit/driver-inventory/` (four files, 1,497 lines).
- Line counts per target are the readers' estimates from line ranges, not measured. The chat checked four of the
  `file:line` claims by hand; all four were right. Nothing was run.
- Not read: `src/run/reports/` (3,032 lines), the tests, the prompts' wording.

## 1. Where today's lines would go

Flows and core (9,417 lines):

| Target | Meaning | task cycle + runner | gates + planner | core | Total | Share |
| --- | --- | --- | --- | --- | --- | --- |
| STEP | the work of one step | 636 | 1,367 | 1,303 | 3,306 | 35 % |
| BRICK | a reusable module | 156 | 894 | 857 | 1,907 | 20 % |
| RUNNER | order, retry, resume, state, cards | 769 | 491 | 629 | 1,889 | 20 % |
| STOP | finds a stop or handles its answer | 416 | 633 | 139 | 1,188 | 13 % |
| DATA | would become settings | 91 | 134 | 213 | 438 | 5 % |
| OTHER | not part of the line | 203 | 60 | 179 | 442 | 5 % |
| DROP | not needed | 0 | 0 | 247 | 247 | 3 % |

Blocks and adapters (5,931 lines), by whole file:

| Usable as a brick | Files | Lines | Share |
| --- | --- | --- | --- |
| as it is | 23 | 2,700 | 46 % |
| after a small change | 18 | 2,497 | 42 % |
| no | 6 | 734 | 12 % |

Almost nothing is dead: 247 lines of 15,348. The driver is not waste code; its order is nailed down.

## 2. What fits the three kinds

The transition table (`src/run/core/rules/transitions.ts`) has 36 event types:

| Group | Event types |
| --- | --- |
| Plain order of a cycle (3 of them only skip a step) | 14 |
| A gate answer | 7 |
| A stop with its answers | 5 |
| A loop over tasks | 2 |
| Retry of a cycle | 1 |
| A runner duty (`no-input`) | 1 |
| Mixed (`reject`: two rows fit, one does not) | 1 |
| **Does not fit** (`remeasure`, `replan`, `replanned`, `deferred`, `deferred-last`) | 5 |

Fits as data: every planner step (scout, clarify, spec, plan, the task brief, the commit of spec and plan) is a role
call with a check after it; every `cancel`, `accept`, the first `reject` of a spec or a plan, and `retry` at eight of
the ten stop reasons.

## 3. What does not fit

The three flow and core readers found 14, 21 and 8 cases. They overlap; together they are eight groups.

| # | Group | Examples (`file:line` in the detail files) | How often used |
| --- | --- | --- | --- |
| 1 | **An answer does work before the line goes on** | defer a task (patch, reset, next task); a new verify command; "fixed by hand" (go on from checks, the next red counts no attempt); allow the test changes; raise the fuse; approve a changed spec with a commit; restore | allow 84, fixed 13, defer 4, new verify 4 of 691 gate answers |
| 2 | **The task list changes inside the loop** | a reject at gate:accept or a fix at gate:measure adds a fix task; a replan rebuilds the list and keeps done work | reject 89, fix 18 |
| 3 | **A stop that is not "after a step"** | before a step: spec changed, fuse, load, branch moved; at a start or a resume: cleanup-off, also on top of another waiting gate; a jump away and back (`returnTo`); gate:spec-merge has no answer, it waits for a git state | cleanup-off 3 |
| 4 | **Retries counted by cause** | a network failure, a test conflict, a red check after a hand fix and an interrupted call count no attempt; a time-limit red gets one free rerun | — |
| 5 | **The model of a step depends on the task and the attempt** | 9 cells (tier × complexity) plus the routes `retry`, `risky`, `scout` | every implement call |
| 6 | **Data between steps** | about 35 items in the task cycle; 21 run-file fields, 10 task-record fields and 7 gate records in gates and planner | every run |
| 7 | **A card richer than one question** | several prompts at gate:answers; answers that carry text or a number; the answer list depends on the state; a program can refuse the answer text | answers 29 |
| 8 | **Resume by what is in git and on disk** | spec, brief and plan steps look at commits and files to decide what is done; `--from-plan` starts in the middle of the line | — |

"How often used" is from `docs/metrics/gates.csv` (691 gate answers, 20/11 to 14/12). The answers `defer` and
`new verify` together are 8 of 691 (1.2 %); a replan and a raised fuse do not appear under their own names.

## 4. The bricks are not yet bricks a line file can name

| Tie | Where | What it means |
| --- | --- | --- |
| `Ctx`, one object with the whole run | `src/run/adapters/run/context.ts:16-48`; 10 files take it, every file of `gate` and `role` | a brick reads and writes run-file fields directly |
| Stops wired to today's table | blocks return `StepEvent` or call `toLimit(run, reason, returnTo)` | a stop cannot be raised without the transition table |
| A closed list of six role names | the name picks tools, permission mode, output schema, validator, limits, effort | a step cannot give these as data; the draft's `implementer` is an agent file name, not a role name |

Also: no block has one entry a line file could name (`check` is closest: `runCheckStep`); `gate` has no "run a
gate" function; there is no `git-commit` module, no input for a `skill`, and no place for a stop the role raises.

## 5. The agent port

One function starts Claude Code today: `callAttempt` → `callClaude` (`src/run/blocks/role/call-attempt.ts:112-135`).
The outcome type `CallOutcome` is already neutral in shape. No caller passes a session id, a system prompt or a tool
list; every call is a new session. The smallest interface that covers today's callers:

- **request:** `cwd`, `prompt`, `label`, `model`, `effort`, `access` (write, skills, subagents, allowed shell
  commands), `outputSchema`, `validate`, `limits` (turns, time, quiet time, budget), `env`, `signal`, `recordFile`;
- **outcome:** today's `CallOutcome` unchanged;
- **a neutral call record**, because reports and one flow file read raw Claude field names from the record file.

Claude-only names outside `adapters/claude/`: the model `"opus"` in two files, tool names in three prompt files,
`claude --version`, credential names in the outer sandbox, skill placeholders, the route check.

## 6. Settings and state

- `gates.json`: the driver reads 32 keys. Would move to the line file: 10 yes, 9 no, 13 not sure.
- Run state: 47 top-level fields (20 generic, 25 task-specific, 2 deprecated); a task record has 21 (5 generic, 16
  task-specific).

## 7. Open questions for the Owner (question 1 is decided in part, the rest are open)

**Decided by the Owner, 2026-12-15:** the new line drops the two rare answers `defer` and `new verify` (8 uses of
691). The old driver keeps them until it is removed. The other answers that do work (`allow`, `fixed`) are still
open in question 1.

The three kinds cover the order of steps. The groups of section 3 need an answer each: model it inside the three
kinds, or drop the feature.

1. **Answers that do work (group 1).** Let an answer name a module to run before the line goes on; or drop the rare
   ones (`defer`, `new verify`: 8 uses of 691).
2. **A list that grows (group 2).** The fix task is used often (107 answers), so the loop over tasks must accept a
   new item.
3. **Where a stop is checked (group 3).** A field on a stop: before a step, after a step, at a start.
4. **Which failures count as an attempt (group 4).**
5. **The model of a step (group 5).** A route name in the step, with the table of routes in `gates.json`, in place
   of one fixed model.
6. **Data between steps (group 6).** `in` and `out` names; the readers list the data that flows today.
7. **Bricks first or runner first (section 4).** The `role` and `gate` blocks need a change before any runner can
   name them.
