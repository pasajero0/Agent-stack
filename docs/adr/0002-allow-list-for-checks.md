# 0002. The driver runs only check commands from an allow list

- **Status:** Accepted — built and released in 0.6.x (`.claude/bin/allowed`, `src/run/allow-list.ts:85`); accepted
  by the human in the chat 2026-12-03. Proposed before, with the spec of allow1.
- **Decided:** 2026-11-30
- **Recorded:** 2026-11-30
- **Applies to:** allow1, and every later stage whose driver runs checks (project-wide)
- **Supersedes:** —

## Context

- Since 30/11 the operator chat starts the driver outside the OS sandbox, also at night with no human at the machine.
- The driver runs each plan task's verify (written by the plan role, a model) and the config commands with the
  human's rights. Today a verify passes only guard-bash, a list of what is forbidden: everything else runs.
- The human asked for the opposite rule: "only the commands we wrote down, that we know are safe and that we control".

## Decision

- `gates.json → run.allowedCommands` lists the allowed check commands. Without it, a default built from `commands`
  holds. Only a human changes it (guard-file blocks a role's Edit and Write).
- **An entry is a prefix of whole words.** `pnpm test` allows `pnpm test -- -t x`, not `pnpm test:procs` or
  `pnpm dlx`.
- **One matcher**, the bash 3.2 script `.claude/bin/allowed`. The driver and `.claude/bin/verify` both call it, so
  they cannot disagree. TypeScript keeps no copy of the rules.
- **Config commands are not allowed on their own**: `commands.test`, `commands.lint` and `commands.testFile` must
  match the list too. The list is the one place that says what runs.
- Some forms are always refused, whatever the list says: `$`, command substitution, subshells, `eval`, `sh -c`,
  inline interpreter code, a redirect outside the repository, a glob or brace outside quotes. An entry of only a
  package manager or an interpreter (`pnpm`, `node`) is bad.
- guard-bash stays as the second rule.

## Alternatives considered

| Option | Why not (what it would cost us) |
| --- | --- |
| An entry is the first word only (`pnpm`) | `pnpm` would allow `pnpm dlx` and `pnpm exec`, which run anything. |
| Keep the forbid list (guard-bash) only | Everything not named runs; a model writes the verify. This is the rule the human asked to reverse. |
| Matcher in TypeScript, verify calls node | Two runtimes for one rule, or the implement role's `verify` without the check. One bash script serves both. |
| Config commands allowed on their own | The start check would mean nothing, and the list would no longer be the one place that says what runs. |

## Consequences

- **Good:** a check command the human did not list does not run; a refusal is visible at plan approval, before the night.
- **Bad, accepted:**
  - An allowed command still runs code a role wrote (test files, `package.json` scripts). The list limits the
    command line, not what the command runs. An OS sandbox for checks is a later decision.
  - A quote-aware splitter in bash 3.2 is new code to maintain.
  - Some harmless commands are refused (`awk`, `$VAR`); the plan role writes them another way.
  - The list also refuses test data that does not follow it. Found 2026-12-02: 4 `procs` tests are red on `main`,
    because the list refuses the test's `commands.test` (`node launcher.mjs …`); the run exits with code 1 before
    the cleanup the tests check. Fix: the test's `run.allowedCommands` plus a CI step for `test:procs` (0.6.8 run 1).
