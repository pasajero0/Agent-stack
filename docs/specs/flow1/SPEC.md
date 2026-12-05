---
stage: flow1
---

# Session-start hint reads the spec flow (defect 34)

## Purpose

Goal (the task, verbatim): "Make the hook read the spec flow from the shared gates library the other hooks use, and
in flow branch report the spec as present when it is committed on HEAD; keep the merge flow as today."

Today `templates/claude/hooks/session-start-context.sh:77-90` checks the spec on the base ref and on HEAD and never
reads the [spec flow](../../GLOSSARY.md). In spec flow `branch` the spec is committed on the work branch and never
merged. So the hook says "no merged spec yet … a human merges its MR" for a spec that exists (docs/defects.md #34,
cause `rule-in-two-places`). spec-gate already reads the flow (`spec-gate.sh:60-61`, `:76-79`; v04 AC-89).

After this stage, the next-step hint follows the same rule as spec-gate: in spec flow `branch` the spec counts as
present when it is committed on HEAD; in spec flow `merge` nothing changes.

## Decisions

No ADR. The human decided these in the grill:
- **Unknown flow:** the hook prints one warning line instead of the next-step hint and exits 0. spec-gate already
  blocks code edits in this case (v04 AC-83); the hook only names the problem.
- **Branch flow words:** "committed on this branch" and "the human approves it (gate:spec-approve)", as in
  `spec-gate.sh:79`. No "merge" and no "MR". The hook cannot see the approval, so it says "committed", not "approved".
- **Branch flow and the base branch:** the hook does not call `base_ref()`, so a missing base branch gives no warning.
  spec-gate in branch flow never reads the base ref, and `src/run/engine/gates/answers.ts:20` reads the spec on HEAD.

Added by this spec (for the human to confirm):
- **Where the unknown-flow line shows:** only where the next-step hint would show (a stage is found and it has no
  tasks.json). With tasks.json the progress line stays as today.

### Minor decisions

- m1: The branch-flow hint says only committed or not committed; uncommitted spec edits change nothing here.
- m2: The merge-flow lines keep their text and order; the test at `tests/hooks/gates.test.ts:411` gets a name that
  says merge flow and keeps its assertions.
- m3: The new tests go in `tests/hooks/spec-flow.test.ts` and use its `repo()`, `specAndPlan()` and `runHook()`.
- m4: One test reproduces defect 34: the spec only on HEAD, none on `main`, spec flow `branch` (AC-1).
  The tests carry the prefix `flow1 AC-<n>` in their names.
- m5: The comment above the gate-state block says: in spec flow `branch` the spec must be committed on HEAD (AC-89);
  spec flow `merge` reads the base ref.
- m6: The defect 34 row in docs/defects.md is closed in this change, as rows 37, 42 and 64 were.
- m7: CHANGELOG gets one line under 0.6.9; docs/specs/v04/SPEC.md does not change.
- m8: Only session-start changes; no other hook or skill.
- m9: No new gates-lib function; the hook calls `spec_flow()` inline, as `spec-gate.sh:61` does.

## Terms

Shared words are in [docs/GLOSSARY.md](../../GLOSSARY.md): Stage, Spec, Spec flow, Gate, Hook, `gates.json`.

- **Next-step hint** (local): the `📋 Active stage: <stage> — …` line that session-start prints for a stage with no
  tasks.json. It names the next step (`/spec` or `/plan`).

## Model and state transitions

No stored state: the hook reads `gates.json` and git at each session start. The decision table is the Contract
table (4 rows); AC-1 to AC-6 cover each row.

## Contract

The next-step hint, by spec flow. `<closed>` is ` (code is closed until then)`, or empty when `specGate` is `off`
(as today). `<spec>` is `<specsDir>/<stage>/SPEC.md`.

| Spec flow | Case | Line |
| --- | --- | --- |
| `branch` | `<spec>` not on HEAD | `📋 Active stage: <stage> — no spec committed on this branch yet. Next: /spec <stage>, commit it, then the human approves it (gate:spec-approve).` |
| `branch` | `<spec>` on HEAD | `📋 Active stage: <stage> — spec committed on this branch, no tasks.json yet. Next: /plan <stage><closed>.` |
| `merge` (also key missing) | every case | the four lines of `session-start-context.sh:82-90`, unchanged |
| not in `SPEC_FLOWS` | — | `📋 Active stage: <stage> — gates.json → specFlow "<value>" is not a spec flow; use one of: merge branch.` |

