# 0007. Claude Code only; a model port only when a second model is needed

- **Status:** Accepted — the human's approval in the chat, 2026-12-03
- **Decided:** Earlier (CLAUDE.md: "earlier multi-provider ideas live in git history"); confirmed 2026-11-30
- **Recorded:** 2026-12-03
- **Applies to:** Project-wide
- **Supersedes:** —

## Context

- Leonid asked about a "block for models", so a model or agent can be swapped.
- The model call already sits in one file (`src/run/claude.ts`). Claude names leak into 3 files (model names) and
  4 files (tool names).
- The harness (hooks, skills, settings) is Claude Code by design.

## Decision

- Keep Claude Code only.
- When a second model or agent is really wanted, make a `ModelRunner` port (ports and adapters): the core asks for
  "role, effort, rights", the adapter turns it into `claude -p …`.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Build the port now | Work for a need not yet shown; a multi-provider layer was built and removed once already. |
| Agents that talk to each other | Breaks ADR 0001: code picks the next step. |

## Consequences

- `src/` has no `ModelRunner` (checked 2026-12-03, `r9-adr.md`).
- Open question for Leonid: does the product need a second model, and when?

## Sources

`.claude/tmp/architecture-blocks.md`.
