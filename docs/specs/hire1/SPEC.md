---
stage: hire1
---

# Hire tdd, code-review, diagnosing-bugs and retro; prove each reaches its role

## Purpose

After this stage the driver puts three more hired workers into its prompts, and each call file proves which
workers went in. The operator chat reads a fourth worker, retro, at release. A test fails when a worker's
`usedBy` names a role and the worker does not reach that role's prompt.

What exists today:
- `templates/claude/workers/workers.json` lists 7 files of 4 workers (planner, architect, codebase-design,
  improve-codebase-architecture), each with `blobSha`, `commit`, `license`, `usedBy` and `notes`.
- `implementPrompt` and `reviewPrompt` (`src/run/engine/prompts-task.ts:15-137`) carry the design words of
  codebase-design and the CODEMAP Blocks section; `planPrompt` carries the planner (`plannerSection`).
- `workerSection` (`src/run/prompt-load.ts:75`) gives one line `worker <path> not installed` for a missing file;
  `logMissingWorkers` writes the same line into progress.
- `callClaude` (`src/run/claude.ts:127-135`) writes `calls/<n>-<role>.json` with `argv`, `exitCode`, `result`,
  `outcome` and `loops`. Nothing records which workers a prompt carried.
- The sources are checked: `.claude/tmp/workers-src/mattpocock-de544d8/` (mattpocock/skills commit
  `de544d8daf3a6da0c6e55fee8b0c136bef0b1b8e`, MIT).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0019](../../adr/0019-driver-layers-and-blocks.md) | 2026-12 (Owner 10/12) | §4 row "hired workers": a worker stays in `.claude/workers/`; the driver puts its text into a role prompt; a skill or doc uses it by one link line; `usedBy` is tested |

Owner decisions (task text and grill, 2026-12-10):
- **Q1 — test-conflict and decision reruns get no diagnosing-bugs.** The `r` answer at gate:limit with reason
  `test-conflict` or `decision` sets the task flag `noDiagnose`. Every `attempts += 1` removes it. Implement puts
  diagnosing-bugs into the prompt only when `attempts > 1` and the flag is not set.
- **Q2 — other reruns repeat the same attempt.** A rerun after `network`, `load`, `refused-command` or a raised
  fuse counts no attempt and follows the rule of that attempt: diagnosing-bugs is in the prompt when
  `attempts > 1`, and not when `attempts = 1`.
- **Q3 — the activation test reads `usedBy`.** A fixed list of `usedBy` strings maps to a role and the modes;
  an unknown string fails the test. The list: `plan role`, `implement role`, `implement retry`, `review role`,
  `skill /<name>`, `release retro`, `release audit`, `design step, later`. Strings with no prompt (`skill`,
  `release`, `later`) have their own tests, as W2.
- **Q4 — the builder returns the list.** `implementPrompt`, `reviewPrompt` and `planPrompt` return
  `{ text, workers }`. `roleCall` passes `workers` to `callClaude`, which writes it into the call file. Other roles
  write `[]`. Nobody searches the prompt text to build the list.
- **D1 — DEEPENING.md gets `usedBy: []`.** Its `usedBy` says `implement role`, `review role`, but no prompt
  carries it today: `SKILL.md` only links it (`codebase-design/SKILL.md:113`). The activation test would fail on
  it. This stage sets its `usedBy` to `[]` with the note `linked from SKILL.md; not put into a prompt`.
  The other choice, putting it into both prompts, adds its whole text to every implement and review call.
- **D2 — no change to the design words title.** "Design words (hired worker mattpocock/codebase-design/SKILL.md)"
  stays as it is; `tests/run/workers-prompts.test.ts:70` checks it.

### Minor decisions

- m1 — One `mattpocock/LICENSE`. The builder compares `git hash-object` of the de544d8 LICENSE and of
  `.claude/tmp/workers-src/mattpocock/LICENSE`; if they differ, the task stops and asks the human.
  (overridden in part: a check command in the plan task, not a test — `.claude/` is gitignored, so a test cannot
  read the source.)
- m2 — Files go to `mattpocock/tdd/{SKILL,tests,mocking}.md`, `mattpocock/code-review/SKILL.md`,
  `mattpocock/diagnosing-bugs/SKILL.md`, `mattpocock/retro/SKILL.md`; one `workers.json` entry per file;
  `source` = `skills/engineering/<name>/<file>`; `commit` = de544d8…; `license` = `mattpocock/LICENSE`.
