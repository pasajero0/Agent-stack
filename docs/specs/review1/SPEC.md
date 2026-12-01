---
stage: review1
---

# Spec review findings and excerpts travel in the spec role's answer; the driver writes the review files

## Purpose

Defect #83 (`docs/defects.md`). Under the driver, the spec role cannot write its two review files. The spec
prompt tells it to write `spec-excerpts.md` and `spec-findings.md` into the stage folder `.claude/tmp/<stage>/`.
In run metrics1, Claude Code itself refused the role's write to `.claude/tmp/<stage>/`
(`permission denied: Write`), not the guard-file hook. So the spec-approve card shows no review.

After this stage the spec role returns its review in its structured answer: the count of full passes, the
findings and the excerpts text. The driver writes the two files into the stage folder from that answer. The
spec-approve card reads `spec-findings.md` as it does today.

What exists today:
- `src/run/engine/spec-findings.ts`: the findings form (line 4), the line regex `LINE` (line 28),
  `parseFindings`, `readFindings`, `REVIEW_FILES`, `clearReviewFiles`, `findingsFacts`.
- `src/run/engine/steps-spec.ts:133-185`: the spec step calls `clearReviewFiles` before each role call (F1),
  then `judgeCall(ctx, "spec", …, parseSpecOut)`, then the bounds check, then the commit or the undo.
- `src/run/engine/steps-spec.ts:256-261`: the card adds the review lines only when `readFindings` is not null;
  with no file it shows nothing about the review.
- `src/run/prompts.ts:128-134`: the review block of `specPrompt` names `${stageFolder}/spec-excerpts.md` and
  `${stageFolder}/spec-findings.md` as write paths.
- `src/run/role-schemas.ts:62-66` and `src/run/schemas.ts:165-168, 237-242`: the spec answer is
  `{ specPath, summary, needsHumanDecision }`.

This stage edits the merged spec v04 ("Gate card", "Spec review loop", "Role outputs").

## Decisions

No ADR. The human decided these in the grill (2026-12-01):
- **No temp file for the excerpts.** The spec role puts the excerpts text into each spec-reviewer prompt and into
  its answer. It writes no file in a role TMPDIR. The other way (the driver makes a temp folder and passes
  `--add-dir`) is not taken in this stage.
- **Three required answer fields:** `fullPasses` (an integer from 0 to 3), `findings`
  (`{severity, status, section, line, text}[]`) and `excerpts` (a string). "No review" is `fullPasses` 0, an empty
  `findings` and an empty `excerpts`; the driver then writes neither file.
- **The card says when there was no review:** with no findings file it shows
  `review: none — the spec role made no full pass`. With `fullPasses` ≥ 1 and no findings it shows
  `review: full pass N of 3` and no `NOT CLEAN` block.
- **The chat path stays.** A `/spec` run in chat (no driver) still writes the two files into the stage folder
  itself. The guard-file allowance (hooks test "Q1 AC-7") stays. Only the driver path changes.
- **The driver writes only from an accepted answer:** after the bounds check passes, before the commit, and also
  in the AC-87 "nothing changed" return. An answer from a round the driver undoes writes no file. The F1 clear
  before each role call stays.

Added by this spec (for the human to confirm):
- **Findings need a full pass.** The validator rejects a non-empty `findings` with `fullPasses` 0: a finding
  comes only from a full pass, and the card could not show it.
- **The answer is the only source.** `writeReviewFiles` removes both files first, then writes from the answer. A
  file the role managed to write itself never reaches the card under the driver.
- **Excerpts do not depend on the pass count.** The driver writes `spec-excerpts.md` when `excerpts` is not
  empty after trimming, and `spec-findings.md` when `fullPasses` ≥ 1.

### Minor decisions

