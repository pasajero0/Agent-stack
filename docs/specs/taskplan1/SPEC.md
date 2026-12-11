---
stage: taskplan1
---

# Architecture card in CODEMAP and a task brief step before implement

## Purpose

Today `run task` goes base-check → implement. No role writes a plan, the size is a silent M·medium default
(`src/run/flows/task-cycle/steps-task.ts:34`), and no role is told where a new thing belongs. Tasks add new
files and new lists in place of the existing ones (ADR 0019, Context).

After this stage:

- `CODEMAP.md` starts with a generated **architecture card**: the layers and who may import whom, where each kind
  of new thing goes and which existing list it extends, and the blocks with their entry functions. The plan,
  implement and review roles get the card in their prompts.
- Every task run writes a **task brief** before implement. The driver checks it, commits it alone, and gives it to
  the implementer and to the review role. The review role blocks a new file that the brief does not name.

Over budget: 16 criteria (budget 15) and about 340 lines (budget 300). AC-16 is the unhappy partner of AC-9 that the
review asked for. The Contract, the card table and the edge cases hold the human's nine and then seven fixes.

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0018](../../adr/0018-task-brief.md) | 2026-12-09 | Every task starts from a task brief written by opus. This stage builds the first part: files, new things, verify and size. Type, must-stay, impact, escalation and the brief gate wait for a later stage. |
| [0019](../../adr/0019-driver-layers-and-blocks.md) | 2026-12-10 | The five layers and "blocks do not import each other" are the card's layer part; "a flag, not attention" makes the driver compute the unplanned files. |

### Main decisions (the grill)

1. The task brief holds only: goal, size (S/M/L · complexity), files, new things (folder and extended list), verify.
   `--cell` still overrides the size.
2. No human gate between plan and implement. The human sees the committed brief at gate:accept.
3. The driver lists the unplanned files and gives the list to the review prompt as a blocking item. A new limit
   that the brief does not name stays a judgment of the review role.
4. The card's table rows are data in `scripts/codemap.mjs`; a test fails when a row names a folder or a list that
   does not exist.
5. The brief file is `docs/tasks/<run-id>.md`, committed alone as `docs(task): plan for <run-id>` before implement.

### Minor decisions

- m1. Order: base-check → plan → implement. A red base stops the run before a paid opus call.
- m2. Fix tasks (fix-k from gate:accept) use the run's task brief; they get no plan step. A task run in spec flow
  branch runs the plan step once, like any task run, and commits the brief on the current branch.
- m3. The plan role runs on opus through `boundedRole`, whose `call` is `judgeCall` with its default model opus, as in
  the story plan step (`steps-plan.ts:114`, `call.ts:140`): one retry on invalid output; after the second
  failure the run stops at plan with the resume hint; a role that asks for a decision goes to gate:limit. The fuse
  applies (`plan` is in `CALL_STEPS`). (overridden: the answer said "then gate:limit", but `boundedRole` stops at the
  step after two failures (`role-bounds.ts:160`); the answer's reason, "same as the story plan step, no new block",
  wins.)
- m4. The brief's verify must pass the allow list and `neverFails`. It becomes the task's verify; `commands.test`
  stays the check command.
- m5. The card is a `## Architecture card` section placed first in CODEMAP.md. `## Blocks` stays unchanged. A new
  reader beside `codemapBlocks` feeds the plan, implement and review prompts.
- m6. With no card, the driver writes one progress line: `CODEMAP.md has no architecture card; the plan runs without it`.
- m7. The card's layers, import rules and entry functions come from `LAYERS`, `ENTRY_GUARDS` and `docLine`; nothing
  is retyped. `scripts/codemap.mjs` stays a repo script and is not shipped to deployed projects.
- m8. Paths in the brief are checked: no absolute path, no `..` segment, nothing under `.git/` or `.claude/` (the
  human widened `.claude/tmp/` to these), at most 20 files. A bad path is a refusal and a retry.
- m9. On resume, a valid uncommitted brief file is kept, an invalid one is deleted and planned again (as
  `keepLeftover`), and a committed brief is not committed again.
- m10. The word is **task brief** in code, docs and prompts; the GLOSSARY entry changes to built with these fields.
  Built in this branch `release/0.6.14`; the human decides the release number before the PR (Owner 11/12).

## Terms

