---
stage: grill1
---

# One set of rules for questions: main and minor groups

## Purpose

After this stage, the questions before a spec follow one file: the grill skill
(`templates/claude/skills/grill/SKILL.md`, deployed as `.claude/skills/grill/SKILL.md`). The driver's clarify role
loads its rules from that file, as the implement role loads `implementer.md`. Questions come in two groups. The
human answers every **main question** (at most 5). Every **minor question** (at most 10) comes with a recommended
answer that holds unless the human changes it. The human sees every question, and the spec prompt asks the spec
role to state every minor decision it took (the driver does not check that the spec does).

What exists today:
- the grill skill asks "the whole current frontier" in each round, with no limit
  (`templates/claude/skills/grill/SKILL.md:16`);
- the clarify role has its own rules inside `clarifyPrompt` (`src/run/prompts.ts:77-93`), with "Ask at most 5
  questions". It does not read the grill skill (README, "Experimental parts": "the skill file itself is not
  loaded"). The task description says that in all six full runs so far the role asked exactly 5. A sixth question
  is lost: nothing records it, and the spec role decides it without saying so. No run file was checked for this
  count here;
- the clarify output has `questions` with `maxItems: 5` (`src/run/role-schemas.ts:21-29`,
  `src/run/schemas.ts:101-104`);
- gate:answers reads one line per question, then the size, then the stage id (`src/run/engine/steps-task.ts:161`);
- the run file keeps `answers` as `{question, answer}[]` (`src/run/run-file.ts:135-138`);
- the spec prompt gets the answers under "Answers (these are the grill):" (`src/run/prompts.ts:116`);
- the hostile-input list (injection, path traversal, secrets in logs) is written twice: in the grill skill
  (step 5) and in `templates/claude/agents/spec-reviewer.md` (rubric item 4).

This stage edits the merged specs v04 and scout1 (AC-24).

## Decisions

| ADR | Decided | What it means here |
| --- | --- | --- |
| [0001](../../adr/0001-pipeline-driver.md) | 2026-11-18 | The driver holds the order and the gates; the role only returns data |

Leonid decided these in the grill (2026-11-28):
- **The minor prompt.** After the main prompts, gate:answers has one repeating prompt `minor>`. It reads lines like
  `m3 <new answer>`. Enter ends it and keeps every other recommendation. So `--answer "m3 no" --answer ""` works
  from a chat. The card lists the minor questions as `m1`..`m10`, each with its recommendation. An unknown number
  or an empty answer goes through `invalid()`. A second line for the same number replaces the first.
- **One answers list.** Minor answers are stored in the same `run.answers` list as `AnswerRecord`, with two
  optional fields `group: "minor"` and `changed: true`. An old `run.json` without them loads as main answers only.
  `parseClarify` reads a missing `minor` as `[]`. `specPrompt` splits the list into main answers and minor answers.
- **`loadSkillRules`.** `clarifyPrompt` loads the grill `SKILL.md` body without its frontmatter. It requires a
  `## Under the driver` section and fails with the same kind of message as `loadAgent`. A small helper
  `loadSkillRules` sits next to `loadSkill`, with the same `FRONTMATTER` regex and the same `need` check as
  `loadAgent`. The prompt keeps only the description, the map, the stage ids in use, the ban on editing, and the
  line "follow 'Under the driver'".
- **One home of the hostile-input list: the grill skill.** Grill asks about hostile input first, and
  spec-reviewer checks that the spec covered it. `spec-reviewer.md` replaces its copy with one line that points to
  the grill skill's unhappy-paths step. `_normative.md` keeps naming grill as the home of the question rules.
- **`bigger`, and the minor decisions in the spec.** When the role finds more than 10 minor questions, it fills an
  optional one-line field `bigger`; the gate card shows it as a fact. The schema still refuses an 11th minor item.
  `maxItems` is 5 for main and 10 for minor, in `role-schemas.ts` and in `schemas.ts`. Any count of main questions
  from 0 to 5 is valid. `specPrompt` (not the spec skill) tells the spec role to list every minor decision under its
  own heading, with `(changed)` next to the ones it changed. The spec skill stays unchanged.

Added by this spec (for the human to confirm):
- **No minor prompt when there is no minor question.** A proposal with an empty or missing `minor` gives the card
  and the prompts of today. So the existing gate tests and an old run keep their answers (Enter × 3 for one
  question).