- m1: The writer cleans every field in this order: first it removes the control characters that are not
  whitespace (U+0000-U+001F and U+007F-U+009F, except `\t`, `\n`, `\v`, `\f`, `\r`); then each run of `\s+` (which
  holds `\r`, `\n`, U+2028 and U+2029) becomes one space; then the field is trimmed.
  In `section` and `line`, `|` becomes `/`. So each finding stays one line that `LINE` reads. A round-trip test
  checks it. (The answer named only newlines; `LINE`'s `.` also stops at U+2028, so the rule is wider.)
- m2: A finding with a bad severity or status, or a `text` that is empty after the m1 cleaning, fails the schema;
  `judgeCall` runs the role again, as for one bad scout entry. (An empty cleaned `text` would write a line that
  `LINE` drops, so a red finding could leave the card.)
- m3: `line` is a string (`12`, `12-14`, `—`); it may be empty.
- m4: A pure `formatFindings(SpecFindings): string` sits next to `parseFindings`, and
  `writeReviewFiles(projectDir, stage, answer)` next to `clearReviewFiles`, both in `spec-findings.ts`. No new
  file and no CODEMAP entry.
- m5: `spec-excerpts.md` gets the excerpts text exactly as returned, with no size cap. The stage folder is never
  committed.
- m6: Under the driver, the spec-reviewer's memory between calls is the findings list the role passes in each
  point-check prompt, not a file. `spec-reviewer.md` says the caller gives the excerpts and the current findings
  in the prompt. The reviewer's output form stays.
- m7: The spec prompt states the review rule in words and names no path: "return the excerpts, full passes and
  findings in your answer; write nothing under .claude/" (this exact text, no backticks).
- m8: The prompt tests in `tests/run/spec-review-loop.test.ts:72-84` are rewritten under the same AC names, not
  deleted; their names also get `review1 AC-11`. The F1 test (line 162) changes its last check: after the new spec call the card holds `review: none`
  (its old check `not.toContain("full pass")` would match the new no-review line). `tests/run/schemas.test.ts:40,
  83, 125` gain the three fields (line 83 is the `required` list, v04 AC-37).
- m9: The `spec()` helper in `tests/run/engine-task-fixture.ts` defaults to `fullPasses: 0, findings: [],
  excerpts: ""`, so the spec-flow and restore tests pass unchanged. Only the new tests pass a review.
- m10: In the same change: v04 `SPEC.md` ("Gate card", "Spec review loop", "Role outputs", a Changes entry), the
  #83 row in `docs/defects.md`, a `CHANGELOG.md` section 0.6.4, and the glossary entries **Excerpts file** and
  **Full pass** (under the driver the excerpts come in the reviewer prompt and the driver writes the file from the
  answer). No new glossary word.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): driver, role, spec-approve, full pass, point check,
red finding, excerpts file. The stage folder is `.claude/tmp/<stage>/`, as in v04 (Q1).

- **Excerpts file** — as in the glossary; under the driver the driver writes it from the answer.
- **Full pass** — as in the glossary.
- **Red finding** — as in the glossary.
- **Review fields** (local): the three answer fields `fullPasses`, `findings` and `excerpts` of the spec role.
- **Findings file** (local): `spec-findings.md` in the stage folder, in the form of `spec-findings.ts` line 4.
- **Stage folder** (local): `.claude/tmp/<stage>/`; never committed.
- **Cleaned field** (local): a finding field after the m1 rule.
- **Accepted answer** (local): a spec answer of a round the driver does not undo: the bounds check passed, and
  the driver commits or returns through AC-87.

## Model and state transitions

No new step and no new state. The spec step writes two files before its commit; the step table of v04 is
unchanged.

## Contract

**Spec role answer** (`--json-schema` in `role-schemas.ts`, hand check in `schemas.ts`). All fields required:

```ts
interface SpecOutput {
  specPath: string;
  summary: string;
  needsHumanDecision: string[];
  fullPasses: number;            // integer, 0..3
  findings: {
    severity: "critical" | "warning" | "suggestion";
    status: "open" | "closed";
    section: string;
    line: string;                // may be empty
    text: string;                // non-empty after the m1 cleaning
  }[];                           // must be [] when fullPasses is 0
  excerpts: string;              // "" means none
}
```

**Findings file** (unchanged form, written by `formatFindings`):

