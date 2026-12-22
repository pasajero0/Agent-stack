# 0004. The chat writes no code; a small fix is a quick run; `codeBy: "anyone"` is only an emergency exit

- **Status:** Accepted — the human's approval in the chat, 2026-12-03. The driver was removed in 0.7.3: read `run quick` and `agent-stack run` below as `agent-stack start`
- **Decided:** 2026-12-03 (replaces the draft of 2026-11-30 "the operator may commit small fixes itself")
- **Recorded:** 2026-12-03
- **Applies to:** Project-wide
- **Supersedes:** —

## Context

- 30/11: a two-line rename stopped a waiting run for 9.4 hours. The run held the lock, so no fix run could start,
  and the chat was not allowed to edit. The 30/11 draft answered with `codeBy: "anyone"`: the chat fixes small
  blockers itself. Leonid 03/12: `anyone` was an option only because there was no flow for such a fix.
- Now there is one: `run quick` (one change, verify, review above a diff size). Since 0.6.1, `v` at gate:limit
  lets a waiting run take a fix commit and go on.
- A code edit by the chat has three costs:
  1. The chat usually runs on an expensive model with a large context; `run quick` picks the model by task size
     (`routing`).
  2. No driver check sees it: no verify, no review, no `gate:measure`.
  3. It is not in `calls.csv` or `runs.csv`, so the baseline «speed and code quality» misses work.

## Decision

- The chat writes no code, not even one line. Every code change goes through the driver: a small fix is
  `run quick`, a feature is `run task`.
- `gates.json → codeBy` stays `"driver"` (the default).
- If a run waits and holds the lock: until 0.7.1, cancel the run or let it finish, then `run quick`. From 0.7.1, a
  fix run starts while the main run waits (plan 0.7.1).
- Emergency exit, only when the driver itself is broken:
  1. The human sets `codeBy: "anyone"` by hand.
  2. The chat makes the fix as a commit on top: no rebase, amend or force-push; body lines `Fixes: <sha> (<task>)`
     and `Run: <id>`; the full test suite after.
  3. The human sets `"driver"` back.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| The chat fixes small blockers as a rule (30/11 draft) | Expensive, unchecked, unmeasured — see Context. |
| No emergency exit at all | A broken driver could not be fixed through itself. |

## Consequences

- One way to change code, so every change is checked and counted.
- Until 0.7.1 a blocker on a waiting run costs a cancel or a wait. A `run quick` in a second worktree does not wait
  (the lock is per folder, `src/run/store.ts:47`), but preparing a worktree is manual (`.claude/` is not in git) —
  backlog.

## Sources

Journal 30/11 10:50, commit `6862b4a`; chat 03/12 (Leonid); README `codeBy` row; plan 0.7.1.

## Amendments

- 2026-12-15: ADR 0020 — a subagent writes the new line (`src/line/`) and the Owner accepts each diff; the driver does
  not build it. The chat itself still writes no code.