- **The `minor>` prompt comes before the size.** The stage-id prompt stays last, because a resume reads the
  stage-id default from the last card prompt (`steps-task.ts:166`, v04 AC-68).
- **`changed: true` means "the human gave a line for it"**, even when the text equals the recommendation. The
  answer is the text of the last line for that number.
- **Size and stage-id proposal move into the skill's "Under the driver" section.** The prompt keeps the stage-id
  rule ("letters then digits, like A1") next to the ids in use, because both are about this call's data (v04 AC-48).
- **`$ARGUMENTS` in the grill body becomes `the task described below`**, not the description itself, so the
  description is in the prompt once.
- **The heading for minor decisions is `### Minor decisions`, inside the spec's `## Decisions`.** The grill said
  `(changed)`; this spec writes `(overridden)`, because `changed` already means "the human gave a line" in the run
  file. `(overridden)` marks a decision the spec role took otherwise than the minor answer it got.
- **`m<n>` and its answer come on one line.** A bare `m3` is an empty answer, so it goes through `invalid()` (the
  grill decision). So `follows: "text"` on the minor prompt means "on the same line only"; the v04 rule "or as the
  next answer" does not hold for it (AC-24 edits v04 "Gate card").
- **The harness floor stays 0.4.1 in this stage.** The driver now needs a section that every harness up to 0.5.4
  lacks, which by the v04 Term "Harness floor" raises the floor. But the floor compares against the harness version,
  and this stage does not change the version. The AC-11 check stops an old harness at clarify, after the scout
  call. Raising the floor to 0.6.0 is for the release step (NEEDS HUMAN DECISION). AC-24 edits the v04 Term.
- **A chat that sends `m3 no` to a main prompt** stores it as that main answer: main prompts take free text, as
  today. The `/drive` skill says how many main prompts come first.
- **Minor text is one line.** `parseClarify` turns every whitespace run in a minor question, its recommendation and
  `bigger` into one space, so this text cannot fake a card line or a prompt line.
- **The `/drive` skill** (`templates/claude/skills/drive/SKILL.md:62-63`) also describes the gate:answers input, so
  it is updated with README.md, docs/GLOSSARY.md and CODEMAP.md.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): role, step, driver, run, run file, gate, gate
card, size, operator chat, main question, minor question.

- **Main question** — as in the glossary (added in this change): a question the human answers; at most 5 per round.
- **Minor question** — as in the glossary (added in this change): a question with a recommended answer that holds
  unless the human changes it; at most 10 per round.
- **Grill skill** (local): `.claude/skills/grill/SKILL.md` in the project (deployed from
  `templates/claude/skills/grill/SKILL.md`).
- **Grill rules** (local): the body of the grill skill without its frontmatter, with `$ARGUMENTS` and
  `${CLAUDE_SKILL_DIR}` filled in.
- **Minor id** (local): `m<n>`, the number of a minor question in the order of `minor`, from `m1`.
- **Minor prompt** (local): the repeating prompt `minor>` of gate:answers.
- **Minor line** (local): one line read at the minor prompt that is not Enter and not `c`.
- **Minor record** (local): an `AnswerRecord` with `group: "minor"`.
- **Bigger note** (local): the optional `bigger` field of the clarify output.
- **Bigger fact** (local): the gate:answers card fact `bigger than stated: <bigger>`.
- **Minor answers block** (local): the "Minor answers" heading of the spec prompt, its lines, and the line after
  them that asks for `### Minor decisions`.
- **Changed** (local): `changed: true` on a minor record: the human gave a minor line for it.
- **Overridden** (local): the `(overridden)` mark in the spec's `### Minor decisions`: the spec role decided
  otherwise than the minor answer it got.

## Model and state transitions

No new step and no new state. gate:answers reads more lines; the step table of v04 is unchanged.

| State | Event | New state | Criterion |
| --- | --- | --- | --- |
| clarify | the grill skill is missing, empty, or has no `## Under the driver` section | stays at clarify, exit 1, no call | AC-11 |
| clarify | valid output (0–5 main, 0–10 minor) | gate:answers | AC-1, AC-3 |
| clarify | output with 6+ main or 11+ minor questions | the schema re-run of v04 AC-37 | AC-12 |
| gate:answers | Enter at the minor prompt | the size prompt | AC-5 |
| gate:answers | a valid minor line | the minor prompt again | AC-5 |
| gate:answers | an invalid minor line | the minor prompt again (terminal), or a refusal with exit 1 (`--answer`) | AC-13 |
| gate:answers | `c` at the minor prompt | cancelled | AC-14 |
| gate:answers | the answers run out at the minor prompt | stays waiting, exit 3, nothing applied | AC-14 |

