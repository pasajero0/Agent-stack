# 0010. The spec stays markdown; JSON only for role outputs that code reads

- **Status:** Accepted — the human's decision in the chat, 2026-12-02
- **Decided:** 2026-12-02
- **Recorded:** 2026-12-03
- **Applies to:** Specs (`docs/specs/<stage>/SPEC.md`) and the outputs of driver roles
- **Supersedes:** —

## Context

- The spec step is the slowest step of `run task` (38 min in allow1; plan 0.8.1 aims at 17 min).
- One way to make a spec strict is to write it as JSON. A human reads and approves the spec, and reviews it in a
  diff.
- The driver already reads role outputs as JSON checked against a schema (`src/run/schemas.ts`).

## Decision

- The spec stays markdown. A human reads it and approves it.
- JSON is used only for role outputs that code reads (for example the spec role's answer, `tasks.json`).
- Strictness of the spec comes from a linter (plan 0.8.1), not from a JSON format.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| The spec as JSON | The human reads and approves it; JSON is hard to read and to review in a diff. |

## Consequences

- `trace` and the spec linter parse markdown lines (`- **AC-n:** …`), so the line format of a criterion is a
  contract.
- The spec template is the place to add structure (ADR 0009).

## Sources

`.claude/tmp/plan-stabilize-0.6.md`, row 0.8.1 (Leonid 02/12).
