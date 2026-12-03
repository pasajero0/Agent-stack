# 0005. Human on the loop: the operator answers gates with the recommended answer; fixed hard stops

- **Status:** Accepted — the human's approval in the chat, 2026-12-03. An operator rule, not a driver setting.
- **Decided:** 2026-11-27, widened 2026-11-30
- **Recorded:** 2026-12-03
- **Applies to:** How the operator chat drives runs
- **Supersedes:** —

## Context

- "The pipeline should stop the human only for a real decision."
- Asking the human to confirm a green recommendation wasted their attention and left runs waiting while they were
  away.

## Decision

- Two run modes (`docs/GLOSSARY.md`, Run modes):
  - **Human on the loop** — the default of the operator in this repository. The operator chat answers the gates;
    the human only for a hard stop. The product default is human in the loop: the `/drive` skill asks the human at
    every gate unless the Owner names on the loop (`templates/claude/skills/drive/SKILL.md:38`).
  - **Human in the loop** — the human answers each gate, with the operator's recommendation; in the chat or at the
    terminal.
- Hard stops — the operator always asks the human:
  - a plan or check command with network, `rm`, or a path outside the repo;
  - load above 40 after the lever;
  - a fact the design stands on that only the human can probe;
  - anything irreversible;
  - never accept a red result.
- When the human is away, the operator writes one short question (answerable from a phone) and may push a
  notification.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Always human in the loop | Runs stand for hours. |
| Fully unattended, no hard stops (human out of the loop) | Not wanted: merge and irreversible steps stay with the human. |

## Consequences

- The mode is operator behaviour. The driver has no mode setting (backlog: modes as a setting).
- Not built: an `operator.json` that tells the run panel a gate is handled. Nothing in `src/` or `templates/` reads
  it (review `r9-adr.md`, `96705de`).

## Sources

Memory `driver-auto-and-manual-mode`; `docs/metrics/operator-log-2026-11.md`.