## Contract

**`loadSkillRules`** (in `src/run/prompts.ts`, next to `loadSkill`):

```ts
export function loadSkillRules(projectDir: string, name: string, args: string, need: { re: RegExp; what: string }): string
```

- It reads `.claude/skills/<name>/SKILL.md`, fills `${CLAUDE_SKILL_DIR}` and `$ARGUMENTS` as `loadSkill` does,
  removes the frontmatter with the same `FRONTMATTER` regex as `loadAgent`, and trims the rest.
- Missing file: `RunError` (exit 1) `skill not found: <file> (run <cmd> update)`, the `loadSkill` text.
- Empty body: `RunError` (exit 1) `skill <file> is out of date: no rules (run <cmd> update --force, or add it)`.
- No match of `need.re`: `RunError` (exit 1) `skill <file> is out of date: no <need.what> (run <cmd> update --force,
  or add it)`.
- For the grill skill: `need` is `{ re: /^## Under the driver[ \t]*$/m, what: '"## Under the driver" section' }`,
  and `args` is `the task described below`.

`<file>` is the absolute path, `<cmd>` is `commandName()`.

`clarifyPrompt` takes the project folder first, as `specPrompt` does:
`clarifyPrompt(projectDir: string, p: { description: string; used: string[]; map?: readonly string[] }): string`.
The clarify step passes `ctx.projectDir`.

**The clarify prompt** (sent on stdin). The old bullets "Ask at most 5 questions…", "Size the work…" and "Propose a
stage id…" are gone:

```text
# Role: clarify

The driver has created the run. You only read the code and ask; you must not edit files, write a spec or a plan, run commands, commit or branch.

Rules (.claude/skills/grill/SKILL.md); follow 'Under the driver':

<grill rules>

Task description:
<description>
<map section, when there is one (scout1)>

- A stage id is letters then digits, like A1, and is not one already in use.
- Ids already in use: <ids joined by ", ", or none>.
```

**The grill skill** (`templates/claude/skills/grill/SKILL.md`). The frontmatter `description` no longer says
"until nothing is left open"; it says "in rounds of main and minor questions".

This repo runs on its own deployed harness, so its `.claude/skills/grill/SKILL.md` needs the new section too.
guard-file blocks a role's edit there, so the human runs `agent-stack update` (or `update --force` for a changed
file) after the build, before the next task run in this repo (How to verify). The section "How":
- step 2, "Ask in rounds": the line "One round = the whole current frontier" goes. A round takes questions from
  the current frontier in two groups:
  - **Main** — at most 5: the questions whose answer changes the work the most. The user answers each one. The
    format is today's (`❓ **3. Duplicate events** — …` and `➡️ Recommended: …`);
  - **Minor** — at most 10: each with a recommended answer in one line, numbered `m1`, `m2`, …. When the user
    says nothing about a minor question, its recommendation is accepted. The user may change any of them;
  - each question is one sentence, worded so that "yes" accepts the recommendation. Always recommend; never ask
    open-ended;
  - when there are more than 10 minor questions, say that the work is probably bigger than stated. Ask the 10
    that matter most; the rest wait for the next round.
- step 4: rounds go on until the user stops (or the frontier is empty).
- step 5 keeps the hostile-input list (injection (SQL, shell), path traversal (`../`), secrets in logs and error
  messages). It is the one home of that list.

A new last section `## Under the driver`, in the form of `implementer.md`'s. It says:
- the driver gives you the task description, a starting map and the stage ids in use; there is no chat: you ask
  one round, and the human answers at gate:answers;
- you have Read, Glob and Grep only: look facts up yourself, do not delegate (step 3 names a subagent for a chat);
- put the main questions in `questions` and the minor ones in `minor`, each as `{text, recommended}`. 0 to 5 main
  questions are valid; at most 10 minor;
- if you found more than 10 minor questions, put the 10 that matter most in `minor`, and say in `bigger`, in one
  line, that the work is probably bigger than stated and why;
- size the work: task, story or epic. Propose a stage id and a title; for an epic, a split into stages (id and
  goal each);
- do not write ADRs or a spec: the section "Output" is for a chat. The spec role gets your questions with the
  human's answers.