- m3 — `usedBy`: tdd files `implement role`; diagnosing-bugs `implement retry`; code-review `review role`; retro
  `release retro`. `notes` repeat the contract, one line per rule (Contract → Worker contracts).
- m4 — Update the existing tests: the name list has eight names; the `agents/openai.yaml` test covers the new
  folders and also checks that `scripts/hitl-loop.template.sh` is absent.
- m5 — A missing worker: the prompt gets `worker <path> not installed`, the path is not in `workers`, and
  `logMissingWorkers` writes the line to progress. Implement checks diagnosing-bugs only on calls that need it.
- m6 — The order in `workers` is the order of the sections in the prompt; paths are relative to `.claude/workers`;
  tdd files go SKILL, tests, mocking. A judgment-role rerun in `call.ts` writes the same list.
- m7 — The diagnosing-bugs contract adds: the confirmed hypothesis goes into the implement report, not a commit.
- m8 — No contract line for `GLOSSARY.md`: `implementer.md` already leads to `docs/GLOSSARY.md`.
- m9 — The retro link line goes into step 5 "Retro" of Release order in `CONTRIBUTING.md`, in the form of
  ADR 0019 (Contract → Retro link line). A W2-like test checks it.
- m10 — One line in `CHANGELOG.md` under 0.6.14. No ADR 0019 and no GLOSSARY edits; `noDiagnose` is `(local)`.

## Terms

- **Hired worker** — see `docs/GLOSSARY.md`.
- **Attempt** — see `docs/GLOSSARY.md`; `task.attempts` counts them.
- **Route** — see `docs/GLOSSARY.md`; the "retry route" mode below is an implement call with `attempts > 1`.
- **Code map** — see `docs/GLOSSARY.md`; its Blocks section is what code-review checks Duplicated Code against.
- **Worker contract** (local): the rules in a worker section title that limit what the worker may do here.
- **noDiagnose** (local): a task flag; while it is set, implement gets no diagnosing-bugs.
- **Call file** (local): `calls/<n>-<role>.json` in the run folder, one per Claude call.
- **Activation test** (local): the test that reads `usedBy` and checks each worker reaches its role.

## Model and state transitions

The `noDiagnose` flag of a task, and whether implement gets diagnosing-bugs:

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| attempts = 1 | implement call | no diagnosing-bugs | AC-5 |
| attempts ≥ 2, no flag | implement call | diagnosing-bugs in the prompt | AC-4 |
| any | `r` at gate:limit (test-conflict or decision) | flag set | AC-6 |
| flag set | implement call | no diagnosing-bugs | AC-5 |
| flag set | `attempts += 1` (failAttempt, `r` at gate:limit, tests-changed `r`) | no flag | AC-6 |
| any | rerun after network, load, refused-command, raised fuse | unchanged | AC-5 |

## Contract

**Worker files** (`templates/claude/workers/`, byte-equal to the source, no frontmatter change):
`mattpocock/tdd/SKILL.md`, `mattpocock/tdd/tests.md`, `mattpocock/tdd/mocking.md`,
`mattpocock/code-review/SKILL.md`, `mattpocock/diagnosing-bugs/SKILL.md`, `mattpocock/retro/SKILL.md`.
Not copied: every `agents/openai.yaml`, `diagnosing-bugs/scripts/hitl-loop.template.sh`.

**Section order.** Implement: rules … data notice → design words → Blocks → tdd → diagnosing-bugs (retry only)
→ `Task <id>:`. Review: rules … data notice → design words → Blocks → code-review → `Task <id>:`.

**Section titles.** Each title has the form `<Name> (hired worker <path>; our rules win; contract: <rules>)`,
then `:`, an empty line and the body without frontmatter (`workerSection`). The tdd parts `tests.md` and
`mocking.md` follow `SKILL.md`, each with its own title `<Name> (hired worker <path>; our rules win)`.

**Worker contracts** (the `<rules>` text; the same lines go into `notes`):

| Worker | Rules |
| --- | --- |
| tdd | the task and its verify are the seams: never ask the human to confirm seams; codebase-design is already in this prompt: never call the Skill tool |
| code-review | spawn no subagents; use no issue tracker; ask nothing; pick no fixed point and run no git command: the diff below is the change; answer only in our review output schema; check Duplicated Code against the blocks in the Blocks section of CODEMAP.md, not only inside the diff; take the arch-scan counts as facts, do not count them again |
| diagnosing-bugs | ask nothing: with no feedback loop, report BLOCKED; run no browser, no git bisect, no human-in-the-loop script; make no commit: state the confirmed hypothesis in your report; remove your debug logs before you report |
| retro (notes only) | operator chat at release; skip step 1 (writing-for-agents); suggestions only |

