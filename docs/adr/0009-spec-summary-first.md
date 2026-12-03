# 0009. A spec opens with a summary the human approves from

- **Status:** Proposed — not built; build planned in 0.8.1
- **Decided:** Proposed 2026-11-30 (Leonid: "I don't want to read the whole spec")
- **Recorded:** 2026-12-03
- **Applies to:** The spec template and the spec-approve card
- **Supersedes:** —

## Context

- The spec-approve card lists criteria cut to one line each — what the human does not want to read.
- Design-doc and RFC templates all put a short summary first; non-goals and drawbacks are their most useful parts.
- State on 2026-12-03 (`r9-adr.md`): `templates/claude/skills/spec/template.md` has no `Summary`; of 20 specs only
  `causes1` has one.

## Decision

- `## Summary` first:
  - the goal in one line;
  - before → after;
  - decisions with a "who decided" column (you / operator / spec author) and the criterion each landed in;
  - "departed from your answer: none / …";
  - out of scope;
  - risks and unchecked facts.
- The driver adds review state and size.
- The template also gets Goals with a number, Drawbacks, Open questions.
- The card shows the summary; the full spec is one link away.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| A summary written by the driver from the criteria | The driver cannot know why. |
| No summary | The human reads 300 lines or approves blind. |

## Consequences

- A later check can test that every answer from gate:answers is named in the spec, as `trace` does for
  criterion → test.

## Sources

`.claude/tmp/sources/spec-summary-templates-2026-11-30.md`.