**The clarify output** (`structured_output`; `src/run/role-schemas.ts` and the check in `src/run/schemas.ts`):

| Field | Type | Rule |
| --- | --- | --- |
| `questions` | `{text, recommended}[]` | required; `maxItems: 5` (main) |
| `minor` | `{text, recommended}[]` | optional; `maxItems: 10`; `text` and `recommended` non-empty after trim |
| `bigger` | string | optional |
| `size`, `stage`, `split` | as v04 | unchanged |

- Validator messages: `questions must be at most 5 of {text, recommended}` (as today);
  `minor must be at most 10 of {text, recommended}, both non-empty` (also for `minor` that is not an array, such as
  `null`); `bigger must be a string`. Only a missing `minor` reads as `[]`. `checkClarify` checks them in this
  order: `questions`, `minor`, `bigger`, then `size`, `stage` and `split` as today; the first fault gives the
  message.
- The JSON schema of a minor item has `minLength: 1` on `text` and `recommended`.
- `ClarifyOutput` (`src/run/schemas.ts`) gains `minor: { text: string; recommended: string }[]` (always set; a
  missing `minor` reads as `[]`) and `bigger?: string`.
- `parseClarify` turns every match of `/\s+/u` in a minor `text`, a minor `recommended` and `bigger` into one space,
  and trims. A `bigger` that is then empty is left out.
- The JSON schema of `minor` has a `description`: "Minor questions, each with a recommended answer that holds unless
  the human changes it. At most 10." `bigger` has: "Only when you found more than 10 minor questions: one line that
  says the work is probably bigger than stated, and why."

**gate:answers** (replaces the "answers" item of v04 "Gate input" and its card):
- Facts, in order: `Description: …`; `Proposed: size …, stage …`; the split parts (as today); one fact per main
  question `Q<i>: <text> [recommended: <recommended>]` (as today); one fact per minor question
  `m<n>: <text> [recommended: <recommended>]`; when there is a bigger note, the bigger fact
  `bigger than stated: <bigger>`; then the decision facts (as today). The minor facts and the bigger fact are kept
  whole (`Facts.whole`): the terminal never cuts them, so the human reads every minor question in full.
- Prompts, in order: one per main question (as today); **the minor prompt, only when `minor` is not empty**; the
  size; the stage id. The minor prompt has one answer per minor id, in order, then `c`. For 3 minor questions it is
  exactly:

  ```json
  { "text": "minor answers: m<n> and your answer on one line changes one, repeat for more; Enter keeps the other recommendations",
    "default": "",
    "answers": [ { "key": "m1", "follows": "text", "label": "change minor answer 1 (same line)" },
                 { "key": "m2", "follows": "text", "label": "change minor answer 2 (same line)" },
                 { "key": "m3", "follows": "text", "label": "change minor answer 3 (same line)" },
                 { "key": "c", "follows": null, "label": "cancel" } ] }
  ```

  The `text` is literal (`m<n>` is written as it is). `default` `""` means Enter ends the list. This prompt reads
  many lines; every other card prompt reads one.
- Before the first `minor>`, the gate prints one line:
  `Minor answers: Enter keeps every recommendation; m<n> and your answer on one line changes one.`
- At the minor prompt, each line is trimmed, then:
  - empty (Enter): the prompt ends;
  - `c`: cancel, as at every gate:answers prompt;
  - it matches `^m([1-9][0-9]*)[ \t]+(.+)$` and the number is at most the count of minor questions: the answer for
    that minor id becomes the text after the spaces; a later line for the same id replaces it; the prompt asks
    again;
  - it matches `^m([1-9][0-9]*)$`: `invalid()` with `m<n> needs an answer after the number.`;
  - it matches `^m([1-9][0-9]*)[ \t]+(.+)$` and the number is above the count:
    `invalid()` with `There is no minor question m<n>; type m1 to m<count>, or Enter to keep the rest.`;
  - anything else: `invalid()` with `Type m<n> and your answer, Enter to keep the rest, or c to cancel.`
  In the two messages "m<n> needs an answer…" and "There is no minor question m<n>…", `<n>` is the digits as
  typed and `<count>` is the count of minor questions. Every other `m<n>` in this section (the prompt `text`, the
  line before `minor>`, and "Type m<n> and your answer…") is literal.
  At a terminal `invalid()` prints the line and the prompt asks again. Under `--answer` it refuses with exit 1 and
  applies nothing (v04 AC-70).