- **Task brief** — the short plan of one task run that the plan role writes before implement (GLOSSARY).
- **Architecture card** — the generated first section of CODEMAP.md: layers, where new things go, blocks (GLOSSARY).
- **Brief file** (local): `docs/tasks/<run-id>.md`, the task brief as the driver writes and commits it.
- **New thing** (local): one item of the brief's `newThings`: a limit reason, setting, gate, check, role, report,
  type, constant or other thing the task adds.
- **Unplanned file** (local): a file that the task's diff adds and that the brief's `files` does not name; also the
  brief file when the diff changes or deletes it.
- **Limit reason** — a reason a run stops at gate:limit; one value of `LimitReason` (GLOSSARY).
- **Setting** — a number or a list that bounds work (a timeout, attempts, allowed commands): a key of gates.json with
  its default in `DEFAULTS` (`src/run/core/config/config.ts`), never a constant next to logic (GLOSSARY).
- **Brief commit** (local): the commit of the brief file; the run file keeps its hash in the optional field
  `briefCommit`.

## Model and state transitions

Task mode only; story mode keeps its rows. `<returnTo>` is set by the handler, as today.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| base-check (task mode) | brief (base green) | plan | AC-5 |
| base-check (story mode) | green | implement:<first task> | AC-5 |
| plan (task mode) | briefed (brief valid and committed) | implement:task-1 | AC-6, AC-13 |
| plan (task mode) | second failed call (invalid output, error or timeout) | run stops at plan (error, resume hint) (m3) | AC-7 |
| plan (task mode) | limit (the role asks for a decision) | gate:limit, returnTo plan | AC-7 |
| plan (task mode) | fuse | gate:limit, returnTo plan | AC-13 |
| gate:limit | resume | plan | AC-7 |
| gate:accept | reject | implement:fix-k (no plan step) | AC-14 |
| implement, review or fix-k (task mode) | committed brief missing or invalid | run stops; the only way out is cancel | AC-16 |

## Contract

**Plan role output.** The `plan` schema gets one optional field `brief`. In task mode `brief` is required and
`tasks` must be `[]`; in story mode `brief` must be absent.

```
brief: {
  goal:       string            one line, 1–200 chars
  tier:       "S" | "M" | "L"
  complexity: "low" | "medium" | "high"
  files:      string[]          1–20 repo-relative paths to change or add, tests included
  newThings:  { kind: "limit-reason"|"setting"|"gate"|"check"|"role"|"report"|"type"|"constant"|"other",
                name: string, folder: string, extends: string }[]   may be empty; extends is a list or "none"
  verify:     string            one check command, non-empty
}
```

Every text field is one line with no backtick, no `|`, no `<` and no `>`, so the brief file reads back exactly.

**Brief file** `docs/tasks/<run-id>.md`, written by the driver, never by the role:

```markdown
# Task brief <run-id>

Goal: <goal>
Size: <tier> · <complexity>
Verify: `<verify>`

## Files

- `<path>`

## New things

| Kind | Name | Folder | Extends |
| --- | --- | --- | --- |
| <kind> | <name> | `<folder>` | <extends> |
```

With no new thing, the `## New things` section holds the line `none`. The commit is `docs(task): plan for <run-id>`
and holds only this path.

**Architecture card** in CODEMAP.md, right after the generated comment, before `## Entry / wiring`:

```markdown
## Architecture card

### Layers

- <LAYERS name>: <files globs>          (one line per LAYERS entry, in LAYERS order)

### Where a new thing goes

| Kind | Folder | List it extends |
| --- | --- | --- |

### Blocks and entry functions

- `<block folder>` — entry `<fn>` (`<home file>`): <docLine of the home file>   ("entry: not guarded" when none)
```

Starting rows of the table (the builder may correct a row; AC-2 keeps every row true):