```
Full passes: 2
- critical | open | Acceptance criteria | 41 | AC-3 has no outcome a test can assert
- warning | closed | NFR | 60 | no load condition
```

**Card line with no findings file:** `review: none — the spec role made no full pass`.

## Constraints

- **Must not:** add a dependency, a source file, a step, a role TMPDIR or `--add-dir`. Check: `git diff --stat`
  in review; no new entry under `dependencies` or `devDependencies` in `package.json`.
- **Must keep:** the findings form and `LINE` in `spec-findings.ts`; `MAX_FULL_PASSES` = 3; the F1 clear before
  each role call; the chat path in the spec skill; the guard-file allowance for the two files. Check: in
  `tests/run/spec-review-loop.test.ts` the tests at lines 103, 116, 122, 146 and 154 and the hooks test "Q1 AC-7"
  pass unchanged, and so do the template tests at lines 23 (Q1 AC-1), 35 (Q1 AC-7), 45 (Q1 AC-2) and 86; the F1
  test (line 162) changes only its check at line 183 (m8).
- **Must keep:** the spec commit holds only paths under the spec folder, the ADR folder and the glossary; never
  `.claude/tmp`. Check: AC-3 test.
- **When goals conflict:** a red finding shown to the human > a short card > fewer answer fields.

## Acceptance criteria (EARS)

Tests carry the prefix `review1 AC-n`.

### Happy path

- **AC-1:** THE SYSTEM SHALL list `fullPasses`, `findings` and `excerpts` under `required` in the spec role's
  JSON schema, with `fullPasses` an integer from 0 to 3, `severity` and `status` as enums, and `text` with
  `minLength` 1. `parseSpecOut` SHALL return the three fields typed.
- **AC-2:** WHEN the driver accepts a spec answer with `fullPasses` ≥ 1, THE SYSTEM SHALL write
  `spec-findings.md` into the stage folder with `formatFindings`, and SHALL create the stage folder when it is
  missing.
  - `readFindings` on that file SHALL give the same pass count and the same findings (status `open` → `open:
    true`).
  - With the fake claude, an answer with one open critical finding SHALL give a spec-approve card with
    `review: full pass N of 3`, `NOT CLEAN` and that finding's section and line.
- **AC-3:** WHEN the driver accepts a spec answer with an `excerpts` that is non-empty after trim, THE SYSTEM
  SHALL write `spec-excerpts.md` into the stage folder with the text exactly as returned. The spec commit SHALL
  hold no path under `.claude/tmp`.
  - An `excerpts` of only whitespace SHALL write no file.
- **AC-4:** WHEN the accepted answer has `fullPasses` ≥ 1 and no findings, THE SYSTEM SHALL show
  `review: full pass N of 3` on the card and no `NOT CLEAN` block.
- **AC-5:** WHEN the stage folder holds no `spec-findings.md` at the spec-approve card, THE SYSTEM SHALL show the
  line `review: none — the spec role made no full pass`.
  - With the fake claude, an answer with `fullPasses` 0, `[]` and `""` SHALL leave neither file and SHALL give
    this line.
- **AC-6:** WHEN the spec step returns through the AC-87 "nothing changed" path, THE SYSTEM SHALL write the
  review files from that answer as in AC-2 and AC-3.

### Unhappy path

- **AC-7:** IF a spec answer lacks one of the three review fields, has `fullPasses` outside 0..3 or not an
  integer, has a `findings` that is not an array, a finding that is not an object, a finding with an unknown
  severity or status, a `text` that is missing, not a string or empty after the m1 cleaning, a non-string `section` or `line`, an `excerpts` that
  is not a string, or a non-empty `findings` with `fullPasses` 0, THEN `validateOutput("spec", …)` SHALL return a
  mismatch text, so `judgeCall` treats the call as a schema failure (partner of AC-1).
  - A `text` of only `"\u001B"` (empty after the m1 cleaning) SHALL give a mismatch text.