- The prompt text at the terminal is `minor> `.

Worked case. Clarify returns this `structured_output`:

```json
{ "questions": [ { "text": "Which file?", "recommended": "hello.txt" } ],
  "minor": [ { "text": "Keep the run id in the log line?", "recommended": "yes, keep it" },
             { "text": "Sort the list by name?", "recommended": "yes, by name" },
             { "text": "Print a line for every skipped file?", "recommended": "yes, one line each" } ],
  "size": "task",
  "stage": { "id": "A1", "title": "Hello" } }
```

The human runs
`--resume <id> --answer "" --answer "m3 no" --answer "m3 only for errors" --answer "" --answer "" --answer ""`
(main 1, two minor lines, Enter, size, stage id). Then `run.answers` is:

```json
[ { "question": "Which file?", "answer": "hello.txt" },
  { "question": "Keep the run id in the log line?", "answer": "yes, keep it", "group": "minor" },
  { "question": "Sort the list by name?", "answer": "yes, by name", "group": "minor" },
  { "question": "Print a line for every skipped file?", "answer": "only for errors", "group": "minor", "changed": true } ]
```

**Run file.** `answers` items are `{ question, answer, group?, changed? }`:
- main records come first, in the order of `questions`; then one minor record per minor question, in the order
  `m1`, `m2`, …; the minor record's `answer` is the recommendation, or the human's text with `changed: true`;
- main records have neither key; a minor record without a human line has no `changed` key;
- the run-file check (`src/run/run-file.ts`) accepts `group` only as `"minor"`, and `changed` only as `true` and
  only on a record with `group: "minor"`. Any other value refuses the run file, as any other bad field of
  `answers` does today: `run.json is malformed: answers` (the field name, as `tests/run/store.test.ts` pins it);
- the epic path stores the same list (it is not used after an epic).

`AnswerRecord` (`src/run/types.ts`) gains `group?: "minor"` and `changed?: true`.

**The spec prompt** (replaces the "Answers (these are the grill):" block of v04 "Role prompts"):

```text
Main answers (these are the grill; the human answered each):
Q: <question>
A: <answer>

Q: …

Minor answers (these are the grill too; each is the recommendation unless the human changed it):
- m1: <question> — <answer> (recommended)
- m2: <question> — <answer> (changed by the human)

Look at each minor answer again after the main answers: a main answer can change it. In the spec, list every minor decision you took under the heading `### Minor decisions` inside `## Decisions`, one line each, in the order m1, m2, …; write `(overridden)` after each one you decided otherwise than its answer above, with the reason.
```

- With no main records, the main block holds `(none)` after its heading.
- With no minor records (an old run, or a clarify with no minor questions), the minor answers block is left out.
- The map section and `The /spec skill follows.` come after this block, as today (scout1).
- The minor answers block is built from the stored minor records, so every spec call of the run gets it: re-runs (v04
  AC-37, AC-38), runs after a spec-approve reject, and runs after gate:limit.

**spec-reviewer** (`templates/claude/agents/spec-reviewer.md`, rubric item 4). The words from "injection (SQL,
shell)" to "error messages" go; "and hostile input wherever outside text comes in:" stays before them. In their
place: "the list in the grill skill's step "Hunt for the unhappy paths" (`.claude/skills/grill/SKILL.md`)."

**Docs.**
- README.md: line 77 (`/grill` in rounds of main and minor questions), line 178 (clarify: up to 5 main questions
  and up to 10 minor ones; at gate `answers` you answer each main question and may change any minor answer), and
  the `/grill` row of "Experimental parts" (the clarify step loads the grill skill).
- docs/GLOSSARY.md: "Role" says clarify takes its rules from the grill skill (only scout keeps its rules in the
  driver's prompt); the entries "Main question" and "Minor question" (added with this spec).
- CODEMAP.md: the `prompts.ts` mention in the `src/run/` row says it loads the grill skill for clarify
  (`loadSkillRules`).
- The comment above `scoutPrompt` (`src/run/prompts.ts:51`, "the rules live here, as clarify's do") says that only
  the scout keeps its rules in the prompt.
- `templates/claude/skills/drive/SKILL.md`: gate:answers takes one `--answer` per main question, then, when the
  card has the minor prompt, zero or more `m<n> <answer>` lines and one `--answer ""`, then the size and the stage
  id.
- CHANGELOG.md, section `## 0.6.0 — unreleased`: one item on the two groups and the clarify role reading the grill
  skill, and one upgrading line: run `agent-stack update`; a grill skill you changed is kept, so add its
  `## Under the driver` section by hand or run `update --force`. Until then a task run stops at clarify with the
  AC-11 message.

