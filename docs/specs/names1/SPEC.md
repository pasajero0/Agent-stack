---
stage: names1
---

# Hooks read run files with Jira mode names and legacy run files

## Purpose

Goal (the task, verbatim): "Prepare the harness hooks for the Jira mode names before the engine is renamed."

After the rename, the driver writes `"names": "jira"` in the run file, with mode `task` for one change and
mode `story` for a story. Today it writes mode `quick` or `task` and no `names` field. The hooks must read
both kinds of run file, so the rename does not break spec-gate or `active_stage`.

What exists: `driver_run_on_branch [mode]` in `templates/claude/hooks/gates-lib.sh:248-261` compares `.mode`
with its argument. spec-gate calls it with no argument (codeBy, `spec-gate.sh:37`) and with `quick` (the
quick bypass, `spec-gate.sh:64`). `active_stage` calls it with `task` in spec flow branch (`gates-lib.sh:201`,
v04 AC-89). The live run rules (id, lock, pid, status, branch) are v04 AC-26 and stay as they are.

## Decisions

No ADR. The human decided these in the grill (2026-12-05):
- Callers keep their arguments (`quick`, `task`). The function maps them: for `names` "jira", `quick` matches
  mode `task` and `task` matches mode `story`. The engine rename changes the arguments later, in one place.
- A `names` field with any value other than the string "jira" (another string, null, a number) makes every
  mode check fail. The check with no mode (codeBy) needs only a live run, so it still passes.
- `names` "jira" with an old mode word (mode `quick`) matches no mode.

### Minor decisions

- m1: A run file without `names` reads exactly as today; the existing hook tests stay unchanged and green.
- m2: The spec-gate block message at `spec-gate.sh:43` (`run task` / `run quick`) stays unchanged.
- m3: The mapping lives inside the one jq filter of `driver_run_on_branch`; no new bash helper or file.
- m4: One comment line at `driver_run_on_branch` names both schemes in glossary words; `spec-gate.sh:14`
  says the quick run is a task in the new words.
- m5: New tests go into `tests/hooks/run-hooks.test.ts`, with `writeRun` and a `names` field.
- m6: The closed cases are tests too: jira + mode `quick`, an unknown `names` value, a jira story run and the
  quick bypass. Each expects spec-gate to block (exit 2).
- m7: The codeBy check passes for a live jira run of either mode; one test.
- m8: The driver (`src/`) does not write `names` in this stage; only the hooks read it.
- m9: A missing or non-string `mode` matches no mode in either scheme; one test.
- m10: GLOSSARY gets the entry **Mode names** under Mode (added in this change). No CHANGELOG edit here.

## Terms

Shared words are defined in [docs/GLOSSARY.md](../../GLOSSARY.md): mode, live run, driver call, task, story,
spec flow.

- **Mode names** — as in the glossary (added in this change): the `names` field of the run file.
- **Mode check** (local): a call `driver_run_on_branch <mode>` with a non-empty argument.

## Model and state transitions

Not applicable: the stage adds no state and no transition. The Contract table is the whole mapping.

## Contract

The argument of `driver_run_on_branch` and the mode it matches in the run file:

| `names` in run file | argument `quick` matches | argument `task` matches | no argument |
| --- | --- | --- | --- |
| no field | mode `quick` | mode `task` | any mode |
| `"jira"` | mode `task` | mode `story` | any mode |
| any other value, `null` included | nothing | nothing | any mode |

"No field" means the key is absent (`has("names")` is false); `"names": null` is a field with an unknown value.
Any other argument matches nothing under `"jira"`. All other live run rules (v04 AC-26) apply in every row.

## Constraints

- **Must not:** add a file, a bash helper, a jq call or a dependency; change the callers' arguments or the
  block message at `spec-gate.sh:43`; change `src/`. Check: review of the diff; CODEMAP.md stays unchanged.
- **Must keep:** Bash 3.2 and jq 1.6 syntax, macOS and Linux; the existing tests in `run-hooks`,
  `codeby-default`, `codeby-open` and `spec-flow` unchanged and green. Check: `pnpm test tests/hooks`.
- **When goals conflict:** a closed gate wins over an open one (fail closed).

## Acceptance criteria (EARS)

### Happy path

- **AC-1:** WHEN a live run on the current branch has `"names": "jira"` and mode `task`, spec-gate SHALL
  allow a code edit with no stage spec and no plan (exit 0), as the quick bypass does today.
- **AC-2:** WHILE spec flow is `branch`, WHEN a live run on branch `v2-login` has `"names": "jira"`, mode
  `story` and stage `B1`, `active_stage` SHALL give `B1`, so spec-gate allows a code edit once B1's spec is
  committed on the branch and its plan exists (exit 0).
- **AC-3:** WHEN a live run has `"names": "jira"` and mode `task` or `story`, the codeBy check (gates.json →
  codeBy "driver") SHALL pass; spec-gate does not print "only the driver edits code".

### Unhappy path

- **AC-4:** IF a run file has `"names": "jira"` and mode `task` or `story`, but its status is not `running` or
  its branch is another branch, THEN the codeBy check and every mode check SHALL fail: with codeBy "driver",
  spec-gate blocks the edit on `fix/login` (exit 2) (partner of AC-1, AC-2, AC-3).
- **AC-5:** IF a live run has `"names": "jira"` and mode `story`, THEN spec-gate SHALL not apply the quick
  bypass: on branch `fix/login` with no stage spec it blocks the edit (exit 2) (partner of AC-1).
- **AC-6:** IF a live run has `"names": "jira"` and mode `quick` or `task`, THEN `active_stage` SHALL not take
  the run stage: on branch `v2-login` with B1's spec and plan, spec-gate blocks the edit (exit 2) for mode
  `quick` (partner of AC-2). Mode `task` is covered by AC-1, because the quick bypass opens first.
- **AC-7:** IF the run file has a `names` field whose value is not the string "jira" (`"other"`, `null`, `1`),
  THEN every mode check SHALL fail: no quick bypass for mode `quick` or `task` (exit 2), no run stage for
  mode `task` or `story`. The codeBy check SHALL still pass (partner of AC-1, AC-2, AC-3).

### Edge cases

- **AC-8:** IF `mode` is missing or not a string (`null`, `1`), with or without `"names": "jira"`, THEN no mode
  check SHALL match: spec-gate blocks the edit on `fix/login` (exit 2).

## Non-functional requirements

- `driver_run_on_branch` runs jq at most 2 times per call, as today (one on the lock, one on the run file).

## Out of scope

- The engine rename: `src/` writing `names`, new CLI words, the callers' arguments, the spec-gate message.
- Other run file readers outside the hooks (`src/`, `.claude/bin/*`).
- CHANGELOG: the release notes add it as usual.

## How to verify

```bash
pnpm test tests/hooks -t "names1"
pnpm test tests/hooks
pnpm typecheck
```

## Changes