**Call file.** A new field `workers: string[]`: the paths, relative to `.claude/workers`, of the worker files
whose body this call's prompt carried, in prompt order. Examples:
- implement, attempt 1: `["mattpocock/codebase-design/SKILL.md", "mattpocock/tdd/SKILL.md", "mattpocock/tdd/tests.md", "mattpocock/tdd/mocking.md"]`;
- implement, attempt 2, no flag: the same plus `"mattpocock/diagnosing-bugs/SKILL.md"`;
- review: `["mattpocock/codebase-design/SKILL.md", "mattpocock/code-review/SKILL.md"]`;
- plan: `["ecc/planner.md"]`; clarify, spec, scout: `[]`.

**Task field.** `CycleRecord.noDiagnose?: true` in the run file; absent means not set.

**Retro link line** (CONTRIBUTING.md, Release order, step 5):
`method: \`.claude/workers/mattpocock/retro/SKILL.md\`; read it when its text is not in your prompt yet; our rules win; skip its step 1 (writing-for-agents); suggestions only.`

## Constraints

- **Must not:** add a dependency, a new worker loader, or a new prompt section for another worker. Reuse
  `workerSection`, `loadWorker`, `logMissingWorkers`. Check: review; `pnpm arch-scan` counts do not grow.
- **Must not:** change a byte of a worker file, or change the output schemas of implement and review.
  Check: the blob hash test (`tests/claude/workers.test.ts`); `pnpm typecheck`.
- **Must keep:** old call files without `workers` and old run files without `noDiagnose` stay valid for every
  reader (`lastCallOutput`, `run --stats`, run file load). Check: AC-10.
- **Must keep:** codebase-design stays pinned at commit `1fffdf0`; only DEEPENING.md `usedBy` and `notes` change
  (D1). Check: the blob hash test.
- **When goals conflict:** our rules and schemas > a worker's text > a short prompt.

## Acceptance criteria (EARS)

Tests carry `hire1 AC-n` in their names.

### Happy path

- **AC-1:** THE SYSTEM SHALL ship the six worker files of Contract → Worker files under
  `templates/claude/workers/mattpocock/`, each listed in `workers.json` with `name`, `file`, `repo`
  (`github.com/mattpocock/skills`), the full commit, `source`, `blobSha`, `license` (`mattpocock/LICENSE`),
  `usedBy` and `notes` as in m2, m3 and D1 (ADR-0019).
  - `generate` deploys them into `.claude/workers/` with the same blob hashes.
  - The worker name list has eight names: architect, code-review, codebase-design, diagnosing-bugs,
    improve-codebase-architecture, planner, retro, tdd.
- **AC-3:** WHEN the driver builds an implement prompt with the tdd files installed, THE SYSTEM SHALL put the tdd
  section (SKILL.md, then tests.md, then mocking.md) after the design words and Blocks and before `Task <id>:`,
  with titles and contract as in Contract (ADR-0019).
- **AC-4:** WHEN the driver builds an implement prompt for a task with `attempts > 1` and no `noDiagnose`, THE
  SYSTEM SHALL put the diagnosing-bugs section after the tdd section and before `Task <id>:`, with its contract.
  - This holds on every route: the retry route and a kept route alike.
- **AC-7:** WHEN the driver builds a review prompt, THE SYSTEM SHALL put the code-review section after the design
  words and Blocks and before `Task <id>:`, with its contract (ADR-0019).
- **AC-9:** WHEN any Claude call ends, THE SYSTEM SHALL write the field `workers` into its call file, as in
  Contract → Call file; `workers` comes from the prompt builder, never from a search of the prompt text.
  - A judgment-role rerun (`judgeCall`), a network restart and a quiet restart write the same list.
  - A role without workers (clarify, spec, scout) writes `[]`.
- **AC-11:** WHEN the test suite runs, THE SYSTEM SHALL check, for each `usedBy` string of each `workers.json`
  entry, that the worker reaches its role in each mode that calls the role: `plan role` in plan and story mode;
  `implement role` and `review role` in task and story mode; `implement retry` on an implement call with
  `attempts = 2` (ADR-0019).
  - The check fails when the path is not in that call's `workers`, or when a builder lists a path whose body
    is not in its text.
  - A worker added to `workers.json` with a prompt `usedBy` and not wired into the prompt fails the check.