## Constraints

- **Must not:** add a dependency, a run file field (only the two optional keys of `answers` items), a new step, a
  new source file, or a new gate. Check: review of `package.json`, `RunFile` and `AnswerRecord` in
  `src/run/types.ts`, and `src/`.
- **Must not:** keep any question rule (a count, a group, "recommended") as text in `clarifyPrompt`. Check: the
  AC-2 test.
- **Must not:** change the spec skill (`templates/claude/skills/spec/SKILL.md`), the version in `package.json`, or
  the flags of any role's argv; only the value of clarify's `--json-schema` changes. Check: review of the diff;
  the existing argv tests.
- **Must keep:** an old run file loads and goes on: a `proposal` without `minor`, `answers` without `group`, a
  kept card without the minor prompt. Check: AC-9 and AC-10 tests.
- **Must keep:** gate:answers for a proposal with no minor questions and no bigger note exactly as today: the
  same card facts, the same prompts. Check: the existing `engine-task` and `engine-cards` tests stay green unchanged.
- **Must keep:** the stage-id prompt as the last card prompt (v04 AC-68 resume). Check: the AC-5 test.
- **Must keep:** the v04, scout1 and other existing tests green. What changes in them: the clarify prompt
  assertions in `tests/run/prompts.test.ts` and `tests/run/scout-prompts.test.ts` that pin the old inline rules,
  the spec prompt assertions that pin `Answers (these are the grill):`, and
  `tests/claude/harness.test.ts:111` (`secrets in logs and error messages` in the spec-reviewer rubric), which
  the AC-7 assertions replace. Test repos that run clarify need the grill skill with `## Under the driver`. No
  other assertion may be weakened. Check: `pnpm test`; review of the
  test diff.
- **When goals conflict:** an old run going on > the new minor group. The human seeing every question > a short
  card.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN the clarify step builds its prompt, THE SYSTEM SHALL send the Contract's clarify prompt, with the
  grill rules loaded by `loadSkillRules` from the project's `.claude/skills/grill/SKILL.md`. In a test project
  whose grill skill has a frontmatter and the body `RULES-MARK for $ARGUMENTS` plus a `## Under the driver`
  section, the prompt SHALL hold that body exactly once, without the frontmatter, with the line
  `RULES-MARK for the task described below`.
- **AC-2:** THE SYSTEM SHALL keep no question rule in `clarifyPrompt`: with the AC-1 test skill, the prompt SHALL
  not contain `at most 5`, `Size the work` or `Propose a stage id`, and the lines outside the grill rules SHALL be
  exactly the Contract's lines.
- **AC-3:** WHEN the clarify output has 0 to 5 `questions` and 0 to 10 `minor` items with non-empty `text` and
  `recommended`, THE SYSTEM SHALL accept it. `parseClarify` SHALL return `minor` (one line each, as the Contract
  says) and `bigger` when it is set and not empty after the one-line rule (an empty one is left out). The clarify
  JSON schema SHALL have `maxItems` 5 for `questions` and 10 for `minor`, `minLength: 1` on a minor item's `text`
  and `recommended`, and the optional properties `minor` and `bigger` with the Contract's `description` texts.
- **AC-4:** WHEN gate:answers is shown for a proposal with at least one minor question, THE SYSTEM SHALL build the
  card of the Contract: a fact `m<n>: <text> [recommended: <recommended>]` for each minor question after the main
  question facts, and the minor prompt after the main prompts and before the size. WHEN the proposal has a bigger
  note, the card SHALL hold the fact `bigger than stated: <bigger>`.
- **AC-5:** WHEN the human answers the minor prompt, THE SYSTEM SHALL print the Contract's line before the first
  `minor>`, read minor lines until Enter, as the Contract says, then go on to the size and the stage id. With the Contract's worked case, `run.answers` SHALL equal the
  worked case's list. The stage-id prompt SHALL stay the last card prompt.
- **AC-6:** WHEN the spec step builds its prompt for a run with minor records, THE SYSTEM SHALL send the Contract's
  answers block: the main answers, then each minor answer marked `(recommended)` or `(changed by the human)`, then
  the line that asks for `### Minor decisions` with `(overridden)`. With the worked case, the prompt SHALL hold
  `- m3: Print a line for every skipped file? — only for errors (changed by the human)`.