- "On HEAD" means `git cat-file -e "HEAD:<spec>"` succeeds, the check of `spec-gate.sh:78`.
- The hook reads the flow as `if ! flow=$(spec_flow); then …`, so an unknown value does not end the hook under
  `set -e`. `use one of:` prints `$SPEC_FLOWS`.
- Docs in this change: the comment above the gate-state block (m5); the defect 34 row (m6): status
  `0.6.9 \`<commit>\`: session-start reads the spec flow`, test `tests/hooks/spec-flow.test.ts`; one CHANGELOG line
  under 0.6.9 (m7). If `## 0.6.9` is missing, add the heading.

## Constraints

- **Must not:** add a gates-lib function, a dependency, or a new file other than this spec; change another hook or
  skill. Check: review of the diff.
- **Must keep:** bash 3.2 (macOS) and Linux; no `declare -A`, no `${x,,}`, no `mapfile`. Check: review of the
  diff.
- **Must keep:** the merge-flow lines and the order of their checks byte for byte; the progress line with
  tasks.json; exit 0 in every case. Check: AC-3, AC-4; review of the diff of lines 82-90.
- **When goals conflict:** the same rule as spec-gate > the words of the line.

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHILE spec flow is `branch`, WHEN session-start runs on a stage branch whose spec is committed on HEAD
  and has no tasks.json, THE SYSTEM SHALL print the Contract's "spec committed on this branch" line.
  - Defect 34: the spec is only on HEAD, `main` has none; the output holds that line and no `no merged spec`.
  - With `specGate: off` the line ends `Next: /plan B1.` without the `(code is closed until then)` part.
- **AC-2:** IF spec flow is `branch` and the spec is not committed on HEAD, THEN THE SYSTEM SHALL print the
  Contract's "no spec committed on this branch yet" line, and the output SHALL hold neither `merge` nor `MR` in that
  line (partner of AC-1).
- **AC-3:** WHILE spec flow is `merge` (key missing, or `"merge"`), THE SYSTEM SHALL print the same hint lines as
  before this stage. Tests: the renamed test at `tests/hooks/gates.test.ts:411` with its assertions unchanged, and one
  test with `specFlow: "merge"` on `B1-greeting` with the spec on HEAD only, which prints the full line
  `📋 Active stage: B1 — no merged spec yet. Next: /spec B1, then a human merges its MR.`

### Unhappy path

- **AC-4:** IF `gates.json → specFlow` is not in `SPEC_FLOWS` (for example `"brnach"`), THEN THE SYSTEM SHALL print
  the Contract's unknown-flow line once, print no `Next:` hint, still print the other blocks (session context,
  hook warnings), and exit 0 (partner of AC-1, AC-3).

### Edge cases

- **AC-5:** WHILE spec flow is `branch`, IF the base branch does not exist (`baseBranch` names no branch), THEN THE
  SYSTEM SHALL print no `base branch` warning and SHALL print the AC-1 or AC-2 line.
- **AC-6:** WHILE spec flow is `branch`, IF the spec is on the base branch but not on HEAD, THEN THE SYSTEM SHALL
  print the AC-2 line, not `merge or rebase`.

## Non-functional requirements

- The change adds at most one `git cat-file` call and one `jq` read to a session start (no new process per file).

## Out of scope

- The unknown-flow line when no stage is found, or when the stage has tasks.json; spec-gate names it at the first
  code edit.
- Whether the human already approved the spec in branch flow (the hook cannot see it), and uncommitted spec edits
  (m1).
- Any other hook or skill that might read the spec flow (m8); the stage taken from a live task run (already in
  `active_stage()`).

## How to verify

```bash
pnpm vitest run tests/hooks -t "flow1 AC-"
pnpm vitest run tests/hooks/gates.test.ts tests/hooks/spec-flow.test.ts
pnpm typecheck
.claude/bin/trace --terms flow1
.claude/bin/trace flow1
```

## Changes

First version.