| Kind | Folder | List it extends |
| --- | --- | --- |
| gate | `src/run/flows/gates/` | `StepKind`, `GATES` in `src/run/core/rules/transitions.ts`; `recordGate` in `scripts/arch/entry.mjs` |
| check | `src/run/blocks/check/` | `driverCheck` in `scripts/arch/entry.mjs` |
| role | `src/run/adapters/prompts/` (its prompt; a role is a definition, not a new file in src/run/blocks/role/, ADR 0019 §2) | `Role` in `src/run/core/types/types.ts`; `roleSchemas` in `src/run/core/rules/role-schemas.ts`; `ROLE_TOOLS` in `src/run/adapters/claude/args.ts`; `CALL_ROLES` in `src/run/reports/stats/calls.ts` |
| limit reason | `src/run/core/types/` | `LimitReason` in `src/run/core/types/types.ts` |
| setting or limit value | `src/run/core/config/` | `DEFAULTS` in `src/run/core/config/config.ts` (a gates.json key, never a constant next to logic) |
| report | `src/run/reports/stats/` or `src/run/reports/metrics/` | none; the builder names the real list when there is one |
| type | the folder that uses it; `src/run/core/types/` when several folders use it (ADR 0019 §1b) | `src/run/core/types/types.ts` |
| constant | `src/run/core/config/` | `src/run/core/config/lists.ts` |

`TARGET_RANGE` is the table of SLO targets, not the list of limits; `CALL_ROLES` is not the list of reports. A
folder cell with two folders or a rule is checked folder by folder (AC-2).

**Prompts.** The card goes into the plan (both modes), implement and review prompts, as the text of the section.
In the implement and review prompts it goes where the Blocks lines go today (`designLines`: after the data notice,
before the task). In story mode the plan prompt has no data notice; there the card goes right before the scout map
section. In task mode the plan prompt holds only the card, the task description, the allow list and the brief rules,
all from the prompt builder; it does not hold the text of the `/plan` skill, which tells the role to write story
tasks. The brief goes into the implement and review prompts inside a `task_brief` tag, built by the existing
`dataTag` helper (`prompt-load.ts:105`), which escapes a closing tag. The unplanned files go into the review prompt
through `dataTag` too, as data only: a list of paths with no rule text. The rule that an unplanned file is a critical finding lives in `code-reviewer.md` item 8 only.

## Constraints

- **Must not:** add a new `Role`, a required run-file field (the one new field, `briefCommit`, is optional and absent
  in old run files, like `handCommit` and `fullGreenCommit`), a dependency, or a human gate. Check: review; `pnpm typecheck`; `tests/run/engine-task.test.ts`.
- **Must not:** ship `scripts/codemap.mjs` or the card to deployed projects. Check: `tests/e2e/` generate output has
  no `codemap.mjs`.
- **Must keep:** the `## Blocks` section and the `codemapBlocks` reader as they are; story-mode steps and their
  rows; the brief text and the unplanned paths treated as untrusted data (the brief checked before it is written;
  both put into prompts only through `dataTag`). Check: `tests/arch/codemap.test.ts`, `tests/run/engine-plan-mode.test.ts`, review.
- **Must keep:** one source for each list: the brief rules live in the prompt builder only (not in the `/plan` skill);
  the plan-vs-diff rule lives in `code-reviewer.md` item 8 only. Check: review; the line `duplicate rule list pairs`
  of `pnpm arch-scan` does not grow.
- **When goals conflict:** correctness > the 3-minute brief budget > prompt length.

## Acceptance criteria (EARS)

### Architecture card

#### Happy path

- **AC-1:** WHEN `pnpm codemap` runs, THE SYSTEM SHALL write CODEMAP.md with `## Architecture card` as the first
  `## ` section, holding the three parts of the Contract (ADR-0019):
  - the layer lines come from `LAYERS` (name and globs, in order); the blocks lines come from the folders of
    `src/run/blocks/`, `ENTRY_GUARDS` and `docLine`;
  - the output is sorted where the Contract does not fix an order, has no dates, and two runs give the same text;
  - the `## Blocks` section is byte-equal to what the generator wrote before this stage for the same tree.
- **AC-3:** WHEN the driver builds a plan, implement or review prompt and CODEMAP.md has the card, THE SYSTEM SHALL
  put the card section into the prompt once, at the place the Contract ("Prompts") names for that prompt.

#### Unhappy path

- **AC-2:** IF a row of the card table names a folder that does not exist, or a list item that does not hold, THEN
  THE SYSTEM SHALL fail the codemap test with a message that names the row and the item (partner of AC-1).
  - Each backticked path in a folder cell must exist as a folder; text outside backticks is not checked.
  - A list cell `none…` holds with no check.
  - A list cell is a `;`-separated set of items. An item `<names> in <path>` holds when the file exists and holds
    each name as a whole word (a declared name or a string value, such as `fn: "recordGate"`).
  - An item that is only a `<path>` holds when that file exists.
