# 0008. `gates.json` stays flat for now; a JSON Schema describes it

- **Status:** Accepted — built in 0.6.1; recorded with the human's approval 2026-12-03
- **Decided:** 2026-11-30
- **Recorded:** 2026-12-03
- **Applies to:** Settings (`.claude/gates.json`)
- **Supersedes:** —

## Context

- On 30/11 `gates.json` had 26 top-level keys in one list. JSON has no comments. One key was dead
  (`evidenceGate`). Four run settings were read but not shown.
- A settings page with toggles is a later idea; it needs groups.

## Decision

- Now: a JSON Schema next to `gates.json` (description, type, allowed values, default, group per key), a test that
  schema and code agree, and hidden run settings written out with defaults.
- Later, with the settings page: decide whether to nest the file by group. The schema makes that migration
  mechanical.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Nest the file by group now | ≈ 22 reads in 9 bash hooks plus TS code to change, and a migration in every project. |

## Consequences

- Editors show hints; agents read the schema instead of the code.
- State on 2026-12-03 (review `.claude/tmp/review/r6-settings.md`, `47846df`):
  - The schema `templates/claude/gates.schema.json` has 28 keys. `tests/claude/q1-gates-schema.test.ts` checks
    that schema and code agree (AC-1 to AC-5).
  - The `run` block is written out (7 keys). 28 of 29 keys have a reader in code.
- `evidenceGate`: nothing reads it (`tests/claude/drive1-evidence.test.ts:65-73` checks this), and `generate` no
  longer writes it (drive1 AC-8). `update` keeps an old key as it is (drive1 AC-12), so old projects may still
  have it; it is harmless. Removed from this repo's own `gates.json` on 2026-12-03 (Leonid, by hand; `.claude/` is
  not in git).

## Sources

`.claude/tmp/ideas-ui-2026-11-30.md`; task texts `task-0.6.1-gates-schema.txt`, `task-0.6.1-quiet-call.txt`;
`.claude/tmp/review/r6-settings.md`.
