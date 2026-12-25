# 0023. Human on the loop in the runner: the Owner names the answers that the operator gives itself

- **Status:** Accepted — the words of the Owner in the chat, 2026-12-23. The Owner may change each point after the report.
- **Decided:** 2026-12-23
- **Recorded:** 2026-12-23
- **Applies to:** `.claude/gates.json` → `run.operatorAnswers`, `templates/claude/hooks/guard-bash.sh`,
  `templates/claude/hooks/session-start-context.sh`, `src/commands/accept.ts`, `src/commands/resume.ts`,
  `src/commands/story.ts`
- **Carries over:** [0005](0005-operator-closes-gates.md) to the runner. 0005 stays as it is.

## Context

- Goal of the Owner: the work stops for a human only in a critical case. At the end the human sees the whole picture:
  what was done point by point, the remarks and the decisions.
- ADR 0005 says that the operator answers the gates with the recommended answer. The runner was built without it. The rule
  lived only in documents, and no test held it.
- So three answers always waited for a human: `accept`, `resume --allow-test` and `resume --accept-norm`. On 2026-12-23,
  from 01:16 to 17:36, the work stood 2 h 08 min at 11 requests, and the runner worked 4 h 05 min. The Owner gave each yes
  without reading. No answer of the Owner to them changed the work.

## Decision

1. **A list of named answers.** `run.operatorAnswers` in `.claude/gates.json` holds any of three words: `accept`,
   `allow-test`, `accept-norm`. No key, or an empty list: a human answers, as before. Only a human edits this file.
2. **The same popup forms (ADR 0022).** For a command that the list covers, guard-bash answers `allow`, so no popup opens.
   No new form of a command leaves the sandbox.
3. **These always wait for a human:** more money (`--more-usd`), a changed rule file (`--rule-file`), `accept` of a run
   with no guarantees, a push to the base branch, merge, tag, publish, delete, and the protection settings.
4. **The records say whose yes it is:** `"by": "operator"`. The roles hear that the operator, not a human, allowed it. For
   `--allow-test` the operator must give its reason in `--comment`.
5. **One story report.** Each end of `agent-stack story` writes it from the journals, the marks and git. The human reads
   it, then merges or asks for a change.
6. **A hook tells each new chat the mode** at the session start, so the rule no longer lives only in documents.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| One switch for all answers | The answers differ in risk. The Owner could not open `accept` and keep the old tests closed. |
| No popup for anything | Money and a changed rule file would pass with no human. |
| A model inside the runner answers the stops | One more model call at each stop, and no chat that knows the whole work. |

## Consequences

- The operator can accept weak work: its yes is no second pair of eyes. What holds: another role reviewed each accepted
  run, CI runs on the pull request, only a human merges, and the report names each such yes and how to undo the commits.
- One rule lives in two languages, in guard-bash and in the program. One table of cases tests both
  (`tests/fixtures/onloop1-covered.json`).
- A changed `gates.json`, or a new acceptance mark, while a run is stopped is a changed rule file. The next resume of that
  run then waits for a human. So the Owner sets the list, and the operator accepts runs, when no run is stopped.
- Not checked live yet: whether `allow` runs the popup form with no question in `auto` mode (probe P1 of the spec
  `onloop1`).