- **AC-13:** THE SYSTEM SHALL have, in step 5 "Retro" of Release order in `CONTRIBUTING.md`, the retro link line
  of Contract, and a test SHALL check that each `usedBy` `release retro` names its worker path
  `.claude/workers/<file>` in `CONTRIBUTING.md`.

### Unhappy path

- **AC-2:** IF a shipped worker file differs from its `blobSha`, or an `agents/openai.yaml` or
  `diagnosing-bugs/scripts/hitl-loop.template.sh` exists under `templates/claude/workers/mattpocock/`, THEN THE
  SYSTEM SHALL fail the workers test (partner of AC-1).
- **AC-5:** IF the implement call has `attempts = 1`, or the task has `noDiagnose`, THEN THE SYSTEM SHALL leave
  diagnosing-bugs out of the prompt and out of `workers`, and SHALL NOT log it as missing (partner of AC-4).
  - The first attempt of a fix task gets none.
  - A rerun after network, load, refused-command or a raised fuse keeps the attempt's rule: none at
    `attempts = 1`; the section at `attempts > 1` without the flag.
- **AC-8:** IF a worker file a prompt needs is not installed, THEN THE SYSTEM SHALL put the line
  `worker <path> not installed` where its section goes, leave the path out of `workers`, write the same line to
  progress, and go on with the call (partner of AC-3, AC-4, AC-7).
- **AC-10:** IF a call file has no `workers` field, or a run file task has no `noDiagnose`, THEN THE SYSTEM SHALL
  read it as before: `lastCallOutput`, `run --stats` and the run file load give the same result as today
  (partner of AC-9).
  - A `noDiagnose` value other than `true` in a run file is `Malformed(tasks[i].noDiagnose)`.
- **AC-12:** IF a `usedBy` string is not in the fixed list of Q3, THEN THE SYSTEM SHALL fail the activation
  test, naming the entry and the string (partner of AC-11).
- **AC-14:** IF a `usedBy` `release retro` worker path is not named in `CONTRIBUTING.md`, THEN THE SYSTEM SHALL fail
  the test of AC-13, naming the path (partner of AC-13).

### Edge cases

- **AC-6:** WHEN the human answers `r` at gate:limit with reason `test-conflict` or `decision` and the gate names
  a task, THE SYSTEM SHALL set `noDiagnose` on that task; WHEN any code path adds 1 to `task.attempts`
  (`failAttempt`, `r` at gate:limit, `r` at tests-changed), THE SYSTEM SHALL remove it.
  - The flag is in the run file, so a resume after the gate keeps it.
  - A `decision` stop of the plan or spec role names no task: no flag is set.
  - Example (default `run.attempts: 2`): attempt 1 fails → attempts 2 → TEST_CONFLICT → `r` → flag → implement
    without diagnosing-bugs → red check → gate:limit (attempts) → `r` → attempts 3, flag removed → implement with
    diagnosing-bugs.

## Non-functional requirements

- 0 extra Claude calls: the number of calls per task does not change.
- The implement prompt of a first attempt grows by the three tdd bodies plus at most 600 characters of titles;
  the review prompt by the code-review body plus at most 800 characters (measured by the AC-3 and AC-7 tests).

## Out of scope

- causes2 (the return cause of gate answers) — the next part of the epic split.
- A test for `release audit`: CONTRIBUTING step 7 names the worker by name, not by path; unchanged.
- architect (`design step, later`), DESIGN-IT-TWICE.md, HTML-REPORT.md: unchanged.
- The title of the design words section (D2) and the agent files `implementer.md`, `code-reviewer.md`.
- Edits to `docs/GLOSSARY.md` and ADR 0019 (m10).

## How to verify

```bash
# one-time, before the copy (m1): the two LICENSE blobs must be equal, else stop and ask
git hash-object .claude/tmp/workers-src/mattpocock-de544d8/LICENSE .claude/tmp/workers-src/mattpocock/LICENSE
pnpm test -- -t "hire1 AC-"
pnpm vitest run tests/claude/workers.test.ts tests/run/workers-prompts.test.ts
pnpm typecheck
.claude/bin/trace --terms hire1
```

## Changes