- **AC-8:** IF the driver undoes a spec round (a bounds problem, a missing spec, a terms problem, the fuse, or
  the AC-57 decision stop), THEN THE SYSTEM SHALL write no review file from that answer (partner of AC-2).
  - With the fake claude: the last answer has findings, writes no spec and has a non-empty
    `needsHumanDecision` (the AC-57 stop). After the stop, neither file SHALL be in the stage folder.
- **AC-9:** IF a finding's field holds a newline, U+2028, U+2029 or another control character, or `section` or
  `line` holds `|`, THEN `formatFindings` SHALL write each finding on one line with cleaned fields (m1)
  (partner of AC-2).
  - Round trip: `parseFindings(formatFindings(x))` SHALL give one finding per input finding, with the same
    severity and status and the cleaned fields; a `|` in `text` SHALL stay.
  - The test SHALL hold an open critical finding with U+2028, ESC (U+001B) and U+009B in its `text`.

### Edge cases

- **AC-10:** WHEN the driver accepts a spec answer, THE SYSTEM SHALL first remove both files from the stage
  folder, then write from the answer. A `spec-findings.md` written there during the role call SHALL not reach the card when the accepted
  answer has `fullPasses` 0.
- **AC-11:** THE SYSTEM SHALL give a review block in the spec prompt (the text the driver adds after the skill,
  with a stage folder) that names no file or folder under `.claude/` (no `.claude/tmp`, no `spec-findings.md`,
  no `spec-excerpts.md`), holds `full pass 1 of 3`, `with Edit`, `at most 3`
  and `write nothing under .claude/` (m7), and asks the role to return the excerpts, the full passes and the findings
  in its answer and to give the spec-reviewer the excerpts and the current findings in its prompt.
  - Without a stage folder the prompt SHALL have no review block, as today.
  - A test SHALL build the prompt from the real `templates/claude/skills/spec/SKILL.md` and find the driver
    sentence of AC-12 in it.
- **AC-12:** THE SYSTEM SHALL tell the role in the templates which path it is on.
  `templates/claude/skills/spec/SKILL.md` step 7 SHALL replace "with or without the driver" with "in chat" and
  SHALL hold this driver sentence: "Under the driver, return the excerpts, full passes and findings in your
  answer; the driver writes the two files; write nothing under .claude/". The Q1 AC-1 and Q1 AC-7 strings stay as chat-path
  text. `templates/claude/agents/spec-reviewer.md` SHALL hold: "If the caller gives the excerpts and the findings
  in the prompt, use them instead of the files." Its tools and output form SHALL stay.
- **AC-13:** THE SYSTEM SHALL update the docs in the same change: v04 `SPEC.md` "Gate card" and "Spec review
  loop" say the driver writes the files from the answer and name the no-review line; "Role outputs" lists the
  three fields; v04 gets a Changes entry; the #83 row of `docs/defects.md` says fixed in 0.6.4; `CHANGELOG.md`
  has a 0.6.4 section; the glossary **Excerpts file** and **Full pass** say that under the driver the excerpts
  come in the reviewer prompt and the driver writes the file from the answer.
  - Check: v04 `SPEC.md` holds `review: none — the spec role made no full pass` and `fullPasses`.

## Non-functional requirements

None. The change adds no model call and no step; writing two local files is not measured.

## Out of scope

- A role TMPDIR or `--add-dir` for the spec role.
- A size cap on `excerpts` (m5), and a cap on the count or length of findings shown on the card.
- Showing the review on the spec-merge card (`specFlow: merge`).
- The `package.json` version bump to 0.6.4 (a release step).
- Checking that the role's `fullPasses` matches the passes it really made: the driver cannot see the
  spec-reviewer calls.
- Showing the excerpts on the card.
- The same move for other roles that write under `.claude/` (none known today).

## How to verify

```bash
pnpm exec vitest run -t "review1 AC-"
pnpm exec vitest run tests/run/spec-review-loop.test.ts tests/run/schemas.test.ts tests/hooks/run-hooks.test.ts
pnpm test
pnpm typecheck
.claude/bin/trace review1
```

## Changes

None (new spec).