- **AC-7:** THE SYSTEM SHALL keep the hostile-input list in one file: `templates/claude/skills/grill/SKILL.md`
  SHALL hold `path traversal`, and `templates/claude/agents/spec-reviewer.md` SHALL not hold it and SHALL name
  `.claude/skills/grill/SKILL.md`. `templates/claude/_normative.md` SHALL still map "questions (grill, clarify)" to
  `.claude/skills/grill/SKILL.md`.
- **AC-8:** THE SYSTEM SHALL ship the grill skill of the Contract: `templates/claude/skills/grill/SKILL.md` SHALL
  hold a line `## Under the driver`, SHALL name both limits (`at most 5` and `at most 10`), and SHALL not hold
  `the whole current frontier`. Its frontmatter `description` SHALL hold `main and minor questions` and SHALL not
  hold `until nothing is left open`. The file SHALL have at most 80 lines.

### Unhappy path

- **AC-9:** IF a stored `proposal` has no `minor` field (a run from before this stage), THEN THE SYSTEM SHALL read
  it with `minor` `[]`, show gate:answers with no minor fact and no minor prompt, and take today's answers
  (partner of AC-3, AC-4).
- **AC-10:** IF a run file's `answers` items have no `group` and no `changed`, THEN THE SYSTEM SHALL load them as
  main answers, and the spec prompt SHALL have no minor answers block. IF an item has `group` other than
  `"minor"`, `changed` other than `true`, or `changed` without `group: "minor"`, THEN THE SYSTEM SHALL refuse the
  run file with `run.json is malformed: answers` (partner of AC-5, AC-6).
- **AC-11:** IF `.claude/skills/grill/SKILL.md` is missing, has an empty body, or has no `## Under the driver` line,
  THEN THE SYSTEM SHALL make no clarify call, keep `next` at `clarify`, and exit 1 with the Contract's
  `loadSkillRules` message for that case (partner of AC-1).
- **AC-12:** IF the clarify output has 6 or more `questions`, 11 or more `minor` items, a `minor` that is not an
  array (`null` included), a minor item that is not `{text, recommended}` with both strings, a minor item with an
  empty `text` or `recommended`, or a `bigger` that is not a string, THEN the check SHALL fail with the Contract's
  message, and the step SHALL treat it as a schema mismatch (v04 AC-37) (partner of AC-3).
- **AC-13:** IF a minor line is `m<n>` with no answer, names a number above the count, or has another form, THEN
  THE SYSTEM SHALL call `invalid()` with the Contract's message: at a terminal it asks again; under `--answer` it
  exits 1, applies nothing, and the run keeps waiting at gate:answers (partner of AC-5).
- **AC-14:** IF the human types `c` at the minor prompt, THEN THE SYSTEM SHALL cancel the run as at the other
  gate:answers prompts. IF the `--answer` lines run out at the minor prompt, THEN THE SYSTEM SHALL apply nothing,
  keep the run waiting and exit 3 (v04 AC-70) (partner of AC-5).
- **AC-15:** IF a minor question, its recommendation or the bigger note holds a newline or another whitespace run,
  THEN `parseClarify` SHALL make it one line, so the card fact and the spec prompt line each stay one line
  (partner of AC-4, AC-6).

### Edge cases

- **AC-16:** WHEN the clarify output has 0 main questions and some minor ones, THE SYSTEM SHALL show no main prompt
  and start gate:answers input at the minor prompt. The waiting line of v04 AC-68 then lists the minor prompt's
  keys (`m1 <text> | … | c`), as it does for any first prompt.
- **AC-17:** WHEN the clarify output has no minor questions and no bigger note, THE SYSTEM SHALL build the same
  gate:answers card and prompts as before this stage.
- **AC-18:** WHEN two minor lines name the same minor id, THE SYSTEM SHALL keep the text of the later one, with
  `changed: true`.
- **AC-19:** WHEN a minor line repeats the recommendation word for word, THE SYSTEM SHALL still store it with
  `changed: true`.
- **AC-20:** WHEN the spec role runs again in the same run (a re-run, after a spec-approve reject, or after
  gate:limit with reason decision), THE SYSTEM SHALL give it the same minor answers block. A spec retry after gate:limit
  (decision) with a changed minor answer SHALL hold both the "FROM THE HUMAN" answer (v04 AC-57) and the changed
  minor line.
