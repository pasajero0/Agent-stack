# Architecture decision records

Each file records one decision: context, decision, alternatives, consequences. Words follow `docs/GLOSSARY.md`.

## Numbers

- A number is given when an ADR enters `docs/adr/`. It never changes.
- A replaced or rejected ADR keeps its number and file; only its status changes (`Superseded by NNNN`,
  `Rejected`).
- A draft outside `docs/adr/` holds no number.
- There are no gaps and no renumbering, so a link like "ADR 0002" in a plan, spec or commit stays valid.

## Status

- **Proposed** — written, not yet accepted or not built.
- **Accepted** — the human accepted it (a merge, or the answer in the chat with spec flow `branch`).
- **Superseded by NNNN**, **Rejected** — kept for history.

A later change to an accepted ADR goes into its `## Amendments` with a date.

## List

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-pipeline-driver.md) | A driver program holds the pipeline order | Accepted |
| [0002](0002-allow-list-for-checks.md) | The driver runs only check commands from an allow list | Accepted |
| [0003](0003-operator-chat-entry.md) | The operator chat is the entry point; one operator per feature | Accepted |
| [0004](0004-chat-writes-no-code.md) | The chat writes no code; `codeBy: "anyone"` only as an emergency exit | Accepted |
| [0005](0005-operator-closes-gates.md) | Human on the loop: the operator answers gates; fixed hard stops | Accepted |
| [0006](0006-spec-review-loop.md) | Spec review: a fixed loop with three severities and a stop | Accepted |
| [0007](0007-claude-code-only.md) | Claude Code only; a model port only when needed | Accepted |
| [0008](0008-flat-gates-json-with-schema.md) | `gates.json` stays flat; a JSON Schema describes it | Accepted |
| [0009](0009-spec-summary-first.md) | A spec opens with a summary the human approves from | Proposed |
| [0010](0010-spec-stays-markdown.md) | The spec stays markdown; JSON only for role outputs | Accepted |
| [0011](0011-layers.md) | Two modules on a shared kernel; five dependency rules in `src/` | Accepted |
| [0012](0012-file-size.md) | One job per file: aim for 100–200 lines, limit 300 | Accepted |
| [0013](0013-tuning-loop-first.md) | Measure and speed up the driver until quality holds; no new features before that | Accepted |
| [0014](0014-one-task-cycle.md) | One task cycle with one set of rules for a task and a sub-task | Accepted |
| [0015](0015-jira-words-everywhere.md) | Jira words for the sizes of work, in all code, files, keys and docs | Accepted |
| [0016](0016-planner-runner-task-cycle.md) | The driver is a planner, a runner and the task cycle; a story runs its sub-tasks one by one | Accepted |
| [0017](0017-agentic-patterns-source.md) | agentic-patterns.com is a standing source of ideas; trust follows each pattern's status | Accepted |
| [0018](0018-task-brief.md) | No work without a plan: every task starts from a short plan by opus; escalation to the full Planner by rule | Accepted |
| [0019](0019-driver-layers-and-blocks.md) | Driver in five layers; each building block is one module; checks are one layer | Accepted |
| [0020](0020-switchboard-holds-the-workflow.md) | The switchboard holds the workflow; a new line is built beside the old driver | Accepted |
| [0021](0021-a-story-is-a-list-of-runs.md) | A story is a list of usual runs, and its settings are data | Accepted |
| [0022](0022-the-yes-of-a-human-in-a-popup.md) | The yes of a human is given in a popup of Claude Code; `excludedCommands` holds the exact popup forms only | Accepted |
| [0023](0023-human-on-the-loop-in-the-runner.md) | Human on the loop in the runner: the Owner names the answers that the operator gives itself; one story report | Accepted |
