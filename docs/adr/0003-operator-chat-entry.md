# 0003. The operator chat is the entry point; one operator per feature, story or release

- **Status:** Accepted — the human's approval in the chat, 2026-12-03 (release 0.6.7 revision)
- **Decided:** 2026-11-30
- **Recorded:** 2026-12-03
- **Applies to:** Project-wide
- **Supersedes:** —

## Context

- Work reaches the repo three ways: a small fix, a quick run, a big run.
- Leonid wants several features at once ("2, 3, 10 runs, maybe on different subscriptions") and one clear way in.
- The driver lock is per working folder (`.claude/tmp/runs/lock`, `src/run/store.ts:47`), so two worktrees do not
  block each other.

## Decision

- A human always talks to an operator chat.
- One operator owns one feature, story or release and works in its own worktree.
- The operator picks the path: `run quick` (one change) or `run task` (a feature). Code always goes through the
  driver (ADR 0004).
- The tool sets no limit on how many operators run.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| One operator for the whole repo | Serial work only. |
| The human starts the driver by hand | The human becomes the scheduler. |

## Consequences

- Merging branches and token spend are the human's.
- Preparing a worktree is manual (`.claude/` is not in git here). One command for it — backlog.
- The load of parallel test runs is not measured.

## Sources

`.claude/tmp/schemes-session-plan.md`; `flows.md` scheme 0; review `.claude/tmp/review/r9-adr.md`.