- **AC-4:** IF CODEMAP.md is missing or has no `## Architecture card` section, THEN THE SYSTEM SHALL build the
  prompts with no card section, write the progress line `CODEMAP.md has no architecture card; the plan runs without
  it` once at the plan step, and go on with the run (partner of AC-3).

### Task brief

#### Happy path

- **AC-5:** WHEN base-check of a task run is green, THE SYSTEM SHALL move to the plan step, not to implement
  (ADR-0018).
  - The plan step calls the plan role on opus (`judgeCall`) and asks for `brief`. Its prompt holds only the card, the
    task description, the allow list and the brief rules from the prompt builder; it holds no `/plan` skill text.
  - In story mode a green base-check still moves to implement.
- **AC-6:** WHEN the plan role returns a valid brief, THE SYSTEM SHALL write the brief file in the Contract format,
  commit only that path as `docs(task): plan for <run-id>`, keep the commit hash in the run file as `briefCommit`,
  and then move to `implement:task-1`. No code change is committed before this commit.
  - The gate:accept card shows the line `Brief: docs/tasks/<run-id>.md — <goal> (<tier> · <complexity>)`
    (main decision 2).
- **AC-9:** WHEN a task of a task run with a brief starts implement, THE SYSTEM SHALL read the brief from its commit
  (`git show <briefCommit>:docs/tasks/<run-id>.md`), never from the working tree, so a task cannot change its own
  brief; review (AC-11, AC-12) and fix tasks (AC-14) read it the same way. A run "has a brief" when its run file
  has `briefCommit`; the driver never searches commit subjects. An old run file without `briefCommit` keeps today's
  behaviour (see Out of scope). THE SYSTEM SHALL check the brief with the AC-7 checks and use the brief's tier and complexity as its cell, the brief's verify as its verify, and
  `commands.test` as its check command. The run file gets no copy of the brief.
  - A cell given by `--cell` wins over the brief's size.
  - The M·medium default is not used for such a run.
- **AC-10:** WHEN the implement prompt of a task run is built, THE SYSTEM SHALL include the brief in a `task_brief`
  data tag; and `implementer.md` "Under the driver" SHALL say: if the prompt has a `task_brief` tag, change only the
  files the brief names, put each new thing in its folder and extend its list. Story mode reads the same agent and
  has no such tag, so the rule does not apply there.
- **AC-11:** WHEN the review prompt of task-1 is built, THE SYSTEM SHALL include the brief in a `task_brief` data
  tag, and, if the diff against the task base adds unplanned files, list their paths as data with no rule text
  (ADR-0019). The task base is the commit that `baseOf` (`task-core.ts:22`) returns today. An untracked new file
  counts as added, because review runs before the commit step. `code-reviewer.md` item 8, the one place of this rule, SHALL say: each listed unplanned file is a
  critical finding, and a new limit that the brief's new things do not name is a critical finding.

#### Unhappy path

- **AC-7:** IF the plan role's brief fails a check, THEN THE SYSTEM SHALL write no brief file, call the role once
  more with the problems as feedback, and after a second failure stop the run at plan with the problems and the
  resume hint, with nothing committed (partner of AC-5, AC-6). The checks:
  - the output does not match the Contract (missing field, wrong enum, `tasks` not empty, a field not one line, a
    backtick, `|`, `<` or `>` in a field, an empty `name`, `folder` or `extends`);
  - a path is named twice in `files`;
  - the verify is refused by the allow list, or `neverFails` names a pattern;
  - a path in `files` or a `folder` is absolute, has a `..` segment, or is under `.git/` or `.claude/` (which
    covers `.claude/tmp/`);
  - `files` has more than 20 entries or none.
  - A role that asks for a human decision goes to gate:limit, as in the story plan step.
  - In story mode, a plan output that holds `brief` is invalid output, with the same retry rule.
- **AC-8:** IF the commit of the brief file is refused (for example by a hook), THEN THE SYSTEM SHALL put HEAD and
  the index back, keep the brief file on disk for the resume (AC-13), stop with the hook output and the resume hint,
  and leave the run at plan (partner of AC-6). `briefCommit` stays unset.