- **AC-21:** WHEN the size is epic, THE SYSTEM SHALL read the minor prompt before the size as for task and story,
  and store the minor records in `run.answers`.
- **AC-22:** WHEN the proposal has a bigger note and no minor questions, THE SYSTEM SHALL show the bigger fact
  (`bigger than stated: <bigger>`) and no minor prompt.
- **AC-23:** THE SYSTEM SHALL update the docs of the Contract's "Docs" part. The test checks that the
  `## 0.6.0 — unreleased` section of `CHANGELOG.md` holds `minor` and `## Under the driver`, that `README.md` does
  not hold `the skill file itself is not loaded`, and that the `/drive` skill holds `m<n>`.
- **AC-24:** THE SYSTEM SHALL edit the merged specs in place, each with a `## Changes` entry (date, what, why:
  grill1):
  - **v04**: "Role prompts" (clarify: the grill rules; spec: the answers block), "One source of rules" (clarify
    from the grill skill), AC-4 (clarify reads a skill file too), "Role outputs" (clarify: `minor`, `bigger`),
    "Gate input" (answers: the minor prompt), "Gate card" (`prompts` of gate:answers; the minor prompt reads many
    lines; its `follows: "text"` is same-line only), the `--answer` example for gate:answers, the run file rows
    `answers` and `proposal` (it also holds `minor` and `bigger`), AC-68 (gate:answers facts), and the Term "Harness floor" (a section the driver needs is also
    checked when it is read, AC-67 and grill1 AC-11; the floor rises at a release);
  - **scout1**: "The map section", the clarify bullet: the section comes after the description and before the
    empty line and the stage-id lines; and the Decisions bullet "The scout's rules live in the driver's prompt, as
    clarify's do": only the scout's do.

  Check: `.claude/bin/trace v04` and `.claude/bin/trace scout1` pass.

## Non-functional requirements

- A clarify output gives at most 5 main prompts and at most 1 minor prompt; the human sees at most 15 questions per
  run (5 main + 10 minor).
- The clarify prompt grows by the size of the grill rules only: one more file read per clarify step (the grill
  skill), besides the scout map read of today. The shipped grill skill stays at most 80 lines (43 today).
- The minor prompt takes any count of minor lines; with `n` minor questions, `n` lines plus Enter set every minor
  answer.

## Out of scope

- A new pipeline size with a lower limit of questions.
- Rounds of questions under the driver (one round only), and a gate:answers that asks clarify again.
- Any change for other models.
- Showing the bigger note to the spec role, or stopping the run because of it.
- A limit on the length of a question, a recommendation or the bigger note (main questions have none today
  either).
- Making a main question one line. A main `text` with a newline prints as a multi-line fact today, and it could
  fake an `m1: …` line on the new card. It stays as it is, because gate:answers for main questions must not change
  (Constraints); the role that writes it is the project's own clarify call, not outside input.
- A change to the spec skill, the plan skill, or the gate:limit card (its "decision" text is about the spec and
  plan roles, not clarify).
- Changing a main answer after the minor prompt; to change one, the human cancels and starts again.
- Checking that the committed spec has `### Minor decisions`: the spec prompt asks for it; the driver does not
  check it.
- A main prompt that refuses an `m<n> …` answer (a chat that miscounts the main prompts).
- `m<n>` alone with the answer as the next line (as `r` works at other gates).
- Raising `HARNESS_FLOOR` (a release step).

## How to verify

```bash
pnpm typecheck
pnpm build
pnpm vitest run -t "grill1 AC-"    # every criterion of this spec, with the fake claude only
pnpm test                          # v04, scout1 and the rest stay green
.claude/bin/trace --terms grill1
.claude/bin/trace grill1
.claude/bin/trace v04
.claude/bin/trace scout1
# Manual, once, after the build: this repo's own harness gets the new grill skill
node bin/cli.mjs update && grep -q '^## Under the driver' .claude/skills/grill/SKILL.md && echo ok
# Manual, once: a chat answers a minor question
#   agent-stack run task "<x>", then at gate:answers:
#   agent-stack run --resume <id> <one --answer "" per main question> --answer "m1 no" --answer "" --answer "" --answer ""
#   then: jq '.answers' .claude/tmp/runs/<id>/run.json shows m1 with "changed": true
```

## Changes

None: this is the first version.
