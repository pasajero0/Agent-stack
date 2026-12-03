# 0006. Spec review: a fixed loop with three severities and a stop

- **Status:** Accepted — built in 0.6.1 (commits `7d09a51`, `c48cb73`); recorded with the human's approval 2026-12-03
- **Decided:** 2026-11-30
- **Recorded:** 2026-12-03
- **Applies to:** The spec step of `run task`
- **Supersedes:** —

## Context

- In run allow1 the spec step took 38.5 min: 6 reviewer rounds, the spec written in full 3 times, 129 file reads.
- A reviewer that reads the whole text again finds something new each time, so "nothing found" never comes.

## Decision

- Excerpts from code once, then: full pass → point fixes with Edit → point check → a full pass again only when
  every red is closed.
- Severities: critical / warning / suggestion. Critical only with a rubric item, a spec line and evidence.
- At most 3 full passes (`fullPasses` 0–3, `src/run/schemas.ts:184`). Open reds go to the human on the card.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| Free-form rounds until "the reviewer is happy" | No stop; allow1 cost 38.5 min. |
| No reviewer | Spec quality drops. |
| A spec in another format than markdown | Out of scope; see ADR 0010. |

## Consequences

- First measure (defer1, same size as allow1): 15 min, 45 reads, 2 reviewer calls.
- Quality is judged later by the stops the spec causes in the run.
- Known defect: guard-file blocks the excerpts file in the run folder.
- Correction 2026-12-02 (review `.claude/tmp/review/r8-schema.md`): the 20 spec-role "schema failures" in
  `calls.csv` ($78.10, 260 min) were accepted calls. `metrics` re-checks old records with today's schema
  (`src/run/stats/calls.ts:78`), which grew in 0.6.4. The fix is in 0.6.8 run 1, item (6).

## Sources

`docs/specs/v04/SPEC.md` Changes 30/11; metrics journal 30/11; task text `task-0.6.1-spec-review-loop.txt`.