- **AC-12:** IF the diff of task-1 has no unplanned file, or the reviewed task is a fix task, THEN THE SYSTEM SHALL
  give the review prompt no unplanned-files block (partner of AC-11).
  - Paths are compared after removing a leading `./`; a renamed file counts as added at its new path.
  - A fix task's review still gets the brief as context; the human's reject comment wins over it.
- **AC-16:** IF, for a task run that has a brief (AC-9), the brief commit's blob of the brief file is not found or
  fails the AC-7 checks when implement, review or a fix task reads it, THEN THE SYSTEM SHALL stop the run with a
  message that names the brief commit, the file and the problem, and says `cancel this run and start a new one`; it
  SHALL NOT use the M·medium default (partner of AC-9, AC-14).
  - Cancel is the only way out: no way leads back to the plan step. The driver checked the brief before its commit,
    so a later failure is rare.
  - IF task-1's diff changes or deletes the brief file, THEN the review prompt lists that path in the unplanned-files
    data (it is an unplanned file, see Terms), and `code-reviewer.md` item 8 makes it a critical finding (partner of
    AC-11). A fix task gets no unplanned-files block (AC-12); AC-9 already keeps its brief from the commit.

#### Edge cases

- **AC-13:** WHEN a task run resumes at the plan step, THE SYSTEM SHALL act by what it finds, with no new call
  where a brief exists:
  - at the plan step the brief file is the one path that may be dirty: the clean-tree check (`requireClean`) does not
    block the resume for it; any other dirty file stops the run with the usual message;
  - `briefCommit` is set and the brief file on disk equals its blob → no new commit; move to `implement:task-1`;
  - `briefCommit` is set and the brief file on disk was edited or deleted → restore the file from `briefCommit`
    and move to `implement:task-1`;
  - `briefCommit` is unset, HEAD changes only the brief file path, and its blob equals the file on disk → HEAD is the
    brief commit: no new commit; set `briefCommit` to HEAD; move on. The driver does not search commit subjects;
  - a valid uncommitted brief file → keep it, commit it, move on;
  - an invalid brief file → delete it and call the role again;
  - no brief file and no brief commit → call the role, as on a first start;
  - the fuse is reached before the call → gate:limit with returnTo plan, as for any call step.
- **AC-14:** WHEN gate:accept rejects a task run, THE SYSTEM SHALL move to `implement:fix-k` with no plan step; the
  fix task uses the brief's size and verify, and the brief file is not changed.
- **AC-15:** WHILE the run's spec flow is `branch`, THE SYSTEM SHALL run the plan step once and commit the brief on
  the current branch, as in AC-6.

## Non-functional requirements

- The plan step takes at most 180 s wall time (call, checks and commit): the median of the first ten task runs on this
  repo, read by hand from the "by step" line of the gate:accept card. A manual target: no automatic check and no eval
  tasks. The docs task changes the "2 min" of ADR 0018 to 180 s.
- The card is at most 80 lines and adds at most 8 KB to a prompt.
- The plan step makes at most 2 `boundedRole` rounds per attempt of the step (one retry on invalid output); each
  round's `call` is one `judgeCall` (as in `steps-plan.ts:114`), which may run the model once more after a turns, error or timeout ending, so an attempt
  makes at most 4 model calls. Each resume (after gate:limit or after a stop at plan) starts a new attempt.

## Out of scope

- ADR 0018 fields type, now → want, must stay, impact; escalation to a story; the brief gate; a scout in task mode.
- `run --stats` reading the brief's size (the "known size" share); the release number (Owner 11/12).
- A run that is already past base-check when this version starts: it goes on without a brief.
- Shipping `codemap.mjs` or the card to deployed projects (they get the no-card line, AC-4).
- A driver check for a new limit: the review role judges it (main decision 3).

## How to verify

```bash
pnpm test -- -t "taskplan1 AC-"
pnpm vitest run tests/arch/codemap.test.ts tests/run/engine-task.test.ts tests/run/engine-plan-mode.test.ts
pnpm codemap && git diff --exit-code CODEMAP.md
pnpm typecheck
.claude/bin/trace taskplan1
```

Manual check: `agent-stack run task "<small change>"` on this repo; see `docs/tasks/<run-id>.md` committed before
the first code commit, and `git log --oneline` shows `docs(task): plan for <run-id>` first.

## Changes
